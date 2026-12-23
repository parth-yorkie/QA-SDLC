import { mkdir } from 'node:fs/promises';
import { join, relative } from 'node:path';
import type { Browser, Locator, Page } from 'playwright';
import type { ProjectConfig, PageConfig } from './config.js';
import type { Finding } from './types.js';

const PROOF_SEVERITIES = new Set<Finding['severity']>(['critical', 'high', 'medium']);

/** Relative paths from run outDir → proof PNG (element crop or full-page fallback). */
export async function captureFindingProofs(
  browser: Browser,
  config: ProjectConfig,
  page: PageConfig,
  pageDir: string,
  outDir: string,
  findings: Finding[],
  fullPageShot: string,
): Promise<Record<string, string>> {
  const targets = findings.filter((f) => PROOF_SEVERITIES.has(f.severity));
  if (!targets.length) return {};

  const proofDir = join(pageDir, 'proofs');
  await mkdir(proofDir, { recursive: true });
  const fallbackRel = relative(outDir, fullPageShot).replace(/\\/g, '/');

  const context = await browser.newContext({
    viewport: config.viewport,
    httpCredentials: config.auth
      ? { username: config.auth.username, password: process.env[config.auth.password_env] ?? '' }
      : undefined,
  });
  await context.addInitScript('window.__name = (fn) => fn;');
  const tab = await context.newPage();

  try {
    await tab.goto(page.url, { waitUntil: 'load', timeout: 60_000 });
    await tab.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => undefined);

    const rel = (abs: string) => relative(outDir, abs).replace(/\\/g, '/');
    const map: Record<string, string> = {};

    for (const f of targets) {
      const outPath = join(proofDir, `${f.id}.png`);
      const ok = await shotForFinding(tab, f, outPath);
      map[f.id] = ok ? rel(outPath) : fallbackRel;
    }
    return map;
  } finally {
    await context.close();
  }
}

async function shotForFinding(tab: Page, finding: Finding, outPath: string): Promise<boolean> {
  const locator = locatorForFinding(tab, finding);
  if (!locator) return false;
  try {
    const count = await locator.count();
    if (!count) return false;
    const target = locator.first();
    await target.scrollIntoViewIfNeeded({ timeout: 5000 }).catch(() => undefined);
    const box = await target.boundingBox();
    if (!box || box.width < 2 || box.height < 2) return false;

    const pad = 12;
    const clip = {
      x: Math.max(0, Math.floor(box.x - pad)),
      y: Math.max(0, Math.floor(box.y - pad)),
      width: Math.ceil(box.width + pad * 2),
      height: Math.ceil(box.height + pad * 2),
    };
    if (clip.width < 8 || clip.height < 8) return false;

    await tab.screenshot({ path: outPath, clip });
    return true;
  } catch {
    return false;
  }
}

function locatorForFinding(tab: Page, finding: Finding): Locator | null {
  const sel = finding.location?.selector?.trim();
  if (sel) {
    const heading = sel.match(/^heading:\s*"(.*)"$/i);
    if (heading) {
      const text = heading[1];
      if (text) return tab.getByRole('heading', { name: text, exact: false });
    }
    if (sel.startsWith('heading:')) return null;
    try {
      return tab.locator(sel);
    } catch {
      return null;
    }
  }
  if (finding.evidence?.length) {
    const first = finding.evidence[0]?.trim();
    if (first && !first.startsWith('http')) {
      try {
        return tab.locator(first);
      } catch {
        return null;
      }
    }
  }
  return null;
}