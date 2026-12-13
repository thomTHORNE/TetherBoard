# Proposal: board views

Status: **proposed 2026-12-13**, waiting for the user's decisions in section 8. Workflow map rows 12A and 12B. Nothing is built until both rows are Agreed and the format (section 3) is approved.

## 1. What a view is

A board can have several views. A view is another arrangement of the same board:

| Shared by every view (the board's content) | Different in each view (the layout) |
|---|---|
| Cards: id, num, title, desc, done, status, tags, image, pins, size (`w`, `h`) | Card position (`x`, `y`) |
| Links: ends, direction, label, pin anchors (`as`/`bs`: see decision D1) | Frames: the frames themselves, their geometry, title, status and member cards |
| `seq`, board name, `createdAt` | Lanes and `laneDir` |

- Every card is in every view. Editing a card or a link in one view changes it in all of them. Adding or deleting a card or a link does too.
- Moving a card, any frame action (create, move, resize, rename, status, membership, delete) and any lane action affect only the view that is open.
- The user creates, renames and deletes views. Claude can read views from the document (and write them: see D4).

## 2. Approach in one paragraph

The document keeps today's shape as the **Main view**: top-level `cards[].x/y`, `frames`, `laneDir` and `lanes` stay where they are. Other views go into one new optional key, `views`, at the end of the board. Every existing board loads unchanged, and a board without views is saved exactly as before. At runtime the live `state` stays a plain `Board` holding the **open view's projection** (cards placed for that view, that view's frames and lanes), so every existing feature (drag, tidy, frames, lanes, minimize, solo, lens, filter, fit-all) keeps working on `state` unchanged. A new pure module translates between the document and that projection.

## 3. Saved format (needs approval: a format change)

```json
{
  "name": "Launch plan", "createdAt": 1765000000000,
  "cards": [ { "id": "c1", "x": 100, "y": 80, "...": "..." } ],
  "seq": 2, "frames": [], "links": [],
  "laneDir": "across", "lanes": [],
  "views": [
    {
      "id": "v1",
      "name": "By owner",
      "pos": { "c1": [640, 120], "c2": [640, 300] },
      "frames": [ { "id": "f9", "title": "Ana", "x": 600, "y": 80, "w": 320, "h": 400, "cards": ["c1", "c2"] } ],
      "laneDir": "down",
      "lanes": [ { "id": "l7", "title": "Now", "at": 560 } ]
    }
  ]
}
```

- `views` is optional and last. It is written only when the board has at least one view other than Main.
- Key order in a view: `id, name, pos, frames, laneDir, lanes`, with `laneDir` and `lanes` only when the view has lanes (as on the board).
- `pos` maps a card id to `[x, y]`. A card missing from `pos` is drawn at its Main position (`cards[].x/y`). So a card that Claude or another view adds needs no entry in every view.
- `frames` and `lanes` use exactly the board's Frame and Lane formats and `clean()` rules.

`clean()` rules for `views` (all new; a board without valid views cleans exactly as before):

1. `views` that is not an array counts as none. An entry needs a string `id` not used by an earlier kept view, else it is dropped.
2. `name`: trimmed, cut to 80 characters, blank becomes `Untitled view`.
3. `pos`: entries whose key is not a card of this board, or whose value is not two finite numbers, are dropped. Numbers are rounded. Not an object counts as `{}`.
4. `frames`, `laneDir` and `lanes` are cleaned with the existing frame and lane rules, against this board's cards.
5. Frame and lane ids should be unique across the whole board, every view included, because per-viewer state is keyed by frame id (`tether-min-v1-*`). The app always makes fresh ids. `clean()` keeps its current rule of not removing duplicate frame ids (bug 12), and the board format doc says not to write them.
6. Views keep their order. With no valid views left, `views` is not written.

Size: a `pos` entry is about 25 bytes, so 300 cards in 3 extra views adds roughly 22 KB. The 256 KiB limit (bug 3) gets closer sooner. Showing "too large" instead of going view-only (fixing bug 3) is worth doing first, or alongside.

## 4. Code (row 12A, Full)

- **`src/views/views.ts`** (pure, Vitest snapshots):
  - `cleanViews(raw, cardIds)`, called from `clean()`.
  - `projectView(doc, viewId) → Board`: Main returns the document's own layout. Another view returns cards placed by `pos` (falling back to Main), plus that view's frames and lanes.
  - `storeView(doc, viewId, live) → doc`: writes the live board back into the document. Content (cards without position, links, `seq`) always goes to the top level. The layout goes to Main or to `views[i]`. A card first created in a non-Main view gets the same position in Main, since `x`/`y` are required on a card.
  - `addView(doc, fromViewId, name)` (duplicate: section 8, D3), `renameView`, `deleteView`.
- **`src/store/`**: `store.viewId` (null is Main) and `store.doc`, the full document (all views) behind the live projection. `bodyOf` saves `storeView(store.doc, store.viewId, state)`.
- **Switching views** flushes the current layout into `store.doc`, then projects the new view into `state` and renders it. Switching is not a save: nothing is written to the db, because no layout changed.
- **History**: a snapshot holds the full document plus the view id it was taken in. Undoing a step made in another view switches back to that view, so the user sees what was undone (D5).
- **Sync**: a remote body goes through `clean()`, then projects into the open view. If the open view was deleted remotely, the app falls back to Main with a toast. The three-way merge (`src/sync/` merge, row 10) merges `views` by id: card positions per entry in `pos`, frames and lanes the same way as the top level.
- **Change inbox** (row 9, not built yet): layout ops (`patchCard` x/y, frame and lane ops) get an optional `view`, and default to Main. Whichever of row 9 and row 12A is built second includes this.
- **Export and import** carry `views` through `clean()`. `docs/board-format.md` gets a Views section, the JSON Schema is regenerated, and `docs/claude-guide.md` is updated. The important rule for Claude: a whole-document `set` must carry `views` along, or every view is erased.

## 5. Interface (row 12B, Medium)

- A view switcher in the toolbar, next to the board name: "▤ Main ▾". Its menu lists the views (the open one checked), then New view, Rename, Delete. Main cannot be deleted. Deleting another view needs confirmation and offers Undo in the toast.
- On a view-only board, switching works, but new, rename and delete are disabled.
- Per viewer (localStorage, nothing saved into the board):
  - `tether-board-view-<boardId>`: the view last open on that board.
  - Pan and zoom per view: Main keeps `tether-view-v2-<boardId>` unchanged, and other views use `tether-view-v2-<boardId>.<viewId>`.
- The URL hash stays `#b-<id>`. A view in the hash can come later.
- Minimize, solo, lens, filter, tidy and fit-all act on the open view. Minimized state is keyed by frame id, so it follows each view's own frames.

## 6. Naming in code

"View" already means pan and zoom in the code (`View` type, `VIEW_KEY`). The new type is `BoardView` and the module `src/views/`. The user-facing word is "view".

## 7. Tests

- 12A: unit snapshots for `cleanViews`, `projectView`/`storeView` round trips, and "a board without views cleans byte-identical to today". The property tests in `tests/unit/sync/properties.test.ts` extend to boards with views. Merge cases cover views. e2e: create a view, move a card and add a frame there; Main is unchanged; edit a card title there and Main shows it; reload keeps both.
- 12B: e2e for the switcher, rename, delete with undo, view-only mode, and the remembered view and pan/zoom. Screenshot baselines for the toolbar change only.

## 8. Decisions for the user

- **D1. Link sides (`as`/`bs`).** They are chosen from card positions, so sides picked in Main can look wrong when cards sit elsewhere. Recommended: shared, as now (the simplest, and links stay "unchanged"). Alternative: an optional per-view `sides` override.
- **D2. Card size (`w`/`h`).** Recommended: shared (it is content). Alternative: per view.
- **D3. New view starts as.** Recommended: a copy of the open view (positions, frames and lanes, with fresh ids). Alternative: Main's positions with no frames or lanes.
- **D4. Claude and views.** Recommended: Claude may read and write views (the format is documented anyway). Alternative: read-only by convention.
- **D5. Undo across views.** Recommended: undo switches back to the view where the step was made. Alternative: clear undo history on switching.
- **D6. Order with row 9.** Build row 9 (change inbox) or row 12A first: whichever comes second adds the `view` target to layout ops.
- **D7. Mockups.** Optional: switcher mockups on the design canvas before 12B.
