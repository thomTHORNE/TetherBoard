# Workflow map

Which workflow each planned feature uses (`CLAUDE.md`, Workflow). Every feature has a row here before its development starts.

- **Proposed**: Claude's recommendation, waiting for the user. Development does not start.
- **Agreed**: the user agreed. Claude uses this workflow for the feature without being asked again. A trigger phrase in the user's message ("use medium agentic workflow", "use full agentic workflow") still overrides it for that task.
- A row is added as Proposed whenever a feature is planned. Only the user moves it to Agreed, or changes an Agreed row.
- When the feature's pull request merges, the row stays, with its PR, as a record.

Workflows: **Light** (this session alone), **Medium** (light plus one reviewer agent), **Full** (test writers, developer and reviewer agents). Details: `CLAUDE.md` and `docs/agentic-workflow.md`.

## Frame minimizing and status (planned 2026-12-10)

Mockups: the design canvas "TetherBoard: frame minimizing and card status mockups". PRs are opened in this order, each after the previous one merges.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 1 | Speed fix: measure cards once per redraw, stop redrawing every link and frame on each keystroke and drag move | Light | The look stays the same; every existing test and screenshot guards it, and a new check counts re-layouts per drag move | Agreed | [#7](https://github.com/thomTHORNE/TetherBoard/pull/7) |
| 2 | Minimize a frame: summary and chip tiles, toggle on the tile, peek, filter matches; saved per viewer | Medium | Rendering frames saves their size into the board; a minimized frame must never save its tile size | Agreed || [#8](https://github.com/thomTHORNE/TetherBoard/pull/8) |
| 3 | Solo one frame | Light | Per viewer; nothing is saved into the board | Agreed || [#9](https://github.com/thomTHORNE/TetherBoard/pull/9) |
| 4 | Card status and frame status (both approved format changes; a Done or Dropped frame changes how its cards look, not their own status) | Full | Board format change: `clean()` drops unknown fields on save, so a mistake silently erases status from saved boards | Agreed | [#10](https://github.com/thomTHORNE/TetherBoard/pull/10) |
| 5 | Lens: All, Current, Focus | Light | Per viewer; nothing is saved into the board | Agreed | [#11](https://github.com/thomTHORNE/TetherBoard/pull/11) |

## Board lanes (planned 2026-12-11)

Mockups: screens 9 and 10 on the same design canvas. Saving format agreed 2026-12-11: optional `laneDir` and `lanes` at the end of the board (`docs/specs/lanes.md`).

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 6A | Board lanes: saving format (lanes and sub-lanes), drawing, place, title, rename, move, delete | Medium | Lanes are low-value, but saving them changes `clean()`, which every board passes through: one reviewer checks old boards come through unchanged | Agreed | [#12](https://github.com/thomTHORNE/TetherBoard/pull/12) |
| 6B | Sub-lanes: hover +, drag to create, slide along the parent, nested sub-lanes | Light | Interaction only: no format or saving change | Agreed | [#13](https://github.com/thomTHORNE/TetherBoard/pull/13) |

## Claude guide (requested 2026-12-11)

The user's request for change set the workflow to Light.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 7 | Feature guide for Claude Code: `docs/claude-guide.md`, embedded in `dist/index.html` as an inert block, a `check:dist` check and a sync test | Light | Docs and build only: no change to app behaviour, the board format, keys or ids | Agreed | [#14](https://github.com/thomTHORNE/TetherBoard/pull/14) |
| 8 | Embed `docs/board-format.md` in the page as `#claude-board-format`, stamp both blocks with `data-commit`, size budget 245,000 | Light | Build and docs only; the user chose option A (whole file, budget raised) | Agreed | [#15](https://github.com/thomTHORNE/TetherBoard/pull/15) |

## Agent change inbox (proposed 2026-12-11)

Design: `docs/proposals/agent-change-inbox.md`. Step 0 (a spike on the real platform, no merged code) comes before row 9. Approved by the user on 2026-12-12: the db path `boards/<id>/changes/<changeId>`, the change-document format, and a size budget of about 255,000 bytes. Scope: one person and Claude per board, so lease-guarded saves (formerly row 11) are dropped.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 9 | Change inbox: agents write small change documents; the open app applies them on top of local state, saves, then acknowledges | Full | Changes saving and sync and adds a saved db path; a mistake loses user or agent edits | Agreed | |
| 10 | Merge parked remote bodies instead of replacing local state (fixes bug 50) | Full | Changes how remote bodies replace local state; bug 50 is a data-loss bug | Agreed | |

## Design fixes: match the approved mockups (planned 2026-12-13)

A design audit found that the features from minimized frames on follow their written specs but not the approved mockups. Each difference has an ID (7A-1, 7B-6 and so on); the audit's groups 7A–7D are rows 11A–11D here, because rows 7–10 were already taken. Decisions: tiles keep the generic "N done · M open" (D5); during Solo the other frames keep their own tile style (D3); a tile's hover shows the style toggle and a ⋯ menu button, the chevron opens it, and Delete moves into the frame menu (D4). The toolbar is left out: it gets its own redesign. The size budget rises to 270,000 bytes for rows 11B–11D (user decision, 2026-12-13). Each row gets the design pass (`CLAUDE.md`). One PR per row, each opened after the previous one merges.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 11A | Tiles (audit 7A): chevron, plain count, bar at the bottom, tint and stacked edge, 264 px, hover toggle and ⋯, fitted chips, status chips, filter match line and "no match", peek dots; Delete frame in the frame menu (7B-4) | Light | Visual and per viewer: no format, saving or sync change | Agreed | [#18](https://github.com/thomTHORNE/TetherBoard/pull/18) |
| 11B | Frames (audit 7B): open header "⌄ Title · N cards", status badge after the title, Dropped, Focus and Done looks, frame menu header, highlighted row and plain shortcuts, Solo tint, no trash icon on open frames | Light | Visual only: no format, saving or sync change | Agreed | [#19](https://github.com/thomTHORNE/TetherBoard/pull/19) |
| 11C | Card status (audit 7C): "● Focus · #n" and its halo, the Dropped look, the status menu's header, icons, highlighted row and plain digits | Light | Visual only: no format, saving or sync change | Agreed | [#21](https://github.com/thomTHORNE/TetherBoard/pull/21) |
| 11D | Lanes (audit 7D): ┬ icon, placing hint and dashed guide, title-field hint, selected lane halo and pill ring, 36 px tool bar with move handle and red delete | Light | Visual and interaction only: no format, saving or sync change | Agreed |[#22](https://github.com/thomTHORNE/TetherBoard/pull/22) |

## Board views (proposed 2026-12-13)

Design: `docs/proposals/board-views.md`. The saving format (an optional `views` key at the end of the board) and decisions D1–D7 need the user's approval. Row 12B starts after 12A merges.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 12A | Board views: saving format (`views`), `clean()`, projecting the open view into `state` and storing it back, history, sync and three-way merge, export and import, board format doc, schema, Claude guide | Full | A board format change on the save path: `clean()` drops unknown keys and every save now comes from a projection, so a mistake moves cards in other views or erases views | Proposed | |
| 12B | Views interface: toolbar switcher, new, rename and delete with undo, remembered view and pan/zoom per view, view-only behaviour | Medium | Creating and deleting views writes into saved boards; one reviewer checks that switching never writes and never moves cards in another view | Proposed | |

## Board lock (decided 2026-12-23)

Design: `docs/proposals/board-lock.md`, the first version: the Edit/Read switch (`#mode`) is a whole-board lock. Mockups L1–L3 (switch, chip, refusal note) and Desktop 8 (the action list while locked) on the toolbar canvas. Decided by the user on 2026-12-23: the format `"lock": true` at the end of the board; only the user locks and unlocks; Claude's changes to a locked board are rejected with `locked`; renaming and deleting a locked board are blocked; the action list row has no key; the size limit is removed first. Row 13B starts after 13A merges. The per-switch lock is `docs/proposals/board-lock-advanced.md`, row 13C, deferred until 13A and 13B merge.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 13A | Board lock: saving format (`"lock": true`), pure `src/lock/`, the lock in `store.meta` and every `bodyOf()` caller, merge, `canEdit()` across the guards, `setLocked()`, change inbox rejecting while locked, export and import, board format doc, schema, Claude guide | Medium | An additive format change on the save path: one missed `bodyOf()` or `store.meta` caller silently drops the lock; one reviewer checks old boards save byte-identical and that undo never changes the lock | Agreed | [#30](https://github.com/thomTHORNE/TetherBoard/pull/30) |
| 13B | Lock interface: Edit/Read switch, "Locked for everyone" chip, refusal note, the action list while locked, board list padlock, design pass against mockups L1–L3 and Desktop 8 | Light | Interaction and visuals only; the format and the guards are done in 13A, the switch only calls `setLocked()` | Agreed | [#31](https://github.com/thomTHORNE/TetherBoard/pull/31) |
| 13C | Per-switch lock (`board-lock-advanced.md`): the switches menu (mockup L4), side effects, `needs()` and `violations()` | Medium | Writes into saved boards and changes what each gesture may do; needs its own format change | Deferred | |

## Desktop toolbar (agreed 2026-12-22)

Design: `docs/proposals/toolbar.md`, mockups Desktop 1–3 on the toolbar canvas. The user agreed the rows (T1) on 2026-12-22; T2–T4 follow the recommendations unless the user says otherwise. PRs are opened in this order, each after the previous one merges. Independent of the board lock (rows 13A, 13B). The mobile toolbar is a later redesign.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 14A | Search: cards, filters, frames, lanes, links, image notes and boards in one result list, in today's filter bar (Desktop 3) | Light | Only reads the boards already in memory; pure logic with unit tests | Agreed | [#23](https://github.com/thomTHORNE/TetherBoard/pull/23) |
| 14B | The field at rest: "Showing" with lens, Solo and filter chips, long values, "+N" (Desktop 1) | Light | Per-viewer display only; filter and lens rules don't change | Agreed | [#27](https://github.com/thomTHORNE/TetherBoard/pull/27) |
| 14C | Space and the action list: the tools, lens, theme and zoom move into the field, planned rows greyed, the edge cleared (Desktop 1, 2) | Light | Moves controls and calls the same functions; nothing new is saved. About 25 end-to-end files need a helper to reach the moved controls | Agreed | [#28](https://github.com/thomTHORNE/TetherBoard/pull/28) |

## Contributed cards (agreed 2026-12-23)

Design: `docs/proposals/contributed-cards.md`, mockups Letterhead 1–7 on the toolbar canvas, approved by the user on 2026-12-23. Cards an AI agent adds carry a grey "Contributed" band. The user approved the saved format (`"contributed": true` on a card), the neutral toast and both rows on 2026-12-23. Row 15B starts after 15A merges.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 15A | Contributed mark: saving format, `clean()`, marking in the change inbox's `addCard`, kept through merge and remote bodies, board format doc, schema, Claude guide | Medium | An additive format change on the save path: `clean()` drops unknown keys, so one missed place silently loses the mark; one reviewer checks old boards save byte-identical | Agreed | [#34](https://github.com/thomTHORNE/TetherBoard/pull/34) |
| 15B | Letterhead: the band on cards in every state, the label in the peek list and search rows, a neutral change toast, design pass against Letterhead 1–7 | Light | Visual only: the format and saving are done in 15A | Agreed | [#35](https://github.com/thomTHORNE/TetherBoard/pull/35) |

## Scanner (planned 2026-12-23)

Design: `docs/proposals/scanner.md`, mockups Desktop 6 and 6b on the toolbar canvas, with a playable prototype. The user approved the behaviour and the look on 2026-12-23. Desktop only.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 16 | Scanner: Space, X; captured pointer with adaptive glide, crosshair, two contour heatmaps lit by the crosshair, arrow-key jumps, filter, design pass against Desktop 6 and 6b | Light | Changes only the viewer's own view: no format, saving or sync change, and tests check that it never writes the board | Agreed | [#40](https://github.com/thomTHORNE/TetherBoard/pull/40) |
| 16B | The lit waves, solid edges and plus are in the text's colour instead of the accent's blue; design pass against Desktop 6c, B | Light | Only colours in the Scanner | Agreed | [#50](https://github.com/thomTHORNE/TetherBoard/pull/50) |

## Links and Focus sidebar (agreed 2026-12-23)

Design: `docs/proposals/links-focus-sidebar.md`, mockups Desktop 5A and 5C on the toolbar canvas. The user chose the layout (5A, one sidebar with both lists) on 2026-12-23. Row 17B starts after 17A merges.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 17A | Sidebar: the selected card's links and the Focus list, S key and action row, hover and click to fly, folding, touch, design pass against 5A and 5C | Light | Per viewer and read-only: no format, saving or sync change | Agreed | [#39](https://github.com/thomTHORNE/TetherBoard/pull/39) |
| 17B | Remove the `.link-jump` arrows, their code and `link-jump.spec.ts` | Light | Only removes a control the sidebar replaces; nothing saved changes | Agreed | [#41](https://github.com/thomTHORNE/TetherBoard/pull/41) |
| 17C | The rows' dot shows the card type; Focus is a blue ring around it, done a tick, no type a hollow dot; design pass against 5D (option A) and 5E | Light | Only how the sidebar looks: it still only reads the board | Agreed | [#47](https://github.com/thomTHORNE/TetherBoard/pull/47) |

## Card comments (agreed 2026-12-24)

Design: `docs/proposals/card-comments.md`, mockups on the canvas "TetherBoard card comments". The user settled the look and behaviour, and approved the saved format (`comments` and `commentsResolved` on a card) and these rows, on 2026-12-24. Each row starts after the one before it merges. Rows 18–23 are taken by the code cleanup proposal ([#45](https://github.com/thomTHORNE/TetherBoard/pull/45)).

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 24A | Comments: saving format, `clean()`, `addComment` and `editComment` in the change inbox, merge, undo that leaves comments alone, board format doc, schema, Claude guide | Full | Changes the format, merging, the inbox and undo together, and Ctrl+Z can't bring back a comment a mistake drops | Agreed | [#51](https://github.com/thomTHORNE/TetherBoard/pull/51) |
| 24B | The tab on the card and the popover: write, edit, delete, resolve, new, copy message, phone sheet, design pass | Light | Interaction and visuals only: every write goes through the functions 24A tested | Agreed | [#53](https://github.com/thomTHORNE/TetherBoard/pull/53) |
| 24C | Comments and Open comments in the sidebar, the expand button, the filter, design pass against G1 | Light | Reads the board and calls the same functions; nothing new is saved in it | Agreed | [#55](https://github.com/thomTHORNE/TetherBoard/pull/55) |
| 24D | Search finds the text of comments, resolved ones too, and Enter opens the conversation at that comment (agreed 2026-12-27) | Light | Only reads the board in memory: no format, saving or sync change | Agreed | [#62](https://github.com/thomTHORNE/TetherBoard/pull/62) |

## Duplicate cards and copy pictures (agreed 2026-12-25)

Design: `docs/proposals/duplicate-and-copy-image.md`; the user agreed its decisions D1–D6 and rows 25A–25D on 2026-12-25. Each row starts after the one before it merges.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 25A | Duplicate the selected cards: D, the number's menu, the action list; links between the copies, same frame, one undo step | Light | Only adds cards, the way New card does, and one undo removes them: no format, saving or sync change | Agreed | [#57](https://github.com/thomTHORNE/TetherBoard/pull/57) |
| 25B | Copy an image card's picture to the clipboard: button on the picture, Ctrl/Cmd+C, the number's menu | Light | Only reads the board: nothing is saved | Agreed | [#58](https://github.com/thomTHORNE/TetherBoard/pull/58) |
| 25C | Larger animated GIFs stay animated, up to 10 MB inside Claude, with a message above that | Light | Changes only which file is stored for a new picture: no format or sync change | Agreed | [#59](https://github.com/thomTHORNE/TetherBoard/pull/59) |
| 25D | Paste a picture on touch screens: a "Paste picture" row opens a box to long-press | Light | Adds a card through the existing image code: no format, saving or sync change | Agreed | [#60](https://github.com/thomTHORNE/TetherBoard/pull/60) |

## Card descriptions (agreed 2026-12-25)

Requested by the user after opening the Stem board. Saved descriptions stay the same plain strings: only how they are drawn and edited changes.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 26A | Descriptions: fenced code blocks, tables with whole words that scroll sideways when too wide, links to files shown by their label, `####` headings and `---` rules; comments get the same | Light | Only how saved text is drawn: no format, saving or sync change | Agreed | [#61](https://github.com/thomTHORNE/TetherBoard/pull/61) |
| 26B | Clicking a formatted description puts the caret where the click was, not at the end | Light | Interaction only: no format, saving or sync change | Agreed | [#61](https://github.com/thomTHORNE/TetherBoard/pull/61) |
| 26C | A shortened description fills a card resized taller, line by line, and "Show more" hides once the whole description fits | Light | Only how a description is drawn in its card: the card's saved size, the format, saving and sync stay the same | Agreed | [#64](https://github.com/thomTHORNE/TetherBoard/pull/64) |

## Board sheets (agreed 2026-12-28)

Design: `docs/proposals/board-sheets.md`, mockups on the canvas "TetherBoard board sheets". The user approved the screens, the saving format (a new `groups` collection; board documents don't change), decisions D1–D6 and these rows on 2026-12-28. Each row starts after the one before it merges.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 27A | Board sheets: saving format (`groups`), reading, writing and sync of groupings, local storage, export and import, board format doc, schema, Claude guide | Medium | A new saved document beside the boards, and changes to loading and import; one reviewer checks that no grouping action writes a board. Not full: a mistake can lose a grouping, not cards | Agreed | [#66](https://github.com/thomTHORNE/TetherBoard/pull/66) |
| 27B | Sheets interface: breadcrumb and sheet menu, grouped boards list, group, manage and ungroup, lock wording, design pass against 1–4b | Medium | Adds, takes out and deletes sheets; one reviewer checks that only Delete sheet can remove cards | Agreed | [#67](https://github.com/thomTHORNE/TetherBoard/pull/67) |
| 27C | Search finds cards on the other sheets of the open board, design pass against 5 | Light | Only reads boards in memory: no format, saving or sync change | Agreed | [#69](https://github.com/thomTHORNE/TetherBoard/pull/69) |

## Links between sheets (agreed 2026-12-29)

Exploration: `docs/proposals/links-between-sheets.md`, mockups on the canvas "TetherBoard board sheets", pages "Links between sheets" "Links, round 2: external cards", "Links, round 3: the drawer", "Links, round 4: like comments" and "Links, round 5: the pin". The user approved the look (round 5), decisions D1–D7, the saved format (section 6) and these rows on 2026-12-29. Each row starts after the one before it merges.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 28A | Links between boards: saving format (`crosslinks`), reading, writing and sync, local storage, export and import, board format doc, schema, Claude guide | Medium | A new saved document beside the boards, and changes to loading and import, as 27A; one reviewer checks that no link action writes a board. Not full: a mistake can lose a link, not cards | Agreed | [#74](https://github.com/thomTHORNE/TetherBoard/pull/74) |
| 28B | Pin, preview and panel: read, follow and come back, make, label, direction, delete with Undo, deleted cards; dark and phone; design pass against 33a–38a, 38c, 40 and 41 | Light | Writes only link documents, through 28A's reviewed code; no format, board saving or sync change | Agreed | [#75](https://github.com/thomTHORNE/TetherBoard/pull/75) |
| 28C | Drag into empty space opens the panel, and the sidebar lists links to other boards; design pass against 38b and 39 | Light | Interaction and display only: a link to a card on the same board is made as today | Agreed | [#77](https://github.com/thomTHORNE/TetherBoard/pull/77) |

## Change files (agreed 2026-12-29)

Design: `docs/proposals/change-files.md`, mockups on the canvas "TetherBoard change files". The user agreed to both rows on 2026-12-29 (as 28A and 28B in the conversation; 28 is taken by links between sheets). The user approved the mockups the same day. 29B starts after 29A merges.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 29A | Import a change file into one board: preview, apply as one undo step, report for the agent, design pass against 1–3c | Full | It writes into saved boards, where a mistake can lose content; the user asked for the full workflow | Agreed | [#71](https://github.com/thomTHORNE/TetherBoard/pull/71) |
| 29B | Export one board: for an agent (instructions, no pictures) and complete with pictures, design pass against 4 and 4b | Light | Only reads the board | Agreed | [#72](https://github.com/thomTHORNE/TetherBoard/pull/72) |

## Code cleanup (proposed 2026-12-24)

Findings and evidence: `docs/proposals/code-cleanup.md` (its IDs are used here). In this order, one pull request per bug or change, each after the previous one merges. Rows 19–23 must not change behaviour, except where the row says so.

| # | Feature | Workflow | Why | Status | PR |
|---|---|---|---|---|---|
| 18A | Lost edits: bugs 67, 59, 60 and 61 | Medium | Saving: a mistake loses user data, so a reviewer checks that each new test fails without its fix | Proposed | |
| 18B | Wrong-board Undo and interrupted lane drags: bugs 63 (with 2) and 64; a malformed change that stops the inbox: bug 72 | Medium | Undo writes into saved boards, and 64 changes when remote edits apply | Proposed | |
| 18C | Wait for the confirmed board before the first save: bug 62 | Full | Changes the start of sync and needs a decision on offline use | Proposed | |
| 19 | Safety net: doctype in the build (S1), checks that can fail (S2), field round trip (S3), lint boundaries (S4), Node test environment (S5), CI (S6) | Light | Tests and tooling; only S1 touches the build, and it matches what is already published | Proposed | |
| 20A | Redraw speed: batch measuring, frame drag, layout-count tests (P2, P3, P6) | Medium | Drawing writes frame boxes and link sides into saved boards | Proposed | |
| 20B | Moving link dashes, lanes while panning, connect and resize cursor (P1, P4, P5) | Light | Display only; P1 needs the user's choice of look | Proposed | |
| 21 | Shared drag, menu and selection code, file splits (A2–A9) | Medium | Moves code that writes saved boards, across several features; A9 is a small visible change | Proposed | |
| 22 | One save-session module (A1) | Full | Restructures the save path; only after 18A–18C are merged | Proposed | |
| 23 | Removals (R1–R6), snapshots last | Light | Unused code, comments, docs and test storage; the app behaves the same | Proposed | |
