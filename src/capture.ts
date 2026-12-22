import { join } from 'node:path';
import type { Browser, Page, Request } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import type { ProjectConfig, PageConfig } from './config.js';
import type { AxeViolation, HeadingInfo, ImageInfo, LinkInfo, NetworkEntry, PageCapture, PerfMetrics, ResponsiveSnapshot, SeoData } from './types.js';

interface DomSnapshot {
  text: string;
  links: LinkInfo[];
  images: ImageInfo[];
  headings: HeadingInfo[];
  seo: SeoData;
  elementIds: string[];
  inlineScripts: string[];
  noscriptHtml: string[];
  dataLayer: unknown[] | null;
}

export async function capturePage(
  browser: Browser,
  config: ProjectConfig,
  page: PageConfig,
  outDir: string,
): Promise<PageCapture> {
  const context = await browser.newContext({
    viewport: config.viewport,
    httpCredentials: config.auth
      ? { username: config.auth.username, password: process.env[config.auth.password_env] ?? '' }
      : undefined,
  });
  // tsx/esbuild wraps named functions with __name(), which doesn't exist inside page.evaluate.
  await context.addInitScript('window.__name = (fn) => fn;');
  const tab = await context.newPage();

  const entries = new Map<Request, NetworkEntry>();
  const pendingBodies: Promise<void>[] = [];
  const consoleErrors: string[] = [];

  tab.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(msg.text());
  });
  tab.on('pageerror', (err) => consoleErrors.push(err.message));
  tab.on('request', (req) => {
    entries.set(req, {
      url: req.url(),
      method: req.method(),
      resourceType: req.resourceType(),
      postData: req.postData()?.slice(0, 4000) ?? undefined,
    });
  });
  tab.on('requestfailed', (req) => {
    const entry = entries.get(req);
    if (entry) entry.failed = req.failure()?.errorText ?? 'failed';
  });
  tab.on('response', (res) => {
    const entry = entries.get(res.request());
    if (!entry) return;
    entry.status = res.status();
    entry.contentType = res.headers()['content-type']?.split(';')[0].trim().toLowerCase();
    const length = Number(res.headers()['content-length']);
    if (length > 0) entry.bytes = length;
    else if (entry.resourceType === 'image' || entry.contentType?.startsWith('image/')) {
      pendingBodies.push(
        res
          .body()
          .then((body) => void (entry.bytes = body.length))
          .catch(() => undefined),
      );
    }
  });

  await tab.goto(page.url, { waitUntil: 'load', timeout: 60_000 });
  await tab.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  await scrollThrough(tab);
  await tab.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);
  await Promise.all(pendingBodies);

  const screenshot = join(outDir, 'desktop-full.png');
  await tab.screenshot({ path: screenshot, fullPage: true });

  const dom: DomSnapshot = await tab.evaluate(snapshotDom);
  const html = await tab.content();
  const perf = await collectPerf(tab);
  const axe = await runAxe(tab);
  // Responsive sweep resizes the viewport, so do it last, then restore.
  const responsive = await measureResponsive(tab, config.responsive.breakpoints);
  await tab.setViewportSize(config.viewport);

  const capture: PageCapture = {
    name: page.name,
    url: page.url,
    finalUrl: tab.url(),
    html,
    ...dom,
    network: [...entries.values()],
    responsive,
    axe,
    perf,
    viewport: config.viewport,
    screenshot,
    consoleErrors,
  };

  await context.close();
  return capture;
}

async function runAxe(tab: Page): Promise<AxeViolation[]> {
  try {
    const results = await new AxeBuilder({ page: tab }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    return results.violations.map((v) => ({
      id: v.id,
      impact: v.impact as AxeViolation['impact'],
      help: v.help,
      helpUrl: v.helpUrl,
      nodes: v.nodes.slice(0, 8).map((n) => ({ target: n.target.join(' '), html: n.html.slice(0, 200) })),
    }));
  } catch {
    return [];
  }
}

async function collectPerf(tab: Page): Promise<PerfMetrics> {
  return tab.evaluate(async () => {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    const paint = performance.getEntriesByName('first-contentful-paint')[0] as PerformanceEntry | undefined;

    const lcp = await new Promise<number | null>((resolve) => {
      let value: number | null = null;
      try {
        const obs = new PerformanceObserver((list) => {
          const entries = list.getEntries();
          const last = entries[entries.length - 1] as PerformanceEntry & { renderTime?: number; loadTime?: number };
          if (last) value = Math.round(last.startTime);
        });
        obs.observe({ type: 'largest-contentful-paint', buffered: true });
        setTimeout(() => {
          obs.disconnect();
          resolve(value);
        }, 500);
      } catch {
        resolve(null);
      }
    });

    const cls = await new Promise<number | null>((resolve) => {
      let total = 0;
      try {
        const obs = new PerformanceObserver((list) => {
          for (const entry of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[]) {
            if (!entry.hadRecentInput) total += entry.value;
          }
        });
        obs.observe({ type: 'layout-shift', buffered: true });
        setTimeout(() => {
          obs.disconnect();
          resolve(Math.round(total * 1000) / 1000);
        }, 500);
      } catch {
        resolve(null);
      }
    });

    let longTasks = 0;
    try {
      const entries = performance.getEntriesByType('longtask');
      longTasks = entries.length;
    } catch {
      /* longtask not supported */
    }

    const resources = performance.getEntriesByType('resource') as PerformanceResourceTiming[];
    const transferBytes = resources.reduce((sum, r) => sum + (r.transferSize || 0), 0) + (nav?.transferSize || 0);

    const inHead = (el: Element) => el.closest('head') !== null;
    const renderBlockingScripts = [...document.querySelectorAll('head script[src]')].filter(
      (s) => inHead(s) && !s.hasAttribute('async') && !s.hasAttribute('defer') && (s.getAttribute('type') ?? '').toLowerCase() !== 'module',
    ).length;
    const renderBlockingStyles = document.querySelectorAll('head link[rel="stylesheet"]:not([media="print"])').length;

    return {
      ttfb: nav ? Math.round(nav.responseStart) : null,
      fcp: paint ? Math.round(paint.startTime) : null,
      lcp,
      cls,
      domInteractive: nav ? Math.round(nav.domInteractive) : null,
      load: nav ? Math.round(nav.loadEventEnd) : null,
      longTasks,
      transferBytes,
      requestCount: resources.length,
      renderBlockingScripts,
      renderBlockingStyles,
    };
  });
}

async function measureResponsive(tab: Page, breakpoints: number[]): Promise<ResponsiveSnapshot[]> {
  const snapshots: ResponsiveSnapshot[] = [];
  for (const width of breakpoints) {
    await tab.setViewportSize({ width, height: 900 });
    await tab.evaluate(() => new Promise((r) => setTimeout(r, 250)));
    snapshots.push(await tab.evaluate(measureBreakpoint, width));
  }
  return snapshots;
}

function measureBreakpoint(width: number): ResponsiveSnapshot {
  const cssPath = (el: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = el;
    while (cur && parts.length < 4) {
      if (cur.id) {
        parts.unshift('#' + CSS.escape(cur.id));
        break;
      }
      let part = cur.tagName.toLowerCase();
      const classes = [...cur.classList].filter((c) => !/^elementor-element-[a-f0-9]+$/.test(c)).slice(0, 2);
      if (classes.length) part += '.' + classes.map((c) => CSS.escape(c)).join('.');
      parts.unshift(part);
      cur = cur.parentElement;
    }
    return parts.join(' > ');
  };
  const txt = (el: Element) => (el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50);
  const innerWidth = window.innerWidth;
  const tolerance = 2;

  const overflowElements: ResponsiveSnapshot['overflowElements'] = [];
  const smallTapTargets: ResponsiveSnapshot['smallTapTargets'] = [];
  const tinyText: ResponsiveSnapshot['tinyText'] = [];
  let tinyInputs = 0;
  const seenOverflow = new Set<string>();

  for (const el of Array.from(document.body.querySelectorAll('*'))) {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') continue;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;

    // Horizontal overflow: element extends past the viewport's right edge.
    if (rect.right > innerWidth + tolerance && rect.left >= 0 && rect.width <= innerWidth + 300) {
      const sel = cssPath(el);
      if (!seenOverflow.has(sel)) {
        seenOverflow.add(sel);
        overflowElements.push({ selector: sel, right: Math.round(rect.right), tag: el.tagName.toLowerCase(), text: txt(el) });
      }
    }

    // Small tap targets on narrow (mobile/tablet) viewports.
    const isInteractive = el.matches('a[href], button, input, select, textarea, [role="button"], [onclick]');
    if (width <= 768 && isInteractive && (rect.width < 44 || rect.height < 44) && rect.width > 0) {
      smallTapTargets.push({ selector: cssPath(el), width: Math.round(rect.width), height: Math.round(rect.height), text: txt(el) });
    }

    // Tiny body text on narrow viewports.
    if (width <= 768 && el.childElementCount === 0 && txt(el).length > 12) {
      const fontSize = parseFloat(style.fontSize);
      if (fontSize && fontSize < 12) tinyText.push({ selector: cssPath(el), fontSize: Math.round(fontSize * 10) / 10, text: txt(el) });
    }

    // Inputs below 16px cause iOS to zoom on focus.
    if (width <= 768 && el.matches('input, select, textarea') && parseFloat(style.fontSize) < 16) tinyInputs++;
  }

  return {
    width,
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth,
    overflowElements: overflowElements.slice(0, 15),
    smallTapTargets: smallTapTargets.slice(0, 20),
    tinyText: tinyText.slice(0, 15),
    tinyInputs,
  };
}

async function scrollThrough(tab: import('playwright').Page) {
  await tab.evaluate(async () => {
    const step = window.innerHeight * 0.8;
    for (let y = 0; y < document.body.scrollHeight; y += step) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 150));
    }
    window.scrollTo(0, 0);
  });
}

function snapshotDom(): DomSnapshot {
  const cssPath = (el: Element): string => {
    const parts: string[] = [];
    let cur: Element | null = el;
    while (cur && parts.length < 4) {
      if (cur.id) {
        parts.unshift('#' + CSS.escape(cur.id));
        break;
      }
      let part = cur.tagName.toLowerCase();
      const classes = [...cur.classList].filter((c) => !/^elementor-element-[a-f0-9]+$/.test(c)).slice(0, 2);
      if (classes.length) part += '.' + classes.map((c) => CSS.escape(c)).join('.');
      const parent: Element | null = cur.parentElement;
      if (parent) {
        const sameTag = [...parent.children].filter((c) => c.tagName === cur!.tagName);
        if (sameTag.length > 1) part += `:nth-of-type(${sameTag.indexOf(cur) + 1})`;
      }
      parts.unshift(part);
      cur = parent;
    }
    return parts.join(' > ');
  };

  const isVisible = (el: Element) =>
    el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';

  const links: LinkInfo[] = [...document.querySelectorAll('a')].map((a) => ({
    href: a.getAttribute('href'),
    resolved: a.href,
    text: (a.textContent || a.getAttribute('aria-label') || a.querySelector('img')?.alt || '').trim().replace(/\s+/g, ' ').slice(0, 80),
    selector: cssPath(a),
    visible: isVisible(a),
    isToggle:
      a.hasAttribute('aria-controls') ||
      ['button', 'tab'].includes(a.getAttribute('role') ?? '') ||
      a.hasAttribute('data-toggle') ||
      a.hasAttribute('data-bs-toggle') ||
      a.closest('[role="tablist"], .elementor-tabs, .e-n-tabs, .elementor-accordion, .accordion, .menu-item-has-children > a') !== null,
    looksLikeCta: /btn|button|cta/i.test(a.getAttribute('class') ?? ''),
  }));

  const foldLine = window.innerHeight;
  const images: ImageInfo[] = [];
  for (const img of document.querySelectorAll('img')) {
    const rect = img.getBoundingClientRect();
    const src = img.currentSrc || img.src;
    if (!src || src.startsWith('data:')) continue;
    images.push({
      src,
      kind: 'img',
      selector: cssPath(img),
      alt: img.getAttribute('alt'),
      hasWidthAttr: img.hasAttribute('width'),
      hasHeightAttr: img.hasAttribute('height'),
      naturalWidth: img.naturalWidth,
      naturalHeight: img.naturalHeight,
      renderedWidth: Math.round(rect.width),
      renderedHeight: Math.round(rect.height),
      loading: img.getAttribute('loading'),
      aboveFold: rect.top + window.scrollY < foldLine,
      complete: img.complete,
    });
  }
  for (const el of document.querySelectorAll('body *')) {
    const bg = getComputedStyle(el).backgroundImage;
    if (!bg || bg === 'none') continue;
    for (const match of bg.matchAll(/url\(["']?(.*?)["']?\)/g)) {
      if (match[1].startsWith('data:')) continue;
      const rect = el.getBoundingClientRect();
      images.push({
        src: new URL(match[1], location.href).href,
        kind: 'background',
        selector: cssPath(el),
        alt: null,
        hasWidthAttr: true,
        hasHeightAttr: true,
        naturalWidth: 0,
        naturalHeight: 0,
        renderedWidth: Math.round(rect.width),
        renderedHeight: Math.round(rect.height),
        loading: null,
        aboveFold: rect.top + window.scrollY < foldLine,
        complete: true,
      });
    }
  }

  const bodyClone = document.body.cloneNode(true) as HTMLElement;
  bodyClone.querySelectorAll('script, style, noscript, template').forEach((n) => n.remove());

  const dl = (window as unknown as { dataLayer?: unknown[] }).dataLayer;
  const dataLayer = Array.isArray(dl)
    ? dl.map((item) => {
        const value = Object.prototype.toString.call(item) === '[object Arguments]' ? Array.from(item as ArrayLike<unknown>) : item;
        try {
          return JSON.parse(JSON.stringify(value));
        } catch {
          return String(value);
        }
      })
    : null;

  const headings: HeadingInfo[] = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6')].map((h) => ({
    level: Number(h.tagName[1]),
    text: (h.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 120),
  }));

  const metaContent = (selector: string) => document.querySelector(selector)?.getAttribute('content')?.trim() ?? null;
  const prefixed = (attr: 'property' | 'name', prefix: string): Record<string, string> => {
    const out: Record<string, string> = {};
    for (const m of document.querySelectorAll(`meta[${attr}^="${prefix}"]`)) {
      const key = m.getAttribute(attr)!;
      const content = m.getAttribute('content')?.trim();
      if (content) out[key] = content;
    }
    return out;
  };

  const jsonLd = [...document.querySelectorAll('script[type="application/ld+json"]')].map((s) => {
    const raw = (s.textContent ?? '').trim();
    try {
      const parsed = JSON.parse(raw);
      const nodes = Array.isArray(parsed) ? parsed : parsed['@graph'] ?? [parsed];
      const types = (Array.isArray(nodes) ? nodes : [nodes]).flatMap((n: any) => (n && n['@type'] ? [n['@type']].flat() : []));
      return { raw: raw.slice(0, 2000), valid: true, types: types.map(String) };
    } catch {
      return { raw: raw.slice(0, 2000), valid: false, types: [] };
    }
  });

  const title = document.querySelector('title')?.textContent?.trim() ?? null;
  const metaDescription = metaContent('meta[name="description"]');
  const seo: SeoData = {
    title,
    titleLength: title?.length ?? 0,
    metaDescription,
    metaDescriptionLength: metaDescription?.length ?? 0,
    canonical: document.querySelector('link[rel="canonical"]')?.getAttribute('href') ?? null,
    robotsMeta: metaContent('meta[name="robots"]'),
    viewportMeta: metaContent('meta[name="viewport"]'),
    lang: document.documentElement.getAttribute('lang'),
    charset: document.querySelector('meta[charset]')?.getAttribute('charset') ?? null,
    h1Count: document.querySelectorAll('h1').length,
    og: prefixed('property', 'og:'),
    twitter: prefixed('name', 'twitter:'),
    favicon: !!document.querySelector('link[rel~="icon"]'),
    appleTouchIcon: !!document.querySelector('link[rel="apple-touch-icon"]'),
    jsonLd,
    hreflang: [...document.querySelectorAll('link[rel="alternate"][hreflang]')].map((l) => l.getAttribute('hreflang')!).filter(Boolean),
  };

  return {
    text: (bodyClone.textContent ?? '').replace(/\s+/g, ' ').trim(),
    links,
    images,
    headings,
    seo,
    elementIds: [...document.querySelectorAll('[id]')].map((el) => el.id),
    inlineScripts: [...document.querySelectorAll('script:not([src])')].map((s) => (s.textContent ?? '').slice(0, 20_000)),
    noscriptHtml: [...document.querySelectorAll('noscript')].map((n) => n.textContent ?? ''),
    dataLayer,
  };
}
