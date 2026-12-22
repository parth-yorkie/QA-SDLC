import { readdir, readFile, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Finding } from './types.js';
import type { PageResult } from './report.js';

export interface RunSnapshot {
  project: string;
  startedAt: string;
  results: PageResult[];
}

export interface PageDiff {
  page: string;
  added: Finding[];
  fixed: Finding[];
  unchanged: Finding[];
}

export interface RunDiff {
  baselineDir: string;
  baselineStartedAt: string;
  pages: PageDiff[];
  added: number;
  fixed: number;
  unchanged: number;
}

/** Stable identity so the same issue matches across runs even if its sequential ID changes. */
export function fingerprint(finding: Finding): string {
  const title = finding.title.replace(/\s+/g, ' ').trim().toLowerCase();
  const selector = (finding.location?.selector ?? '').trim().toLowerCase();
  const url = (finding.location?.url ?? '').trim().toLowerCase();
  return `${finding.checker}|${title}|${selector}|${url}`;
}

export function diffPage(previous: Finding[], current: Finding[]): Omit<PageDiff, 'page'> {
  const prevMap = indexByFingerprint(previous);
  const currMap = indexByFingerprint(current);
  const added: Finding[] = [];
  const unchanged: Finding[] = [];
  const fixed: Finding[] = [];

  for (const [key, finding] of currMap) {
    if (prevMap.has(key)) unchanged.push(finding);
    else added.push(finding);
  }
  for (const [key, finding] of prevMap) {
    if (!currMap.has(key)) fixed.push(finding);
  }
  return { added, fixed, unchanged };
}

export function diffRuns(previous: RunSnapshot, current: PageResult[], baselineDir: string): RunDiff {
  const prevByName = new Map(previous.results.map((r) => [r.name, r]));
  const pages: PageDiff[] = [];

  for (const page of current) {
    const prev = prevByName.get(page.name);
    const d = diffPage(prev?.findings ?? [], page.findings);
    pages.push({ page: page.name, ...d });
    prevByName.delete(page.name);
  }
  // Pages that existed last time but were not checked this time: treat their findings as still open.
  for (const leftover of prevByName.values()) {
    pages.push({ page: leftover.name, added: [], fixed: [], unchanged: leftover.findings });
  }

  return {
    baselineDir,
    baselineStartedAt: previous.startedAt,
    pages,
    added: pages.reduce((n, p) => n + p.added.length, 0),
    fixed: pages.reduce((n, p) => n + p.fixed.length, 0),
    unchanged: pages.reduce((n, p) => n + p.unchanged.length, 0),
  };
}

/** Latest previous run folder under qa-output/<project>/ that is not the current run. */
export async function findPreviousRun(projectDir: string, currentStamp: string): Promise<string | null> {
  let entries: string[] = [];
  try {
    entries = await readdir(projectDir);
  } catch {
    return null;
  }
  const stamps = entries.filter((name) => name !== currentStamp && /^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}(-\d{2})?$/.test(name)).sort();
  for (let i = stamps.length - 1; i >= 0; i--) {
    const dir = join(projectDir, stamps[i]);
    try {
      await stat(join(dir, 'findings.json'));
      return dir;
    } catch {
      /* skip incomplete runs */
    }
  }
  return null;
}

export async function loadRun(dirOrFile: string): Promise<{ dir: string; snapshot: RunSnapshot }> {
  const path = resolve(dirOrFile);
  const file = path.endsWith('findings.json') ? path : join(path, 'findings.json');
  const dir = path.endsWith('findings.json') ? resolve(path, '..') : path;
  const snapshot = JSON.parse(await readFile(file, 'utf8')) as RunSnapshot;
  return { dir, snapshot };
}

function indexByFingerprint(findings: Finding[]): Map<string, Finding> {
  const map = new Map<string, Finding>();
  for (const f of findings) {
    const key = fingerprint(f);
    if (!map.has(key)) map.set(key, f);
  }
  return map;
}
