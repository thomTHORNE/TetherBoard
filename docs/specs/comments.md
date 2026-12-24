# Spec: card comments, format and saving (workflow-map row 24A)

Approved by the user on 2026-12-24: the format in section 1 and the behaviour in `docs/proposals/card-comments.md`. This file is the contract between the test writers, the developer, the doc-writer and the reviewer. Decisions marked **(O)** were made by the orchestrator where the proposal was silent; the user may revisit them.

Row 24A shows nothing new except the notice in section 6. The tab, the popover and the sidebar are rows 24B and 24C.

## 1. Format: `src/schema/types.ts`, `clean.ts`, `constants.ts`, `keys.ts`

```ts
export interface Comment { id: string; by: 'author' | 'contributor'; at: number; text: string }   // key order id, by, at, text
// Card, right after `tags`:  comments?: Comment[];  commentsResolved?: true;
export const COMMENT_MAX = 4000;                     // constants.ts, UTF-16 units
export const SEEN_KEY = 'tether-seen-v1-';           // keys.ts, prefix + board id (used from row 24B)
```

`clean()` on a card:

1. `comments` that is not an array counts as empty. For each item, in order:
   - no string `id`: dropped;
   - `text` not a string: dropped. Otherwise cut to `COMMENT_MAX` first, then dropped if what is left is blank after `trim()`, else kept as it is (not trimmed). The functions of section 2 judge blank text the same way, after the cut;
   - an id already **kept** on this card: dropped (the first valid one stays). The same id on two cards is fine;
   - `by`: `'author'` only if exactly that, else `'contributor'`;
   - `at`: a finite number above 0, rounded; anything else is `0`;
   - unknown keys are dropped.
2. The order is kept, not sorted.
3. `comments` is written only when at least one is left; `commentsResolved: true` only when it is exactly `true` and there are comments. Both sit right after `tags`, before `w`, in that order.
4. A card without these keys cleans to exactly the same text as before, and `clean(clean(x))` gives the same comments text as `clean(x)`. The source is never mutated (it may be frozen).

## 2. Pure module: `src/comments/comments.ts` (new, no DOM, no state)

Functions that change a card mutate the card passed in, as `setCardStatus` does. A card never ends up with an empty `comments` or a `commentsResolved` without comments: the keys are deleted. A new key may land anywhere; `clean()` puts it in place.

```ts
export function addComment(card: Card, c: { id: string; by: Comment['by']; text: string }, now: number): boolean;
export function editComment(card: Card, id: string, text: string): boolean;
export function deleteComment(card: Card, id: string): boolean;
export function resolveComments(card: Card): boolean;
export function reopenComments(card: Card): boolean;
export function isWaiting(card: Card): boolean;
export function openConversations(cards: readonly Card[]): Card[];
export type Seen = Record<string, string>;                       // comment id → textHash of its text
export function textHash(text: string): string;
export function newComments(card: Card, seen: Seen): Comment[];
export function seenOf(card: Card): Seen;
export function agentMessage(board: { id: string; name: string }, card: Pick<Card, 'num' | 'title'>): string;
export interface LostComments { card: string; comments: Comment[]; resolved: boolean }
export function lostComments(before: readonly Card[], after: readonly Card[]): LostComments[];
export function restoreComments(cards: readonly Card[], lost: readonly LostComments[]): boolean;
export function withoutComments(board: Board): Board;
export function keepComments(board: Board, current: readonly Card[]): Board;
```

- Every function returning `boolean` says whether it changed the card.
- `addComment`: false for blank text or an id already on the card. Text is cut to `COMMENT_MAX`. `at` is `max(now, at of the card's last comment)`. Appends, and removes `commentsResolved` (a new comment reopens).
- `editComment`: false for blank text, no such comment, or the same text (after the cut). Changes only `text`: not `at`, not the order, not `commentsResolved`.
- `deleteComment`: false for no such comment. Leaves `commentsResolved` unless it was the last comment.
- `resolveComments`: false without comments or when resolved already. `reopenComments`: false when not resolved.
- `isWaiting`: there are comments, they are not resolved, and the last is by the Author.
- `openConversations`: cards with comments that are not resolved, latest last-comment `at` first; ties keep the order given.
- `textHash`: short (at most 8 characters), the same for the same text, no dependency, no crypto.
- `newComments`: the Contributor comments whose id is missing from `seen` or whose hash differs, in order. `seen` can come from storage: ids like `__proto__` or `constructor` must not count as seen (`Object.hasOwn`). `seenOf`: every Contributor comment of the card, as that record; it must hold such ids as own keys too.
- `agentMessage`: exactly `On my TetherBoard board "{name}" (boards/{id}), read the comments on card #{num} "{title}" and reply there as a comment. Don't change the card itself.` A blank title gives `card #{num} and reply there…` without quotes **(O)**.
- `lostComments`: for each card id that is in both lists, the comments whose id is in `before` and not in `after`; cards that lost none are left out. `resolved`: whether the card in `before` was resolved. A card missing from `after` is not reported (it was deleted, and undo covers that).
- `restoreComments`: puts the lost comments back on the cards that still exist, skipping ids already there, then sorts that card's comments by `at` (stable, those present first). `commentsResolved` comes back only if the card had no comments left and `resolved` was true.
- `withoutComments`: a copy whose cards lack both keys. `keepComments`: a copy of `board` in which every card whose id is in `current` has exactly `current`'s two keys (both gone if `current` has none), and every other card keeps its own. Neither mutates its inputs. Cards that share an id are matched in turn, the first with the first (review of row 24A, finding 2).

## 3. Change inbox: `src/changes/changes.ts`

| op | Fields | Effect | Repeat / missing |
|---|---|---|---|
| `addComment` | `card`; `comment`: object with string `id` and string `text` | `addComment` with `by: 'contributor'`, whatever the op says about `by` or `at`. `now` is the change's own `at` (`Date.parse`), at most the current time; unreadable gives the current time | id on the card: no-op (nothing changes, not reopened either). Missing card: reject `no such card` |
| `editComment` | `card`; `id`; `text` string | Changes the text of a Contributor comment | the same text: no-op. Missing card: `no such card`. Missing comment: `no such comment`. An Author comment: `not yours`, whatever the text |

- Checked while parsing: a missing or wrong field is `bad field: <name>`; blank text is `bad field: text`; text over `COMMENT_MAX` is `comment too long` (never cut silently, so the agent can shorten it) **(O)**.
- `addCard`: `comments` and `commentsResolved` in the card are ignored, so an agent can't write as the Author. A card the same change removed earlier keeps its conversation when it is added again under the same id: the change is one undo step in which the card never went away, so undo could not bring it back (review of row 24A, finding 1).
- `patchCard` already rejects both keys (`field not allowed: …`). There is no op to delete, resolve or reopen: `bad op`.
- `targetsOf`: both ops touch their card, so they wait while the user holds it.
- `applyChange` gets an optional fourth argument `now: number = Date.now()`. `reapply` stays idempotent: the id exists.

## 4. Merge: `src/sync/merge.ts`

1. A card's `comments` merge as a keyed list (merge.md, rule 3), then sort by `at`, stable. An empty result leaves the key out.
2. `commentsResolved` by `pick`. Then, if the result is resolved, it stays so only if at least one side that is resolved already holds every comment in the result, by id (an edited text doesn't reopen). Otherwise the key is left out: someone commented without knowing it was resolved, and a new comment reopens **(O)**.
3. Cards without comments merge exactly as before.

## 5. Undo: `src/history/history.ts`, `features/history`

1. `commit(h, cur)`: when `cur` and `h.snap` are the same board apart from comments, only `h.snap` becomes `cur`: no undo step, and redo stays. Compare the raw strings first; parse only when they differ. Text that isn't a board (existing tests use some) must not throw and pushes as before.
2. `histApply`: the snapshot is applied through `keepComments(snapshot, store.state.cards)` and then `clean()`. So undo and redo never change the comments of a card that exists now, and a card that comes back has the comments its snapshot holds.
3. A comment written and the card deleted within the same 500 ms would lose the comment on undo. So whoever changes comments calls `histCheckpoint()` right after the change (section 6 here; the popover in row 24B).
4. No change to the stack's cap, the timer, or `snapState` (snapshots keep holding the comments).

## 6. Comments lost to a whole-board write: `src/features/comments/removed.ts` (new) and `features/persistence`

An agent or an older tab can write the board without its comments, and Ctrl+Z does not bring them back.

1. `applyRemote` and `maybeApplyPending` keep the cards shown before, and after `settle()` (so re-applied agent comments are back) call `noticeRemoved(before)`.
2. It takes `lostComments(before, store.state.cards)`. When there are any and `canEdit()`: the toast `1 comment removed` / `3 comments removed` (`plural`), with Undo. On a locked or view-only board: nothing, as nothing could be put back **(O)**. A later notice replaces an earlier one.
3. Undo runs only if the toast showing is this notice (compare its text, as `restoreDeleted` in `lanes-ui.ts`), the same board is open, and `canEdit()`. It calls `restoreComments`, hides the toast, then `scheduleSave()` and `histCheckpoint()`. It adds no undo step.
4. `#toast-undo` is shared: showing the notice sets `store.tidyUndo = null`, so the click doesn't also undo a tidy.
5. `initComments()` registers the listener, called from `main.ts` after `initLanes`'s neighbours; listener order doesn't matter.

## 7. Everything else

Import and export need no change (both go through `clean()`). Search, filters, tidy, the contributed mark and `num` ignore comments.

## 8. Tests

Unit: every rule in sections 1–5 (`tests/unit/schema/comments.test.ts`, `tests/unit/comments/`, `tests/unit/changes/comments.test.ts`, `tests/unit/sync/merge-comments.test.ts`, `tests/unit/history/comments.test.ts`). No existing snapshot changes.

End-to-end (`tests/e2e/comments.spec.ts`, fake runtime), reading the saved document since nothing is drawn yet:

- a board with comments loads, an edit to the card saves, and the comments are unchanged in the document;
- a change with `addComment` saves a Contributor comment on a card, is marked applied, adds no undo step, and Ctrl+Z after it undoes the user's earlier edit and keeps the comment;
- delete a card with comments, Ctrl+Z: it is back with them; redo and undo again, the same;
- a remote body without the comments while idle: the notice, Undo puts them back in the document, and a second click or another board changes nothing; the same for a body parked while typing;
- after that Undo, the card deleted at once and Ctrl+Z: it is back with its comments;
- a remote body that deletes the whole card: no notice;
- a locked board: `addComment` is rejected with `locked`, and a remote body without comments shows no notice;
- `editComment` on an Author comment is rejected with `not yours`, and the document is unchanged;
- export and import keep the comments.

## 9. Docs

`docs/board-format.md` (card table, a Comment section, the two ops, whole-document rules, section 8), the schema generator, `docs/claude-guide.md` (feature row, how an agent reads and answers comments), `docs/specs/changes.md` and `merge.md` (pointers here), `docs/architecture/modules.md`, and `tether-seen-v1-*` in `CLAUDE.md`.
