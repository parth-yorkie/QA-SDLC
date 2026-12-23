import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { loadConfig, configFromUrl, type ProjectConfig } from './config.js';
import { capturePage } from './capture.js';
import { checkPlaceholders } from './checkers/placeholders.js';
import { checkImages } from './checkers/images.js';
import { checkTracking } from './checkers/tracking.js';
import { checkSeo } from './checkers/seo.js';
import { checkResponsive } from './checkers/responsive.js';
import { checkLinks } from './checkers/links.js';
import { checkAccessibility } from './checkers/accessibility.js';
import { checkPerformance } from './checkers/performance.js';
import { checkRuntime } from './checkers/runtime.js';
import { checkWpHygiene } from './checkers/wphygiene.js';
import { countBySeverity, renderMarkdown, verdictFor, type PageResult } from './report.js';
import { buildReviewHtml } from './review-html.js';
import { captureFindingProofs } from './proof-capture.js';
import { diffRuns, findPreviousRun, loadRun, type RunDiff } from './diff.js';
import { SEVERITY_ORDER, type CheckResult, type Finding } from './types.js';

const ID_PREFIX: Record<string, string> = {
  placeholders: 'LNK',
  content: 'CNT',
  images: 'IMG',
  tracking: 'TRK',
  seo: 'SEO',
  responsive: 'RSP',
  links: 'URL',
  accessibility: 'A11Y',
  performance: 'PERF',
  runtime: 'RUN',
  'wp-hygiene': 'WP',
};

export async function run(options: { config: ProjectConfig; page?: string; headed?: boolean; outRoot?: string; baseline?: string }) {
  const config = options.config;
  const pages = options.page ? config.pages.filter((p) => p.name.toLowerCase() === options.page!.toLowerCase()) : config.pages;
  if (!pages.length) throw new Error(`No page named "${options.page}" in this project`);

  const startedAt = new Date();
  const stamp = startedAt.toISOString().replace(/[:T]/g, '-').slice(0, 19);
  const outDir = resolve(options.outRoot ?? 'qa-output', slug(config.project), stamp);
  await mkdir(outDir, { recursive: true });

  const browser = await chromium.launch({ headless: !options.headed });
  const results: PageResult[] = [];

  for (const page of pages) {
    const pageDir = join(outDir, slug(page.name));
    await mkdir(pageDir, { recursive: true });
    console.log(`→ ${page.name}: ${page.url}`);
    try {
      const capture = await capturePage(browser, config, page, pageDir);
      const checks: CheckResult[] = [
        checkPlaceholders(capture, config),
        checkImages(capture, config),
        checkTracking(capture, config),
        checkSeo(capture, config),
        checkResponsive(capture),
        checkAccessibility(capture),
        checkPerformance(capture),
        checkRuntime(capture),
        await checkLinks(capture, config),
        await checkWpHygiene(capture, config),
      ];

      const counters: Record<string, number> = {};
      const findings: Finding[] = checks
        .flatMap((c) => c.findings)
        .sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity))
        .map((f) => {
          const prefix = ID_PREFIX[f.checker] ?? 'GEN';
          counters[prefix] = (counters[prefix] ?? 0) + 1;
          return { id: `${prefix}-${String(counters[prefix]).padStart(3, '0')}`, ...f };
        });

      const proofMap = await captureFindingProofs(browser, config, page, pageDir, outDir, findings, capture.screenshot);
      for (const f of findings) {
        const proof = proofMap[f.id];
        if (proof) f.proofImage = proof;
      }

      const counts = countBySeverity(findings);
      const tracking = checks[2];
      results.push({
        name: page.name,
        url: page.url,
        verdict: verdictFor(counts),
        counts,
        findings,
        trackers: tracking.trackers ?? [],
        otherThirdPartyHosts: tracking.otherThirdPartyHosts ?? [],
        screenshot: capture.screenshot,
        consoleErrors: capture.consoleErrors,
        responsiveSummary: capture.responsive.map((s) => `${s.width}px ${s.scrollWidth > s.innerWidth + 2 ? '⚠️ overflow' : 'ok'}`).join(', '),
        perfSummary: perfSummary(capture.perf),
        seo: capture.seo,
        headings: capture.headings,
        environment: config.environment,
      });
      // Artifacts for the Claude judgment skills to read (DOM, text, links, images, network).
      const { screenshot, ...captureData } = capture;
      await writeFile(join(pageDir, 'capture.json'), JSON.stringify(captureData, null, 2));
      await writeFile(join(pageDir, 'capture-network.json'), JSON.stringify(capture.network, null, 2));
    } catch (err) {
      const counts = countBySeverity([]);
      counts.critical = 1;
      results.push({
        name: page.name,
        url: page.url,
        verdict: 'FAIL',
        counts,
        findings: [],
        trackers: [],
        otherThirdPartyHosts: [],
        screenshot: '',
        consoleErrors: [],
        error: (err as Error).message,
      });
    }
  }
  await browser.close();

  await writeFile(join(outDir, 'findings.json'), JSON.stringify({ project: config.project, startedAt, results }, null, 2));

  const diff = await computeDiff(options, outDir, stamp, results);
  if (diff) await writeFile(join(outDir, 'diff.json'), JSON.stringify(diff, null, 2));

  const reportPath = join(outDir, 'report.md');
  await writeFile(reportPath, renderMarkdown(config.project, results, outDir, startedAt, diff ?? null));

  const html = await buildReviewHtml(outDir);

  for (const r of results) {
    console.log(`  ${r.verdict.padEnd(16)} ${r.name}  (critical ${r.counts.critical}, high ${r.counts.high}, medium ${r.counts.medium}, low ${r.counts.low})${r.error ? `  error: ${r.error}` : ''}`);
  }
  if (diff) {
    console.log(`  vs last run: ${diff.added} new, ${diff.fixed} fixed, ${diff.unchanged} still open`);
  } else {
    console.log('  vs last run: first run for this project (nothing to compare)');
  }
  console.log(`\nReport: ${reportPath}`);
  console.log(`Share:  ${html.reportPath}`);
  console.log(`        ${html.qaReviewPath}`);
  return results;
}

async function computeDiff(
  options: { baseline?: string; outRoot?: string },
  outDir: string,
  stamp: string,
  results: PageResult[],
): Promise<RunDiff | undefined> {
  try {
    const baselineDir = options.baseline
      ? (await loadRun(options.baseline)).dir
      : await findPreviousRun(dirname(outDir), stamp);
    if (!baselineDir) return undefined;
    const { snapshot } = await loadRun(baselineDir);
    return diffRuns(snapshot, results, baselineDir);
  } catch (err) {
    console.error(`Could not compare with the previous run: ${(err as Error).message}`);
    return undefined;
  }
}

function perfSummary(p: import('./types.js').PerfMetrics) {
  const s = (v: number | null) => (v == null ? 'n/a' : `${(v / 1000).toFixed(2)}s`);
  return `LCP ${s(p.lcp)}, CLS ${p.cls ?? 'n/a'}, TTFB ${s(p.ttfb)}, FCP ${s(p.fcp)}, ${(p.transferBytes / 1_000_000).toFixed(1)} MB, ${p.requestCount} requests`;
}

function slug(text: string) {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'page';
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values } = parseArgs({
    options: {
      project: { type: 'string', short: 'p' },
      url: { type: 'string', short: 'u' },
      name: { type: 'string' },
      figma: { type: 'string' },
      gtm: { type: 'string' },
      ga4: { type: 'string' },
      width: { type: 'string' },
      page: { type: 'string' },
      headed: { type: 'boolean', default: false },
      baseline: { type: 'string' },
    },
  });
  const usage =
    'Usage:\n' +
    '  npm run qa -- --project projects/<client>.yaml [--page "Home"] [--headed] [--baseline <run-folder>]\n' +
    '  npm run qa -- --url https://site.com/ [--name Home] [--figma <url>] [--gtm GTM-XXX] [--ga4 G-XXX] [--width 1440]';
  if (!values.project && !values.url) {
    console.error(usage);
    process.exit(2);
  }

  (async () =>
    run({
      config: values.project
        ? await loadConfig(values.project)
        : configFromUrl({ url: values.url!, name: values.name, figma: values.figma, gtm: values.gtm, ga4: values.ga4, width: values.width ? Number(values.width) : undefined }),
      page: values.page,
      headed: values.headed,
      baseline: values.baseline,
    }))()
    .then((results) => process.exit(results.some((r) => r.verdict === 'FAIL') ? 1 : 0))
    .catch((err) => {
      console.error(err.message);
      process.exit(2);
    });
}
