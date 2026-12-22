---
name: wp-qa-audit
description: >-
  QA a WordPress page: run the repo's deterministic checker, then add judgment
  (Figma, requirements, spelling, AEO/GEO). Use for QA/review/audit, Figma vs
  live, or pre-launch checks. Entry point — delegates to wp-qa-visual-figma,
  wp-qa-requirements, wp-qa-content-seo when needed.
---

# wp-qa-audit

**Facts = engine. Judgment = you.** Never re-guess link status, GTM, image format, or meta flags — they're in `findings.json`. Every finding needs evidence; otherwise mark "needs manual review".

## Ask only if missing

| Input | Required |
|-------|----------|
| Page URL | Yes |
| Figma URL | No (enables visual) |
| Requirements doc | No (path or paste; enables REQ checks) |
| GTM / GA4 IDs | No (recommended for tracking checks) |

Repeat clients: `projects/<client>.yaml` + `npm run qa -- --project …`

## Steps

1. **Engine** (repo root):
   ```bash
   npm install && npx playwright install chromium   # first time only
   npm run qa -- --url "<URL>" --name "<Page>" --gtm "GTM-…" --ga4 "G-…"
   ```
   Note the printed folder: `qa-output/<project>/<timestamp>/`.

2. **Artifacts** (per page subfolder): `findings.json` (use as-is), `capture.json`, `desktop-full.png`, `capture-network.json`, `diff.json` / report section if re-run.

3. **Judgment** (optional): Figma → `wp-qa-visual-figma`. Requirements → `wp-qa-requirements`. Always → `wp-qa-content-seo` (spelling/drift/AEO/GEO — not duplicate engine SEO).

4. **Deliver** in that output folder:
   - `qa-review.md` — [report-template.md](report-template.md)
   - `ai-findings.json` — your VIS/REQ/SPL/… only; [ai-findings.schema.md](ai-findings.schema.md)

De-dupe engine vs AI. Verdict: **FAIL** = any Critical or ≥3 High · **PASS WITH ISSUES** = High/Medium · **PASS** = Low/none. Summarize `diff.json` (new/fixed/still open) at top of `qa-review.md` when present.