---
name: wp-qa-content-seo
description: >-
  Review a WordPress page's content and SEO/AEO/GEO quality — spelling, grammar,
  copy drift from Figma/requirements, meta tags, headings, structured data,
  Open Graph, answer-engine readiness, and AI-crawler access. Use as the
  content/SEO step of wp-qa-audit, or when the user asks to check copy, spelling,
  SEO, AEO, or GEO on a page. Reads the engine's capture.json — no API key.
---

# Content & SEO/AEO/GEO review

Judge the things that need a human eye, using the captured DOM so you work from the real rendered page.

## Inputs

- The engine output folder: `<page>/capture.json` has `html`, `text`, `links`, `images` (with alt), and `finalUrl`.
- Optionally the Figma design and/or requirements doc, to check copy drift.

## 1. Spelling & grammar

Scan `capture.json.text` plus `alt` text, button labels, meta title/description, and form placeholders.

- Flag misspellings, but **do not** flag brand/product/technical terms — build a small allow-list from the Figma/requirements/domain and note it.
- Flag grammar and context errors (their/there, loose/lose), inconsistent heading/button capitalization, and mixed US/UK spelling.
- Report each with the sentence and a suggested correction. Severity: a misspelling in an H1/CTA is High; body typo is Medium/Low.

## 2. Copy drift

If Figma or the requirements text is available, compare the page copy to it. Differences are **copy drift** (wrong content), not spelling — report separately with expected vs actual.

## 3. Technical SEO (parse `capture.json.html`)

- `<title>` present, unique, ~50–60 chars.
- `<meta name="description">` present, ~120–160 chars.
- Exactly one `<h1>`; headings nest logically (no h2→h4 jumps).
- `<link rel="canonical">` present and self-referential.
- `robots` meta: **flag `noindex`/`nofollow` on production** (Critical); expect it on staging.
- Open Graph: `og:title`, `og:description`, `og:image` (~1200×630), `og:url`; Twitter card; favicon.
- Image `alt` coverage (cross-check the engine's IMG findings; don't duplicate).
- Clean, readable URL slug.

## 4. Structured data (JSON-LD in the HTML)

- Find `<script type="application/ld+json">` blocks; verify they parse.
- Check the types fit the page: Organization/WebSite, BreadcrumbList, Article/BlogPosting, FAQPage, Product, LocalBusiness.
- Flag invalid JSON, missing required fields, or schema that doesn't match visible content.

## 5. AEO — answer-engine optimization (judgment)

- Are there question-style headings with a direct 40–60 word answer right below?
- Is there an FAQ section, ideally backed by FAQPage schema?
- Are definitions, steps, and comparisons in clear lists/tables that an answer engine can lift?

## 6. GEO — generative-engine optimization (judgment)

- Fetch `/robots.txt`: do AI crawlers have access (GPTBot, ClaudeBot, PerplexityBot, Google-Extended)? Flag if blocked **unless** the client opted out.
- Is key content in server-rendered HTML (present in `capture.json.html`) rather than injected only by JS?
- Is the content self-contained, entity-rich, and does it show author/credentials/dates (E-E-A-T)? Note `llms.txt` if present (nice-to-have).

## Output

Return findings to the orchestrator, each with ID `SEO-n` (or `CNT-n` for pure content/spelling), severity, the exact text/tag as evidence, and a concrete fix. Group as: Spelling & grammar, Copy drift, Technical SEO, Structured data, AEO, GEO.
