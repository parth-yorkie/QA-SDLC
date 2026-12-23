# QA-SDLC — AI QA agent for WordPress pages

An automated QA agent that opens a WordPress page in a real browser and checks it for common launch bugs. It gives each page a **PASS**, **PASS WITH ISSUES**, or **FAIL** verdict plus a detailed report.

Current checks (Phase 2 — the deterministic, fact-based ones):

- **Placeholder links** — `#`, `javascript:void(0)`, empty `mailto:`/`tel:`, in-page anchors pointing at missing sections, links to `example.com`/`localhost`/your staging domains, WordPress default pages like `/sample-page/`, and **staging / pre-production URLs** on production QA (`wpengine`, `wpenginepowered`, `staging`, `stg`, `dev` hosts). Staging links are ignored when the page you are auditing is itself on staging.
- **Placeholder content** — Lorem ipsum, "Just another WordPress site", TBD/TODO markers, unfilled template tokens. Includes text hidden inside tabs, accordions and modals.
- **Broken links / 404s** — crawls every real link over HTTP and flags 4xx/5xx, unreachable hosts, redirect loops, long redirect chains, and insecure `http://` links on an HTTPS page.
- **Images** — anything not WebP/AVIF/SVG (detected from the `Content-Type` the server actually sends, not the file extension), broken images, oversized files, images much larger than displayed, missing/weak `alt` text, missing `width`/`height`, and above-the-fold images that are lazy-loaded.
- **Responsiveness** — tests each breakpoint (default 375/768/1440) for horizontal scroll (with the element causing it), tap targets under 44×44px, text under 12px, and inputs under 16px (iOS zoom).
- **Technical SEO** — title and meta-description length, exactly one H1, heading-order jumps, canonical, environment-aware `noindex` (required on staging, forbidden on production), viewport/lang/charset, Open Graph tags, favicon, and JSON-LD structured data (presence + valid JSON). **`report.html`** includes a **Technical SEO** snapshot; Critical/High/Medium findings use **See Proof** popups (no full-page image in the report).
- **Accessibility** — axe-core scan against WCAG 2.0/2.1 A & AA (contrast, labels, alt text, link/button names, ARIA, heading order, …), with the offending elements.
- **Performance / Core Web Vitals** — LCP, CLS, TTFB, FCP, total page weight, request count, render-blocking scripts/styles, and main-thread long tasks, measured in the live session.
- **Runtime errors** — JavaScript console/page errors and failed resource requests (scripts, CSS, fonts, APIs).
- **WordPress hygiene** — leaked PHP debug output (WP_DEBUG), version disclosure (generator meta), REST-API user enumeration, open `xmlrpc.php`, public `readme.html`, and a visible admin bar.
- **GTM / GA4 / tracking** — wrong or missing GTM container, containers that fail to load, GA4 not sending or sending duplicate page views, leftover Universal Analytics, missing Consent Mode, tags firing before consent, and a full inventory of ~30 third-party services (Meta, LinkedIn, Clarity, Hotjar, HubSpot, …) with their IDs.

> See `QA-Agent-AI-SDLC-Plan.md` for the full roadmap, including the visual (Figma), responsiveness, broken-link, SEO/AEO/GEO, spelling and accessibility checks coming in later phases.

## Requirements

- Node.js 20+ (tested on v22)
- The checks run headless Chromium via Playwright.

## Setup

```bash
npm install
npx playwright install chromium   # one-time browser download
```

## Run it on a site

1. **Create a project file.** Copy the example and edit it:

   ```bash
   cp projects/example-client.yaml projects/acme.yaml
   ```

2. **Fill in the details** — page URLs, the GTM/GA4 IDs the client expects, and your staging domains:

   ```yaml
   project: Acme Corp

   pages:
     - name: Home
       url: https://staging.acme.com/
     - name: Pricing
       url: https://staging.acme.com/pricing/

   viewport: { width: 1440, height: 900 }

   tracking:
     gtm_id: GTM-XXXXXXX        # container the client expects; list several as [GTM-A, GTM-B]
     ga4_id: G-XXXXXXXXXX       # GA4 measurement ID
     consent_required: true     # flag marketing tags that fire before cookie consent

   images:
     allowed_formats: [webp, avif, svg]
     max_kb: 200

   links:
     forbidden_hosts: [staging.acme.com, acme.wpengine.com]
   ```

   Staging behind HTTP basic auth? Put the password in an env var (never in the file):

   ```yaml
   auth:
     username: acme
     password_env: ACME_STAGING_PASS
   ```
   ```bash
   export ACME_STAGING_PASS='...'
   ```

3. **Run the agent:**

   ```bash
   npm run qa -- --project projects/acme.yaml
   ```

   Or skip the file entirely and check a single URL:

   ```bash
   npm run qa -- --url https://staging.acme.com/ --name Home --gtm GTM-XXXXXXX --ga4 G-XXXXXXXXXX
   ```

   Options:

   | Flag | What it does |
   |---|---|
   | `--project <file>` | Path to the project YAML |
   | `--url <url>` | Check a single URL without a YAML file |
   | `--name <name>` | Page name for the one-off `--url` run |
   | `--gtm` / `--ga4` | Expected GTM / GA4 IDs for the `--url` run |
   | `--figma <url>` | Figma URL to attach (used by the visual skill) |
   | `--width <px>` | Viewport width (default 1440) |
   | `--page "<name>"` | With `--project`, check only one page by its `name` |
   | `--headed` | Show the browser instead of running headless |
   | `--baseline <folder>` | Compare against a specific earlier run folder instead of the latest one |

   (Provide either `--project` or `--url`.)

## What you get

Each run writes a timestamped folder under `qa-output/<project>/<timestamp>/`:

- `report.md` / **`report.html`** — automated findings (HTML is styled for sharing; **See Proof** popups for Critical/High/Medium; keep the page folder next to the HTML).
- **`qa-review.html`** — same layout, merges `ai-findings.json` when present (`npm run review-html -- <folder>` after Claude adds AI findings).
- `findings.json` — the same findings as structured data (for tickets or automation).
- `diff.json` — the regression diff against the previous run (or `--baseline`).
- `<page>/desktop-full.png` — full-page screenshot.
- `<page>/capture.json` — the captured DOM (HTML, text, links, images, dataLayer, console errors); used by the Claude skills.
- `<page>/capture-network.json` — every network request the page made.

The command exits with code `1` if any page is a **FAIL**, so it can gate a deploy in CI.

### Regression diff

Every run after the first compares findings with the previous run of the same project and reports:

- **New** — appeared since last time (a regression, or a bug that was missed)
- **Fixed** — present last time, gone now
- **Still open** — present in both

Findings are matched by a stable fingerprint (checker + title + element/URL), so sequential IDs like `IMG-003` can change without breaking the comparison. The first run of a project says there is nothing to compare. Use `--baseline qa-output/<project>/<timestamp>` to compare against a specific earlier report.

### Verdict rules

- **FAIL** — any Critical issue, or 3+ High issues
- **PASS WITH ISSUES** — some High or Medium issues
- **PASS** — only Low issues, or none

## Portable skill (Claude, Cursor, any agent)

**One skill file** — copy `skills/wp-qa/` to your agent’s skills folder. See [skills/wp-qa/INSTALL.md](skills/wp-qa/INSTALL.md).

```bash
cp -R skills/wp-qa ~/.claude/skills/wp-qa    # Claude Code
cp -R skills/wp-qa ~/.cursor/skills/wp-qa   # Cursor (user skills)
```

Prompt: *Run **wp-qa** on `https://…`*.

- **Full mode:** agent runs `wp-qa --url …` (after `npm link` in this repo — once per machine).
- **Lite mode:** skill + browser/Figma only; no repo required (less accurate for GTM/links).

## Using it from Claude (no API key)

The deterministic engine above checks facts. The judgment parts — matching Figma, verifying requirements, spelling and SEO/AEO/GEO — are done by **Claude itself** via a set of skills in `.claude/skills/`. Nothing calls an API, so **no `ANTHROPIC_API_KEY` is needed**: Claude runs the engine as a tool and reasons over the artifacts it captures.

Load them in **Claude Code** or **Claude Desktop** (they read `.claude/skills/` in the repo). Example prompt:

> Run **wp-qa-audit** on `https://staging.client.com/` — Figma `…`, GTM `GTM-…`, GA4 `G-…`.

Claude should run `npm run qa`, read `qa-output/...`, then apply judgment skills and write `qa-review.md` + `ai-findings.json` in that folder.

| Skill | What Claude does |
|---|---|
| `wp-qa-audit` | Entry point. Runs the engine, reads the artifacts, delegates the judgment checks, and writes a merged `qa-review.md` with a verdict. |
| `wp-qa-visual-figma` | Compares the page screenshot to the Figma frame (uses the Figma MCP for exact tokens when available). |
| `wp-qa-requirements` | Turns the requirements doc into checks and verifies hidden content (tabs, accordions, hovers, modals) and CTAs. |
| `wp-qa-content-seo` | Spelling, grammar, copy drift, meta/headings/structured data, and AEO/GEO readiness. |

Invoke `wp-qa-audit` and it orchestrates the rest. Each skill also works on its own.

## Measuring accuracy (eval harness)

The eval harness is the "answer key" that tells you whether the agent is actually good — and whether a change made it better or worse. It runs the full engine against labeled pages and reports **recall** (did it catch the known bugs) and **false positives** (did it flag things that aren't bugs).

```bash
npm run eval
```

Out of the box it self-tests against the bundled buggy fixture (42 labeled bugs) and should report **100% recall, 0 false positives**. It writes `eval-output/eval-report.md` and exits non-zero if recall drops below the threshold or any unexpected finding appears — so it doubles as a regression test for the checkers.

**Add your own pages** (this is Phase 1 of the plan, and the most valuable thing you can do):

1. Pick a real page where you know the bugs.
2. Create an answer key in `eval/expected/<name>.yaml` (see `eval/expected/demo-fixture.yaml` for the format: `expect` = bugs that must be found, `allow` = acceptable extras).
3. Add a case to `eval/manifest.yaml` pointing at the page (via `project:` or `url:`) and the answer key.
4. Run `npm run eval`.

The bigger this labeled set, the more you can trust the agent — especially before turning on the Phase 3 AI checks.

**AI checks are measured too.** The Claude skills write their judgment findings to `ai-findings.json` (same `Finding` shape as the engine; see `.claude/skills/wp-qa-audit/ai-findings.schema.md`). Point a case at that file with `aiFindings:` in the manifest and the eval **merges engine + AI findings and scores them identically** — so a missed spelling/visual/requirement bug shows up as a lost recall point and a hallucinated one as a false positive. The fixture case demonstrates this with a spelling bug only the AI check catches.

## Try it without a real site

A demo runs all checks against a local test page seeded with ~24 deliberate bugs:

```bash
npm run demo
```

It starts a local server, generates the fixture images, runs the agent, and writes a report under `qa-output/demo-fixture/`. Good for seeing the output format and for sanity-checking changes to the checkers.

## Project layout

```
src/
  cli.ts              entry point: runs checkers, builds the report
  capture.ts          loads a page in Playwright, records DOM + network + screenshot
  config.ts           loads and validates a project YAML
  report.ts           verdict logic + Markdown report
  types.ts            shared types
  checkers/
    placeholders.ts   placeholder links + content
    images.ts         image format / weight / alt / loading
    tracking.ts       GTM / GA4 / consent / third-party inventory
projects/             one YAML per client (example-client.yaml is the template)
fixtures/             local buggy test page + demo runner
.claude/skills/       Claude skills for the judgment checks (load these in Claude)
```

## Troubleshooting

- **`Executable doesn't exist …` / Playwright asks to install browsers** — run `npx playwright install chromium`.
- **Tags show as "configured but not sending data"** — the agent does not click "Accept" on cookie banners yet, so tags gated behind consent won't fire during the run. Verify those manually or in GTM Preview.
- **Only desktop is checked** — pages are loaded at the `viewport` width only (1440px by default). Responsive breakpoints are a later phase.
