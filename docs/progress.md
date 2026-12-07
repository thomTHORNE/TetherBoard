# Progress log

Maintained by the orchestrator. Newest entries at the bottom.

**Current phase:** 0, waiting for the user to approve the rules and roles
**Development branch:** `claude/cool-darwin-pgo7s4`

## Decisions

| Date | Decision | By |
|---|---|---|
| 2026-12-07 | Refactor in place instead of a rewrite; no UI framework for now (revisit after Phase 3). | user |
| 2026-12-07 | TypeScript strict, introduced incrementally (`allowJs` until Phase 5). | user |
| 2026-12-07 | Vite + `vite-plugin-singlefile` build; Vitest; Playwright. | user |
| 2026-12-07 | Agents don't commit; the orchestrator commits after checks and scope checks. | orchestrator |

## Log

### 2026-12-07: Phase 0 baseline

- Committed `reference/v1.html` (176,357 bytes, SHA-256 `5b6b2b18…20de`) with checksum.
- Added `CLAUDE.md`, `docs/refactor-plan.md`, `docs/runtime/` (runtime contract 0.2.103), `.claude/role-scopes.json`, `.claude/agents/*`, `scripts/check-scope.mjs`, `scripts/verify-reference.mjs`.

## Open questions

- None yet.
