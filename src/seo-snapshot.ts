import type { ProjectConfig } from './config.js';
import type { Finding, HeadingInfo, SeoData } from './types.js';

export type SeoSnapshotStatus = 'ok' | 'warn' | 'fail';

export interface SeoSnapshotRow {
  label: string;
  status: SeoSnapshotStatus;
  detail: string;
}

function firstHeadingSkip(headings: HeadingInfo[]): { from: number; to: number; text: string } | null {
  let prev = 0;
  for (const h of headings) {
    if (prev && h.level > prev + 1) return { from: prev, to: h.level, text: h.text };
    prev = h.level;
  }
  return null;
}

/** At-a-glance technical SEO rows (same rules as checkSeo; always shown in HTML). */
export function buildSeoSnapshot(
  seo: SeoData,
  environment: ProjectConfig['environment'],
  headings: HeadingInfo[],
  seoFindings: Finding[],
): SeoSnapshotRow[] {
  const rows: SeoSnapshotRow[] = [];
  const push = (label: string, status: SeoSnapshotStatus, detail: string) => rows.push({ label, status, detail });

  if (!seo.title) push('Title', 'fail', 'Missing <title>');
  else if (seo.titleLength < 15) push('Title', 'warn', `${seo.titleLength} chars — very short`);
  else if (seo.titleLength > 65) push('Title', 'warn', `${seo.titleLength} chars — may truncate in SERPs`);
  else push('Title', 'ok', `${seo.titleLength} chars`);

  if (!seo.metaDescription) push('Meta description', 'warn', 'Missing');
  else if (seo.metaDescriptionLength < 70) push('Meta description', 'warn', `${seo.metaDescriptionLength} chars — short`);
  else if (seo.metaDescriptionLength > 170) push('Meta description', 'warn', `${seo.metaDescriptionLength} chars — may truncate`);
  else push('Meta description', 'ok', `${seo.metaDescriptionLength} chars`);

  if (seo.h1Count === 0) push('H1', 'fail', 'None found');
  else if (seo.h1Count > 1) push('H1', 'warn', `${seo.h1Count} H1 elements`);
  else push('H1', 'ok', 'Exactly one');

  const skip = firstHeadingSkip(headings);
  if (skip) push('Heading order', 'warn', `Skip H${skip.from} → H${skip.to} (“${skip.text.slice(0, 40)}”)`);
  else push('Heading order', 'ok', 'No level skips');

  push('Canonical', seo.canonical ? 'ok' : 'warn', seo.canonical ?? 'Not set');

  const robots = (seo.robotsMeta ?? '').toLowerCase();
  const noindex = robots.includes('noindex');
  if (environment === 'production' && noindex) {
    push('Indexability', 'fail', `noindex on production (${seo.robotsMeta})`);
  } else if (environment === 'staging' && !noindex) {
    push('Indexability', 'warn', 'Staging is indexable — use noindex');
  } else {
    push('Indexability', 'ok', seo.robotsMeta ? seo.robotsMeta : 'No robots meta (indexable)');
  }

  push('Viewport', seo.viewportMeta ? 'ok' : 'fail', seo.viewportMeta ? 'Present' : 'Missing');
  push('Lang', seo.lang ? 'ok' : 'warn', seo.lang ?? 'Missing on <html>');
  push('Charset', seo.charset ? 'ok' : 'warn', seo.charset ?? 'Missing');

  const missingOg = ['og:title', 'og:description', 'og:image'].filter((k) => !seo.og[k]);
  const w = Number(seo.og['og:image:width'] ?? 0);
  const h = Number(seo.og['og:image:height'] ?? 0);
  let ogDetail = missingOg.length ? `Missing: ${missingOg.join(', ')}` : 'og:title, og:description, og:image';
  if (!missingOg.length && w && h && (w < 600 || h < 315)) {
    ogDetail += ` · image ${w}×${h} (aim ~1200×630)`;
    push('Open Graph', 'warn', ogDetail);
  } else if (missingOg.length) push('Open Graph', 'warn', ogDetail);
  else push('Open Graph', 'ok', ogDetail + (w && h ? ` · ${w}×${h}` : ''));

  push('Favicon', seo.favicon ? 'ok' : 'warn', seo.favicon ? 'Detected' : 'Not found');

  const invalid = seo.jsonLd.filter((b) => !b.valid);
  const types = [...new Set(seo.jsonLd.flatMap((b) => b.types))];
  if (invalid.length) push('Structured data', 'warn', `${invalid.length} invalid JSON-LD block(s)`);
  else if (seo.jsonLd.length === 0) push('Structured data', 'warn', 'No JSON-LD');
  else push('Structured data', 'ok', types.slice(0, 6).join(', ') + (types.length > 6 ? '…' : ''));

  if (seo.hreflang.length) push('Hreflang', 'ok', `${seo.hreflang.length} alternate(s)`);

  const seoIssueCount = seoFindings.length;
  if (seoIssueCount) {
    push(
      'Automated SEO findings',
      seoFindings.some((f) => f.severity === 'critical' || f.severity === 'high') ? 'fail' : 'warn',
      `${seoIssueCount} in report (${seoFindings.map((f) => f.id).join(', ')})`,
    );
  }

  return rows;
}