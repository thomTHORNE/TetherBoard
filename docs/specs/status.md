# Spec: card status and frame status (workflow-map row 4)

Approved by the user: both format changes (an optional card field and an
optional frame field), the card status design, and "a Done or Dropped frame
changes how its cards look, not their own status". Mockups: the design canvas
"TetherBoard: frame minimizing and card status mockups", screens 5 and 8.
This file is the contract between the test writers, the developer, the
doc-writer and the reviewer. Decisions marked **(O)** were made by the
orchestrator where the mockups were silent; the user may revisit them.

## 1. Data (board format)

- `Card.status?: 'focus' | 'dropped'`. Absent = not focus/dropped. Done stays
  `done: true`. Active = `done: false` and no `status`.
- `Frame.status?: 'focus' | 'done' | 'dropped'`. Absent = Active.
- `clean()` keeps a valid value and drops any other value (unknown string,
  non-string, `'active'`, `'done'` on a card) silently, as it does for other
  fields. Key order: on a card, `status` comes right after `done`; on a frame,
  `status` is the last key (after `cards`). A document without `status`
  cleans exactly as before (same keys, same order, same text).
- **(O)** A card can hold both `done: true` and a `status` if someone writes
  it so (Claude, an old client). Its effective status, by precedence:
  `dropped` > `done` > `focus` > `active`. The app never writes both: setting
  a status through the UI makes them exclusive (Focus/Dropped set `status` and
  `done: false`; Done sets `done: true` and removes `status`; Active sets
  `done: false` and removes `status`).

## 2. Pure helpers: `src/status/status.ts` (new, pure, no DOM)

```ts
export type Status = 'focus' | 'active' | 'done' | 'dropped';
export const STATUSES: readonly Status[] = ['focus', 'active', 'done', 'dropped']; // menu and key order 1–4
export function cardStatus(card: { done: boolean; status?: unknown }): Status; // precedence above
export function setCardStatus(card: Card, s: Status): void; // exclusive, mutates done/status; removes the key rather than storing undefined
export function frameStatus(fr: { status?: unknown }): Status; // 'active' unless a valid stored value
export function setFrameStatus(fr: Frame, s: Status): void; // 'active' removes the key
export function statusLabel(s: Status): string; // 'Focus' | 'Active' | 'Done' | 'Dropped'
```

## 3. Filter: `src/filter/filter.ts`

- Filter keys `is:focus`, `is:active`, `is:done`, `is:dropped` match a card
  whose **own** effective status (`cardStatus`) is that one. A frame's status
  does not count. Keys combine with tag keys as tags do today (a card matches
  if any key matches).
- New `statusOptions(input: string, keys: ReadonlySet<string>): FilterTag[]`:
  the statuses whose `is:<name>` or `<name>` starts with the trimmed,
  lower-cased input (input may start with `is:`), in STATUSES order, minus keys
  already in `keys`; empty input gives none. Each option:
  `{ key: 'is:focus', prop: 'is', label: 'Focus', color: <status colour> }`.
  `FilterTag.prop` becomes `TagProp | 'is'`; `TagProp` itself (card tags)
  does not change.
- The filter menu shows status options before tag options; choosing one adds a
  chip labelled e.g. "Focus" (title "Status: Focus"). Enter with `#number`
  still jumps to the card.

## 4. Cards (UI)

- Classes on `.card`: `st-focus`, `st-dropped` (own effective status;
  `done` keeps its existing class `done`), and `in-dropped` when the card's
  frame (frameOfCard) has status `dropped` (its own status is unchanged).
- Look: Focus = thin blue ring with a soft halo (selection keeps its thicker
  ring), and `.card-state` text "Focus" shown before the number, reading
  "● Focus · #3" in semibold blue (row 11C). Dropped (own or `in-dropped`) =
  faded, dashed outline, title struck through, no type colour; own Dropped
  (row 11C, as on the mockup) is opacity .7 with a dashed strike and a grey
  type label, and reads "Dropped · #5" (`.card-state` "Dropped" for own status
  only). The state and number sit together in `.card-meta`. Done =
  today's look, a little lighter (opacity about .8).
- Links touching a card that is Dropped (own or in-dropped) get class `faded`
  on their back and front groups (`g.lb`, `g.lf`) and label.
- **Setting it**: clicking the card's number (`.card-num`) opens a menu
  `#status-menu` (role menu) with items, in order: "Copy reference #n", a
  separator, then "Focus" (key hint 1), "Active" (2), "Done" (3), "Dropped" (4),
  each with its icon (`.st-ico`: dot, ring, square, faint ring) and the digit as
  plain text (`.kb`); the current status, tinted blue,
  is marked `aria-checked="true"` (role menuitemradio). Copy reference does what
  the number click does today. **(O)** On a view-only board the number click
  copies directly, as today (no menu).
- Keys `1`–`4` with a card selected, or several multi-selected, set that
  status on all of them as **one** undo step. Not while typing, not on a
  view-only board. Setting the status a card already has changes nothing.
- The existing checkbox keeps working: ticking sets Done (and clears
  `status`); unticking sets Active.
- Every change saves (scheduleSave) and records history like other edits.

## 5. Frames (UI)

- Classes on `.frame`: `st-focus`, `st-done`, `st-dropped`. A badge
  `.frame-badge` in the head after the title: "● Focus", "✓ Done", "Dropped";
  hidden for Active.
- Look: Focus = ring and halo around the frame; Done = lighter frame; Dropped =
  every card inside gets `in-dropped` (section 4).
- **Setting it**: the frame menu (`#frame-menu`, from `.frame-more`) gains a
  "Status" group after its existing four items: menuitemradio buttons "Focus",
  "Active", "Done", "Dropped" with the current one `aria-checked="true"`.
  Hidden on a view-only board (it edits the board; the other items stay).
  One undo step; saves.
- **Minimized style default**: a frame whose status is Done or Dropped
  minimizes to a chip, others to a summary, **unless** this viewer chose a
  style with the tile toggle. The viewer's choice is kept in the
  `tether-min-v1-<board>` record: `chip: [ids]` (chose chip) and a new
  optional `sum: [ids]` (chose summary). `src/minimize/minimize.ts`:
  - `parseMinimized` returns `{ min, chip, sum }` (`sum` = [] when absent).
  - `minimizedRecord(min, chip, frames, sum = [])` includes `sum` only when
    it is non-empty (records without it keep their current shape).
  - New `tileStyleOf(fr: Frame, chip: ReadonlySet<string>, sum: ReadonlySet<string>): TileStyle`.
  - The tile toggle stores the opposite of the frame's current style as an
    explicit choice.
- A Done chip shows "✓ all done" instead of the count, a Dropped chip "dropped"
  (a filter match count still wins). Since row 11A the Done chip's text is
  green, and a Dropped chip is faded with a dashed outline, as on the mockups. Summary tiles show the badge in the head.

## 6. Not in this change

The lens (All / Current / Focus) is row 5. Card status on markdown export and
the boards panel stays as is.
