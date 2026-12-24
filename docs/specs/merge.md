# Spec: merge parked remote bodies (workflow-map row 10)

Design: `docs/proposals/agent-change-inbox.md`, phase 3. Fixes bug 50 and the known limitation in `docs/specs/changes.md` §7. This file is the contract between the test writers, the developer, the doc-writer and the reviewer. Decisions marked **(O)** were made by the orchestrator where the proposal was silent; the user may revisit them.

Decisions by the user (2026-12-13): the size budget rises to 260,000 bytes; when an element was deleted on one side and edited on the other, **the preferred side decides** (this tab, when a parked body is applied).

The board document format does **not** change. Every existing board loads and saves exactly as before. Only what the app does with a remote body that arrives while the user is busy changes.

## 0. Today, and what goes wrong

A remote whole body (another tab, or an agent that writes `boards/<id>` whole) that arrives while the board is dirty, being written, or the user is interacting is parked in `store.pendingRemote` (`remoteAction` → `defer`). A newer parked body replaces it. `maybeApplyPending` later **replaces** the board with it (`applyRemote`). Losses:

- Bug 50: typing done after the body was parked is replaced on blur by the older body, and saved with the next edit.
- The user's own save, written while a body is parked, overwrites the remote edits in the store (v1-map T10, "last writer wins"). Under snapshot-first the page's own confirmed snapshot also replaces the parked body.
- An agent change saved and acknowledged after a body was parked is undone when that body is applied (`changes.md` §7).

From now on a parked body is **merged** three ways instead: base = what the board was saved as when the body was parked; local = what is on screen; remote = the parked body.

## 1. Pure module: `src/sync/merge.ts` (new, no DOM, no state)

```ts
export type Prefer = 'local' | 'remote';
/** Three-way merge of whole board bodies `{ name, createdAt, ...clean() }`. Inputs are not mutated. */
export function mergeBoards(base: BoardDoc | null, local: BoardDoc, remote: BoardDoc, prefer: Prefer): BoardDoc;
```

The caller runs `clean()` on the result. The result may hold a card without `num` (rule 6), which `clean()` numbers.

Rules. "Same" is deep equality that ignores key order; a missing key is `undefined`.

1. **One value, three ways** (`pick(b, l, r)`): if `l` is the same as `b`, take `r`; else if `r` is the same as `b`, take `l`; else if `l` is the same as `r`, take `l`; else the preferred side's. An `undefined` result leaves the key out.
2. **Top level:** `name`, `createdAt` and `laneDir` by `pick`; `lock` by `pick` on whether each side is locked, written only as `true`. `seq` is the larger of local and remote. `cards`, `links`, `frames`, `lanes` by the keyed merge (rule 3); a missing list is `[]`. Other top-level keys: dropped (`clean()` drops them anyway).
3. **Keyed merge** of lists of objects with a string `id` (`cards`, `links`, `frames`, `lanes`, and inside a card `tags` and `marks`). For each id:
   - in base, local and remote: merged key by key over the union of the three's keys: `frames[].cards` by the set merge (rule 4), a card's `tags` and `marks` by the keyed merge, every other key by `pick`;
   - in base, missing from one side: if the other side is the same as base, it is gone. If the other side changed it, the **preferred side decides**: the preferred side deleted it → gone; the preferred side edited it → kept as that side has it;
   - in base, missing from both: gone;
   - not in base (or base is `null`), on one side: kept as that side has it; on both sides: merged key by key with `b` = `undefined` (so differing keys go to the preferred side).
4. **Set merge** of id lists (`frames[].cards`): an id stays if it is on both sides, or on one side and not in base (added). An id in base and missing from either side is gone (removed). With base `null`, every id on either side stays.
5. **Order:** the preferred side's order of the kept elements, then the elements only the other side has, in its order. The same for the set merge.
6. **Card numbers:** a card the local side has and base lacks (whether or not the remote side also has it) loses `num` when a different card on the remote side has the same `num`; `clean()` gives it the next number. So a number already saved by another viewer (and maybe mentioned by an agent, `#5`) stays with that card **(O)**.
7. **The contributed mark:** a card that has `contributed: true` on the local or the remote side has it in the result, whatever rule 1 gives (`docs/proposals/contributed-cards.md`, row 15A).
8. **Comments** on a card: a keyed list sorted by `at`, and a resolved mark that a new comment removes (`docs/specs/comments.md` section 4, row 24A).
9. What `clean()` repairs after the merge needs no rule here: links to a card that is gone, a card listed by two frames (the first keeps it), duplicate pin `n`, lanes whose parent is gone.

## 2. App behaviour: `src/features/persistence/persistence.ts` (and `store.ts`)

1. **Parked state.** `store.pendingRemote` becomes `null` or `{ base: BoardDoc | null; body: BoardDoc; last: unknown; writes: number }`:
   - `base`: `JSON.parse(store.lastSavedJson)` when the first body is parked, else `null`;
   - `body`: the parked body, cleaned (`{ name: nameOf(d), createdAt, ...clean(d) }`), or the fold of several (step 2);
   - `last`: the raw body of the latest remote snapshot parked;
   - `writes`: the board-write counter (`store.inbox.writes`) when `last` was parked, less one while a write is in flight (that write may land after `last` and overwrite it; review of row 10, finding 1).
2. **Parking** (`defer`): with nothing parked, park as above. With a body already parked, **fold** the new one in instead of replacing: `body = mergeBoards(base, newBody, body, 'local')`, with the newer body as the *local* argument so it wins conflicts and rule 6 never renumbers a card the older parked body carries; then `last` and `writes` are updated and `base` kept. The fold is not passed through `clean()` (the merge at apply time is). This keeps a parked remote edit when the page's own confirmed write arrives as a snapshot while it is writing (snapshot-first).
3. **Applying** (`maybeApplyPending`, same conditions as today: something parked, not dirty, not writing, not interacting):
   - if the merge and the body parked last both equal what is on screen (`remoteBody(merged) === currentBody() === remoteBody(last)`, e.g. the page's own write coming back), drop the parked body and stop: no undo step, no save;
   - `histCheckpoint()`;
   - `merged = mergeBoards(base, local, body, 'local')`, where `local` is `{ name: meta.name, createdAt: meta.createdAt, ...store.state }`; `store.state = clean(merged)`, `store.meta` from `merged`;
   - if no board write started since `writes` and `currentBody() === remoteBody(last)`: `store.lastSavedJson = currentBody()`, nothing to save. Otherwise `lastSavedJson` stays and `scheduleSave()` runs: the store lacks something the merge kept;
   - then as `applyRemote` today: re-apply unacknowledged inbox changes, drop `selected` if gone, `syncAll()`, `histRemote()`, `renderBoardUI()`. The merge is one undo step; undoing it is saved.
4. **Not busy** (`remoteAction` → `apply`): unchanged, the body replaces the board (the board is saved, so replace and merge agree). A body still parked is dropped then: the newer body supersedes it **(O)**.
5. Opening another board drops what is parked, as today.

## 3. Behaviour that changes (tests that pinned v1's last-writer-wins)

These scenarios now keep both sides' edits, under both commit orders; the tests that pinned the old outcome change to the new one, and nothing else:

- `tests/e2e/sync.spec.ts`: "a remote write while unsaved typing is overwritten by the local save", "a remote write while the board is dirty, with nobody interacting, is parked", "a parked remote body is applied when the write in flight ends", "a remote write during a drag that moves the card loses to the drop", "a body parked before typing starts replaces the typing on blur (resolve-first)" (bug 50), and any undo test built on them;
- `tests/e2e/tags.spec.ts`: "Remove: the local removal is written and the parked body is dropped" (the remote retitle now survives);
- `tests/unit/sync/` rig tests that model parking, where they assert replacement of a parked body.

The test writers find the full list by running the suites against the change; each changed assertion says in a comment that row 10 changed it.

## 4. Tests

Unit (`tests/unit/sync/merge.test.ts`): every rule in §1, with both `prefer` values; base `null`; inputs not mutated (frozen); the result after `clean()` is stable.

End-to-end (fake runtime, both `confirmOrder`s where the order matters):

- bug 50: a body parked while a field has focus, then typing saved, then blur: the typing and the remote edit to another card are both on screen and in the saved board;
- unsaved typing in c1 and a remote retitle of c2: both saved;
- the same field changed on both sides: this tab's value wins and is saved;
- a card the remote side deleted and this tab edited stays; a card this tab deleted and the remote side edited stays deleted;
- a card added on each side with the same `num`: the remote card keeps it, this tab's card gets the next number;
- each side adds a different card to the same frame: both are members;
- an agent change saved and acknowledged while an older body from another tab is parked stays after that body is applied (`changes.md` §7);
- a parked body equal to what the merge produces writes nothing (the existing drag-back test keeps passing);
- one Ctrl+Z after a merge restores what this tab had, and the undo is saved.

## 5. Docs and size

- `docs/board-format.md`: whole-document writes to a board that is open and busy are merged field by field (the user wins conflicts) instead of lost; the change inbox is still the way to change an open board. Keep it short: the page is near its budget.
- `docs/specs/changes.md` §7: closed by row 10.
- `docs/bugs.md`: bug 50 to Fixed.
- `docs/claude-guide.md`: the sync row mentions the merge; `docs/architecture/modules.md`: a `sync/merge.ts` entry.
- `tests/build/check-dist.mjs` `SIZE_BUDGET` and `CLAUDE.md` Checks: 260,000.
