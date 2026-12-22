# ai-findings.json

Write beside `findings.json` in the run folder. Same shape as engine findings (for eval).

```json
{
  "generatedAt": "ISO-8601",
  "page": "Home",
  "url": "https://…",
  "findings": [
    {
      "id": "SPL-001",
      "checker": "spelling",
      "title": "…",
      "severity": "medium",
      "location": { "selector": "…" },
      "actual": "…",
      "expected": "…",
      "recommendation": "…"
    }
  ]
}
```

**ID prefixes:** `VIS` · `REQ` · `SPL` · `GRM` · `DRIFT` · `AEO` · `GEO` (required for eval). Severity = wp-qa-audit bands. Evidence required; no invented issues.