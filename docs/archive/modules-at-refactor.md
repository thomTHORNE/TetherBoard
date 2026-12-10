# Modules as built, extraction order, risks

Companion to `v1-map.md`, which has every function's reads, writes, calls and DOM. Line numbers are v1 line numbers; code in `src/` is named by file and function, never by line, so the references don't drift when code moves.

**Status (Phase 5).** Every module below exists. This file was written as a proposal in Phase 1 and was brought in line with the code after Phase 4; where the two differed, the code won. A transitional `src/legacy/app.js` (v1's script, shrinking with each extraction) and `src/legacy/bridge.ts` (a typed table of legacy functions that extracted modules still called) existed during Phase 4 and are gone; nothing imports `legacy/`.

**Home and pure core.** Every v1 function has exactly one **home**: the module where a function of that name lives after extraction (§9 lists all 175). Some homes are DOM wrappers whose logic moved into a pure module as a new function (the **pure core**); §9 names it. A pure module touches no DOM, holds no module-level state, and takes everything it reads as arguments; differential tests compare it with the v1 function given the closure state listed in "v1 test setup".

Contents

1. Layout, with adjustments
2. Shared types (schema)
3. Pure modules (Phase 3)
4. Store
5. Feature modules (Phase 4) and `main.ts`
6. Extraction order
7. Cross-cutting risks
8. Suspected v1 bugs
9. Function → module table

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
  history/history.ts         stack rules (pure)
  tidy/tidy.ts               layout, snapshot, restore, easing (pure)
  sync/sync.ts               write-error, snapshot, local-store and board-order decisions (pure)
  store/store.ts             the one `store` object, its types and the selectors (`cardById`, `hasCard`, ...)
  features/
    shell/shell.ts           status line, toast
    persistence/persistence.ts   save loop, remote apply, read-only, startLocal/startDb/finishLoad
    canvas/canvas.ts         view (pan, zoom, fit), whole-board render (syncAll, clearCanvas), rectOf
    cards/ selection/ links/ frames/ pins/ images/ tags/ boards/ io/ desktop/   one file each: cards.ts, selection.ts, ...
    filter/filter-ui.ts      filter bar UI (the rules are in src/filter/filter.ts)
    history/history-ui.ts    undo/redo UI (the rules are in src/history/history.ts)
    tidy/tidy-ui.ts          tidy UI (the layout is in src/tidy/tidy.ts)
    global/global.ts         document/window-level listeners: outside press, shortcuts, resize, new-card buttons
  styles/app.css
```

| Adjustment | Reason |
|---|---|
| `src/util/` | `query`, `uid`, `sleep`, `lsGet`, `lsSet` and `plural` are each used by two or more modules and belong to none of them; `lsRemove` has one caller (boards) and sits next to its siblings. `isRecord` (`guards.ts`, `!!v && typeof v === 'object'`) is used by `features/images` and `features/io`, which each had a private copy. They hold no state. `lsGet`/`lsSet`/`lsRemove` are the only `localStorage` wrappers; `storeImage`, `localImageBytes` and `cleanImages` (all in `features/images/images.ts`) call `localStorage` directly (v1 1170, 1176, 1257, 1268) and must keep doing so (they rely on the throw, or on the key list). `deleteBoard` (v1 2698) goes through `lsRemove`; v1 called `localStorage.removeItem` inside its own `try {} catch {}`, which is the same behaviour (never throws). `clamp` and `cssId` have one user each and are private to `features/pins/pins.ts` (no `util/math.ts`; `cssId` is not in `util/dom.ts`). `features/shell/shell.ts` imports `query` from `util/dom.ts` like every other feature. |
| `src/graph/graph.ts` | `lineageLinks` (1706) and `sameEnds` (1754) are link-graph rules, not geometry or layout. Both are pure (or pure once `links` is an argument). One file (the proposed `lineage.ts`/`ends.ts` split was not made). |
| `src/filter/`, `src/tidy/`, `src/sync/`, `src/store/` | One file each (`filter.ts`, `tidy.ts`, `sync.ts`, `store.ts`), not the proposed `tags.ts`/`number.ts`, `layout.ts`/`undo.ts`, four sync files, or a separate `selectors.ts`: the selectors live in `store.ts`. |
| `features/filter`, `features/history`, `features/tidy` | The UI halves are named `filter-ui.ts`, `history-ui.ts`, `tidy-ui.ts` so that they don't share a file name with the pure module of the same name. |
| `src/legacy/bridge.ts` (removed) | The feature layer is one strongly connected import graph (§6.2), so while v1's script was still a single file an extracted feature had to call functions that were not yet extracted. Legacy registered them once at boot (`bindLegacy({...})`); each extraction removed entries; the persistence extraction emptied the table and deleted it. |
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

## 3. Pure modules (Phase 3)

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

- **v1 test setup:** none; all seven read only arguments and constants. Compare `JSON.stringify` output (key order is behaviour), never deep equality. Generators should cover: frozen inputs; non-array `cards`/`links`/`frames`; non-object items; duplicate ids; numeric strings, `NaN`, negatives, `true`, `'12px'` in numeric fields; image cards with missing, zero, fractional and duplicate `num` (key order differs); tags without `prop` whose label is a type name, a second type-like tag, `prop:'type'` with unknown label, upper-case colours, invalid colours; pins with `n` duplicates, `x` near 1 with box size, `w` without `h`; frames sharing cards; links to missing cards, self-links, invalid `dir`/sides, blank and 61-char labels, `am`/`bm` to missing pins and to pins on the other card; `bodyOf` with `createdAt` `undefined`/`'5'`.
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

- **v1 test setup:** `facing`, `sidePoint`, `curve`, `nearestSide`, `pinAnchor`: none. `ensureSides`, `linkGeom`, `frameRect`, `frameAt` read `state.cards` (via `cardById`), `cardEls` (via `rectOf`), `state.frames` (`frameAt`) and `dropStart` (`frameRect` with `exclude`). Keep `cardEls` empty (do not call `syncAll`/`updateCardEl`) so v1 `rectOf` returns `{x, y, w: c.w || 264, h: 90}`, and pass the same function on the new side; in jsdom a rendered card measures 0×0. `pinRect` returns `null` without a laid-out `.img-box`, so pin-anchored geometry needs stubbed `offset*` values on both sides. `toWorld`/`zoomAt`/`fitAll` read `view` and `#viewport` (`getBoundingClientRect()` is all zeros in jsdom; `fitAll` also needs `clientWidth/clientHeight` defined).
- **Risks:** tie-breaks (`facing` uses `>`, `nearestSide` uses `<` in `SIDES` order); `pinAnchor`'s `|| 1`; number-to-string in the path `d` (template literals); `ensureSides` filling only missing sides; `frameRect` returning the very `dropStart` object; `zoomAt` mutates `view` in place while `fitAll`/`restoreView` replace it, so the persisted JSON key order is `x,y,k` or `k,x,y` (v1-map §6.2): the canvas wrapper must assign in place after `zoomViewAt` and replace after `fitViewToRects`; `fitAll`'s empty-board branch (`{x, y, k}`, −60) stays in the canvas wrapper.

### 3.3 `graph`

- **Purpose:** rules over the link graph.
- **v1 functions:** `lineageLinks` 1706, `sameEnds` 1754. **Pure:** yes.

```ts
export function lineageLinks(links: readonly Link[], start: string): Set<string>;
export function sameEnds(l: Link, a: string, b: string, am?: string | null, bm?: string | null): boolean;
```

- **v1 test setup:** `lineageLinks` reads `state.links`; `sameEnds` none.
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

- **v1 test setup:** `matchesFilter` reads `filterKeys`; `boardTags` reads `state.cards`; `filterOptions` reads `#filter-input` value, `filterKeys`, `state.cards`; `numQuery` reads `#filter-input` value and `state.cards`. `filterKeys` is only rebuilt by `renderFilter` (from `filterTags`), so set `filterTags` and call `renderFilter`, or set `filterKeys` directly.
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
export function commit(h: HistoryState, cur: string): void;        // push snap if it differs, snap = cur
export function undoStep(h: HistoryState): string | null;          // redo.push(snap); return undo.pop() (null if empty)
export function redoStep(h: HistoryState): string | null;          // undo.push(snap); return redo.pop()
```

- **v1 test setup:** `snapState` reads `state`. `histPush` reads/writes `undoStack`, `redoStack`. `histCheckpoint` reads `histSnap`, `state`, clears `histTimer`, calls `syncHistUI` (reads `readOnly`, `loaded`; needs `#undo`/`#redo`). `undo`/`redo` need `loaded = true`, `readOnly = false`, all drag flags null, and run `histApply` (→ `syncAll`, `scheduleSave`, which is a no-op while `currentId` is `null`). Compare `undoStack`, `redoStack`, `histSnap` and `snapState()` after each step.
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

- **v1 test setup:** `tidyBoard` needs `readOnly = false`, `loaded = true`, ≥ 2 cards in `state.cards`, `state.links`, `editingTag = null`, empty `cardEls` (dims = `c.w || 264` × 90). Make `window.matchMedia('(prefers-reduced-motion: reduce)').matches` true so `animateCards` finishes in one rAF step, run the pending rAF, then read `state.cards[].x/.y` (exactly the targets at t = 1), `state.links[].as/.bs` and `tidyUndo`. The `done` callback also calls `fitAll(1)` (define viewport size) and `showToast`.
- **Risks:** `Map` insertion order and sort comparators (ties fall back to engine-stable sort order); `Math.max(0, ...[])` for roots; iteration counts (4 barycentre sweeps; 6 down/up + 1 down); `Math.round` placement; side rules use column then centre-y (`<=`); `restoreTidy` drops links created after the tidy (bug 2 in §8: preserve).

### 3.7 `sync`

- **Purpose:** decisions of the sync engine that do not need effects: error classification, snapshot merge, when to apply a remote body, local-store parsing, initial board choice, board ordering.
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
```

- **v1 test setup:** the snapshot logic is an anonymous closure inside `startDb` and the local logic is inside `startLocal`, so differential tests go through boot with the fake runtime: seed `localStorage`, or push snapshots (`fromCache`, `hasPendingWrites`, `empty`, docs), then compare `boards`, `currentId`, `state`, `pendingRemote`, `lastSavedJson`, `#status`. `pickInitialBoard` reads `location.hash`, `tether-last-board` and `boards`. `handleWriteError` is observable through `#status`, `readOnly`, and the retry timer.
- **Risks:** `hasPendingWrites` skips the whole snapshot for the current board; unsaved boards survive snapshots; `!loaded && fromCache && empty` is ignored but a cached non-empty snapshot loads; `typeof store.boards !== 'object'` accepts arrays and `null` (bug 9: v1 then throws; preserve unless the user decides otherwise); `_prev` (2989–2992) was dead and was dropped; the migration only runs for ≥ 1 card and is not written until the next save.

---

## 4. Store

- **Purpose:** the one home of shared mutable state (all of v1-map §1.1 that more than one module reads), plus selectors over it. One file, `src/store/store.ts`; the selectors are in it.
- **v1 functions:** `cardById` 702, `frameById` 1426, `frameOfCard` 1427, `pinOf` 990, `currentBody` 775, `hasCard` (new, no v1 function; shared by `features/frames` and `features/tidy`, which each had a private `id => !!cardById(id)` adapter), `sortedBoards` 777, `cardCount` 2570.
- **Pure:** no (holds state); no DOM access, but it holds element maps. Imports only pure modules (`schema/body`, `sync/sync` for `compareBoards`) and types.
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
  boards: Map<string, BoardEntry>; currentId: string | null; meta: BoardMeta; state: Board; view: View;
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

Private feature state stays in its feature (only one module reads it): `hotPinEls` (pins), `cleanArm` (images), `popMode` (tags), `filterActive` (filter-ui), `pointers`/`pan`/`pinch`/`viewSaveTimer` (canvas), `hoverOutTimer` (links), `toastTimer` (shell), `ioMsgEl` (io), and the cached element lookups every feature keeps in a private `els()`/`cached` (v1 looked them up once at load). The expando caches of v1-map §1.1 kept their lifetimes: `_tagSig` (on the card element, cards), `_sig` (on `.pins`/`.pin-notes`, pins), `img.dataset.asset` (pins); `g.geo` became the typed `LinkEls.geo`. The write-only `animateCards.running` flag was dropped.

- **Risks:** this was the largest mechanical change (719 legacy references became `store.<name>`). Keep reassignment versus in-place mutation exactly as v1 (`multi = new Set(...)` vs `multi.clear()`, `view = …` vs `view.x = …`, `state = clean(...)` vs `state.cards.push`), because closures in gesture handlers hold the old objects (`startMarquee`'s `base`, drag `cards` arrays). `SyncMode` drops `db` when v1 falls back to local after a db error (2981, 3014): behaviour-neutral, since `db` is read only when `mode === 'db'` (796, 2693). `FrameDrop | null` stands for the seven `drop*` bindings, which v1 cleared together (1530) but did not set together: `beginFrameDrop` (1472–1476) leaves `dropPoint` and `dropClient` as they were, which matters only when a drop is already running (two pointers dragging). `beginFrameDrop` in `features/frames/frames.ts` carries `point`/`client` over from the previous drop to keep that.

---

## 5. Feature modules (Phase 4)

Each feature that has load-time work exports an `initX()` that registers its listeners (v1-map §3/§4) and the functions other modules call; `main.ts` calls the inits in v1's order (§5.19). None is pure. "State" lists store fields read (R) and written (W).

- **No init:** `shell` (nothing at load), `pins` (nothing at load; the pin-hover listeners are `cards`'), `persistence` (nothing registers at load; boot calls `startDb`/`startLocal`), `selection` (no listeners; the marquee is started by others). `desktop`'s only entry is `setupDesktop()`. More than one init: `canvas` (`initCanvas`, `initZoomControls`), `images` (`initImages`, `initCleanImages`), `global` (`initOutsidePress`, `initNewCardButton`, `initEmptyNewButton`, `initGlobal`). Each init sits where v1 registered the matching listeners, so every listener keeps its position among those on the same target and event.
- **Nothing runs at module load.** Importing a feature registers nothing and touches no DOM. The only top-level reads are `store.ts` building the `store` object and `frames.ts` reading `navigator.platform` for `ALT_KEY` (v1 did the same, 1424).
- **DOM handles.** v1 looked its handles up once at load. Features look them up once, on first use, through a private `els()`/`cached` (the markup is static, so they find the same elements); handles v1 looked up on every use are still looked up on every use. Exceptions: `filter-ui` and `tags` look theirs up inside `initFilter`/`initTags` and throw `initFilter() has not run` / `initTags() has not run` if used earlier (v1's consts would have been in the temporal dead zone). `util/dom.ts` `query` throws for a missing element; v1's `$` returned `null` and failed later.
- **Imports.** Feature-to-feature imports are calls inside function bodies only, so the cycles are harmless: with the bridge gone, 14 features (`boards`, `canvas`, `cards`, `filter-ui`, `frames`, `history-ui`, `images`, `io`, `links`, `persistence`, `pins`, `selection`, `tags`, `tidy-ui`) form one import cycle; `shell` and `desktop` import no feature, and `global` is imported only by `main.ts`. Each section lists "Imports" and "Imported by" (features only; `main.ts` imports every init). §6.2 has the full table.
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
export function interacting(): boolean;
export function maybeApplyPending(): void;
export function applyRemote(data: unknown): void;
export function finishLoad(): Promise<void>;
export function startLocal(): void;
export function startDb(database: DB): void;   // DB from types/claude.d.ts
```
- Risks: every row of v1-map §7 T1–T11 and T15–T16; `flush`'s `dirty = again`; `finally` order (`again` before `maybeApplyPending`); snapshot error before load runs `startLocal()` **then** possibly `setReadOnly(true)`; `setReadOnly` touches six controls and all card textareas/checks; `startDb`'s 10 s timer is cleared by the first non-cache snapshot or by an error, not when `collection()` throws (bug 48); `startLocal` fills `boards` entry by entry and calls `finishLoad()` unawaited (T16).

### 5.3 `features/canvas`
- v1: `toWorld` 872, `applyView` 863, `zoomAt` 873, `fitAll` 882, `restoreView` 891, `syncAll` 1302, `clearCanvas` 1294, `rectOf` 1362, `isBackground` 2787, `endPointer` 2815, `zoomCenter` 2861; listeners 2788–2833, 2862–2865.
- State: R/W `view`, `cardEls`, `linkEls`, `frameEls`, `multi`, `annotating`, `selPin`, `hoverPin`; R `state`, `currentId`, `loaded`, `meta`, `readOnly`, `selected`, `editingTag`. Private: `pointers`, `pan`, `pinch`, `viewSaveTimer` (v1's expando `applyView.t`), `endPointer`, `isSavedView`, `coercesToFinite`; `#zoom-level` and `#empty-title` are looked up on every use.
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
export function isBackground(t: EventTarget | null): boolean;   // boolean, v1 returned the truthy value
```
- Risks: `view` key order (§3.2); the 300 ms persistence timer captures the id but serialises `view` at fire time; wheel listener must stay `{passive: false}`; `syncAll` removes stale card elements without the leave animation; empty-state title uses curly quotes; `restoreView` accepts coercible values (bug 34).

### 5.4 `features/cards`
- v1: `autosize` 899, `toggleDesc` 907, `createCardEl` 914, `renderTags` 948, `sizeCardEl` 977, `updateCardEl` 1273, `addCard` 1312, `addCardAtCenter` 1324, `deleteCard` 1330, `startCardDrag` 1993, `startGroupDrag` 2017, `startResize` 2072, `copyRef` 2234, `goToCard` 2248; listeners 2163–2257.
- State: R/W `state.cards`/`links`/`frames`, `selected`, `multi`, `hoverCard`, `dragCardId`, `resizingId`, `zTop`, `cardEls`; R `readOnly`, `loaded`, `view`, `editingTag`, `annotating`, `hoverPin`.
- **`initCards()`** registers, in v1's order, the `#cards` listeners `pointerdown`, `dblclick`, `input`, `keydown`, `focusout`, `focusin`, then the pin-hover `pointerover` and `pointerleave` (they call `pins.setHotPin`; the proposal put them in `initPins`, which does not exist), then `click`. The handlers `onPointerDown`, `onDblClick`, `onInput`, `onKeyDown`, `onClick` are private. The toolbar's `#new-card` and the empty board's `#empty-new` clicks are in `features/global`.
- Exported but used only here: `toggleDesc`, `createCardEl`, `renderTags`, `sizeCardEl`, `startCardDrag`, `startGroupDrag`, `startResize`, `copyRef`. Private: `els()`, the `_tagSig` cache type.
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
export function renderLinks(): void;
export function refreshHighlights(): void;
export function linkHighlighted(l: Link): boolean;
export function chainFocus(): string | null;
export function addLink(a: string, b: string, as?: Side | null, bs?: Side | null, am?: string | null, bm?: string | null): void;
export function deleteLink(id: string): void;
export function editLinkLabel(id: string): void;
export function endLabelEdit(commit: boolean): void;
export function dragLine(e: PointerEvent, capEl: HTMLElement, fromId: string, fromSide: Side | null | undefined,
  onDrop: (target: string, side: Side, tpin: string | null) => void, fromPin?: string | null): void;
export function startConnect(e: PointerEvent, fromId: string, anchorEl: HTMLElement): void;
```
- Risks: `renderLinks` = links, then `renderFrames`, then `refreshHighlights` (order); marker ids `tb-arrow-base`/`tb-arrow-front`; end circles radius 0 under arrows; the reverse action does not swap pins (bug 1: preserve); `addLink` has no read-only check; hover-out timers 260 ms; a link whose card is gone throws in `linkGeom` and, because `renderFrames` follows, stops frames following their cards (bug 43).

### 5.7 `features/frames`
- v1: `createFrameEl` 1443, `sizeTitle` 1453, `renderFrames` 1454, `beginFrameDrop` 1472, `dropDestination` 1478, `tipLine` 1482, `paintFrameDrop` 1486, `trackFrameDrop` 1503, `onDropKey` 1510, `endFrameDrop` 1518, `takeOutOfFrame` 1534, `addFrame` 1552, `deleteFrame` 1568, `startFrameDrag` 1575; `ALT_KEY`, `FRAME_W`, `FRAME_H`, `ICON_FRAME_DEL`; listeners 1516–1517, 1603–1637.
- State: R/W `state.frames`, `frameEls`, `frameDrop`, `frameDragId`, `selected`; R `state.cards`, `cardEls`, `multi`, `readOnly`, `loaded`, `view`.
- **One `initFrames()`**, at the section's position, replaces v1's two listener positions (only function definitions and element lookups lie between them): the `window` capture `keydown` and `keyup` (`onDropKey`, the Alt switch), then the six `#frames` listeners (`pointerdown`, `dblclick`, `input`, `keydown`, `focusout`, `click`), then `#add-frame` `click`.
- Private: `startFrameDrag`, `createFrameEl`, `sizeTitle`, `dropDestination(fd)`, `tipLine`, `paintFrameDrop(fd, point)` (the last two take the current drop as a parameter), `onDropKey`, `FRAME_W`/`FRAME_H` (the size of a new frame, 320 x 180; used only by `addFrame`), `ALT_KEY`, `ICON_FRAME_DEL`. `hasCard` is the store selector (§4), passed to `frameRect`; `tidy-ui` passes the same one to `restoreTidy`.
- Imports: canvas, selection, tags, links, tidy-ui (`animateCards`), shell, cards (`addCard`), boards (`closeBoardPanel`), persistence. Imported by: cards, links (`renderFrames`), global.
```ts
export function initFrames(): void;
export function renderFrames(): void;
export function beginFrameDrop(ids: readonly string[]): void;
export function trackFrameDrop(ev: PointerEvent): void;
export function endFrameDrop(): void;
export function takeOutOfFrame(ids: readonly string[]): void;
export function addFrame(): void;
export function deleteFrame(id: string): void;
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
- Risks: size/width thresholds per mode; WebP quality; error codes `no_assets`, `local_full`, `rate_limited`; asset id `local:<key>`; `/_blob/` + `encodeURIComponent`; HEAD check on import; `cleanImages` scans undo/redo strings with a regex.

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
- v1: `renderFilter` 2476, `renderFilterMenu` 2508, `openFilterMenu` 2537, `closeFilterMenu` 2538, `addFilter` 2539, `removeFilter` 2545; listeners 2546–2565. The rules are in `src/filter/filter.ts` (§3.4).
- State: R/W `filterTags`, `filterKeys`; R `state.cards`, `cardEls`. Private: `els` (set by `initFilter`; `ui()` throws before), `filterActive`, `renderFilterMenu`, `openFilterMenu`, `closeFilterMenu`, `keyOf`. `addFilter`/`removeFilter` are exported but have no importer outside the module.
- **`initFilter()`** looks up the bar's elements and registers 8 listeners: `#tag-filter` `pointerdown`; `#filter-input` `focus`, `input`, `keydown`, `blur`; `#filter-menu` `pointerdown`, `click`; `#filter-chips` `click`.
- Imports: pins (`flashPin`), cards (`goToCard`). Imported by: canvas and tags (`renderFilter`).
```ts
export function initFilter(): void;
export function renderFilter(): void;
export function addFilter(key: string): void;
export function removeFilter(key: string): void;
```
- Risks: placeholder texts; Enter with a `#number` jumps instead of filtering; Escape stops propagation; blur closes on a 0 ms timeout; ArrowDown on an empty menu leaves `filterActive` at -1 (bug 33).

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
export function createBoard(name: string, quiet?: boolean): Promise<void>;
export function renameBoard(id: string, raw: string): Promise<void>;
export function deleteBoard(id: string): Promise<void>;
```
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
// util/guards.ts
export function isRecord(v: unknown): v is Record<string, unknown>;   // truthy object (arrays included), as v1's truthiness tests
```

### 5.19 `main.ts`

Boot only; v1's script ran as one IIFE at module scope now (same statement order). It imports `styles/app.css` first (the build puts it back in `<head>`), then, in v1's registration order: `initFrames()`, `initLinks()`, `initTidy()`, `initCards()`, `initTags()`, `initOutsidePress()`, `initHistory()`, `initFilter()`, `initBoards()`, `initIo()`, `initCleanImages()`, `initCanvas()`, `initNewCardButton()`, `initImages()`, `initEmptyNewButton()`, `initZoomControls()`, `initGlobal()`; then `setupDesktop()` (unawaited); then the initial `store.view`, `applyView()`, `syncAll()`; then the `claude.use` calls in the order `downloads`, `assets`, `db` (a missing `db` or a rejection runs `startLocal()`, otherwise `startDb(database)`), or `startLocal()` when `window.claude` is absent. Listener order matters only where two listeners share a target and event (`#viewport` `pointermove`: canvas, then `images`' `lastClient`; `window` `keydown` capture in frames vs bubble in global; the `document` capture `pointerdown`), but keeping the whole order is cheapest. The v1 lines each init stands for: frames 1516–1637, links incl. markers 1651–1845, tidy 1989–1990, cards 2163–2257, tags 2280–2383, outside press 2384, history 2460–2461, filter 2546–2565, boards 2641–2643 and 2779, io 2716 and 2744, clean-images 2743, canvas 2788–2833, `#new-card` 2836, images 2837–2859, `#empty-new` 2860, zoom 2861–2865, global 2866–2886.

---

## 6. Extraction order

Kept as history: this is the order proposed in Phase 1 (approved 2026-12-08) and **the order in which the modules were extracted**; Phase 3 and Phase 4 matched it row for row (`docs/progress.md` Log).

### 6.1 Phase 3 (pure): `schema → geometry → graph → filter → history → tidy → sync` (done)

The plan's order was confirmed except that `filter` moved before `history`/`tidy` and the new `graph` was added after `geometry`. `graph`, `filter`, `history` and `tidy` do not depend on each other (table), so any order among them was safe; the proposed one put the smallest, most closure-free extractions first while the differential harness matured.

| # | Module | Depends on (pure) | v1 closure state the v1 side reads | Reason for position | Status |
|---|---|---|---|---|---|
| 1 | schema | — | none | Zero dependencies; `clean`/`tagKey`/`nameOf`/`bodyOf` are used by history (`snapState`), filter, sync and store; defines the shared types. | done |
| 2 | geometry | schema types | `state.cards`, `cardEls`, `dropStart`, `state.frames` (only for `ensureSides`, `linkGeom`, `frameRect`, `frameAt`) | Five of its functions are already closure-free in v1; consumed by links, frames, canvas, selection. | done |
| 3 | graph | schema types | `state.links` | Two small functions, one already pure. | done |
| 4 | filter | schema (`tagKey`) | `state.cards`, `filterKeys`, `#filter-input` value | Four small functions, no timing. Plan had it fifth; nothing depends on it being later. | done |
| 5 | history | schema (`clean`) | `state`, `undoStack`, `redoStack`, `histSnap`, `histTimer`, `readOnly`, `loaded` | Small core, but the split from timers and the post-render `histSnap` (§3.5) needs care. | done |
| 6 | tidy | schema/geometry types | `state.cards`, `state.links`, `cardEls`, `readOnly`, `loaded`, rAF, `matchMedia` | Largest pure algorithm (≈ 90 lines) with the most numeric surface; benefits from a mature harness. | done |
| 7 | sync | schema (`nameOf`, `remoteBody`, `bodyOf`), types | `boards`, `currentId`, `lastSavedJson`, `dirty`, `writing`, `pendingRemote`, `loaded`, `localStorage`, `location.hash` | Its v1 logic lives in anonymous closures (`startDb`, `startLocal`), so tests must drive boot through the fake runtime; touches the most timing-sensitive code. Last. | done |

### 6.2 Phase 4 (store and features) (done)

Dependencies as built: the feature imports of the code at `95fea21` (the proposal's table was named-function calls between feature homes; the as-built imports are the same relation, with `rectOf` in canvas and the bridge gone). Each row is a feature's own imports of other features; pure modules, `store` and `util` are imported freely and are not listed.

| Feature | Imports features |
|---|---|
| shell | — |
| desktop | — |
| filter-ui | pins, cards |
| io | images, boards, persistence |
| canvas | filter-ui, tags, selection, links, cards |
| selection | canvas, links, pins |
| tags | filter-ui, links, cards, persistence |
| images | canvas, shell, io, persistence |
| boards | canvas, tags, history-ui, shell, persistence |
| history-ui | canvas, shell, tags, links, persistence |
| links | canvas, selection, frames, pins, persistence |
| pins | links, selection, images, cards, persistence |
| tidy-ui | canvas, shell, tags, links, persistence |
| persistence | shell, canvas, tags, pins, history-ui, boards |
| frames | canvas, selection, tags, links, tidy-ui, shell, cards, boards, persistence |
| cards | canvas, links, frames, pins, selection, tags, shell, boards, persistence |
| global | tags, boards, selection, history-ui, links, frames, pins, cards |

Every feature except shell, desktop and global is in one import cycle (14 features; `global` is imported only by `main.ts`), and nothing is used at module load, so the cycle is harmless. It is why no order avoided calls from extracted code into code that was still in the legacy file: each extraction took as many of its callees out first, and the remaining calls went through `legacy/bridge.ts` (§1). The bridge column records what each extraction still bridged; the table is history.

| # | Module | Bridged to legacy when extracted (named functions; listeners added a few more) | Reason |
|---|---|---|---|
| 1 | store | — | Every feature reads state through it; afterwards legacy read `store.*` too. |
| 2 | shell | none | Leaf. Used by 7 features. |
| 3 | filter (UI) | `goToCard`, `flashPin` (first bridge entries) | Proposed as a leaf; its `#n` jump calls both. |
| 4 | desktop | none | Isolated capability. |
| 5 | canvas | `updateCardEl`, `renderLinks`, `setSelected`, `startMarquee`, `addCard`, `placePop` | Owns `rectOf`, `toWorld`, `syncAll`, used by 9 features. |
| 6 | tags | `scheduleSave`, `maybeApplyPending` added; `placePop` left | Only 4 callees, 2 of them extracted. |
| 7 | selection | `refreshHighlights`, `setAnnotating` added; `setSelected`, `startMarquee` left | Small; used by cards, frames, pins, links, canvas listeners. |
| 8 | history (UI) | `endLabelEdit` added | Canvas, shell, tags already out. |
| 9 | images | `ioNote` added | Canvas, shell already out. |
| 10 | io | `writeBoard`, `handleWriteError`, `openBoard`, `renderBoardUI` added; `ioNote` left | Images already out; images and io import each other. |
| 11 | tidy | none added | Canvas, shell, tags already out. |
| 12 | links | `renderFrames`, `pinRect` added; `renderLinks`, `refreshHighlights`, `endLabelEdit` left | Canvas out; links is called by 8 features, so it should leave legacy before them. |
| 13 | frames | `closeBoardPanel` added; `renderFrames` left | Links, selection, tidy, canvas, shell out. |
| 14 | pins | `autosize` added; `flashPin`, `setAnnotating`, `pinRect` left | Images, links, selection out. |
| 15 | cards | `goToCard`, `updateCardEl`, `addCard`, `autosize` left | All other render features out. |
| 16 | boards | `flushNow` added; `openBoard`, `renderBoardUI`, `closeBoardPanel` left | Only persistence left. |
| 17 | persistence | table emptied; `bindLegacy` and `legacy/bridge.ts` deleted | Highest timing risk (v1-map §7); e2e is the safety net. |
| 18 | global + `main.ts` boot | none | Calls almost every feature; `legacy/app.js` deleted after this. |

---

## 7. Cross-cutting risks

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

---

## 8. Suspected v1 bugs

Not fixed, not to be fixed during the refactor. Each needs a `// v1-quirk:` marker when its code is extracted.

### 8.1 Found by the Phase 1 map (1–18)

Markers in code: most carry `(bug N)` or `(modules.md section 8, bug N)` in the comment (`rg "bug [0-9]" src`). The last column names the file and function holding the `// v1-quirk:` comment (`rg v1-quirk src`).

| # | Lines | Suspected bug | Why | Marked in code |
|---|---|---|---|---|
| 1 | 1783–1787 | Reversing a link swaps `a/b` and `as/bs` but not `am/bm`. | After reversing a pin-anchored link, `am` names a pin on the new `b` card: `linkGeom` falls back to a side (`pinOf(l.a, l.am)` is `null`), and the next `clean()` drops `am`/`bm` (`hasPin` fails, 768–769). The pin attachment is lost. | `features/links/links.ts` `initLinks` (the Reverse button) |
| 2 | 1971–1979, 2652–2671, 1985–1986 | "Undo" in the tidy toast after switching boards deletes the new board's links. | `openBoard` resets neither `tidyUndo` nor the toast (still visible up to 9 s). `undoTidy` keeps only snapshot links whose ids exist now (1975–1976), which is none on another board, then saves. The same applies after a `hashchange` or a remote reopen. On the same board it also drops links created after the tidy and reverts label/direction edits made since. | `tidy/tidy.ts` `restoreTidy`; `features/boards/boards.ts` `openBoard` |
| 3 | 820 | A board over 256 KiB goes view-only instead of showing "Board is too large to save". | Per `docs/runtime/claude-db.d.ts` (47–52) an over-size document fails with `invalid_argument`, which v1 groups with permission loss; the `quota_exceeded` branch (821) covers only store caps. | `sync/sync.ts` `classifyWriteError` |
| 4 | 704, 797 | Local mode reports "Saved in this browser" when the save failed. | `lsSet` swallows `QuotaExceededError`; `writeBoard` resolves; images live in the same storage (1170), so a full quota is reachable. | `util/storage.ts` `lsSet` |
| 5 | 845, 1464, 1624–1627 | A frame title being typed is not protected from remote updates. | `interacting()` ignores focus on `.frame-title` (it is outside `#cards`), although `#frames` `focusout` calls `maybeApplyPending` (1632) as if it were. A remote apply replaces the frame; the next keystroke writes the whole input over the remote title, or, without another keystroke, the typed text is lost on the next render. | `features/persistence/persistence.ts` `interacting`; `features/frames/frames.ts` `renderFrames`, `initFrames` (the `#frames` `focusout`) |
| 6 | 2168, 2276, 2343–2346, 2384–2385 | A new, still-empty tag is left on the card when the user clicks another tag chip. | Clicks on any `.tag` skip `closeTagPop`, and `openTagPop` replaces `editingTag` directly, so the blank-tag cleanup (2357–2359) never runs; the blank tag is saved as an "Untitled" custom tag with the next save. | `features/tags/tags.ts` `openTagPop` |
| 7 | 723–725 | `clean()` deletes every type-like tag after the first. | A second tag with `prop:'type'` and a known label, or with no `prop` and a type-name label, matches neither branch and is dropped, so a board written by Claude with tags like "Risk" and "Goal" loses one. | `schema/clean.ts` `clean` |
| 8 | 729, 752–753, 3005–3008 | `clean()` is not idempotent as a string, so some remote bodies are re-applied on every snapshot. | For an image card whose `num` is missing or duplicated, `remoteBody(d)` puts `num` last but `currentBody()` (a second `clean`) puts it before `image`, so `json !== lastSavedJson` stays true: every later snapshot re-applies (or parks in `pendingRemote`) the same body until the board is saved, which can briefly revert a local edit after it is written. | `sync/sync.ts` `remoteAction`; `schema/clean.ts` `clean` |
| 9 | 2960, 2968 | `{"boards": null}` in `tether-boards-v2` crashes boot. | `typeof null === 'object'` passes the guard; `Object.keys(null)` throws, `finishLoad` never runs; inside Claude the `.catch(() => startLocal())` (3026) throws again. | `features/persistence/persistence.ts` `startLocal`; `sync/sync.ts` `parseLocalStore` |
| 10 | 727 | Width cap for image cards applies to cards whose image was dropped. | The cap tests raw `c.image`, not the cleaned `card.image`, so such a card keeps a width up to 1400 (resize later clamps to 720). | `schema/clean.ts` `clean` |
| 11 | 737 | A box pin near the right/bottom edge can extend past the image. | The 0.01 minimum is applied after clamping to `1 − x`. | `schema/clean.ts` `clean` |
| 12 | 713, 720, 735, 756, 762 | Duplicate ids are not removed by `clean()`. | Two cards with one id share one element in `cardEls`; `cardById` returns the first; links and frames reference both. | `schema/clean.ts` `clean`; `store/store.ts` `cardById`; `tidy/tidy.ts` `layoutLinks` |
| 13 | 856 | `applyRemote` does not prune `multi`, `hoverCard` or `hoverLink`. | After a remote deletion, Delete, F (frame) or drag on the multi-selection act on ids that no longer exist; `addFrame` stores them until the next `clean()`. | `features/persistence/persistence.ts` `applyRemote`; `features/frames/frames.ts` `addFrame` |
| 14 | 2690, 2696 | Deleting the current board discards unsaved edits even if the delete fails. | `dirty = false` and the timer is cleared before the delete call; on failure the board stays but the edits are never written. | `features/boards/boards.ts` `deleteBoard` |
| 15 | 1797 | `editLinkLabel` sets `selected` without `setSelected`. | A multi-selection is not cleared and card `.selected` classes are not repainted, so a link and a card multi-selection can be active together. | `features/links/links.ts` `editLinkLabel` |
| 16 | 1549–1550 | "Took N cards out of their frames" counts cards that were not in a frame. | `n = ids.length` includes multi-selected cards without a frame. | `features/frames/frames.ts` `takeOutOfFrame` |
| 17 | 812–815, 822 | Repeated write failures can stack retry timers. | Each failed `flush` schedules a retry, and `finally` may start another `flush` at once when `again` is set. | `features/persistence/persistence.ts` `flush` |
| 18 | 894 | A stored view with `k` outside [0.2, 2.5] is accepted. | `restoreView` checks only `k > 0`; zooming then clamps from there. | `features/canvas/canvas.ts` `isSavedView` (used by `restoreView`) |

### 8.2 Found while testing and extracting (19–50)

Recorded in `docs/progress.md` (Log, Phases 2–4); none is fixed. "Marked in code" names the file and function holding the `// v1-quirk:` comment (`rg v1-quirk src`), so it survives code moving; **not marked** means that function carries no `v1-quirk` comment for that part. "v1 lines" are in `reference/v1.html`.

| # | v1 lines | Quirk | Marked in code | User impact |
|---|---|---|---|---|
| 19 | 2984–2994, 2998–3001 | If the first save of a never-saved board is rejected at commit, the board and its edits are discarded and an empty "Untitled board" opens, while the status keeps saying "Not saved, retrying". The snapshot that lists the unsaved board turns it into a saved entry, so the rollback reads as a remote deletion. Likely trigger: `revoked`/`not_granted`/`invalid_argument` at commit; depends on the fake's rollback assumption. | `sync/sync.ts` `mergeSnapshot` | A new board and its first edits vanish when the first write fails. |
| 20 | 2200–2203 | Double-clicking an image never enters annotate mode in Chromium (pointer capture from the card drag retargets the `dblclick`). | `features/cards/cards.ts` `onDblClick` | Annotate mode is reached only with the Annotate button or the M key. |
| 21 | 1244–1271, 2408 | "Clean up images" within about 500 ms of deleting an image card deletes an asset Undo still needs: the last checkpoint (`history.snap`) is not scanned. | `features/images/images.ts` `cleanImages` | Undo of an image-card delete can bring back a card with a missing picture. |
| 22 | 1191–1215 | An SVG upload failure toast shows the browser's numeric `DOMException` code. | `features/images/images.ts` `addImageFiles` | The toast reads "Couldn't add that image (<number>)". |
| 23 | 829–836, 2946–2951 | The Image button is enabled whenever the board is editable, with or without asset access. | `features/persistence/persistence.ts` `setReadOnly`, `finishLoad` | Choosing a file then fails with a toast. |
| 24 | 1821–1829 | A double-click on a link label lands on the link toolbar's "Arrow style" button (the first press selects the link and shows the toolbar at the label's midpoint), so it changes the arrow instead of editing the label. | `features/links/links.ts` `initLinks` (the label `dblclick`) | Labels can't be edited by double-clicking the label itself. |
| 25 | 2072–2100 | A card resize's final height depends on the number of pointer moves (one move: 168 px, 12 moves: 155 px). | `features/cards/cards.ts` `startResize` | A fast resize and a slow one end at different heights. |
| 26 | 2394–2397, 2408–2414 | Redo looks enabled for 500 ms after a new edit, until the checkpoint clears the redo stack. | `features/history/history-ui.ts` `syncHistUI` | Redo is clickable for half a second when it is about to be cleared (see 31). |
| 27 | 709–773 | `clean()` edge cases: `clean(0n)` throws (`src && src.seq` keeps a falsy `src`); a tag colour given as an array or object whose text is a colour passes the check and is stored as it is; a card `h` below 0.5 is kept as 0 and dropped by the next pass. | `schema/clean.ts` `clean` (the three cases) | Only boards written by hand or by Claude; the saved text can change shape on the second save. |
| 28 | 872–890, 1362, 1392–1420 | Geometry edge cases: a link to a missing card throws in `ensureSides`/`linkGeom` (see 43); a NaN zoom factor gives `k = NaN`; `fitAll` on one zero-size card in a 180 px viewport gives a NaN zoom. | `geometry/view.ts` `zoomViewAt`, `fitViewToRects`; the throw: `features/canvas/canvas.ts` `rectOf` (marker) and the doc comment on `RectOf` in `geometry/measure.ts` (not a marker) | Unreachable in normal use; the throw is the visible part of 43. |
| 29 | 1706–1765 | `lineageLinks` treats only `null` as "no next card" (a missing end is followed as `undefined`, a `null` end never); any `dir` but `both`/`none` is one-way; `sameEnds` folds every falsy pin id to "no pin". | `graph/graph.ts` `lineageLinks` (`dir`, `null`), `sameEnds` | Highlights and duplicate checks are odd only for malformed links. |
| 30 | 683, 2466–2510 | Filter edge cases: `#7.0` looks up pin 0 and gives nothing without it; `matchesFilter` matches a blank-label tag that `boardTags` hides; `boardTags`' comparator is inconsistent for two non-`type` props (engine-defined order); non-string labels throw. | `filter/filter.ts` `numQuery` (`#7.0`), `boardTags` (comparator); the blank-label match is a plain comment in `matchesFilter`; **not marked:** non-string labels throw | The menu order of custom tags can differ between engines. |
| 31 | 2403–2460 | History edge cases: `histPush` shifts once (`if`, not `while`); `''` is a real snapshot; `redo()` after an unsaved edit does nothing (its checkpoint clears redo); `redo()` pushes onto undo without the cap (unreachable). | `history/history.ts` `histPush` (the cap); a plain comment in `commit` (`''`) and a doc comment on `redoStep` (no cap); **not marked:** `redo` after an unsaved edit | Redo pressed within 500 ms of an edit does nothing. |
| 32 | 1849–1950 | Tidy edge cases: a link to a missing card throws before tidy changes anything; with duplicate card ids only the first card's position is read. (The undo-tidy link loss is bug 2.) | `tidy/tidy.ts` `layoutLinks` | Tidy fails on a board with a dangling link. |
| 33 | 2510, 2551 | ArrowDown in an empty filter menu leaves `filterActive` at -1 and the clamp keeps it there, so if options appear later no row is highlighted and Enter adds nothing. | `features/filter/filter-ui.ts` `renderFilterMenu` | Enter does nothing after a tag edit made while the menu was open. |
| 34 | 891–897 | `restoreView` accepts saved values that only coerce to numbers (`"10"`, `null`, `true`, `[5]`) and keeps extra keys; with a string `x` or `y`, panning concatenates. (Bug 18 is the range facet.) | `features/canvas/canvas.ts` `isSavedView` | A damaged `tether-view-v2-*` entry can make the view jump until Fit. |
| 35 | 2795–2819 | After a pinch, the remaining finger doesn't pan, and `.panning` stays until the last pointer lifts. | `features/canvas/canvas.ts` `endPointer` | On touch screens the canvas stays stuck after a pinch until every finger lifts. |
| 36 | 2329–2338 | The chip selector for the popover uses the unescaped tag id; an id containing `"` or a backslash makes placement throw. | `features/tags/tags.ts` `placePop` | Hand-written ids only: the popover opens unplaced and its label isn't focused. |
| 37 | 2377–2382 | `#tag-remove` skips `renderFilter`, so `#filter-count` stays stale while `.match` is updated; its `maybeApplyPending()` is dead (the `scheduleSave()` before it sets `dirty`), so a parked remote body loses to the local Remove write, while Done and outside press apply it. | `features/tags/tags.ts` `initTags` (the `#tag-remove` handler: the stale filter and the dead call) | Filter count off until the next render; a remote edit arriving meanwhile is overwritten. |
| 38 | 2048–2071 | The marquee never calls `maybeApplyPending`; a body parked by a focused field is applied anyway by the focusout timer the marquee's `pointerdown` blur queues, and a body arriving mid-marquee is applied at once (a marquee is not "interacting"). | `features/selection/selection.ts` `startMarquee` | A remote edit may appear mid-drag, or stay parked until another interaction ends. |
| 39 | 1610 | A Shift-`pointerdown` on a frame starts a marquee and never selects or drags the frame. | `features/frames/frames.ts` `initFrames` (the `#frames` `pointerdown`) | Frames can't be Shift-selected. |
| 40 | 2427–2459 | A parked remote body applied inside undo/redo (via `closeTagPop(true)` or `endLabelEdit(false)` in `histApply`) pushes an undo entry and clears redo; `keep` restores redo but the pushed entry stays, so a later undo "goes back" to the board just left. | `features/history/history-ui.ts` `undo` (the `keep` restore) | A rare extra undo step after a remote edit during an undo. |
| 41 | 2839, 2846–2849 | Moving the pointer from the canvas onto the toolbar keeps the last canvas position as `lastClient` (the viewport covers the window), so a later paste lands there. | `features/images/images.ts` `initImages` | A pasted image can land where the pointer last was over the canvas, not where the user now points. |
| 42 | 2766–2772 | Import: a taken name cut to 80 can end in a broken suffix (`' (imp'`) or equal the taken name again; non-record entries become "Untitled board" then "Untitled board (imported)" boards; odd card `image` values are dropped by `clean()`. | `features/io/io.ts` `importBoards` | Imports of odd files create confusingly named or same-named boards. |
| 43 | 1756–1765, 2139–2152, 1362 | **Delete during a connect drag.** Delete (and probably Ctrl+Z) still works while a link is dragged out: select A, drag A's anchor over B, press Delete, release: `addLink(A, B)` creates a link to the deleted card. Every later `renderLinks` throws in `linkGeom` before `renderFrames`, so frames stop following their cards until reload. The dangling link is dropped on save. | `features/links/links.ts` `addLink`, `dragLine`; `features/global/global.ts` `initGlobal` (Delete); the resulting `TypeError`: `features/canvas/canvas.ts` `rectOf` | The board display breaks until the page is reloaded. |
| 44 | 1128–1136 | `setHotPin` compares card id and pin id concatenated, so two different pins whose ids glue to the same string count as unchanged and highlights aren't refreshed. | `features/pins/pins.ts` `setHotPin` | Hand-written ids only (`uid()` ids all have 10 characters). |
| 45 | 736, 2214 | A pin note is saved cut to 500 characters, but its textarea has no `maxlength`: all typed text shows until a render after blur writes the cut note back. | `features/cards/cards.ts` `onInput` | Text past 500 characters is silently lost. |
| 46 | 2652–2671 | `openBoard` clears `dirty` without a status update, so after a remote deletion of the open board with an unsaved edit pending, the status stays "Saving…". It also resets neither `tidyUndo` nor the toast (bug 2). | `features/boards/boards.ts` `openBoard` | A misleading status until the next save. |
| 47 | 2696, 2772 | A failed board delete (and a failed import write) passes a no-op retry to `handleWriteError`: a transient failure shows "Not saved, retrying" while nothing retries, and the board stays listed. (Rename does retry: 2685.) | `features/boards/boards.ts` `deleteBoard`; `features/io/io.ts` `importBoards` | The user must repeat the delete or import by hand. |
| 48 | 2979–2981 | The 10 s "can't reach saved boards" timer in `startDb` is not cleared when `db.collection()` throws, so local mode shows "May be out of date" 10 s after boot. | `features/persistence/persistence.ts` `startDb` | A spurious warning in the local fallback. |
| 49 | 2879 | Ctrl+Alt+A selects every card: select-all has no `!e.altKey` test, unlike undo/redo and N/F/M. | `features/global/global.ts` `initGlobal` (Ctrl+A) | AltGr combinations that Windows reports as Ctrl+Alt can select everything when no field is focused. |
| 50 | 786-860, 3004-3008 | A remote body parked while a card field has focus and nothing is unsaved is not cleared when the user then types and their save is confirmed (with `set()` resolving before the snapshot, the snapshot equals `lastSavedJson` and returns `none`). On blur `maybeApplyPending` applies the stale body over the newer typing; nothing is written then, but the next edit saves it. With the snapshot first, the page's own snapshot replaces the parked body and nothing is lost. | `features/persistence/persistence.ts` `maybeApplyPending` | The user's typed text is replaced by an older remote version on blur and saved with their next edit (Ctrl+Z recovers it). Pinned by `sync.spec.ts` "a body parked before typing...". |

---

## 9. Function → module table

All 175 named functions and arrow-function constants of v1, each with exactly one home, as built. Constants, DOM handles and state go where §3–§5 list them; the helpers added after v1 (`hasCard` in `store`, `isRecord` in `util/guards`, `lsRemove`, the pure cores) are not v1 functions and have no row; listeners go where v1-map §4 lists them (the two pin-hover listeners the map assigns to pins are `features/cards`'). "private" means the function is not exported from its home file. Files: `features/filter`, `features/history` and `features/tidy` are the UI halves (`filter-ui.ts`, `history-ui.ts`, `tidy-ui.ts`); the pure halves are `src/filter/filter.ts`, `src/history/history.ts`, `src/tidy/tidy.ts`.

| Line | Function | Home | Pure core / change of inputs / notes |
|---|---|---|---|
| 666 | `$` | util/dom | now `query(selector, Type)`: throws on a missing element; v1 returned `null` |
| 679 | `typeOf` | schema |  |
| 680 | `cardType` | schema |  |
| 681 | `tagKey` | schema |  |
| 683 | `matchesFilter` | filter | takes `keys` instead of reading `filterKeys` |
| 701 | `uid` | util/id |  |
| 702 | `cardById` | store |  |
| 703 | `lsGet` | util/storage |  |
| 704 | `lsSet` | util/storage |  |
| 705 | `sleep` | util/async |  |
| 706 | `nameOf` | schema |  |
| 709 | `clean` | schema |  |
| 774 | `bodyOf` | schema |  |
| 775 | `currentBody` | store |  |
| 776 | `remoteBody` | schema |  |
| 777 | `sortedBoards` | store | comparator → `sync.compareBoards` |
| 780 | `setStatus` | features/shell |  |
| 781 | `savedStatus` | features/shell |  |
| 786 | `scheduleSave` | features/persistence |  |
| 794 | `writeBoard` | features/persistence |  |
| 801 | `flush` | features/persistence |  |
| 818 | `handleWriteError` | features/persistence | code → action in `sync.classifyWriteError`, delay in `sync.retryDelay` |
| 824 | `flushNow` | features/persistence |  |
| 829 | `setReadOnly` | features/persistence |  |
| 845 | `interacting` | features/persistence |  |
| 846 | `maybeApplyPending` | features/persistence |  |
| 851 | `applyRemote` | features/persistence |  |
| 863 | `applyView` | features/canvas |  |
| 872 | `toWorld` | features/canvas | math → `geometry.screenToWorld` |
| 873 | `zoomAt` | features/canvas | math → `geometry.zoomViewAt` |
| 882 | `fitAll` | features/canvas | math → `geometry.fitViewToRects` |
| 891 | `restoreView` | features/canvas |  |
| 899 | `autosize` | features/cards |  |
| 907 | `toggleDesc` | features/cards |  |
| 914 | `createCardEl` | features/cards |  |
| 948 | `renderTags` | features/cards |  |
| 977 | `sizeCardEl` | features/cards |  |
| 983 | `clamp` | features/pins | private |
| 984 | `cssId` | features/pins | private |
| 985 | `assetUrl` | features/images |  |
| 990 | `pinOf` | store |  |
| 991 | `pinEl` | features/pins | private |
| 999 | `placePinEl` | features/pins | private |
| 1003 | `noteEl` | features/pins | private |
| 1012 | `renderImage` | features/pins |  |
| 1047 | `paintPins` | features/pins |  |
| 1050 | `setAnnotating` | features/pins |  |
| 1057 | `newPin` | features/pins |  |
| 1064 | `deletePin` | features/pins |  |
| 1072 | `focusNote` | features/pins |  |
| 1077 | `flashPin` | features/pins |  |
| 1083 | `startAnnotate` | features/pins |  |
| 1123 | `startPinConnect` | features/pins |  |
| 1128 | `setHotPin` | features/pins |  |
| 1138 | `blobToDataUrl` | features/images |  |
| 1144 | `dataUrlToBlob` | features/images |  |
| 1150 | `prepareImage` | features/images |  |
| 1163 | `storeImage` | features/images |  |
| 1174 | `localImageBytes` | features/images | private |
| 1179 | `addImageCard` | features/images |  |
| 1191 | `addImageFiles` | features/images |  |
| 1217 | `collectImages` | features/images |  |
| 1229 | `importImages` | features/images |  |
| 1244 | `cleanImages` | features/images |  |
| 1273 | `updateCardEl` | features/cards |  |
| 1294 | `clearCanvas` | features/canvas |  |
| 1302 | `syncAll` | features/canvas |  |
| 1312 | `addCard` | features/cards |  |
| 1324 | `addCardAtCenter` | features/cards |  |
| 1330 | `deleteCard` | features/cards |  |
| 1343 | `paintMulti` | features/selection |  |
| 1344 | `setMulti` | features/selection |  |
| 1352 | `setSelected` | features/selection |  |
| 1362 | `rectOf` | features/canvas | DOM measurement; passed to geometry as `RectOf` |
| 1366 | `facing` | geometry |  |
| 1371 | `sidePoint` | geometry |  |
| 1377 | `curve` | geometry |  |
| 1387 | `nearestSide` | geometry |  |
| 1392 | `ensureSides` | geometry | takes `rectOf` |
| 1398 | `pinRect` | features/pins | DOM measurement; passed to geometry as `PinRectOf` |
| 1405 | `pinAnchor` | geometry |  |
| 1410 | `linkGeom` | geometry | takes `rectOf`, `pinRect` |
| 1426 | `frameById` | store |  |
| 1427 | `frameOfCard` | store |  |
| 1428 | `frameRect` | geometry | takes `rectOf`, `hasCard`, `startRect` instead of reading `dropStart` |
| 1435 | `frameAt` | geometry | takes frames and a rect function |
| 1443 | `createFrameEl` | features/frames | private |
| 1453 | `sizeTitle` | features/frames | private |
| 1454 | `renderFrames` | features/frames |  |
| 1472 | `beginFrameDrop` | features/frames |  |
| 1478 | `dropDestination` | features/frames | private |
| 1482 | `tipLine` | features/frames | private |
| 1486 | `paintFrameDrop` | features/frames | private |
| 1503 | `trackFrameDrop` | features/frames |  |
| 1510 | `onDropKey` | features/frames | private |
| 1518 | `endFrameDrop` | features/frames |  |
| 1534 | `takeOutOfFrame` | features/frames |  |
| 1552 | `addFrame` | features/frames |  |
| 1568 | `deleteFrame` | features/frames |  |
| 1575 | `startFrameDrag` | features/frames | private |
| 1640 | `svgEl` | features/links | private |
| 1641 | `makeMarker` | features/links | private |
| 1653 | `setAttr` | features/links | private |
| 1654 | `linkHighlighted` | features/links |  |
| 1662 | `renderLinks` | features/links |  |
| 1702 | `chainFocus` | features/links |  |
| 1706 | `lineageLinks` | graph | takes `links` |
| 1726 | `refreshHighlights` | features/links |  |
| 1754 | `sameEnds` | graph |  |
| 1756 | `addLink` | features/links |  |
| 1767 | `deleteLink` | features/links |  |
| 1794 | `editLinkLabel` | features/links |  |
| 1804 | `endLabelEdit` | features/links |  |
| 1849 | `tidyBoard` | features/tidy (tidy-ui.ts) | layout (1853–1942) → `tidy.layoutLinks` (`layoutBoard` is its test-only wrapper); snapshot → `tidy.tidySnapshot` |
| 1951 | `animateCards` | features/tidy (tidy-ui.ts) | easing → `tidy.easeOutCubic` |
| 1971 | `undoTidy` | features/tidy (tidy-ui.ts) | link filter → `tidy.restoreTidy` |
| 1981 | `showToast` | features/shell |  |
| 1988 | `hideToast` | features/shell |  |
| 1993 | `startCardDrag` | features/cards |  |
| 2017 | `startGroupDrag` | features/cards |  |
| 2048 | `startMarquee` | features/selection |  |
| 2072 | `startResize` | features/cards |  |
| 2101 | `dragLine` | features/links |  |
| 2157 | `startConnect` | features/links |  |
| 2234 | `copyRef` | features/cards |  |
| 2248 | `goToCard` | features/cards |  |
| 2299 | `syncPopMode` | features/tags | private |
| 2324 | `currentTag` | features/tags | private |
| 2329 | `placePop` | features/tags |  |
| 2339 | `syncPopSwatches` | features/tags | private |
| 2343 | `openTagPop` | features/tags |  |
| 2354 | `closeTagPop` | features/tags |  |
| 2366 | `updateTag` | features/tags |  |
| 2393 | `snapState` | history | takes the board |
| 2394 | `syncHistUI` | features/history (history-ui.ts) |  |
| 2398 | `histReset` | features/history (history-ui.ts) | stacks → `history.resetHistory` |
| 2403 | `histPush` | history | operates on a `HistoryState` |
| 2408 | `histCheckpoint` | features/history (history-ui.ts) | commit → `history.commit` |
| 2415 | `histTouch` | features/history (history-ui.ts) |  |
| 2421 | `histRemote` | features/history (history-ui.ts) | commit → `history.commit` |
| 2427 | `histApply` | features/history (history-ui.ts) | private |
| 2439 | `histBusy` | features/history (history-ui.ts) | private |
| 2440 | `undo` | features/history (history-ui.ts) | stack move → `history.undoStep` |
| 2450 | `redo` | features/history (history-ui.ts) | stack move → `history.redoStep` |
| 2466 | `boardTags` | filter | takes `cards` |
| 2476 | `renderFilter` | features/filter (filter-ui.ts) |  |
| 2497 | `filterOptions` | filter | takes `cards`, `keys`, input text |
| 2501 | `numQuery` | filter | takes input text, `cards` |
| 2508 | `renderFilterMenu` | features/filter (filter-ui.ts) | private |
| 2537 | `openFilterMenu` | features/filter (filter-ui.ts) | private |
| 2538 | `closeFilterMenu` | features/filter (filter-ui.ts) | private |
| 2539 | `addFilter` | features/filter (filter-ui.ts) |  |
| 2545 | `removeFilter` | features/filter (filter-ui.ts) |  |
| 2570 | `cardCount` | store |  |
| 2571 | `plural` | util/text |  |
| 2573 | `renderBoardUI` | features/boards |  |
| 2626 | `placeBoardPanel` | features/boards |  |
| 2631 | `openBoardPanel` | features/boards |  |
| 2637 | `closeBoardPanel` | features/boards |  |
| 2652 | `openBoard` | features/boards |  |
| 2672 | `createBoard` | features/boards |  |
| 2677 | `renameBoard` | features/boards |  |
| 2687 | `deleteBoard` | features/boards |  |
| 2710 | `ioNote` | features/io |  |
| 2711 | `snapshotAll` | features/io |  |
| 2787 | `isBackground` | features/canvas |  |
| 2815 | `endPointer` | features/canvas | private |
| 2851 | `hasFiles` | features/images | private |
| 2861 | `zoomCenter` | features/canvas |  |
| 2889 | `drawAppIcon` | features/desktop |  |
| 2904 | `setupDesktop` | features/desktop |  |
| 2937 | `pickInitialBoard` | sync | takes hash, last id and boards as arguments; `features/persistence` has a private zero-argument wrapper |
| 2945 | `finishLoad` | features/persistence |  |
| 2956 | `startLocal` | features/persistence | parsing/migration → `sync.parseLocalStore`; the entry-by-entry fill stays (`sync.entriesFromLocal` is test-only) |
| 2974 | `startDb` | features/persistence | snapshot logic → `sync.skipSnapshot`, `sync.mergeSnapshot`, `sync.remoteAction` |
