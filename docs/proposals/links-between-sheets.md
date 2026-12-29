# Proposal: links between sheets

Status: **parked by the user 2026-12-29, not approved.** Mockups only: nothing is built, and no decision below is settled. Section 7 says how to pick it up.

A card on one sheet of a board can be linked to a card on another sheet of the same board (`board-sheets.md`). Today a link joins two cards of one sheet.

Mockups: the design canvas "TetherBoard board sheets" (https://claude.ai/artifact/U7hQgJNxFfk9G3SJnctEUH, private to the user), page **"Links between sheets"**. It grew out of artboard 7 on the page "Switcher at the top". The pictures here are the same mockups redrawn with an invented board, a bakery with the sheets Menu, Kitchen and Opening, because this repository is public: **never commit the canvas's own pictures, they show the user's real cards.**

## 1. What the link looks like (open: the user chooses)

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
| D1 | Which look: 7a, 7b or 7c? | 7a |
| D2 | Where is a link saved? | Once, on the sheet where it was made. The other sheet only displays it, read from the boards in memory. No action then writes two boards, and a card on a sheet in Read can be linked to without changing that sheet |
| D3 | Which boards can be linked to? | Only sheets of the same board. A link already made keeps working if its sheet leaves the board, and then shows the board's own name |
| D4 | The other card, or its whole sheet, is deleted | The link stays, greyed, as "a deleted card", with Remove link. Undoing the delete brings it back |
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

1. Open the canvas page above, or the pictures here, and ask the user for D1.
2. Settle D2–D7, and draw dark and phone.
3. Design the saved shape, and get the user's approval of the format.
4. Then row 28 in `docs/workflow-map.md` can become Agreed. It is Proposed and parked: don't start before that. It will probably be split, saving first, as rows 27A–27C were.

For the design pass, read exact sizes and colours from the canvas's artboards, not from the pictures.
