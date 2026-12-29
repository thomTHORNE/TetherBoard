# Proposal: change files

Status: **approved by the user 2026-12-29**: the approach, the file format, the mockups, decisions D1 and D2, and rows 29A and 29B. Contract for 29A: `docs/specs/change-files.md`.

An AI agent that can't write to the db updates one board through a file. The user exports a board or sheet for the agent, the agent answers with a change file, and the user imports it into that same board. Today's import can only add boards.

Mockups: the design canvas "TetherBoard change files" (https://claude.ai/artifact/31ygdzDPj9sVreS8kPNTM6).

| Artboard | Shows | Row |
|---|---|---|
| 1, 1 Dark, 1 Phone | The preview before applying | 29A |
| 1b | The sheet changed since the export | 29A |
| 2 | After applying | 29A |
| 3a–3c | A file for another sheet; a change that doesn't fit; a locked sheet | 29A |
| 4, 4b | Exporting one board or sheet | 29B |

## 1. The change file

```json
{ "app": "tether-board", "kind": "changes", "v": 1,
  "board": "<board id>", "base": "<copied from the export>",
  "at": "2026-12-29T10:00:00Z", "note": "Close the login work",
  "ops": [ { "op": "setStatus", "id": "wk9b3d1e03", "status": "done" } ] }
```

- `ops` are the operations of the change inbox (`docs/board-format.md` §7a) with the same checks, all or nothing. A file may hold 500; the inbox keeps its limit of 50.
- `board` names exactly one board. A sheet is a board of its own.
- `at`, `note` and `base` are optional. A missing `at` counts as the time of import.
- Board documents don't change. An older app answers such a file with "No Tether boards found in that file."

## 2. Importing it (29A)

- The existing **Import file** button takes both kinds of file and tells them apart by `kind`.
- A preview always comes first: cards, links, frames and lanes added, changed and removed, with old and new values. It is computed by applying the ops to a copy, so it shows what will happen, not what the file claims. File text is shown with `textContent`.
- **Apply** runs the ops again on the board as it is then. If the result is no longer what the preview showed, the preview is refreshed and the user applies again.
- It is one undo step. Comments stay on undo, as today, and the preview says so when the file has any.
- It is saved like the user's own edit, not through `boards/<id>/changes`, so it also works on `localStorage`.
- Another board is open: offer to open the right one, then preview. A board that isn't there: say so.
- A locked or view-only board refuses the file.
- An op that doesn't fit: nothing changes, and **Copy report** gives the agent the op's number, the op and the reason.
- A file whose changes are all in the board already: "Nothing to change".

## 3. Exporting one board (29B)

- **Export for an agent**: the open board's id, name and body, `base`, and instructions with the operations and an example. Image cards stay in it without picture data. Importing it back by mistake gives a message that says what it is.
- **Export with pictures**: today's export file with one board in it. Importing it makes a separate board, as today.

## 4. Changed since the export

`base` is a short fingerprint of the board, made at export. The agent copies it into its file. If the board differs at import, the preview says so (1b), but doesn't refuse: `editText` checks the old text itself, while `patchCard` overwrites. Importing the same file twice gives the same warning. Without `base` there is no warning.

A board keeps its id when it is grouped, moved to another grouping or taken out, so a file made before still finds it, without a warning. A sheet has two names; `renameBoard` changes only the board's own, and both the preview and the agent's instructions say so.

## 5. Code

- `src/changes/` (pure): read the file, compare two boards for the preview, write the report. `applyChange` is reused; `parseChange` gets the limit as a parameter.
- `src/features/io/`: tells the files apart; the single-board exports. The preview gets a module of its own.
- `docs/board-format.md`, `docs/claude-guide.md`.

Tests that must exist: cancelling leaves the board byte for byte as it was; a failing op changes nothing; no other board is written; one undo restores the board; a locked board is unchanged; text from the file is never markup; old export files import as before.

## 6. Decisions (agreed 2026-12-29)

| # | Question | Decision |
|---|---|---|
| D1 | The optional field `base` and its warning (section 4). It came up after the format was agreed | Yes |
| D2 | The screens | As drawn |

## 7. Not included

Adding pictures through a file, several boards in one file, and picking single changes in the preview.
