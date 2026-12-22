import type { CheckResult, Finding, PageCapture, Severity } from '../types.js';

type NewFinding = Omit<Finding, 'id'>;

const IMPACT_SEVERITY: Record<string, Severity> = {
  critical: 'high',
  serious: 'high',
  moderate: 'medium',
  minor: 'low',
};

export function checkAccessibility(page: PageCapture): CheckResult {
  const findings: NewFinding[] = page.axe.map((v) => ({
    checker: 'accessibility',
    severity: IMPACT_SEVERITY[v.impact ?? 'minor'] ?? 'low',
    title: `${v.help}${v.nodes.length > 1 ? ` (${v.nodes.length} elements)` : ''}`,
    location: { selector: v.nodes[0]?.target },
    actual: v.nodes[0]?.html,
    evidence: v.nodes.length > 1 ? v.nodes.map((n) => n.target) : undefined,
    recommendation: `WCAG issue "${v.id}". ${ruleHint(v.id)} Details: ${v.helpUrl}`,
  }));

  return { findings };
}

function ruleHint(id: string): string {
  const hints: Record<string, string> = {
    'color-contrast': 'Increase the text/background contrast to at least 4.5:1 (3:1 for large text).',
    'image-alt': 'Add meaningful alt text to the image, or alt="" if decorative.',
    'link-name': 'Give the link discernible text (visible text or aria-label).',
    'button-name': 'Give the button discernible text or an aria-label.',
    label: 'Associate a <label> with the form field (or add aria-label).',
    'html-has-lang': 'Add a lang attribute to the <html> element.',
    'document-title': 'Add a non-empty <title>.',
    'heading-order': 'Fix the heading order so levels do not skip.',
    'aria-required-attr': 'Add the required ARIA attributes for this role.',
    'duplicate-id': 'Make element IDs unique on the page.',
  };
  return hints[id] ?? 'Follow the linked guidance to fix this for screen-reader and keyboard users.';
}
