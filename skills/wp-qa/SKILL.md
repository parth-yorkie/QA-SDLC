---
name: wp-qa
description: >-
  WordPress page QA: links, images, GTM/GA4, SEO, responsive, staging URLs,
  Figma vs live, requirements, spelling, AEO/GEO. Use for wp-qa-audit, QA, review,
  pre-launch, or "check this WordPress page". Works with the wp-qa engine (best)
  or lite mode (browser only).
---

# wp-qa (WordPress QA)

One skill for any agent (Claude, Cursor, etc.). **Full mode** = run the `wp-qa` CLI (facts). **Lite mode** = no repo on machine; you use browser/Figma tools and this checklist.

## Inputs (ask only if missing)

Page URL (required). Optional: Figma URL, requirements doc, GTM/GA4 IDs, production vs staging intent.

## Full mode (recommended)

**One-time on that machine:**

```bash
git clone https://github.com/parth-yorkie/QA-SDLC.git
cd QA-SDLC && npm install && npx playwright install chromium && npm link
```

**Every audit** (from any folder):

```bash
wp-qa --url "<PAGE_URL>" --name "<Page>" --gtm "GTM-…" --ga4 "G-…"
```

Or from the repo: `npm run qa -- --url "…"`. Output: `QA-SDLC/qa-output/<project>/<timestamp>/`.

Read: `findings.json` (use as-is), `report.md`, `diff.json`, `<page>/capture.json`, `desktop-full.png`.

Then add **judgment** below; write in that folder:

- `ai-findings.json` — only your extra findings, then run `npm run review-html -- <that output folder>` to refresh **qa-review.html** (merged, shareable)
- `qa-review.md` — optional markdown summary for tickets
- **Share with client/PM:** `report.html` (engine) and `qa-review.html` (engine + AI after review-html)

```json
{ "page": "Home", "url": "…", "findings": [{ "id": "SPL-001", "checker": "spelling", "title": "…", "severity": "medium", "recommendation": "…" }] }
```

Prefixes: `VIS` visual · `REQ` requirements · `SPL`/`GRM` spelling/grammar · `DRIFT` copy · `AEO`/`GEO`.

**Staging links:** On a **production** URL, flag links to `wpengine`, `wpenginepowered`, `staging`, `stg`, `dev` hosts. If the **page URL is already staging**, ignore those.

**Verdict:** FAIL = any Critical or ≥3 High · PASS WITH ISSUES = High/Medium · PASS = Low/none.

## Lite mode (no engine)

Use when shell/repo is unavailable: open the page in a browser tool, full-page screenshot, optional Figma MCP.

Do **not** invent HTTP statuses or GTM IDs. Check what you can; tag the rest "needs manual review".

| Area | What to verify |
|------|----------------|
| Links | `#`, `javascript:void(0)`, empty mailto, 404s if you can fetch, **staging hosts on prod** |
| Content | Lorem, default WP tagline, typos in H1/CTA |
| Images | obviously not WebP, missing alt, huge hero |
| Tracking | view-source/network for GTM/GA4; list third-party scripts |
| SEO | title, meta description, one H1, noindex on prod |
| Responsive | 375px width screenshot — horizontal scroll? |
| Visual | vs Figma by section (≥8px spacing, type/color) |
| Requirements | tabs/accordions/CTAs from spec if doc provided |

Deliver a single markdown report in chat (verdict + findings with evidence).

## Judgment quick reference

- **Visual:** Figma MCP `get_design_context` / `get_variable_defs` + screenshot compare by section.
- **Requirements:** list REQ-n; verify copy in DOM; click interactions if browser available.
- **Content/SEO:** spelling, drift vs Figma/doc, AEO (Q+answer blocks), GEO (`/robots.txt` for AI bots). Skip repeating what `findings.json` already flagged in full mode.