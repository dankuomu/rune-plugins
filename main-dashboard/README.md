# Main dashboard

Native Psychoscript panel for Rune: local OpenCode usage summary — spend, tokens, cache hit rate, and breakdowns by day, model, provider, project, plus top sessions.

Data comes from the local server (`/api/session`, root sessions only, cursor-paginated) and is aggregated in `aggregate.js`. Totals are per-session lifetime sums attributed to the last-update day.

## Install

Copy this folder to `~/Library/Application Support/rune-opencode/plugins/main-dashboard`, restart Rune, accept trust. Open via Cmd+Shift+P → "Main: show dashboard" or `/main` in a session.

Design notes and honest limitations: `../docs/superpowers/specs/2026-12-10-main-dashboard-design.md`.
