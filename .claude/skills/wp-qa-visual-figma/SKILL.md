---
name: wp-qa-visual-figma
description: >-
  Compare a WordPress page to Figma (layout, type, color, components). Use when a
  Figma URL is given or as the visual step of wp-qa-audit. Figma MCP or
  screenshot; no API key.
---

# wp-qa-visual-figma

**Input:** `qa-output/.../<page>/desktop-full.png`, `capture.json`, Figma URL (`node-id=1-2` → `1:2`).

**Figma:** Prefer MCP `get_design_context` / `get_variable_defs` (exact tokens) + `get_screenshot`. Other breakpoints: re-run engine `--width 768` or `375`. Match frames by width (1440 / 768 / 375).

**Compare by section** (nav → footer): layout/spacing (flag ≥8px), typography & color (tokens vs computed — don't guess hex from PNG), components, missing/extra blocks. Ignore dates, embeds, carousel slide index.

**Output:** `VIS-###` findings for `ai-findings.json` — severity per wp-qa-audit, expected (Figma), actual, selector, fix. Say explicitly if zero gaps.