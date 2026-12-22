import type { ProjectConfig } from '../config.js';
import type { CheckResult, Finding, PageCapture } from '../types.js';

type NewFinding = Omit<Finding, 'id'>;

const UA = 'Mozilla/5.0 (compatible; wp-qa-agent/0.1)';
const TIMEOUT_MS = 12_000;

export async function checkWpHygiene(page: PageCapture, config: ProjectConfig): Promise<CheckResult> {
  const findings: NewFinding[] = [];
  const html = page.html;
  const origin = new URL(page.finalUrl).origin;

  // --- PHP debug output leaking into the HTML (WP_DEBUG on) ---
  const debugMatch = html.match(/<b>(Notice|Warning|Deprecated|Fatal error|Parse error)<\/b>:|(?:^|\n)\s*(Notice|Warning|Deprecated|Fatal error):/);
  if (debugMatch) {
    findings.push({
      checker: 'wp-hygiene',
      severity: 'high',
      title: `PHP ${debugMatch[1] ?? debugMatch[2]} output is visible in the page HTML (WP_DEBUG on)`,
      actual: html.slice(Math.max(0, (debugMatch.index ?? 0) - 20), (debugMatch.index ?? 0) + 120).replace(/\s+/g, ' '),
      recommendation: "Set WP_DEBUG to false in wp-config.php on production (or WP_DEBUG_DISPLAY false). Leaking notices expose paths and can break JSON/AJAX responses.",
    });
  }

  // --- WordPress version disclosure (generator meta / ?ver= on core assets) ---
  const generator = html.match(/<meta[^>]+name=["']generator["'][^>]+content=["']WordPress\s*([\d.]+)?["']/i);
  if (generator) {
    findings.push({
      checker: 'wp-hygiene',
      severity: 'low',
      title: `WordPress version disclosed via generator meta${generator[1] ? ` (${generator[1]})` : ''}`,
      actual: generator[0].slice(0, 120),
      recommendation: "Remove the generator meta (remove_action('wp_head','wp_generator') or via a security plugin) to avoid advertising the exact WP version.",
    });
  }

  // --- Admin bar leaking (capture ran as a logged-in/known session) ---
  if (page.elementIds.includes('wpadminbar')) {
    findings.push({
      checker: 'wp-hygiene',
      severity: 'low',
      title: 'WordPress admin bar is present in the captured page',
      recommendation: 'Confirm the admin bar is only shown to logged-in users (it should not appear for anonymous visitors). If the audit ran logged-in, this is expected.',
    });
  }

  // --- Network probes (best-effort; ignore if blocked) ---
  const [users, xmlrpc, readme] = await Promise.all([
    probe(`${origin}/wp-json/wp/v2/users`),
    probe(`${origin}/xmlrpc.php`),
    probe(`${origin}/readme.html`),
  ]);

  if (users.ok && /\"slug\"\s*:/.test(users.body) && /\"name\"\s*:/.test(users.body)) {
    const slugs = [...users.body.matchAll(/\"slug\"\s*:\s*\"([^\"]+)\"/g)].map((m) => m[1]).slice(0, 5);
    findings.push({
      checker: 'wp-hygiene',
      severity: 'medium',
      title: 'User enumeration is possible via the REST API',
      location: { url: `${origin}/wp-json/wp/v2/users` },
      actual: `Exposes usernames/slugs: ${slugs.join(', ')}${slugs.length === 5 ? ', …' : ''}`,
      recommendation: 'Restrict the /wp-json/wp/v2/users endpoint (security plugin like Wordfence/iThemes, or disable REST user listing for anonymous requests). Leaked login names make brute-force easier.',
    });
  }

  if (xmlrpc.status === 405 || /XML-RPC server accepts POST requests only/i.test(xmlrpc.body)) {
    findings.push({
      checker: 'wp-hygiene',
      severity: 'low',
      title: 'xmlrpc.php is enabled',
      location: { url: `${origin}/xmlrpc.php` },
      recommendation: 'Disable XML-RPC if unused (security plugin or server rule). It is a common brute-force and DDoS amplification vector.',
    });
  }

  if (readme.ok && /WordPress/i.test(readme.body)) {
    findings.push({
      checker: 'wp-hygiene',
      severity: 'low',
      title: 'Default readme.html is publicly accessible',
      location: { url: `${origin}/readme.html` },
      recommendation: 'Delete or block readme.html; it discloses the WordPress version.',
    });
  }

  return { findings };
}

async function probe(url: string): Promise<{ ok: boolean; status: number; body: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: controller.signal, headers: { 'user-agent': UA } });
    const body = (await res.text().catch(() => '')).slice(0, 4000);
    return { ok: res.ok, status: res.status, body };
  } catch {
    return { ok: false, status: 0, body: '' };
  } finally {
    clearTimeout(timer);
  }
}
