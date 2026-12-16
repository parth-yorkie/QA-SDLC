---
name: wp-qa-requirements
description: >-
  Turn a requirements document into testable checks for a WordPress page and
  verify them, focusing on hidden and interactive content — tabs, accordions,
  hover reveals, modals, sliders — and CTA label/destination/target. Use when a
  requirements doc (or spec) is provided for a page, or as the requirements step
  of wp-qa-audit. Reads the engine's capture.json and drives a browser when one
  is available — no API key.
---

# Requirement & interaction QA

Verify that the page does what the requirements say, especially content a manual reviewer rarely clicks into.

## Inputs

- The requirements document (file path or pasted text). If it's `.docx`/`.pdf`, extract the text first.
- The engine output folder (`<page>/capture.json` has DOM text incl. hidden panels, all links, and element IDs).
- Optionally a browser tool (claude-in-chrome / Playwright MCP) for real interaction.

## Step 1 — Extract testable requirements

Read the document and produce a numbered list. For each, capture component, action, and expected result:

```yaml
- id: REQ-1
  component: "Pricing tabs"
  type: tabs            # tabs | accordion | hover | modal | slider | cta | form | copy | visibility
  action: "click the 'Annual' tab"
  expected: "Annual pricing panel shows, Monthly hides; price reads $99/yr"
```

Include CTAs explicitly: every button/link the doc mentions → expected label + destination + target (new tab?).

## Step 2 — Verify

**Content presence (always possible from `capture.json`):** the engine captures text inside hidden tabs/accordions/modals too. Confirm each required piece of content exists in `capture.json.text` and that the controls exist in `elementIds` / `links`.

**Interaction (needs a browser tool):** if one is available, open the page and actually:

- **Tabs** — click each tab; verify the right panel shows and others hide.
- **Accordions** — expand/collapse each; verify content and that it toggles.
- **Hover reveals** — hover the trigger; verify revealed content.
- **Modals/popups** — open and close; verify content and that close works.
- **Sliders/carousels** — step through; verify arrows/dots and slide count.
- **CTAs** — check label text, that the destination matches the requirement/Figma prototype link, correct `target`/`rel` for external links, and a visible hover/focus state.
- **Forms** (if in scope) — submit empty (validation fires), submit valid (success/redirect), confirm a GTM/dataLayer event fires if required.

If no browser tool is available, verify everything you can from `capture.json`, and mark interaction-only items **⚠️ couldn't test (no browser tool)** rather than guessing.

## Step 3 — Report coverage

Return a coverage table and findings to the orchestrator:

| # | Requirement | Result | Evidence |
|---|---|---|---|
| REQ-1 | Annual tab shows $99/yr | ✅ verified / ❌ failed / ⚠️ couldn't test | selector, text, or screenshot |

For every ❌, add a finding (ID `REQ-n`) with expected vs actual, severity (a broken CTA or missing required content is High/Critical), and a concrete fix.
