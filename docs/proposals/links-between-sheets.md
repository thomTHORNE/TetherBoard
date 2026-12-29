# Proposal: links between sheets

Status: **approved by the user 2026-12-29**: the look (round 5), decisions D1–D7 (section 5), the saved format (section 6) and rows 28A–28C in `docs/workflow-map.md`. 28A (`docs/board-format.md` §12) and 28B (`src/features/crosslinks/`) are built; 28C is next, with the panel's button that opens the sidebar. The user reviewed round 1 on 2026-12-29 and wasn't fully satisfied with any of its looks; from round 2 the user settled on 12b, a drawer under the card (round 3), and from round 4 on **25, a pin and a panel like the comments ones**, which replaces it. The user agrees with 25's features as drawn; round 5 settled the pin and the colours. The newest round wins where they differ: round 5, round 4, round 3, then round 2 (section 0), then round 1 (sections 1–4).

A card on one sheet of a board can be linked to a card on another sheet of the same board (`board-sheets.md`). Today a link joins two cards of one sheet.

Mockups: the design canvas "TetherBoard board sheets" (https://claude.ai/artifact/U7hQgJNxFfk9G3SJnctEUH, private to the user), page **"Links between sheets"**. It grew out of artboard 7 on the page "Switcher at the top". The pictures here are the same mockups redrawn with an invented board, a bakery with the sheets Menu, Kitchen and Opening, because this repository is public: **never commit the canvas's own pictures, they show the user's real cards.**

## Round 5: the pin and the colours (2026-12-29)

Mockups: the same canvas, page **"Links, round 5: the pin"**. The user wants the neutral of the comments pin; the rest is suggested.

- **The pin** has the comments pin's grey, text size, height (20 px), icon size and ring, and one sharp corner that points into the card. It sits halfway over the card's bottom edge, 14 px from the left. Three versions: 33a fully neutral with a name (chosen), 33b with a gold arrow, 33c only an arrow and a count, above the comments pin.
- **States:** out, in, several (a count), a long title (cut short), pointed at (darker, with a preview of label, board, number and title), card selected, linked card deleted (outline only, struck through), no link yet (**+ Link**, when the card is pointed at or selected).
- **The panel** uses the comments' bubbles: links going out are white with an outline, like the author's; links coming in are grey, like the contributor's. Only **Go to card**, the field's button and the focus ring are blue.

The user chose **33a** with the linked card's **title and no number** (42b). Several links show the first title and "+2". Only links to other boards get a pin, so the pin itself says that the card is elsewhere. The board's name and the number are in the preview and the panel. The pin ends before the card's bottom link handle, so its longest width follows the card's: about 15 letters on a card of normal width, fewer on a narrower one.

A phone has no pointer, so there the label and the board show only in the panel.

## Round 4: like comments (2026-12-29)

Mockups: the same canvas, page **"Links, round 4: like comments"**. The user keeps 17a and 17b in the running, dropped 17c, and asked for a third version inspired by comments. That is 25, which the user then chose.

- **Closed**, a small tab (gold here, neutral from round 5) sits on the card's bottom edge at the left (the comments tab is at the bottom right): the direction arrow, the sheet's name and the card's number. With several links it shows a count.
- **Open**, a panel beside the card, where the comments panel opens (from the bottom on a phone). Each link is a bubble: links going out on the right, links coming in on the left, with the label and board above it like a comment's author and time.
- **A bubble** shows the number and title; a click adds the type, the description, **Go to card** and the link's tools.
- **Making a link:** the field at the bottom of the panel searches this board and the others. Dragging into empty space opens the same panel.
- **Against the drawer:** the closed tab covers almost nothing and needs no room below the card, but the linked card's title and the label show only after a click.

## Round 3: the drawer (2026-12-29)

Mockups: the same canvas, page **"Links, round 3: the drawer"**. Settled by the user: the look, 12b. Everything else here is a suggestion.

- **Closed**, the drawer is a strip that slides out from under the card: arrow, label, board breadcrumb, number, title, and a button that goes straight to the card. Three versions show the direction: 17a as chosen, 17b with the label on the seam, 17c with an arrow block on the left (recommended).
- **Open** (a click), it adds the type and the description, **Go to card**, and the link's tools: reverse, label, arrow style, delete. It covers what is below until closed.
- **Several links** share one drawer: a count and the titles. Closed, it is always the same height, so it never covers more of the board. Open, it is a list, and one card in it can be opened.
- **The card's own size never changes.** The drawer hangs below it and isn't part of its saved height; links that end at the card's bottom end at the drawer instead.
- **Making a link:** while a card of another board is highlighted in the search, the drawer already previews it. A card of this board gets a normal link. The label is typed in the drawer.
- **Sidebar** rows and the **deleted card** use the same strip; a deleted one is grey, with Delete link.

Open: 17a, 17b or 17c; what a drawer does when the board is zoomed far out; whether an open drawer stays open when another one is opened.

## 0. Round 2 (2026-12-29)

Mockups: the same canvas, page **"Links, round 2: external cards"**. No example pictures here yet: they come once a look is chosen.

**The user asked for**

- The other card's board breadcrumb and number; the link's direction and its label.
- A short preview first, then a detailed one (type and description), with a way to go straight to the card.
- The linked card looks unlike every card of this board, so it is clear that it lives elsewhere.
- It is listed in the sidebar.
- A deleted card is reported, with a button to delete the stale link.
- A drag into empty space searches all cards, of this board and of the others (8a).

**The user dropped:** the padlock for a sheet in Read, and any sign of whether the other end is a board or a sheet. Only the breadcrumb title stays.

**Looks (the user chose 12b, later replaced by 25).** Each has a short and a detailed state, opened by a click.

| | What it is | Con |
|---|---|---|
| **12a, external card** (recommended) | A flat, square-cornered card in the links' own gold, at the end of a normal link: line, arrow and label work as today | Needs free space beside the card |
| **12b, drawer** | A strip that slides out from under the card, with the label and arrow inside | Covers what is close below; direction is only a small arrow |
| **12c, signpost** | A dark pointer on the card's edge; its shape shows the direction | Heavy when a card has several |

The rest of the page is drawn with 12a: the whole path (13), search and label (14), sidebar (15), deleted card (16).

**Both ends and stale links (recommended, not agreed).** One link is saved once and drawn on both boards, so it is two-way without a second copy, and deleting it on either board removes it from both. When the card that holds the link is deleted, the link goes with it and nothing stale is left. When the other card is deleted, the link stays, greyed, with Delete link: removing it silently would hide that something it relied on is gone, and would lose it for good if the delete is undone. To name the deleted card, the link needs a saved copy of its title.

## 1. Round 1: what the link looks like

| | Pro | Con |
|---|---|---|
| **7a, on the card's edge** (recommended) | Reads like today's links: a line, an arrow, a label. The card keeps its size | Needs about 150 px beside the card |
| **7b, inside the card** | Tidy, never covers a neighbour | Can make the card taller. The other end shows the link too, so linking from one sheet could move the layout of another |
| **7c, a stand-in card** | Clearest on the canvas; several cards can point at it | Takes room, must be placed by hand, and is a new kind of object to save |

7a: ![A short line from the card's right edge to a label: used by Dough, Kitchen](links-between-sheets/7a-edge.png)

7b: ![A chip inside the card: used by Dough on Kitchen](links-between-sheets/7b-in-card.png)

7c: ![A link to a small dashed card that stands for Dough on Kitchen](links-between-sheets/7c-stand-in.png)

Everything below is drawn with 7a.

## 2. Making one

Drag from the card's dot and let go over empty canvas. Today that cancels the drag; here it opens a search over the cards of every sheet, the open one included. Enter links the chosen card.

![The drag ends in empty space and a search box opens there](links-between-sheets/8a-drag-and-find.png)

The new link is selected, with its label field open and today's link tools (reverse, label, arrow style, delete).

![The new link with its label field and tools](links-between-sheets/8b-label.png)

## 3. Following one

A click on the label opens the other sheet at the other card, selected, with a button back to where you came from.

![Before: the Opening sheet](links-between-sheets/9a-before.png)

![After: the Kitchen sheet at Dough, with "Back to #18" at the bottom](links-between-sheets/9a-after.png)

Pointing at the label shows the other card without leaving the sheet.

![The other card in a small preview](links-between-sheets/9b-peek.png)

## 4. The other end

The other card shows the link too, pointing at it. Where a side already has a link, the label leaves from beside it, so the two don't cover each other. The sidebar lists these links under "On other sheets".

![The sidebar with the heading On other sheets](links-between-sheets/10-sidebar.png)

![Several links from one side; the other sheet in Read; the other card deleted; the sheet no longer in this board](links-between-sheets/11-special-cases.png)

## 5. Decisions (agreed 2026-12-29)

| # | Question | Decision |
|---|---|---|
| D1 | Which look? | **Settled: 25, a pin and a panel like comments, in neutral.** The pin is 33a and shows the card's title |
| D2 | Where is a link saved? | In a document of its own, `crosslinks/<id>`, beside the boards, as groupings are in `groups/<id>` (section 6). Neither board document changes. This replaces the earlier idea of saving it on the sheet where it was made |
| D3 | Which boards can be linked to? | All of them: the user asked for a general search (round 2). A link follows its board when it is grouped, ungrouped or renamed |
| D4 | One of the two cards, or its whole board, is deleted | The card that is left keeps the greyed pin with Delete link, whichever side it is on. Undoing the delete brings the link back. When both cards are gone, the app removes the link by itself (section 6, cleaning up) |
| D5 | From which side can the link be edited or deleted? | From both, when the sheet you are on is in Edit |
| D6 | Does duplicating a card copy its links to other boards? | No. Duplicating copies only links between the duplicated cards today (`src/duplicate/duplicate.ts`), and this stays the same |
| D7 | Dark and phone; making one by keyboard or touch | Drawn. **+ Link** and the panel's field need no drag, so they work by keyboard and touch |

## 6. Saved format (approved 2026-12-29)

**No board document changes.** A link between two boards is one small document in a new collection, `crosslinks/<id>`. It isn't called `links`, because each board already has a `links` list for the links inside it.

```json
{
  "a": { "board": "<board id>", "card": "<card id>", "num": 7, "title": "Bake the rolls" },
  "b": { "board": "<board id>", "card": "<card id>", "num": 3, "title": "Breakfast" },
  "dir": "forward",
  "label": "needed for",
  "createdAt": 1798550000000
}
```

| Field | Meaning |
|---|---|
| `a`, `b` | The two cards. `a` is where the link was made; `forward` points from `a` to `b` |
| `a.num`, `a.title` | The card's number and title when the link was last changed. Shown only when the card is gone; a card that exists always shows its current ones. The title is cut at 80 characters |
| `dir` | `forward`, `both` or `none`, as for a link inside a board |
| `label` | Optional, at most 60 characters, as for a link inside a board |
| `createdAt` | When it was made. Decides the order in the panel, and which title the pin shows when there are several |

What follows from it:

- Making, changing or deleting such a link writes only its own document. A mistake there can lose a link, never a card.
- An older version of the app, or an old tab still open, ignores the collection and can't erase it. Inside a board it would: `clean()` drops links whose cards aren't both on the board.
- A card on a sheet in Read can be linked to: nothing on that sheet changes.
- Renaming, grouping or ungrouping a board changes nothing here: names are read from the boards.

**Reading** never fails and never writes. A document without two usable ends, or with both ends on one board, isn't shown. A card counts as deleted only once the store has confirmed the board list; before that, or from a cached copy, its link isn't marked. If `crosslinks` can't be read, no pins show, and boards keep saving.

**Writing** follows the groupings' rules: one write at a time, only after the user's action, based on the newest version. If two people change one link at the same moment, the last one wins.

**Undo.** Ctrl+Z covers one board's changes and never touches these links. Deleting one, or making one, shows a message with Undo. Undoing the deletion of a card brings its links back, because they were never removed.

**Cleaning up.** A link whose two cards are both gone is removed at the user's next change to any of these links, not when the second card is deleted, and never while a deletion made in this tab can still be undone.

**Outside Claude** they go under a new top-level key `crosslinks` in `tether-boards-v2`, beside `boards` and `groups`. The current version keeps top-level keys it doesn't know.

**Export file.** An optional `crosslinks` array, each entry the document plus its `id`; `format` stays `1`. Import gives each a new id and maps both ends to the ids the imported boards got. A link with a board that wasn't imported is left out, and so is one that already joins the same cards with the same direction and label. Exporting one board leaves these links behind.

**Claude** reads the collection, and makes or changes these links only when the user asks. The change inbox and change files cover one board, so they don't include them.

**Checked on 2026-12-29:** the live artifact's database has no access rules, so the new collection needs no change there.

## 7. Code

- `src/schema/`: the types, a `cleanCrosslink()` and the collection name; the schema file and `docs/board-format.md`.
- `src/crosslinks/` (new, pure): a card's links to other boards in order, what the pin says, deleted ends, which links to clean up.
- `src/store/` and `src/features/persistence/`: the third subscription, local storage, writing one, modelled on `groups.ts`.
- `src/features/crosslinks/` (new): pin, preview, panel. `features/comments/` is the model for where the panel opens and how it closes.
- `src/search/search.ts` already finds cards on other sheets; it needs all boards. `goToSheet` in `src/features/field/results.ts` opens a sheet at a card.
- `dragLine` in `src/features/links/links.ts` cancels a drag that ends over nothing today. `src/features/sidebar/` lists a card's links.

Tests that must exist: making, changing and deleting a link between boards writes no `boards` document (byte for byte); an old export and an old local store load unchanged; a failing `crosslinks` subscription leaves saving boards alone; a board that hasn't arrived yet is never shown as deleted; delete a card, undo, and its link is back.

## 8. Build order

| Row | What | Workflow |
|---|---|---|
| 28A | Saving format: reading, writing, local storage, export and import, docs and schema. Nothing visible yet | Medium |
| 28B | Pin, preview and panel: read a link, go to the card and back, make one from the panel's field, label, direction, delete with Undo, deleted card, clean-up; dark and phone; design pass against 33a–38a, 38c, 40 and 41 | Light |
| 28C | Drag into empty space opens the panel (38b), and the sidebar lists these links (39); design pass | Light |

Each row starts after the one before it merges, and the live app is updated only when the user asks.

For the design pass, read exact sizes and colours from the canvas's artboards, not from the pictures.
