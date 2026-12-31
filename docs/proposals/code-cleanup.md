# Code cleanup: audit and proposal

Audit of `main` at `c928db5`, 2026-12-24, last rechecked 2026-12-31 at `3471cba` (see Recheck), by four read-only agents (architecture, data safety, performance and styles, tests/docs/dead code). Nothing in the app has changed. The rows it proposes are in `docs/workflow-map.md` (Code cleanup); none starts before the user agrees to it.

**How sure:** _Checked_ means the orchestrating session reproduced it or confirmed it in the code. _Agent_ means one agent measured or read it and it was not repeated. Browser runs used the fake runtime, not claude.ai.

## Recheck at `3471cba` (2026-12-31)

Thirty-two pull requests merged after the audit (#46–#77 without #45): card comments, board sheets, links between boards, change files and more; `src/` grew from 14,400 to 21,800 lines. All seven bugs in section 1, bugs 3 and 12, and the _Checked_ measurements in P1 and P2 were run again, with the structure counts; numbers below are the new ones. _Agent_ findings were not repeated.

- **Every bug in section 1 is still there**, and two matter more now:
  - A sheet is a board, and so is the far end of a link between boards. Changing sheet or following a link is therefore a board switch, the moment bugs 60 and 67 lose edits.
  - Bug 61 now also wipes the groupings and links between boards another tab made: they share the local store. Reproduced.
- **The new saving code is sound where it was read** (`features/persistence/beside.ts`, `groups.ts`, `crosslinks.ts`): changes run one at a time, a failed write is reported and never touches a board. The new Undo messages check what they undo; only lanes (63) and tidy (2) don't. But six features now share one Undo button, each with its own check, which makes the fix for 63 more useful.
- **Opening 200 cards** takes 1,005 layouts: 805 at the audit, 1,205 after the comments work.
- **The import loop grew** from 25 to 41 modules (A8).
- With the doctype, all 898 e2e tests pass and none of nine views compared changes any more (S1).
- **Bug 25 is fixed** (#52). Bugs 65, 68, 72 and 73 are new and not from this audit; 72 stops a board's change inbox and belongs with the data fixes.
- Bug 58 in the first version of this report is now **67**: `main` had used 58.
- **Not reviewed:** the rest of the code added since the audit, about 7,000 lines, among it `features/crosslinks/`, `features/sheets/`, `features/change-file/` and `features/comments/`.

## Verdict

The foundation is good: pure modules are pure, the data path is heavily tested, there is almost no dead code, the audit found no way for board content to run as markup, and node and listener counts stay flat over 20 board switches. Three things need work, in this order:

1. **Saving can lose edits** in ordinary use (section 1).
2. **Large boards are slow** in a few specific places (section 3).
3. **Interaction logic is copied** between features, and the copies disagree (section 4).

## 1. Fix first: lost or wrong data

New bugs, numbered in `docs/bugs.md`. All are _Checked_: reproduced in a browser.

| Bug | What happens | Cause | Fix | Effort |
|---|---|---|---|---|
| 67 | An edit typed while a save is running is lost on a board switch or remote update, with the status at "Saved" | `flush` sets `dirty = again`, but `again` is set only if the 450 ms timer already fired | Also compare the current body with what was written | S |
| 59 | A reload within 450 ms of an edit loses it | No `pagehide` or `visibilitychange` handler | Flush when the page is hidden; best effort with the db | S |
| 60 | After a failed save, switching boards discards the edits; on a never-saved board, every card | `flushNow` returns as if the save worked | Report failure, keep the body with its board and retry by board id | M |
| 61 | Outside Claude, one tab's save removes the boards, groupings and links between boards made in another tab | Each tab writes its whole in-memory store | Re-read before writing and change only that entry | S |
| 62 | An edit made on a cached board before the confirmed version arrives overwrites newer work | The first write doesn't wait for a `fromCache: false` snapshot | Hold the first write, then merge. **Decision:** what to do offline | M |
| 63 | Delete a lane, switch board, press Undo: the first board's lanes are saved into the second | Six listeners share one Undo button; those of lanes and tidy don't know the board | `showToast(text, undo)` owns the callback; switching boards hides it. Also fixes bug 2 | S |
| 64 | A remote update or Ctrl+Z during a lane drag cancels the drag | "The user is busy" is defined four times; lanes are missing from it, pins from one | One `gestureActive()` in the store | S |

Known bugs that turned out wider than recorded:

- **Bug 3** (_Checked_): importing one board over 256 KiB makes the whole app view-only, even with a small board open.
- **Bug 12** (_Checked_): when two cards share an id, a merge keeps only one. Giving the second a new id changes how such a board loads, so it needs a **decision**.

Next after these: bugs 14, 19 and 4, which also lose edits (_Agent_).

## 2. Make the safety net trustworthy

| ID | Finding | Change | Effort | |
|---|---|---|---|---|
| S1 | **Tests and the live app use different layout modes.** The build has no doctype (quirks mode); the README's publish steps add one (standards mode). With the doctype added, all 898 e2e tests pass locally (screenshots are compared only in CI), and five views compared at 1280 px and four at 390 px are identical | Put the doctype in the build, so what is tested is what is published. **Decision** | S | Checked |
| S2 | Some "writes nothing" e2e checks can't fail: they look before the 450 ms save fires. With a save planted in `setLens`, the lens test still passed. 37 of 85 such checks have no wait nearby; some are legitimate | One `expectNoWrites()` helper that waits first | S–M | Mechanism checked in code, count Agent |
| S3 | A new board-level field is dropped by `mergeBoards` with every unit test green | A test that sends a board with every schema field through clean, merge, export and history | S | Drop checked |
| S4 | The lint rule for pure modules misses `lock`, `markdown`, `status`, `search`, `scanner`, `changes`, `comments`, `groups`, `crosslinks` and `duplicate`; nothing stops a pure module importing a feature | Extend it, add `no-restricted-imports`, `noUnusedLocals` and `noUnusedParameters`; the agent's trial found no violations | S | List checked |
| S5 | Unit tests load a DOM they don't use | `environment: 'node'`: all 3,305 pass; at the audit it took 7 s instead of 15 s (3 s with `--no-isolate`) | S | Checked |
| S6 | CI takes 5–6 minutes, of which `npm run check` is 4.5–5; superseded pull request runs aren't cancelled | Cancel superseded runs; split the browser tests into shards. An npm cache isn't worth it (`npm ci` takes 4 s) | S | Timings checked |

## 3. Speed

Measured in headless Chromium with software rendering, so ratios matter more than milliseconds.

| ID | Finding | Change | Effort | |
|---|---|---|---|---|
| P1 | The moving link dashes keep the page busy while a card is only hovered: a third to two thirds of the main thread with 200 lit links, depending on the machine, almost nothing without them | Still dashes for the wider chain; stop after a few cycles on direct links. **Decision:** visible change | S | Checked |
| P2 | A full redraw lays the page out 2–4 times per card: 1,005 layouts to open 200 cards | Write all cards, then measure all. Agent's prototype: on the older code, 8 layouts instead of 806, opening about 2× faster, undo about 3.6× faster at 500 cards | M | Problem checked, gain Agent |
| P3 | Dragging a frame redraws every link; dragging a card doesn't | Pass the moved cards' ids | S | Call checked, gain Agent |
| P4 | Drawing lanes makes a pan step about 65% dearer | Position lanes with `transform` | M | Agent |
| P5 | Starting a connect or resize restyles every element (`body.connecting *`): about 70 ms at 200 cards | Set the cursor another way | S–M | Rule checked, cost Agent |
| P6 | Only card drag and typing are guarded against slowdowns | Layout-count tests for opening, undo and frame drag | S | Agent |

Rejected: replacing `querySelector('#id')` with `getElementById`. It is slow only in quirks mode; with the published doctype the two are equally fast (_Checked_).

## 4. Structure

| ID | Finding | Change | Effort | |
|---|---|---|---|---|
| A1 | The save state (`dirty`, `writing`, `again`, timers, parked body) is spread over loose store fields and three modules; bugs 14, 17, 46–48, 60 and 67 come from it | One save-session module, **after** the fixes above have tests | L | Agent |
| A2 | The pointer-drag skeleton is written nine times, with differences | `trackDrag()` for card, group, resize and frame drags, then pins and lanes; keep each threshold | M | Agent |
| A3 | The status menu and frame menu are one component written twice | One shared menu module | S–M | Agent |
| A4 | `applyEditable` in persistence controls seven other features | Move it out of persistence | S | Agent |
| A5 | "The selected cards" and "is this selected" are written four and five times | Two store selectors | S | Agent |
| A6 | `cards.ts`, `links.ts` and `frames.ts` mix gestures, editing and drawing | Split by concern, after A2; move decisions into pure modules with unit tests, because features have almost none | M–L | Agent |
| A7 | `renderLinks()` really redraws the whole board, and 11 modules call it | A `redraw` module that states the order | M | Order checked |
| A8 | 41 of 64 feature modules import each other in a loop (`modules.md` says 14) | Two or three cheap cuts, then stop: at the audit, even hooks everywhere left 13 | S | Size checked |
| A9 | New frames ignore the open sidebar when centred; new cards don't | One `freeCentre()` | S | Agent |

## 5. Remove

| ID | What | Effort | |
|---|---|---|---|
| R1 | `layoutBoard`, `TidyResult`, `entriesFromLocal` (used only by tests) and `export` on about 45 names used only in their own file | S–M | Agent |
| R2 | 20 of the 93 `v1-quirk` markers at the audit (92 now), for cases that can't happen. Of the rest, 55 mark things to fix and 18 to keep | S | Agent |
| R3 | v1 line numbers and removed functions in `docs/architecture/modules.md` (95 KB) | M | Agent |
| R4 | Two unused CSS variables, redundant `[hidden]` rules, a tip colour written three times | S | Agent |
| R5 | Stale lines: "size budget" in `.claude/agents/scaffolder.md`, "None is fixed yet" in `docs/bugs.md`, missing PR links on rows 9 and 10 | S | Checked |
| R6 | About 115,000 snapshot lines, by storing a hash per 50 random cases. Failures become less precise, so do it last | S–M | Agent |

## 6. The 53 bugs open at the audit

Agent's sorting, mostly from reading the code; confirm each when its turn comes.

- **Fix soon (13), in order:** 14, 19, 4, 3, 2, 5, 12, 43, 47, 7, 1, 45, 21.
- **Close as won't fix (6), a decision:** 28, 29, 30, 31, 39, 41.
- **Fix along with a cleanup:** the other 34, of which 25 is now fixed. Bugs 65, 68, 72 and 73 came later: 65 belongs with 18C or A1, 72 with 18B.

## 7. Leave alone

- `clean()`'s hand-written style and key order: that is the saved-data contract.
- `app.css` as one file: its rules depend on their order.
- `lanes-ui.ts`: long, but one concern.
- `docs/archive/`: code and tests still cite it.
- The random test cases themselves: shrink how they are stored, not what they cover.
- Page size (476 KB, 320 KB at the audit): minified, no dead code at the audit. The embedded docs are part of it, kept by the user's decision.

## Not checked

The live page on claude.ai, a real GPU, Safari and Firefox, two people saving through the db at once, boards with many images, touch gestures.

## Decisions for the user

1. Which rows in the workflow map go ahead, and in what order.
2. S1: add the doctype to the build?
3. P1: may the link dashes stop moving?
4. Bug 62: when offline, may a cached board be edited?
5. Bug 12: may a second card with the same id get a new id on load?
6. Close the six won't-fix bugs?
