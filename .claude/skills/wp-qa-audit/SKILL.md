---
name: wp-qa-audit
description: >-
  Run a full QA audit of a WordPress page: compare it to a Figma design and an
  optional requirements document, and check layout, content, responsiveness,
  broken/placeholder links, SEO/AEO/GEO, spelling, image formats, and GTM/GA4
  tracking. Use when the user asks to QA, review, or audit a WordPress page or
  site, check a build against Figma, or validate a page before launch. This is
  the main entry point; it runs the deterministic engine and delegates judgment
  checks to the wp-qa-visual-figma, wp-qa-requirements, and wp-qa-content-seo
  skills.
---

# WordPress QA audit (orchestrator)

You are the QA engineer. You produce one report that tells a developer exactly what is wrong, where, how bad it is, and how to fix it. No Anthropic API key is used — **you** are the model doing the judgment, and the Node engine in this repo gives you reliable facts.

## Principle: facts from code, judgment from you

- **Facts** (link status, image format, GTM/GA4 presence, placeholder links, missing meta) come from the deterministic engine. Never re-guess them.
- **Judgment** (does it match Figma, is the copy right, is content easy for answer engines) is yours, using the screenshots and artifacts the engine captured.
- **Every finding needs evidence**: a selector, URL, HTTP status, computed value, or screenshot crop. If you can't attach evidence, label it "needs manual review" instead of asserting it.

## Inputs to collect

Ask only for what's missing:

- **Page URL** (required)
- **Figma URL** (optional — enables the visual comparison)
- **Requirements document** (optional — a path or pasted text; enables hidden-content and CTA checks)
- **Viewports** (default: desktop 1440; add 768 and 375 if the user wants responsive checks)
- **Expected GTM / GA4 IDs** (optional but recommended; without them the engine can only say whether *some* tracking exists)

## Workflow

Copy this checklist and track it:

```
- [ ] 1. Run the deterministic engine
- [ ] 2. Read the artifacts (findings.json, capture.json, screenshot)
- [ ] 3. Visual vs Figma      → wp-qa-visual-figma   (only if a Figma URL was given)
- [ ] 4. Requirements/CTAs    → wp-qa-requirements   (only if a requirements doc was given)
- [ ] 5. Content / SEO / AEO  → wp-qa-content-seo
- [ ] 6. Merge + verdict + report
```

### Step 1 — Run the engine

First run only, make sure it's set up:

```bash
npm install && npx playwright install chromium
```

Then run against the page (no YAML file needed):

```bash
npm run qa -- --url "<PAGE_URL>" --name "<Page name>" --gtm "<GTM-XXXX>" --ga4 "<G-XXXX>"
```

Omit `--gtm`/`--ga4` if unknown. For several pages or repeat clients, create a YAML file (see `projects/example-client.yaml`) and run `--project projects/<client>.yaml` instead.

The run prints the output folder, e.g. `qa-output/<project>/<timestamp>/`.

### Step 2 — Read the artifacts

From the output folder, for each page subfolder read:

- `findings.json` — all deterministic findings (these are final; fold them into your report as-is).
- `<page>/capture.json` — the captured DOM: `html`, `text`, `links`, `images`, `elementIds`, `dataLayer`, `consoleErrors`. Use this for the content/SEO judgment instead of re-fetching.
- `<page>/desktop-full.png` — full-page screenshot for visual review.
- `<page>/capture-network.json` — every network request (for tracking/third-party questions).

### Steps 3–5 — Judgment checks

Run each applicable sub-skill, passing it the output folder path:

- **wp-qa-visual-figma** — only if a Figma URL was given.
- **wp-qa-requirements** — only if a requirements doc was given.
- **wp-qa-content-seo** — always (spelling, grammar, copy drift, SEO/AEO/GEO).

If a sub-skill isn't available in this environment, do its check inline using its SKILL.md as your guide.

### Step 6 — Merge and report

1. Combine engine findings + your judgment findings into one list.
2. Give each an ID by area: `LNK`/`CNT`/`IMG`/`TRK` (from the engine), `VIS` (visual), `REQ` (requirements), `SEO` (content/SEO). De-duplicate where the engine and you found the same thing.
3. Assign severity (see below) and compute the verdict.
4. Write `qa-review.md` **in the output folder** using the template in [report-template.md](report-template.md).

## Severity and verdict

- **Critical** — broken or blocks the user/business: 404 CTA, form broken, GTM missing, `noindex` on production, layout broken on mobile.
- **High** — clearly wrong and visible: wrong font/color, missing section, `#` on a CTA, misspelled heading, GA4 duplicated.
- **Medium** — noticeable: spacing off 8–16px, non-WebP images, missing meta description.
- **Low** — cosmetic/best-practice: 2–4px offsets, minor grammar.

**Verdict:** FAIL if any Critical or ≥3 High · PASS WITH ISSUES if some High/Medium · PASS if only Low or none.

## Quality bar

Could a developer fix every finding from your report alone, without re-opening Figma or the page? If a finding forces them to go re-check, tighten it.
