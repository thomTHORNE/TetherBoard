# Proposal: board lock, advanced (per-switch locks)

Status: **deferred 2026-12-13.** The first version is the simpler whole-board lock in `docs/proposals/board-lock.md` (rows 13A, 13B, built 2026-12-23 in #30 and #31). It saves the same `lock` key, but as `"lock": true` (decision D1 there), not as the list of switch names in section 3. So this proposal **is** a format change: `true` has to keep loading, as "every switch on"; the list form needs the user's approval; and today's build keeps `lock` only when it is exactly `true`, so it would drop a list on its next save. This one is workflow map row 13C, and can start now that 13A and 13B are merged. Where it differs from the first version, the first version's decisions hold until this is taken up again; sections 3 and 6 below must then be re-read against what was built.

## 1. What a lock is

A board lock is a set of switches. Each switch stops one kind of change on the board, for the user, for every other viewer, and for Claude's change inbox. The user picks the switches:

| Group | Switch | Stops |
|---|---|---|
| Cards | `card.create` | New card: N, double-click, `#add-image`, paste or drop an image |
| | `card.edit` | Title, description (checkbox toggles included), status and `done` (keys 1–4), tags, resize, image pins and notes |
| | `card.delete` | Delete or Backspace on cards, a card's delete control |
| | `card.move` | Dragging cards, Tidy, nudging |
| | `card.links` | Relationship lines: connect, reverse, style, label, delete a link |
| Frames | `frame.create` | `#add-frame`, F |
| | `frame.edit` | Title, frame status |
| | `frame.delete` | Delete frame (frame menu, keys) |
| | `frame.move` | Dragging a frame |
| | `frame.members` | Dropping cards into a frame, Alt at the drop, `.card-out` |
| Lanes | `lane.create` | `#add-lane`, L, sub-lanes from `#lane-plus` |
| | `lane.edit` | Rename, direction (`laneDir`) |
| | `lane.delete` | Delete lane (and its sub-lanes) |
| | `lane.move` | Moving a lane or sliding a sub-lane |

"Lock everything" turns every switch on. Per-viewer actions are never locked: pan, zoom, selection, filter, lens, minimize, Solo, theme, peek, Copy reference, link jumps.

Locking is a guard against accidental change, not access control: anyone who can edit the board can unlock it. The artifact `db` has no per-person permissions to build anything stronger on.

## 2. One rule for side effects

An action runs only if **every** locked switch it would touch is off. Examples:

- Deleting a card that has links needs `card.delete` and `card.links`; if the card is in a frame, `frame.members` too.
- Dragging a frame moves its cards: needs `frame.move` and `card.move`.
- Tidy moves cards out of nothing else: needs `card.move` only.
- Deleting a frame keeps its cards: needs `frame.delete` (and `frame.members` is not touched, since the frame goes away whole).
- A frame's fitted box that `renderFrames` rewrites after a card moves is derived, not an edit: it is exempt from `frame.move`.

When an action is refused, the gesture does not start (no drag that snaps back), and a toast names the lock: "Locked: card links". Controls for a locked action are disabled, with the lock as their tooltip.

## 3. Saved format (needs approval: a format change)

One optional key, last in the board (after `views`, if board views land first):

```json
{ "name": "Launch plan", "createdAt": 1765000000000,
  "cards": [], "seq": 0, "frames": [], "links": [],
  "lock": ["card.move", "card.links", "frame.members"] }
```

`clean()` rules (new; a board without a lock cleans byte-identical to today):

1. Not an array counts as no lock.
2. Keep only the known switch names from section 1; drop the rest and duplicates.
3. Write them in the order of section 1, so two equal locks are equal text (sync, merge and history compare text).
4. Empty after cleaning: the key is not written.

An older build of the app drops `lock` on its next save (unknown keys are dropped). That only matters if two versions of the page edit one board.

## 4. Pure logic: `src/lock/lock.ts`

- `LOCK_KEYS` (the switch names, in order), `cleanLock(raw)`, called from `clean()`.
- `isLocked(lock, key)`, and `needs(action, board, target)` → the switches an action touches (section 2), so the UI asks one question per gesture.
- `violations(lock, before, after)` → the locked switches a change between two boards breaks, by diffing cards, links, frames and lanes by id. This is the backstop used by undo, redo and the change inbox, so they need no list of their own.

## 5. Where the lock applies

- **UI gestures** (row 13B): each feature asks `needs()` before it starts. `store.readOnly` checks stay as they are; a view-only board shows no lock controls at all.
- **Undo and redo:** a step whose target breaks the current lock is refused with the toast and stays on the stack. The lock is not part of undo history: snapshots leave `lock` out, so undo never unlocks.
- **Change inbox** (row 9): before applying, `violations(lock, before, after)`; a non-empty result rejects the whole change (all or nothing, as now) with reason `locked: <switch>`. Claude sees it on the change document.
- **Remote whole-document writes** (another viewer, or Claude writing `boards/<id>`) can't be refused: the app only sees the result. The format doc tells Claude to read `lock` and respect it, and to change `lock` only when the user asks.
- **Lock changes** arrive by sync like any other field, and are merged as one value (the user's side wins, as for other conflicts in `sync/merge.ts`).
- **Import and export** carry `lock` through `clean()`.
- **Board views** (rows 12A–12B, if built): the lock is per board, not per view; switching views is never locked; creating or deleting views is outside this proposal.

## 6. Interface (row 13B)

- A padlock button in the toolbar opens a lock panel: "Lock everything", then three groups (Cards, Frames, Lanes) of checkboxes with the labels from section 1. Turning a switch on or off saves immediately.
- When any switch is on, the button shows a filled padlock and the count; when all are on, "Locked".
- Disabled controls (add card, add frame, add lane, Tidy, delete buttons, menus' rows) show the lock in their tooltip.
- Mockups for the panel, the toolbar button and a refused-action toast come first, then the design pass (`CLAUDE.md`). The toolbar is getting its own redesign, so the button's place there is open (D5).

## 7. Docs and checks

- `docs/board-format.md`: a Lock section (fields, `clean()` rules, "respect it; change it only when asked"), the change inbox `locked:` reason, key order. `npm run schema:check` after `scripts/schema/generate.mjs`.
- `docs/claude-guide.md`: feature map row, the switches in the glossary ("freeze", "protect", "read only" → lock), the trap "undo never changes the lock".
- `docs/architecture/modules.md`: `src/lock/`.
- Page size: the panel and checks should cost a few KB; the budget is 260,000 bytes (`check:dist`).

## 8. Tests

- 13A, unit: `cleanLock` snapshots, "a board without `lock` cleans byte-identical to today" over the existing fixtures, `needs()` for every action in section 2, `violations()` per switch, history snapshots without `lock`, change inbox rejecting a locked op for each op kind.
- 13B, e2e: per group, lock each switch and check its gestures are refused and its controls disabled while other switches still work; "Lock everything"; undo of a pre-lock change is refused; a lock written by another viewer applies live; view-only shows no lock controls. Screenshot baselines for the toolbar and panel, from CI only.

## 9. Decisions for the user

- **D1. Shared or per viewer.** Recommended: saved in the board, shared with every viewer and with Claude (needs the format change in section 3). Alternative: per viewer in `localStorage`, no format change, but Claude and other viewers ignore it.
- **D2. Per-item locks.** Recommended: board-wide switches first, as listed. A later step could lock chosen cards, frames or lanes (`locked: true` on the item), a second format change.
- **D3. "Lock everything".** Recommended: stored as every switch name, so its meaning never grows. Alternative: a stored `"*"` that also covers switches added later (views, tags…).
- **D4. Side effects** (section 2). Recommended: strict, every touched switch must be off. Alternative: only the action's own switch counts (deleting a card then removes its links even when links are locked).
- **D5. Mockups.** Panel, toolbar button and toast on the design canvas before 13B; where the button sits depends on the toolbar redesign.
- **D6. What else counts as `card.edit`.** Recommended as in section 1: status, tags, resize and image pins all count. Alternative: separate switches for status or tags.
