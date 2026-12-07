# Progress log

Maintained by the orchestrator. Newest entries at the bottom.

**Current phase:** 1 complete (scaffold, map, harness merged); waiting for the user to approve the module map, extraction order and bug plan before Phase 2
**Development branch:** `claude/cool-darwin-pgo7s4`

## Decisions

| Date | Decision | By |
|---|---|---|
| 2026-12-07 | Refactor in place instead of a rewrite; no UI framework for now (revisit after Phase 3). | user |
| 2026-12-07 | TypeScript strict, introduced incrementally (`allowJs` until Phase 5). | user |
| 2026-12-07 | Vite + `vite-plugin-singlefile` build; Vitest; Playwright. | user |
| 2026-12-07 | Agents don't commit; the orchestrator commits after checks and scope checks. | orchestrator |
| 2026-12-07 | Rules and roles approved; Phase 1 started. | user |
| 2026-12-07 | Harness-builder runs after the scaffold merges instead of in parallel, so it can run its self-tests against the real toolchain. | orchestrator |
| 2026-12-07 | `.claude/agents/` roles aren't registered in the session that created them; until a new session, each role runs as a general agent that loads its role file, with the role's model and effort set explicitly. | orchestrator |

## Log

### 2026-12-07: Phase 0 baseline

- Committed `reference/v1.html` (176,357 bytes, SHA-256 `5b6b2b18…20de`) with checksum.
- Added `CLAUDE.md`, `docs/refactor-plan.md`, `docs/runtime/` (runtime contract 0.2.103), `.claude/role-scopes.json`, `.claude/agents/*`, `scripts/check-scope.mjs`, `scripts/verify-reference.mjs`.

### 2026-12-07: Phase 1 scaffold merged

- Scaffolder: Vite 8 + `vite-plugin-singlefile`, TypeScript 6.0.3 (typescript-eslint doesn't support 7 yet), Vitest 5, Playwright 1.63.0, ESLint 10, Prettier 3, CI workflow, `npm run check`.
- v1 moved as-is: `index.html` + `src/styles/app.css` + `src/legacy/app.js` reassemble to `reference/v1.html` byte for byte. Rolldown DCE/minify are off, so dist's script has the same AST as v1's. `dist/index.html` is 176,133 bytes.
- `check:dist` scans for external URLs (28 failing fixtures + clean fixtures as a self-test).
- Review: 2 rounds. Round 1 requested changes (escaped-quote URLs slipped through `check:dist`; the build was optimizing v1's code). Round 2 approved.
- The scaffolder's scope didn't allow its required smoke spec; fixed in `.claude/role-scopes.json`.
- Strict mode: v1's script now runs as a module. The reviewer's audit found nothing that behaves differently; Phase 2 scenarios confirm it at runtime with frozen db data.

### 2026-12-07: Phase 1 map merged

- Cartographer: `docs/architecture/v1-map.md` (297 top-level bindings, 175 functions, each with state read/written, calls, DOM, storage and capability use; listeners; boot; `clean()` output shape; timing table) and `docs/architecture/modules.md` (layout, shared types, module APIs, extraction order, risks, 18 suspected v1 bugs, function → module table).
- Proposed Phase 3 order: `schema → geometry → graph → filter → history → tidy → sync`. Proposed Phase 4 order: `store → shell → filter UI → desktop → canvas → tags → selection → history UI → images → io → tidy → links → frames → pins → cards → boards → persistence → global + main.ts`.
- Orchestrator answers to the cartographer's open questions:
  - `doc(id).delete()` was missing from `docs/runtime/README.md`; added, and the harness-builder was told to fake it.
  - Legacy bridge: `src/legacy/app.js` is already an ES module, so in Phase 3 it imports pure modules directly. `legacy/bridge.ts` is only needed in Phase 4, for extracted features calling back into legacy; its exact shape is decided with the `store` extraction.
  - `features/global` is the folder name for window/document listeners.
  - Bug 9 (`{"boards": null}` crashes boot) stays preserved like every other quirk unless the user decides otherwise.
- Not reviewed by the reviewer (docs only, per the plan); the user reviews it at the Phase 1 checkpoint.

### 2026-12-07: Phase 1 harness in review

- Harness-builder delivered `src/types/claude.d.ts`, the fake Claude runtime (Vitest + Playwright) and the v1 oracle loader; 62 unit self-tests + 10 Playwright self-checks.
- Review round 1: CHANGES REQUESTED. Blocking: the fake's store reset on every page load (the platform's survives reloads). Nine minor: unreachable mode still committed writes, `use()` order fixed, unmarked assumptions, commit failure chosen too early, a missing test (9/10 mutations caught), loose error-code types, `settle()` hanging under the oracle, `uid` fallback unreachable / unseeded `Math.random`, `Date()` not callable. Orchestrator added: a layout-stub option for the oracle.
- Decisions: `confirmOrder` default stays `resolve-first`; Phase 2 runs the sync scenarios under both orders and requires v1/dist parity under each (v1's undo history differs between them). Which order the real platform uses is an open question.

### 2026-12-07: Phase 1 harness merged (Phase 1 complete)

- Review round 2: APPROVE. All 10 findings fixed with tests; 12/12 author mutations and 18/18 reviewer mutations caught. Fake keeps store and assets across reloads (sessionStorage; no interference with v1, which never uses sessionStorage).
- 84 Vitest self-tests; 22 Playwright self-checks, now part of `npm run check` as `test:harness`. `passWithNoTests` removed.

## Next session: start here

1. Ask the user for the pending approvals below (module map, extraction order and bug plan; `@types/node`). Nothing proceeds without the first.
2. Then Phase 2: start the `scenario-writer` (Phase 2 in the plan). Include in its task: run the sync scenarios (remote-while-editing, undo/redo, save errors, board switch) under both `confirmOrder` values; the runtime request guard (follow-up below); frozen db data under dist (strict mode).
3. Agent roles in `.claude/agents/` are registered natively in a new session; use them as `subagent_type`.

## Follow-ups

| From | Item | Owner |
|---|---|---|
| scaffold review | Runtime guard: fail any e2e spec where the page requests anything outside its own origin (`page.on('request')`). Closes the gaps a text scan can't (URLs in variables, WebSocket, Worker, sendBeacon, ...). | scenario-writer, Phase 2 |
| scaffold review | `external-urls.mjs`: catch `img['src'] =`, `{ src: '…' }` attribute maps, `data`/`ping` attributes; don't flag `new URL(rel, 'http://localhost')`. | scaffolder, when next touched |
| harness review | `init-script.ts:25` silently drops a failed save of the fake's state (sessionStorage quota with many images); report it via `reportError`. | harness-builder |
| harness review | README calls "unconfirmed writes are lost on unload" platform fact; mark it an assumption. | harness-builder |
| harness | Fake has no control for going offline mid-session. Add if a Phase 2 scenario needs it. | harness-builder |
| scaffold | `SIZE_BUDGET` in `tests/build/check-dist.mjs` duplicates `CLAUDE.md`; keep in sync. | orchestrator |
| scaffold | Re-enable minification/DCE after the refactor, as a separately approved task. | user decision |
| scaffold | Take `index.html` and `src/styles/app.css` out of `.prettierignore` when v1's markup or CSS is first edited. | extractor |

## Open questions

- User: approve the module map, extraction order and the bug plan (preserve all 18 during the refactor; fix #7, #3, #8, #12 first afterwards).
- User: approve `@types/node` (pinned 26.6.11, already installed transitively) as a direct dev dependency.
- Unknown: does the real platform resolve `set()` before or after delivering the confirmed snapshot? Covered by testing both orders until known.
- Orchestrator: consider a separate tsconfig for tests so Node globals don't typecheck in `src/` (with `@types/node`, if approved).
