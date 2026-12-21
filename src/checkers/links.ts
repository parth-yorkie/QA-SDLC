import type { ProjectConfig } from '../config.js';
import type { CheckResult, Finding, LinkInfo, PageCapture } from '../types.js';

type NewFinding = Omit<Finding, 'id'>;

const UA = 'Mozilla/5.0 (compatible; wp-qa-agent/0.1; +link-check)';
const TIMEOUT_MS = 15_000;
const CONCURRENCY = 8;

interface LinkOutcome {
  url: string;
  status?: number;
  failed?: string;
  hops: number;
  finalUrl: string;
  loop?: boolean;
}

export async function checkLinks(page: PageCapture, config: ProjectConfig): Promise<CheckResult> {
  if (!config.links.check) return { findings: [] };

  const pageIsHttps = page.finalUrl.startsWith('https:');
  const forbidden = config.links.forbidden_hosts;

  // Group the real, checkable anchor links by resolved URL (one HTTP request per unique URL).
  const byUrl = new Map<string, LinkInfo[]>();
  for (const link of page.links) {
    const href = link.href?.trim();
    if (!href || href.startsWith('#') || /^(mailto|tel|javascript):/i.test(href)) continue;
    let url: URL;
    try {
      url = new URL(link.resolved);
    } catch {
      continue;
    }
    if (!/^https?:$/.test(url.protocol)) continue;
    // Skip hosts the placeholder checker already flags, to avoid double-reporting.
    if (forbidden.some((h) => url.hostname === h || url.hostname.endsWith('.' + h))) continue;
    byUrl.set(url.href, [...(byUrl.get(url.href) ?? []), link]);
  }

  const urls = [...byUrl.keys()];
  const outcomes = await mapPool(urls, CONCURRENCY, checkOne);

  const findings: NewFinding[] = [];
  for (const outcome of outcomes) {
    const links = byUrl.get(outcome.url)!;
    const anchorText = links.find((l) => l.text)?.text || '(no text)';
    const selectors = links.map((l) => l.selector);
    const onCta = links.some((l) => l.looksLikeCta);
    const visible = links.some((l) => l.visible);
    const where = { selector: selectors[0], url: outcome.url };
    const count = links.length > 1 ? ` — linked ${links.length}× on the page` : '';

    if (outcome.failed) {
      findings.push({
        checker: 'links',
        severity: onCta || visible ? 'high' : 'medium',
        title: `Link is unreachable: "${anchorText}"${count}`,
        location: where,
        actual: outcome.failed,
        evidence: selectors.length > 1 ? selectors : undefined,
        recommendation: 'The destination did not respond (DNS failure, timeout, or connection refused). Fix the URL or confirm the target site is up.',
      });
    } else if (outcome.status && outcome.status >= 400) {
      findings.push({
        checker: 'links',
        severity: outcome.status === 404 || onCta || visible ? 'high' : 'medium',
        title: `Broken link (HTTP ${outcome.status}): "${anchorText}"${count}`,
        location: where,
        expected: 'HTTP 200',
        actual: `HTTP ${outcome.status}${outcome.hops ? ` after ${outcome.hops} redirect(s)` : ''}`,
        evidence: selectors.length > 1 ? selectors : undefined,
        recommendation: outcome.status === 404 ? 'Update the link to the correct URL, or add a redirect for the old one.' : 'Investigate the server response and fix the link or the target.',
      });
    } else if (outcome.loop) {
      findings.push({
        checker: 'links',
        severity: 'medium',
        title: `Redirect loop: "${anchorText}"`,
        location: where,
        actual: `Redirects never resolve (started at ${outcome.url})`,
        recommendation: 'Fix the redirect rule causing the loop.',
      });
    } else if (outcome.hops >= 3) {
      findings.push({
        checker: 'links',
        severity: 'low',
        title: `Long redirect chain (${outcome.hops} hops): "${anchorText}"`,
        location: where,
        actual: `${outcome.url} → … → ${outcome.finalUrl}`,
        recommendation: 'Point the link directly at the final URL to avoid redirect latency.',
      });
    } else if (pageIsHttps && outcome.url.startsWith('http:')) {
      findings.push({
        checker: 'links',
        severity: 'low',
        title: `Insecure http:// link on an HTTPS page: "${anchorText}"`,
        location: where,
        actual: outcome.url,
        recommendation: 'Use the https:// URL to avoid mixed-content and insecure navigation.',
      });
    }
  }

  return { findings };
}

async function checkOne(url: string): Promise<LinkOutcome> {
  let current = url;
  let hops = 0;
  const seen = new Set<string>([url]);

  for (let i = 0; i < 6; i++) {
    const res = await request(current);
    if (res.failed) {
      // Some servers reject HEAD; retry once with GET on the first hop.
      if (i === 0 && res.method === 'HEAD') {
        const getRes = await request(current, 'GET');
        if (!getRes.failed) {
          if (!isRedirect(getRes.status)) return { url, status: getRes.status, hops, finalUrl: current };
          current = resolveLocation(current, getRes.location);
          hops++;
          continue;
        }
      }
      return { url, failed: res.failed, hops, finalUrl: current };
    }
    if (!isRedirect(res.status) || !res.location) {
      return { url, status: res.status, hops, finalUrl: current };
    }
    current = resolveLocation(current, res.location);
    hops++;
    if (seen.has(current)) return { url, status: res.status, hops, finalUrl: current, loop: true };
    seen.add(current);
  }
  return { url, hops, finalUrl: current, loop: true };
}

interface RawResponse {
  status?: number;
  location?: string | null;
  failed?: string;
  method: 'HEAD' | 'GET';
}

async function request(url: string, method: 'HEAD' | 'GET' = 'HEAD'): Promise<RawResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { method, redirect: 'manual', signal: controller.signal, headers: { 'user-agent': UA, accept: '*/*' } });
    return { status: res.status, location: res.headers.get('location'), method };
  } catch (err) {
    const msg = (err as Error).name === 'AbortError' ? `timed out after ${TIMEOUT_MS / 1000}s` : (err as Error).message;
    return { failed: msg, method };
  } finally {
    clearTimeout(timer);
  }
}

function isRedirect(status?: number) {
  return status != null && status >= 300 && status < 400;
}

function resolveLocation(base: string, location?: string | null) {
  try {
    return new URL(location ?? '', base).href;
  } catch {
    return base;
  }
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}
