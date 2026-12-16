import { join } from 'node:path';
import type { Browser, Request } from 'playwright';
import type { ProjectConfig, PageConfig } from './config.js';
import type { ImageInfo, LinkInfo, NetworkEntry, PageCapture } from './types.js';

interface DomSnapshot {
  text: string;
  links: LinkInfo[];
  images: ImageInfo[];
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
  const capture: PageCapture = {
    name: page.name,
    url: page.url,
    finalUrl: tab.url(),
    html: await tab.content(),
    ...dom,
    network: [...entries.values()],
    screenshot,
    consoleErrors,
  };

  await context.close();
  return capture;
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

  return {
    text: (bodyClone.textContent ?? '').replace(/\s+/g, ' ').trim(),
    links,
    images,
    elementIds: [...document.querySelectorAll('[id]')].map((el) => el.id),
    inlineScripts: [...document.querySelectorAll('script:not([src])')].map((s) => (s.textContent ?? '').slice(0, 20_000)),
    noscriptHtml: [...document.querySelectorAll('noscript')].map((n) => n.textContent ?? ''),
    dataLayer,
  };
}
