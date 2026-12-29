# Spec: change files, import (workflow-map row 29A)

Approved by the user on 2026-12-29: the file format, the preview, the screens (canvas "TetherBoard change files", artboards 1–3c) and the "changed since the export" warning. Reasons: `docs/proposals/change-files.md`. This file is the contract between the test writers, the developer and the reviewer. Points marked **(O)** were decided by the orchestrator where the proposal was silent; the user may revisit them.

Saved board documents do **not** change, nor does the change inbox (`docs/specs/changes.md`): same ops, same checks, same limit of 50 there.

Row 29B (the exports) is not part of this: no export button, no agent export. 29A only provides `boardStamp`, which 29B will write as `base`.

## 1. The file

```json
{ "app": "tether-board", "kind": "changes", "v": 1, "board": "<board id>", "base": "<stamp>",
  "at": "2026-12-29T10:00:00Z", "note": "Close the login work", "ops": [ … ] }
```

| Field | Rule | When it is wrong |
|---|---|---|
| `kind` | `"changes"` makes a record a change file, whatever its other fields **(O)**. Checked before `boards` | anything else: today's import, unchanged |
| `board` | non-empty string | op -1, `bad field: board` |
| `v`, `note`, `ops` | as in the inbox, but up to 500 ops | as in the inbox |
| `at` | optional; absent: the time of import as an ISO string. Present but not a string | op -1, `bad field: at` |
| `base` | optional; not a non-empty string: treated as absent | ignored |
| `app` and anything else | ignored **(O)** | — |

`board` is checked first, then the rest in `parseChange`'s order.

## 2. Pure modules (no DOM, no module state, inputs never mutated)

`src/changes/changes.ts`: `parseChange(id, data, maxOps = MAX_OPS)`. Nothing else changes there.

`src/changes/change-file.ts`:

```ts
export const MAX_FILE_OPS = 500;
export interface ChangeFile { board: string; base: string | null; change: Change }  // change.id is ''
export function isChangeFile(v: unknown): boolean;
export function parseChangeFile(v: unknown, now: number):
  | { ok: true; file: ChangeFile }
  | { ok: false; board: string | null; error: ChangeError };   // board: the id, when it is usable
export function boardStamp(board: Board): string;
/** What an op is called in the rejection: see the table below. */
export function opLabel(op: unknown): string;
/** The reason in words for the user. */
export function reasonText(error: ChangeError, op: unknown): string;
/** The text Copy report copies. `ops` is the file's raw `ops`. */
export function rejectReport(board: { id: string | null; name: string | null }, error: ChangeError, ops: unknown): string;
```

**`boardStamp`**: a short string of lower-case letters and digits. Equal for boards with equal content, however they were loaded (stable through `clean()` and a JSON round trip); different when any of these differs: a card's id, number, title, desc, status, tags, comments, resolved flag, image, pins, `x y w h`; a link's `id a b dir label am bm`; a frame's `id title status cards`; lanes and `laneDir`; the order of any list. It ignores `seq`, frame boxes (`x y w h`) and link sides (`as bs`), because the app rewrites those itself when it draws **(O)**. The board's name and lock are not in it.

**`opLabel`**: addCard "add card", patchCard "change card", setStatus "set status", editText "edit title" or "edit description" by `field`, addTag "add tag", removeTag "remove tag", removeCard "remove card", addComment "add comment", editComment "edit comment", addLink "add link", patchLink "change link", removeLink "remove link", addFrame "add frame", patchFrame "change frame", removeFrame "remove frame", frameCards "change the cards in a frame", addLane "add lane", patchLane "change lane", removeLane "remove lane", renameBoard "rename board". Anything else: "unknown operation".

**`reasonText`**:

| `error.reason` | Text |
|---|---|
| `text not found` | The text to replace isn’t on the card: “`old`” |
| `text occurs N times` | The text to replace is on the card N times: “`old`” |
| `no such card` | There is no such card on it. |
| `no such link`, `no such frame`, `no such lane`, `no such comment` | There is no such link on it. (frame, lane, comment) |
| `bad link ends` | A link needs two different cards that are on it. |
| `not yours` | An agent can’t edit your comments. |
| `lane not kept` | The lane has no title or no valid place. |
| `comment too long` | The comment is too long. |
| `board too large` | It would be too large to save. |
| `bad value` (op -1, the app's: applying the ops threw) | It has a value the app can’t read. |
| `unsupported version` | The file is in a version this app doesn’t know. |
| `bad op` | The app doesn’t know this operation. |
| `bad field: X` | “X” is missing or not valid. |
| `field not allowed: X` | “X” can’t be changed this way. |
| anything else | the reason itself |

`old` is cut to 120 characters, with `…` when it was longer.

**`rejectReport`**, lines joined with `\n`:

```
TetherBoard did not apply the change file. Nothing was changed.
Board: Architecture (b1)
Operation 4 of 6 (ops[3]): text not found
{"op":"editText",…}
No operation of the file was applied. Fix this one and send the whole file again.
```

Line 2: the name, then the id in brackets; only the id when the name is null; left out when the id is null. For op -1, line 3 is `The file: <reason>`, line 4 is left out and line 5 is `Fix this and send the whole file again.` Line 4 is the op's JSON on one line, cut to 2,000 characters.

`src/changes/diff.ts`:

```ts
export type DiffLine = { text: string } | { label: string; old: string; new: string };
export interface DiffRow { num?: number; title: string; lines: DiffLine[] }
export interface BoardDiff {
  added: DiffRow[]; changed: DiffRow[]; removed: DiffRow[];
  /** What undo does not take back. */
  kept: { comments: number; name: boolean };
  /** Undo takes back at least one thing. */
  undoable: boolean;
}
export function diffBoards(before: Board, after: Board, names: { before: string; after: string }): BoardDiff;
export function diffCount(d: BoardDiff): number;   // rows in all three lists
```

Rows come in this order in each list: board name (changed only), cards, links, frames, lanes, each in board order (`after` for added and changed, `before` for removed). Things are matched by id.

A card is **named** `#12 Login flow`, or just its title when it is new in `after`; a blank title is `Untitled card`. Blank frame: `Untitled frame`. Titles are trimmed for display.

| Row | `num` | `title` | `lines`, in this order, only those that apply |
|---|---|---|---|
| Card added | – | its title | `New card`, or `New card in the frame Security`; `{label:'Description'}` with an empty `old` and the whole text as `new`, unless it is blank; one `Comment: “…”` per comment |
| Card changed | its number | its title in `after` | `{label:'Title'}` diff; `{label:'Description'}` diff; `Status: Active → Done`; `Tag added: x` each; `Tag removed: x` each; `Frame: none → Security`; `Moved`; `Resized`; `Picture removed` (`changed`, `added`); `Image notes removed` (`changed`); `Number: #14 → #54`; `New comment: “…”` each; `{label:'Comment'}` diff for each edited one; `Conversation reopened`; if it differs and no line says how: `Changed` |
| Card removed | its number | its title | `Its link goes too` or `Its 2 links go too` (links of it in `before` that are gone in `after`); `Its comment goes too` or `Its 3 comments go too` |
| Link added, removed | – | `Link` | `A → B` (`dir` both: `↔`, none: `–`), then ` · “label”` when it has one |
| Link changed | – | `Link` | the line above, as in `after`; `Label: “a” → “b”` (`none` when absent); `Direction changed`; `Attachment changed` (`as bs am bm`) |
| Frame added | – | `Frame “Security”` | `New frame` |
| Frame changed | – | `Frame “Security”` (`after`) | `Name: a → b`; `Status: Active → Done`; `Moved`; `Resized` |
| Frame removed | – | `Frame “Security”` | `Its cards stay` when it had any that remain |
| Lane added, removed | – | `Lane “Now”` | none |
| Lane changed | – | `Lane “Now”` (`after`) | `Name: a → b`; `Moved` |
| Board renamed | – | `Board name` | `a → b` |

- A tag counts as added or removed by id; a tag with the same id and another label is both.
- A card's frame is the first frame that lists it. A frame whose only difference is its cards has no row of its own: the cards say it. A card that is in no frame because its frame was removed gets no line for that.
- A link that went because one of its cards went has no row of its own.
- In a changed link, cards are named as in `after`; in a removed one, as in `before`.
- A `{label, old, new}` line holds only the lines of text that differ: the common first and last lines are left out, and so may either side be `''`.
- `kept.comments`: comments added or edited on cards that are in `before`. `kept.name`: the name changed. `undoable`: any row, or any line, other than those and `Conversation reopened`, since undo leaves the resolved mark alone too.
- Settled after the unit tests: a card in a blank frame is `New card in the frame Untitled frame`; an absent label is `none` without quotes; a link removed by an op along with its card has no row of its own either; duplicate ids compare like with like, so a board never differs from itself.
- A new card's description was added at the user's request (2026-12-29): the mockup shows none.
- Pictures, image notes and numbers can differ only when a file removes a card and adds it again under its id. Added after the review, so the preview never hides such a loss.
- Differences only in `seq` or the order of a list give no row.

## 3. The app: `src/features/change-file/` (new)

`features/io` recognises the file (after its size and JSON checks) and hands it over; everything else of the import stays as it is, and `#io-msg` is not touched. View-only viewers have no import, as today.

The review takes the boards list's place in `#board-panel`, as the group form does: `#board-panel[data-form="changes"]`, opened if it was closed. Its content is `#change-review`, hidden otherwise. `#board-title` and `#board-count` hold the two header texts. Every text from the file or a board is set with `textContent`.

"Sheet" and "board": a board in a shown grouping is a **sheet** and is called by its sheet name; any other is a **board**, called by its own name (the open one by `store.meta.name`). The texts below say “sheet”; for a board every one of them says “board” instead. A sheet of another grouping than the open board's is called `Visual in Auburn` **(O)**.

Which screen, first match wins (`data-state` on `#change-review`):

| `data-state` | When | Header, right side | Content | Buttons |
|---|---|---|---|---|
| `rejected` | the file doesn't parse | `Import a change file` (`Changes for X` if the board is known), empty | see below | Close, Copy report |
| `missing` | no such board | `Import a change file` | `This change file is for a board that isn’t here.` Foot: `Nothing was changed.` | Close |
| `other` | another board is open, or none | `Import a change file` | `This change file is for the sheet Visual. You have Architecture open.` (`board` for a board; names bold; the second sentence only when one is open). Foot: `You see the changes before anything is applied.` | Cancel, `Open Visual` |
| `locked` | the board is locked | `Changes for X` | `Architecture is locked for everyone. Switch it to Edit, then import the file again.` (first sentence bold). Foot: `Nothing was changed.` | Close |
| `rejected` | an op doesn't fit | `Changes for X`, `6 changes` (the number of ops) | see below | Close, Copy report |
| `nothing` | no-op, or no rows | `Changes for X` | `Everything in this file is already on the sheet.` Foot: `Nothing to change.` | Close |
| `preview` | otherwise | `Changes for X`, `2 added · 3 changed · 1 removed` (zero parts left out) | see below | Cancel, `Apply 6 changes` / `Apply 1 change` (`diffCount`) |

**Rejected**: box `Nothing was changed.` (bold) then, for an op: `One of the 6 changes doesn’t fit this sheet, so none was applied.`, or with one op `The change doesn’t fit this sheet, so it wasn’t applied.`; for op -1: `This file can’t be used.` Then for an op a row: the card the op names (`#14 Session storage`) if it is on the board, else the label with a capital; under it `Change 4 of 6, edit description` and the reason. For op -1 only the reason. Foot: `Paste the report to the agent to get a corrected file.` Copy report uses `copyText`; the button then says `Copied` or `Couldn’t copy`.

**Preview**: the note box `Note from the agent: <note>` when there is a note; the warning `This sheet changed after it was exported for the agent. Check the old text below before you apply.` when `base` is given and differs from `boardStamp` of the open board; then the headings `Added`, `Changed`, `Removed` with their counts, each only when it has rows. For a renamed board that is a sheet, the row gets one more line: `The sheet keeps its own name.` Foot: `Undo takes it all back.`; with kept things `Undo takes it all back, except the comment.` / `the comments` / `the name` / `the comment and the name`; when nothing is undoable `Undo doesn’t take this back.`

**Markup** (class names the tests use): `.chg-note`, `.chg-warn`, `.chg-box`, `.chg-head`, `.chg-row[data-kind="added|changed|removed"]` with `.chg-title`, `.chg-num`, `.chg-line`, `.chg-old`, `.chg-new`, `.chg-reason`; `#change-ok` is the blue button (`Apply…`, `Open…`, `Copy report`), `#change-cancel` the other.

Settled after the app tests: the number follows the count (`1 change`, `Applied 1 change`); a screen with one button has no `#change-ok` in view; `.chg-warn` for a changed board shows on whatever screen Apply then finds; a change that arrives from elsewhere also counts as "changed since" for the toast's Undo; `.chg-num` reads `#12`.

**Behaviour**

1. Nothing is written, and the board in the store does not change, before Apply.
2. **Apply** runs everything again on the board as it is then. When the screen or its rows would now differ from what was shown, the new screen is shown instead, with `The board changed while you were looking. Check again.` in `.chg-warn`, and nothing is applied. Otherwise the result replaces the open board exactly as an inbox change does (history checkpoint, state and name, prune, redraw, history step, save): share that code with `src/features/changes/changes.ts`, don't copy it. Then the panel closes and the toast says `Applied 6 changes`, with Undo when `undoable`.
3. It is one undo step. The toast's Undo does one `undo()`, only while this toast shows, the same board is open and nothing was changed since; if something was, it changes nothing and says `The board changed since. Undo with Ctrl+Z.` It must not trigger, or be triggered by, the other features that share `#toast-undo`.
4. **Open Visual** opens that board and shows the file's screen for it.
5. Cancel and Close go back to the boards list. Closing the panel in any way, or opening it again, drops the file. The same file can be chosen again at once.
6. Another board opened while the review shows: Apply shows `other`.
7. While the review shows, a redraw of the boards list (a db snapshot, a save) must not replace or disturb it.
8. The focus goes to Cancel or Close, never to Apply **(O)**.
9. It works the same in db mode and on `localStorage`, and writes nothing to `boards/<id>/changes`.

**Look**: the mockups' values (sizes, spacing, colours, light and dark), through the theme's tokens. Width 440 px for `preview` and `rejected`, else 400 px, at most the window less 20 px; the rows scroll, the header, boxes and foot stay.
