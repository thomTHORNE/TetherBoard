# TetherBoard: guide for Claude Code

Read this first: every feature, where its state lives, its code and tests. Rules: `CLAUDE.md`. Data contract (fields, `clean()`, safe writes): `docs/board-format.md` ("format" below), never repeated here.

## 1. Orientation

- Infinite-canvas board (cards, links, frames, lanes, image pins, tags, many boards), shipped as one file `dist/index.html` and run as a Claude artifact.
- Platform access only through `window.claude.use(name)`: `db`, `assets`, `downloads`, `desktop` (`docs/runtime/`).
- Boards live in db collection `boards`, one document at `boards/<id>`; without the db in `localStorage` `tether-boards-v2` (old `tether-board-v1` is migrated once).
- The built page embeds this guide (`#claude-guide`) and the data contract (`#claude-board-format`) as inert `text/markdown` blocks after `<title>`, both stamped `data-commit` with the commit built. With only the page (no repo), read the second block for the format, and ignore code paths.
- Pure logic in `src/<area>/`, shared state only in `src/store/`, DOM in `src/features/<feature>/`. Module notes: `docs/architecture/modules.md` (one section at a time).

## 2. Feature map

State: `board` is saved in the board document and shared with every viewer; `localStorage` and `memory` are this viewer's only. Paths under `src/`; tests are `tests/e2e/<name>.spec.ts` and `tests/unit/<name>/`.

| Feature | What the user sees and does | State | Shared | Code | Tests | Docs |
|---|---|---|---|---|---|---|
| Boards panel | `#board-btn`: create, rename, delete, switch; the last board reopens | board (the doc); localStorage `tether-last-board` | doc only | `features/boards` | e2e boards | format §2 |
| Board sheets (groupings) | Boards grouped under one name, each staying a board of its own. Breadcrumb `#sheet-crumb` (board / sheet), sheet menu `#sheet-menu` (switch, reorder, rename, lock, take out, delete, add); in the boards list a grouping is one foldable heading, and "Group with other boards" and Manage sheets open `#group-form`. The lock is per sheet. Only Delete sheet removes cards. Change groupings only when the user asks | db `groups/<id>`; `groups` in localStorage `tether-boards-v2`; folded headings: localStorage `tether-group-fold` | yes (folds: no) | `groups`, `schema/group.ts`, `features/sheets`, `features/persistence/groups.ts` (`changeGroup`), `features/io` | e2e sheets, groups; unit groups | format §11, modules §5.31, `docs/proposals/board-sheets.md` |
| Canvas | Pan, wheel or pinch zoom, Space then 0 (`#zoom-fit`) fits; view kept per board | localStorage `tether-view-v2-<id>` | no | `features/canvas`, `geometry` | e2e view; unit geometry | modules §5.3 |
| Cards | Title, description, resize, delete; `num`; the number's menu has Copy reference (`#n`, `#n.p` for a pin); `#n` + Enter in the filter jumps | board `cards`, `num`, `seq` | yes | `features/cards` | e2e cards | format §5, §7 |
| Duplicate cards | D, the number menu's Duplicate (that card), or the action list: copies 24 px right and down, on top, selected, in the same frame; links between copied cards come along. A copy keeps everything but id, `num` and comments (`contributed` too) and shares the stored picture | board `cards`, `links`, frame `cards` | yes | `duplicate`, `features/duplicate` | e2e duplicate; unit duplicate | `docs/proposals/duplicate-and-copy-image.md` |
| Markdown descriptions | Formatted view, click to edit at that place; wide tables and code blocks (`.md-wide`) scroll sideways by wheel or touch, links to files show their label only; Ctrl/Cmd+B/I/E/K; Enter continues lists; Tab/Shift+Tab nest; checklist boxes toggle | board `desc` (plain text) | yes | `markdown`, `features/cards/markdown-view.ts` | e2e markdown; unit markdown | format §5 |
| Card status | Focus, Active, Done, Dropped: number menu `#status-menu`, keys 1–4, checkbox. Precedence dropped > done > focus > active | board `done`, `status` | yes | `status`, `features/status/status-ui.ts` | e2e status; unit status | `docs/specs/status.md` |
| Tags and types | First tag is the type (colour stripe); `.tag-add`; `#tag-pop` edits label, colour, prop | board `tags` | yes | `features/tags`, `schema/tags.ts` | e2e tags | format §5 |
| Links | Drag from `.anchor` or a pin; dropped in empty space, a search for the card to link to, on this board or another, opens there; reverse, style, label; the sidebar (S) lists a card's links and flies along them | board `links` (`am`, `bm` pins) | yes | `features/links`, `graph` | e2e links; unit graph | format §6 |
| Links between boards | A card linked to a card on another board. A pin on the card's bottom edge names the linked card (several: the first and a count), pointing at it previews label, board and number, and a click opens the panel: go to the card (then **Back to**), make a link with the search field, label, reverse, arrow style, delete, open in the sidebar. Own Undo in the message, not Ctrl+Z. A card counts as deleted only once the board list is confirmed. Change these links only when the user asks | db `crosslinks/<id>`; `crosslinks` in localStorage `tether-boards-v2` | yes | `crosslinks`, `schema/crosslink.ts`, `features/persistence/crosslinks.ts` (`changeCrosslink`), `features/crosslinks`, `features/io` | e2e crosslinks, crosslinks-ui; unit crosslinks | format §12, `docs/proposals/links-between-sheets.md` |
| Frames | `#add-frame` or F; title; drag cards in; Alt (Option) at the drop or `.card-out` takes them out; delete from `.frame-more` | board `frames` (box rewritten on render) | yes | `features/frames` | e2e frames | format §6 |
| Frame status | `.frame-more` menu → Status; `.frame-badge`; Dropped fades its cards (`in-dropped`), their status unchanged | board frame `status` | yes | `features/minimize/frame-menu.ts` | e2e status | `docs/specs/status.md` |
| Minimize, tiles | `.frame-min` (a tile's chevron) or M: summary tile or chip, style toggled on the tile, hover peek; Done/Dropped frames default to a chip | localStorage `tether-min-v1-<id>` (`min`, `chip`, `sum`) | no | `features/minimize/minimize-ui.ts`, `minimize` | e2e minimize; unit minimize | modules §5.21 |
| Solo | Frame menu or Shift+M: one frame open, others minimized; `#solo-chip`; Esc or × ends | memory `solo` | no | `features/minimize/solo.ts` | e2e solo | modules §5.22 |
| Lanes | `#add-lane` or L; titled dividers, across or down; sub-lanes from `#lane-plus`; move, rename, delete | board `laneDir`, `lanes` | yes | `features/lanes`, `lanes` | e2e lanes; unit lanes | `docs/specs/lanes.md` |
| Images, pins | `#add-image`, paste, drop; on touch screens "Paste picture" opens a box to paste into; M annotates (pins, notes); Clean up images deletes unused stored ones. Large pictures are scaled down, but inside Claude a GIF up to 10 MB is kept whole, so it stays animated | board `image`, `marks`, `mseq`; localStorage `tether-img-<key>` | board part | `features/images`, `features/pins` | e2e images, paste-box, pins | format §5 |
| Copy a picture | Copy on the picture, Ctrl/Cmd+C, or the number menu's Copy picture: the stored picture as a PNG, without pins; works locked and view-only. Where the clipboard refuses (the mobile app), the toast offers Save picture, the stored file through `downloads` | none | no | `features/images/copy-picture.ts`, `util/clipboard.ts` | e2e copy-picture | `docs/proposals/duplicate-and-copy-image.md` |
| Selection | Click; Shift or Ctrl/Cmd+click adds (not view-only); marquee; Ctrl/Cmd+A | memory `selected`, `multi` | no | `features/selection` | e2e cards | modules §5.5 |
| Filter | `#filter-input`: tag and `is:<status>` chips ring matches (`.match`); a card's own status only | memory `filterKeys` | no | `filter`, `features/filter` | e2e filter; unit filter | status spec §3 |
| The view, written out | The same box at rest: "Showing", then a chip for the lens (`#lens-chip`), Solo (`#solo-chip`) and each filter; × removes one, `#filter-more` "+N" opens the list with all of them | none | no | `features/field/view-chips.ts` | e2e field; unit fit | `docs/proposals/toolbar.md` §2 |
| Action list | Space, then one key per row (New card N … Boards B); undo, redo, Tidy, zoom, theme and install by click. On touch, a tap opens it with search | none | per row | `features/field/action-list.ts`, `actions.ts` | e2e actions; unit actions | `docs/proposals/toolbar.md` §3, §4 |
| Search | The same box, clicked or Space twice: cards (title, description), filters, frames, lanes, link labels, image notes, comments (resolved too), other boards, actions, `#n`, `#n.p`; Enter goes there, rings, opens or runs. On a board with sheets, cards of its other sheets too, under each sheet's name; Enter opens that sheet at the card. `#n`, `is:` and tags stay on the open sheet | none | no | `search`, `features/field` | e2e filter, sheets; unit search | `docs/proposals/toolbar.md` §5 |
| Scanner | Space, X (`#scanner`): a crosshair fixed at the centre, the board glides under it as the captured pointer moves; heatmaps `#scan-x`, `#scan-y` show every card in grey, those near the crosshair's line in the text's colour, those it crosses as a solid edge. Arrows jump to the next card; a click, Esc or X ends it. With a filter only matching cards count; a minimized frame counts as its tile. Mouse or trackpad only | none (moves the view) | no | `features/scanner`, `scanner` | e2e scanner; unit scanner | `docs/proposals/scanner.md` |
| Lens | `#lens`, in the action list, Show: All, Current, Focus. Fades (`.ghost`), never hides; empty Focus shows `#lens-hint` "No Focus cards yet" | localStorage `tether-lens`, all boards | no | `features/status/lens-ui.ts` | e2e lens; unit status | modules §5.24 |
| Links and Focus sidebar | S, or Space then S: `#side` lists the selected card's links (out, in, both ways or no arrow, on other boards) and comments, and the board's open conversations and Focus cards; a row's dot is the card's type (hollow: none), ringed in Focus, and a done row has a tick; hover lights the link and rings the card, a click flies there; the headings fold; keeps the last card when nothing is selected | localStorage `tether-side` (`open`, `fold`), all boards | no | `features/sidebar`, `graph` (`neighbours`) | e2e sidebar; unit graph, status | `docs/proposals/links-focus-sidebar.md` |
| Tidy | `#tidy` lays cards out in columns; toast Undo | memory `tidyUndo` | no | `tidy`, `features/tidy` | e2e tidy; unit tidy | modules §5.13 |
| Undo, redo | `#undo`, `#redo` and keys | memory `history` | no | `history`, `features/history` | e2e history; unit history | modules §5.12 |
| Import, export | Panel: Export all boards, Import file; for the open board, Export for an agent (instructions, no pictures) and Export with pictures | none (writes boards, groupings and links between boards) | — | `features/io`, `changes/agent-file.ts` | e2e io, board-export; unit changes | format §10, §10b |
| Change files | Import file also takes a change file (`"kind": "changes"`) for one board, from an AI agent that can't write to the db: a preview in the boards panel (`#change-review`), then Apply as one undo step. Nothing is written before Apply; a file that doesn't fit offers a report for the agent | none (Apply writes the open board) | yes | `changes` (`change-file.ts`, `diff.ts`), `features/change-file`, `features/io` | e2e change-files; unit changes | format §10a, `docs/specs/change-files.md` |
| Theme | `#theme-btn`: System, Light, Dark | localStorage `tether-theme` | no | `features/theme` | e2e theme | modules §5.20 |
| Desktop app | `#install-app`, `use('desktop')` | none | — | `features/desktop` | e2e desktop | `docs/runtime/` |
| Change inbox | Agents add documents to `boards/<id>/changes`; the open board applies them (ops, all or nothing), waits while the user holds a touched card, one undo step; `Contributed: <note>` toast | db `boards/<id>/changes` (app marks `applied`/`rejected`, deletes later) | yes | `changes`, `features/changes` | e2e changes; unit changes | format §7a, `docs/specs/changes.md` |
| Contributed cards | A card an AI agent added never becomes the user's: a grey "Contributed" band (`.from`) across its top in every state, and a `.from-tag` label on its peek and search rows. Nothing in the app sets or removes it | board card `contributed` | yes | `changes` (`addCard`), `sync/contributed.ts`, `features/cards/contributed.ts` | e2e contributed; unit schema, sync contributed | `docs/proposals/contributed-cards.md` |
| Card comments | A conversation on a card between the user (Author) and an AI agent (Contributor). A tab on the card's right edge shows how many, how many new, a tick when resolved, or "+" on hover; a click or C opens the popover (below 760 px a sheet) to read, write, edit, delete and resolve. `#9` in a comment links to that card. While the sidebar (S) is open with Comments unfolded, the conversation shows there instead (the popover's ↗ moves it), above the list of open conversations. `is:comments` filters on those. Ctrl+Z leaves comments alone, so a deleted one has its own Undo. A remote body that loses comments shows "3 comments removed" with Undo | board card `comments`, `commentsResolved`; localStorage `tether-seen-v1-<id>` (what this viewer has read) | board part | `comments`, `changes` (`addComment`, `editComment`), `features/comments`, `features/sidebar`, `filter` | e2e comments, comments-ui, comments-sidebar; unit comments, filter | format §5 Comment, `docs/specs/comments.md` |
| Board lock | Edit/Read switch `#mode` and the action list row `#lock-toggle` (no key); `#lock-chip` "Locked for everyone" takes the saved status's place; a refused gesture or key shows `#lock-note` with Switch to Edit; a drag from anything (card, frame, link, text) moves the board, a click still selects; the board list marks locked boards `.row-lock`. While locked nothing saved in the board changes: gestures, keys, undo and redo are off, Rename and Delete are hidden, the inbox rejects changes with `locked`. Looking still works: select, Show, filter, minimize, Solo | board `lock` (`true` only) in `store.meta`, never in `state` | yes | `lock`, `store` (`lockedNow`, `canEdit`), `features/persistence` (`applyEditable`, `setLocked`), `features/lock` | e2e lock, lock-ui; unit lock | format §4, `docs/proposals/board-lock.md` |
| Save and sync | `#status`: Saving…, Saved, Saved in this browser, View only, Not saved, retrying, Board is too large to save, Live sync stopped | memory `sync`, `dirty` | — | `features/persistence`, `sync` (`sync/merge.ts`: parked remote bodies merge three ways) | e2e persistence, sync; unit sync | format §7 |
| Shell, keys | Toasts, status line, window keys, outside press | none | — | `features/shell`, `features/global` | e2e boot, smoke | modules §5.17 |

## 3. Keyboard and mouse

| Key or gesture | Action | Ignored when |
|---|---|---|
| Space; twice | Action list, one key per row; search | typing, a menu is open, on a tabbed-to button |
| Space, X | Scanner. While it runs: move, scroll and pinch travel and zoom, arrows jump to a card, click, Esc or X ends it; every other key does nothing | typing, no cards; works locked and view-only |
| 1–4 | Focus, Active, Done, Dropped on selected cards, one undo step | typing, view-only, locked, modifier |
| D | Duplicate the selected cards; in the number menu, its card | typing, view-only, modifier, locked (shows the lock note) |
| Ctrl/Cmd+C | Copy the selected image card's picture; works locked and view-only | typing, text selected |
| N / F / L | New card / new frame / place a lane (Tab picks the first lane's direction) | typing, view-only, locked (shows the lock note) |
| M | Selected frame: minimize or open. Image card: annotate | typing; image cards also view-only, locked |
| Shift+M | Solo the selected frame | typing |
| S | Open or close the links and Focus sidebar (Esc doesn't close it); works locked and view-only | typing |
| Delete, Backspace | Delete selected pin, lane, cards, frame or link | typing, view-only, locked (shows the lock note) |
| Ctrl/Cmd+A | Select visible cards (bug 49: Ctrl+Alt+A too); works when locked | typing, view-only |
| Ctrl/Cmd+Z; Ctrl/Cmd+Y or Shift+Ctrl/Cmd+Z | Undo; redo | typing, view-only, locked (shows the lock note) |
| Esc | First of: tag popover, board panel, frame or status menu, annotation, Solo, selection, lane placing | annotation, Solo, lane placing: while typing |
| Alt (Option) at a card drop | Take cards out of their frame | — |
| Double-click canvas / frame | New card there / in the frame; on a tile, open it | view-only, locked (opening still works; locked shows the lock note) |
| Enter in a card title | Edit the description | — |
| Edit / Read switch (top right), or the action list row | Unlock / lock the board for everyone, saved at once; no key | view-only (no switch) |

## 4. Per-viewer and shared state

To change a board that may be open, write a change document to `boards/<id>/changes` (format §7a): the open app applies its ops on top of the user's work, as one undo step, and marks it `applied` or `rejected`. Create a new board with a whole-document `set`. A whole-document write to an open board is applied live when the user is idle, or parked and merged three ways when they are busy (the user wins conflicts), and is lost if the app never receives it (format §7). Either way every viewer sees the result.

Without access to the db, answer with a change file instead (format §10a): the same ops in a JSON file that the user imports into the board and sees as a preview first. Start from the user's Export for an agent (format §10b), which holds the board, the instructions and the answer to fill in.

The board lock (`"lock": true`) is shared state the user sets with the Edit/Read switch. While it is on, every change document is rejected with `locked` and no whole-document write may be made: tell the user, and send the change after they switch back to Edit. Never add or remove `lock`.

A card an agent adds has `"contributed": true`. The app sets it on every `addCard`; in a whole document set it yourself on each card you add. Never remove it, and never set it on a card the user made.

**Comments.** When the user asks you to read or answer comments, look for cards that wait for you: `comments` present, no `commentsResolved`, the last one `"by": "author"`. Answer with `addComment`, also when you did what was asked, so the user sees it on the card. Don't change the card itself unless they ask. In a whole document keep every comment as it is.

Neither kind of write can set per-viewer state: lens, filter, minimized frames and tile styles, Solo, view, the sidebar, theme, selection, last board, undo history. The user changes these in the app.

## 5. Task recipes

1. **Set a status.** `setCardStatus`, `setFrameStatus`, `cardStatus` in `src/status/status.ts`, never raw `done`/`status`. In the UI `setCardsStatus` (`features/status/status-ui.ts`) is one undo step; then `renderLinks()` so `faded` and the lens update. Tests: unit and e2e status.
2. **New card or frame property.** Format change: ask the user first. `src/schema/types.ts`, `clean.ts` (key order), `docs/board-format.md`, `scripts/schema/generate.mjs` (`npm run schema:check`); old documents must clean to the same text. Don't read snapshots whole.
3. **New per-viewer setting.** Key in `src/schema/keys.ts`, `lsGet`/`lsSet`/`lsRemove` from `util/storage`; nothing in the board. Add it to CLAUDE.md's key list and here.
4. **New action.** A row in `index.html` `#field-actions`, its line in `features/field/actions.ts`, the feature's `init*` called from `src/main.ts`.
5. **Status looks.** `src/styles/app.css`: `st-focus`, `st-dropped`, `done`, `in-dropped`, `.card-meta`, `.card-state`, `.st-ico`, `.frame-badge`, `faded`, `ghost`. A contributed card's band and row label: `.from`, `.from-tag`, `.card.contributed`, tokens `--from*`; a look for the number, state or grip has to work on the band too. Dark colours are written twice.
6. **New filter kind.** `matchesFilter`, `filterOptions` in `src/filter/filter.ts`; the chips in `features/filter/filter-ui.ts`. **New search category:** `src/search/search.ts`, and what Enter does in `features/field/results.ts`.
7. **Change not shown after a remote update.** `applyRemote`, `interacting()`, `maybeApplyPending` in `features/persistence/persistence.ts`; bugs 5, 13, 50.
8. **Change a board as an agent, or in a test:** first read the board; if it has `"lock": true`, change nothing and ask the user to switch to Edit. Then a change document (format §7a) for an open board, a whole document (format §7–§9) for a new one, with `"contributed": true` on the cards you add; e2e fixtures in `tests/e2e/fixtures.ts`.
9. **Find a bug.** Its row in `docs/bugs.md`, `rg "bug <n>" src tests`, `rg v1-quirk src`.
10. **New change op.** `SPECS`, `step`, `targetsOf` in `src/changes/changes.ts`; op table in format §7a and the spec. For change files also: its name for the rejection report (`LABELS` in `src/changes/change-file.ts`), its example for agents (`OPERATIONS` in `src/changes/agent-file.ts`), and that the preview shows all it does (`src/changes/diff.ts`: a difference no line describes says only `Changed` on a card, and nothing on a frame or lane). Unit changes.
11. **Checks.** Copy the commands from CLAUDE.md, Checks.

## 6. Glossary

- park, archive, shelve → Dropped; highlight, spotlight → Focus status or Focus lens
- crosshair, minimap, heatmap, fly around → Scanner
- siblings, neighbours, linked cards, side panel, Focus list, list of open comments, jump to a linked card → the links and Focus sidebar
- hide done → Current lens (fades) or an `is:` filter (rings)
- group, box → frame, but a group of boards, sheet, tab → board sheets; collapse → minimize; isolate → Solo
- column, swimlane, divider → lane
- AI card, agent card, not mine, letterhead → contributed card
- comment, reply, thread, discussion, feedback on a card → card comments; not a link's label or an image note
- changeset, handoff file, patch file, an agent's answer → change file; not the change inbox, which needs the db
- backup, save one board → Export with pictures; Export for an agent has no pictures
- copy a card, clone → Duplicate
- number, ref → `num`, Copy reference; arrow, connection → link
- type, colour → first tag; auto-layout, arrange → Tidy
- lock, freeze, protect, read only → the board lock (Read on the switch); not View only, which is the app unable to save

## 7. Traps

- While the Scanner runs, `#scan-layer` covers the page and a capture listener on `window` stops every key, so no other feature sees input. `renderLinks` tells it about board changes (`refreshScan`).
- Testing the Scanner: with the pointer captured, headless Chromium reports false movement for Playwright's mouse (headed doesn't), so dispatch `pointermove` with `movementX`/`movementY` on `#scan-layer`, as `scanner.spec.ts` does. It also refuses captures asked for in quick succession: start one scan per test where the capture matters.
- `renderLinks` also draws frames, tiles and the lens: after membership, minimize or status changes call `renderLinks()` with no argument.
- A card belongs to the first frame that lists it.
- `renderFrames` writes an open frame's fitted box into the board.
- Lens fades, filter rings: different features, both per viewer.
- `clean()` drops unknown fields on every save.
- `v1-quirk` behaviour is pinned by tests.
- Screenshots compare in CI only; `__snapshots__` files are megabytes.
- In db mode there are four db listeners: `boards`, `groups`, `crosslinks`, and the change inbox `boards/<id>/changes` (not when view-only). Tests that count listeners expect them.
- A parked remote body is merged against `pendingRemote.base` (the board as saved when it was parked), not `lastSavedJson`; the user's side wins conflicts (`sync/merge.ts`).
- A remote body can't take away `contributed`: `keepMarks` (`sync/contributed.ts`) puts a lost mark back and saves it once. On a locked board it stays in memory until the save that unlocks it, so a reload before that loses it.
- Undo never touches comments: `commit` ignores a change to comments alone, and applying a snapshot keeps the comments of every card that exists now (`keepComments`). Code that changes comments (`change()` in `features/comments/popover.ts`) calls `histCheckpoint()` right after, or a card deleted within 500 ms comes back without the newest one.
- An open sidebar covers part of the canvas: centre and fit in `freeWidth()` (`features/canvas`), not the viewport's width. While the Scanner runs CSS alone hides it: it is still open, and `sideWidth()` still gives its width.
- View-only still allows the sidebar, minimize, Solo, lens, filter, theme.
- Guards that stop a board edit ask `canEdit()` (not view-only, not locked); saving and the inbox listener ask `store.readOnly`, so the lock itself still saves.
- The lock is in `store.meta`, so undo and redo never change it. Every `bodyOf()` caller keeps it: the open board passes `lockedNow()`, a stored body defaults to its own `lock`.
- Only the user locks and unlocks. Claude never adds or removes `lock`; a change to a locked board is rejected with `locked`.

## 8. Maintenance

Change this guide with every feature change; `tests/unit/claude-guide.test.ts` fails when a storage key, status, lens or feature folder is missing.
