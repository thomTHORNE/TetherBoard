# Proposal: links and Focus sidebar

Status: **built 2026-12-23.** The user agreed the layout (5A, one sidebar with both lists) and rows 17A and 17B in `docs/workflow-map.md` the same day; row 17A merged in #39, row 17B in #41. What differs from the mockups is at the end of section 4.

Mockups: the design canvas "TetherBoard toolbar options" (https://claude.ai/artifact/JyPDvycGgjhTWnFxQv5ctd), artboards Desktop 5A (the sidebar on a board), Desktop 5C (its states), and Desktop 5D (option A) and 5E (the dots). Desktop 5 (tabs) and 5B (two sidebars) were the alternatives.

Nothing here changes a saved board. The sidebar is this viewer's, like the lens.

## 1. Why

Until row 17B, a card's links were followed with the `.link-jump` arrows at the link ends. They were small, crowded together when a card had many links, and named the other card only in a tooltip. A list shows every linked card at once, by name, and is easy to hit.

Both lists share one sidebar because they are used together: a click on a Focus card selects it, and its links appear above. Tabs would hide them; two sidebars cover half of a 1280 px window. On 2026-12-23 32 of the user's 45 cards had no links, so a sidebar for links alone would usually be empty.

## 2. What the user sees

- **Opening.** S, or Space then S, opens and closes it. The action list row "Siblings and Focus list" becomes live as "Links and Focus list". Esc doesn't close it. It is 340 px wide, on the right, over the canvas and under the top edge's controls.
- **The card.** The selected card's number, status and title. The sidebar follows the selection. Selecting nothing, a link, a frame or several cards keeps the last card. If that card is deleted, or another board opens, it shows the starting state.
- **Links**, with the count: "Out", "In", and "Both ways or no arrow". Empty groups are left out. A row has the direction, a dot in the colour of the card's type, number, title and link label; without a label it says "off screen" when the card is. Several links between two cards are several rows. Direct links only.
- **Focus**, with the count, fixed at the bottom, at most 40% of the height, then it scrolls. Every card whose own status is Focus (the same set as `is:focus`), by number. Cards that are only inside a Focus frame are not listed.
- **The dot** (row 17C) is the card's type; a card without one has a hollow dot. A card in Focus has the accent's ring around it. A done card has a grey title and a tick at the end of the row; a dropped one a crossed-out title and a faded dot.
- **Hover or keyboard focus** on a row lights the link and rings the card. In the Focus list it rings the card.
- **Click** flies to the card and selects it, opening its frame if it is minimized. The sidebar stays open, so the card you came from is now in the list.
- **Folding.** Each heading folds and keeps its count.
- **View-only and locked boards** have all of it: it never writes.
- **Touch and narrow windows.** The action list row opens it by tap. Below 760 px it covers the full width, has a close button, and closes after a click on a row, so the card can be seen.
- **While the Scanner runs** (row 16) it is out of sight, as it would cover the right heatmap, and it comes back as it was. Below 760 px it then covers the board again until it is closed (decided by the user, 2026-12-24).

## 3. Code

| Where | What |
| --- | --- |
| `src/graph/graph.ts` | New pure `neighbours(links, id)`: the rows out, in and without a single direction, in the board's order |
| `src/features/sidebar/` (new) | The sidebar's DOM, its rows, folding, hover and clicks |
| `src/features/canvas/canvas.ts`, `goToCard` | Flying, fitting and centring use the part of the canvas the sidebar leaves free |
| `src/features/links/links.ts` | Highlights a link and card for a hovered row; the arrows go (17B) |
| `src/features/field/actions.ts`, `global.ts`, `index.html` | The action row and the S key |
| `src/schema/keys.ts` | New key `tether-side`: open, and which headings are folded; one for every board |

Titles and labels are written with `textContent`. The sidebar redraws after a card, link or status change and after a sync, and not on each drag move (`tests/e2e/perf.spec.ts`).

## 4. Rows

1. **17A · The sidebar.** Everything in section 2, with the arrows still there. Design pass against 5A and 5C, light and dark.
2. **17B · The arrows go.** Removes `#link-jumps`, `.link-jump` and their code. This drops DOM names that count as behaviour, and `tests/e2e/link-jump.spec.ts` with them; agreeing to the row approves both. What that file checks about flying is covered by 17A's tests first.
3. **17C · The dot shows the type.** Chosen by the user on 2026-12-24 from Desktop 5D: option A, the blue ring; the other statuses as in Desktop 5E. Before it the dot showed only the status.

Built differently from the mockups, on purpose:

- A lit link keeps the app's own moving dashes; the mockup drew a plain blue line.
- The state artboards (5C) leave out the edge controls and the closing line of text, which are always there.

## 5. Tests

- Unit: `neighbours` for each direction, several links between two cards, a missing card, a card without links; the Focus list's order.
- End to end: S and Space S, not while typing; following and keeping the selection; hover, click and return; a minimized frame; deleting the shown card; a remote update; view-only and locked; folding and reopening after a reload; flying lands left of the sidebar; tap at 390 px; markup in a title.
- Docs: `docs/claude-guide.md`, `docs/architecture/modules.md`, the key list in `CLAUDE.md`.
