---
name: wp-qa-requirements
description: >-
  Verify a requirements doc on a WordPress page — tabs, accordions, hovers, CTAs,
  forms. Use with a spec/requirements file or as part of wp-qa-audit. Uses
  capture.json; browser for clicks when available.
---

# wp-qa-requirements

**Input:** requirements text (extract from docx/pdf if needed), `capture.json` (includes hidden tab/accordion text), optional browser.

1. List testables: `REQ-n`, type (tabs|accordion|hover|modal|cta|form|copy), action, expected.
2. **From capture:** required copy + controls present.
3. **With browser:** click/hover each; verify panels, CTA href/target/label, form validation/success, dataLayer if specified.
4. **Without browser:** mark interactions ⚠️ couldn't test — don't guess.

**Output:** coverage table + `REQ-###` in `ai-findings.json` for each failure (High/Critical if CTA or required content broken).