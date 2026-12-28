# Board lanes (workflow map rows 6A and 6B)

Mockups: screens 9 and 10 on the design canvas "TetherBoard: frame minimizing and card status mockups". Agreed with the user on 2026-12-11. Row 6A (Medium) builds everything below except the sub-lane interactions marked **6B** (Light).

## 1. What a lane is

- A lane is a titled straight line. Lanes are dividers only: cards, frames and links ignore them.
- A **top lane** spans the whole board. Every top lane on a board runs the same way: `across` (horizontal) or `down` (vertical). The first lane sets the direction; when the last lane is deleted, the choice is free again.
- A **sub-lane** starts at a point on its parent lane and runs at right angles to it, to one side, until it meets a lane that crosses its path, or on forever. Sub-lanes can have sub-lanes.
- Every lane has a title. There is no limit on the number of lanes.
- Colour: one soft colour that follows the theme (mockup screen 10, panel 6). There is no colour choice.

## 2. Saved format (approved format change)

Two optional keys, last in the board, written only when the board has at least one lane:

```json
"laneDir": "across",
"lanes": [
  { "id": "l1", "title": "Discovery", "at": 150 },
  { "id": "l3", "title": "Pricing track", "at": 700, "parent": "l1", "side": 1 }
]
```

- `laneDir`: `across` | `down`.
- Key order in a lane: `id`, `title`, `at`, then `parent`, `side` for a sub-lane.
- Top lane: `at` is its y (across) or x (down) on the board.
- Sub-lane: `parent` is the id of the lane it starts on; `at` is the coordinate along the parent where it starts; `side` is `1` (towards larger coordinates: down or right) or `-1`.
- Where a sub-lane ends is never stored (section 3).

`clean()` rules. A board without valid lanes cleans exactly as before (no new keys).

1. `lanes` that is not an array counts as none.
2. An entry needs a string `id` not already used by an earlier kept lane, a title that is not blank after trimming (kept trimmed, at most 80 characters), and a finite number `at` (rounded). Otherwise it is dropped.
3. An entry with a `parent` must also have `side` 1 or -1, and its parent must be a kept lane whose own chain reaches a top lane (no missing parent, no loop). Otherwise it is dropped, and so are its sub-lanes.
4. `parent` and `side` on an entry are kept only together; a `side` without a `parent` is ignored (the lane is a top lane).
5. With at least one lane left: `laneDir` is kept when it is `across` or `down`, and is `across` otherwise. With none, neither key is written.
6. Lanes keep their order.

## 3. Geometry (`src/lanes/lanes.ts`, pure)

Each lane resolves to a segment: an orientation (`h` or `v`), a constant coordinate, and a start and end along its length (`-Infinity`/`Infinity` for no end).

- Top lanes: `h` at y = `at` for `across`, `v` at x = `at` for `down`, from `-Infinity` to `Infinity`.
- A sub-lane's depth is its parent's depth plus one (top lanes are depth 0). It is perpendicular to its parent. It starts on the parent at `at`, clamped to the parent's span, and runs in the `side` direction.
- It ends at the nearest perpendicular lane of smaller depth that crosses its path strictly beyond its start; with none, it runs on forever. So a sub-lane of a top lane stops at the next top lane, and a sub-sub-lane stops at the nearest sub-lane in its way. Because only lanes of smaller depth can stop it, ends never depend on each other in a loop.
- `laneSubtree(lanes, id)` is the lane and every lane below it, used to delete.

## 4. Drawing

- A layer `#lanes` inside `#viewport`, before `#world`, so lanes sit behind frames, links and cards. It is drawn in screen coordinates on every view change: lines stay 2 px at any zoom, and endless lines run to the screen's edges.
- Each lane is a `.lane` element (`data-lane=<id>`) holding the line and a `.lane-title` pill; sub-lanes add `.sub`. A top lane's title is pinned to the visible start of its line (left edge for across, top for down, below the toolbar). A sub-lane's title sits just past its start; when the start is off screen, the title stays at the visible edge nearest it (top, below the toolbar, for one running down; bottom, left or right for the others) for as long as the line is on screen, and never runs past the sub-lane's end.
- A title is at most 240 px wide and ends in "…" when cut; hovering a cut title shows it in full (its `title` attribute), on a view-only or locked board too, where a press on it goes to the canvas.
- The empty-board prompt is hidden when the board has lanes.

## 5. Editing (none on a view-only board)

- **Place:** the action list's `#add-lane` (Space, then L), or **L**. A dashed guide `#lane-guide` follows the pointer, and a hint `#lane-hint` beside it (below it, at the left edge for a lane across) reads "Lanes run [Across | Down] Tab", the chosen direction in dark (row 11D). With no lanes yet, **Tab** switches between Across and Down. Otherwise the direction is fixed, and the hint says so: "Lanes on this board run across" (or down). A click places the lane and opens the title field, with `#lane-input-hint` under it: "Enter saves · Esc removes the lane" (a new lane only). **Enter** or blur with a title saves the lane. **Esc**, or an empty title, places nothing. **Esc** while placing stops placing.
- **Select:** a click on a lane's line selects it (`.lane.selected`) and clears any other selection. A selected lane keeps its grey line with a soft halo, and its title gets a double ring. It shows `#lane-tools` 16 px above its title: a 36 px bar with a move handle (↕, dragged like the line), Rename, a divider and a red Delete (row 11D). Selecting a card, frame or link, or clicking the background, clears it.
- **Move:** dragging a selected top lane's line moves it (`at`), and its sub-lanes move with it. **6B:** dragging a selected sub-lane slides it along its parent, within the parent's length; its own sub-lanes move with it.
- **Rename:** a click on a lane's title opens the title field. Enter saves, Esc keeps the old title, and an empty title keeps the old one. The title is hidden meanwhile (`.lane.renaming`). The field is at least 190 px wide and grows with its text up to 8 px from the window's edge, leftwards on a sub-lane running left (bug 71).
- **Delete:** **Delete** or **Backspace** on a selected lane deletes it and its sub-lanes. The toast says `Deleted lane “<title>”` (adding ` and N sub-lanes`) and offers Undo. Deleting the last lane removes `laneDir` too.
- Each action is one undo step and one save.
- **6B, sub-lanes:** hovering a lane that is not selected shows `#lane-plus`, a `+` on the line at the pointer. Pressing it and dragging at least 12 px off one side draws the sub-lane there: a dashed `#lane-preview` runs from the press point to where the sub-lane will stop, and `#lane-run` says where it runs ("Runs down to Build", or "Runs up" with nothing in the way; right or left for a sub-lane of a lane running down). Releasing opens the title field at the sub-lane's start: Enter or blur with a title saves `{id, title, at, parent, side}` as one undo step; Esc or an empty title adds nothing. A press that stays within 12 px of the lane selects it instead. A selected lane shows no `+`, so a drag on it moves it. Sub-lanes have their own `+`, so sub-lanes nest. None of this on a view-only board.

## 6. Not affected

Minimize, Solo, the lens, the filter, tidy and fit-all ignore lanes. Export and import carry them, because both go through `clean()`.
