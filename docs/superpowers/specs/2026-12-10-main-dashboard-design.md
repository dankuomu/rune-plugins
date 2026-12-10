# Main dashboard — short design

Intent: a native "Main" page in Rune showing local OpenCode usage summary: spend, tokens, cache, breakdowns. Why: built-in `usage` plugin only shows OpenCode Go/Console budgets, not local per-model/project spend.

## Approaches considered

- A. Native Psychoscript plugin (chosen): panel + command `/main` in Rune, data from local server `/api/session`, verified on the pve2 stand (`--snap`). Native GUI, no extra server.
- B. HTML page in the built-in browser: richer charts, but a separate tab, not the app home.
- C. Spike first on the stand, then design: safest for unknown slots, but user picked A with stand verification built in.

## Design (v1)

- Surface: side panel "Main" (`AddPanel`), command `Main: show dashboard` / slash `/main`. Header: range buttons Today / 7d / 30d / All + Refresh.
- KPI row: total cost (USD, with delta vs previous equal period), sessions count, tokens input/output, cache hit % (read / (input+read+write)), blended $/1M tokens.
- Breakdowns (track bars, top 8): by day (cost), by model, by provider, by project (directory basename), top sessions by cost (row click opens the session).
- Cache block: read/write tokens and hit rate per total; per-model hit rate in the model table rows.
- Data: `GET /api/session?limit=200&parentID=null&archived=false` paginated by cursor, aggregated locally in `aggregate.js` (pure, node-tested). Root sessions only — `cost` already includes subagents.
- Attribution limits (honest): API totals are per-session lifetime sums; a session is attributed to its last-update day. No per-day split inside a session, no per-API-key split (local API has provider, not key), no $ saved estimate (needs per-model prices).
- States: loading spinner, error + Retry, empty period message. No server/billing calls, no DB writes.

## Acceptance

- Aggregator unit tests pass (node): ranges, previous-period delta, cache hit, grouping, top-N.
- On the pve2 stand: panel renders with KPI + bars, no plugin errors in log, range switch re-renders.
- On the Mac: plugin loads after restart + trust; `/main` opens the panel.

Non-goals: real provider billing reconciliation, key-level budgets/alerts, time series inside sessions (v2 candidate via message API).
