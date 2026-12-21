import type { ProjectConfig } from '../config.js';
import type { CheckResult, Finding, HeadingInfo, PageCapture } from '../types.js';

type NewFinding = Omit<Finding, 'id'>;

export function checkSeo(page: PageCapture, config: ProjectConfig): CheckResult {
  const findings: NewFinding[] = [];
  const seo = page.seo;
  const add = (f: Omit<NewFinding, 'checker'>) => findings.push({ checker: 'seo', ...f });

  // --- Title ---
  if (!seo.title) {
    add({ severity: 'high', title: 'Missing <title> tag', recommendation: 'Set a unique page title (~50–60 chars). In WordPress this is usually the SEO plugin title template (Yoast/Rank Math) or the page SEO title field.' });
  } else if (seo.titleLength < 15) {
    add({ severity: 'medium', title: `Title is very short (${seo.titleLength} chars)`, actual: seo.title, expected: '~50–60 characters', recommendation: 'Expand the title with the primary keyword and brand.' });
  } else if (seo.titleLength > 65) {
    add({ severity: 'low', title: `Title may be truncated in search results (${seo.titleLength} chars)`, actual: seo.title, expected: '≤ ~60 characters', recommendation: 'Shorten the title so it is not cut off in SERPs.' });
  }

  // --- Meta description ---
  if (!seo.metaDescription) {
    add({ severity: 'medium', title: 'Missing meta description', recommendation: 'Add a compelling meta description (~120–160 chars). Search engines will otherwise auto-generate one.' });
  } else if (seo.metaDescriptionLength < 70) {
    add({ severity: 'low', title: `Meta description is short (${seo.metaDescriptionLength} chars)`, actual: seo.metaDescription, expected: '~120–160 characters', recommendation: 'Expand it to better use the SERP snippet space.' });
  } else if (seo.metaDescriptionLength > 170) {
    add({ severity: 'low', title: `Meta description may be truncated (${seo.metaDescriptionLength} chars)`, expected: '≤ ~160 characters', recommendation: 'Trim the description so it is not cut off.' });
  }

  // --- Headings ---
  if (seo.h1Count === 0) {
    add({ severity: 'high', title: 'Page has no H1 heading', recommendation: 'Add exactly one H1 that describes the page. Many page builders output the title as a styled div — make sure it is a real <h1>.' });
  } else if (seo.h1Count > 1) {
    add({ severity: 'medium', title: `Page has ${seo.h1Count} H1 headings`, expected: 'Exactly one H1', actual: `${seo.h1Count} H1 elements`, recommendation: 'Keep one H1 and demote the others to H2/H3.' });
  }
  const skip = firstHeadingSkip(page.headings);
  if (skip) {
    add({ severity: 'low', title: `Heading level skips from H${skip.from} to H${skip.to}`, location: { selector: `heading: "${skip.text}"` }, expected: 'Sequential heading levels (no jumps)', recommendation: 'Fix the heading order so levels do not skip; this helps screen readers and SEO.' });
  }

  // --- Canonical ---
  if (!seo.canonical) {
    add({ severity: 'low', title: 'No canonical URL', recommendation: 'Add a self-referential <link rel="canonical">. WordPress SEO plugins add this automatically — check it is enabled.' });
  }

  // --- Robots / indexability (environment-aware) ---
  const robots = (seo.robotsMeta ?? '').toLowerCase();
  const noindex = robots.includes('noindex');
  if (config.environment === 'production' && noindex) {
    add({ severity: 'critical', title: 'Production page is set to noindex', actual: `robots: ${seo.robotsMeta}`, expected: 'indexable (no noindex)', recommendation: 'Remove noindex. Check Settings → Reading → "Discourage search engines" is OFF, and the SEO plugin is not set to noindex this page.' });
  }
  if (config.environment === 'staging' && !noindex) {
    add({ severity: 'medium', title: 'Staging page is indexable (no noindex)', actual: seo.robotsMeta ? `robots: ${seo.robotsMeta}` : 'no robots meta', expected: 'noindex on staging', recommendation: 'Set staging to noindex (or enable "Discourage search engines") so it does not get indexed and outrank production.' });
  }

  // --- Viewport / lang / charset ---
  if (!seo.viewportMeta) add({ severity: 'high', title: 'Missing responsive viewport meta tag', expected: '<meta name="viewport" content="width=device-width, initial-scale=1">', recommendation: 'Add the viewport meta tag or the page will not render responsively on mobile.' });
  if (!seo.lang) add({ severity: 'low', title: 'Missing lang attribute on <html>', recommendation: 'Set <html lang="en"> (or the correct language) for accessibility and SEO.' });
  if (!seo.charset) add({ severity: 'low', title: 'Missing <meta charset>', recommendation: 'Add <meta charset="utf-8"> as the first element in <head>.' });

  // --- Open Graph / social ---
  const missingOg = ['og:title', 'og:description', 'og:image'].filter((k) => !seo.og[k]);
  if (missingOg.length) {
    add({ severity: 'medium', title: `Missing Open Graph tags: ${missingOg.join(', ')}`, expected: 'og:title, og:description, og:image (1200×630), og:url', actual: Object.keys(seo.og).join(', ') || 'none', recommendation: 'Add Open Graph tags so shared links show a proper title, description and image. SEO plugins generate these.' });
  }
  if (!seo.favicon) add({ severity: 'low', title: 'No favicon detected', recommendation: 'Add a favicon via Appearance → Customize → Site Icon.' });

  // --- Structured data ---
  const invalid = seo.jsonLd.filter((b) => !b.valid);
  if (invalid.length) {
    add({ severity: 'medium', title: `${invalid.length} JSON-LD structured-data block(s) are invalid JSON`, actual: invalid[0].raw.slice(0, 160), recommendation: 'Fix the malformed JSON-LD. Invalid blocks are ignored by search engines and can break rich results.' });
  }
  if (seo.jsonLd.length === 0) {
    add({ severity: 'low', title: 'No structured data (JSON-LD) found', recommendation: 'Add schema.org JSON-LD appropriate to the page (Organization/WebSite site-wide; Article, Product, FAQPage, BreadcrumbList, LocalBusiness as relevant) for rich results and AEO.' });
  }

  return { findings };
}

function firstHeadingSkip(headings: HeadingInfo[]): { from: number; to: number; text: string } | null {
  let prev = 0;
  for (const h of headings) {
    if (prev && h.level > prev + 1) return { from: prev, to: h.level, text: h.text };
    prev = h.level;
  }
  return null;
}
