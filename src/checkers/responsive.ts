import type { PageCapture, CheckResult, Finding } from '../types.js';

type NewFinding = Omit<Finding, 'id'>;

export function checkResponsive(page: PageCapture): CheckResult {
  const findings: NewFinding[] = [];

  for (const snap of page.responsive) {
    const label = `${snap.width}px`;

    // Page-level horizontal scroll (the classic "zoomed out / sideways scroll" mobile bug).
    if (snap.scrollWidth > snap.innerWidth + 2) {
      const culprits = snap.overflowElements.slice(0, 5).map((e) => `${e.selector}${e.text ? ` ("${e.text}")` : ''} → ${e.right}px`);
      findings.push({
        checker: 'responsive',
        severity: 'high',
        title: `Horizontal scrolling at ${label} (content is ${snap.scrollWidth - snap.innerWidth}px wider than the screen)`,
        expected: `Content fits within ${snap.innerWidth}px`,
        actual: `Document width ${snap.scrollWidth}px`,
        evidence: culprits.length ? culprits : undefined,
        recommendation: 'Find the element pushing past the viewport (listed above) and constrain it: add max-width:100%, box-sizing:border-box, remove fixed widths, or allow wrapping. Common causes: a wide image, table, or a negative-margin row in the page builder.',
      });
    } else if (snap.overflowElements.length) {
      findings.push({
        checker: 'responsive',
        severity: 'medium',
        title: `${snap.overflowElements.length} element(s) overflow the viewport at ${label}`,
        actual: snap.overflowElements.slice(0, 5).map((e) => `${e.tag} "${e.text}" → ${e.right}px`).join('; '),
        evidence: snap.overflowElements.map((e) => e.selector),
        recommendation: 'Constrain these elements (max-width:100%, overflow handling, or wrapping) so nothing extends past the screen edge.',
      });
    }

    if (snap.smallTapTargets.length) {
      findings.push({
        checker: 'responsive',
        severity: 'medium',
        title: `${snap.smallTapTargets.length} tap target(s) smaller than 44×44px at ${label}`,
        expected: 'Interactive elements ≥ 44×44px on touch devices',
        actual: snap.smallTapTargets.slice(0, 5).map((t) => `"${t.text || t.selector}" ${t.width}×${t.height}px`).join('; '),
        evidence: snap.smallTapTargets.map((t) => t.selector),
        recommendation: 'Increase padding or min-width/min-height so links and buttons are easy to tap (Apple/Google guidance is ~44px).',
      });
    }

    if (snap.tinyText.length) {
      findings.push({
        checker: 'responsive',
        severity: 'low',
        title: `${snap.tinyText.length} text element(s) under 12px at ${label}`,
        actual: snap.tinyText.slice(0, 5).map((t) => `${t.fontSize}px: "${t.text}"`).join('; '),
        evidence: snap.tinyText.map((t) => t.selector),
        recommendation: 'Raise the font size; body text under ~12px is hard to read on mobile.',
      });
    }

    if (snap.tinyInputs > 0 && snap.width <= 768) {
      findings.push({
        checker: 'responsive',
        severity: 'low',
        title: `${snap.tinyInputs} form input(s) under 16px font at ${label} (causes iOS zoom)`,
        expected: 'Inputs ≥ 16px font-size',
        recommendation: 'Set form inputs to font-size:16px so iOS Safari does not auto-zoom when the field is focused.',
      });
    }
  }

  return { findings };
}
