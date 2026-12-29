# Proposal: links between sheets

Status: **in design, not approved.** Mockups only: nothing is built. The user reviewed round 1 on 2026-12-29 and wasn't fully satisfied with any of its looks; from round 2 the user settled on 12b, a drawer under the card (round 3), and from round 4 on **25, a pin and a panel like the comments ones**, which replaces it. The user agrees with 25's features as drawn; round 5 designs the pin and the colours. The newest round wins where they differ: round 5, round 4, round 3, then round 2 (section 0), then round 1 (sections 1–4).

A card on one sheet of a board can be linked to a card on another sheet of the same board (`board-sheets.md`). Today a link joins two cards of one sheet.

Mockups: the design canvas "TetherBoard board sheets" (https://claude.ai/artifact/U7hQgJNxFfk9G3SJnctEUH, private to the user), page **"Links between sheets"**. It grew out of artboard 7 on the page "Switcher at the top". The pictures here are the same mockups redrawn with an invented board, a bakery with the sheets Menu, Kitchen and Opening, because this repository is public: **never commit the canvas's own pictures, they show the user's real cards.**

## Round 5: the pin and the colours (2026-12-29)

Mockups: the same canvas, page **"Links, round 5: the pin"**. The user wants the neutral of the comments pin; the rest is suggested.

- **The pin** has the comments pin's grey, text size, height (20 px), icon size and ring, and one sharp corner that points into the card. It sits halfway over the card's bottom edge, 14 px from the left. Three versions: 33a fully neutral with the sheet's name and the number (recommended), 33b with a gold arrow, 33c only an arrow and a count, above the comments pin.
- **States:** out, in, several (a count), a long name (cut short, the number stays), pointed at (darker, with a preview of label, board, number and title), card selected, linked card deleted (outline only, struck through), no link yet (**+ Link**, when the card is pointed at or selected).
- **The panel** uses the comments' bubbles: links going out are white with an outline, like the author's; links coming in are grey, like the contributor's. Only **Go to card**, the field's button and the focus ring are blue.

The user chose **33a**. Open: what the pin says (mockups 42 and 43). 42a, the board's name and the card's number; 42b, the linked card's title (recommended), with several links as the first title and "+2"; 42c, the number and the title. Only links to other boards get a pin, so the pin itself says that the card is elsewhere; the title says what it is. The board's name stays in the preview and the panel. The pin ends before the card's bottom link handle, so a long title is cut at about 15 letters on a card of normal width.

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

## 5. Open decisions

| # | Question | Recommendation |
|---|---|---|
| D1 | Which look? | **Settled: 25, a pin and a panel like comments, in neutral.** The pin is 33a; what it says is open: the card's title recommended |
| D2 | Where is a link saved? | Once, on the sheet where it was made. The other sheet only displays it, read from the boards in memory. No action then writes two boards, and a card on a sheet in Read can be linked to without changing that sheet |
| D3 | Which boards can be linked to? | All of them: the user asked for a general search (round 2). A link follows its board when it is grouped, ungrouped or renamed |
| D4 | The other card, or its whole board, is deleted | The link stays, greyed, with Delete link (section 0). Undoing the delete brings it back |
| D5 | Can the link be edited or deleted from the other end? | Yes, when the sheet that saves it is in Edit. It writes that sheet, so this needs care: see section 6 |
| D6 | Does duplicating a card copy its links to other sheets? | Not discussed yet |
| D7 | Dark and phone; making one by keyboard or touch | Not drawn yet |

## 6. What building it would touch

This is a **board format change** and needs the user's approval (`CLAUDE.md`, hard requirement 3).

- `clean()` keeps a link only when both `a` and `b` are cards of the same board, and drops keys it doesn't know. An app version from before the change, still open in a tab, would therefore **erase these links at its next save**, whichever shape they are saved in. The proposal must say how that risk is handled.
- The shape is not designed. It needs at least the other board's id and card id, beside today's `dir`, `label` and side.
- Import can give a board a new id, so links to it must be rewritten, as `importGroups` already does for groupings.
- `mergeBoards`, the change inbox (`addLink`, `patchLink`, `removeLink` check that both cards exist), undo, `docs/board-format.md` and the schema.

Code to reuse:

- `search()` in `src/search/search.ts` already finds cards on the other sheets (`sheets` in its input), and `goToSheet` in `src/features/field/results.ts` opens a sheet at a card.
- `dragLine` in `src/features/links/links.ts` is where a drag that ends over nothing is cancelled today.
- `neighbours` in `src/graph/` and `src/features/sidebar/` list a card's links.

## 7. Picking this up again

1. Open the round 5 page on the canvas and settle its open points.
2. Settle D2–D7 (dark and phone are drawn).
3. Design the saved shape, and get the user's approval of the format.
4. Then row 28 in `docs/workflow-map.md` can become Agreed. It is Proposed: don't start before that. It will probably be split, saving first, as rows 27A–27C were.

For the design pass, read exact sizes and colours from the canvas's artboards, not from the pictures.
