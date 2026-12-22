import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { join, resolve, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parse } from 'yaml';
import { loadConfig, configFromUrl } from './config.js';
import { run } from './cli.js';
import type { Finding } from './types.js';

interface ExpectItem {
  checker?: string;
  match: string;
  id?: string;
}
interface Expectations {
  minRecall: number;
  expect: ExpectItem[];
  allow: string[];
}
interface EvalCase {
  name: string;
  fixture?: boolean;
  project?: string;
  url?: string;
  page?: string;
  expected: string;
  aiFindings?: string;
}
interface CaseResult {
  name: string;
  total: number;
  matched: number;
  recall: number;
  minRecall: number;
  missed: ExpectItem[];
  unexpected: Finding[];
  findingCount: number;
  aiFindingCount: number;
  aiFindingsMissing: boolean;
  pass: boolean;
}

async function loadAiFindings(path: string): Promise<{ findings: Finding[]; missing: boolean }> {
  try {
    const raw = JSON.parse(await readFile(path, 'utf8'));
    return { findings: Array.isArray(raw.findings) ? raw.findings : [], missing: false };
  } catch {
    return { findings: [], missing: true };
  }
}

function prefixOf(f: Finding) {
  return f.id.split('-')[0];
}

function findingMatches(f: Finding, item: ExpectItem): boolean {
  if (item.checker && prefixOf(f).toUpperCase() !== item.checker.toUpperCase()) return false;
  return new RegExp(item.match, 'i').test(f.title);
}

async function loadExpectations(path: string): Promise<Expectations> {
  const raw = parse(await readFile(path, 'utf8')) ?? {};
  return { minRecall: raw.minRecall ?? 0.95, expect: raw.expect ?? [], allow: raw.allow ?? [] };
}

async function runCase(c: EvalCase, root: string): Promise<CaseResult> {
  const exp = await loadExpectations(resolve(root, c.expected));

  let server: { close: () => void } | undefined;
  if (c.fixture) {
    const { startFixtureServer } = await import('../fixtures/server.js');
    server = await startFixtureServer();
  }

  let findings: Finding[] = [];
  try {
    const config = c.project ? await loadConfig(resolve(root, c.project)) : configFromUrl({ url: c.url! });
    const results = await run({ config, page: c.page, outRoot: resolve(root, 'eval-output') });
    findings = results.flatMap((r) => r.findings);
  } finally {
    server?.close();
  }

  // Merge AI-check findings (produced by the Claude skills) so they're scored identically.
  let aiFindingCount = 0;
  let aiFindingsMissing = false;
  if (c.aiFindings) {
    const ai = await loadAiFindings(resolve(root, c.aiFindings));
    findings = [...findings, ...ai.findings];
    aiFindingCount = ai.findings.length;
    aiFindingsMissing = ai.missing;
  }

  const matched = exp.expect.filter((item) => findings.some((f) => findingMatches(f, item)));
  const missed = exp.expect.filter((item) => !findings.some((f) => findingMatches(f, item)));
  const allowRe = exp.allow.map((a) => new RegExp(a, 'i'));
  const unexpected = findings.filter(
    (f) => !exp.expect.some((item) => findingMatches(f, item)) && !allowRe.some((re) => re.test(f.title)),
  );

  const recall = exp.expect.length ? matched.length / exp.expect.length : 1;
  return {
    name: c.name,
    total: exp.expect.length,
    matched: matched.length,
    recall,
    minRecall: exp.minRecall,
    missed,
    unexpected,
    findingCount: findings.length,
    aiFindingCount,
    aiFindingsMissing,
    pass: recall >= exp.minRecall && unexpected.length === 0,
  };
}

function renderReport(results: CaseResult[]): string {
  const lines: string[] = ['# QA agent eval report', ''];
  lines.push(`Run: ${new Date().toISOString().replace('T', ' ').slice(0, 16)} UTC`, '');
  lines.push('| Case | Recall | Expected | Caught | Missed | Unexpected (FP) | AI findings | Result |', '|---|---|---|---|---|---|---|---|');
  for (const r of results) {
    const ai = r.aiFindingsMissing ? '⚠️ not run' : String(r.aiFindingCount);
    lines.push(
      `| ${r.name} | ${(r.recall * 100).toFixed(0)}% | ${r.total} | ${r.matched} | ${r.missed.length} | ${r.unexpected.length} | ${ai} | ${r.pass ? '✅ PASS' : '❌ FAIL'} |`,
    );
  }
  lines.push('', 'Findings scored = deterministic engine findings **+** AI-check findings (`ai-findings.json` from the Claude skills), measured identically.', '');
  for (const r of results) {
    if (r.missed.length === 0 && r.unexpected.length === 0) continue;
    lines.push('---', '', `## ${r.name}`, '');
    if (r.missed.length) {
      lines.push(`### ❌ Missed bugs (${r.missed.length}) — the agent failed to catch these`, '');
      for (const m of r.missed) lines.push(`- [${m.checker ?? 'any'}] \`${m.match}\``);
      lines.push('');
    }
    if (r.unexpected.length) {
      lines.push(`### ⚠️ Unexpected findings (${r.unexpected.length}) — possible false positives`, '');
      for (const f of r.unexpected) lines.push(`- **${f.id}** ${f.title}`);
      lines.push('');
    }
  }
  return lines.join('\n');
}

export async function runEval(manifestPath: string) {
  const root = process.cwd();
  const manifest = parse(await readFile(manifestPath, 'utf8')) ?? {};
  const cases: EvalCase[] = manifest.cases ?? [];
  if (!cases.length) throw new Error(`${manifestPath}: no cases defined`);

  const results: CaseResult[] = [];
  for (const c of cases) {
    console.log(`\n▶ Eval: ${c.name}`);
    const result = await runCase(c, root);
    results.push(result);
    if (result.aiFindingsMissing) console.log(`  ⚠️  AI findings file not found (${c.aiFindings}) — AI checks not run; their expectations will show as missed.`);
    console.log(`  recall ${(result.recall * 100).toFixed(0)}% (${result.matched}/${result.total}) · missed ${result.missed.length} · unexpected ${result.unexpected.length} · AI findings ${result.aiFindingsMissing ? 'n/a' : result.aiFindingCount} · ${result.pass ? 'PASS' : 'FAIL'}`);
    for (const m of result.missed) console.log(`    MISSED [${m.checker ?? 'any'}] ${m.match}`);
    for (const f of result.unexpected) console.log(`    UNEXPECTED ${f.id} ${f.title}`);
  }

  const outDir = resolve(root, 'eval-output');
  await mkdir(outDir, { recursive: true });
  const reportPath = join(outDir, 'eval-report.md');
  await writeFile(reportPath, renderReport(results));
  console.log(`\nEval report: ${reportPath}`);

  return results;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const manifest = process.argv[2] ?? 'eval/manifest.yaml';
  runEval(resolve(manifest))
    .then((results) => process.exit(results.every((r) => r.pass) ? 0 : 1))
    .catch((err) => {
      console.error(err);
      process.exit(2);
    });
}
