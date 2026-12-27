# Proposal: Scanner

Status: **built 2026-12-24**, merged in #40. The user approved the design and row 16 (Light) in `docs/workflow-map.md` on 2026-12-23.

A way to travel a large board: a crosshair fixed at the centre of the screen, the board gliding under it, and two heatmaps that show where the cards are. It only changes the viewer's own view.

- Mockups: Desktop 6 (light, on a card) and Desktop 6b (dark, between cards) on the design canvas "TetherBoard toolbar options" (https://claude.ai/artifact/JyPDvycGgjhTWnFxQv5ctd). They set the look, except the lit colour: Desktop 6c, option B (ink).
- Prototype, with look "3 Contour" and frame "Screen edge": https://claude.ai/artifact/XK6Loob95dDnsJy8eNkxLo. It sets the feel; section 4 holds its numbers.

## 1. Decided by the user (2026-12-23)

- **Movement:** the pointer is captured, so it never meets a screen edge, and the board glides after it. Adaptive speed: slow moves are exact, fast moves travel far.
- **Direction:** the crosshair travels with the pointer. Pointer up shows what is further up the board.
- **Heatmaps** show the whole board, only while scanning: every card in grey, lit by the crosshair (in blue at first; in the text's colour since 2026-12-24, row 16B). Look: contour lines growing straight out of the screen edge, no pill.
- **Crosshair:** hairlines across the screen, a small brighter plus at the centre, faint ticks either side.
- **Arrow keys** jump to the next card in that direction.
- **A click ends it**, where you are.
- **With a filter on,** the heatmaps show only matching cards.
- **Desktop only.** Touch (Mobile 6) waits for the mobile toolbar.

## 2. What the user sees

**Starting.** Space, X, or a click on Scanner in the action list, or its row in search. The planned row comes alive. It is unavailable on an empty board, and works on a locked or view-only one.

**Reading the heatmaps.** The bottom one shows where cards are across the board, the right one down it. The mark on each is where the crosshair is; the lines slide past it.

| Drawn | Means |
|---|---|
| Grey contour lines | Every card |
| Contour lines in the text's colour | Cards near the crosshair line; they grow as the line approaches |
| Solid edge | Cards the crosshair line crosses |
| Plus in the text's colour, with a thin edge in the board's colour so it shows on any picture | A card is under the crosshair |

Two plain heatmaps can each point at a different card and suggest one that isn't there. The solid edge can't: the bottom edge holds only cards the horizontal line crosses, so if the mark is on it, that card is under the crosshair.

**While scanning**

| Input | Does |
|---|---|
| Move the pointer | Travels |
| Arrow keys | Glide to the next card in that direction |
| Two-finger scroll or wheel | Pans in the system's scroll direction, as today |
| Pinch, or Ctrl/Cmd + wheel | Zooms around the crosshair |
| Click, Esc, X | End |
| Any other app key | Nothing |

It also ends when the window loses focus, the board changes, or no cards are left.

**What counts as a card**

- A card in an open frame, or in none: its own box.
- A minimized frame: its tile, weighted by the cards in it. The crosshair and arrow keys land on the tile, since the cards aren't drawn.
- With a filter on: only matching cards, everywhere above, the plus and arrow keys included. If none match, the message says "No cards match the filter".
- Cards the lens fades still count: they are still there.

**If the browser refuses to capture the pointer,** Scanner still works: the board follows the visible pointer and keeps gliding while it is at a screen edge. A click on a heatmap then goes to the nearest card there.

**Reduced motion:** no glide; the board moves at once.

## 3. What is saved

Nothing new. The board is never written. The view is saved per board as today (`tether-view-v2-<id>`), so the last position is remembered. No format, key or sync change.

## 4. Values

Sizes and colours: Desktop 6 and 6b. Behaviour, from the prototype:

- **Speed:** with `v` in px/ms (the event gap held between 4 and 40 ms) and `q = clamp((v - 0.3) / 2.5, 0, 1)`, a move is multiplied by `1 + 3.5 * q² * (3 - 2q)`, then divided by the zoom.
- **Glide:** each frame closes `1 - exp(-10 * dt)` of the distance to the target, where `dt` is the real time since the last frame, so a glide takes as long when frames are slow. Only the edge glide caps it, at 50 ms.
- **Limits:** the centre stays within the cards' bounds plus 200 board px.
- **Scale:** the bounds plus 400 board px fit the shorter side of the mark, less 14 px, so every card is always on the heatmap.
- **Lit:** `exp(-3 * (d / r)²)`, where `d` is the distance from the card to the line and `r` is 35% of the screen's other side in board px.
- **Contour:** four lines at quarters of the height `25 * (1 - exp(-0.4 * density))` px; each card's edges soften over 7 px.
- **Arrow keys:** the lowest `ahead + 2.5 * sideways` among cards at least 60 px (across) or 40 px (down) ahead.
- **Edge glide** without capture: 900 px/s.

## 5. Implementation

One pull request (row 16).

1. **`src/scanner/`** (pure, no DOM): `travel.ts` (speed, limits, glide step), `heat.ts` (scale, density, lit weight, crossed spans, what is under the crosshair), `jump.ts` (next card).
2. **`src/features/scanner/`**: `scanner.ts` (start, end, input, pointer capture and its fallback, message), `heatmap.ts` (draws two canvases). The running scan is private state of the feature.
3. **`src/features/canvas/canvas.ts`**: one exported function that centres the view on a board point. It paints and saves through `applyView()`, so lanes and the grid follow.
4. **`index.html`, `features/field/actions.ts`**: the planned row becomes `#scanner` with key X. New ids: `#scanner`, `#scan-view` (crosshair and heatmaps `#scan-x`, `#scan-y`, under the top edge's controls), `#scan-layer` (over the page, takes the pointer; message `#scan-msg`).
5. **`src/styles/app.css`**: tokens for the hairline, tick and plus, in the light block and both dark ones.
6. **Docs:** `claude-guide.md` (feature map, keys), `toolbar.md` §3, `architecture/modules.md`.

**Where it can go wrong**

- **Input reaching the board.** While scanning, `#scan-layer` covers the page and takes the pointer, and capture listeners on `window` take keys and pastes before any feature sees them. The click that ends a scan must not select, deselect, pan or, as half of a double-click, create a card.
- **The sidebar** (row 17A) covers the right heatmap, so it is out of sight while scanning and back after. The crosshair stays at the window's centre, not the centre of the room beside the sidebar. Below 760 px the sidebar covers the whole window, so it covers the result of a scan too; the user decided on 2026-12-24 that a scan does not close it.
- **Esc.** With the pointer captured the browser takes Esc itself and only reports that capture ended, so that event ends the scan. Solo, selection and menus must survive it.
- **Recapture.** Browsers can refuse capture for a moment after Esc. The fallback covers it, and starts only once the browser has refused: until then a pointer resting at a screen edge must not set the board gliding.
- **Speed on large boards.** Card boxes are measured once at the start and again after a board change, never per frame. The grey curve is computed once per change and only slid; the lit one is computed per frame.
- **Changes from elsewhere** are applied while scanning, as nothing is held. The heatmaps then redraw.

## 6. Tests

- **Unit:** each formula in section 4; the edge under the mark is solid exactly when a card is under the crosshair, over many positions; the next card in each direction; tiles and filters.
- **End to end** (`scanner.spec.ts`): every way to start and end; travel, arrows, zoom; refused capture; locked and view-only boards; board switch and remote change mid-scan; no board write, selection kept, no card from a double-click; reduced motion.
- **Changed because the row comes alive:** the planned-row lists in `actions.spec.ts` and `actions.test.ts`, and any action list screenshot.
- **Design pass** against Desktop 6 and 6b, light and dark.
- **By hand, in the published artifact:** pointer capture inside Claude's frame, with a mouse and a trackpad. Tests can't show this.

## 7. Not included

Touch, heatmaps outside Scanner, tinting by status or tag, and selecting or editing from the crosshair.
