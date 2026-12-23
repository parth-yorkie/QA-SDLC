import { relative } from 'node:path';
import { SEVERITY_ORDER, type Finding, type Severity, type TrackerHit } from './types.js';
import type { RunDiff } from './diff.js';
import type { PageResult, Verdict } from './report.js';
import { buildSeoSnapshot, type SeoSnapshotStatus } from './seo-snapshot.js';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const SEV_STYLE: Record<Severity, { bg: string; fg: string; label: string }> = {
  critical: { bg: '#fef2f2', fg: '#991b1b', label: 'Critical' },
  high: { bg: '#fff7ed', fg: '#9a3412', label: 'High' },
  medium: { bg: '#fffbeb', fg: '#92400e', label: 'Medium' },
  low: { bg: '#f0fdf4', fg: '#166534', label: 'Low' },
  info: { bg: '#f8fafc', fg: '#475569', label: 'Info' },
};

const VERDICT_STYLE: Record<Verdict, { bg: string; fg: string; border: string }> = {
  PASS: { bg: '#ecfdf5', fg: '#047857', border: '#6ee7b7' },
  'PASS WITH ISSUES': { bg: '#fffbeb', fg: '#b45309', border: '#fcd34d' },
  FAIL: { bg: '#fef2f2', fg: '#b91c1c', border: '#fca5a5' },
};

function severityBadge(sev: Severity) {
  const s = SEV_STYLE[sev];
  return `<span class="badge" style="background:${s.bg};color:${s.fg}">${s.label}</span>`;
}

const PROOF_SEVERITIES = new Set<Severity>(['critical', 'high', 'medium']);

function findingCard(f: Finding, pageScreenshotRel?: string): string {
  const rows: string[] = [];
  if (f.location?.selector) rows.push(`<tr><th>Element</th><td><code>${esc(f.location.selector)}</code></td></tr>`);
  if (f.location?.url) rows.push(`<tr><th>URL</th><td><a href="${esc(f.location.url)}">${esc(f.location.url)}</a></td></tr>`);
  if (f.expected) rows.push(`<tr><th>Expected</th><td>${esc(f.expected)}</td></tr>`);
  if (f.actual) rows.push(`<tr><th>Actual</th><td>${esc(f.actual)}</td></tr>`);
  if (f.evidence?.length) rows.push(`<tr><th>Also at</th><td>${f.evidence.map((e) => `<code>${esc(e)}</code>`).join(' ')}</td></tr>`);
  rows.push(`<tr><th>Fix</th><td>${esc(f.recommendation)}</td></tr>`);

  const proofSrc = f.proofImage ?? (PROOF_SEVERITIES.has(f.severity) ? pageScreenshotRel : undefined);
  const proofBtn =
    proofSrc && PROOF_SEVERITIES.has(f.severity)
      ? ` <button type="button" class="proof-link" data-proof-src="${esc(proofSrc)}" data-proof-label="${esc(`${f.id} · ${f.title}`)}">See Proof</button>`
      : '';

  return `<article class="finding ${f.severity}">
    <header><span class="fid">${esc(f.id)}</span> ${severityBadge(f.severity)}${proofBtn}
    <h4>${esc(f.title)}</h4></header>
    <table class="kv">${rows.join('')}</table>
  </article>`;
}

function renderDiffHtml(diff: RunDiff | null | undefined): string {
  if (diff === undefined) return '';
  if (diff === null) {
    return `<section class="panel"><h2>Change since last run</h2><p class="muted">First run for this project — nothing to compare.</p></section>`;
  }
  const when = esc(String(diff.baselineStartedAt).replace('T', ' ').slice(0, 16));
  let changes = '';
  for (const p of diff.pages) {
    if (!p.added.length && !p.fixed.length) continue;
    changes += `<h3>${esc(p.page)}</h3>`;
    if (p.fixed.length) {
      changes += `<p class="fixed-label">Fixed (${p.fixed.length})</p><ul>${p.fixed.map((f) => `<li><strong>${esc(f.id)}</strong> ${esc(f.title)}</li>`).join('')}</ul>`;
    }
    if (p.added.length) {
      changes += `<p class="new-label">New (${p.added.length})</p><ul>${p.added.map((f) => `<li><strong>${esc(f.id)}</strong> ${esc(f.title)}</li>`).join('')}</ul>`;
    }
  }
  if (!changes && diff.added === 0 && diff.fixed === 0) {
    changes = '<p class="muted">No change since the previous run.</p>';
  }
  return `<section class="panel diff">
    <h2>Change since last run</h2>
    <p class="muted">Compared with ${when} UTC</p>
    <div class="stat-row">
      <div class="stat new"><span>${diff.added}</span>New</div>
      <div class="stat fixed"><span>${diff.fixed}</span>Fixed</div>
      <div class="stat open"><span>${diff.unchanged}</span>Still open</div>
    </div>
    ${changes}
  </section>`;
}

const SNAPSHOT_STYLE: Record<SeoSnapshotStatus, { dot: string; label: string }> = {
  ok: { dot: '#16a34a', label: 'OK' },
  warn: { dot: '#d97706', label: 'Review' },
  fail: { dot: '#dc2626', label: 'Issue' },
};

function renderSeoSnapshotHtml(r: PageResult): string {
  if (!r.seo) {
    return '<p class="muted">SEO snapshot unavailable — re-run <code>wp-qa</code> to populate.</p>';
  }
  const rows = buildSeoSnapshot(r.seo, r.environment ?? 'production', r.headings ?? [], r.findings.filter((f) => f.checker === 'seo'));
  const body = rows
    .map((row) => {
      const s = SNAPSHOT_STYLE[row.status];
      return `<tr class="seo-${row.status}">
        <td><span class="status-dot" style="background:${s.dot}" title="${s.label}"></span> ${esc(row.label)}</td>
        <td>${esc(row.detail)}</td>
      </tr>`;
    })
    .join('');
  const titlePreview = r.seo.title ? esc(r.seo.title) : '—';
  const metaPreview = r.seo.metaDescription
    ? esc(r.seo.metaDescription.length > 120 ? `${r.seo.metaDescription.slice(0, 117)}…` : r.seo.metaDescription)
    : '—';
  return `<div class="seo-snapshot">
    <table class="data seo-table"><thead><tr><th>Check</th><th>Status</th></tr></thead><tbody>${body}</tbody></table>
    <details class="seo-raw"><summary>Title &amp; meta preview</summary>
      <p class="small"><strong>Title:</strong> ${titlePreview}</p>
      <p class="small"><strong>Meta:</strong> ${metaPreview}</p>
      ${r.seo.canonical ? `<p class="small"><strong>Canonical:</strong> <a href="${esc(r.seo.canonical)}">${esc(r.seo.canonical)}</a></p>` : ''}
    </details>
    <p class="muted small">Technical SEO only. Content, AEO/GEO, and robots.txt are covered by the <code>wp-qa</code> AI review.</p>
  </div>`;
}

function trackingTable(trackers: TrackerHit[], other: string[]): string {
  if (!trackers.length) return '<p class="muted">No known tracking services detected.</p>';
  const rows = trackers
    .map(
      (t) =>
        `<tr><td>${esc(t.name)}</td><td>${esc(t.category)}</td><td>${esc(t.ids.join(', ') || '—')}</td><td>${t.requests}</td></tr>`,
    )
    .join('');
  const otherNote = other.length
    ? `<p class="muted small">Other hosts: ${other.map((h) => esc(h)).join(', ')}</p>`
    : '';
  return `<table class="data"><thead><tr><th>Service</th><th>Category</th><th>IDs</th><th>Requests</th></tr></thead><tbody>${rows}</tbody></table>${otherNote}`;
}

export interface HtmlReportOptions {
  title: string;
  subtitle?: string;
  project: string;
  results: PageResult[];
  outDir: string;
  startedAt: Date;
  diff?: RunDiff | null;
}

export function renderHtml(opts: HtmlReportOptions): string {
  const { title, subtitle, project, results, outDir, startedAt, diff } = opts;
  const runDate = esc(startedAt.toISOString().replace('T', ' ').slice(0, 16));

  const summaryRows = results
    .map((r) => {
      const v = VERDICT_STYLE[r.verdict];
      return `<tr>
        <td><a href="#page-${esc(r.name.replace(/\s+/g, '-'))}">${esc(r.name)}</a></td>
        <td><span class="verdict-pill" style="background:${v.bg};color:${v.fg};border-color:${v.border}">${esc(r.verdict)}</span></td>
        <td>${r.counts.critical}</td><td>${r.counts.high}</td><td>${r.counts.medium}</td><td>${r.counts.low}</td>
      </tr>`;
    })
    .join('');

  const pagesHtml = results
    .map((r) => {
      const anchor = esc(r.name.replace(/\s+/g, '-'));
      const v = VERDICT_STYLE[r.verdict];
      if (r.error) {
        return `<section class="page-panel" id="page-${anchor}"><h2>${esc(r.name)}</h2><p class="error">${esc(r.error)}</p></section>`;
      }
      const pageScreenshotRel = r.screenshot ? relative(outDir, r.screenshot).replace(/\\/g, '/') : '';
      const meta: string[] = [];
      if (r.responsiveSummary) meta.push(`<li><strong>Responsive:</strong> ${esc(r.responsiveSummary)}</li>`);
      if (r.perfSummary) meta.push(`<li><strong>Core Web Vitals:</strong> ${esc(r.perfSummary)}</li>`);
      const metaHtml = meta.length ? `<ul class="meta">${meta.join('')}</ul>` : '';

      let findingsHtml = '';
      if (!r.findings.length) findingsHtml = '<p class="muted">No issues from automated checks.</p>';
      else {
        for (const sev of SEVERITY_ORDER) {
          const group = r.findings.filter((f) => f.severity === sev);
          if (!group.length) continue;
          findingsHtml += `<h3 class="sev-head ${sev}">${SEV_STYLE[sev].label} <span>(${group.length})</span></h3>`;
          findingsHtml += `<div class="findings">${group.map((f) => findingCard(f, pageScreenshotRel)).join('')}</div>`;
        }
      }

      const consoleHtml =
        r.consoleErrors.length > 0
          ? `<h3>Console errors</h3><ul class="console">${r.consoleErrors
              .slice(0, 10)
              .map((e) => `<li><code>${esc(e.slice(0, 300))}</code></li>`)
              .join('')}</ul>`
          : '';

      return `<section class="page-panel" id="page-${anchor}">
        <div class="page-head">
          <h2>${esc(r.name)}</h2>
          <span class="verdict-pill" style="background:${v.bg};color:${v.fg};border-color:${v.border}">${esc(r.verdict)}</span>
        </div>
        <p class="url"><a href="${esc(r.url)}">${esc(r.url)}</a></p>
        ${metaHtml}
        <h3>Technical SEO</h3>
        ${renderSeoSnapshotHtml(r)}
        <h3>Findings</h3>
        ${findingsHtml}
        <h3>Tracking &amp; third-party</h3>
        ${trackingTable(r.trackers, r.otherThirdPartyHosts)}
        ${consoleHtml}
      </section>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)} — ${esc(project)}</title>
  <style>
    :root {
      --bg: #f4f6f9;
      --card: #ffffff;
      --text: #0f172a;
      --muted: #64748b;
      --border: #e2e8f0;
      --accent: #2563eb;
      --radius: 12px;
      --shadow: 0 1px 3px rgba(15,23,42,.08), 0 8px 24px rgba(15,23,42,.06);
    }
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      background: var(--bg);
      color: var(--text);
      line-height: 1.5;
      font-size: 15px;
    }
    .wrap { max-width: 1080px; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
    header.hero {
      background: linear-gradient(135deg, #1e3a5f 0%, #2563eb 55%, #3b82f6 100%);
      color: #fff;
      border-radius: var(--radius);
      padding: 1.75rem 2rem;
      box-shadow: var(--shadow);
      margin-bottom: 1.5rem;
    }
    header.hero h1 { margin: 0 0 .35rem; font-size: 1.65rem; font-weight: 700; letter-spacing: -.02em; }
    header.hero .sub { opacity: .92; font-size: .95rem; }
    header.hero .date { margin-top: .75rem; font-size: .85rem; opacity: .8; }
    .panel {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 1.25rem 1.5rem;
      margin-bottom: 1.25rem;
      box-shadow: var(--shadow);
    }
    .panel h2 { margin: 0 0 1rem; font-size: 1.15rem; }
    table.data { width: 100%; border-collapse: collapse; font-size: .9rem; }
    table.data th, table.data td { text-align: left; padding: .55rem .65rem; border-bottom: 1px solid var(--border); }
    table.data th { color: var(--muted); font-weight: 600; font-size: .75rem; text-transform: uppercase; letter-spacing: .04em; }
  table.summary td, table.summary th { text-align: center; }
  table.summary td:first-child, table.summary th:first-child { text-align: left; }
    .verdict-pill {
      display: inline-block;
      font-size: .75rem;
      font-weight: 700;
      padding: .2rem .65rem;
      border-radius: 999px;
      border: 1px solid;
      text-transform: uppercase;
      letter-spacing: .03em;
    }
    .stat-row { display: flex; gap: 1rem; flex-wrap: wrap; margin: 1rem 0; }
    .stat { flex: 1; min-width: 100px; background: var(--bg); border-radius: 8px; padding: .75rem 1rem; text-align: center; }
    .stat span { display: block; font-size: 1.5rem; font-weight: 700; }
    .stat.new span { color: #b45309; }
    .stat.fixed span { color: #047857; }
    .stat.open span { color: #475569; }
    .fixed-label { color: #047857; font-weight: 600; margin: .5rem 0 0; }
    .new-label { color: #b45309; font-weight: 600; margin: .5rem 0 0; }
    .page-panel {
      background: var(--card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 1.5rem;
      margin-bottom: 1.5rem;
      box-shadow: var(--shadow);
    }
    .page-head { display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
    .page-head h2 { margin: 0; font-size: 1.35rem; }
    .url { margin: .35rem 0 1rem; }
    .url a { color: var(--accent); word-break: break-all; }
    .meta { margin: 0 0 1rem; padding-left: 1.2rem; color: var(--muted); font-size: .9rem; }
    button.proof-link {
      margin-left: .5rem;
      font-size: .72rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: .03em;
      padding: .2rem .55rem;
      border-radius: 999px;
      border: 1px solid var(--accent);
      background: #eff6ff;
      color: var(--accent);
      cursor: pointer;
      vertical-align: middle;
    }
    button.proof-link:hover { background: #dbeafe; }
    .sev-head { margin: 1.25rem 0 .5rem; font-size: 1rem; }
    .sev-head span { color: var(--muted); font-weight: 400; }
    .findings { display: grid; gap: .75rem; }
    .finding {
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: .85rem 1rem;
      border-left-width: 4px;
    }
    .finding.critical { border-left-color: #dc2626; }
    .finding.high { border-left-color: #ea580c; }
    .finding.medium { border-left-color: #d97706; }
    .finding.low { border-left-color: #16a34a; }
    .finding header { margin-bottom: .5rem; }
    .finding h4 { margin: .35rem 0 0; font-size: .95rem; font-weight: 600; }
    .fid { font-family: ui-monospace, monospace; font-size: .8rem; color: var(--muted); margin-right: .5rem; }
    .badge { font-size: .7rem; font-weight: 700; padding: .15rem .45rem; border-radius: 4px; vertical-align: middle; }
    table.kv { width: 100%; font-size: .85rem; border-collapse: collapse; }
    table.kv th { text-align: left; color: var(--muted); width: 5.5rem; padding: .25rem .5rem .25rem 0; vertical-align: top; font-weight: 600; }
    table.kv td { padding: .25rem 0; word-break: break-word; }
    code { font-size: .82rem; background: #f1f5f9; padding: .1rem .35rem; border-radius: 4px; }
    .muted { color: var(--muted); }
    .small { font-size: .85rem; }
    .error { color: #b91c1c; font-weight: 600; }
    .console { font-size: .85rem; }
    .seo-snapshot { margin-bottom: 1.25rem; }
    table.seo-table td:first-child { width: 11rem; font-weight: 600; white-space: nowrap; }
    .status-dot {
      display: inline-block;
      width: .55rem;
      height: .55rem;
      border-radius: 50%;
      margin-right: .35rem;
      vertical-align: middle;
    }
    tr.seo-fail td { background: #fef2f2; }
    tr.seo-warn td { background: #fffbeb; }
    details.seo-raw { margin-top: .75rem; font-size: .9rem; }
    details.seo-raw summary { cursor: pointer; color: var(--accent); font-weight: 600; }
    .proof-overlay {
      position: fixed;
      inset: 0;
      z-index: 1000;
      display: none;
      align-items: center;
      justify-content: center;
      padding: 1.5rem;
      background: rgba(15, 23, 42, .72);
      backdrop-filter: blur(4px);
    }
    .proof-overlay.open { display: flex; }
    .proof-dialog {
      position: relative;
      max-width: min(96vw, 1100px);
      max-height: 92vh;
      background: var(--card);
      border-radius: var(--radius);
      box-shadow: 0 24px 48px rgba(0,0,0,.35);
      overflow: hidden;
      display: flex;
      flex-direction: column;
    }
    .proof-dialog header {
      padding: .85rem 1.25rem;
      border-bottom: 1px solid var(--border);
      font-weight: 600;
      font-size: .9rem;
      padding-right: 3rem;
    }
    .proof-dialog img {
      display: block;
      max-width: 100%;
      max-height: calc(92vh - 4rem);
      object-fit: contain;
      background: #0f172a;
    }
    .proof-close {
      position: absolute;
      top: .5rem;
      right: .65rem;
      width: 2rem;
      height: 2rem;
      border: none;
      border-radius: 8px;
      background: var(--bg);
      font-size: 1.35rem;
      line-height: 1;
      cursor: pointer;
      color: var(--text);
    }
    .proof-close:hover { background: var(--border); }
    footer { text-align: center; color: var(--muted); font-size: .8rem; margin-top: 2rem; }
    @media print {
      body { background: #fff; }
      .page-panel, .panel, header.hero { box-shadow: none; break-inside: avoid; }
      .proof-overlay { display: none !important; }
    }
  </style>
</head>
<body>
  <div class="wrap">
    <header class="hero">
      <h1>${esc(title)}</h1>
      <p class="sub">${esc(subtitle ?? 'WordPress QA — automated checks + review')}</p>
      <p class="date"><strong>${esc(project)}</strong> · ${runDate} UTC</p>
    </header>
    <section class="panel">
      <h2>Summary</h2>
      <table class="data summary">
        <thead><tr><th>Page</th><th>Verdict</th><th>Critical</th><th>High</th><th>Medium</th><th>Low</th></tr></thead>
        <tbody>${summaryRows}</tbody>
      </table>
      <p class="muted small" style="margin-top:.75rem">FAIL = any Critical or 3+ High · PASS WITH ISSUES = some High/Medium · PASS = Low/none</p>
    </section>
    ${renderDiffHtml(diff)}
    ${pagesHtml}
    <footer>Generated by wp-qa-agent · Keep this HTML file in the same folder as the <code>home/</code> (page) artifacts so proof images load.</footer>
  </div>
  <div class="proof-overlay" id="proof-overlay" role="dialog" aria-modal="true" aria-label="Finding proof">
    <div class="proof-dialog">
      <button type="button" class="proof-close" id="proof-close" aria-label="Close">×</button>
      <header id="proof-title"></header>
      <img id="proof-img" alt="" />
    </div>
  </div>
  <script>
    (function () {
      var overlay = document.getElementById('proof-overlay');
      var img = document.getElementById('proof-img');
      var title = document.getElementById('proof-title');
      var close = document.getElementById('proof-close');
      if (!overlay || !img || !title || !close) return;
      function openProof(src, label) {
        img.src = src;
        img.alt = label;
        title.textContent = label;
        overlay.classList.add('open');
        document.body.style.overflow = 'hidden';
      }
      function shut() {
        overlay.classList.remove('open');
        img.removeAttribute('src');
        document.body.style.overflow = '';
      }
      document.addEventListener('click', function (e) {
        var t = e.target;
        if (t && t.classList && t.classList.contains('proof-link')) {
          e.preventDefault();
          openProof(t.getAttribute('data-proof-src'), t.getAttribute('data-proof-label') || 'Proof');
        }
      });
      close.addEventListener('click', shut);
      overlay.addEventListener('click', function (e) { if (e.target === overlay) shut(); });
      document.addEventListener('keydown', function (e) { if (e.key === 'Escape') shut(); });
    })();
  </script>
</body>
</html>`;
}