# AI QA Agent for WordPress — AI SDLC Plan

**Owner:** Parth (WordPress Developer + QA)
**Goal:** Cut manual QA time per page by 70–80% while catching more defects than manual review, using an AI agent that compares the Figma design, the requirement document, and the live WordPress page, then gives a clear verdict: **PASS**, **PASS WITH ISSUES**, or **FAIL**.

---

## 1. Key ideas (read this first)

If you're new to AI SDLC, these four ideas will shape every decision you make:

1. **AI SDLC** means using AI at every stage of the software lifecycle: requirements, planning, test design, execution, reporting, and maintenance. It does not mean "one prompt does everything." In this plan, AI is used in two ways:
   - **AI in your QA process:** AI helps you read requirements, write test cases, run checks, and write reports.
   - **Building the AI agent itself:** you follow an SDLC to build, evaluate, and improve the QA agent like any other product.
2. **Use code for facts and AI for judgment.** A link's status code, an image format, or whether a GTM ID exists are facts, so a script should check them. That's 100% reliable and free. "Does this section look like the Figma?" or "Is this copy clear and correct?" need judgment, so that's where the LLM comes in. Most AI QA tools fail because they ask the LLM to guess facts.
3. **Every finding needs evidence.** The agent can only report an issue if it attaches proof: a screenshot crop, a URL, an HTTP status, a CSS value, or a DOM selector. This one rule removes most hallucinated findings.
4. **Human in the loop.** The agent recommends and you approve. Over time, the issues you mark as false positives teach the agent's rules what to ignore.

---

## 2. Where AI fits in your QA lifecycle

| QA stage | Today (manual) | With the agent |
|---|---|---|
| Requirement analysis | Read the doc and remember the hidden items | AI pulls testable requirements out of the doc: tabs, accordions, hovers, CTAs, forms, copy |
| Test planning | Mental checklist | Test plan generated automatically per page, which you review in 2 minutes |
| Test case design | Ad hoc clicking | AI turns each requirement into a step-by-step browser test |
| Execution | Open browser, resize, click, inspect | Playwright runs every check at every breakpoint |
| Defect reporting | Screenshots plus a written list | Report with severity, evidence, annotated screenshots, and the suggested fix |
| Triage | Decide what matters | Severity gates decide PASS/FAIL, and you approve |
| Regression | Re-check everything after fixes | Re-run the agent and diff against the last report so you only see new or fixed issues |
| Learning | Lessons live in your head | False positives and missed bugs feed back into rules and the eval dataset |

---

## 3. Agent architecture

```
                 ┌──────────────────────────────────────────┐
  Inputs         │  Figma URL  •  Page URL(s)  •  Req. doc   │
                 │  Project config (breakpoints, ignore list,│
                 │  expected GTM/GA4 IDs, brand dictionary)  │
                 └───────────────────┬──────────────────────┘
                                     ▼
                       ┌──────────────────────────┐
                       │   Orchestrator agent     │  builds the test plan,
                       │   (planner + verdict)    │  runs the checkers, merges results
                       └────────────┬─────────────┘
       ┌───────────┬───────────┬────┴──────┬────────────┬────────────┐
       ▼           ▼           ▼           ▼            ▼            ▼
   Visual      Functional  Responsive   Links &      SEO/AEO/     Content &
   (Figma)     & content   checker      placeholders GEO          spelling
       ▼           ▼           ▼           ▼            ▼            ▼
   Media       Analytics   Accessibility Performance  Forms       Security &
   (images)    & tracking  (a11y)        (CWV)        checker     WP hygiene
                                     │
                                     ▼
                ┌───────────────────────────────────────────┐
  Outputs       │ findings.json • HTML/MD report • annotated │
                │ screenshots • verdict • (optional) tickets │
                └───────────────────────────────────────────┘
```

**Shared foundation:** one Playwright browser session per page that captures the DOM, network requests, console logs, computed styles, and screenshots once. Every checker reads from that one capture instead of reloading the page, which makes the run fast and consistent.

---

## 4. Check specifications

For each check: **what** it verifies, **how** (code vs. AI), and **what gets flagged**.

### 4.1 Layout matches Figma (Visual checker)

The most valuable check and the hardest one. It uses three layers, from most precise to most subjective:

| Layer | How | Catches |
|---|---|---|
| **A. Design tokens (code)** | Pull exact values from Figma using the Figma connector (`get_design_context`, `get_variable_defs`), then compare them with the browser's computed styles for the matching elements | Wrong font family, size, weight, line-height, letter-spacing, colors, border-radius, padding, gap, max-width |
| **B. Section pixel diff (code)** | Screenshot the Figma frame and the page at the same width, split both into sections (header, hero, sections, footer), and diff them with `pixelmatch` or `odiff` | Shifted elements, missing or extra blocks, wrong spacing |
| **C. Vision review (AI)** | An LLM compares section crops side by side, and only for sections where layer B found differences | Misaligned items, wrong icon, wrong hierarchy, broken visual rhythm, and anything that looks wrong to a human |

- **Text match:** compare the Figma text layers with the page's DOM text and flag missing, extra, or changed copy.
- **Tolerances (configurable):** spacing ±2px, font size exact, colors exact hex (or ΔE < 2), container width ±4px.
- **Ignore list:** dynamic dates, sliders (compare structure only), third-party embeds, CMS placeholder images.
- **Reuse:** your existing `figma-website-visual-qa-auditor` skill already covers layer C plus annotation and severity. Layers A and B make it precise.

### 4.2 Content and functionality (Functional checker)

Requirement-driven, which is where the requirement document matters.

1. **AI extracts the requirements** into structured test cases, for example:
   ```yaml
   - id: REQ-07
     component: "Pricing tabs"
     type: tabs
     steps: ["click tab 'Annual'", "verify price shows '$99/yr'"]
     expected: "Annual pricing panel visible, Monthly hidden"
   ```
2. **Playwright runs each case:** clicks tabs, expands and collapses accordions, hovers to reveal content, opens modals, steps through sliders and carousels, plays video embeds.
3. **CTA checks:** every button and link has the right label, the right destination (from the requirement doc or Figma prototype links), the right `target` (external links open in a new tab with `rel="noopener"`), and visible hover and focus states.
4. **Hidden content is checked for spelling and against Figma too.** Content behind tabs, accordions, and hovers is often never reviewed by hand.
5. **Requirement coverage report:** every requirement is marked ✅ verified, ❌ failed, or ⚠️ couldn't be tested (with the reason).

### 4.3 Responsiveness

- **Breakpoints (default):** 375, 390 (mobile), 768 (tablet), 1024 (small laptop), 1280, 1440 (desktop), 1920 (large). Compare against the Figma mobile, tablet, and desktop frames where they exist.
- **Code checks at each width:**
  - Horizontal scroll: `document.documentElement.scrollWidth > window.innerWidth`, plus the specific elements causing the overflow
  - Overlapping elements (bounding-box intersection of text or buttons)
  - Text overflow or clipping (`scrollWidth > clientWidth` on text nodes)
  - Tap targets smaller than 44×44px on mobile
  - Body text smaller than 14px on mobile, and inputs smaller than 16px (prevents iOS zoom)
  - Images stretched or squashed (rendered ratio vs. natural ratio)
  - Hamburger menu opens, closes, and its links work
  - Elements hidden or shown per breakpoint as the design specifies
- **AI check:** vision review of each breakpoint's full-page screenshot for anything that looks broken.

### 4.4 Broken links and 404s

- Crawl every `<a href>`, plus `src` values (images, scripts, iframes) and CSS `url()` assets.
- Send a HEAD request, falling back to GET, with throttling and a real user agent.
- **Flag:** 4xx, 5xx, timeouts, redirect chains longer than 2 hops, redirect loops, `http://` links on an HTTPS page (mixed content), and links pointing to **staging or local domains** on a production page (for example `*.wpengine.com`, `localhost`, `staging.`).
- Reuse your existing `broken-link-tester` skill.

### 4.5 Temporary or placeholder links

Flag `href` values of: `#`, `#!`, empty, `javascript:void(0)`, `javascript:;`, `http://example.com`, `/test`, `/sample-page` (the WordPress default), and anchors pointing to IDs that don't exist on the page. Allow genuine in-page anchors and tab or accordion toggles when they have a correct `aria-controls` or JS handler.

**Also flag placeholder content:** "Lorem ipsum", "Coming soon", "TBD", "Sample text", "Hello world!", "Just another WordPress site", and default or placeholder images.

### 4.6 SEO, AEO, and GEO

| Area | Checks (code unless marked AI) |
|---|---|
| **Technical SEO** | Title (50–60 chars, unique), meta description (120–160 chars), exactly one H1, logical H1→H2→H3 order, canonical URL, robots meta (**flag `noindex` on production, and require it on staging**), `robots.txt`, XML sitemap includes the page, hreflang (if multilingual), clean URL slug, image alt text, internal link count |
| **Social** | Open Graph (`og:title`, `og:description`, `og:image` at 1200×630, `og:url`), Twitter card, favicon and apple-touch-icon |
| **Structured data** | JSON-LD present and valid: Organization, WebSite, BreadcrumbList, Article/BlogPosting, FAQPage, Product, LocalBusiness, depending on page type. Validate against schema.org |
| **AEO (Answer Engine Optimization)** | **AI:** are there question-style headings with direct 40–60 word answers right below them? Is there an FAQ section with FAQPage schema? Are definitions, steps, and lists formatted so they're easy to pull into answers? |
| **GEO (Generative Engine Optimization)** | `robots.txt` lets AI crawlers in (GPTBot, ClaudeBot, PerplexityBot, Google-Extended) unless the client opts out; `llms.txt` exists (optional, rising standard); **AI:** is the content clear and self-contained, does it name entities, cite stats and sources, and show author, credentials, and dates (E-E-A-T)? Is the important content rendered in HTML rather than only via JS? |

### 4.7 Spelling and grammar

- **Layer 1 (code):** `cspell` with an English dictionary plus a **project dictionary** (brand names, product names, technical terms) so names don't get flagged.
- **Layer 2 (AI):** LLM pass for grammar, context errors ("their/there", "loose/lose"), inconsistent capitalization in headings and buttons, US vs. UK spelling consistency, and punctuation.
- **Copy-drift check:** if the text differs from Figma or the requirement doc, report it as **copy mismatch** rather than a spelling error. It's a different kind of bug with a different owner.
- Covers visible text, hidden content (tabs, accordions, modals), `alt` attributes, meta title and description, button labels, and form placeholders and error messages.

### 4.8 Images and media

- **Format:** flag any raster image that isn't **WebP** (JPG, PNG, GIF). Treat AVIF as acceptable and SVG as correct for icons and logos (both configurable). Check both `<img>` and CSS background images, and look at the actual `Content-Type` header, not only the file extension, because WordPress plugins often serve WebP from a `.jpg` URL.
- **Weight:** flag images over 200KB (configurable), and hero images over 400KB.
- **Sizing:** natural size more than 2× the rendered size means the image is oversized. Also flag missing `width`/`height` attributes (they cause layout shift) and missing `srcset` on large images.
- **Loading:** below-the-fold images should use `loading="lazy"`, and the LCP or hero image should **not** be lazy-loaded (ideally `fetchpriority="high"`).
- **Alt text:** missing alt text, alt text like "image" or "IMG_1234", or the file name used as alt text.
- **Video:** has a poster image, doesn't autoplay with sound, and has captions if required.

### 4.9 GTM and GA4

Detected from **network traffic and the runtime state of the page**, not just the HTML source:

| Check | How |
|---|---|
| GTM container loaded | Request to `googletagmanager.com/gtm.js?id=GTM-XXXX`, plus the `<noscript>` iframe right after `<body>` |
| Correct container | GTM ID matches the expected ID in the project config (catches staging or old containers) |
| GA4 loaded | `gtag/js?id=G-XXXX`, or GA4 configured inside GTM |
| GA4 actually sending data | `collect?v=2&tid=G-XXXX&en=page_view` request observed |
| Duplicate tracking | GA4 loaded twice (hardcoded and via GTM) causes double page views. **Flag** |
| `dataLayer` | `window.dataLayer` exists, with expected custom events on CTA clicks and form submits (from the requirement doc) |
| Consent Mode v2 | `gtag('consent','default',…)` fires **before** tags, and tags respect a denied consent state |
| Environment | Staging should not send data to the production GA4 property |

### 4.10 Third-party tracking inventory

Report **every** third-party script and pixel, grouped by category, from the captured network requests:

- **Analytics:** GA4, Universal Analytics (deprecated, so flag it), Microsoft Clarity, Hotjar, Mixpanel, Matomo
- **Ads and pixels:** Meta Pixel (`connect.facebook.net/.../fbevents.js`), LinkedIn Insight (`snap.licdn.com`), Google Ads (`AW-`), Microsoft UET (`bat.bing.com`), TikTok, X/Twitter, Reddit
- **Marketing and CRM:** HubSpot, Marketo, Pardot, Intercom, Drift, Zendesk
- **Other:** reCAPTCHA, YouTube or Vimeo embeds, Google Fonts, CDNs, chat widgets

For each: name, ID, request URL, **whether it fired before consent** (a privacy risk), and its performance cost (KB, blocking time).

---

## 5. Extra checks to raise your QA standard

These are often missed in manual QA and are cheap to automate:

| Check | Why it matters |
|---|---|
| **Accessibility (WCAG 2.2 AA)** using `axe-core` | Color contrast, missing labels, keyboard navigation, focus visibility, ARIA misuse. Legal risk (ADA/EAA) and SEO benefit |
| **Performance / Core Web Vitals** using Lighthouse | LCP < 2.5s, CLS < 0.1, INP < 200ms, TTFB, render-blocking CSS/JS, unused JS (from page-builder bloat). Reuse your `page-load-perf-analyzer` skill |
| **Forms** | Required-field validation, error messages, success message or redirect, email actually received (test inbox), spam protection present, GTM event fires on submit |
| **Console and JS errors** | Any JS error on load or interaction, failed network requests, PHP notices or warnings printed in the HTML |
| **WordPress hygiene** | `WP_DEBUG` output visible, "Search engines discouraged" setting on production, default tagline, admin bar leaking, `?ver=` exposing the WP version, `/wp-json/wp/v2/users` exposing usernames, `xmlrpc.php` open, sample page or post still published |
| **Security headers** | HTTPS enforced, HSTS, X-Content-Type-Options, X-Frame-Options or CSP frame-ancestors, Referrer-Policy |
| **Cookie and consent** | Banner appears, no non-essential cookies before consent, reject works, privacy policy linked |
| **Cross-browser** | Chromium, Firefox, WebKit (Safari) using Playwright's built-in engines |
| **Typography and fonts** | Fonts load (no fallback font shown), `font-display: swap`, no FOIT/FOUT flash |
| **404 page** | Custom 404 exists, returns a real `404` status (not a soft 200), and links back home |
| **Print and dark mode** | Optional, per client |
| **Regression diff** | Compare against the previous run so you see only new, fixed, and still-open issues |

---

## 6. Output: the QA report

### 6.1 Finding format (every finding, every checker)

```json
{
  "id": "VIS-012",
  "checker": "visual",
  "title": "Hero CTA button padding differs from Figma",
  "severity": "high",
  "confidence": 0.92,
  "breakpoint": "1440",
  "location": { "selector": ".hero .btn-primary", "section": "Hero" },
  "expected": "padding: 16px 32px (Figma)",
  "actual": "padding: 12px 24px (computed)",
  "evidence": ["screenshots/1440/hero-annotated.png"],
  "recommendation": "Set .btn-primary padding to 16px 32px",
  "owner": "dev"
}
```

### 6.2 Severity and verdict gates

| Severity | Meaning | Examples |
|---|---|---|
| **Critical** | Broken or blocks the user or business | 404 CTA, form doesn't submit, GTM missing, `noindex` on production, layout broken on mobile |
| **High** | Clearly wrong and visible | Wrong font or color, missing section, `#` link on a CTA, misspelled heading, GA4 duplicated |
| **Medium** | Noticeable deviation | Spacing off by 8–16px, non-WebP images, missing meta description, weak alt text |
| **Low** | Cosmetic or best practice | 2–4px offsets, missing `llms.txt`, minor grammar |

**Verdict:**
- **FAIL:** any Critical issue, or 3 or more High issues
- **PASS WITH ISSUES:** no Critical issues, and only Medium or Low issues (or 1–2 High)
- **PASS:** only Low issues, or none

### 6.3 Report sections

1. Verdict, match score, and counts by severity
2. Requirement coverage (✅/❌/⚠️ per requirement)
3. Findings by checker, with annotated screenshots
4. Tracking and third-party inventory
5. SEO/AEO/GEO scorecard
6. Performance and accessibility summary
7. "Couldn't verify" list (be honest about what the agent couldn't test)
8. Change since last run (regression diff)

Formats: HTML (to share with the client or PM), Markdown (for tickets), JSON (for automation). Optional: create Jira, Linear, or ClickUp tickets automatically for Critical and High findings.

---

## 7. Recommended tech stack

| Purpose | Tool | Why |
|---|---|---|
| Language | **Node.js + TypeScript** | You already know JS from WordPress, and it has the best Playwright support |
| Browser automation | **Playwright** | Multi-browser, viewport emulation, network capture, screenshots, tracing |
| Figma data | **Figma MCP** (already connected) or the Figma REST API | Exact tokens, frame screenshots, text layers |
| Pixel diff | `pixelmatch` or `odiff` | Fast, deterministic |
| Accessibility | `@axe-core/playwright` | Industry standard |
| Performance | Lighthouse (Node API) | Core Web Vitals and opportunities |
| HTML parsing | `cheerio` | Fast SEO and meta checks |
| Spelling | `cspell` + LLM | Dictionary checks plus context |
| Schema validation | `schema-dts` / structured-data validator | JSON-LD checks |
| LLM | Claude (vision + reasoning) | Visual judgment, requirement extraction, copy review |
| Reports | Handlebars/React → HTML | Shareable reports |
| Runner | CLI + Cursor skill + (later) GitHub Actions/CI | Run on demand, from chat, or on every deploy |

**Project config (one file per client project):**
```yaml
project: "Acme Corp"
pages:
  - name: Home
    url: https://staging.acme.com/
    figma: https://www.figma.com/design/XXXX/Acme?node-id=1-2
    figma_mobile: https://www.figma.com/design/XXXX/Acme?node-id=1-3
requirements_doc: ./docs/acme-requirements.docx
environment: staging            # staging | production (changes noindex/GA rules)
auth: { basic_user: "...", basic_pass_env: "STAGING_PASS" }
breakpoints: [375, 768, 1024, 1440, 1920]
tracking:
  gtm_id: GTM-ABC123
  ga4_id: G-XYZ789
images: { allowed_formats: [webp, avif, svg], max_kb: 200 }
dictionary: [Acme, SaaS, HubSpot]
ignore_selectors: [".testimonial-slider .date", "#live-chat"]
tolerances: { spacing_px: 2, width_px: 4, color_delta_e: 2 }
```

---

## 8. Build roadmap (AI SDLC phases for the agent itself)

### Phase 0: Learn and set up (Week 1)
- Learn the basics: Playwright, prompting vs. agents vs. tools (MCP), and why evals matter.
- Set up the repo, TypeScript, Playwright, and the config file format.
- **Exit criteria:** a script opens a staging URL at 3 breakpoints and saves screenshots plus a network log.

### Phase 1: Requirements and the golden dataset (Week 1–2) ⭐ most important — 🟡 HARNESS BUILT
- Pick **5–10 past projects** where you know the bugs that were found (or deliberately add bugs to a test page: a `#` link, a PNG, a misspelling, wrong padding, a missing GTM tag).
- Write down the **expected findings** for each. This is your **eval set**, the answer key that tells you whether the agent is actually good.
- **Exit criteria:** an eval set with at least 50 known issues across the categories.
- ✅ **Harness done:** `npm run eval` runs the engine against labeled pages and reports recall + false positives (`eval/manifest.yaml`, `eval/expected/*.yaml`, `src/eval.ts`). The bundled fixture case has **42 labeled bugs** and currently passes at **100% recall, 0 false positives**.
- 🟡 **Still to do (your part):** add 5–10 **real** client pages with answer keys to reach the 50-issue target. The fixture alone proves the checkers work, but real pages are what prove it on real WordPress builds.

### Phase 2: Deterministic checkers, the MVP (Week 2–4) ✅ BUILT
Build the fact-based checks first. They're reliable, fast, and give immediate value:
1. ✅ Placeholder `#` links and placeholder content
2. ✅ Broken links and 404s (live HTTP crawl: 4xx/5xx, unreachable, redirect loops/chains, insecure http)
3. ✅ Image format, size, and alt text
4. ✅ GTM, GA4, and the third-party tracking inventory
5. ✅ Technical SEO, OG tags, and schema (environment-aware noindex rule)
6. ✅ Responsive overflow and tap targets (375/768/1440 by default)
7. ✅ Runtime (JS console + failed resource requests) and WP hygiene (debug output, version disclosure, REST user enumeration, xmlrpc, readme)
8. ✅ Accessibility (axe-core, WCAG 2.0/2.1 A & AA) and performance (Core Web Vitals measured in-session: LCP, CLS, TTFB, FCP, page weight, requests, render-blocking)
- Output: JSON findings plus a Markdown report, a `capture.json` artifact, and a full-page screenshot.
- **Exit criteria:** catches over 95% of the deterministic issues in the eval set with under 5% false positives. _(Pending Phase 1 eval set to measure against.)_
- **Note on performance:** Core Web Vitals are measured directly in the Playwright session rather than via a separate Lighthouse Chrome. Lighthouse's lab score and "opportunities" can be added later if the official score is needed.

### Phase 3: AI checkers (Week 4–7) — 🟡 skills built + measurement wired
1. **Requirement doc → test cases** (LLM extracts them, you review, Playwright runs them) — skill: `wp-qa-requirements`
2. **Figma comparison**: token compare first, then section pixel diff, then vision review — skill: `wp-qa-visual-figma`
3. **Spelling and grammar** with context, plus the copy-drift check against Figma — skill: `wp-qa-content-seo`
4. **AEO/GEO content review** — skill: `wp-qa-content-seo`
- Rule: every AI finding needs evidence, and anything with confidence below 0.7 goes into a "needs human review" bucket rather than the main findings.
- ✅ **Measurement wired:** the skills emit `ai-findings.json` in the engine's `Finding` schema (see `.claude/skills/wp-qa-audit/ai-findings.schema.md`), and `npm run eval` merges them with the engine findings and scores recall/precision **identically**. The fixture case includes a spelling bug only the AI check catches, and passes at 100% recall via a sample `ai-findings.json`.
- **Exit criteria:** visual and functional recall of at least 80% and precision of at least 85% on the eval set — now measurable; needs real labeled pages + real skill runs to confirm.

### Phase 4: Orchestrator, verdict, and reporting (Week 7–8) — 🟡 partial
- Orchestrator agent: reads the config, builds the test plan, runs the checkers in parallel, de-duplicates findings, applies severity gates, and writes the verdict. _(Claude skill `wp-qa-audit` covers the chat path.)_
- ✅ **Regression diff:** each run compares findings with the previous run (or `--baseline`) and reports New / Fixed / Still open in `report.md` and `diff.json`.
- HTML report with annotated screenshots.
- **Exit criteria:** one command (`qa-agent run --project acme.yaml`) produces a full report in under 10 minutes per page.

### Phase 5: Integrate into your workflow (Week 8–10)
- **Cursor skill:** type "QA the Acme home page" in chat and the agent runs and summarizes.
- **CI:** run automatically when you deploy to staging (GitHub Actions or a WP Engine/Kinsta deploy hook).
- **Ticketing:** push Critical and High findings to Jira, ClickUp, or Linear.
- **Exit criteria:** you use it on every real project for 2 weeks.

### Phase 6: Measure, learn, and improve (ongoing)
- On every report, mark each finding ✅ valid or ❌ false positive, and log any bug the agent missed.
- Add missed bugs to the eval set and re-run evals before every change to prompts or rules (this is regression testing for the agent).
- Tune tolerances and ignore lists per client.

---

## 9. Success metrics

| Metric | Baseline (measure now) | Target |
|---|---|---|
| Manual QA time per page | e.g. 2–3 hrs | ≤ 30 min (agent run + your review) |
| Defects caught before client review | measure | +30% |
| Defects escaping to the client or production | measure | −50% |
| False positive rate | — | < 10% |
| Recall on the eval set (deterministic) | — | > 95% |
| Recall on the eval set (visual/functional) | — | > 80% |
| Cost per page run (LLM) | — | < $1 |

---

## 10. Risks and how to handle them

| Risk | Mitigation |
|---|---|
| Figma uses placeholder copy or images that differ from the real content | Treat as **copy drift** (info level) and use ignore selectors |
| Dynamic content (sliders, dates, popups) causes false diffs | Pause animations, freeze sliders on slide 1, dismiss popups and cookie banners before capture |
| Staging behind basic auth, a login, or Cloudflare | Store auth in config and env variables, and whitelist the runner IP |
| LLM hallucinates issues | Evidence required, confidence threshold, deterministic checks first, human approval |
| Link checking gets rate-limited or blocked | Throttle requests, cache results, use a real user agent, and retry with GET |
| Figma frames aren't 1:1 with breakpoints | Map frames to breakpoints in config, and compare by section rather than the full page |
| LLM cost grows | Run vision only on sections that failed the pixel diff, and cache Figma data |
| Client data privacy | Don't send credentials or PII to the LLM, and redact form test data |

---

## 11. Your first 5 actions

1. **Measure your baseline:** time your next 2 manual QA passes and list every bug you find. That becomes your first eval data.
2. **Build a "buggy test page"** on a local WP install with one deliberate bug per check category.
3. **Start Phase 2 with the three quickest wins:** `#` links, non-WebP images, and GTM/GA4/tracking detection. You'll get value within days.
4. **Run your existing skills** (`figma-website-visual-qa-auditor`, `broken-link-tester`, `page-load-perf-analyzer`) on a real page to see what they already do well and where they fall short.
5. **Pick one real client page** with a Figma file and requirement doc as the pilot for the full flow.
