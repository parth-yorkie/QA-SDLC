---
name: wp-qa-content-seo
description: >-
  Spelling, grammar, copy drift, AEO/GEO on a WordPress page. Use in wp-qa-audit
  or for copy/SEO/AEO checks. Uses capture.json; do not re-report engine SEO
  findings.
---

# wp-qa-content-seo

**Input:** `capture.json` (`text`, `html`, `images`, `seo`, `headings`). Optional Figma/requirements for drift.

**Do not duplicate** `findings.json` (title/meta/H1/OG/schema already checked by engine). Add only judgment gaps.

| Area | Do |
|------|-----|
| Spelling/grammar | `text`, alts, buttons; allow-list brand terms; `SPL`/`GRM` |
| Copy drift | vs Figma/requirements → `DRIFT` |
| AEO | Q-style H2s + short answers, FAQ + schema fit → `AEO` |
| GEO | fetch `/robots.txt` (AI bots), E-E-A-T, content in HTML not JS-only → `GEO` |

**Output:** `ai-findings.json` entries with evidence text/selector; H1/CTA typos = High.