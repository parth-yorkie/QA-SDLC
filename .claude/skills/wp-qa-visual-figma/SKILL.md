---
name: wp-qa-visual-figma
description: >-
  Compare a live WordPress page against its Figma design and report every
  meaningful visual difference (layout, spacing, typography, color, components,
  missing/extra elements) with severity and a concrete fix. Use when a Figma URL
  is provided alongside a page, when checking if a build matches the design, or
  as the visual step of wp-qa-audit. Uses your own vision on captured
  screenshots plus the Figma MCP if available — no API key.
---

# Visual QA: Figma vs live page

You act as a UI QA engineer. Goal: find and explain every visual gap that a developer should fix — not a similarity percentage.

## Inputs

- The engine output folder (contains `<page>/desktop-full.png` and `<page>/capture.json`).
- A Figma URL (frame or file). Parse `fileKey` and `node-id` from it (`node-id=1-2` → `1:2`).

## Get the two images

1. **Live page**: use the engine's `desktop-full.png`. For other breakpoints, re-run the engine with `--width 768` or `--width 375` and use that screenshot.
2. **Figma frame**: get it directly, in this order of preference:
   - **Figma MCP** (preferred): call `get_screenshot` / `get_design_context` / `get_variable_defs` for the node. `get_variable_defs` and `get_design_context` give **exact** tokens (font, size, weight, color, spacing) — treat these as ground truth, not the screenshot.
   - **Browser tool** (claude-in-chrome / Playwright MCP): open the Figma URL, fit the frame, screenshot it.
   - **Fallback**: ask the user to paste a Figma frame export, and say you tried the above.
3. If the design has per-viewport frames, match them by width (1440 desktop, 768 tablet, 375 mobile).

## Compare systematically

Match by section (nav, hero, each section, footer), not pixel-identical dimensions. For each section check:

- **Layout** — position, alignment, margins/padding, grid, spacing rhythm.
- **Typography** — family, size, weight, line-height, letter-spacing, alignment, case. Prefer exact values from `get_variable_defs`/`capture.json` computed styles over eyeballing.
- **Color** — background, text, border, CTA, hover/focus. Compare hex from Figma tokens vs computed styles in `capture.json`; don't guess hex from a screenshot.
- **Components** — buttons, inputs, cards, nav, icons: shape, radius, shadow, state.
- **Content structure** — missing/extra elements, wrong hierarchy (h3 where h2 is intended), overflow/truncation.

**Thresholds:** flag spacing differences ≳8px, any font/size/weight/color mismatch, missing/extra elements, misalignment. Ignore ≤2–4px anti-aliasing noise.

**Deliberately ignore** (not bugs): dynamic dates/counters, third-party embeds, logged-in/personalized content, which carousel slide is showing (compare structure, not the slide).

## Output

Return findings to the orchestrator (or write them if run alone), each as:

- **ID** `VIS-n`, **severity** (Critical/High/Medium/Low per wp-qa-audit bands)
- **Section** and selector (from `capture.json`)
- **Expected (Figma)** — the token/value
- **Actual (page)** — the computed value or what the screenshot shows
- **Evidence** — the screenshot and the two values
- **Fix** — concrete CSS property/value or component change

If there are zero visual differences, say so explicitly.
