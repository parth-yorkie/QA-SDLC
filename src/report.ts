import { dirname, relative } from 'node:path';
import { SEVERITY_ORDER, type Finding, type HeadingInfo, type SeoData, type Severity, type TrackerHit } from './types.js';
import type { ProjectConfig } from './config.js';
import { buildSeoSnapshot } from './seo-snapshot.js';
import type { RunDiff } from './diff.js';

export type Verdict = 'PASS' | 'PASS WITH ISSUES' | 'FAIL';

export interface PageResult {
  name: string;
  url: string;
  verdict: Verdict;
  counts: Record<Severity, number>;
  findings: Finding[];
  trackers: TrackerHit[];
  otherThirdPartyHosts: string[];
  screenshot: string;
  consoleErrors: string[];
  responsiveSummary?: string;
  perfSummary?: string;
  seo?: SeoData;
  headings?: HeadingInfo[];
  environment?: ProjectConfig['environment'];
  error?: string;
}

export function countBySeverity(findings: Finding[]): Record<Severity, number> {
  const counts = Object.fromEntries(SEVERITY_ORDER.map((s) => [s, 0])) as Record<Severity, number>;
  for (const f of findings) counts[f.severity]++;
  return counts;
}

export function verdictFor(counts: Record<Severity, number>): Verdict {
  if (counts.critical > 0 || counts.high >= 3) return 'FAIL';
  if (counts.high > 0 || counts.medium > 0) return 'PASS WITH ISSUES';
  return 'PASS';
}

const ICON: Record<Verdict, string> = { PASS: '✅', 'PASS WITH ISSUES': '⚠️', FAIL: '❌' };

export function renderMarkdown(project: string, results: PageResult[], outDir: string, startedAt: Date, diff?: RunDiff | null): string {
  const lines: string[] = [];
  lines.push(`# QA report — ${project}`, '');
  lines.push(`Run: ${startedAt.toISOString().replace('T', ' ').slice(0, 16)} UTC · Checks: placeholder links & content, broken links, images, responsiveness, SEO, GTM/GA4 & third-party tracking`, '');
  lines.push('| Page | Verdict | Critical | High | Medium | Low |', '|---|---|---|---|---|---|');
  for (const r of results) {
    lines.push(`| [${r.name}](${r.url}) | ${ICON[r.verdict]} ${r.verdict} | ${r.counts.critical} | ${r.counts.high} | ${r.counts.medium} | ${r.counts.low} |`);
  }
  lines.push('', 'Verdict rules: **FAIL** = any Critical or 3+ High · **PASS WITH ISSUES** = some High or Medium · **PASS** = Low/none.', '');

  lines.push(...renderDiffSection(diff));

  for (const r of results) {
    lines.push('---', '', `## ${r.name} — ${ICON[r.verdict]} ${r.verdict}`, '', `URL: ${r.url}`, '');
    if (r.error) {
      lines.push(`**The page could not be checked:** ${r.error}`, '');
      continue;
    }
    if (r.screenshot) {
      const pageFolder = dirname(relative(outDir, r.screenshot));
      lines.push(`Proof (HTML **See Proof** popup): \`${pageFolder}/proofs/\` · full-page fallback \`${relative(outDir, r.screenshot)}\``, '');
    }
    if (r.responsiveSummary) lines.push(`Responsive breakpoints tested: ${r.responsiveSummary}`, '');
    if (r.perfSummary) lines.push(`Core Web Vitals: ${r.perfSummary}`, '');

    if (r.seo) {
      const snap = buildSeoSnapshot(r.seo, r.environment ?? 'production', r.headings ?? [], r.findings.filter((f) => f.checker === 'seo'));
      const icon = (s: string) => (s === 'ok' ? '✅' : s === 'warn' ? '⚠️' : '❌');
      lines.push('### Technical SEO snapshot', '');
      lines.push('| Check | Status |', '|---|---|');
      for (const row of snap) lines.push(`| ${row.label} | ${icon(row.status)} ${row.detail} |`);
      lines.push('', '_Content, AEO/GEO, and robots.txt: use the wp-qa AI review._', '');
    }

    if (r.findings.length === 0) lines.push('No issues found by the automated checks.', '');
    for (const severity of SEVERITY_ORDER) {
      const group = r.findings.filter((f) => f.severity === severity);
      if (!group.length) continue;
      lines.push(`### ${severity[0].toUpperCase() + severity.slice(1)} (${group.length})`, '');
      for (const f of group) {
        lines.push(`**${f.id} · ${f.title}**`, '');
        if (f.location?.selector) lines.push(`- Element: \`${f.location.selector}\``);
        if (f.location?.url) lines.push(`- URL: ${f.location.url}`);
        if (f.expected) lines.push(`- Expected: ${f.expected}`);
        if (f.actual) lines.push(`- Actual: ${f.actual}`);
        if (f.evidence?.length) lines.push(`- All occurrences: ${f.evidence.map((e) => `\`${e}\``).join(', ')}`);
        lines.push(`- Fix: ${f.recommendation}`, '');
      }
    }

    lines.push('### Tracking & third-party inventory', '');
    lines.push('_Everything below loaded on a fresh visit with no cookie-banner interaction._', '');
    if (r.trackers.length) {
      lines.push('| Service | Category | IDs | Requests |', '|---|---|---|---|');
      for (const t of r.trackers) lines.push(`| ${t.name} | ${t.category} | ${t.ids.join(', ') || '—'} | ${t.requests} |`);
    } else {
      lines.push('No known tracking or third-party services detected.');
    }
    if (r.otherThirdPartyHosts.length) {
      lines.push('', `Other third-party hosts contacted (not recognised — review manually): ${r.otherThirdPartyHosts.map((h) => `\`${h}\``).join(', ')}`);
    }
    if (r.consoleErrors.length) {
      lines.push('', `### JavaScript console errors (${r.consoleErrors.length})`, '');
      for (const e of r.consoleErrors.slice(0, 10)) lines.push(`- \`${e.slice(0, 200).replace(/`/g, "'")}\``);
    }
    lines.push('');
  }
  return lines.join('\n');
}

function renderDiffSection(diff?: RunDiff | null): string[] {
  const lines: string[] = [];
  if (diff === undefined) return lines;
  if (diff === null) {
    lines.push('## Change since last run', '', 'No previous run to compare. This is the first report for this project.', '');
    return lines;
  }

  const when = String(diff.baselineStartedAt).replace('T', ' ').slice(0, 16);
  lines.push('## Change since last run', '');
  lines.push(`Compared with the run from ${when} UTC.`, '');
  lines.push('| New | Fixed | Still open |', '|---|---|---|');
  lines.push(`| ${diff.added} | ${diff.fixed} | ${diff.unchanged} |`, '');

  for (const page of diff.pages) {
    if (page.added.length === 0 && page.fixed.length === 0) continue;
    lines.push(`### ${page.page}`, '');
    if (page.fixed.length) {
      lines.push(`**Fixed (${page.fixed.length})**`, '');
      for (const f of page.fixed) lines.push(`- ${f.id} · ${f.title}`);
      lines.push('');
    }
    if (page.added.length) {
      lines.push(`**New (${page.added.length})**`, '');
      for (const f of page.added) lines.push(`- ${f.id} · ${f.title}`);
      lines.push('');
    }
  }
  if (diff.added === 0 && diff.fixed === 0) {
    lines.push('No change: every finding from the previous run is still open, and nothing new appeared.', '');
  }
  return lines;
}
