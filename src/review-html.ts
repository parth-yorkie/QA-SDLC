import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { renderHtml } from './report-html.js';
import { countBySeverity, verdictFor, type PageResult } from './report.js';
import type { Finding } from './types.js';
import type { RunDiff } from './diff.js';

interface FindingsFile {
  project: string;
  startedAt: string;
  results: PageResult[];
}

interface AiFindingsFile {
  page?: string;
  findings?: Finding[];
}

/** Merge engine + AI findings and write shareable qa-review.html (+ refresh report.html). */
export async function buildReviewHtml(outDir: string) {
  const dir = resolve(outDir);
  const raw = JSON.parse(await readFile(resolve(dir, 'findings.json'), 'utf8')) as FindingsFile;
  const results = structuredClone(raw.results);

  let aiExtra = 0;
  try {
    const ai = JSON.parse(await readFile(resolve(dir, 'ai-findings.json'), 'utf8')) as AiFindingsFile;
    const aiFindings = ai.findings ?? [];
    if (aiFindings.length) {
      const target = results.find((r) => r.name === ai.page) ?? results[0];
      if (target) {
        target.findings = [...target.findings, ...aiFindings];
        target.counts = countBySeverity(target.findings);
        target.verdict = verdictFor(target.counts);
        aiExtra = aiFindings.length;
      }
    }
  } catch {
    /* no AI findings yet */
  }

  let diff: RunDiff | null | undefined = undefined;
  try {
    diff = JSON.parse(await readFile(resolve(dir, 'diff.json'), 'utf8')) as RunDiff;
  } catch {
    diff = null;
  }

  const startedAt = new Date(raw.startedAt);
  const subtitle =
    aiExtra > 0
      ? `Full review — automated checks + ${aiExtra} AI finding(s) (visual, copy, requirements)`
      : 'Automated checks (run again after adding ai-findings.json to include AI review)';

  const htmlOpts = {
    title: 'QA Review',
    subtitle,
    project: raw.project,
    results,
    outDir: dir,
    startedAt,
    diff,
  };

  await writeFile(resolve(dir, 'qa-review.html'), renderHtml(htmlOpts));
  await writeFile(resolve(dir, 'report.html'), renderHtml({ ...htmlOpts, title: 'QA Report', subtitle: 'Automated engine results' }));

  return { qaReviewPath: resolve(dir, 'qa-review.html'), reportPath: resolve(dir, 'report.html'), aiExtra };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = process.argv[2];
  if (!dir) {
    console.error('Usage: npm run review-html -- qa-output/<project>/<timestamp>');
    process.exit(2);
  }
  buildReviewHtml(dir)
    .then((r) => {
      console.log(`report.html  → ${r.reportPath}`);
      console.log(`qa-review.html → ${r.qaReviewPath}${r.aiExtra ? ` (${r.aiExtra} AI findings merged)` : ''}`);
    })
    .catch((err) => {
      console.error(err.message);
      process.exit(2);
    });
}