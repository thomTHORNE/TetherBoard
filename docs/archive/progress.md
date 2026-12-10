# Progress log

> Archived 2026-12-10 when the refactor ended. Frozen; current work is tracked in `docs/bugs.md` and the git log.

Maintained by the orchestrator. Newest entries at the bottom.

**Current phase:** refactor complete and published (2026-12-10). Next: post-refactor bug fixes, each with the user's approval.
**Development branch:** `claude/cool-darwin-pgo7s4` (again from 2026-12-10, by the user's decision; the second session worked on `claude/relaxed-goodall-85ynsf`, which was fast-forwarded into it at `9ebfb29`)

## How to continue (handoff, 2026-12-09)

A new orchestrator session picks up here. Read `CLAUDE.md`, `docs/archive/refactor-plan.md` (Phase 4), this file (Decisions, the latest Log entries, Follow-ups) and `docs/architecture/modules.md` §5.

**State (end of Phase 5 work):** nothing in flight. No agents running, no worktrees. `npm run check` green at `5601215`: 1,683 unit, 718 e2e, 22 harness tests; schema up to date; dist 190,064 of 202,810 bytes.

**Next step:** the post-refactor bug fixes, each approved by the user (#7, #3, #8, #12 first; #50 suggested), and the open user decisions in Follow-ups (minification, narrowing exports). To roll the artifact back to v1, republish version `1796625964-c330`'s file (`reference/v1.html` with `<!DOCTYPE html>` as line 1, SHA-256 `32f01b41...2179`).

After Phase 5: the approved post-refactor bug fixes (#7, #3, #8, #12 first) and the bugs found during the refactor, each with the user's approval.

Lesson from `canvas`: an extraction whose listeners have no e2e coverage gets a scenario-writer round for the reviewer's surviving mutants before the merge. Run the new specs against both the extraction branch and v1, then merge tests and extraction together.

**The task loop as practised:**
1. Spawn the agent with the role's `subagent_type` and `isolation: "worktree"`. Pass a prompt in the plan's template: role/phase/task, base commit, inputs, deliverable, behaviour that must not change, done-when, test budget, out of scope, "don't commit, end with the handoff headings".
   - Tell agents to symlink `/home/user/TetherBoard/node_modules` into the worktree and never copy it.
   - Give each agent its own ports (`PW_DIST_PORT`/`PW_V1_PORT`, for example 6273/6274; reviewers 6473/6474).
2. Run agents one at a time (user decision).
3. When an agent finishes, the orchestrator commits its work locally on the worktree branch ("(under review)"). This protects it against usage-limit interruptions; never push it.
4. Review:
   - a `reviewer` agent for anything with timing, listeners, wiring or new logic;
   - for very small 1:1 moves, the orchestrator compares the code with v1 itself and records that in the log entry.
   - Reviewers work read-only, plant at most 3 mutants in a scratch copy, and must include at least one legacy-wiring mutant run against e2e, since unit tests run v1's code, not the wiring.
   - A surviving realistic mutant becomes a scenario-writer follow-up, landed before the matching extraction.
5. Fix round: send the findings back to the author. If the author can't be resumed, start a fresh agent of the same role on the same worktree, without isolation, giving the worktree path explicitly. Trivial fixes (a comment, a one-line narrowing) the orchestrator may make itself; note them in the log.
6. Merge:
   - Remove the worktree first (`git worktree remove`). An agent worktree under `.claude/worktrees/` makes ESLint fail in the main checkout ("multiple candidate TSConfigRootDirs"). If the worktree must be kept, `git worktree move` it to `/home/user/tb-worktrees/`. Only do that once its agent is finished: moving it breaks resuming the agent.
   - `git merge --squash <branch>`, then `npm run check` once.
   - Add a Log entry here, and update Follow-ups.
   - Commit with the conventional message and `Agent-Role` trailer(s), push, and delete the branch.
7. Every v1 quirk found goes into the log entry. None are fixed during the refactor.

**Gotchas:**
- Agents' file tools sometimes turn `\u` escapes into invisible literal characters. Ask agents to write special characters as escapes, and scan new files for non-ASCII.
- Moving an agent's worktree out of the repo makes it impossible to resume that agent.
- `npm run check` prints only the last step; read `dist` size and e2e counts from the log file.
- A worktree agent branches from the HEAD of the orchestrator's current directory. Spawned while the shell sat in an agent's worktree, the canvas scenario-writer started from the unmerged extraction commit instead of the base. `cd /home/user/TetherBoard` before spawning.
- A fresh container may have no `node_modules` in the main checkout; run `npm ci` there before the first agent (it installs only the locked packages).
- Hooks ask to commit and push whenever there are uncommitted or untracked files. An agent's `node_modules` symlink in its worktree triggers this too; it is never committed.

## Decisions

| Date | Decision | By |
|---|---|---|
| 2026-12-07 | Refactor in place instead of a rewrite; no UI framework for now (revisit after Phase 3). | user |
| 2026-12-07 | TypeScript strict, introduced incrementally (`allowJs` until Phase 5). | user |
| 2026-12-07 | Vite + `vite-plugin-singlefile` build; Vitest; Playwright. | user |
| 2026-12-07 | Agents don't commit; the orchestrator commits after checks and scope checks. | orchestrator |
| 2026-12-07 | Rules and roles approved; Phase 1 started. | user |
| 2026-12-07 | Harness-builder runs after the scaffold merges instead of in parallel, so it can run its self-tests against the real toolchain. | orchestrator |
| 2026-12-08 | Module map and extraction order approved (`docs/architecture/modules.md` §6). | user |
| 2026-12-08 | Bug plan approved: preserve all 18 suspected v1 bugs during the refactor; afterwards fix #7, #3, #8, #12 first. | user |
| 2026-12-08 | `@types/node` 26.6.11 approved as a dev dependency. | user |
| 2026-12-08 | Phase 2 runs in two waves: wave 1 (one scenario-writer) builds the shared fixtures and request guard plus boot/persistence/sync/boards; wave 2 (two scenario-writers in parallel, separate spec files) covers editing features and images/pins/io. | orchestrator |
| 2026-12-08 | Test budget to save usage quota: targeted spec runs on dist while iterating, one full check per task, repeat runs only on changed specs, at most 3 mutants per task, lighter reviews (`CLAUDE.md` → Test budget). | user |
| 2026-12-08 | Agents run one at a time instead of in parallel, to spread usage. Wave 2 order: 2c (review fix) → 2b (images, pins, io; paused at `9135090`) → 2a (editing; paused at `c114ed7`), each reviewed and merged before the next resumes. | user |
| 2026-12-08 | Models: reviewer and extractor stay on Opus; scenario-writer, test-writer, doc-writer, scaffolder, cartographer and harness-builder move to Sonnet. Revert a role to Opus if two of its tasks need both review rounds and still have blocking findings, or if a reviewer finds rule violations in its work. Agents already running keep the model they started with. First Sonnet trial: the Phase 3 `schema` test-writer. | user |
| 2026-12-08 | Size budget: strip comments from the build output only (source keeps them; no minification, the budget stays at 185,175 bytes). Scaffolder task, after the `graph` tests and before the `graph` extraction. | user |
| 2026-12-09 | UI framework revisited after Phase 3: none. Phase 4 moves the interface out of v1 in plain TypeScript, one feature at a time; reconsider a framework after the refactor. | user |
| 2026-12-09 | Size budget raised to 115% of v1 (202,810 bytes) until Phase 5 turns minification back on; the `store` extraction alone adds ≈5 KB (≈880 references become `store.x`). | user |
| 2026-12-07 | `.claude/agents/` roles aren't registered in the session that created them; until a new session, each role runs as a general agent that loads its role file, with the role's model and effort set explicitly. | orchestrator |

## Log

### 2026-12-07: Phase 0 baseline

- Committed `reference/v1.html` (176,357 bytes, SHA-256 `5b6b2b18…20de`) with checksum.
- Added `CLAUDE.md`, `docs/archive/refactor-plan.md`, `docs/runtime/` (runtime contract 0.2.103), `.claude/role-scopes.json`, `.claude/agents/*`, `scripts/check-scope.mjs`, `scripts/verify-reference.mjs`.

### 2026-12-07: Phase 1 scaffold merged

- Scaffolder: Vite 8 + `vite-plugin-singlefile`, TypeScript 6.0.3 (typescript-eslint doesn't support 7 yet), Vitest 5, Playwright 1.63.0, ESLint 10, Prettier 3, CI workflow, `npm run check`.
- v1 moved as-is: `index.html` + `src/styles/app.css` + `src/legacy/app.js` reassemble to `reference/v1.html` byte for byte. Rolldown DCE/minify are off, so dist's script has the same AST as v1's. `dist/index.html` is 176,133 bytes.
- `check:dist` scans for external URLs (28 failing fixtures + clean fixtures as a self-test).
- Review: 2 rounds. Round 1 requested changes (escaped-quote URLs slipped through `check:dist`; the build was optimizing v1's code). Round 2 approved.
- The scaffolder's scope didn't allow its required smoke spec; fixed in `.claude/role-scopes.json`.
- Strict mode: v1's script now runs as a module. The reviewer's audit found nothing that behaves differently; Phase 2 scenarios confirm it at runtime with frozen db data.

### 2026-12-07: Phase 1 map merged

- Cartographer: `docs/archive/v1-map.md` (297 top-level bindings, 175 functions, each with state read/written, calls, DOM, storage and capability use; listeners; boot; `clean()` output shape; timing table) and `docs/architecture/modules.md` (layout, shared types, module APIs, extraction order, risks, 18 suspected v1 bugs, function → module table).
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

### 2026-12-08: Phase 2 wave 1 in review

- Scenario-writer wave 1: shared fixture (request + error guards, fixed ids and time, `tb` helpers) and boot, persistence, sync, boards specs; 148 tests (74 per project), sync under both `confirmOrder` values; 444/444 over 3 repeats; v1 and dist agree everywhere.
- Review round 1: CHANGES REQUESTED. 23/29 planted refactor mistakes caught. Blocking: request-guard self-test proved nothing; two silent edit-loss regressions not caught (remote write applied over an unsaved edit; follow-up write after an in-flight write never retried). Minor: unseeded `Math.random`, missing name/hash seeds, key order ignored in 3 places, status log too narrow, unused helpers.
- Suspected v1 bug #19 (new, preserved): if the first save of a never-saved board is rejected at commit, the board and its edits are discarded and an empty "Untitled board" opens, while the status keeps saying "Not saved, retrying". Likely production trigger: `revoked`/`not_granted`/`invalid_argument` at commit. Depends on the fake's rollback assumption. Needs a user decision with the other bugs after the refactor.
- Wave 2 will put helpers in per-area files (`tests/e2e/helpers/<area>.ts`) so two writers don't collide in `fixtures.ts`.

### 2026-12-08: Phase 2 wave 1 merged

- Review round 2: APPROVE. 172 e2e tests (86 per project), 516/516 over 3 repeats; 29/32 planted mistakes caught on the reviewer's first list (3 survivors equivalent). Guards rebuilt with pure, unit-tested rules.
- Reviewer's new mutants found 3 more gaps (N3: snapshot renames an unsaved new board; N4: board switch keeps a parked remote body; N6: switch doesn't wait for an in-flight write) and an untested end-of-test guard check. Assigned to wave 2c.
- Orchestrator: pinned viewport 1280x720 and deviceScaleFactor 1; one screenshot baseline shared by both projects (`snapshotPathTemplate` without the project name), created from v1 only.
- Wave 2 runs three scenario-writers in parallel on disjoint files: 2a editing (cards, links, frames, tags, filters, tidy, undo/redo), 2b images, pins, export/import, desktop; 2c the gaps above in the wave-1 specs.

### 2026-12-08: Phase 2 wave 2c merged

- Closed the wave-1 review gaps: N3 (unsaved new board renamed by a snapshot), N4 (parked remote body applied after a board switch), N6 (switch doesn't wait for an in-flight write), each caught by a new test; guard self-tests can now fail only for their own guard (`guardSelfTest` fixture). Reviewed in 2 rounds (approved).
- Next: resume 2b, then 2a.

### 2026-12-08: Phase 2 wave 2b merged

- Image cards, pins, export/import, image cleanup, desktop: 67 tests per project; screenshots must match v1 pixel for pixel; 14/14 planted mistakes caught. Reviewed in 2 rounds (approved). e2e suite now 324 tests.
- New v1 quirks (preserved, for the post-refactor bug list): double-click on an image never enters annotate mode in Chromium (pointer capture retargets it); "Clean up images" within ~500 ms of deleting an image card deletes an asset Undo still needs; SVG upload failure toast shows the browser's numeric error code; the Image button stays enabled without asset access.
- Next: resume 2a (editing), the last part of Phase 2.

### 2026-12-08: Phase 2 wave 2a merged (Phase 2 complete)

- Editing scenarios: cards, links, frames, tags, filter, tidy, undo/redo; 83 tests per project. Review round 1: CHANGES REQUESTED (blocking: undo within the 500 ms checkpoint window untested; minor: automatic link sides untested, a single tidy layout, the resize pin depended on the number of pointer moves, a dead step, a wrong count). Round 2: the orchestrator checked the fixes; all 3 author mutants caught, including both reviewer survivors (`undo()` without `histCheckpoint()`, `facing()` margins). e2e suite now 490 tests.
- New v1 quirks (preserved, for the post-refactor bug list): a double-click on a link label lands on the link toolbar's "Arrow style" button, so it changes the arrow instead of editing the label; a card resize's final height depends on the number of pointer moves (one move: 168 px, 12 moves: 155 px); redo looks enabled for 500 ms after a new edit, until the checkpoint clears it.
- Next: Phase 3 `schema`: test-writer (first Sonnet trial), then extractor, then reviewer.

### 2026-12-08: Phase 3 `schema` merged

- Test-writer (first Sonnet task): 655 differential and property tests in `tests/unit/schema/` (hand-picked cases, 600 seeded messy boards, branch-hit corpus). `clean()` is not idempotent as text in v1 (`num` key order, raw-image width cap, `h` in (0, 0.5), numbers beyond 2^53); the property is stated in its true form, with those exceptions.
- Extractor: `src/schema/{types,constants,keys,tags,clean,body}.ts`, strict, imported by `src/legacy/app.js`; old definitions deleted. dist 176,133 → 177,511 bytes.
- The extraction exposed a test-helper bug: `instanceof Error` fails across the oracle's vm realm. Fixed with a name-based check plus a cross-realm test.
- Review: APPROVE, line-by-line parity confirmed. 1 of 3 reviewer mutants killed; the 2 survivors (function-valued items with an id, top-level `0n`) are now covered, along with an implicit `any` in a test. `npm run check` green: 739 unit, 490 e2e, 22 harness.
- New v1 quirks (preserved): `clean(0n)` throws; a tag colour given as an array passes the check and is stored as the array; a tiny card `h` is kept as 0 and dropped on the next pass; duplicate card ids kept.
- Lesson: Sonnet's test work was good but needed one fix round (the realm bug) and three minor fixes, so the Sonnet decision stays. Worktrees inside the repo confuse ESLint's tsconfig root: remove the worktree before running `npm run check` in the main checkout.
- Follow-ups: legacy still uses the `'boards'` literal at three db call sites (switch to `BOARDS_COLLECTION` with persistence/boards); geometry tests must compare errors through `outcome()`.
- Next: `geometry` test-writer, then extractor, then reviewer.

### 2026-12-08: Phase 3 `geometry` merged

- Test-writer (Sonnet): 175 differential and property tests in `tests/unit/geometry/`; proven both with a same-realm shim and a cross-realm typed port; 3/3 mutants killed. No fix round needed (the schema lessons were in the prompt).
- Extractor: `src/geometry/{measure,sides,curve,links,frames,view}.ts`. `toWorld`/`zoomAt`/`fitAll` stay in legacy as thin wrappers: `zoomAt` assigns in place (persisted key order), `fitAll` replaces `view`. dist 177,511 → 180,103 bytes.
- Review: APPROVE, line-by-line parity, `frameRect`'s `startRect` rewrite confirmed equivalent in every case; 3/3 reviewer mutants killed. `npm run check` green: 914 unit, 490 e2e, 22 harness.
- New v1 quirks (preserved): a link to a missing card throws in `ensureSides`/`linkGeom`; a NaN zoom factor gives `k = NaN`; `fitAll` on one zero-size card in a 180 px viewport gives a NaN zoom.
- **Size budget risk:** 180,103 of 185,175 bytes (5,072 left) after two of seven Phase 3 modules. Minification is off, so the new modules' comments and type-driven line wrapping all ship. User decision: strip comments from the build output.
- Next: `graph`.

### 2026-12-08: Build strips comments from the output

- Scaffolder: `vite.config.ts` removes JS and CSS comments from the built file only (Rolldown `output.comments: false` plus a build-only plugin taking comment ranges from the TypeScript scanner, so nothing inside strings, templates, regexes or `url()` is touched). No minification, renaming or DCE. dist 180,103 → 176,454 bytes (8,721 under budget).
- `tests/build/strip-comments-check.mjs` (part of `check:dist`): builds with and without comments in memory and requires identical script tokens, stylesheet and markup, and requires `dist/index.html` to be byte-identical to the stripped build. The comment-keeping switch is refused outside that check.
- Review: round 1 CHANGES REQUESTED (the switch could leak into dist unnoticed; imports of undeclared transitive packages `rolldown/utils` and `lightningcss`; unquoted `url()`). Round 2 checked by the orchestrator: only declared packages imported, leak refused, check green.

### 2026-12-08: Phase 3 `graph` merged

- Test-writer (Sonnet): 65 differential and property tests in `tests/unit/graph/` (both proofs: same-realm shim and cross-realm port; 3/3 mutants killed).
- Extractor: `src/graph/graph.ts` (`lineageLinks`, `sameEnds`); `refreshHighlights` passes `state.links`. dist 176,454 → 176,453 bytes.
- Review: done by the orchestrator, as the change is two functions: the bodies are token-for-token v1's, all three call sites checked. `npm run check` green.
- New v1 quirks (preserved): `lineageLinks` treats only `null` as "no next card" (a missing end is followed as `undefined`, a `null` end never); any `dir` but `both`/`none` is one-way; `sameEnds` folds every falsy pin id to "no pin".
- Next: `filter`.

### 2026-12-08: Phase 3 `filter` merged

- Test-writer (Sonnet): 110 differential tests in `tests/unit/filter/` (300 messy boards per function; both proofs; 3/3 mutants killed). Its file tool turned some `\u` escapes into invisible literals; it fixed them, and the orchestrator confirmed none remain.
- Extractor: `src/filter/filter.ts` (`matchesFilter`, `boardTags`, `filterOptions`, `numQuery`); 8 legacy call sites pass `filterKeys`, `state.cards`, `filterInput.value` at call time. One non-literal line (`boardTags` map update, equivalent: map values are always objects). dist 176,453 → 176,615 bytes.
- Review: done by the orchestrator (four small functions; call sites and the one rewrite checked against v1). `npm run check` green.
- New v1 quirks (preserved): `#7.0` looks up pin 0 and returns null without it; `matchesFilter` matches a blank-label tag that `boardTags` hides; `boardTags`' comparator is inconsistent for two non-`type` props (engine-defined order); non-string labels throw.
- Next: `history` (the first module with timers; gets a full reviewer).

### 2026-12-08: Phase 3 `history` merged

- Test-writer (Sonnet): 139 tests in `tests/unit/history/`. A rig drives v1's real `histReset`/`histCheckpoint`/`histRemote`/`undo`/`redo` through the oracle and replays each step on a `HistoryState`; 300 seeded sequences compared step by step; T9 (snap recomputed after render) and the `keep = redoStack` restore pinned. Both proofs; 3/3 mutants killed.
- Extractor: `src/history/history.ts` (`HIST_MAX`, `HistoryState`, `snapState`, `resetHistory`, `histPush`, `commit`, `undoStep`, `redoStep`). Legacy's `undoStack`/`redoStack`/`histSnap` became one `let hist`; timers, buttons, `histTouch` and `histApply` stay in legacy. dist 176,615 → 176,782 bytes.
- Review: APPROVE; legacy parity confirmed (captures, writes during `histApply`, the deleted legacy `histPush`, `cleanImages`). Two minor fixes applied by the orchestrator: a `v1-quirk` comment corrected (the armed-timer difference in `histRemote` is invisible, because `applyRemote` checkpoints first), and two dead lines removed from `histReset`. `npm run check` green.
- Gap: a legacy `histApply` reusing the popped string (T9) survives e2e; the unit T9 tests only cover the rig. Follow-up for the scenario-writer.
- New v1 quirks (preserved): `histPush` shifts once (`if`, not `while`); `''` is a real snapshot; `redo()` after an unsaved edit does nothing (its checkpoint clears redo); `redo()` pushes onto undo without the cap (unreachable).
- Next: `tidy`.

### 2026-12-08: Phase 3 `tidy` merged

- Test-writer (Sonnet): 150 tests in `tests/unit/tidy/` driving v1's real `tidyBoard`/`undoTidy`/`animateCards` through the oracle (≈600 seeded boards; v1's own `target` Map captured to check insertion order and `-0`). Both proofs; 3/3 mutants killed.
- Extractor: `src/tidy/tidy.ts`. It found that `clean()` keeps duplicate link ids and v1 sides each link object from its own ends, which the id-keyed `sides` Map in the planned API can't represent, so it added `layoutLinks` (sides per link, in link order); `layoutBoard` wraps it. Recorded in `modules.md` §3.6. Guards, measurement, animation and the toast stay in legacy. dist 176,782 → 177,600 bytes.
- Review: CHANGES REQUESTED on one test gap: legacy applying `sides.get(l.id)` survived every test. Closed by a test-writer (8 `layoutLinks` differential tests with duplicate ids; the mutant fails 6) and a scenario-writer (an e2e tidy on a board with shared link ids; the mutant fails it). The code itself was approved line by line. `npm run check` green: 492 e2e.
- New v1 quirks (preserved): a link to a missing card throws before tidy changes anything; with duplicate card ids only the first card's position is read; undo after tidy drops links made since (bug 2, already listed).
- Process: moving an agent's worktree out of the repo breaks resuming that agent. Move worktrees only once their agent is done; start a fresh agent on the moved worktree otherwise.
- Next: `sync`.

### 2026-12-09: Phase 3 `sync` merged (Phase 3 complete)

- Test-writer (Sonnet): 298 tests in `tests/unit/sync/`. The rig boots v1 against the fake with the db answer held, then calls v1's own `startDb` with a stub db so any snapshot combination can be pushed; local mode boots on seeded `localStorage`; `handleWriteError` observed through `#status`, `readOnly` and the captured retry timer. Ten scenarios also run through the real fake. Both proofs; 3/3 mutants killed. Interrupted once by the usage limit and resumed.
- Extractor: `src/sync/sync.ts` (§3.7 API). Every effect stays in legacy in v1's order. Judgement calls, all verified by the reviewer: `_prev` dropped (dead); `busy` computed slightly earlier (only effect-free code between); some reads now unconditional (all go through `lsGet` or frozen snapshot data); `startLocal` keeps v1's entry-by-entry fill, so `entriesFromLocal` is used only by tests. dist 177,600 → 178,962 bytes.
- Review: APPROVE; 3/3 reviewer mutants killed (2 in the legacy wiring, caught by e2e). One comment corrected by the orchestrator. `npm run check` green: 1,600 unit, 492 e2e, 22 harness.
- **Phase 3 total:** 7 modules (`schema`, `geometry`, `graph`, `filter`, `history`, `tidy`, `sync`), ≈1,600 unit tests, all extracted with no behaviour change. dist 176,133 → 178,962 bytes (comments stripped since `graph`).
- Before Phase 4: the user revisits the UI-framework decision (2026-12-07). Open e2e follow-ups that must land before their Phase 4 module: zoom wrapper (before canvas), T9 `histApply` (before history UI), and the `currentId = null` before a remote-deletion reopen (before persistence/boards).

### 2026-12-09: Phase 4 prerequisite e2e scenarios merged

- Scenario-writer: `view.spec.ts` (zoom keeps the saved view's key order, `x,y,k` and `k,x,y`), one T9 test in `history.spec.ts` (a focused description is taller, so a checkpoint taken while editing stores a taller frame box than the board renders after undo), one remote-deletion test in `sync.spec.ts` (under both confirm orders: no write to the deleted board, the right board opens). Each killed its mutant. Orchestrator checked and merged without a separate review (tests only, mutant evidence).
- New v1 quirk (preserved): after a remote deletion with an unsaved edit pending, the status stays "Saving…" for good (`openBoard` clears `dirty` but never updates the status).
- Closes the geometry, history and sync review follow-ups.

### 2026-12-09: Phase 4 `store` merged

- Extractor: `src/store/store.ts` with the `Store` interface, the `store` object (v1's initial values in v1's order) and the selectors `cardById`, `frameById`, `frameOfCard`, `pinOf`, `currentBody`, `sortedBoards`, `cardCount`. 719 legacy references became `store.<name>`, made with the TypeScript checker. `SyncMode` replaces `mode`/`db`, `FrameDrop | null` replaces the seven `drop*` bindings, `history` replaces `hist`. dist 178,962 → 183,511 bytes (budget 202,810). No differential unit tests: the store has no logic beyond trivial selectors; e2e parity is the safety net.
- Review: APPROVE. A reverse-mapped diff (`store.x` → `x`) against the base shows a pure rename apart from the FrameDrop, SyncMode and `startLocal` local-rename edits, so no capture changed between "holds the old object" and "re-reads the field". Mutants: SyncMode fallback killed (boot); `FrameDrop` point/client carry-over equivalent (always overwritten before read); marquee using live `multi` instead of its captured `base` **survived** (follow-up). One typing fix (`cardCount` narrows instead of casting) applied by the orchestrator. `npm run check` green.
- Bridge decision (for the first feature extraction that calls back into legacy): `src/legacy/bridge.ts` exports a `legacy` object filled by `bindLegacy({...})`. Bind just before `setupDesktop()` (the first load-time call that can reach an extracted module) or pass thunks for `const` arrows, because `const` arrows are in TDZ at the top of the IIFE.
- Next: `shell`.

### 2026-12-09: Phase 4 `features/shell` merged

- Extractor: `src/features/shell/shell.ts` (`setStatus`, `savedStatus`, `showToast`, `hideToast`). `#status` and `#toast` are looked up once on first use; the toast timer moved from `toast._t` to private module state. The toast's Undo listener stays in legacy at v1's position (its handler, `undoTidy`, is still legacy), so no bridge yet. dist 183,511 → 183,871 bytes.
- Review: done by the orchestrator (four small functions, compared line by line with v1). `npm run check` green.
- Next: `features/filter` (UI).

### 2026-12-09: Phase 4 `features/filter` (filter bar UI) merged

- Extractor: `src/features/filter/filter-ui.ts` (`initFilter`, `renderFilter`, `addFilter`, `removeFilter` and private helpers). Legacy calls `initFilter()` where v1 registered the 8 filter listeners, so element lookups and listener order are unchanged. New shared pieces: `src/legacy/bridge.ts` (first entries `goToCard`, `flashPin`), `src/util/dom.ts` (`query(selector, Type)`), `src/util/text.ts` (`plural`, moved from a legacy `const`). dist 183,871 → 184,779 bytes.
- **Bridge, as built:** `bindLegacy({...})` is called once, just before `initFilter()`, which is the earliest point an extracted module can call back. Later extractions add their entries to this one call (move it earlier if an earlier `initX` needs it; pass `const` arrows as thunks). `bindLegacy` throws at boot if an entry is missing (added by the orchestrator after review, because `app.js` isn't type-checked).
- Review: APPROVE, line-by-line parity, listener order confirmed. Mutants: `initFilter` delayed, killed; `flashPin` unbound, killed (pins.spec); Escape without `stopPropagation` **survived** (follow-up). `npm run check` green.
- New v1 quirk (preserved): ArrowDown in an empty filter menu leaves `filterActive` at -1, so no row is highlighted and Enter adds nothing if options then appear.
- Next: `features/desktop`.

### 2026-12-09: Phase 4 `features/desktop` merged

- Extractor: `src/features/desktop/desktop.ts` (`setupDesktop`, `drawAppIcon`); legacy still calls `setupDesktop()` unawaited at v1's position, so `use('desktop')` stays the first `use()` call. No bridge entry. dist 184,779 → 184,788 bytes.
- Review: done by the orchestrator (compared line by line with v1). `npm run check` green.
- Next: the marquee (store review) and filter-Escape (filter UI review) e2e scenarios, needed before `canvas`/`selection`; then `canvas`.

### 2026-12-09: Marquee and filter-Escape e2e merged

- Scenario-writer: marquee shrink (built from the captured `base`, with a variant where a card is already multi-selected) in `cards.spec.ts`; filter Escape not reaching the global handler (plain and after typing) in `filter.spec.ts`. Both mutants killed. Merged by the orchestrator without a separate review (tests only, mutant evidence). Closes the store and filter UI review follow-ups.

### 2026-12-09: Phase 4 `features/canvas` merged

- Extractor: `src/features/canvas/canvas.ts` (§5.3 API plus `initCanvas()` and `initZoomControls()`, called at v1's two listener positions, so the `lastClient` pointermove still registers after canvas's). Six legacy callees (`updateCardEl`, `renderLinks`, `setSelected`, `startMarquee`, `addCard`, `placePop`) are bridge entries in the one `bindLegacy` call; all are hoisted declarations, so no thunks. `lsGet`/`lsSet` moved to `src/util/storage.ts`. Legacy `world`/`emptyEl` consts removed (canvas looks them up lazily). `isBackground` now returns a boolean (only truthiness callers). dist 184,788 → 186,129 bytes.
- Review: APPROVE, no findings; handlers compared token by token with v1, narrowings checked against every reachable target. Mutants: bridge `renderLinks` no-op killed (links); pointerdown blur removed **survived**; pan direction flipped **survived**; author's syncAll leave-animation mutant **survived**.
- Scenario-writer, before merge: 12 tests (wheel pan/ctrl/meta zoom, textarea wheel, tag popover on wheel, drag pan, CDP touch pinch in `view.spec.ts`; mouse and touch background blur in `cards`/`links`; immediate stale card removal under both confirm orders in `sync.spec.ts`). All three survivors killed. `--repeat-each=2` clean (328).
- `npm run check`: unit, build, dist checks green; e2e 535 passed, 1 failed: `images.spec.ts:129` (paste while typing) saved y -144 instead of -145. It passed 10/10 alone on both projects. The paste position is the middle of the clicked title, whose height can differ by a pixel; the paste listener and `lastClient` are untouched legacy code. Treated as a pre-existing flaky test (follow-up), not weakened.
- New v1 quirks (preserved): `restoreView` accepts saved values that are only number-coercible (`"10"`, `null`, `true`, `[5]`) and keeps extra keys; with a string `x`/`y`, panning concatenates. After a pinch, the remaining finger doesn't pan, and `.panning` stays until the last pointer lifts.

### 2026-12-09: Phase 4 `features/tags` merged

- Extractor: `src/features/tags/tags.ts` (`initTags`, `openTagPop`, `closeTagPop`, `placePop`, `closeTagPopOnOutsidePress`; `updateTag` is module-private, as it has no outside callers yet). `initTags()` at v1's position builds swatches, custom colour and type buttons and registers the 9 popover listeners in v1's order. The document capture pointerdown stays in legacy (it also serves the board panel) and calls `closeTagPopOnOutsidePress` first. Canvas imports `placePop` directly (bridge entry removed); `scheduleSave`, `maybeApplyPending` added to the bridge. dist 186,129 → 187,381 bytes.
- Review: APPROVE; one minor comment fix made by the orchestrator (a script-dispatched non-Element pointerdown on `document` now runs the board-panel half, where v1 threw before it; unreachable from the browser). Mutants: bridge `scheduleSave` no-op killed; resize without `placePop` **survived**; placePop without flip-above **survived**; author's `#tag-remove` calling `renderFilter` **survived**.
- Scenario-writer, started from the extraction commit: 12 tests in `tags.spec.ts` (resize, flip above, right-edge clamp, stale filter count after Remove, parked remote update on Done/Remove/outside press under both confirm orders). All three survivors killed.
- New v1 quirks (preserved): the chip selector uses the unescaped tag id (an id with `"` or `\` makes placement throw); `#tag-remove` skips `renderFilter`, so `#filter-count` stays stale while `.match` is updated by `updateCardEl`; `maybeApplyPending()` in `#tag-remove` is dead (the `scheduleSave()` before it sets `dirty`), and a parked remote body loses to the local Remove write, while Done and outside press apply it.

### 2026-12-09: Phase 4 `features/selection` merged

- Extractor: `src/features/selection/selection.ts` (`paintMulti`, `setMulti`, `setSelected`, `startMarquee`); no load-time listeners. Canvas imports `setSelected`/`startMarquee` directly (bridge entries removed); `refreshHighlights`, `setAnnotating` added. Legacy `marquee` const removed (lazy lookup). dist 187,381 → 187,526 bytes.
- Review: APPROVE, no code findings (callers of `setMulti` checked, including `store.multi` passed to itself; the `setAnnotating` → `setSelected` recursion and the canvas ↔ selection import cycle are safe). Mutants: `setSelected` without `paintMulti` killed; frame Shift-pointerdown not starting the marquee **survived**; hit test `<=` **survived**.
- Scenario-writer, started from the extraction commit: 9 tests (Shift-drag from a frame, exact edges on all four sides, marquee on a zoomed and panned view, pointercancel with one and several cards, remote updates around a marquee under both confirm orders). Survivors killed, plus a marquee-calls-`maybeApplyPending` mutant. No mutant run for the pointercancel listener itself.
- v1 behaviour pinned (preserved): the marquee never calls `maybeApplyPending`, but a body parked by a focused field is applied anyway by the focusout timer the marquee's pointerdown blur queues; a body arriving mid-marquee is applied at once (a marquee is not "interacting"); a Shift-pointerdown on a frame starts a marquee and never selects or drags the frame.

### 2026-12-09: Phase 4 `features/history` (history UI) merged

- Extractor: `src/features/history/history-ui.ts` (`initHistory`, `syncHistUI`, `histReset`, `histCheckpoint`, `histTouch`, `histRemote`, `undo`, `redo`; `histApply`/`histBusy` private). `initHistory()` registers undo then redo at v1's position. `endLabelEdit` added to the bridge; `closeTagPop`, `syncAll`, `hideToast`, `clean` and the pure history functions imported directly. `store.histTimer`/`histMuted` are read only here. dist 187,526 → 187,850 bytes.
- Review: APPROVE, no findings. Mutants: `setReadOnly` without `syncHistUI` killed; `histApply` without the `histMuted` window killed; `syncHistUI` ignoring the pending timer killed. Author's survivor: `undo` without the `keep` redo restore (confirmed live but untested: reached only when `closeTagPop(true)`/`endLabelEdit(false)` applies a parked remote body inside `histApply`).
- Scenario-writer, started from the extraction commit: 22 tests in `history.spec.ts` (keep restore via a click on the popover background with a parked body, both keys and confirm orders, with the full history trail pinned; `histBusy` for card drag, frame drag, resize, connect; selection, link, multi, hover and tidy toast cleared by undo). The keep, `histBusy` (`resizingId`) and tidy-toast mutants killed.
- New v1 quirk (preserved): a parked remote body applied inside undo/redo pushes an undo entry and clears redo; `keep` restores redo but the pushed entry stays, so a later undo "goes back" to the board just left.

### 2026-12-09: Phase 4 `features/images` merged

- Extractor: `src/features/images/images.ts` (§5.9 API plus `initImages()` and `initCleanImages()`, called at v1's two listener positions). The `lastClient` viewport pointermove moved with images (only paste reads it) and still registers after canvas's. `uid` moved to `src/util/id.ts`. `ioNote` added to the bridge. Direct `localStorage` access kept where v1 had it. dist 187,850 → 188,271 bytes.
- Review: APPROVE, no findings; every function compared with v1 line by line, typing translations checked (spread vs `apply` over 0x8000-element chunks, null checks throwing where v1 threw). Mutants: legacy `importImages({})` killed; `cleanImages` without the undo/redo scan killed; size check `<` instead of `<=` **survived**.
- Scenario-writer, started from the extraction commit: 11 tests in `images.spec.ts` (exact size limits in both modes for PNG and JPEG with padded files built in the test; paste with no or an outside `lastClient`; dragleave target). The boundary, local-threshold and paste inside-viewport mutants killed.
- New v1 quirk (preserved): moving the pointer from the canvas onto the toolbar keeps the last canvas position as `lastClient` (the viewport covers the window), so a later paste lands there.

### 2026-12-09: Phase 4 `features/io` merged

- Extractor: `src/features/io/io.ts` (`initIo`, `ioNote`, `snapshotAll`). `initIo()` registers the export and import listeners before `initCleanImages()` (three different elements, so order unobservable). `ioNote` left the bridge (images imports it; images and io import each other, with no load-time use); `writeBoard`, `handleWriteError`, `openBoard`, `renderBoardUI` added. Literal typographic characters in the moved strings are now escapes. dist 188,271 → 188,845 bytes.
- Review: APPROVE, no findings; the import type guards accept and reject exactly what v1's truthiness tests did for every `JSON.parse` value. All three reviewer mutants **survived**: bridge `renderBoardUI` no-op, name cap `slice(0, 79)`, import without the readOnly guard.
- Scenario-writer, started from the extraction commit: 10 tests in `io.spec.ts`. The list render after an import is observable only through a MutationObserver render recorder (db snapshots re-render the list anyway), so the failure-path test pins the exact render sequence; it depends on the fake's snapshot timing. Also: name collisions at 69/75/80 characters, read-only import via `setInputFiles`, non-record board entries, odd image values, the 96 MiB limit (stubbed size), `images: {}`, the same file twice. All three survivors killed.
- New v1 quirks (preserved): a taken name cut to 80 can end in a broken suffix (`' (imp'`) or equal the taken name again; non-record entries become "Untitled board" then "Untitled board (imported)" boards; odd card `image` values are dropped by `clean()`; an import write failure calls `handleWriteError` with a no-op retry, so the status says "retrying" while nothing retries.

### 2026-12-09: Phase 4 `features/tidy` (tidy UI) merged

- Extractor: `src/features/tidy/tidy-ui.ts` (`initTidy`, `tidyBoard`, `animateCards`, `undoTidy`). `initTidy()` registers the toast Undo then Tidy listeners at v1's position; the frame take-out imports `animateCards`. No new bridge entries. The write-only `animateCards.running` flag was dropped (never read in v1 or since). `matchMedia` tested with `typeof === 'function'` (differs only for a truthy non-function set by a script). dist 188,845 → 188,836 bytes.
- Review: APPROVE, no findings. Author's survivor (toast before `fitAll(1)`) confirmed equivalent (same rAF callback; neither reads what the other writes). Reviewer mutants: take-out callback without `scheduleSave` killed; `dur` always 0 **survived**; `tidyBoard` without `closeTagPop(true)` **survived** (only observable with keyboard activation, since the capture pointerdown closes the popover first).
- Scenario-writer, started from the extraction commit: 5 tests in `tidy.spec.ts` (mid-animation positions checked against an independent rounded easeOutCubic from the logged frame time, since the manual clock drifts 1-2 ms and literal values flaked; reduced motion in one frame; Enter and Space on `#tidy` with the popover open; a card deleted mid-animation). All three mutants killed (including `from` recomputed per frame). `tidy.spec.ts` ran 104/104 over 4 repeats on both projects after merge.
- The scenario-writer saw the existing "Undo in the toast keeps links deleted…" test fail once while iterating; it passed in every later run, including the 4 repeats. Watch it.

### 2026-12-09: Phase 4 `features/links` merged

- Extractor: `src/features/links/links.ts` (§5.6 API; one file, since connecting shares its private helpers). `initLinks()` at the markers' v1 position creates `tb-arrow-base`/`tb-arrow-front` and registers the 11 toolbar/label/end-handle listeners in v1's order. `linkTools._t` became a private `hoverOutTimer` (still one slot for the toolbar and every link hit). `renderLinks`, `refreshHighlights`, `endLabelEdit` left the bridge (canvas, tags, selection, history-ui, tidy-ui import them); `renderFrames`, `pinRect` added. Legacy consts `backSvg`, `frontSvg`, `linkTools`, `endA`, `endB`, `NS` removed. dist 188,836 → 190,022 bytes.
- Review: APPROVE, no code findings. Mutants: bridge `pinRect` returning null killed; a link's pointerleave timer outside the shared slot **survived**; `dragLine`'s Escape listener without the capture flag **survived**. Author's survivor (`renderFrames` before drawing links) was argued unreachable but the reviewer found a real path (below).
- **New v1 bug (preserved, for the post-refactor bug list):** Delete (and probably Ctrl+Z) still works during a connect drag. Select A, drag A's anchor over B, press Delete, release: `addLink(A, B)` creates a link to the deleted card; every later `renderLinks` throws in `linkGeom` before `renderFrames`, so frames stop following their cards until reload. The dangling link is dropped on save.
- Scenario-writer, started from the extraction commit: 4 tests in `links.spec.ts` (hover handoff link → toolbar and link → link with synchronous reads, since the toolbar hiding re-hovers the link underneath; Escape during an end-handle drag keeps the link selected; the bug above on a board with a frame, then a resize). All three mutants killed.
- The bug test showed a v1/dist difference in the thrown message: the canvas extraction's `rectOf` threw its own "rectOf: no card <id>". The orchestrator changed `rectOf` to read `c.x` unguarded like v1 (engine TypeError) and replaced the writer's either-message regex with v1's exact message (separate `refactor(canvas)` commit).

### 2026-12-09: Phase 4 `features/frames` merged

- Extractor: `src/features/frames/frames.ts` (§5.7 API). One `initFrames()` at the old section's position replaces v1's two listener positions: only side-effect-free lookups and function declarations lay between them (the reviewer confirmed against v1 1420-1603). It registers window capture `keydown`/`keyup` (`onDropKey`), the six `#frames` listeners, then `#add-frame`, in v1's order. `renderFrames` left the bridge (links imports it); `closeBoardPanel` joined it. The four `id => !!cardById(id)` adapters became one private `hasCard`. `dropDestination`/`paintFrameDrop` take the current drop as a parameter (the same object v1 read). `as` casts keep v1's engine TypeErrors. The drag tip already used `textContent` in v1, so frame titles are never markup. Bugs 5, 13, 16 marked. The container restarted mid-task; the agent was resumed and its worktree was intact. dist 190,022 → 190,681 bytes (extractor's figure).
- Review: APPROVE WITH NITS. The nit (unused `FRAME_W`/`FRAME_H` exports) was fixed by the orchestrator. Mutants: the author's home-frame exclusion **survived**; the reviewer's Alt capture listeners removed **survived**; group-drag `move` without `trackFrameDrop` (wiring) **survived**; `#frames` focusout calling `maybeApplyPending` without `setTimeout` survived but is argued equivalent (an update parked while a title has focus needs a dirty board or a running write, whose completion applies it anyway), so no test.
- Scenario-writer, started from the extraction commit: 3 tests in `frames.spec.ts` (a card dragged over its own home frame never targets it; Alt pressed and released with the pointer still switches the tip; a multi-selection dragged into a frame saves as `['c3','c1','c2']`). All three mutants killed. Keep the own-frame test's shape: the pointer must end over the home frame measured without the dragged card, or the mutant survives.
- Check: `npm run check` green: 1,684 unit, 686 e2e, 22 harness; dist 190,697 bytes after the nit fix.

### 2026-12-10: Phase 4 `features/pins` merged

- Extractor: `src/features/pins/pins.ts` (§5.8 API). No `initPins()`: pins does no load-time work. The delegated card listeners that call into pins, including the `#cards` pin-hover `pointerover`/`pointerleave` that §5.8 assigned to `initPins`, stay in legacy at v1's position and move with `cards` (orchestrator's call in the brief; the reviewer flagged the plan deviation as minor). `flashPin`, `setAnnotating`, `pinRect` left the bridge (filter-ui, selection, links import them; links' `pinRect` adapter removed); `autosize` joined it. `clamp`/`cssId` private (no other users). `hotPinEls` stays a private `let` (§4 lists it as private feature state). `_sig` render caches kept as DOM expandos, typed through a narrow `SigCache` intersection. `String(...)` for `textContent`/`zIndex`/`nsig` is identical for every value `clean()` lets through. New v1 quirk marked: `setHotPin` compares card id + pin id concatenated, so hand-written ids that glue to the same string count as unchanged. dist 190,697 → 190,378 bytes.
- Review: APPROVE WITH NITS (the listener placement above). Mutants: author's filter-ui `flashPin` no-op killed; rounding at 1e-3 **survived**; `nsig` without the read-only flag **survived**; reviewer's `#cards` `pointerover` not clearing the hot pin (wiring) **survived**; `setAnnotating` not raising z-index **survived**; `deletePin` not deleting `l.bm` survived but is equivalent (`clean()` drops a dangling `bm` on save and `linkGeom` falls back to the side).
- Scenario-writer, started from the extraction commit: 4 tests in `pins.spec.ts` (saved pin/box coordinates at four decimals, read from v1; leaving a note for the card title clears `.hot` and relights the card's other links; Shift+click selects an image card without raising it, then M raises it; losing write permission while annotating rebuilds the note textareas). All four mutants killed.
- Check: `npm run check` green: 1,684 unit, 694 e2e, 22 harness; dist 190,378 bytes.

### 2026-12-10: Phase 4 `features/cards` merged

- Session: the third orchestrator session continued on `claude/cool-darwin-pgo7s4` after fast-forwarding it to the second session's `9ebfb29`.
- Extractor: `src/features/cards/cards.ts` (§5.4 API, all 15 functions exported; callers use most of them). One `initCards()` at v1's `#cards` `pointerdown` position (after `initTidy()`, before `initTags()`) registers pointerdown, dblclick, input, keydown, focusout, focusin, the pin-hover pointerover/pointerleave and click in v1's order; only function declarations lay between v1's listener groups (2228-2257). `goToCard`, `updateCardEl`, `addCard`, `autosize` left the bridge (canvas, filter-ui, frames, pins, tags import cards). `#new-card`/`#empty-new` clicks and the global keydown stay in legacy at v1's positions (they go with `features/global`; plan deviation from §5.4, no behaviour impact). `instanceof HTMLTextAreaElement`/`instanceof Element` replace `tagName`/`closest` checks with the same accepted targets. New v1 quirk marked: a pin note is saved cut to 500 characters but its textarea has no maxlength, so the extra text shows until a render after blur and is then lost silently. dist 190,378 -> 190,293 bytes.
- Review: APPROVE WITH NITS (both documentation: list the quirk, note the deviation). Mutants: `initCards` without the pin-hover `pointerleave` (wiring) killed; pointerdown steps 6/7 swapped killed; resize `up` without the `offsetHeight` raise killed. No scenario-writer round needed.
- Check: `npm run check` green: 1,684 unit, 694 e2e, 22 harness; dist 190,293 bytes.

### 2026-12-10: Phase 4 `features/boards` merged

- Extractor: `src/features/boards/boards.ts` (§5.14 API plus `placeBoardPanel`, which legacy's window `resize` uses). One `initBoards()` after `initFilter()`, before `initIo()`, registers `#board-btn` click, `#board-panel` keydown, `#board-new` submit, then window `hashchange`; between v1 2643 and 2779 only declarations, a `let`, a lookup and listeners on other targets lie, and no other `hashchange` listener exists. `openBoard`, `renderBoardUI`, `closeBoardPanel` left the bridge (io, frames, cards import boards); `flushNow` joined it. Boards writes `saveTimer`/`dirty`/`writing`/`sync`/`localStore` through store. `sleep` moved to `src/util/async.ts`; `lsRemove` added to `util/storage.ts`; `deleteBoard` uses `BOARDS_COLLECTION`. The shared capture `pointerdown`, global keydown and window resize stay in legacy (features/global). Quirks marked: `openBoard` clears `dirty` without a status update (status stays "Saving…" after a remote deletion with an unsaved edit) and doesn't reset the tidy undo (bug 2); `deleteBoard` drops pending edits before the delete is tried (bug 14) and passes a no-op retry, so a failed delete says "retrying" while nothing retries. dist 190,293 -> 190,632 bytes.
- Review: APPROVE WITH NITS. Mutants: bridge `flushNow` as a no-op (wiring) killed; `deleteBoard` without the `writing` wait **survived**; `renderBoardUI` without the rename-focus early return **survived**.
- Scenario-writer, started from the extraction commit (worktree outside the repo): 3 tests in `boards.spec.ts` (delete the open board while a write with a queued follow-up is in flight: writes are set, set, delete; a typed rename survives a save ending and a remote snapshot). Both survivors killed. `--repeat-each=2` clean.
- Check: `npm run check` green: 1,684 unit, 700 e2e, 22 harness; dist 190,632 bytes.

### 2026-12-10: Phase 4 `features/persistence` merged

- Extractor: `src/features/persistence/persistence.ts` (§5.2 API; `pickInitialBoard` private). No `initPersistence()`: nothing registers at load. The legacy bridge ended up empty and was deleted with `bindLegacy`; 10 feature modules import persistence; the cards and frames focusout sites are back to v1's `setTimeout(maybeApplyPending, 0)`. `writeBoard` uses `BOARDS_COLLECTION` (no `'boards'` literal left). Shell follow-up settled: `startDb` keeps reading `#status` `dataset.kind` from the DOM (no getter). Sync follow-up settled: `startLocal` keeps v1's entry-by-entry fill; `entriesFromLocal` stays test-only. The boot tail, global listeners and init calls stay in legacy for the global + `main.ts` task. New v1 quirk marked: if `collection()` throws in `startDb`, the 10 s timer isn't cleared, so local mode shows "May be out of date" 10 s after boot. dist 190,632 -> 190,161 bytes.
- Review: APPROVE WITH NITS. The nit (snapshot error callback typed `DbError` instead of `unknown`) was fixed by the orchestrator: narrowed from `unknown`, same result for every value, including truthy primitives. Mutants: cards focusout calling `maybeApplyPending()` without `setTimeout` (timing wiring) killed; `flush` `finally` applying a parked update before the `again` check **survived**; `interacting()` ignoring `#link-label-input` **survived**.
- Scenario-writer, started from the extraction commit: a remote update during link-label editing is parked until Escape (`links.spec.ts`); deleting the open board while a write fails at commit with a queued edit and a parked remote body gives writes set failed, set confirmed (with the edit), delete (`boards.spec.ts`; the M2 difference is only observable on a failed write). Both survivors killed. Also fixed the `view.spec.ts` pinch race (it failed on v1 and the base too): it now polls for the exact final view instead of the first changed one.
- Check: `npm run check` green: 1,684 unit, 704 e2e, 22 harness; dist 190,161 bytes.

### 2026-12-10: Phase 4 `features/global` + boot-only `main.ts` merged; Phase 4 complete

- Extractor: `src/features/global/global.ts` exports `initOutsidePress()` (the one document capture `pointerdown`, tags first, then the board panel), `initNewCardButton()`, `initEmptyNewButton()` and `initGlobal()` (window keydown, then resize), so each listener keeps its v1 position; `main.ts` calls them in the previous order and is now boot only (IIFE unwrapped: module scope, same statement order). `src/legacy/app.js` deleted; nothing imports `legacy/`. Dropped the unused `renderFilter` import; fixed the `tidy.ts` comment. Quirk marked: Ctrl+Alt+A selects every card (no `!altKey`, unlike undo/redo). dist 190,161 -> 190,535 bytes.
- Review: APPROVE. Four comment nits fixed by the orchestrator (stale "legacy" in tags, store, desktop; a why-comment on the outside-press `as Node | null`). Mutants: outside press in bubble instead of capture **survived**; `!e.altKey` on Ctrl+A **survived**; `initEmptyNewButton()` removed **survived** e2e (lint caught the unused import only). Other candidates judged equivalent (outside press position: the only document `pointerdown`; `return` after Delete; `!typing` in the annotate exit).
- Scenario-writer, started from the reviewed commit: 3 tests in `links.spec.ts` (presses on a link label or a link-tools button, which stop propagation, still close an open tag popover or board panel) and 2 in `cards.spec.ts` (Ctrl+Alt+A selects all; `#empty-new` adds a card). All three survivors killed. `--repeat-each=2` clean.
- Check: `npm run check` green: 1,684 unit, 714 e2e, 22 harness; dist 190,535 bytes.

### 2026-12-10: Phase 5 started: toolchain clean-up, docs as built

- Scaffolder: `allowJs` off; `src/legacy/` dropped from the ESLint and Prettier ignores, so all of `src/` is linted and format-checked; `.gitignore` `node_modules` (no slash) so agents' symlinks don't trip `check-scope`; ESLint `tsconfigRootDir` plus `.claude/worktrees/` ignored, so lint works while an agent worktree exists; `external-urls.mjs` also catches bracket properties, attribute maps and `data`/`ping`, and skips a localhost base in `new URL()` (self-test: 33 external fixtures, 2 clean inputs). Orchestrator self-review: `dist/index.html` byte-identical (same SHA-256), static checks and unit tests green; e2e not re-run since the build output is unchanged.
- Orchestrator: `CLAUDE.md` layout and the extractor/reviewer role files no longer describe `src/legacy/` as current.
- Cartographer: `modules.md` rewritten as built (layout, APIs, init functions and what they register, imports and the one 14-feature cycle that runs nothing at load, §6 marked done, §9 real homes). §8 split: 8.1 bugs 1-18, 8.2 bugs 19-49 found during Phases 2-4, each with v1 lines, its code marker and the user impact. Eleven of them (20, 23, 25, 26, 27 partly, 35, 37, 39, 41, 42, 43) have no `v1-quirk` marker in the code yet. Orchestrator spot-checked §8.2 and two API claims against the code.
- Extractor (Sonnet): `v1-quirk` markers for bugs 20, 23, 25, 26, 27 (`h`), 35, 37, 39, 41, 42, 43 (each behaviour re-read in v1 first); `shell.ts` imports `query` from `util/dom` (identical copy removed). Orchestrator self-review: the diff is comments only apart from the import swap; dist 190,535 -> 190,198 bytes (the duplicate helper is gone). Orchestrator filled in modules.md §8.2's marker column.

### 2026-12-10: Phase 5 board format, schema, README

- Doc-writer (Sonnet): `docs/board-format.md` (paths and ids, every field with limits and what `clean()` does, card types and colours, writing while the app is open, the 256 KiB limit, `num`/`seq`, what is dropped silently, known bugs, two examples, the export file), `docs/schema/board.schema.json` generated from `src/schema/types.ts` by `scripts/schema/generate.mjs` (TypeScript compiler API, no new dependency; a `LIMITS` table cites `clean.ts`; `--check` mode), and a new `README.md`. Examples verified through `nameOf`/`clean()` and against the schema in a throwaway test.
- Review: CHANGES REQUESTED. Blocking: section 7 said a remote write that meets an unsaved user edit is parked and applied later; in the code the user's save overwrites it (lost in every ordering), and the doc lacked guidance on avoiding lost writes. Plus 8 minor corrections (frames/link sides rewritten on the next save, image `w` cap on a truthy raw `image`, `update` on a missing document, delete undone by the next save, bug 27 re-applies on every snapshot, schema stricter than before but still not a `clean()` guarantee, README check list). Fix round by a fresh doc-writer applied all; the orchestrator re-read section 7.
- Orchestrator: `npm run check` now runs `schema:check` after lint (`CLAUDE.md` checks list updated).
- The reviewer suspects a new v1 bug: a parked remote body is not cleared when the user's own save makes it stale, so it is applied on blur over newer typing (`persistence.ts:205-209`, `sync.ts:120-128`, v1 3004-3008). Needs a parity test to confirm.
- Scenario-writer: the suspected bug is CONFIRMED when `set()` resolves before the snapshot (refuted with the snapshot first): a body parked while a card title has focus survives the user's confirmed save, replaces the typing on blur, and the next edit saves it. One test in `sync.spec.ts`, run under both confirm orders; v1 and dist identical. Orchestrator added the `v1-quirk` marker in `maybeApplyPending` and bug 50 to modules.md §8.2. `sync.spec.ts` 72/72 on both projects.

### 2026-12-10: Phase 5 whole-codebase review and clean-ups

- Reviewer (whole codebase at `a6de6b3`): APPROVE WITH NITS, no behaviour risk. Checked: no `any`, no default exports, kebab-case names, pure modules DOM-free with no module-level state, all 7 `innerHTML` sites constant, feature `let`s private, the only load-time work is the store literal and frames' `ALT_KEY`, no skipped/focused tests, 95 `v1-quirk` markers. One [rule] (a second `SIDES`) and clean-ups.
- Dispatched, each merged after the orchestrator's check:
  - Extractor (Sonnet): `SIDES` in `schema/constants` (geometry re-exports), `isRecord` in `util/guards`, `Fields` in `schema/types`, `hasCard` a store selector; dist 190,198 -> 190,064 bytes.
  - Scaffolder (Sonnet): `forbidOnly`/`allowOnly: false` (orchestrator added it to the harness config), ESLint bans default exports in `src` and DOM/timer globals in the pure modules, vite comment; dist byte-identical.
  - Scenario-writer: one meaning per e2e helper name (`linkPointAt`, `selectLinkAt`), one `toast`, one `Side`; changed specs 152/152 on both projects.
  - Test-writer: `makeRng`, `deepFreeze`, `errorName`, `useV1` shared in `tests/unit/shared`; genuine variants stay local; seeds unchanged (orchestrator diffed `makeRng`: same draws); 1,684 -> 1,683 unit tests (five self-tests of removed copies became four shared ones).
  - Cartographer: modules.md reflects the clean-ups; §8 "Marked in code" cites file + function instead of lines (§8.1 gained the column); every §8 bug has a marker.
  - Orchestrator: `CLAUDE.md` layout/checks/budget wording, README, generator comments, stale follow-ups.

### 2026-12-10: Phase 5 final parity run

- `npm run check` at `5601215`: green (1,683 unit, 718 e2e, 22 harness; dist 190,064 bytes).
- Published artifact "Tether Board", version `1796625964-c330` (2026-12-07): 3,032 lines = `reference/v1.html` (3,031) plus `<!DOCTYPE html>` as line 1; start, a middle slice (v1 1500-1503) and the end match. The build therefore replaces exactly the oracle the tests compare against.

### 2026-12-10: Published (Phase 5 checkpoint, user-approved replacement)

- The user approved replacing the live artifact (they chose not to run the optional doctype smoke check first). Before publishing, the orchestrator confirmed the live file (version `1796625964-c330`, 176,373 bytes) is byte-for-byte `<!DOCTYPE html>\n` + `reference/v1.html` (SHA-256 `32f01b41...2179`).
- Published `dist/index.html` from `25cd2bc` as version `1796898471-168b` of "Tether Board" (slug `2c627e7f-d1b2-4c99-bba4-25abfc466e7c`), with `<!DOCTYPE html>` as line 1, as v1 was published, and a `claude:search` meta after the `<title>` (the platform asks for it on every edit; inert for the app). 190,392 bytes. Contract kept at 0.2.103; the server prefers 0.2.109 (not changed). Previous version kept in the artifact's history for rollback.

## Follow-ups

| From | Item | Owner |
|---|---|---|
| harness review | `init-script.ts:25` silently drops a failed save of the fake's state (sessionStorage quota with many images); report it via `reportError`. | harness-builder |
| harness review | README calls "unconfirmed writes are lost on unload" platform fact; mark it an assumption. | harness-builder |
| harness | Fake has no control for going offline mid-session. Add if a Phase 2 scenario needs it. | harness-builder |
| tidy review | `layoutBoard` is now used only by tests; production uses `layoutLinks`. Consider one export (link-ordered sides) and drop `layoutBoard`. API change, needs approval. | orchestrator |
| scaffold | `SIZE_BUDGET` in `tests/build/check-dist.mjs` duplicates `CLAUDE.md`; keep in sync. | orchestrator |
| scaffold | Re-enable minification/DCE after the refactor, as a separately approved task. | user decision |
| scaffold | Take `index.html` and `src/styles/app.css` out of `.prettierignore` when v1's markup or CSS is first edited. | extractor |
| canvas | `images.spec.ts:129` flaked once under full-suite load (1 px): click the title at an explicit offset instead of its middle, so the paste position doesn't depend on the title's height. | scenario-writer |
| tags | Dead `maybeApplyPending()` in `#tag-remove`: kept for parity; remove after the refactor, with approval. | user decision |
| tags | `tags.spec.ts` is ~470 lines; consider splitting placement/sync tests out. | scenario-writer, optional |
| history UI | No test for undo clearing a link-hover highlight (the toolbar under the pointer re-fires `pointerenter`; timing-dependent). `histBusy` ignores `pinDrag`, as in v1; untested. | scenario-writer, optional |
| tidy UI | A non-drifting manual clock in the harness would allow literal mid-animation positions. Watch "Undo in the toast keeps links deleted…" for flakiness (one unexplained failure while iterating). | harness-builder, if needed; orchestrator |
| io | The io failure-path render-sequence test depends on the fake's snapshot timing; revisit if the fake changes. | scenario-writer |
| Phase 5 | Bug 50 (stale parked body replaces typing) is data loss: a candidate for the first post-refactor fixes. A fix clears `pendingRemote` when the user's own confirmed save makes it stale (`sync.ts` ~120-128 or `maybeApplyPending`). | user decision |
| Phase 5 | Partly marked bugs: 28 (the throw is a doc comment on `RectOf`), 30 (non-string labels throw), 31 (redo after an unsaved edit) lack a `v1-quirk` marker for that part. ~20 `v1-quirk` markers cite no §8 bug (geometry, sync, desktop, history, frames, filter, schema, links, images): decide whether each needs a §8 row. | extractor; cartographer |
| Phase 5 | Board-format examples have no committed test; a unit test running them through `clean()` would keep the doc honest. | test-writer |
| Phase 5 | `updateTag` (tags) and several other functions are exported but used only inside their module (modules.md §5 lists them); narrowing exports is an API change. | user decision |
| Phase 5 | `v1-map.md` §4 rows for v1 2229/2233 name `features/pins` as the home of the pin-hover listeners; they live in cards. | cartographer, optional |
| persistence | `view.spec.ts` lines ~86, 103, 131, 179 use the same first-changed `storedView` pattern that raced in the pinch test; switch them to polling for the exact value. | scenario-writer |
| persistence | `entriesFromLocal` (sync) is still used only by tests; drop it or use it after the refactor. | user decision |
| boards | `features/global` reads `#board-btn`/`#board-panel` itself; an `isBoardPanelOpen()` or `closeBoardPanelOnOutsidePress(target)` in boards could replace that (API change). | user decision |
| cards | New v1 bug: a pin note over 500 characters is shown in full while typing, then silently cut after blur. Fix after the refactor, with approval. | user decision |
| links | Assert toolbar/hover state after a hide with a synchronous read (the browser re-hovers the link underneath). A `clearLinks()` in links could take over the link half of `clearCanvas` (API change). Persistence's `interacting()` checks the label input by id. | scenario-writer; extractor (persistence) |
| links | New v1 bug: Delete/Ctrl+Z during a connect drag can create a link to a deleted card, breaking every later render until reload. Fix after the refactor, with approval. | user decision |

## Open questions

- Unknown: does the real platform resolve `set()` before or after delivering the confirmed snapshot? Covered by testing both orders until known.
- Orchestrator: consider a separate tsconfig for tests so Node globals don't typecheck in `src/` (with `@types/node`, if approved).
