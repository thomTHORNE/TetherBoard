# Proposal: desktop toolbar (one field)

Status: **rows 14A, 14B and 14C agreed 2026-12-22** (T1 in section 10). T2–T4 follow the recommendations unless the user says otherwise.

Mockups: artboards Desktop 1, 2 and 3 on the design canvas "TetherBoard toolbar options" (https://claude.ai/artifact/JyPDvycGgjhTWnFxQv5ctd). The other artboards show how later features would fit; they are not part of this proposal. The mobile toolbar is a separate, later redesign.

Nothing here changes a saved board. The view (lens, filter, Solo) stays per viewer, as today.

## 1. What changes

Three things stay on the top edge: the board name with its save status (left), one field (centre), and the Edit/Read switch (right). The field does what the row of buttons, the filter bar and the lens do today.

| Field state  | Opened by                        | What it is for                               | Artboard  |
| ------------ | -------------------------------- | -------------------------------------------- | --------- |
| At rest      | —                                | Says what the view is showing                | Desktop 1 |
| Action list  | Space                            | One key runs an action                       | Desktop 2 |
| Search       | Space again, a click, a tap, Tab | Finds anything on the board, adds to the view | Desktop 3 |

## 2. The field at rest

- **No icon.** A magnifier would say "search only". With nothing set, the field reads "Do, find or show" and shows the Space key. The magnifier appears only in the search state, where it is true.
- **The composed view.** When a lens, Solo or a filter is on, the words give way to "Showing" and one chip per part, then the number of cards that match the filter. Order: lens, Solo, then filters in the order they were added. A lens or Solo chip is grey with an eye, because it fades or hides the rest. A filter chip has its tag's colour, because it rings cards. Each chip's × removes that part.
- **Long values.** The field is one line and 480 px wide (narrower when the window is). It never wraps, scrolls or grows. A chip is at most 140 px wide and ends in "…"; its `title` has the full name.
- **More than fits.** Chips that don't fit fold into "+N". Clicking it opens search, where a "Showing" row lists every part in full, wraps, and lets each be removed. Scrolling was rejected because it hides that a filter is on; wrapping, because it covers the board and moves the edge.
- The board name and the status text also end in "…" before they reach the field.

- **Leaving the search drops its text**, so the field never mixes a half-typed word with what the view shows.
- **Narrower windows.** The field is 480 px wide from 1280 px on, then 37.5% of the window. Below 1100 px the word "Showing" is left out, so that whole chips fit; below 760 px see section 7.
- The "No Focus cards yet" hint stands after the chips and gives way to them.

Several filters keep today's meaning: a card matches if it has **any** of them (`matchesFilter`). The "Showing" row says "any of".

## 3. The action list

Space opens it; the next key runs a row and closes it. V steps the lens and keeps the list open, so the choice can be seen.

| Group         | Row                                                        | Key                       | Today                                 |
| ------------- | ---------------------------------------------------------- | ------------------------- | ------------------------------------- |
| Make          | New card                                                   | N                         | `#new-card`, N                        |
|               | Frame                                                      | F                         | `#add-frame`, F                       |
|               | Lane                                                       | L                         | `#add-lane`, L                        |
|               | Image                                                      | I                         | `#add-image`                          |
| Arrange       | Undo, Redo                                                 | Ctrl Z, Ctrl Shift Z      | `#undo`, `#redo`                      |
|               | Tidy                                                       | click                     | `#tidy`                               |
| Find and show | Search                                                     | Space                     | `#filter-input`                       |
|               | Show: All, Current, Focus                                  | V                         | `#lens`                               |
|               | Fit the board                                              | 0                         | `#zoom-fit`                           |
|               | Links and Focus list (row 17A)                             | S                         | `#side-toggle`                        |
|               | Zoom                                                       | click                     | `#zoom-out`, `#zoom-level`, `#zoom-in` |
|               | Scanner                                                    | X                         | `#scanner`                            |
| Board         | Boards, export, import                                     | B                         | `#board-btn` and its panel            |
|               | Theme                                                      | click                     | `#theme-btn`                          |
|               | Install app (only when offered)                            | click                     | `#install-app`                        |

- **Planned rows** (grey, with the word "Planned") stood here for features that weren't built. The user had the last two, Link selected cards and Changes from outside, removed on 2026-12-24, so the list shows only what works.
- **Not available now** (nothing to undo, a view-only board) is also grey but keeps its key, so the two can be told apart.
- The lens, zoom and theme keep the list open, so the result can be seen and pressed on.
- The Space key shown in the field is a button that opens the list, for the mouse and for touch.
- Today's single keys (N, F, L, M, 1–4, Delete, Ctrl Z and the rest) keep working without Space.

## 4. The Space key

Space is free: nothing in `src/` uses it. "Press twice" is a state, not a timing: the second Space searches however long after the first it comes.

| Focus or situation                        | Space does                                        |
| ----------------------------------------- | ------------------------------------------------- |
| The board, or nothing                     | Opens the action list                             |
| A card text, title or any other text box  | Types a space                                     |
| A button that was **clicked**             | Opens the action list                             |
| A button reached with Tab                 | Presses it, as browsers and screen readers expect |
| An open menu or popover                   | Belongs to that menu                              |
| A drag in progress                        | Nothing                                           |
| Space held down (`e.repeat`)              | Counts once                                       |

The clicked-button row needs care. Today a click leaves focus on the button, and Space presses it again (checked in the built app: Theme changes twice). `:focus-visible` can't tell the two apart at `keydown`, because the key press itself turns it on. Recording it at `focusin` does work; both cases were checked in Chromium. Row 14C tests both.

The action list takes focus itself, not the text box, so a letter runs a row and touch keyboards stay closed. Opening the field keeps the selection, so Frame still frames the selected cards. Esc in search clears the text, then closes; Esc in the action list closes. Neither reaches the board's own Esc.

One consequence: holding Space to pan, as some canvas apps do, can't be added later.

## 5. Search categories

Can they be built reliably? Yes. The open board and every other board's document are already in memory (`store.state`, `store.boards`), so search needs no request, no index and no format change. A test search over 2,000 cards of about 85 words each took 8 to 14 ms per key press.

| #   | Category    | Finds                                    | Enter                            | Built from                                                  |
| --- | ----------- | ---------------------------------------- | -------------------------------- | ----------------------------------------------------------- |
| 1   | Go to       | `#12`, `#12.3`                           | Goes to the card or image note   | Exists: `numQuery`, `goToCard`, `flashPin`                  |
| 2   | Cards       | Title, then description                  | Goes to the card                 | New match; `goToCard` exists                                |
| 3   | Filter      | Tags (type, custom) and `is:` statuses   | Adds a chip and rings the cards  | Exists: `filterOptions`, `statusOptions`                    |
| 4   | Frames      | Title                                    | Goes to the frame or its tile    | New match and new "go to"                                   |
| 5   | Lanes       | Title                                    | Goes to the lane                 | New match and new "go to"                                   |
| 6   | Links       | Label                                    | Selects the link and centres it  | New match and new "go to"                                   |
| 7   | Image notes | Text of a marker on an image             | Goes to the card, flashes the marker | New match; `flashPin` exists                            |
| 8   | Comments    | Text of a comment, resolved conversations too; latest first (row 24D) | Goes to the card, opens its comments at that one | `goToComment` |
| 9   | Boards      | Name of another board                    | Opens it                         | New match; `openBoard` exists                               |
| 10  | Actions     | Name of a row in section 3               | Runs it                          | The action list                                             |

**Later, not offered now:** cards on other boards (the data is there, but opening a board and then going to a card needs its own design), and `by:claude` (possible since row 15A: a card an AI agent added is saved with `"contributed": true`; not planned yet).

Rules that keep it predictable:

- **The order never changes**: the table's order, and categories without a match are left out. An earlier idea, guessing from the text which category to put first, is dropped.
- Inside a category: names that start with the text, then names that contain it, then descriptions. Ties keep the board's order. At most 5 rows, then "N more", which shows them all.
- Matching ignores case and accents.
- Actions come last, so Enter on a half-typed word never changes the board while anything else matches.
- The highlight follows its row, not its position. If a sync changes the board while the list is open, Enter can't run a different row; a row whose card is gone disappears.
- Every result is written with `textContent`; the bold match is an element, never markup built from board text.

## 6. Code

| Where                                       | What                                                                                                   |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `src/search/search.ts` (new, pure)          | `search(board, boards, actions, keys, text)` returns ordered groups of rows; matching and ranking       |
| `src/filter/filter.ts`                      | Unchanged; search calls it                                                                             |
| `src/features/field/results.ts` (new)      | The text box and the results list (14A); the three states and their keys (14C)                                        |
| `src/features/field/actions.ts` (new)       | One table of actions: name, key, group, run, available, planned. The list, search and keys read it      |
| `src/features/field/view-chips.ts` (new)    | The composed view: chips, "+N", the "Showing" row                                                      |
| `src/features/filter/filter-ui.ts`          | Keeps `renderFilter`, `addFilter`, `removeFilter`; its menu moves to the field                          |
| `src/features/global/global.ts`             | Space, with the rules in section 4; the other keys don't change                                        |

**DOM ids are behaviour** (hard requirement 3). The controls keep their elements, ids and listeners and move into the field: `#new-card`, `#add-frame`, `#add-lane`, `#add-image`, `#undo`, `#redo`, `#tidy`, `#lens`, the zoom buttons, `#theme-btn` and `#install-app` become parts of rows. `#tag-filter`, `#filter-input`, `#filter-chips`, `#filter-count` and `#filter-menu` stay the field's own parts. `#status`, `#board-btn` and `#board-name` stay on the left. `#solo-chip` and `#lens-hint` move into the field. Storage keys don't change.

## 7. Rows and order

Each row is one pull request, leaves the app complete, and has its own design pass against its artboard.

1. **14A · Search.** Section 5 in today's filter bar: the pure search, the results list of Desktop 3. Nothing moves. Actions (category 9) join in 14C.
2. **14B · The field at rest.** Section 2: no icon, "Showing", lens and Solo chips, long values, "+N". Until 14C the words are "Find or show".
3. **14C · Space and the action list.** Sections 3 and 4: the tools, lens, theme and zoom move into the field, the edge is cleared (Desktop 1 and 2). The tips line shows only on an empty board.

The lock (13A, 13B) is independent and can come before or after. Until 13B merges, the switch shows Edit as on and Read as planned; a view-only board, whose status says so, shows no switch. (13B merged in #31: Read and its action list row now work.)

Below 760 px the field takes its own second row, full width. A tap opens search with the action list under it while the text is empty, there and on any touch screen, so touch loses nothing before the mobile redesign.

## 8. Risks

- **Size.** The build was 264,302 bytes before these rows, 271,077 with 14A and is just under 285,000 with 14C. The user raised the limit from 270,000 to 285,000 for all three (2026-12-22).
- **Tests.** About 100 lines in 25 end-to-end files use controls that move in 14C. They get one helper that opens the field first; what they check doesn't change.
- **Learning.** Buttons that were visible are one key away. The field's own words, the Space key shown in it, and double-click to make a card carry that.

## 9. Tests

- Unit (`src/search/`): each category, order, ranking, limits, accents, `#n.p`, markup in titles, empty and view-only boards, old boards without lanes or tags.
- Unit (`actions.ts`): every key is used once; a planned or unavailable action never runs.
- End to end: every row of the section 4 table; Space then each key; Space, Space, text, Enter for each category; Esc order; the selection survives opening; a long value and "+N" at 1280 and 900 px; a sync while the list is open; everything reachable by touch.
- Screenshots: new baselines from CI for each row, after the design pass.
- Docs: `docs/claude-guide.md` (feature map, shortcuts), `docs/architecture/modules.md`.

## 10. Decisions for the user

| #   | Decision                                                                  | Recommendation                                                                                        |
| --- | ------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| T1  | Rows 14A, 14B and 14C, in that order, all Light                           | Agree. They change no saved data, and each is guarded by tests and a design pass                      |
| T2  | Several filters: match any of them (today) or all of them                 | Keep "any". "All" can come later as a switch in the "Showing" row                                     |
| T3  | Zoom buttons leave the corner; the tips line shows only on an empty board | Yes, as on Desktop 1. The wheel, pinch and Space 0 cover zoom                                         |
| T4  | Planned rows are visible in the app itself, not only in the mockup        | Yes, as the user asked: grey, "Planned", no key                                                        |
