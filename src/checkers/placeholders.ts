import type { ProjectConfig } from '../config.js';
import { isStagingDestination, isStagingUrl } from '../staging-url.js';
import type { CheckResult, Finding, LinkInfo, PageCapture } from '../types.js';

type NewFinding = Omit<Finding, 'id'>;

const WP_DEFAULT_PATHS = [/\/sample-page\/?$/, /\/hello-world\/?$/, /[?&]p=1$/];

const PLACEHOLDER_TEXT: { pattern: RegExp; label: string; severity: NewFinding['severity'] }[] = [
  { pattern: /lorem ipsum/i, label: 'Lorem ipsum filler text', severity: 'high' },
  { pattern: /just another wordpress site/i, label: 'Default WordPress tagline', severity: 'high' },
  { pattern: /\bhello world!/i, label: 'Default WordPress "Hello world!" post', severity: 'medium' },
  { pattern: /\[insert [^\]]*\]|\{\{[^}]*\}\}/i, label: 'Unfilled template token', severity: 'high' },
  { pattern: /\b(TBD|TBC|TODO|FIXME)\b/, label: 'Unfinished-content marker', severity: 'medium' },
  { pattern: /\b(placeholder|sample|dummy) (text|content|copy|heading|title)\b/i, label: 'Placeholder copy', severity: 'high' },
  { pattern: /\bcoming soon\b/i, label: '"Coming soon" text', severity: 'low' },
];

export function checkPlaceholders(page: PageCapture, config: ProjectConfig): CheckResult {
  const findings: NewFinding[] = [];
  const pageHost = new URL(page.finalUrl).hostname;
  const qaOnStaging = isStagingUrl(page.url) || isStagingUrl(page.finalUrl);
  const ids = new Set(page.elementIds);

  for (const link of page.links) {
    const finding = classifyLink(link, ids, pageHost, config.links.forbidden_hosts, qaOnStaging);
    if (finding) findings.push(finding);
  }

  for (const { pattern, label, severity } of PLACEHOLDER_TEXT) {
    const matches = [...page.text.matchAll(new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : pattern.flags + 'g'))];
    if (matches.length === 0) continue;
    const first = matches[0];
    const start = Math.max(0, (first.index ?? 0) - 40);
    const snippet = page.text.slice(start, (first.index ?? 0) + first[0].length + 40);
    findings.push({
      checker: 'content',
      severity,
      title: `${label} found on the page${matches.length > 1 ? ` (${matches.length} times)` : ''}`,
      actual: `…${snippet}…`,
      expected: 'Final, approved copy',
      recommendation: 'Replace with the approved copy from the requirement document or Figma. Hidden tabs, accordions and modals are included in this scan.',
    });
  }

  return { findings: groupDuplicateLinks(findings) };
}

function classifyLink(
  link: LinkInfo,
  ids: Set<string>,
  pageHost: string,
  forbiddenHosts: string[],
  qaOnStaging: boolean,
): NewFinding | null {
  const href = link.href?.trim();
  if (href == null) return null;

  const base = {
    checker: 'placeholders',
    location: { selector: link.selector },
    actual: `href="${href}" — link text: "${link.text || '(no text)'}"`,
  };
  const hiddenNote = link.visible ? '' : ' (hidden element — check tabs, menus and mobile-only areas)';

  if (href === '' || href === '#' || href === '#!' || /^javascript:\s*(void\(0\)|;)?;?$/i.test(href)) {
    if (link.isToggle) return null;
    return {
      ...base,
      severity: link.looksLikeCta || link.visible ? 'high' : 'medium',
      title: `Temporary link "${href || '(empty)'}" on "${link.text || 'link'}"${hiddenNote}`,
      expected: 'A real destination URL, or a <button> if it only triggers JavaScript',
      recommendation: 'Set the final URL from the requirement document. If it opens a popup or toggles content, use a <button> with aria-controls instead of a dummy link.',
    };
  }

  if (href.startsWith('#') && href.length > 1) {
    const target = decodeURIComponent(href.slice(1));
    if (!ids.has(target) && !link.isToggle) {
      return {
        ...base,
        severity: 'medium',
        title: `In-page anchor "${href}" points to an ID that doesn't exist${hiddenNote}`,
        expected: `An element with id="${target}" on the page`,
        recommendation: `Add id="${target}" to the target section, or fix the anchor to match an existing section ID.`,
      };
    }
    return null;
  }

  if (/^(mailto|tel):\s*$/i.test(href)) {
    return {
      ...base,
      severity: 'high',
      title: `Empty ${href.split(':')[0]} link on "${link.text || 'link'}"`,
      expected: 'mailto:/tel: followed by the real address or number',
      recommendation: 'Add the real email address or phone number.',
    };
  }

  let url: URL;
  try {
    url = new URL(link.resolved);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;

  if (qaOnStaging && isStagingDestination(url)) return null;

  if (!qaOnStaging && isStagingDestination(url)) {
    return {
      ...base,
      severity: 'high',
      title: `Link points to a staging / pre-production URL (${url.hostname})${hiddenNote}`,
      expected: 'Production URL (no wpengine, wpenginepowered, staging, stg, or dev host)',
      actual: link.resolved,
      recommendation:
        'Replace with the live production URL. Run a site-wide search-replace (e.g. WP-CLI `wp search-replace`) for the staging hostname so other pages and menus are not left pointing at pre-prod.',
    };
  }

  const badHost = forbiddenHosts.find((h) => url.hostname === h || url.hostname.endsWith('.' + h));
  if (badHost && url.hostname !== pageHost) {
    return {
      ...base,
      severity: 'high',
      title: `Link points to a placeholder or non-production host (${url.hostname})${hiddenNote}`,
      expected: 'A link to the live site or the correct external destination',
      recommendation: 'Replace with the production URL. Search the database for this hostname (e.g. WP-CLI `wp search-replace`) in case it appears in other places too.',
    };
  }

  if (url.hostname === pageHost && WP_DEFAULT_PATHS.some((p) => p.test(url.pathname + url.search))) {
    return {
      ...base,
      severity: 'medium',
      title: `Link points to a default WordPress page (${url.pathname}${url.search})`,
      expected: 'A link to a real page',
      recommendation: 'Point the link at the intended page and delete the default WordPress sample content.',
    };
  }

  return null;
}

function groupDuplicateLinks(findings: NewFinding[]): NewFinding[] {
  const groups = new Map<string, NewFinding[]>();
  for (const f of findings) {
    const key = f.title;
    groups.set(key, [...(groups.get(key) ?? []), f]);
  }
  return [...groups.values()].map((group) =>
    group.length === 1
      ? group[0]
      : {
          ...group[0],
          title: `${group[0].title} (${group.length} occurrences)`,
          evidence: group.map((g) => g.location?.selector ?? '').filter(Boolean),
        },
  );
}
