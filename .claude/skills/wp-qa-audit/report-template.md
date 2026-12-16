# QA review — {{Page name}}

**URL:** {{url}}
**Figma:** {{figma url or "not provided"}}
**Date:** {{date}}
**Verdict:** {{PASS | PASS WITH ISSUES | FAIL}}

| Severity | Count |
|---|---|
| Critical | {{n}} |
| High | {{n}} |
| Medium | {{n}} |
| Low | {{n}} |

## Requirement coverage
_Only if a requirements document was provided._

| # | Requirement | Result |
|---|---|---|
| REQ-1 | {{…}} | ✅ verified / ❌ failed / ⚠️ couldn't test |

## Findings

For each finding:

### {{ID}} · {{title}}  — {{severity}}

- **Where:** `{{selector}}` / {{url}} / {{breakpoint}}
- **Expected:** {{Figma value, requirement, or correct state}}
- **Actual:** {{what the page shows, with evidence}}
- **Evidence:** {{screenshot crop path, HTTP status, computed CSS, or network URL}}
- **Impact:** {{why it matters to a user or the business}}
- **Fix:** {{concrete change — CSS property/value, content edit, config change}}

## Tracking & third-party inventory
_From the engine's tracking check and capture-network.json._

| Service | Category | ID(s) | Fired before consent? |
|---|---|---|---|
| {{…}} | {{…}} | {{…}} | {{yes/no}} |

## Couldn't verify
_Be honest about anything the audit could not check (e.g. tags behind cookie consent, interactions needing a logged-in user)._

- {{item}} — {{why}}
