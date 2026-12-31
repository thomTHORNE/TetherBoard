# Modules as built

How `src/` is organised: the layout, the shared types, each module's job, the store, and the risks that cut across modules. Code is named by file and function, never by line. Known bugs are in `docs/bugs.md`.

**History.** This file began as the refactor's module proposal. The full version, with the extraction order, the "v1 test setup" notes and the v1 function → module table, is archived as `docs/archive/modules-at-refactor.md`; v1's own map is `docs/archive/v1-map.md`. "v1" below means the original single-file app (the `v1` tag), whose behaviour the refactor kept.

**Pure core.** A pure module touches no DOM, holds no module-level state, and takes everything it reads as arguments. Shared mutable state lives only in `src/store/`.

Contents

1. Layout, with adjustments
2. Shared types (schema)
3. Pure modules
4. Store
5. Feature modules and `main.ts`
6. Cross-cutting risks

---

## 1. Layout, with adjustments

```
src/
  main.ts                    boot only (§5.19); imports styles/app.css first
  types/claude.d.ts          window.claude subset (harness builder): DB, Assets, Downloads, Desktop, ...
  util/                      dom.ts (query), id.ts (uid), async.ts (sleep), storage.ts (lsGet, lsSet, lsRemove), text.ts (plural), guards.ts (isRecord)
  schema/                    types.ts (incl. the `Fields` view type), constants.ts (incl. `SIDES`), keys.ts, tags.ts, clean.ts, body.ts
  geometry/                  sides.ts (re-exports `SIDES`), curve.ts, links.ts, frames.ts, view.ts, measure.ts (RectOf, PinRectOf types)
  graph/graph.ts             lineageLinks, sameEnds
  filter/filter.ts           matchesFilter, boardTags, filterOptions, numQuery
  search/search.ts           search over the board and the board list (pure; added after v1, §5.11)
  history/history.ts         stack rules (pure)
  scanner/                   travel.ts, heat.ts, jump.ts: the Scanner's maths (pure; added after v1, §3.13)
  tidy/tidy.ts               layout, snapshot, restore, easing (pure)
  groups/groups.ts           groupings of boards: which hold, what to store (pure; added after v1, §3.16)
  crosslinks/crosslinks.ts   links between boards: usable, current, orphaned (pure; added after v1, §3.17)
  sync/sync.ts               write-error, snapshot, local-store and board-order decisions (pure)
  lock/                      lock.ts, words.ts: when a board is locked, and what the lock says (pure; added after v1, §3.12)
  store/store.ts             the one `store` object, its types and the selectors (`cardById`, `hasCard`, ...)
  features/
    shell/shell.ts           status line, toast
    persistence/persistence.ts   save loop, remote apply, read-only, startLocal/startDb/finishLoad
    canvas/canvas.ts         view (pan, zoom, fit), whole-board render (syncAll, clearCanvas), rectOf
    cards/ selection/ links/ frames/ pins/ images/ tags/ boards/ io/ desktop/   one file each: cards.ts, selection.ts, ...
    filter/filter-ui.ts      filter chips, rings and count (the rules are in src/filter/filter.ts)
    field/field-state.ts     the field's three states: at rest, action list, search
    field/action-list.ts     the action list: opening, keys, closing (rows are in index.html)
    field/actions.ts         the table of actions: name, key, control
    field/view-chips.ts      what shapes the view, as chips in the field at rest and in the list
    field/results.ts         the bar's text box and results list (the rules are in src/search/search.ts)
    history/history-ui.ts    undo/redo UI (the rules are in src/history/history.ts)
    tidy/tidy-ui.ts          tidy UI (the layout is in src/tidy/tidy.ts)
    sheets/                  boards grouped as sheets: breadcrumb, menus, forms (added after v1, §5.31)
    global/global.ts         document/window-level listeners: outside press, shortcuts, resize, new-card buttons
  styles/app.css
```

| Adjustment | Reason |
|---|---|
| `src/util/` | `query`, `uid`, `sleep`, `lsGet`, `lsSet` and `plural` are each used by two or more modules and belong to none of them; `lsRemove` has one caller (boards) and sits next to its siblings. `isRecord` (`guards.ts`, `!!v && typeof v === 'object'`) is used by `features/images` and `features/io`, which each had a private copy. They hold no state. `lsGet`/`lsSet`/`lsRemove` are the only `localStorage` wrappers; `storeImage`, `localImageBytes` and `cleanImages` (all in `features/images/images.ts`) call `localStorage` directly (v1 1170, 1176, 1257, 1268) and must keep doing so (they rely on the throw, or on the key list). `deleteBoard` (v1 2698) goes through `lsRemove`; v1 called `localStorage.removeItem` inside its own `try {} catch {}`, which is the same behaviour (never throws). `clamp` and `cssId` have one user each and are private to `features/pins/pins.ts` (no `util/math.ts`; `cssId` is not in `util/dom.ts`). `features/shell/shell.ts` imports `query` from `util/dom.ts` like every other feature. |
| `src/graph/graph.ts` | `lineageLinks` (1706) and `sameEnds` (1754) are link-graph rules, not geometry or layout. Both are pure (or pure once `links` is an argument). One file (the proposed `lineage.ts`/`ends.ts` split was not made). |
| `src/filter/`, `src/tidy/`, `src/sync/`, `src/store/` | One file each (`filter.ts`, `tidy.ts`, `sync.ts`, `store.ts`), not the proposed `tags.ts`/`number.ts`, `layout.ts`/`undo.ts`, four sync files, or a separate `selectors.ts`: the selectors live in `store.ts`. |
| `features/filter`, `features/history`, `features/tidy` | The UI halves are named `filter-ui.ts`, `history-ui.ts`, `tidy-ui.ts` so that they don't share a file name with the pure module of the same name. |
| `src/legacy/bridge.ts` (removed) | The feature layer is one strongly connected import graph (archived `modules-at-refactor.md` §6.2), so while v1's script was still a single file an extracted feature had to call functions that were not yet extracted. Legacy registered them once at boot (`bindLegacy({...})`); each extraction removed entries; the persistence extraction emptied the table and deleted it. |
| `schema/keys.ts` | Storage keys and the `boards` collection name are behaviour (`CLAUDE.md` → Hard requirements); one home avoids drift. |
| `features/shell`, `features/persistence`, `features/canvas`, `features/global` | Names for the parts of v1 that are not a single board object: status/toast, the save/sync engine, the viewport, and global listeners. |
| `rectOf` in `features/canvas` (not cards) | Tidy, selection, links, frames and canvas itself call it (8 call sites outside cards). Putting it next to `syncAll` (which owns `cardEls` lifetimes) removes those modules' dependency on cards. |
| `setReadOnly` in `features/persistence` | It is entered only from write and snapshot errors (820, 3015). |

---

## 2. Shared types (schema)

Defined once in `src/schema/types.ts`. Field order in the interfaces is the key order `clean()` produces (v1-map §6.1), which is persisted behaviour.

```ts
export type Side = 'top' | 'right' | 'bottom' | 'left';
export type LinkDir = 'forward' | 'both' | 'none';
export type TagProp = 'type' | 'custom';

export interface Tag { id: string; prop: TagProp; label: string; color: string }

/** Image annotation ("marks" in the document, "pins" in the UI). Coordinates are fractions of the image box. */
export interface Pin { id: string; n: number; x: number; y: number; note: string; w?: number; h?: number }

export interface CardImage { asset: string; w: number; h: number }

export interface Card {
  id: string; x: number; y: number; title: string; desc: string; done: boolean; tags: Tag[];
  w?: number; h?: number;
  /** Always present after clean(); its key position varies (v1-map §6.1). */
  num: number;
  image?: CardImage; marks?: Pin[]; mseq?: number;
}

export interface Link {
  id: string; a: string; b: string; dir: LinkDir;
  as?: Side; bs?: Side; label?: string;
  /** Pin ids on card a / card b. */
  am?: string; bm?: string;
}

export interface Frame { id: string; title: string; x: number; y: number; w: number; h: number; cards: string[] }

/** clean() output and the live `state`. */
export interface Board { cards: Card[]; seq: number; frames: Frame[]; links: Link[] }

/** Persisted document body: bodyOf() = { name, createdAt, ...clean(s) }. */
export interface BoardDoc extends Board { name: string; createdAt: number }

export interface BoardMeta { name: string; createdAt: number }

/** One entry of the board list. `data` is the raw body (frozen when it comes from db). */
export interface BoardEntry { id: string; name: string; createdAt: number; data: unknown; unsaved: boolean }

export interface View { x: number; y: number; k: number }

export type Selection = { type: 'card' | 'frame' | 'link'; id: string } | null;
export interface PinRef { card: string; pin: string }

export interface TypeDef { name: string; color: string }
export interface FilterTag { key: string; prop: TagProp; label: string; color: string }
export interface BoardTag extends FilterTag { count: number }

export interface Point { x: number; y: number }
export interface Size { w: number; h: number }
export interface Rect { x: number; y: number; w: number; h: number }
export interface PinRect extends Rect { box: boolean }
export interface Anchor extends Point { nx: number; ny: number }
export interface Curve { d: string; mid: Point }
export interface LinkGeometry extends Curve { pa: Anchor; pb: Anchor }

/** localStorage 'tether-boards-v2'. Values are raw bodies. */
export interface LocalStore { boards: Record<string, unknown> }

export interface ExportedBoard extends BoardDoc { id: string } // key order id, name, createdAt, cards, seq, frames, links
export interface ExportFile {
  app: 'tether-board'; format: 1; exportedAt: string; boards: ExportedBoard[];
  images?: Record<string, string>; // asset id → data URL
}

/** A view of any value to read fields from (v1 reads fields off any truthy value). Used by schema, sync and persistence. */
export type Fields = { readonly [key: string]: unknown };
```

---

## 3. Pure modules

### 3.1 `schema`

- **Purpose:** the board document: types, constants, tag typing, normalisation (`clean`) and serialisation.
- **v1 functions:** `typeOf` 679, `cardType` 680, `tagKey` 681, `nameOf` 706, `clean` 709, `bodyOf` 774, `remoteBody` 776. Constants `PALETTE` 675, `SIDES` 1386 (moved here from geometry so `clean` and geometry share one), `TYPES` 678, `CARD_W`/`MIN_W`/`MAX_W`/`IMG_MAX_W`/`IMG_W` 676, keys 674/676.
- **Pure:** yes. **Shared state:** none.

```ts
// constants.ts
export const PALETTE: readonly string[];                 // 9 colours, order is behaviour (new-tag colour = PALETTE[tags.length % 9])
export const SIDES: readonly Side[];                       // ['top','right','bottom','left'], order is tie-break behaviour; shared by clean and geometry
export const TYPES: readonly (readonly [name: string, color: string])[];
export const CARD_W = 264, MIN_W = 200, MAX_W = 720, IMG_MAX_W = 1400, IMG_W = 480;
// keys.ts
export const LOCAL_KEY = 'tether-boards-v2', OLD_LOCAL_KEY = 'tether-board-v1', VIEW_KEY = 'tether-view-v2-',
  LAST_KEY = 'tether-last-board', IMG_KEY = 'tether-img-', BOARDS_COLLECTION = 'boards';
// tags.ts
export function typeOf(label: unknown): TypeDef | null;
export function cardType(card: Pick<Card, 'tags'>): Tag | undefined;
export function tagKey(t: Pick<Tag, 'prop' | 'label'>): string;
// clean.ts
export function clean(src: unknown): Board;               // never mutates src
// body.ts
export function nameOf(d: unknown): string;
export function bodyOf(name: string, createdAt: unknown, s: unknown): string;
export function remoteBody(d: unknown): string;
```

- **Risks:** key order of `num` (729, 752–753) and of every object literal; `+v || 0` coercions (`'' → 0`, `'3' → 3`, `true → 1`, `NaN → 0`); `Math.round(-0.4)` is `-0` and `JSON.stringify(-0)` is `"0"`; "fixing" the second-type-tag drop or adding id dedupe; strict-TS narrowing that changes truthiness (`c && typeof c.id === 'string'`, `t.prop !== 'custom' && !!known`); `typeOf(label)` uses `String(label || '')`.

### 3.2 `geometry`

- **Purpose:** rectangles, sides, link curves, frame bounds and view math. No DOM: measurements come in as functions.
- **v1 functions (home here):** `facing` 1366, `sidePoint` 1371, `curve` 1377, `nearestSide` 1387 (`SIDES` 1386 is in `schema/constants.ts`), `pinAnchor` 1405, `ensureSides` 1392, `linkGeom` 1410, `frameRect` 1428, `frameAt` 1435 (+ `FRAME_PAD`, `FRAME_TOP` 1421). **Pure cores (new):** `screenToWorld` (from `toWorld` 872), `zoomViewAt` (from `zoomAt` 873), `fitViewToRects` (from `fitAll` 882).
- **Pure:** yes (`ensureSides` mutates the link it is given, as v1 does). **Shared state:** none.
- **Files:** `sides.ts` (`facing`, `sidePoint`, `nearestSide`, `pinAnchor`; re-exports `SIDES`), `curve.ts` (`curve`), `links.ts` (`ensureSides`, `linkGeom`), `frames.ts` (`FRAME_PAD`, `FRAME_TOP`, `frameRect`, `frameAt`), `view.ts` (`screenToWorld`, `zoomViewAt`, `fitViewToRects`), `measure.ts` (`RectOf`, `PinRectOf`). `SIDES` lives in `schema/constants.ts`; `sides.ts` imports and re-exports it, and `schema/clean.ts` imports it too (no private copy).

```ts
export { SIDES } from '../schema/constants';               // re-export; see schema/constants.ts
export const FRAME_PAD = 20, FRAME_TOP = 20;
export type RectOf = (cardId: string) => Rect;
export type PinRectOf = (cardId: string, pinId: string) => PinRect | null;

export function facing(r: Rect, tx: number, ty: number): Side;
export function sidePoint(r: Rect, side: Side | undefined): Anchor;          // unknown → bottom
export function curve(pa: Anchor, pb: Point, nb: Anchor | null): Curve;
export function nearestSide(r: Rect, px: number, py: number): Side;
export function pinAnchor(r: PinRect, tx: number, ty: number): Anchor;
export function ensureSides(l: Link, rectOf: RectOf): void;                  // fills missing as/bs in place
export function linkGeom(l: Link, rectOf: RectOf, pinRect: PinRectOf): LinkGeometry; // calls ensureSides
export function frameRect(fr: Frame, rectOf: RectOf, hasCard: (id: string) => boolean,
  exclude?: ReadonlySet<string> | null, startRect?: Rect | null): Rect;      // startRect = dropStart.get(fr.id), used only when exclude is given
export function frameAt(frames: readonly Frame[], px: number, py: number, rectFor: (fr: Frame) => Rect): Frame | null;
export function screenToWorld(view: View, origin: Point, cx: number, cy: number): Point;
export function zoomViewAt(view: View, origin: Point, cx: number, cy: number, factor: number): View;   // k clamped [0.2, 2.5]
export function fitViewToRects(rects: readonly Rect[], width: number, height: number, maxK: number): View; // non-empty rects; returns { k, x, y }
```

- **Risks:** tie-breaks (`facing` uses `>`, `nearestSide` uses `<` in `SIDES` order); `pinAnchor`'s `|| 1`; number-to-string in the path `d` (template literals); `ensureSides` filling only missing sides; `frameRect` returning the very `dropStart` object; `zoomAt` mutates `view` in place while `fitAll`/`restoreView` replace it, so the persisted JSON key order is `x,y,k` or `k,x,y` (v1-map §6.2): the canvas wrapper must assign in place after `zoomViewAt` and replace after `fitViewToRects`; `fitAll`'s empty-board branch (`{x, y, k}`, −60) stays in the canvas wrapper.

### 3.3 `graph`

- **Purpose:** rules over the link graph.
- **v1 functions:** `lineageLinks` 1706, `sameEnds` 1754. **Pure:** yes.

```ts
export function lineageLinks(links: readonly Link[], start: string): Set<string>;
export function sameEnds(l: Link, a: string, b: string, am?: string | null, bm?: string | null): boolean;
```

- **Risks:** `(l.am || null) === (am || null)` normalisation (empty string counts as no pin); `both`/`none` links traversed in both directions.

### 3.4 `filter`

- **Purpose:** tag filter and `#number` lookup logic.
- **v1 functions:** `matchesFilter` 683, `boardTags` 2466, `filterOptions` 2497, `numQuery` 2501. **Pure:** yes.

```ts
export function matchesFilter(card: Card, keys: ReadonlySet<string>): boolean;
export function boardTags(cards: readonly Card[]): BoardTag[];
export function filterOptions(cards: readonly Card[], keys: ReadonlySet<string>, input: string): BoardTag[];
export function numQuery(input: string, cards: readonly Card[]): { card: Card; pin: Pin | null } | null;
```

- **Risks:** `localeCompare` (same engine on both sides); first colour wins per key; blank labels skipped; `#007` matches card 7; `#5.` does not match.

### 3.5 `history`

- **Purpose:** undo/redo stack rules. Timers, buttons and applying a snapshot stay in `features/history`.
- **v1 functions:** `snapState` 2393, `histPush` 2403 (+ `HIST_MAX` 2390). **Pure cores (new):** `resetHistory` (stacks of `histReset` 2398), `commit` (shared body of `histCheckpoint` 2408 and `histRemote` 2421), `undoStep`/`redoStep` (stack moves of `undo` 2440 / `redo` 2450).
- **Pure:** yes; functions mutate the caller-owned `HistoryState`, like v1 mutates its arrays.

```ts
export const HIST_MAX = 100;
export interface HistoryState { undo: string[]; redo: string[]; snap: string | null }
export function snapState(board: unknown): string;                 // JSON.stringify(clean(board))
export function resetHistory(snap: string): HistoryState;
export function histPush(h: HistoryState, prev: string): void;     // push, shift past 100, clear redo
export function commit(h: HistoryState, cur: string): void;        // push snap if it differs apart from comments, snap = cur
export function undoStep(h: HistoryState): string | null;          // redo.push(snap); return undo.pop() (null if empty)
export function redoStep(h: HistoryState): string | null;          // undo.push(snap); return redo.pop()
```

- **Risks:** after applying a snapshot v1 sets `histSnap = snapState()` **after** `syncAll` (2435), which can differ from the applied string (T9 in v1-map), so `features/history` must recompute it, not reuse the popped string; `histRemote` does not clear the pending timer; the `keep = redoStack` restore (2446–2448); the undo button is enabled while a checkpoint is pending.

### 3.6 `tidy`

- **Purpose:** the auto-arrange layout and its undo data. Animation stays in `features/tidy`.
- **v1 functions:** none move whole (the home of `tidyBoard`, `animateCards`, `undoTidy` is `features/tidy`). **Pure cores (new):** `layoutBoard` (1853–1942), `tidySnapshot` (1852), `restoreTidy` (1974–1976), `easeOutCubic` (1958).
- **Pure:** yes.

```ts
export const GX = 110, GY = 40, GC = 120;
export interface TidyResult { target: Map<string, Point>; sides: Map<string, { as: Side; bs: Side }> }
export function layoutBoard(cards: readonly Pick<Card, 'id' | 'x' | 'y'>[], links: readonly Pick<Link, 'id' | 'a' | 'b'>[],
  dims: ReadonlyMap<string, Size>): TidyResult;
// Added at extraction (2026-12-08): clean() keeps duplicate link ids, and v1 sets sides on each link
// object from its own ends, so production (features/tidy/tidy-ui.ts) uses the link-ordered result.
// layoutBoard is now a thin wrapper over layoutLinks and is used only by tests.
export interface TidyLayout { target: Map<string, Point>; linkSides: ({ as: Side; bs: Side } | null)[] } // aligned with `links`; null = not touched
export function layoutLinks(cards: readonly Pick<Card, 'id' | 'x' | 'y'>[], links: readonly Pick<Link, 'id' | 'a' | 'b'>[],
  dims: ReadonlyMap<string, Size>): TidyLayout;
export interface TidySnapshot { pos: { id: string; x: number; y: number }[]; links: Link[] }
export function tidySnapshot(cards: readonly Card[], links: readonly Link[]): TidySnapshot;     // shallow link copies
export function restoreTidy(snap: TidySnapshot, links: readonly Link[], hasCard: (id: string) => boolean):
  { target: Map<string, Point>; links: Link[] };
export function easeOutCubic(t: number): number;                                                // 1 − (1 − t)^3
```

- **Risks:** `Map` insertion order and sort comparators (ties fall back to engine-stable sort order); `Math.max(0, ...[])` for roots; iteration counts (4 barycentre sweeps; 6 down/up + 1 down); `Math.round` placement; side rules use column then centre-y (`<=`); `restoreTidy` drops links created after the tidy (bug 2 in §8: preserve).

### 3.7 `sync`

- **Purpose:** decisions of the sync engine that do not need effects: error classification, snapshot merge, when to apply a remote body, the three-way merge of a parked remote body (`merge.ts`, row 10), local-store parsing, initial board choice, board ordering.
- **v1 functions:** `pickInitialBoard` 2937. **Pure cores (new):** `classifyWriteError`, `retryDelay` (818–823); `skipSnapshot`, `entryFromDoc`, `mergeSnapshot`, `remoteAction` (2983–3010); `parseLocalStore`, `entriesFromLocal` (2958–2971); `compareBoards` (777).
- **Pure:** yes. `entriesFromLocal` is used only by tests: `startLocal` fills `boards` entry by entry, as v1 did (a body whose name or `createdAt` throws leaves the earlier entries listed). `pickInitialBoard` here takes its inputs as arguments; `features/persistence` keeps a private zero-argument wrapper that reads `location.hash`, `tether-last-board` and `store.boards`.

```ts
export type WriteErrorAction = 'read-only' | 'too-large' | 'retry';
export function classifyWriteError(err: unknown): WriteErrorAction;           // invalid_argument|revoked|not_granted → read-only; quota_exceeded → too-large
export function retryDelay(random: number): number;                           // 1500 + random * 1500
export function compareBoards(a: BoardEntry, b: BoardEntry): number;          // createdAt, then name.localeCompare
export function pickInitialBoard(hash: string, last: string | null, boards: ReadonlyMap<string, BoardEntry>): string | null;
export function skipSnapshot(loaded: boolean, fromCache: boolean, empty: boolean): boolean;
export function entryFromDoc(id: string, data: unknown): BoardEntry;          // data() || {} → { id, name: nameOf, createdAt: +createdAt || 0, data, unsaved: false }
export function mergeSnapshot(prev: ReadonlyMap<string, BoardEntry>, docs: readonly { id: string; data: unknown }[]): Map<string, BoardEntry>; // keeps prev unsaved boards missing from docs
export type RemoteAction =
  | { kind: 'none' } | { kind: 'reopen' }                                     // current board deleted remotely
  | { kind: 'defer'; data: unknown } | { kind: 'apply'; data: unknown };
export function remoteAction(input: {
  currentId: string | null; hadCurrent: boolean; boards: ReadonlyMap<string, BoardEntry>;
  hasPendingWrites: boolean; lastSavedJson: string | null; busy: boolean;      // busy = dirty || writing || interacting()
}): RemoteAction;
export function parseLocalStore(raw: string | null, legacyRaw: string | null): LocalStore;
export function entriesFromLocal(store: LocalStore): Map<string, BoardEntry>;
// merge.ts (row 10, docs/specs/merge.md): three-way merge of a parked remote body
export type Prefer = 'local' | 'remote';
export function mergeBoards(base: BoardDoc | null, local: BoardDoc, remote: BoardDoc, prefer: Prefer): BoardDoc; // caller runs clean()
// contributed.ts (row 15A, docs/proposals/contributed-cards.md)
export function keepMarks<T extends Markable>(cards: T[], from: readonly Markable[]): T[]; // a card marked in `from` is marked; used by mergeBoards and applyRemote
```

- **Risks:** `hasPendingWrites` skips the whole snapshot for the current board; unsaved boards survive snapshots; `!loaded && fromCache && empty` is ignored but a cached non-empty snapshot loads; `typeof store.boards !== 'object'` accepts arrays and `null` (bug 9: v1 then throws; preserve unless the user decides otherwise); `_prev` (2989–2992) was dead and was dropped; the migration only runs for ≥ 1 card and is not written until the next save.

---

### 3.8 `markdown`
- Added after v1, for markdown in card descriptions. Pure, no state.
- `markdown.ts`: `parseMarkdown(src): MdBlock[]` (headings 1-4, paragraphs, quotes, pipe tables with alignment, fenced code `pre`, dividers `hr`, `ul`/`ol` nested through `MdItem.sub`, checklist items with their source `line`) and `parseInline(s): MdInline[]` (text, code, b, i, s, http(s) links, `file` links shown by their label). `codeEnd` and `inCode` find code blocks for the editing helpers. Conservative so plain text written before stays as typed: closed marks only, no intraword emphasis, single newline = line break.
- `edit.ts`: `TextEdit` and the editing helpers `wrapSelection`, `insertLink`, `continueList`, `indentItems` (Tab / Shift+Tab on list lines), `toggleTask`, each returning the change to apply to a textarea.
- `locate.ts`: `sourceOffset(src, runs, run, at)`, from a character the formatted view shows to its place in the source.
- Tests: `tests/unit/markdown/`.

### 3.9 `minimize`
- Added after v1, for minimized frames (docs/workflow-map.md row 2). Pure, no state; reads the board and the viewer's choice, changes neither. Tests: `tests/unit/minimize/`.
```ts
export type TileStyle = 'summary' | 'chip';
export interface MinimizedRecord { min: string[]; chip: string[]; sum: string[] }
export function parseMinimized(raw: string | null): MinimizedRecord;          // anything unreadable: nothing minimized
export function minimizedRecord(min, chip, frames, sum = []): StoredMinimized | null; // drops gone frames; `sum` left out when empty; null when empty
export function tileStyleOf(fr, chip, sum): TileStyle;                        // viewer's choice (chip wins), else chip for a Done or Dropped frame
export function tileSummary(fr: Frame, cardOf): TileSummary;                 // count, done, first-type-tag shares
export function routeLinks(links, tileOf): Map<string, Route>;               // hidden / tile ends / merged count / mixed arrows
export function fitNames(names, fits): string;                               // a tile's matches line: names that fit, then "+N more" (row 11A)
```
- Risks: merging keys on the two routed ends regardless of direction; the first link of a merged group is the one drawn, so its id is the line's `data-link`.

### 3.10 `status`
- Added after v1, for card and frame status (docs/workflow-map.md row 4, spec `docs/specs/status.md`). Pure, no state. A card's status comes from `done` and the optional `status` (`'focus' | 'dropped'`). The precedence is dropped, then done, then focus, then active. The setters keep the two fields exclusive. A frame's optional `status` (`'focus' | 'done' | 'dropped'`) changes only how it and its cards look. Tests: `tests/unit/status/`, `tests/unit/schema/status.test.ts`, `tests/unit/filter/status-filter.test.ts`.
```ts
export type Status = 'focus' | 'active' | 'done' | 'dropped';
export const STATUSES: readonly Status[];
export function cardStatus(card): Status;
export function setCardStatus(card: Card, s: Status): void;   // done for Done, status for Focus or Dropped, neither for Active
export function frameStatus(fr): Status;
export function setFrameStatus(fr: Frame, s: Status): void;   // Active removes the field
export function statusLabel(s: Status): string;
export function droppedCardIds(cards, frames): Set<string>;   // dropped itself or in a Dropped frame: links touching them fade
export type Lens = 'all' | 'current' | 'focus';
export function parseLens(raw: string | null): Lens;           // anything unknown is All
export function lensFaded(lens, cards, frames, links): LensFaded; // cards and frames the lens fades, and noFocus
```
- The filter's `is:<status>` keys match a card's own status (`filter.ts`, `statusOptions`); `is:comments` matches a conversation that isn't resolved (`commentsOption`).

### 3.11 `lanes`
- Added after v1 (docs/workflow-map.md row 6A, spec `docs/specs/lanes.md`). Pure, no state. Where each lane runs, in board coordinates; the saving rules are in `schema/clean.ts` (`cleanLanes`). Tests: `tests/unit/lanes/`, `tests/unit/schema/lanes.test.ts`.
```ts
export interface LaneSegment { id; o: 'h' | 'v'; c: number; from: number; to: number; depth: number }
export function laneSegments(dir: LaneDir, lanes: readonly Lane[]): Map<string, LaneSegment>; // ends at ±Infinity when nothing stops it
export function laneSubtree(lanes: readonly Lane[], id: string): string[]; // the lane and every lane under it
export function laneStop(segs, id: string): string | null; // the lane where a sub-lane ends (row 6B's hint)
```
- A sub-lane starts on its parent (clamped to the parent's span) and stops at the nearest crossing lane of smaller depth.

### 3.12 `lock`
- Added after v1 (docs/workflow-map.md row 13A, `docs/proposals/board-lock.md`). Pure, no state. `lockOf(doc)`: only `"lock": true` locks. `schema/body.ts` uses it (`bodyOf`'s default `lock`, `metaOf`). Tests: `tests/unit/lock/`, e2e `lock`.
```ts
export function lockOf(doc: unknown): boolean;
```
- `words.ts` (row 27B): `lockWords(locked, sheet)` gives every text about the lock; with a sheet it says "sheet" and names the board whose other sheets stay open.

### 3.13 `scanner`
- Added after v1 (docs/workflow-map.md row 16, `docs/proposals/scanner.md`). Pure, no state. `travel.ts`: speed, limits, glide. `heat.ts`: a heatmap's scale and curve, what the crosshair's line lights and crosses, and the item under a point. `jump.ts`: the next item for an arrow key, and the one a press on a heatmap means. An item (`ScanItem`) is a card, or a tile standing for `n` cards. Tests: `tests/unit/scanner/`.
- `crossed()` is solid under the mark exactly when `itemAt()` finds an item under the crosshair; a unit test checks it over the whole board.

### 3.14 `comments`

- **Purpose:** the rules of card comments (`docs/specs/comments.md`): add, edit, delete, resolve, what is new or waiting, comments a remote body lost, and keeping comments out of undo.
- **Pure:** yes; the functions that change a card mutate the card passed in, like `setCardStatus`. Signatures: section 2 of the spec.
- Beside `comments.ts`: `refs.ts` (`linkCards`: card numbers in parsed text become `{ t: 'card' }`), `turns.ts` (`turnsOf`: name and time once per turn, day lines), `seen-store.ts` (`parseSeen`, `seenText`).
- **Used by:** `changes` (the two ops), `history` (`withoutComments`), `features/history` (`keepComments`), `features/comments`.

### 3.15 `duplicate`
- Added after v1 (docs/workflow-map.md row 25A). Pure, no state. Tests: `tests/unit/duplicate/`.
```ts
export function duplicateCards(board: Board, ids: Iterable<string>, newId: () => string): Duplicates; // new cards, links between them, frame memberships, seq
```

### 3.16 `groups`
- Added after v1 (docs/workflow-map.md row 27A, `docs/proposals/board-sheets.md`). Pure, no state. `cleanGroup` is in `schema/group.ts`. Tests: `tests/unit/groups/`, e2e `groups`, `sheets`.
```ts
export function groupsFrom(docs: Iterable<readonly [id: string, data: unknown]>): Map<string, GroupEntry>;
export function visibleGroups(groups: ReadonlyMap<string, GroupEntry>, hasBoard: (id: string) => boolean): GroupEntry[]; // oldest first; a board claimed twice goes to the older
export function groupToStore(g: GroupDoc, hasBoard: (id: string) => boolean): GroupDoc | null; // null: no sheet left
// Row 27B: the boards list and what the interface changes
export function listEntries<B extends { id: string }>(...): ListEntry<B>[];  // a grouping stands where its oldest sheet stood
export function sheetAfter(groups, hasBoard, gone: string): string | undefined; // the sheet to open when `gone` is deleted
export function withoutSheet(g: GroupDoc, id: string): GroupDoc;
export function renameSheet(g: GroupDoc, id: string, name: string): GroupDoc;
export function moveSheet(g: GroupDoc, id: string, before: string | null): GroupDoc;
export function applyForm(g: GroupDoc, name, sheets, shown): GroupDoc;       // keeps sheets added elsewhere while the form was open
export function suggestBoardName(name: string): string;
export function suggestSheetName(name: string, group: string): string;
```

### 3.17 `crosslinks`
- Added after v1 (docs/workflow-map.md row 28A, `docs/proposals/links-between-sheets.md`). Links between cards of two boards. Pure, no state. `cleanCrosslink` is in `schema/crosslink.ts`. Tests: `tests/unit/crosslinks/`, e2e `crosslinks`.
```ts
export function crosslinksFrom(docs: Iterable<readonly [id: string, data: unknown]>): Map<string, CrosslinkEntry>; // usable ones, oldest first
export function withCurrentCards(link: CrosslinkDoc, cardOf): CrosslinkDoc;  // refreshes num and title of the cards that exist
export function orphans(links, hasCard): string[];                           // both cards gone
export function linkKey(l: CrosslinkDoc): string;                            // equal: same cards, direction and label
// card-links.ts (row 28B): the same links as one card sees them, and the changes the panel makes
export function linksByCard(links): Map<string, CardLink[]>;                 // by cardKey(board, card)
export function commonWay(links: readonly CardLink[]): Way;                  // out, in, both or none
export function reversed(l), restyled(l), labelled(l, text): CrosslinkDoc;
```

## 4. Store

- **Purpose:** the one home of shared mutable state (all of v1-map §1.1 that more than one module reads), plus selectors over it. One file, `src/store/store.ts`; the selectors are in it.
- **v1 functions:** `cardById` 702, `frameById` 1426, `frameOfCard` 1427, `pinOf` 990, `currentBody` 775, `hasCard` (new, no v1 function; shared by `features/frames` and `features/tidy`, which each had a private `id => !!cardById(id)` adapter), `sortedBoards` 777, `cardCount` 2570.
- **Pure:** no (holds state); no DOM access, but it holds element maps. Imports only pure modules (`schema/body`, `sync/sync` for `compareBoards`) and types.
- **The lock (row 13A):** `meta.lock` is the open board's lock. `lockedNow()` is `meta.lock === true`; `canEdit()` is `!readOnly && !lockedNow()`, the question every guard that stops a board edit asks. `currentBody()` writes the lock.
- Field order in `Store` and in the `store` literal is v1's declaration order; the initial values are v1's.

```ts
// DB, Assets and Downloads come from types/claude.d.ts.
export type SyncMode = { mode: 'connecting' } | { mode: 'local' } | { mode: 'db'; db: DB };
export interface Connecting { from: string; target: string | null; side: Side | null; pin?: string | null }
export interface FrameDrop {                       // non-null ⇔ v1 dropExclude !== null
  exclude: Set<string>; start: Map<string, Rect>; homes: Set<string>;
  target: string | null; point: Point | null; alt: boolean; client: Point | null;
}
export interface LinkEls {
  back: SVGGElement; front: SVGGElement; base: SVGPathElement; hit: SVGPathElement; ea: SVGCircleElement; eb: SVGCircleElement;
  top: SVGPathElement; fa: SVGCircleElement; fb: SVGCircleElement; lab: HTMLSpanElement; geo?: LinkGeometry;
}
export interface Store {
  multi: Set<string>; filterTags: FilterTag[]; filterKeys: Set<string>;
  boards: Map<string, BoardEntry>; boardsConfirmed: boolean;
  groups: Map<string, GroupEntry>; groupsReady: boolean; groupQueue: Promise<void>;
  crosslinks: Map<string, CrosslinkEntry>; crosslinksReady: boolean; crosslinkQueue: Promise<void>;
  currentId: string | null; meta: BoardMeta; state: Board; view: View;
  selected: Selection; hoverCard: string | null; hoverLink: string | null; dragCardId: string | null; resizingId: string | null;
  connecting: Connecting | null; readOnly: boolean; loaded: boolean; sync: SyncMode; localStore: LocalStore;
  lastSavedJson: string | null; dirty: boolean; writing: boolean; again: boolean;
  saveTimer: ReturnType<typeof setTimeout> | null; pendingRemote: unknown;
  editingTag: { cardId: string; tagId: string } | null; boardEdit: { id: string; kind: 'rename' | 'delete' } | null;
  zTop: number; readonly cardEls: Map<string, HTMLElement>; readonly linkEls: Map<string, LinkEls>;
  assetsCap: Assets | null; annotating: string | null; selPin: PinRef | null; pinDrag: boolean; hoverPin: PinRef | null;
  lastClient: Point | null; readonly frameEls: Map<string, HTMLElement>; frameDragId: string | null; frameDrop: FrameDrop | null;
  labelEdit: string | null; tidyUndo: TidySnapshot | null;
  history: HistoryState;                           // v1 undoStack, redoStack, histSnap; histReset replaces the whole object
  histTimer: ReturnType<typeof setTimeout> | null; histMuted: boolean; downloadsCap: Downloads | null;
}
export const store: Store;
export function cardById(id: string): Card | undefined;
export function hasCard(id: string): boolean;                // !!cardById(id); used by frames and tidy-ui
export function frameById(id: string): Frame | undefined;
export function frameOfCard(cardId: string): Frame | undefined;
export function pinOf(cardId: string, pinId: string): Pin | null;
export function currentBody(): string;
export function sortedBoards(): BoardEntry[];
export function cardCount(b: BoardEntry): number;
```

- **Groupings (row 27B):** `groupFold` holds the folded headings (localStorage `tether-group-fold`), and `groupHooks.changed` lets `features/persistence/groups.ts` ask for a redraw without importing the interface. Selectors: `shownGroups()`, `groupOf(boardId)`, `openSheet()`, `canGroup()` (may groupings be changed now: not view-only, and both lists confirmed by the store; `canCrosslink()` says the same for links between boards), `boardAfter(gone)` (what opens when the open board is deleted: another sheet, else the oldest board).

Private feature state stays in its feature (only one module reads it): `hotPinEls` (pins), `cleanArm` (images), `popMode` (tags), `filterActive` (filter-ui), `pointers`/`pan`/`pinch`/`viewSaveTimer` (canvas), `hoverOutTimer` (links), `toastTimer` (shell), `ioMsgEl` (io), and the cached element lookups every feature keeps in a private `els()`/`cached` (v1 looked them up once at load). The expando caches of v1-map §1.1 kept their lifetimes: `_tagSig` (on the card element, cards), `_sig` (on `.pins`/`.pin-notes`, pins), `img.dataset.asset` (pins); `g.geo` became the typed `LinkEls.geo`. The write-only `animateCards.running` flag was dropped.

- **Risks:** this was the largest mechanical change (719 legacy references became `store.<name>`). Keep reassignment versus in-place mutation exactly as v1 (`multi = new Set(...)` vs `multi.clear()`, `view = …` vs `view.x = …`, `state = clean(...)` vs `state.cards.push`), because closures in gesture handlers hold the old objects (`startMarquee`'s `base`, drag `cards` arrays). `SyncMode` drops `db` when v1 falls back to local after a db error (2981, 3014): behaviour-neutral, since `db` is read only when `mode === 'db'` (796, 2693). `FrameDrop | null` stands for the seven `drop*` bindings, which v1 cleared together (1530) but did not set together: `beginFrameDrop` (1472–1476) leaves `dropPoint` and `dropClient` as they were, which matters only when a drop is already running (two pointers dragging). `beginFrameDrop` in `features/frames/frames.ts` carries `point`/`client` over from the previous drop to keep that.

---

## 5. Feature modules

Each feature that has load-time work exports an `initX()` that registers its listeners (v1-map §3/§4) and the functions other modules call; `main.ts` calls the inits in v1's order (§5.19). None is pure. "State" lists store fields read (R) and written (W).

- **No init:** `shell` (nothing at load), `pins` (nothing at load; the pin-hover listeners are `cards`'), `persistence` (nothing registers at load; boot calls `startDb`/`startLocal`), `selection` (no listeners; the marquee is started by others). `desktop`'s only entry is `setupDesktop()`. More than one init: `canvas` (`initCanvas`, `initZoomControls`), `images` (`initImages`, `initCleanImages`), `global` (`initOutsidePress`, `initNewCardButton`, `initEmptyNewButton`, `initGlobal`). Each init sits where v1 registered the matching listeners, so every listener keeps its position among those on the same target and event.
- **Nothing runs at module load.** Importing a feature registers nothing and touches no DOM. The only top-level reads are `store.ts` building the `store` object and `frames.ts` reading `navigator.platform` for `ALT_KEY` (v1 did the same, 1424).
- **DOM handles.** v1 looked its handles up once at load. Features look them up once, on first use, through a private `els()`/`cached` (the markup is static, so they find the same elements); handles v1 looked up on every use are still looked up on every use. Exceptions: `filter-ui` and `tags` look theirs up inside `initFilter`/`initTags` and throw `initFilter() has not run` / `initTags() has not run` if used earlier (v1's consts would have been in the temporal dead zone). `util/dom.ts` `query` throws for a missing element; v1's `$` returned `null` and failed later.
- **Imports.** Feature-to-feature imports are calls inside function bodies only, so the cycles are harmless: with the bridge gone, 14 features (`boards`, `canvas`, `cards`, `filter-ui`, `frames`, `history-ui`, `images`, `io`, `links`, `persistence`, `pins`, `selection`, `tags`, `tidy-ui`) form one import cycle; `shell`, `desktop` and `theme` import no feature, and `global` is imported only by `main.ts`. Each section lists "Imports" and "Imported by" (features only; `main.ts` imports every init). §6.2 has the full table.
- **Exports with no importer.** Several functions are exported but used only inside their module (§5.x lists them): they keep the v1-function-per-export shape of the proposal and cost nothing; narrowing them is an API change.

### 5.1 `features/shell`
- v1: `setStatus` 780, `savedStatus` 781, `showToast` 1981, `hideToast` 1988.
- State: R `readOnly`, `sync.mode`. Private: cached `#status`/`#toast` elements, `toastTimer` (v1's expando `toast._t`), and `query` from `util/dom.ts`. `#toast-text`/`#toast-undo` are looked up on every `showToast`, as v1 did. The toast's Undo listener is `features/tidy`'s.
- Imports: none. Imported by: boards, cards, frames, history-ui, images, persistence, tidy-ui.
```ts
export type StatusKind = 'idle' | 'saving' | 'saved' | 'warn' | 'error';
export function setStatus(kind: StatusKind, text: string): void;
export function savedStatus(): void;
export function showToast(text: string, withUndo: boolean): void;
export function hideToast(): void;
```
- Risks: exact status strings and `data-kind` values; `savedStatus` is silent in `connecting` mode; one toast timer (9 s) shared by all toasts.

### 5.2 `features/persistence`
- v1: `setReadOnly` 829, `scheduleSave` 786, `writeBoard` 794, `flush` 801, `handleWriteError` 818, `flushNow` 824, `interacting` 845, `maybeApplyPending` 846, `applyRemote` 851, `finishLoad` 2945, `startLocal` 2956, `startDb` 2974; `pickInitialBoard` 2937 is a private zero-argument wrapper around `sync.pickInitialBoard`.
- State: R/W `boards`, `currentId`, `meta`, `state`, `sync`, `localStore`, `readOnly`, `loaded`, `lastSavedJson`, `dirty`, `writing`, `again`, `saveTimer`, `pendingRemote`, `selected`; R drag flags, `editingTag`, `annotating`. `startDb` reads the status element's `dataset.kind` from the DOM (no getter in shell).
- **No `initPersistence()`:** it registers nothing at load. Boot calls `startDb(db)` or `startLocal()` (§5.19). Private: `els()` (`#app`, `#cards`, `#status`), `pickInitialBoard`. Exported but used only here: `flush`, `setReadOnly`, `interacting`, `applyRemote`, `finishLoad`.
- Imports: shell, canvas, tags, pins, history-ui, boards. Imported by ten features (boards, cards, frames, history-ui, images, io, links, pins, tags, tidy-ui), mostly `scheduleSave` and `maybeApplyPending`.
```ts
export function scheduleSave(): void;
export function writeBoard(id: string, json: string): Promise<void>;
export function flush(): Promise<void>;
export function flushNow(): Promise<void>;
export function handleWriteError(err: unknown, retry: () => void): void;
export function setReadOnly(on: boolean): void;
export function setLocked(on: boolean): void;   // the switch (row 13B): sets meta.lock, saves
export function applyEditable(): void;          // canEdit() onto the controls; setReadOnly, setLocked, openBoard and remote bodies call it
export function interacting(): boolean;
export function maybeApplyPending(): void;
export function applyRemote(data: unknown): void;
export function finishLoad(): Promise<void>;
export function startLocal(): void;
export function startDb(database: DB): void;   // DB from types/claude.d.ts
```
- Risks: every row of v1-map §7 T1–T11 and T15–T16; `flush`'s `dirty = again`; `finally` order (`again` before `maybeApplyPending`); snapshot error before load runs `startLocal()` **then** possibly `setReadOnly(true)`; `setReadOnly` touches six controls and all card textareas/checks; `startDb`'s 10 s timer is cleared by the first non-cache snapshot or by an error, not when `collection()` throws (bug 48); `startLocal` fills `boards` entry by entry and calls `finishLoad()` unawaited (T16).

#### `groups.ts`
- Added after v1 (docs/workflow-map.md row 27A). Reads and writes groupings, apart from the boards: it writes no board and never touches the status or view-only mode. `startLocal` calls `loadLocalGroups()`, `startDb` ends with `watchGroups(db)`, which does nothing once the app runs on localStorage.
- State: R `boardsConfirmed` (set by `startDb` and `startLocal`, cleared by a listener error: a partial board list must not prune sheets); W `groups`, `groupsReady` (false until the store confirmed them, and after a listener error), `groupQueue` (changes run one at a time), `localStore.groups`.
```ts
export function loadLocalGroups(): void;
export function watchGroups(db: DB): void;
export function changeGroup(id: string, change: (g: GroupDoc | undefined) => GroupDoc | null): Promise<void>; // null removes; rejects when it can't write
```

#### `crosslinks.ts`
- Added after v1 (docs/workflow-map.md row 28A). Reads and writes links between boards; it writes no board. Loaded and followed right after the groupings. After each change it deletes the links whose two cards are both gone, unless the open board's unsaved state, undo or redo still holds one of them; a failed clean-up is left for the next change.
- After a listener error `crosslinks` keeps the last list and only `crosslinksReady` turns false: the interface checks it (`linksOf`), as no pins show when links can't be read. Every new list calls `crosslinkHooks.changed`.
- State: R `boards`, `boardsConfirmed`, `currentId`, `state`, `history`; W `crosslinks`, `crosslinksReady`, `crosslinkQueue`, `localStore.crosslinks`.
```ts
export function loadLocalCrosslinks(): void;
export function watchCrosslinks(db: DB): void;
export function changeCrosslink(id: string, change: (l: CrosslinkDoc | undefined) => CrosslinkDoc | null): Promise<void>; // null removes; rejects when it can't write
```

#### `beside.ts`
- What `groups.ts` and `crosslinks.ts` share: following a collection beside the boards without touching their status or view-only mode, and keeping its documents under their own key in `tether-boards-v2`.
```ts
export function localDocs(key): Iterable<readonly [id: string, data: unknown]>;
export function putLocal(key, id: string, doc: object | null): void;         // null removes
export function watchDocs(open: () => CollectionReference, take: (docs, confirmed: boolean) => void, lost: () => void): void;
```

### 5.3 `features/canvas`
- v1: `toWorld` 872, `applyView` 863, `zoomAt` 873, `fitAll` 882, `restoreView` 891, `syncAll` 1302, `clearCanvas` 1294, `rectOf` 1362, `isBackground` 2787, `endPointer` 2815, `zoomCenter` 2861; listeners 2788–2833, 2862–2865.
- State: R/W `view`, `cardEls`, `linkEls`, `frameEls`, `multi`, `annotating`, `selPin`, `hoverPin`; R `state`, `currentId`, `loaded`, `meta`, `readOnly`, `selected`, `editingTag`. Private: `pointers`, `pan`, `pinch`, `viewSaveTimer` (v1's expando `applyView.t`), `settleTimer` (removes `#world.moving`, which carries `will-change: transform` only while the view moves, 150 ms after the last change; bug 56), `endPointer`, `isSavedView`, `coercesToFinite`; `#zoom-level` and `#empty-title` are looked up on every use.
- **Two inits**, at v1's two listener positions: `initCanvas()` registers the `#viewport` `pointerdown`, `pointermove`, `pointerup`, `pointercancel`, `dblclick` and `wheel` (`{passive: false}`) listeners; `initZoomControls()` registers the `#zoom-in`, `#zoom-out`, `#zoom-level` and `#zoom-fit` clicks (between them v1 registered `images`' viewport `pointermove`, so `lastClient` registers after canvas's own `pointermove`).
- Exported but used only here: `zoomAt`, `zoomCenter`, `isBackground`.
- Imports: filter-ui, tags, selection, links, cards. Imported by: boards, cards, frames, history-ui, images, links, persistence, selection, tidy-ui.
```ts
export function initCanvas(): void;
export function initZoomControls(): void;
export function toWorld(cx: number, cy: number): Point;
export function applyView(): void;
export function zoomAt(cx: number, cy: number, factor: number): void;
export function zoomCenter(factor: number): void;
export function fitAll(maxK?: number): void;            // default 1.1
export function restoreView(): void;
export function syncAll(): void;
export function clearCanvas(): void;
export function rectOf(id: string): Rect;               // throws the engine's TypeError for an unknown id, as v1
export function measuredRectOf(): RectOf;               // measures every card once, then answers as rectOf (bug 51)
export function isBackground(t: EventTarget | null): boolean;   // boolean, v1 returned the truthy value
export function flyTo(target: View): void;              // eased 320 ms flight (instant under reduced motion)
export function flyToRects(rects: readonly Rect[]): void;   // flies to the view that centres these boxes
export function viewOfCard(id: string): View;           // centres and zooms to one card, at most 100%
```
- Added after v1: `flyTo` animates the view (centre point and log-zoom interpolate); a pan, wheel, `zoomAt`, `fitAll` or `restoreView` stops a running flight (private `flight`).
- Risks: `view` key order (§3.2); the 300 ms persistence timer captures the id but serialises `view` at fire time; wheel listener must stay `{passive: false}`; `syncAll` removes stale card elements without the leave animation; empty-state title uses curly quotes; `restoreView` accepts coercible values (bug 34).

### 5.4 `features/cards`
- v1: `autosize` 899, `toggleDesc` 907, `createCardEl` 914, `renderTags` 948, `sizeCardEl` 977, `updateCardEl` 1273, `addCard` 1312, `addCardAtCenter` 1324, `deleteCard` 1330, `startCardDrag` 1993, `startGroupDrag` 2017, `startResize` 2072, `copyRef` 2234, `goToCard` 2248; listeners 2163–2257.
- State: R/W `state.cards`/`links`/`frames`, `selected`, `multi`, `hoverCard`, `dragCardId`, `resizingId`, `zTop`, `cardEls`; R `readOnly`, `loaded`, `view`, `editingTag`, `annotating`, `hoverPin`.
- **`initCards()`** registers, in v1's order, the `#cards` listeners `pointerdown`, `dblclick`, `input`, `keydown`, `focusout`, `focusin`, then the pin-hover `pointerover` and `pointerleave` (they call `pins.setHotPin`; the proposal put them in `initPins`, which does not exist), then `click`. The handlers `onPointerDown`, `onDblClick`, `onInput`, `onKeyDown`, `onClick` are private. The toolbar's `#new-card` and the empty board's `#empty-new` clicks are in `features/global`.
- Exported but used only here: `toggleDesc`, `createCardEl`, `renderTags`, `sizeCardEl`, `startCardDrag`, `startGroupDrag`, `startResize`, `copyRef`. Private: `els()`, the `_tagSig` cache type.
- Added after v1, **contributed cards** (row 15B, `docs/proposals/contributed-cards.md`): every card has a `.from` band, first in its markup and hidden unless `card.contributed`; `updateCardEl` also sets the class `contributed`. `contributed.ts` holds the band's fixed content and `contributedTag()`, the label for peek and search rows.
- Added after v1, **markdown descriptions**: each card has a `.desc-view` (tabindex 0) after `textarea.desc`. `renderDesc` (private, from `updateCardEl` and the description's `focusout`) draws it through `markdown-view.ts` `renderMarkdown` (elements and text nodes only, cached by source in `_mdSrc`), sets `.md` on the card when the text is not blank (the view replaces the textarea) and `.clamped` from the view's height. Tab to the view, or Enter in the title, calls `editDesc`, which sets `.desc-edit` and focuses the textarea; a click on the view (`onMouseDown`, `editDescAt`) also puts the caret at the clicked text (`markdown/locate.ts`) and moves the board if the caret would be off screen; leaving it shows the view again. In the textarea, Ctrl/Cmd+B/I/E/K, Enter and Tab/Shift+Tab (list lines only; elsewhere Tab moves focus) apply `markdown/edit.ts` changes through a synthetic `input` event (saved and undoable like typing). A click on a checklist box `.md-task` toggles that line (`toggleTask`) and saves. The pointerdown treats `.desc-view` as content (no drag). `persistence.setReadOnly` disables `.md-task` with `.check`.
- Imports: canvas, links, frames, pins, selection, tags, shell, boards (`closeBoardPanel`), persistence. Imported by: canvas (`addCard`, `updateCardEl`), filter-ui (`goToCard`), frames (`addCard`), pins (`autosize`, `updateCardEl`), tags (`updateCardEl`), global (`addCardAtCenter`, `deleteCard`).
```ts
export function initCards(): void;
export function createCardEl(card: Card): HTMLElement;
export function updateCardEl(card: Card): HTMLElement;
export function renderTags(el: HTMLElement, card: Card): void;
export function sizeCardEl(el: HTMLElement, card: Card): void;
export function autosize(t: HTMLTextAreaElement): void;
export function toggleDesc(el: HTMLElement, open: boolean): void;
export function addCard(x: number, y: number): void;
export function addCardAtCenter(): void;
export function deleteCard(id: string): void;
export function startCardDrag(e: PointerEvent, id: string, el: HTMLElement): void;
export function startGroupDrag(e: PointerEvent, ids: string[], el: HTMLElement, collapseOnClick: boolean): void;
export function startResize(e: PointerEvent, id: string, el: HTMLElement, handle: HTMLElement): void;
export function copyRef(card: Card, pin?: Pin | null): void;
export function goToCard(card: Card): void;
```
- Risks: the ten-step `pointerdown` order (v1-map §4.3); card markup, ids `title-<id>`/`desc-<id>` and class names; skipping value writes into focused textareas; title newlines → spaces; `enter`/`leaving` classes; `zTop` increments; the frames `dblclick` relies on the new card being last in `state.cards` (1621); the pin-note 500-character cut (bug 45).

### 5.5 `features/selection`
- v1: `paintMulti` 1343, `setMulti` 1344, `setSelected` 1352, `startMarquee` 2048.
- State: R/W `selected`, `multi`; R `annotating`, `state.cards`, `cardEls`, `frameEls`. Private: `els()` (`#viewport`, `#marquee`). **No init**: it registers no listeners.
- Imports: canvas, links, pins. Imported by: canvas, cards, frames, links, pins, global.
```ts
export function paintMulti(): void;
export function setMulti(ids: Iterable<string>): void;
export function setSelected(sel: Selection): void;
export function startMarquee(e: PointerEvent): void;
```
- Risks: `setMulti` collapses size 1 to a single selection; `setSelected` exits annotate mode and clears `multi`; the marquee does not call `maybeApplyPending` (bug 38); its `base` set is captured at the start, so `multi` must not be read live.

### 5.6 `features/links`
- v1: `svgEl` 1640, `makeMarker` 1641, `setAttr` 1653, `linkHighlighted` 1654, `renderLinks` 1662, `chainFocus` 1702, `refreshHighlights` 1726, `addLink` 1756, `deleteLink` 1767, `editLinkLabel` 1794, `endLabelEdit` 1804, `dragLine` 2101, `startConnect` 2157; `NS`, `STYLE_ICON`, `STYLE_NAME`; load-time markers 1651–1652; listeners 1775–1845.
- State: R/W `state.links`, `linkEls`, `hoverLink`, `selected`, `labelEdit`, `connecting`; R `hoverCard`, `hoverPin`, `multi`, `dragCardId`, `resizingId`, `readOnly`.
- **`initLinks()`** creates the `tb-arrow-base`/`tb-arrow-front` markers, then registers: `#link-tools` `pointerenter`, `pointerleave`, `pointerdown`, `click`; `#link-label-input` `keydown`, `blur`, `pointerdown`; `#link-labels` `pointerdown`, `dblclick`; and the `pointerdown` on `#end-a` and `#end-b`. (Each link's own `pointerenter`/`pointerleave` on its hit path is added by `renderLinks`.)
- Private: `svgEl`, `makeMarker`, `setAttr`, `cardElOf`, `connectingNow` (the last two throw the `TypeError` v1's null dereference would), `NS`, `STYLE_ICON`, `STYLE_NAME`, `hoverOutTimer` (v1's expando `linkTools._t`: one slot shared by the toolbar and every link, so moving between them cancels the pending hide). Exported but used only here: `linkHighlighted`, `chainFocus`, `editLinkLabel`.
- Imports: canvas, selection, frames (`renderFrames`), pins (`pinRect`), persistence. Imported by: canvas, cards, frames, global, history-ui, pins, selection, tags, tidy-ui.
```ts
export function initLinks(): void;
export function renderLinks(changed?: ReadonlySet<string>): void; // with changed: only links touching those cards (bug 51)
export function refreshHighlights(): void;
export function linkHighlighted(l: Link): boolean;
export function chainFocus(): string | null;
export function addLink(a: string, b: string, as?: Side | null, bs?: Side | null, am?: string | null, bm?: string | null): void;
export function deleteLink(id: string): void;
export function goToLink(id: string): void;   // flies to its two cards and selects it
export function editLinkLabel(id: string): void;
export function endLabelEdit(commit: boolean): void;
export function dragLine(e: PointerEvent, capEl: HTMLElement, fromId: string, fromSide: Side | null | undefined,
  onDrop: (target: string, side: Side, tpin: string | null) => void, fromPin?: string | null, onEmpty?: (line: LooseEnd) => void): void;  // onEmpty (row 28C): dropped on empty board space, the line stays until it is removed
export function startConnect(e: PointerEvent, fromId: string, anchorEl: HTMLElement): void;
export function jumpTo(id: string): void;               // flies to the card and selects it
```
- Risks: `renderLinks` = links, then `renderFrames`, then `refreshHighlights` (order); it measures every card and image box once, before its first write, and hands the same sizes to `renderFrames`, so a redraw lays the page out once (bug 51). With `changed` (drag, resize, typing) it redraws only links touching those cards and leaves the rest as drawn: a link's geometry must stay a function of its two cards alone, and a caller passing `changed` must not add, remove or relabel links. Anything added to a redraw must not change a card's size, or read sizes some other way; marker ids `tb-arrow-base`/`tb-arrow-front`; end circles radius 0 under arrows; the reverse action does not swap pins (bug 1: preserve); `addLink` has no read-only check; hover-out timers 260 ms; a link whose card is gone throws in `linkGeom` and, because `renderFrames` follows, stops frames following their cards (bug 43).

### 5.7 `features/frames`
- v1: `createFrameEl` 1443, `sizeTitle` 1453, `renderFrames` 1454, `beginFrameDrop` 1472, `dropDestination` 1478, `tipLine` 1482, `paintFrameDrop` 1486, `trackFrameDrop` 1503, `onDropKey` 1510, `endFrameDrop` 1518, `takeOutOfFrame` 1534, `addFrame` 1552, `deleteFrame` 1568, `startFrameDrag` 1575; `ALT_KEY`, `FRAME_W`, `FRAME_H`, `ICON_FRAME_DEL` (gone in row 11B); listeners 1516–1517, 1603–1637.
- State: R/W `state.frames`, `frameEls`, `frameDrop`, `frameDragId`, `selected`; R `state.cards`, `cardEls`, `multi`, `readOnly`, `loaded`, `view`.
- **One `initFrames()`**, at the section's position, replaces v1's two listener positions (only function definitions and element lookups lie between them): the `window` capture `keydown` and `keyup` (`onDropKey`, the Alt switch), then the six `#frames` listeners (`pointerdown`, `dblclick`, `input`, `keydown`, `focusout`, `click`), then `#add-frame` `click`.
- Private: `startFrameDrag`, `createFrameEl`, `sizeTitle`, `dropDestination(fd)`, `tipLine`, `paintFrameDrop(fd, point)` (the last two take the current drop as a parameter), `onDropKey`, `FRAME_W`/`FRAME_H` (the size of a new frame, 320 x 180; used only by `addFrame`), `ALT_KEY`. Since row 11B an open frame has no delete button (Delete frame is in the frame menu) and its head reads "⌄ Title · N cards": the chevron `.frame-min` minimizes, the status badge follows the title, and `.frame-style` and `.frame-more` sit at the right. `hasCard` is the store selector (§4), passed to `frameRect`; `tidy-ui` passes the same one to `restoreTidy`.
- Imports: canvas, selection, tags, links, tidy-ui (`animateCards`), shell, cards (`addCard`), boards (`closeBoardPanel`), persistence. Imported by: cards, links (`renderFrames`), global.
```ts
export function initFrames(): void;
export function renderFrames(rect?: RectOf): void;     // default: measuredRectOf(); renderLinks passes its own; a minimized frame is drawn as its tile, never fitted or written back
export function paintTiles(): void;                     // makes missing frame elements, paints every tile (writes only)
export function measureTiles(): void;                   // measures minimized frames' tiles, with the other measurements
export function tileRect(fr: Frame): Rect;              // the tile at fr.x, fr.y, at its last measured size
export function beginFrameDrop(ids: readonly string[]): void;
export function trackFrameDrop(ev: PointerEvent): void;
export function endFrameDrop(): void;
export function takeOutOfFrame(ids: readonly string[]): void;
export function addFrame(): void;
export function deleteFrame(id: string): void;
export function goToFrame(id: string): void;   // flies to the frame or its tile and selects it
```
- Risks: `renderFrames` writes frame geometry into `state` (1460); Alt handling via capture listeners on `window`; drop destination excludes home frames; drag tip texts with curly quotes and `kbd`; the drop's `point`/`client` carry-over (§4).

### 5.8 `features/pins`
- v1: `pinRect` 1398, `pinEl` 991, `placePinEl` 999, `noteEl` 1003, `renderImage` 1012, `paintPins` 1047, `setAnnotating` 1050, `newPin` 1057, `deletePin` 1064, `focusNote` 1072, `flashPin` 1077, `startAnnotate` 1083, `startPinConnect` 1123, `setHotPin` 1128; `PIN_DEL`; `clamp` 983 and `cssId` 984 (private here, their only user).
- State: R/W `state.cards[].marks/.mseq`, `state.links[].am/.bm`, `annotating`, `selPin`, `pinDrag`, `hoverPin`, `selected`, `zTop`; R `readOnly`, `cardEls`. Private: `hotPinEls` (v1 `hotPinEls`), `pinEl`, `placePinEl`, `noteEl`, the `_sig` cache type.
- **No `initPins()`:** pins does no load-time work. The delegated `#cards` listeners that call into pins (`pointerdown`, the pin-hover `pointerover`/`pointerleave`, `click`) are `initCards()`'s (§5.4).
- Exported but used only here: `paintPins`, `newPin`, `focusNote`.
- Imports: links, selection, images (`assetUrl`), cards (`autosize`, `updateCardEl`), persistence. Imported by: cards, filter-ui (`flashPin`), global, links (`pinRect`), persistence (`setAnnotating`), selection. `pins` and `links`, and `pins` and `selection`, import each other; nothing is used at load.
```ts
export function pinRect(cardId: string, pinId: string): PinRect | null;
export function measuredPinRect(): PinRectOf;           // measures every image box once, then answers as pinRect (bug 51)
export function renderImage(el: HTMLElement, card: Card): void;
export function paintPins(el: HTMLElement, card: Card): void;
export function setAnnotating(id: string | null): void;
export function newPin(card: Card, x: number, y: number): Pin;
export function deletePin(cardId: string, pinId: string): void;
export function focusNote(el: HTMLElement, pinId: string): void;
export function flashPin(card: Card, pin: Pin): void;
export function startAnnotate(e: PointerEvent, id: string, el: HTMLElement, pinT: HTMLElement | null): void;
export function startPinConnect(e: PointerEvent, cardId: string, pinT: HTMLElement): void;
export function setHotPin(cardEl: HTMLElement | null, pinId: string | null): void;
```
- Risks: percentages and 1e-4 rounding; box minimum 0.02 here vs 0.01 in `clean`; render-signature caches; more than 3 notes collapse; `img.onload` re-renders links; `setHotPin` compares concatenated ids (bug 44).

### 5.9 `features/images`
- v1: `assetUrl` 985, `blobToDataUrl` 1138, `dataUrlToBlob` 1144, `prepareImage` 1150, `storeImage` 1163, `localImageBytes` 1174, `addImageCard` 1179, `addImageFiles` 1191, `collectImages` 1217, `importImages` 1229, `cleanImages` 1244, `hasFiles` 2851; listeners 2743, 2837–2859.
- State: R/W `state.cards`, `state.seq`, `selected`, `zTop`, `lastClient`; R `sync.mode`, `assetsCap`, `boards`, `history`, `readOnly`, `loaded`. Private: `cleanArm` (v1 `cleanArm`), `viewportEl`, `localImageBytes`, `hasFiles`, `codedError`. `isRecord` is imported from `util/guards`. `localStorage` is called directly in `storeImage`, `localImageBytes` and `cleanImages`, as in v1.
- **Two inits**, at v1's two listener positions: `initImages()` registers the `#add-image` click, `#image-file` change, the `#viewport` `pointermove` that records `lastClient` (only paste reads it; it must register after canvas's own `pointermove`), `window` `paste`, and the viewport `dragover`, `dragleave`, `drop`; `initCleanImages()` registers the `#clean-images` click (v1 registered it in the export/import section).
- Exported but used only here: `blobToDataUrl`, `dataUrlToBlob`, `prepareImage`, `storeImage`, `addImageCard`, `addImageFiles`, `cleanImages`.
- Imports: canvas, shell, io (`ioNote`), persistence. Imported by: io (`collectImages`, `importImages`), pins (`assetUrl`). **`images` and `io` import each other**; nothing is used at load.
```ts
export function initImages(): void;
export function initCleanImages(): void;
export function assetUrl(asset: string): string;
export function blobToDataUrl(b: Blob): Promise<string>;
export function dataUrlToBlob(d: string): Blob;
export function prepareImage(file: Blob): Promise<{ blob: Blob; w: number; h: number }>;
export function storeImage(blob: Blob): Promise<string>;
export function addImageCard(asset: string, w: number, h: number, x: number, y: number): Card;
export function addImageFiles(files: Iterable<File>, at?: Point | null): Promise<void>;
export function collectImages(list: readonly { cards?: readonly Card[] }[]): Promise<{ images: Record<string, string>; missing: number }>;
export function importImages(images: unknown): Promise<Map<string, string>>;
export function cleanImages(btn: HTMLElement): Promise<void>;
```
- Risks: size/width thresholds per mode; WebP quality; error codes `no_assets`, `local_full`, `rate_limited`, `gif_large` (row 25C); asset id `local:<key>`; `/_blob/` + `encodeURIComponent`; HEAD check on import; `cleanImages` scans undo/redo strings with a regex.

#### `copy-picture.ts`
- Added after v1 (docs/workflow-map.md row 25B). `copyPicture(card)` copies the stored picture as a PNG through `copyImage` (`util/clipboard.ts`) and reports in a toast; refused, the toast's `#toast-save` saves the stored file. Called by `.img-copy` on the picture, Ctrl/Cmd+C (global.ts) and the number menu.
- Risks: the clipboard write must start inside the click (Safari), so nothing may be awaited before `copyImage`.

#### `paste-box.ts`
- Added after v1 (docs/workflow-map.md row 25D). `initPasteBox()` shows the action list's `#paste-image` row on touch screens (`pointer: coarse`); it opens `#paste-pop`, whose `#paste-box` takes a paste and gives its pictures to `addImageFiles`, in the middle of the view. `setReadOnly` in persistence closes it.
- Risks: the box must stay `contenteditable` with selectable text, or phones offer no Paste; it stops the event, or `initImages`'s window paste adds the picture too.

### 5.10 `features/tags`
- v1: `syncPopMode` 2299, `currentTag` 2324, `placePop` 2329, `syncPopSwatches` 2339, `openTagPop` 2343, `closeTagPop` 2354, `updateTag` 2366; load-time swatches/types 2280–2297; listeners 2306–2383. The tag half of the document capture `pointerdown` (2384) became `closeTagPopOnOutsidePress`.
- State: R/W `editingTag`, `state.cards[].tags`; R `readOnly`, `cardEls`. Private: `els` (set by `initTags`; `ui()` throws before), `popMode` (v1 `popMode`), `syncPopMode(nextMode: TagProp)` (v1 named it `mode`, shadowing the sync mode), `currentTag`, `syncPopSwatches`, `focusLabel`. `updateTag` is exported but has no importer outside the module.
- **`initTags()`** builds the colour swatches, the custom colour input and the type buttons (in that order), then registers the 9 popover listeners: `#tag-prop` click, `#type-list` click, `#tag-label` `input` and `keydown`, `#tag-swatches` click, `#tag-color-custom` `input`, `#tag-done` click, `#tag-remove` click, `#tag-pop` `pointerdown`.
- Imports: filter-ui (`renderFilter`), links, cards (`updateCardEl`), persistence. Imported by: boards, canvas (`placePop`), cards, frames, global, history-ui, persistence, tidy-ui.
```ts
export function initTags(): void;
export function openTagPop(cardId: string, tagId: string): void;
export function closeTagPop(skipSave?: boolean): void;
export function updateTag(patch: Partial<Pick<Tag, 'prop' | 'label' | 'color'>>): void;
export function placePop(): void;
export function closeTagPopOnOutsidePress(target: EventTarget | null): void;   // called by global's shared pointerdown
```
- Risks: blank tags are removed only through `closeTagPop`; `#tag-remove` does not call `renderFilter` and its `maybeApplyPending()` is dead (bug 37); the chip selector uses the unescaped tag id (bug 36); swatch and type-button creation order.

### 5.11 `features/filter` (`filter-ui.ts`)
- v1: `renderFilter` 2476, `renderFilterMenu` 2508, `openFilterMenu` 2537, `closeFilterMenu` 2538, `addFilter` 2539, `removeFilter` 2545; listeners 2546–2565. The rules are in `src/filter/filter.ts` (§3.4). Row 14A moved the menu and the text box's listeners to `features/field/results.ts` (below).
- State: R/W `filterTags`, `filterKeys`; R `state.cards`, `cardEls`. Private: `els` (set by `initFilter`; `ui()` throws before), `keyOf`. `addFilter` and `removeFilter` are called by `features/field`.
- **`initFilter()`** looks up the bar's elements and registers 2 listeners: `#tag-filter` `pointerdown`; `#filter-chips` `click`.
- Imports: field (`refreshView`, `viewChip`), links. Imported by: canvas and tags (`renderFilter`), field (`addFilter`, `removeFilter`).
```ts
export function initFilter(): void;
export function renderFilter(): void;
export function addFilter(key: string): void;
export function removeFilter(key: string): void;
```

**`features/field` (`results.ts`)**, added after v1 (docs/workflow-map.md row 14A; design `docs/proposals/toolbar.md` §5, mockup Desktop 3). The text box's keys and the results list in `#filter-menu`. What a text finds, and in which order, is `search()` in `src/search/search.ts` (pure). On a board with other sheets (row 27C) it also gets their cards, read from the stored boards (`cardsOf`, once per stored body), lists them after everything found on the open sheet, and `goToSheet` opens the sheet before it goes to the card.
- State: R `state`, `boards`, `currentId`, `filterKeys`, `filterTags`. Private: `els`, `active` (the highlighted row's id), `wasEmpty`, `full` (categories shown in full). Nothing is saved.
- Rows are `.filter-opt` buttons; `data-key` is the row's id: a filter's key, or `card:`, `frame:`, `lane:`, `link:`, `note:`, `board:`, `goto:` with an id, or `more:` with a category's label.
- Going somewhere is the owner's function: `goToCard`, `goToFrame`, `goToLane`, `goToLink`, `flashPin`, `openBoard`.
```ts
export function initResults(): void;
export function refreshResults(): void;   // redraws the list if it is open; called by refreshView
```
- Leaving the field drops its text (row 14B): at rest it says only what the view shows.
- Risks: Escape stops propagation; blur closes on a 0 ms timeout; Enter looks its row up again and does nothing if it has gone.

**`features/field` (`view-chips.ts`)**, added after v1 (row 14B; design `docs/proposals/toolbar.md` §2, mockup Desktop 1). What shapes this viewer's view, in the order lens, Solo, filters: on one line in the field at rest, in full in the open list's "Showing" row (`.filter-showing`).
- State: R `lens`, `solo`, `filterTags`. No private state; the field's looks hang on two classes of `#tag-filter`: `.showing` (something shapes the view) and `.open` (the list is open, so the chips are there and not in the field).
- `#lens-chip` and `#solo-chip` are static markup; the filter chips are made by `renderFilter` with `viewChip`. Those that don't fit get `.folded` and are counted in `#filter-more`; how many fit is `fitCount` in `src/util/fit.ts` (pure).
```ts
export function initViewChips(): void;    // #lens-end and #filter-more click, window resize
export function refreshView(): void;      // after a change to the lens, Solo or the filter
export function foldChips(): void;        // after a change to the room there is
export function viewChip(key: string, label: string, title: string, color?: string): HTMLElement;
export function showingRow(): HTMLElement | null;
export function removePart(key: string): void; // 'lens', 'solo' or a filter's key
```
- Risks: `GAP`, `PADDING` and `INPUT` repeat app.css; the list is inside `#tag-filter`, so a selector for the field's own chips must not reach into it.

**`features/field` (`field-state.ts`, `action-list.ts`, `actions.ts`)**, added after v1 (row 14C; design `docs/proposals/toolbar.md` §3, §4, mockup Desktop 2). The field has three states, set only by `setField`: at rest, the action list (`#field-actions`), search (`#filter-menu`). Both open in `#field-drop`.

- The rows are static markup in `index.html`: the controls keep their ids and their own listeners (`#new-card`, `#undo`, `#lens`, the zoom buttons, `#theme-btn` and the rest), so running an action is a click on its control, and `disabled` says it can't run now. `ACTIONS` maps names and keys to controls, for the list's keys and for search. A new action adds its row and its line; the list has no rows for features that aren't built.
- The list has the focus itself, so letters run rows. It stops every unmodified key, so the board's single keys never act under it; `Ctrl` keys go through, and undo and redo close it. A row in `[data-stay]` (lens, zoom, theme) leaves it open.
- On a touch screen, or below 760 px, a search without a text shows the actions too (`#field-drop.both`), as there is no Space key.
- Space itself is in `features/global` (§5.17).

```ts
export function setField(next: FieldState): void; // 'rest' | 'actions' | 'search'
export function openActions(): void;              // Space, #field-space click
export function runAction(name: string): void;
export function initFieldState(): void;           // window resize
export function initActionList(): void;           // list keydown, click, focusout; #field-space, #field-search, #field-boards click
```

### 5.12 `features/history` (`history-ui.ts`)
- v1: `syncHistUI` 2394, `histReset` 2398, `histCheckpoint` 2408, `histTouch` 2415, `histRemote` 2421, `histApply` 2427, `histBusy` 2439, `undo` 2440, `redo` 2450; listeners 2460–2461. The stack rules are in `src/history/history.ts` (§3.5).
- State: R/W `history`, `histTimer`, `histMuted`, `state`, `selected`, `multi`, `hoverCard`, `hoverLink`, `tidyUndo`; R `readOnly`, `loaded`, `editingTag`, `labelEdit`, drag flags. Private: `histApply`, `histBusy`, `els()`. `histTimer`/`histMuted` are read only here.
- **`initHistory()`** registers the `#undo` then the `#redo` click.
- Imports: canvas, shell, tags, links (`endLabelEdit`), persistence. Imported by: boards (`histReset`), persistence (`histCheckpoint`, `histRemote`, `histTouch`, `syncHistUI`), global (`undo`, `redo`).
```ts
export function initHistory(): void;
export function syncHistUI(): void;
export function histReset(): void;
export function histCheckpoint(): void;
export function histTouch(): void;
export function histRemote(): void;
export function undo(): void;
export function redo(): void;
```
- Risks: see §3.5; `histApply` closes the popover and label edit and blurs before replacing `state`; a parked remote body applied inside undo/redo leaves a stray undo entry (bug 40).

### 5.13 `features/tidy` (`tidy-ui.ts`)
- v1: `tidyBoard` 1849, `animateCards` 1951, `undoTidy` 1971; listeners 1989–1990. The layout is in `src/tidy/tidy.ts` (§3.6); production uses `layoutLinks`.
- State: R/W `state.cards`, `state.links`, `tidyUndo`; R `readOnly`, `loaded`, `cardEls`. Private: none besides the listeners' wiring; passes the store's `hasCard` to `restoreTidy`; the write-only `animateCards.running` flag was dropped. `tidyBoard` and `undoTidy` are exported but have no importer outside the module.
- **`initTidy()`** registers the toast's `#toast-undo` click, then the `#tidy` click.
- Imports: canvas (`fitAll`, `rectOf`), shell, tags, links, persistence. Imported by: frames (`animateCards`, for the take-out animation).
```ts
export function initTidy(): void;
export function tidyBoard(): void;
export function animateCards(target: ReadonlyMap<string, Point>, done: () => void): void;
export function undoTidy(): void;
```
- Risks: sides are applied before the animation starts; reduced motion → one frame; `done` order (`scheduleSave`, `fitAll(1)`, toast); the undo toast's links bug (bug 2).

### 5.14 `features/boards`
- v1: `renderBoardUI` 2573, `placeBoardPanel` 2626, `openBoardPanel` 2631, `closeBoardPanel` 2637, `openBoard` 2652, `createBoard` 2672, `renameBoard` 2677, `deleteBoard` 2687; `ICON_EDIT`, `ICON_DEL`; listeners 2641–2643, 2779.
- State: R/W `boards`, `currentId`, `meta`, `state`, `lastSavedJson`, `dirty`, `saveTimer`, `writing`, `sync`, `pendingRemote`, `selected`, `hoverCard`, `hoverLink`, `boardEdit`, `localStore`; R `readOnly`, `loaded`. Private: `els()`, `ICON_EDIT`, `ICON_DEL`.
- **One `initBoards()`** registers `#board-btn` click, `#board-panel` `keydown`, `#board-new` `submit`, then the `window` `hashchange` (v1 2779 came after the export/import listeners; those are on other targets, so the order is unobservable). `placeBoardPanel` is exported because `global`'s window `resize` calls it. `openBoardPanel`, `renameBoard`, `deleteBoard` have no importer outside the module.
- Imports: canvas, tags, history-ui, shell, persistence (`flushNow`, `handleWriteError`, `scheduleSave`, `writeBoard`). Imported by: cards, frames (`closeBoardPanel`), global (`closeBoardPanel`, `placeBoardPanel`), io (`openBoard`, `renderBoardUI`), persistence (`createBoard`, `openBoard`, `renderBoardUI`). `sleep` is `util/async.ts`; the saved-view removal in `deleteBoard` is `lsRemove`; the db collection is `BOARDS_COLLECTION`.
```ts
export function initBoards(): void;
export function renderBoardUI(): void;
export function placeBoardPanel(): void;
export function openBoardPanel(): void;
export function closeBoardPanel(): void;
export function openBoard(id: string): Promise<void>;
export function createBoard(name: string, quiet?: boolean): Promise<string>;
export function renameBoard(id: string, raw: string): Promise<void>;
export function deleteBoard(id: string): Promise<boolean>;    // whether the board is gone
```
- Row 27B: draws groupings through `features/sheets/rows.ts`; `createBoard` resolves with the new board's id; `boardLocked` is exported.
- Risks: `renderBoardUI` returns early while the rename input has focus; `openBoard` order (flush, then replace, then `clearCanvas`, `syncAll`, `histReset`, hash, view); `createBoard('…', true)` leaves the board unsaved; db `delete()` (2693) is in `docs/runtime/README.md` since the Phase 1 review; `openBoard` leaves `tidyUndo` and the status alone (bugs 2, 46); `deleteBoard` drops pending edits before trying the delete and retries nothing (bugs 14, 47).

### 5.15 `features/io`
- v1: `ioNote` 2710, `snapshotAll` 2711; listeners 2716 (export), 2744 (import).
- State: R `boards`, `currentId`, `meta`, `state`, `readOnly`, `downloadsCap`; W `boards` (import). Private: `exportBoards`, `importBoards(input)`, `ioMsg()`, `isImportFile`, `MAX_IMPORT_BYTES`, `IMPORT_ID`, `ioMsgEl`. `isRecord` is imported from `util/guards`. `snapshotAll` is exported but has no importer outside the module.
- **`initIo()`** registers `#export-boards` click and `#import-file` change. `#clean-images` (v1 2743, between them) is `images`' `initCleanImages()`; `main.ts` calls `initIo()` first (three different elements, so the order is unobservable).
- Imports: images (`collectImages`, `importImages`), boards (`openBoard`, `renderBoardUI`), persistence (`handleWriteError`, `writeBoard`). Imported by: images (`ioNote`). **`io` and `images` import each other** (§5.9); the io failure-path render-sequence test depends on the fake's snapshot timing.
```ts
export function initIo(): void;
export function ioNote(text: string, kind?: 'error'): void;
export function snapshotAll(): ExportedBoard[];
```
- Added after v1 (row 27A): `exportedGroups` and `importGroups` carry the groupings; a file without them, and an export without any, are as before.
- Added after v1 (row 28A): `exportedCrosslinks` and `importCrosslinks` do the same for the links between boards. Import doesn't add a link that already joins the same cards with the same direction and label.
- Added after v1 (row 29B): `exportOpen` (an export file of the open board) and `exportForAgent` (`changes/agent-file.ts`, pure: the board, the instructions and the answer to fill in). `renderExportOpen()` names the open board above their buttons; `renderBoardUI` calls it. The three exports share `saveFile`.
- Risks: payload key order and 2-space formatting; filename date in UTC; `declined`/`rate_limited` messages; import id/name rules and sequential writes (v1-map §6.4); a failed import write retries nothing (bug 47).

### 5.16 `features/desktop`
- v1: `drawAppIcon` 2889, `setupDesktop` 2904. Isolated: only `#install-app` and the `desktop` capability. No store access; imports only `util/dom`. `main.ts` calls `setupDesktop()` unawaited, before the `use` calls, so `use('desktop')` is asked first. `drawAppIcon` has no importer outside the module.
```ts
export function setupDesktop(): Promise<void>;
export function drawAppIcon(): string;
```
- Risks: `'opened'`/`'cancelled'` keep the current button; `'installed'` re-reads `state()`.

### 5.17 `features/global`
- v1 listeners: `document` `pointerdown` capture 2384 (tag popover and board panel outside-press), `#new-card` click 2836, `#empty-new` click 2860, `window` `keydown` 2866 (v1-map §4.4), `window` `resize` 2886. No named v1 functions. Four inits, so each listener keeps its v1 position among the other registrations (§5.19).
```ts
export function initOutsidePress(): void;    // one capture pointerdown on document: closeTagPopOnOutsidePress, then the board-panel half
export function initNewCardButton(): void;   // #new-card click -> addCardAtCenter
export function initEmptyNewButton(): void;  // #empty-new click -> addCardAtCenter
export function initGlobal(): void;          // window keydown, then window resize
```
- Imports: tags, boards, selection, history-ui, links, frames, pins, cards. Imported by: `main.ts` only.
- Risks: shortcut branch order and non-exclusive branches (no `return` after Delete); Ctrl+Alt+A selects all (bug 49); the outside-press listener must stay one capture listener (or two registered in the same order: tags first, then board panel); the board-panel half reads `#board-btn`/`#board-panel` itself.
- **Space** (row 14C, `docs/proposals/toolbar.md` §4) opens the action list, unless a text has the focus, a button reached with Tab has it, a menu, popover or the board panel is open, or a pointer is down. "Reached with Tab" is `:focus-visible` read at `focusin`: at `keydown` it is true of a clicked button too.

### 5.18 `util`
- v1: `$` 666 (dom, now `query`); `uid` 701 (id); `sleep` 705 (async); `lsGet` 703, `lsSet` 704 (storage, plus the new `lsRemove`); `plural` 2571 (text). New, no v1 function: `isRecord` (guards; shared by `features/images` and `features/io`, which each had a private copy). `clamp` 983 and `cssId` 984 are private to `features/pins`. `plural` is pure.
```ts
// util/dom.ts
export function query<T extends Element>(selector: string, type: new () => T): T;   // throws if missing or of another type (v1's $ returned null)
// util/id.ts
export function uid(): string;                                  // 10 characters; crypto.randomUUID when present, else Math.random
// util/async.ts
export function sleep(ms: number): Promise<void>;
// util/storage.ts   localStorage that never throws
export function lsGet(key: string): string | null;
export function lsSet(key: string, value: string): void;        // swallows a full quota (bug 4)
export function lsRemove(key: string): void;
// util/text.ts
export function plural(n: number, one: string, many: string): string;
// util/text-width.ts   (row 11A) one canvas, made on first use
export function textWidth(text: string, font: string): number;  // px; 0 where canvas can't measure
// util/guards.ts
export function isRecord(v: unknown): v is Record<string, unknown>;   // truthy object (arrays included), as v1's truthiness tests
```

### 5.19 `main.ts`

Boot only; v1's script ran as one IIFE at module scope now (same statement order). It imports `styles/app.css` first (the build puts it back in `<head>`), then calls `initTheme()` (new since v1, first so nothing is drawn in the wrong theme; §5.20), then, in v1's registration order: `initFrames()`, `initLinks()`, `initTidy()`, `initCards()`, `initTags()`, `initOutsidePress()`, `initHistory()`, `initFilter()`, `initBoards()`, `initSheets()` (row 27B), `initIo()`, `initCleanImages()`, `initCanvas()`, `initNewCardButton()`, `initImages()`, `initEmptyNewButton()`, `initZoomControls()`, `initGlobal()`; then `setupDesktop()` (unawaited); then the initial `store.view`, `applyView()`, `syncAll()`; then the `claude.use` calls in the order `downloads`, `assets`, `db` (a missing `db` or a rejection runs `startLocal()`, otherwise `startDb(database)`), or `startLocal()` when `window.claude` is absent. Listener order matters only where two listeners share a target and event (`#viewport` `pointermove`: canvas, then `images`' `lastClient`; `window` `keydown` capture in frames vs bubble in global; the `document` capture `pointerdown`), but keeping the whole order is cheapest. The v1 lines each init stands for: frames 1516–1637, links incl. markers 1651–1845, tidy 1989–1990, cards 2163–2257, tags 2280–2383, outside press 2384, history 2460–2461, filter 2546–2565, boards 2641–2643 and 2779, io 2716 and 2744, clean-images 2743, canvas 2788–2833, `#new-card` 2836, images 2837–2859, `#empty-new` 2860, zoom 2861–2865, global 2866–2886.

### 5.20 `features/theme`
- New since v1 (no v1 lines). The colour theme: System, Light or Dark, cycled by `#theme-btn` in the action list, which names it in `#theme-name`. `app.css` reads `<html data-theme="light|dark">`; no attribute is System, where its `prefers-color-scheme` rule follows the OS live. The choice is the viewer's, kept in localStorage `tether-theme` (`'light'` or `'dark'`; System removes the key; any other value reads as System), never in a board document. Works the same in db and local mode, and in a view-only board.
- State: no store access. Private: the current mode, in `initTheme`'s closure. Imports only `util/dom` and `util/storage`. Imported by: `main.ts` only.
```ts
export type ThemeMode = 'system' | 'light' | 'dark';
export const THEME_KEY = 'tether-theme';
export function readTheme(): ThemeMode;
export function applyTheme(mode: ThemeMode): void;   // <html data-theme>, #theme-btn data-mode, aria-label, title
export function initTheme(): void;                   // applyTheme(readTheme()), then the #theme-btn click
```
- Risks: `#theme-btn`'s `data-mode` picks which of its three icons shows (CSS); the dark palette is written twice in `app.css` (the media query and `[data-theme="dark"]`), so a colour change must change both.

### 5.21 `features/minimize` (`minimize-ui.ts`)
- Added after v1 (docs/workflow-map.md row 2; look from row 11A, the approved mockups). A minimized frame is drawn as a tile at its top-left corner: a summary, 264 px wide (chevron, title, card count on the right, "n done · m open" under the title, a bar of type colours at the bottom) or a chip, as wide as its title (chevron, title, count). Both have the frame's tint and a stacked edge. The chevron (`.frame-min`) opens it; on hover the style toggle `.frame-style` and the menu button `.frame-more` take the count's place and the count starts the line (`data-count`). A tile has no delete button: Delete frame is in the frame menu. With a filter on, a tile with matches says "N match" and names them on its line (`fitNames`); one with none gets `.nomatch` (dimmed, "no match"). The peek opens below the tile (above it near the window's bottom), each card with its type colour. Its cards get `.in-min` (hidden, not hit-testable, still measurable); links into it end on the tile, links that then join the same two things merge into one line labelled ×N (no arrowheads if they point different ways), links inside it hide. Lines ending on a tile get `.routed` and can't be selected or edited; a sidebar row for the link opens the frame.
- Per viewer: localStorage `tether-min-v1-<boardId>` = `{ min: [frameId], chip: [frameId] }` (`MIN_KEY`, `schema/keys.ts`), loaded by `openBoard`, removed with the board, pruned of gone frames when written. Never in the board: minimizing writes nothing, and `renderFrames` neither fits nor writes back a minimized frame, so its saved box stays the last open one (moved by a tile drag).
- State: R/W `minimized`, `chipStyle`, `selected`, `multi`, `annotating`; R `state`, `filterKeys`, `frameEls`, `currentId`, `frameDragId`, `dragCardId`. Private: the peek element `#tile-peek` (made on first use), its frame and timers.
- Opening: the frame button `.frame-min` (or M on a selected frame, also for viewers), a double click on the tile, the peek's "Open frame" or a card in it, `goToCard` and `jumpTo` (`revealCard`). Minimizing selects the frame instead of a hidden card, a link into it, or hidden multi-selected cards. Select-all and the marquee skip hidden cards. A card dropped on a tile joins the frame and hides.
- Imports: links (`renderLinks`), selection, cards (`goToCard`). Imported by: frames, links, cards, global, boards.
```ts
export function loadMinimized(): void;
export function forgetMinimized(boardId: string): void;
export function isMinimized(frameId: string): boolean;
export function applyMinimized(next: Set<string>): void;            // the new minimized set: selection off hidden cards, save, full renderLinks
export function setMinimized(frameId: string, min: boolean): void;   // one frame, through applyMinimized
export function toggleMinimized(frameId: string): void;
export function toggleTileStyle(frameId: string): void;
export function revealCard(cardId: string): boolean;                 // opens the card's minimized frame
export function paintTile(fr: Frame, el: HTMLElement): void;         // classes and tile text; writes only what changed
export function closePeek(): void;
export function initMinimize(framesLayer: HTMLElement): void;        // hover → peek
```
- Risks: a tile's size depends on its text, so `renderLinks` paints tiles before it measures (`paintTiles`, `measureTiles` in frames); the partial redraw (`renderLinks(changed)`) assumes routing changes only on a full redraw, so anything that minimizes, opens, or moves a card into or out of a minimized frame must call `renderLinks()`.

### 5.22 `features/minimize` (`solo.ts`, `frame-menu.ts`)
- Added after v1 (docs/workflow-map.md row 3). **Solo** keeps one frame open and minimizes every other one (their tiles get `.faded`); the field's chip `#solo-chip` ("Solo: <title>", `#solo-name`, `#solo-end`; §5.11) shows it. Esc (after the tag popover, board panel, frame menu and pin annotation) or the chip's × ends it: exactly the frames minimized before it (`store.solo.before`) are minimized again, whatever was opened or minimized during it. Starting Solo on another frame keeps the first "before". Solo is not remembered: while it runs, `saveMinimized` stores `before`, so a reload comes back as before Solo. A Solo whose frame is gone ends quietly on the next redraw (`syncSolo`, called by `paintTiles`).
- **Frame menu** (`#frame-menu`, made on first use) from each frame's `.frame-more` button: Minimize/Open (M), Solo this frame/End solo (Shift+M), Minimize all others, Open all frames, and (row 11A, not on view-only boards) a red Delete frame after the Status group, which calls the `del` that frames passes in (frame-menu must not import frames). The last two end any Solo and are remembered. Arrow keys move between items; a press outside or Esc closes it. Works on view-only boards (nothing is written to the board). Look from row 11B, as on the mockups: section heads in small capitals, separators (`.menu-sep`) before Status and before Delete, plain key hints (`.kb`), the checked row on the hover colour. The frame being soloed gets `.solo` (a light tint); the other tiles keep their own style, faded.
- State: R/W `solo`, `minimized` (through `applyMinimized` in `minimize-ui.ts`, which also moves the selection off newly hidden cards and links). Private: the menu element and the frame it is open for.
```ts
// solo.ts
export function startSolo(id: string): void;
export function endSolo(): void;
export function toggleSolo(id: string): void;
export function minimizeOthers(id: string): void;
export function openAll(): void;
export function syncSolo(): void;          // ends a Solo whose frame is gone; refreshes the field when the name to show changed
export function initSolo(): void;          // #solo-end click
// frame-menu.ts
export function openFrameMenu(id: string, button: HTMLElement, del?: (id: string) => void): void;
export function closeFrameMenu(): boolean; // true if it was open
```
- Risks: `syncSolo` can change `minimized` inside a redraw, before measuring; `deleteFrame` redraws links whenever Solo is on, so the frames Solo minimized reroute when it ends.
- **Status in the frame menu:** a Status radio group (Focus, Active, Done, Dropped), left out on view-only boards. It sets `Frame.status` as one undo step.

### 5.23 `features/status` (`status-ui.ts`)
- Added after v1 (docs/workflow-map.md row 4).
  - **Status menu.** A card's number opens `#status-menu` (made on first use) with "Copy reference #n", Duplicate (row 25A), a separator, and Focus 1, Active 2, Done 3, Dropped 4, each with a status icon (`.st-ico`) and a plain digit (`.kb`); the current one is tinted (row 11C, as on the Status mockup). On a view-only board the number copies the reference directly, as before.
  - **Keys 1–4** set the status of the selected cards. They do nothing while typing, on view-only boards, or with a modifier key.
  - **Checkbox.** It sets Done or Active.
  - **Undo and saving.** Each change is one undo step (one `scheduleSave`), and a change that alters nothing saves nothing.
- **Looks:**
  - Cards get `st-focus` or `st-dropped`, a `.card-state` label (beside the number in `.card-meta`: "● Focus · #3", "Dropped · #5"), and `in-dropped` when they sit in a Dropped frame. Done cards are drawn slightly lighter.
  - Frames get `st-*` and a `.frame-badge`, painted by `paintTile`.
  - Links touching a dropped card get `faded`. `renderLinks` sets this on the full redraw.
  - A minimized Done or Dropped frame defaults to a chip reading "✓ all done" (green) or "dropped" (faded, dashed outline), unless the viewer chose a style. That choice is kept in the record's `chip` or `sum` list, and the store holds it as `sumStyle`.
```ts
export function setCardsStatus(ids: Iterable<string>, s: Status): void;
export function openStatusMenu(card: Card, button: HTMLElement): void;
export function closeStatusMenu(): boolean; // true if it was open
```
- Risks: `faded` is set only on the full redraw, so anything that changes a status must call `renderLinks()`.

### 5.24 `features/status` (`lens-ui.ts`)
- Added after v1 (docs/workflow-map.md row 5). The `#lens` radio group in the action list (`#lens-step`, or V there, goes to the next) shows **All**, **Current** or **Focus** (`lensFaded` in `status`). What the lens leaves out gets `.ghost`: cards, frames, and links with a ghost end. Ghosts stay clickable, and hover, selection or a filter match brings them forward. Focus with nothing in focus fades nothing and shows `#lens-hint`. Any lens but All also has a chip in the field (`#lens-chip`, §5.11).
- Per viewer, one setting for every board: localStorage `tether-lens` (`LENS_KEY`, removed for All). Read by `initLens` before the first board renders. Never written into a board, so it works on view-only boards.
- State: R/W `lens`; R `state`, `cardEls`, `frameEls`.
```ts
export function setLens(lens: Lens): void;
export function paintLens(): ReadonlySet<string>; // toggles .ghost on cards and frames; returns the ghost cards for links
export function initLens(): void;
```
- Risks: `paintLens` runs inside `renderLinks` on both the full and the partial redraw, so a change of status, link or frame membership updates the lens as long as it redraws links.

### 5.25 `features/lanes` (`lanes-ui.ts`)
- Added after v1 (docs/workflow-map.md row 6A). Draws `state.lanes` in `#lanes`, a screen-coordinate layer inside `#viewport` before `#world`, so lines stay thin at every zoom and endless lines stop at the screen's edges. Each lane is `.lane[data-lane]` with `.lane-line`, `.lane-hit` and a `.lane-title` button; sub-lanes add `.sub`, the selected lane `.selected`.
- Editing: `#add-lane` or L starts placing (`#lane-hint`, `#lane-guide`; Tab picks the direction of the first lane only), a click places, and `#lane-title-input` takes the title (Enter or blur saves, Esc or blank cancels). A new lane's field has `#lane-input-hint` under it. A click on a line selects it and shows `#lane-tools` (move handle `[data-act="move"]`, which drags like the line, rename, delete); the look follows the approved mockups (row 11D); dragging a selected top lane moves it with its sub-lanes, and a selected sub-lane slides along its parent; a click on the title renames. Row 6B: hovering an unselected lane shows `#lane-plus`; dragging it 12 px off one side draws a sub-lane (`#lane-preview`, `#lane-run`) and opens its title field. Delete removes the lane and its sub-lanes with a toast whose Undo puts them back. Every change is one `scheduleSave`, so one undo step. Nothing is editable on a view-only board (`.app.readonly` turns off the pointer; `setReadOnly` calls `stopLaneEditing`).
- State: R/W `state.lanes`, `state.laneDir`, `selectedLane`, `tidyUndo` (cleared on delete, so the toast's Undo is the lane's); R `view`, `readOnly`, `loaded`. Private: placing, the title field (a new lane's draft or the lane being renamed), the sub-lane being drawn, the last delete.
```ts
export function renderLanes(): void;            // from syncAll and applyView
export function selectLane(id: string | null): void;
export function startPlacing(): void;
export function renameLane(id: string): void;
export function deleteLane(id: string): void;
export function laneEscape(): boolean;          // the global Esc chain
export function stopLaneEditing(): void;
export function initLanes(): void;
```
- Risks: `renderLanes` runs on every pan step, so it only moves existing elements; lane edits call `syncAll`, which owns the empty-board prompt (hidden while there are lanes). `setSelected` clears the lane selection and `selectLane` clears the card selection, so the two are never both set.

---

### 5.26 `features/lock` (`lock-ui.ts`)
- Added after v1 (docs/workflow-map.md row 13B, `docs/proposals/board-lock.md` section 7, mockups L1–L3 and Desktop 8). The Edit/Read switch (`#mode-edit`, `#mode-read`, tooltip `#mode-tip`), the action list row `#lock-toggle` and the refusal note `#lock-note` (3 s, Switch to Edit). Both controls call `setLocked()`; `applyEditable()` paints them, the chip `#lock-chip` (CSS shows it on `.app.locked`) and the row's and footer's wording, so a lock from another tab shows too.
- Refusals: global.ts's locked branch calls `showLockNote()` for N, D, F, L, I, Delete with a selection, Ctrl/Cmd+Z/Y; lock-ui itself catches double-click on `#viewport`, a press on a card, a frame or anything else on the board that moves 4 px, and typing into a field the lock made read-only. Selection, Show and the other looking keys never show it.
- Dragging: that press is handed to the canvas (`grabBoard` in canvas.ts), so on a locked board a drag from anything pans, and a second finger pinches. Not from the tile peek; Shift on a frame still draws the marquee.
```ts
export function initLockUI(): void;
export function showLockNote(): void;   // only when locked, not view-only
export function paintLockWords(): void; // the texts of src/lock/words.ts, for a board or a sheet
export function hideLockNote(): void;
```

### 5.27 `features/sidebar` (`sidebar.ts`)

Added after v1 (docs/workflow-map.md row 17A; design `docs/proposals/links-focus-sidebar.md`, mockups Desktop 5A, 5C, 5D and 5E). `#side`: the card last selected, its links (`neighbours`, `src/graph/graph.ts`) and the Focus cards (`focusCards`, `src/status/status.ts`).

- **Redraw.** `refreshHighlights` calls `renderSidebar`, which every selection, link, status, title and sync redraw reaches. It compares what the rows show with what was drawn last and rebuilds only on a difference; during a card drag or resize it does nothing. "off screen" is worked out on a rebuild and once the view settles (`sideViewSettled`, from `applyView`), never per frame.
- **Dot.** `.side-dot` is filled with the colour of the card's type tag (`cardType`, `--type-c`), hollow without one; `data-status` adds the Focus ring or fades a dropped card's. A done row ends in `.side-tick`.
- **Comments (row 24C).** Comments holds what `features/comments/popover.ts` puts there: `sideComments()` names the card while the sidebar is open with Comments unfolded, `openSideComments()` is the popover's expand button. Open comments lists `openConversations`, with how many are new; after a comment is read or changed the popover calls `renderSidebar()` itself.
- **Links to other boards (row 28C).** `.side-far` rows under "On other boards", after the card's own links and counted with them; a click follows the link, or opens the panel if the card there was deleted. `refreshCrosslinks` redraws them. `openSideLinks()` is the panel's button.
- **Hover.** `store.sideHover` is the row under the pointer or the keyboard. With a link, `linkHighlighted` lights that link alone; `.side-hit` rings the card, or the tile it is behind.
- **Room.** `sideWidth()` is what it covers. `freeWidth()` (`features/canvas`) is the rest, which flying, fitting, zoom buttons, `goToCard` and a new card use.
- **State.** `tether-side`: `open` and `fold`, for every board. Below 760 px it covers the window, closes before a row flies, and is never restored open. Nothing is written into a board.

### 5.28 `features/scanner` (`scanner.ts`, `heatmap.ts`)
- Added after v1 (docs/workflow-map.md row 16, `docs/proposals/scanner.md`, mockups Desktop 6 and 6b). The action list row `#scanner`; `#scan-view` (crosshair, heatmaps) and `#scan-layer` (takes the pointer, message `#scan-msg`). The running scan is private module state. Never writes the board; the view moves through canvas.ts's `centreView`.
- Pointer capture: `free` is set only when the browser refuses, and only then does the pointer's place on the screen steer. Losing a granted capture ends the scan, as the browser keeps that Esc.
- The crosshair is at the window's centre, so a pinch calls `zoomAt` there, not `zoomCenter`, which uses the room beside the sidebar (`freeWidth`). CSS hides an open sidebar during a scan; its state is not touched.
- `renderLinks` calls `refreshScan` (row on or off, measure again on the next frame); `clearCanvas` calls `endScan`. `heatmap.ts` computes the grey curve in `setUp` and only slides it in `draw`.
```ts
export function initScanner(): void;
export function refreshScan(): void;
export function endScan(): void;
```

### 5.29 `features/comments` (`popover.ts`, `tab.ts`, `seen.ts`, `removed.ts`)

- `popover.ts`: a card's conversation. `#comments-talk` is one block of static markup outside `#cards` (so writing in it doesn't hold back remote changes) that moves between the popover `#comments` and `#side-comments-body`: `renderComments()` puts it in the sidebar whenever `sideComments()` names a card. `toggleComments(id)` (tab, C), `goToComment(cardId, id)` (a search row), `escapeComments()` (Esc: edit, then buttons, then close), `renderComments()` (from `refreshHighlights` and `applyEditable`; closes it when its card isn't selected any more, and rebuilds only when what it shows changed), `placeComments()` (from `applyView` and resize), `initComments()`. Private: the open card, the comment whose buttons show, and what is typed, by board and card. Every change goes through `change()`: save at once, checkpoint, and a refusal when the board would pass `MAX_BOARD_BYTES`.
- `tab.ts`: `TAB_HTML`, `renderTab(el, card)` (from `updateCardEl`), `watchTab(el)` (moves the tab off the handles of a low card, `.cmt-low`).
- `seen.ts`: `unseen(card)`, `markSeen(card)`, `forgetSeen(boardId)` on `tether-seen-v1-<board>`.
- `noticeRemoved(before)`: after persistence applied a remote body, a toast with Undo when cards that are still there lost comments; `noticeDeleted(before)`: the same for a comment the user deleted. `initRemoved()` registers the Undo listener on the shared `#toast-undo`; showing the notice clears `store.tidyUndo`, so one click never does both.
- Private: the last notice (board id, text, what was lost).

### 5.30 `features/duplicate` (`duplicate-ui.ts`)
- Added after v1 (docs/workflow-map.md row 25A; `docs/proposals/duplicate-and-copy-image.md`). Adds what `duplicateCards` made to the board, on top and selected, with one `scheduleSave`. Called by D (global.ts), `#duplicate` in the action list, and the number menu, whose own D copies the menu's card.
```ts
export function duplicate(ids: Iterable<string>): void;
export function duplicateSelected(): void; // a toast when no card is selected
export function initDuplicate(): void;
```

### 5.31 `features/sheets`
- Added after v1 (docs/workflow-map.md row 27B; `docs/proposals/board-sheets.md`, mockups 1–4b). Boards grouped as the sheets of one board: `sheets.ts` (breadcrumb `#sheet-crumb` and the sheet menu), `add-menu.ts` (Add a sheet), `rows.ts` (groupings in the boards list, "Group with other boards" and its tip), `forms.ts` (`#group-form`: group, and Manage sheets), `popup.ts` (`#sheet-menu` and `#sheet-sub`, one beside the other), `dom.ts` and `icons.ts` (shared parts), `actions.ts` (every change).
- **What writes what.** Every change to a grouping goes through `changeGroup` and writes only `groups`. `actions.ts` writes a board in three cases: a never-saved board before it is grouped, the lock of a sheet, and Delete sheet, the only one that removes cards. A board is always written or deleted before the grouping.
- `renderBoardUI()` calls `renderSheets()`, and a change from the store reaches it through `groupHooks`. An open menu is redrawn in place and keeps its focus, but waits while a name is typed in it or beside it; an open form is not redrawn, and `applyForm` merges what changed meanwhile.
- Without `canGroup()` the menu only switches sheets. A locked sheet can't be renamed or deleted, but can be moved, taken out and unlocked.
- Names are set with `textContent` or `value` only.
- Tests: e2e `sheets`; unit `groups/list`, `lock/words`.

### 5.32 `features/change-file`
- Added after v1 (docs/workflow-map.md row 29A, spec `docs/specs/change-files.md`). `screen.ts` works out the screen to show as plain data from the file and the boards as they are now; `draw.ts` turns it into elements (text only); `change-file.ts` holds the file under review, Apply, and the toast's Undo.
- Pure parts in `src/changes/`: `change-file.ts` (parsing, `boardStamp`, the words and the report) and `diff.ts` (the preview's rows). `util/canon.ts` gives JSON with sorted keys.
- **What writes what.** Nothing before Apply. Apply builds the screen again and, when it reads differently from the one shown, shows the new one instead. Otherwise `replaceBoard` (`features/changes`, shared with the inbox) puts the result in place as one undo step and saves it.
- `boards.ts` drops the review whenever the panel opens or closes, and doesn't redraw the list under it. `io.ts` hands a file over once `isChangeFile` says so.
- The toast's Undo acts only while its own toast shows and the board is as Apply left it.
- Tests: e2e `change-files`; unit `changes/change-file`, `changes/diff`.

### 5.33 `features/crosslinks`

- Added after v1 (rows 28B and 28C; `docs/proposals/links-between-sheets.md` round 5). Links to cards on other boards. Nothing here writes a board: every change goes through `changeCrosslink`. A card of the open board picked in the panel gets a normal link (`addLink`).
- `view.ts`: `linksOf(cardId)` (none while `crosslinksReady` is false), `farCard(end)` (the other card as it is now; `gone` only when `boardsConfirmed`), `boardLabel(id)`, `canLink()`.
- `pin.ts`: `PIN_HTML`, `renderPin(el, card)` (from `updateCardEl`), `renderPins()`, and the preview `#xlinks-tip`, which hides when the view moves.
- `panel.ts`: `#xlinks`, in the comments popover's frame and place. It and the popover close each other. `toggleCrosslinks`, `closeCrosslinks`, `escapeCrosslinks`, `renderCrosslinks` (from `refreshHighlights` and the refresh below; rebuilds only what changed), `placeCrosslinks` (from `applyView` and resize). The label's field is one element kept across redraws.
- `openForDrag(id, line)` (`panel.ts`, row 28C): a link dragged into empty space. The panel stands at the line's end (`placeUnder`) and only searches; it owns the line and removes it when it closes or a card is picked. A card of the open board is linked from the side or image pin dragged from. If links between boards can't be read, it searches the open board alone.
- `follow.ts`: `goToSheet(board, card)` (also used by the search), `follow(to, from)`, and "Back to" (`#xlinks-back`), which ends when another board opens.
- `change.ts`: make, change, delete, each with its message; Undo on the shared `#toast-undo`, as in `comments/removed.ts`.
- `crosslinks.ts`: `initCrosslinks()`; `refreshCrosslinks()` redraws pins, panel, sidebar and Back, from `crosslinkHooks`, `renderBoardUI` and `applyEditable`.
- Shared with others: `src/store/stored-cards.ts` (`storedCards(id)`, a stored board's cleaned cards, cached by body) and `features/shell/beside-card.ts` (`placeBeside`, `placeUnder`, `keepInView`, `keyboardHeight`, also used by the comments).

## 6. Cross-cutting risks

| Risk | Where | Why it matters |
|---|---|---|
| Rendering writes state | `ensureSides` 1392, `renderFrames` 1460 | A refactor that makes render functions read-only changes saved documents and `currentBody()` comparisons. |
| JSON key order | `clean` 729/752–753, `bodyOf` 774, `fitAll` 888 vs `zoomAt` 877–879, export 2720 | Persisted strings and every `=== lastSavedJson` comparison depend on it. |
| Frozen db bodies | `clean` (never mutates input), `pendingRemote`, `boards[].data` | Mutating `data` from a snapshot throws in strict mode. |
| Deferred remote apply | `maybeApplyPending` callers (v1-map §7 T5) | Removing or adding a call site changes when remote edits appear. |
| Focus as state | `interacting()` 845, `histApply` blur 2430, `openBoard` blur 2656 | Moving elements out of `#cards` or changing what takes focus changes sync timing. |
| Async gaps | `openBoard` awaits `flushNow`; `finishLoad` not awaited | Ordering of snapshots vs board switch. |
| Load order | v1-map §7 T14 | DOM handles must exist before the first `syncAll`. As built, handles are looked up lazily, except in `filter-ui` and `tags`, whose `initFilter()`/`initTags()` must run before the first `syncAll` (through `renderFilter`) or popover use (`main.ts` order, §5.19). |
| `jsdom` layout | `rectOf`, `pinRect`, `fitAll`, `toWorld` | Differential tests see 0×0 elements; keep `cardEls` empty or stub sizes. |
| Expando state | v1-map §1.1 table | Typed code will want to replace these; any replacement must keep the same lifetimes (per element, per board, per page). |
