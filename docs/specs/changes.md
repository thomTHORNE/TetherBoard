# Spec: the change inbox (workflow-map row 9)

Approved by the user on 2026-12-12: the db path `boards/<boardId>/changes/<changeId>`, the change-document format below, a size budget of 255,000 bytes, and the scope (one person and Claude per board). Design and reasons: `docs/proposals/agent-change-inbox.md`. This file is the contract between the test writers, the developer, the doc-writer and the reviewer. Decisions marked **(O)** were made by the orchestrator where the proposal was silent; the user may revisit them.

Platform check (step 0, 2026-12-12, real store, runtime contract 0.2.110): listing `boards` returns only board documents, never documents under `boards/<id>/changes`. An agent creates a change document with no `ifVersion`, several in one atomic call, and the board's own version does not change.

The board document format does **not** change. Every existing board loads and saves exactly as before.

## 1. The change document

Path: `boards/<boardId>/changes/<changeId>`. Written by agents (new documents only), read and then marked or deleted by the app.

```json
{
  "v": 1,
  "at": "2026-12-11T17:40:00Z",
  "by": "claude",
  "note": "Tick 'Ship it' on #12",
  "ops": [{ "op": "editText", "card": "wk9b3d1e03", "field": "desc", "old": "- [ ] Ship it", "new": "- [x] Ship it" }]
}
```

| Field | Rule | When it is wrong |
|---|---|---|
| `v` | must be `1` | rejected: `unsupported version` |
| `at` | string; orders changes (plain string comparison, then the document id) | not a string: rejected |
| `by` | optional string, not used by the app | ignored |
| `note` | optional string; shown to the user, cut to 120 UTF-16 units | not a string: ignored |
| `ops` | array of 1 to 50 ops | not an array, empty, or over 50: rejected |
| `state` | written by the app only: absent (pending), `"applied"` or `"rejected"` | any other value counts as pending |
| `appliedAt`, `rejectedAt`, `error` | written by the app only | — |

A change applies **all or nothing**. When any op fails, nothing is applied, and the error names the op index (0-based), or `-1` for the change itself.

## 2. Operations

The board is worked on as a copy of the cleaned board; ops run in order, each seeing the effect of the ones before it. After the last op the result goes through `clean()`. Field values are coerced by `clean()` exactly as for any body (format §5–§6); the op checks below only decide whether the op is valid.

"Missing id: no-op" means the op counts as already applied. "Missing id: reject" means the change is rejected with that op's index.

| op | Fields (all required unless marked ?) | Effect | Repeat / missing |
|---|---|---|---|
| `addCard` | `card`: object with string `id` | Appends `{...card}`. `num`: kept if `floor(+num) > 0` and no other card has it; otherwise `max(seq, highest num) + 1`. `seq` becomes `max(seq, num)`. The card gets `contributed: true`, whatever the op says (row 15A). Fields not given take `clean()` defaults (position 0, 0). | id exists: no-op |
| `patchCard` | `id`; `set`? object; `unset`? string array; at least one of the two | `set` keys allowed: `x y title desc w h`. `unset` keys allowed: `w h`. Any other key: reject (`field not allowed: <key>`). | missing id: reject |
| `setStatus` | `id`; `status` one of `active focus done dropped` | `setCardStatus` (`src/status/status.ts`). | missing id: reject |
| `editText` | `card`; `field` `title` or `desc`; `old` non-empty string; `new` string; `all`? boolean | Literal replace (no regex). `old` must occur exactly once, or at least once with `all: true` (then every occurrence). | `old` absent and (`new` is `""` or the text contains `new`): no-op. `old` absent otherwise: reject (`text not found`). More than once without `all`: reject (`text occurs <n> times`). Missing card: reject |
| `addTag` | `card`; `tag`: object with string `id` | Appends the tag. If the tag is a type tag by `clean()`'s rule (`prop` not `custom` and the label names a type, or `prop: "type"` with such a label), the card's existing type tags are removed first. | tag id on the card: no-op. Missing card: reject |
| `removeTag` | `card`; exactly one of `tag` (id) or `label` | Removes every tag with that id, or whose label equals `label` after trimming, case-insensitive **(O)**. | nothing matches: no-op. Missing card: reject |
| `addComment`, `editComment` | see `docs/specs/comments.md` section 3 (row 24A) | | |
| `removeCard` | `id` | Removes the card; `clean()` then drops its links and frame membership. | missing id: no-op |
| `addLink` | `link`: object with string `id`, `a`, `b` | Appends `{...link}`; `dir` defaults to `"forward"` **(O)**. `a` and `b` must be cards (after earlier ops) and differ. | id exists: no-op. Bad ends: reject |
| `patchLink` | `id`; `set`?; `unset`? | `set` keys allowed: `dir as bs label am bm`. `unset` keys allowed: `as bs label am bm`. | missing id: reject |
| `removeLink` | `id` | Removes the link. | missing id: no-op |
| `addFrame` | `frame`: object with string `id` | Appends `{...frame}`; its `cards` keep only existing card ids, each taken out of any other frame first. | id exists: no-op |
| `patchFrame` | `id`; `set`?; `unset`? | `set` keys allowed: `title x y w h status`. `status` goes through `setFrameStatus` (`active` removes it). `unset` allowed: `status`. | missing id: reject |
| `removeFrame` | `id` | Removes the frame; its cards stay. | missing id: no-op |
| `frameCards` | `frame`; `add`? string array; `remove`? string array | `add`: every id must be a card (else reject); each is taken out of any other frame and appended if not already a member. `remove`: drops those ids. | missing frame: reject |
| `addLane` | `lane`: object with string `id`; `dir`? `across` or `down` | Appends `{...lane}`. `dir` sets `laneDir` only when the board has no lanes yet **(O)**. A lane that `clean()` drops (blank title, bad `at`, missing parent) rejects the change (`lane not kept`). | id exists: no-op |
| `patchLane` | `id`; `set` with keys `title at` | Same rule: a lane that `clean()` would drop rejects the change. | missing id: reject |
| `removeLane` | `id` | Removes the lane; `clean()` drops its sub-lanes. | missing id: no-op |
| `renameBoard` | `name` string | `meta.name = nameOf({ name })`. | — |

An unknown `op`, a missing required field, or a field of the wrong type rejects the change (`bad op`, `bad field: <name>`).

After `clean()`: if `bodyOf(meta.name, meta.createdAt, board)` is over 200,000 bytes (UTF-8), the change is rejected with op `-1` and `board too large` **(O)**.

## 3. Pure module: `src/changes/changes.ts` (new, no DOM, no state)

```ts
export const MAX_OPS = 50;
export const NOTE_MAX = 120;
export const MAX_BOARD_BYTES = 200_000;
export const ACK_DELETE_MS = 60_000;        // applied documents are deleted this long after acknowledgement
export const REJECT_KEEP_MS = 7 * 86_400_000;

export function changesPath(boardId: string): string;   // 'boards/' + boardId + '/changes'
export type ChangeState = 'pending' | 'applied' | 'rejected';
export function changeState(data: unknown): ChangeState;
export interface ChangeError { op: number; reason: string }
export interface Change { id: string; at: string; note: string; ops: readonly ChangeOp[] }
export type ChangeOp = /* one member per op in section 2, discriminated on `op` */;
export function parseChange(id: string, data: unknown): { ok: true; change: Change } | { ok: false; error: ChangeError };
export function orderChanges<T extends Pick<Change, 'id' | 'at'>>(changes: readonly T[]): T[];   // by `at`, then id; new array
export function applyChange(board: Board, meta: BoardMeta, change: Change):
  | { ok: true; board: Board; meta: BoardMeta; noop: boolean }   // noop: the cleaned result equals the cleaned input
  | { ok: false; error: ChangeError };
export interface Targets { cards: Set<string>; links: Set<string>; frames: Set<string>; lanes: Set<string> }
export function targetsOf(change: Change): Targets;
export function appliedBody(data: Record<string, unknown>, at: string): Record<string, unknown>;   // {...data, state:'applied', appliedAt: at}
export function rejectedBody(data: Record<string, unknown>, error: ChangeError, at: string): Record<string, unknown>;
```

- `parseChange` checks section 1 and each op's shape (section 2's fields and types), not ids against a board.
- `applyChange` never mutates its inputs (they may be frozen) and returns a cleaned board.
- `targetsOf`: cards from `addCard patchCard setStatus editText addTag removeTag removeCard`, plus the ids in `frameCards` `add`/`remove`; links from `patchLink removeLink`; frames from `patchFrame removeFrame frameCards`; lanes from `patchLane removeLane`. (`add*` ops of links, frames and lanes touch nothing the user can be holding.)

## 4. App behaviour: `src/features/changes/changes.ts` (new) and its hooks

Only the app listens to `changes`; agents only create documents there.

1. **When it runs.** The open board, in db mode, after load, not view-only. Local mode, view-only (including turning view-only later) and an unsaved never-written board: no listener, nothing applied, nothing written to `changes`.
2. **Listener.** `collection(changesPath(id)).onSnapshot` starts when a board opens and stops when another board opens. One listener at a time. An error on it stops the inbox for that board, silently **(O)**.
3. **On each snapshot**, for each document:
   - `pending` and not yet applied in this open session: parse it. A parse error marks it rejected. A good one joins the queue.
   - `applied`: skipped; if `appliedAt` is more than `ACK_DELETE_MS` ago, deleted.
   - `rejected`: skipped; if `rejectedAt` is more than `REJECT_KEEP_MS` ago, deleted.
   Then the queue is drained.
4. **Draining.** In `orderChanges` order. A change waits when its targets meet what the user holds, or the targets of an earlier waiting change; others go ahead. The user holds:
   - cards: the dragged card (and the multi-selection it moves), the resizing card, the card with focus in a field, the card whose tag popover is open, the card being annotated while a pin is dragged, the card a link is being dragged from;
   - links: the link whose label is being edited;
   - frames: the dragged frame, and the frame whose title has focus.
   Besides, **no change applies at all while a pointer gesture is under way**: from a pointerdown until its pointerup or pointercancel, and while a card, frame, resize, pin or link drag is in progress. A gesture keeps the card or frame object it took at pointerdown, and applying a change replaces every object in `store.state`, so the rest of the gesture would be lost (review of row 9, finding 1).
   **A locked board** (`"lock": true`, `docs/proposals/board-lock.md`): draining rejects every queued change with `{op: -1, reason: "locked"}` and applies nothing. Locking drains, so a change still queued then is rejected too. A remote body that arrives locked rejects, the same way, the changes applied but not yet saved (`reapply`).
   The queue drains again whenever `maybeApplyPending` runs (focusout, drag end and the other existing triggers), when a gesture ends, and after each snapshot.
5. **Applying one change.**
   - Rejected by `applyChange`: write `rejectedBody`. Nothing else changes.
   - `ok` and `noop`: no board change. Acknowledge right away when nothing is unsaved or being written. Otherwise the next write to resolve acknowledges it: the write in flight if nothing was edited since it started, else the follow-up write. A noop never waits for a later user edit.
   - `ok`: `histCheckpoint()`, set `store.state` and `store.meta`, prune `selected`, `multi`, `hoverCard`, `hoverLink` and `selectedLane` of ids that no longer exist, `syncAll()`, `renderBoardUI()`, `histRemote()`, then `scheduleSave()`. The change is now one undo step. Unsaved local edits stay: the change is applied on top of the current state.
   - With a non-empty `note`, show the toast `Contributed: <note>` (text only, no Undo button) **(O)**.
6. **Remote whole bodies.** After `applyRemote` replaces the open board, every change applied in this session but not yet acknowledged is applied again on top, in order (idempotent). This keeps a parked or late remote body from undoing an agent change. A change that is now rejected is dropped silently from that list. While unacknowledged changes remain, a save follows, so they are acknowledged even when the remote body already contained them (its no-diff path).
7. **Acknowledging.** A change is acknowledged after a board write that **started after** it was applied resolves: then `set` the change document to `appliedBody(raw, now)`, and delete it `ACK_DELETE_MS` later. This holds even if the user has switched to another board by then. A failed write leaves the change unacknowledged; the existing save retry covers it. A failed `set` or delete is ignored: the next open handles it.
8. **One write at a time** per change document: the delete waits for the `set` to finish.
9. **Deleting the open board** also deletes the change documents its listener holds (best effort).

## 5. Tests

Unit (`tests/unit/changes/`): every op, valid and invalid; idempotency (applying twice gives the same board as once); all-or-nothing; `num`/`seq`; type-tag replacement; `editText` cases; ordering; `targetsOf`; size rejection; inputs not mutated (frozen inputs).

End-to-end (`tests/e2e/changes.spec.ts`, fake runtime, another viewer via `remoteSet('boards/<id>/changes/<cid>', body)`):

- a pending change applies, the board is saved with it, the change document becomes `applied`, then is deleted after 60 s (fake clock);
- a change with one bad op leaves the board unchanged and the document `rejected` with `error.op`;
- a change waits while the user types in that card's description and applies on blur on top of the typed text; a change to another card applies at once;
- an unsaved local edit on another card survives a change;
- a change present when the board opens applies;
- one undo reverts one change, and the undo is saved;
- view-only and local mode apply nothing;
- switching boards stops applying the old board's changes;
- a change to another card that arrives mid-drag waits for the drop, and the whole drag is saved;
- a change that lands while a board write is in flight is not `applied` until a write that started after it resolves;
- a noop change that lands while a write is in flight is acknowledged without any further user edit;
- a remote whole body without an unacknowledged change does not remove it from the screen or the saved board.

## 6. Docs

- `docs/board-format.md`: a new section "Changing a board that may be open (the change inbox)", written for an agent, with the op table, an example, how to check the outcome, and that whole-document writes are discouraged on an open board. It is embedded in the page, so keep it compact.
- `docs/claude-guide.md`: a feature-map row, a recipe, and a trap if any.
- `tests/build/check-dist.mjs`: `SIZE_BUDGET` 255,000; CLAUDE.md, Checks: the same figure.

## 7. Known limitation (closed by row 10: parked bodies are now merged)

A whole-board body from another tab that was parked before an agent change was saved (bug 50's path) is applied after that save. The change is already acknowledged by then, so it is not re-applied, and the parked body undoes it on screen and at the next save. It needs a second tab of the same board with an edit in flight; row 10 (merge parked remote bodies) closes it.
