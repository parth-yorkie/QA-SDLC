import type { CheckResult, Finding, PageCapture } from '../types.js';

type NewFinding = Omit<Finding, 'id'>;

// Noisy, usually-harmless console messages worth ignoring to keep signal high.
const IGNORE_CONSOLE = [
  /Download the React DevTools/i,
  /\[HMR\]/i,
  /favicon\.ico/i,
  /Failed to load resource: the server responded with a status of 404.*favicon/i,
];

// Tracking/analytics hosts are owned by the tracking checker; don't double-report their failures here.
const TRACKING_HOSTS = /googletagmanager\.com|google-analytics\.com|analytics\.google\.com|connect\.facebook\.net|facebook\.com\/tr|snap\.licdn\.com|bat\.bing\.com|clarity\.ms|hotjar|doubleclick\.net|googleadservices/;

const RESOURCE_SEVERITY: Record<string, 'high' | 'medium'> = {
  script: 'high',
  stylesheet: 'high',
  font: 'medium',
  fetch: 'medium',
  xhr: 'medium',
  document: 'high',
};

export function checkRuntime(page: PageCapture): CheckResult {
  const findings: NewFinding[] = [];

  // --- JavaScript console / page errors ---
  const seen = new Map<string, number>();
  for (const err of page.consoleErrors) {
    if (IGNORE_CONSOLE.some((re) => re.test(err))) continue;
    // Pure resource-404 console noise is reported more precisely from the network below.
    if (/Failed to load resource/i.test(err)) continue;
    const key = err.slice(0, 160);
    seen.set(key, (seen.get(key) ?? 0) + 1);
  }
  for (const [msg, count] of seen) {
    findings.push({
      checker: 'runtime',
      severity: 'medium',
      title: `JavaScript error on load${count > 1 ? ` (${count}×)` : ''}: ${msg.slice(0, 80)}`,
      actual: msg,
      recommendation: 'Open DevTools console and fix the error. JS errors can silently break sliders, forms, tracking and interactions further down the page.',
    });
  }

  // --- Failed / error resource requests (scripts, CSS, fonts, APIs) ---
  const reported = new Set<string>();
  for (const entry of page.network) {
    if (entry.resourceType === 'image') continue; // images checker handles these
    const sev = RESOURCE_SEVERITY[entry.resourceType];
    if (!sev) continue;
    const bad = entry.failed || (entry.status != null && entry.status >= 400);
    if (!bad) continue;
    if (TRACKING_HOSTS.test(entry.url)) continue;
    if (reported.has(entry.url)) continue;
    reported.add(entry.url);
    findings.push({
      checker: 'runtime',
      severity: sev,
      title: `${entry.resourceType} failed to load (${entry.failed ? 'network error' : 'HTTP ' + entry.status})`,
      location: { url: entry.url },
      actual: entry.failed ?? `HTTP ${entry.status}`,
      recommendation: 'A required asset is missing or erroring. Fix the URL/path or re-upload the file; a missing script or stylesheet can break layout or functionality.',
    });
  }

  return { findings };
}
