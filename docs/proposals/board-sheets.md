# Proposal: board sheets

Status: **approved by the user 2026-12-28**: the breadcrumb and the screens, the saved format (section 3), decisions D1–D6 as recommended (section 5) and rows 27A–27C in `docs/workflow-map.md`. All three are built (`docs/board-format.md` §11, `docs/architecture/modules.md` §5.31, and §5.11 for the search).

Several boards can be grouped under one name and become the **sheets** of that board: "Auburn [visual]", "Auburn [architecture]" and "Suntorn" become the sheets Visual, Architecture and Suntorn of Auburn.

Mockups: the design canvas "TetherBoard board sheets" (https://claude.ai/artifact/U7hQgJNxFfk9G3SJnctEUH), page "Switcher at the top".

| Artboard | Shows |
|---|---|
| 1, 1 Dark, 1 Phone | The breadcrumb and the sheet menu |
| 2a–2c | Grouping boards that already exist |
| 3a, 3b | One sheet's menu; adding a sheet |
| 3c | Manage sheets |
| 3d, 3e | The board in the boards list; ungrouping |
| 4a, 4b | The lock on one sheet |
| 5 | Search across sheets |
| 6, 7 | Later ideas, not part of this proposal (section 7) |

The page "Earlier: tabs at the bottom" is the rejected alternative.

This is not `board-views.md`: views show the **same** cards arranged differently, sheets hold **different** cards. Neither needs the other.

## 1. Settled by the user (2026-12-28)

| Topic | Decision |
|---|---|
| Switching | The breadcrumb at the top, `Auburn / Architecture ▾`, not tabs |
| Where sheets come from | Boards exist first; the user then groups them under one name |
| The grouping | Holds no cards itself. It is only a name and its sheets |
| Lock | Edit/Read locks one sheet, never the whole board |
| Suntorn | A sheet of Auburn |

## 2. What the user sees

- **Breadcrumb.** The board name opens the boards list, the sheet name opens the sheet menu: every sheet with its card count and padlock, then Add a sheet and Manage sheets. An ungrouped board looks as it does today. On a phone only the sheet name shows, and the menu is headed with the board name.
- **Grouping.** An ungrouped board's row in the boards list gets "Group with other boards", also when it is locked. It opens a form: the board's name, the ungrouped boards with ticks, and a sheet name for each ticked one. "Group" needs a name and at least two ticks.
  - The suggested board name is the part before `[`, or else the row's own name.
  - The suggested sheet name is the part in brackets, capitalised, when the part before it is the board's name; or else the board's own name.
  - The open board stays open. "3 boards are now sheets of Auburn" offers Undo, which removes the grouping. Ctrl+Z never touches groupings.
- **Boards list.** A grouped board is a heading with its number of sheets, and a click folds it. It counts as one board and stands where its oldest sheet stood. Its menu has Rename, Add a sheet and Ungroup.
- **One sheet.** Rename, Move up, Move down, Lock this sheet, Take out of Auburn, Delete sheet; dragging reorders too. Delete asks first, as deleting a board does today.
- **Add a sheet.** A new empty one, or an ungrouped board.
- **Manage sheets.** Name, order, sheet names and ticks in one form, saved together. Unticking takes a sheet out; nothing in this form deletes cards.
- **Ungroup.** The sheets become separate boards again under their old names.
- **Lock.** The switch works as today, on the open sheet only. The words change to "Sheet locked" and "Lock this sheet" on a grouped board.
- **Search.** The open sheet's results come first, then the other sheets' cards under their sheet's name; Enter opens that sheet at that card. `#12`, `is:` filters and tags stay on the open sheet, since each sheet numbers its own cards. Cards of boards outside the group are not searched.
- **View only.** Switching, folding and search work; everything that changes a grouping is hidden.

## 3. Saved format (approved 2026-12-28)

**No board document changes.** Each sheet stays the board it is today, at `boards/<id>`, with its own name, lock, cards, numbering and size limit. A grouping is one new small document in a new collection, `groups/<id>`:

```json
{
  "name": "Auburn",
  "createdAt": 1798460000000,
  "sheets": [
    { "id": "<board id>", "name": "Visual" },
    { "id": "<board id>", "name": "Architecture" },
    { "id": "<board id>", "name": "Suntorn" }
  ]
}
```

| Field | Meaning |
|---|---|
| `name` | The board's name, at most 80 characters |
| `createdAt` | When it was grouped. Decides which grouping wins when two claim a board |
| `sheets` | The sheets in order: the id of a document in `boards`, and the sheet's name, at most 80 characters |

What follows from it:

- Grouping, renaming a sheet, reordering, taking out and ungrouping write only the `groups` document. A mistake there can lose a grouping, never a card.
- Boards keep their own names ("Auburn [visual]"), so ungrouping restores them, and a locked board can be grouped without being written.
- An older version of the app ignores `groups` and shows separate boards.
- Links to a board (`#b-<id>`), the change inbox (`boards/<id>/changes`), saved views and minimized frames work unchanged.

Outside Claude, groupings go under a new top-level key `groups` in `tether-boards-v2`, beside `boards`. The current version keeps top-level keys it doesn't know there, so going back to it loses nothing.

**Reading** never fails and never writes:

- An entry without a usable id is dropped. A repeated board keeps its first place.
- An entry whose board is missing is not shown, but stays saved: the board may not have arrived yet. The next change the user makes to the grouping leaves out boards that are gone.
- A board claimed by two groupings belongs to the older one (`createdAt`, then id).

**Writing** follows the boards' rules: one write at a time per document, only after the user's action, based on the newest version received. Two people changing one grouping at the same moment: the last one wins.

- Adding a new sheet writes the board first, then the grouping. Deleting one deletes the board first. Stopped halfway, either leaves a separate board or an entry that isn't shown.
- A board never saved so far is saved before it is grouped.
- Taking out or deleting the last sheet deletes the grouping.

Groupings can be changed once the store has confirmed both them and the board list, or a board still to arrive would count as gone; a cached copy is only shown. If `groups` can't be read, boards show as separate, the grouping controls stay off, and boards keep saving. It must not trigger the switch to local storage that a failing `boards` subscription does.

**Export file.** An optional `groups` array, each entry the document plus its `id`; `format` stays `1`, and older versions ignore it. Import maps sheet ids to the ids the imported boards got, leaves out boards that weren't imported, and adds " (imported)" to a taken name. It never changes an existing grouping: each imported one gets a new id.

**Per browser.** One new key, `tether-group-fold`, lists the groupings folded in the boards list.

**Checked on 2026-12-28:** the live artifact declares `db` without access rules, so the new collection needs no change to its capabilities.

## 4. Code

- `src/schema/`: the types, a `cleanGroup()` and the collection name.
- `src/groups/` (new, pure): which board belongs where, list order, suggested names, and each change as a function from one grouping to the next.
- `src/store/`: the groupings, beside `boards`.
- `src/features/persistence/`: the second subscription, local storage, writing a grouping.
- `src/features/sheets/` (new): breadcrumb, sheet menu, grouping and managing forms. `features/boards/` draws the grouped rows. Deleting the open sheet opens the next sheet of the same board.
- `src/features/io/`: export and import. `src/search/`: the other sheets.
- `docs/board-format.md`, the schema and `docs/claude-guide.md`.

Tests that must exist: no grouping action writes a `boards` document (byte for byte); group then ungroup leaves every board as it was; an old export and an old local store load unchanged; a failing `groups` subscription leaves saving boards alone; the lock of one sheet leaves the others editable.

Known bugs nearby: 14 and 47 (a board delete that fails) now also apply to Delete sheet. They stay separate fixes; the grouping must keep its entry when the delete fails.

## 5. Decisions (agreed 2026-12-28)

| # | Question | Decision |
|---|---|---|
| D1 | The saved format in section 3 | A separate `groups` document, so no saved board is rewritten |
| D2 | Can a board be a sheet of two boards? | No. It keeps "which board am I in" and ungrouping simple |
| D3 | Can a locked sheet be renamed or deleted? | No, as for a locked board today. It can be grouped, reordered and taken out, which change nothing in it |
| D4 | Delete a board with all its sheets at once? | Not offered. Ungroup, or delete sheets one by one |
| D5 | May Claude change groupings? | It reads them, and changes them only when the user asks |
| D6 | A new empty sheet's own board name | The same as its sheet name. That is its name after ungrouping |

## 6. Build order

| Row | What | Workflow |
|---|---|---|
| 27A | Saving format, reading and writing groupings, local storage, export and import, docs and schema. Nothing visible yet | Medium |
| 27B | Breadcrumb, boards list, grouping, managing, ungrouping, lock wording, saving a never-saved board before it is grouped; design pass against 1–4b | Medium |
| 27C | Search across sheets; design pass against 5 | Light |

Each row starts after the one before it merges. Dark and phone are drawn only for the breadcrumb and its menu; 27B shows the user the other forms in dark and on a phone in its design pass.

## 7. Later, not proposed now

- All sheets at a glance (artboard 6).
- A link from a card to a card on another sheet (artboard 7). This would change the format of links and has its own proposal, not approved yet: `links-between-sheets.md`.
- Moving cards between sheets.
