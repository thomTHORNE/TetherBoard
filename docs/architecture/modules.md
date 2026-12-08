# Proposed modules, extraction order, risks

Companion to `v1-map.md`, which has every function's reads, writes, calls and DOM. Line numbers are v1 line numbers.

**Home and pure core.** Every v1 function has exactly one **home**: the module where a function of that name lives after extraction (§9 lists all 175). Some homes are DOM wrappers whose logic moves into a pure module as a new function (the **pure core**); §9 names it. A pure module touches no DOM, holds no module-level state, and takes everything it reads as arguments; differential tests compare it with the v1 function given the closure state listed in "v1 test setup".

Contents

1. Layout, with proposed adjustments
2. Shared types (schema)
3. Pure modules (Phase 3)
4. Store
5. Feature modules (Phase 4) and `main.ts`
6. Extraction order
7. Cross-cutting risks
8. Suspected v1 bugs
9. Function → module table

---

## 1. Layout, with proposed adjustments

```
src/
  main.ts                    boot only (§5.19)
  legacy/app.js              v1's script; shrinks with each extraction
  legacy/bridge.ts           NEW (proposed): typed table of legacy functions extracted modules still call; deleted in Phase 5
  types/claude.d.ts          window.claude subset (harness builder)
  util/                      NEW (proposed): dom.ts ($, cssId), ids.ts (uid), async.ts (sleep), storage.ts (lsGet, lsSet), math.ts (clamp), text.ts (plural)
  schema/                    types.ts, constants.ts, keys.ts, tags.ts, clean.ts, body.ts
  geometry/                  sides.ts, curve.ts, links.ts, frames.ts, view.ts
  graph/                     NEW (proposed): lineage.ts (lineageLinks), ends.ts (sameEnds)
  filter/                    tags.ts (boardTags, matchesFilter, filterOptions), number.ts (numQuery)
  history/                   history.ts
  tidy/                      layout.ts, undo.ts
  sync/                      errors.ts, snapshot.ts, local.ts, boards.ts
  store/                     store.ts (state), selectors.ts
  features/
    shell/                   status line, toast
    persistence/             save loop, remote apply, read-only, startLocal/startDb/finishLoad
    canvas/                  view (pan, zoom, fit), whole-board render (syncAll, clearCanvas), rectOf
    cards/ selection/ links/ frames/ pins/ images/ tags/ filter/ history/ tidy/ boards/ io/ desktop/
    global/                  window/document-level listeners: shortcuts, resize, outside-click
  styles/
```

| Adjustment | Reason |
|---|---|
| `src/util/` | `$`, `cssId`, `uid`, `sleep`, `lsGet`, `lsSet`, `clamp`, `plural` are used by 3–13 modules each (v1-map §2) and belong to none of them. They hold no state. `lsGet`/`lsSet` are the only `localStorage` wrappers; `storeImage`, `localImageBytes`, `cleanImages` and `deleteBoard` call `localStorage` directly (1170, 1176, 1257, 1268, 2698) and must keep doing so (they rely on the throw, or on the key list). |
| `src/graph/` | `lineageLinks` (1706) and `sameEnds` (1754) are link-graph rules, not geometry or layout. Both are pure (or pure once `links` is an argument). |
| `src/legacy/bridge.ts` | The feature layer is one strongly connected call graph (§6.2), so an extracted feature must call functions still inside the legacy IIFE. Legacy registers them once at boot (`bindLegacy({...})`); the extracted module calls `legacy.renderFrames()`. Each extraction removes entries; Phase 5 deletes the file. It is write-once wiring, not shared state. |
| `schema/keys.ts` | Storage keys and the `boards` collection name are behaviour (`CLAUDE.md` → Hard requirements); one home avoids drift. |
| `features/shell`, `features/persistence`, `features/canvas`, `features/global` | Names for the parts of v1 that are not a single board object: status/toast, the save/sync engine, the viewport, and global listeners. |
| `rectOf` in `features/canvas` (not cards) | Tidy, selection, links, frames and canvas itself call it (8 call sites outside cards). Putting it next to `syncAll` (which owns `cardEls` lifetimes) removes those modules' dependency on cards and shortens the bridge (§6.2). |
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
```

---

## 3. Pure modules (Phase 3)

### 3.1 `schema`

- **Purpose:** the board document: types, constants, tag typing, normalisation (`clean`) and serialisation.
- **v1 functions:** `typeOf` 679, `cardType` 680, `tagKey` 681, `nameOf` 706, `clean` 709, `bodyOf` 774, `remoteBody` 776. Constants `PALETTE` 675, `TYPES` 678, `CARD_W`/`MIN_W`/`MAX_W`/`IMG_MAX_W`/`IMG_W` 676, keys 674/676.
- **Pure:** yes. **Shared state:** none.

```ts
// constants.ts
export const PALETTE: readonly string[];                 // 9 colours, order is behaviour (new-tag colour = PALETTE[tags.length % 9])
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
- **v1 functions (home here):** `facing` 1366, `sidePoint` 1371, `curve` 1377, `nearestSide` 1387 (+ `SIDES` 1386), `pinAnchor` 1405, `ensureSides` 1392, `linkGeom` 1410, `frameRect` 1428, `frameAt` 1435 (+ `FRAME_PAD`, `FRAME_TOP` 1421). **Pure cores (new):** `screenToWorld` (from `toWorld` 872), `zoomViewAt` (from `zoomAt` 873), `fitViewToRects` (from `fitAll` 882).
- **Pure:** yes (`ensureSides` mutates the link it is given, as v1 does). **Shared state:** none.

```ts
export const SIDES: readonly Side[];                       // ['top','right','bottom','left'], order is tie-break behaviour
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
  exclude?: ReadonlySet<string> | null, startRect?: Rect): Rect;             // startRect = dropStart.get(fr.id), used only when exclude is given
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
// object from its own ends, so production uses the link-ordered result; `sides` above is kept for tests.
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
- **Pure:** yes.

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
- **Risks:** `hasPendingWrites` skips the whole snapshot for the current board; unsaved boards survive snapshots; `!loaded && fromCache && empty` is ignored but a cached non-empty snapshot loads; `typeof store.boards !== 'object'` accepts arrays and `null` (bug 9: v1 then throws; preserve unless the user decides otherwise); `_prev` (2989–2992) is dead and can be dropped without effect; the migration only runs for ≥ 1 card and is not written until the next save.

---

## 4. Store

- **Purpose:** the one home of shared mutable state (all of v1-map §1.1 that more than one module reads), plus selectors over it.
- **v1 functions:** `cardById` 702, `frameById` 1426, `frameOfCard` 1427, `pinOf` 990, `currentBody` 775, `sortedBoards` 777, `cardCount` 2570.
- **Pure:** no (holds state); no DOM access, but it holds element maps.

```ts
export type SyncMode = { mode: 'connecting' } | { mode: 'local' } | { mode: 'db'; db: DbNamespace };   // DbNamespace from types/claude.d.ts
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
  boards: Map<string, BoardEntry>; currentId: string | null; meta: BoardMeta; state: Board;
  sync: SyncMode; localStore: LocalStore; readOnly: boolean; loaded: boolean;
  lastSavedJson: string | null; dirty: boolean; writing: boolean; again: boolean;
  saveTimer: ReturnType<typeof setTimeout> | null; pendingRemote: unknown;
  view: View; selected: Selection; multi: Set<string>;
  hoverCard: string | null; hoverLink: string | null; hoverPin: PinRef | null;
  dragCardId: string | null; frameDragId: string | null; resizingId: string | null; pinDrag: boolean;
  connecting: Connecting | null; frameDrop: FrameDrop | null;
  annotating: string | null; selPin: PinRef | null; zTop: number; lastClient: Point | null;
  editingTag: { cardId: string; tagId: string } | null; boardEdit: { id: string; kind: 'rename' | 'delete' } | null;
  labelEdit: string | null; filterTags: FilterTag[]; filterKeys: Set<string>;
  tidyUndo: TidySnapshot | null;
  history: HistoryState; histTimer: ReturnType<typeof setTimeout> | null; histMuted: boolean;
  assetsCap: AssetsNamespace | null; downloadsCap: DownloadsNamespace | null;
  cardEls: Map<string, HTMLElement>; linkEls: Map<string, LinkEls>; frameEls: Map<string, HTMLElement>;
}
export const store: Store;
export function cardById(id: string): Card | undefined;
export function frameById(id: string): Frame | undefined;
export function frameOfCard(cardId: string): Frame | undefined;
export function pinOf(cardId: string, pinId: string): Pin | null;
export function currentBody(): string;
export function sortedBoards(): BoardEntry[];
export function cardCount(b: BoardEntry): number;
```

Private feature state stays in its feature (only one module reads it): `hotPinEls` (pins), `cleanArm` (images), `popMode` (tags), `filterActive` (filter), `pointers`/`pan`/`pinch` (canvas), and the expando timers of v1-map §1.1 (`applyView.t`, `linkTools._t`, `toast._t`) and render caches (`_tagSig`, `_sig`, `img.dataset.asset`).

- **Risks:** this is the largest mechanical change (≈ 70 bindings renamed in the legacy file). Keep reassignment versus in-place mutation exactly as v1 (`multi = new Set(...)` vs `multi.clear()`, `view = …` vs `view.x = …`, `state = clean(...)` vs `state.cards.push`), because closures in gesture handlers hold the old objects (`startMarquee`'s `base`, drag `cards` arrays). `SyncMode` drops `db` when v1 falls back to local after a db error (2981, 3014): behaviour-neutral, since `db` is read only when `mode === 'db'` (796, 2693). The seven `drop*` variables are always set and cleared together (1473–1476, 1530), so `FrameDrop | null` is equivalent.

---

## 5. Feature modules (Phase 4)

Each feature exports an `initX()` that registers its load-time listeners (v1-map §3/§4) and the functions other modules call. None is pure. "State" lists store fields read (R) and written (W).

### 5.1 `features/shell`
- v1: `setStatus` 780, `savedStatus` 781, `showToast` 1981, `hideToast` 1988.
- State: R `readOnly`, `sync.mode`.
```ts
export type StatusKind = 'idle' | 'saving' | 'saved' | 'warn' | 'error';
export function setStatus(kind: StatusKind, text: string): void;
export function savedStatus(): void;
export function showToast(text: string, withUndo: boolean): void;
export function hideToast(): void;
```
- Risks: exact status strings and `data-kind` values; `savedStatus` is silent in `connecting` mode; one toast timer (9 s) shared by all toasts.

### 5.2 `features/persistence`
- v1: `setReadOnly` 829, `scheduleSave` 786, `writeBoard` 794, `flush` 801, `handleWriteError` 818, `flushNow` 824, `interacting` 845, `maybeApplyPending` 846, `applyRemote` 851, `finishLoad` 2945, `startLocal` 2956, `startDb` 2974.
- State: R/W `boards`, `currentId`, `meta`, `state`, `sync`, `localStore`, `readOnly`, `loaded`, `lastSavedJson`, `dirty`, `writing`, `again`, `saveTimer`, `pendingRemote`, `selected`; R drag flags, `editingTag`, `annotating`.
```ts
export function initPersistence(): void;
export function scheduleSave(): void;
export function writeBoard(id: string, json: string): Promise<void>;
export function flush(): Promise<void>;
export function flushNow(): Promise<void>;
export function handleWriteError(err: unknown, retry: () => void): void;
export function setReadOnly(on: boolean): void;
export function interacting(): boolean;
export function maybeApplyPending(): void;
export function applyRemote(data: unknown): void;
export function startLocal(): void;
export function startDb(database: DbNamespace): void;
export function finishLoad(): Promise<void>;
```
- Risks: every row of v1-map §7 T1–T11 and T15–T16; `flush`'s `dirty = again`; `finally` order (`again` before `maybeApplyPending`); snapshot error before load runs `startLocal()` **then** possibly `setReadOnly(true)`; `setReadOnly` touches six controls and all card textareas/checks.

### 5.3 `features/canvas`
- v1: `toWorld` 872, `applyView` 863, `zoomAt` 873, `fitAll` 882, `restoreView` 891, `syncAll` 1302, `clearCanvas` 1294, `rectOf` 1362, `isBackground` 2787, `endPointer` 2815, `zoomCenter` 2861; listeners 2788–2833, 2862–2865.
- State: R/W `view`, `cardEls`, `linkEls`, `frameEls`, `multi`, `annotating`, `selPin`, `hoverPin`; R `state`, `currentId`, `loaded`, `meta`, `readOnly`, `selected`, `editingTag`.
```ts
export function initCanvas(): void;
export function toWorld(cx: number, cy: number): Point;
export function applyView(): void;
export function zoomAt(cx: number, cy: number, factor: number): void;
export function zoomCenter(factor: number): void;
export function fitAll(maxK?: number): void;
export function restoreView(): void;
export function syncAll(): void;
export function clearCanvas(): void;
export function rectOf(id: string): Rect;
export function isBackground(t: EventTarget | null): boolean;
```
- Risks: `view` key order (§3.2); the 300 ms persistence timer captures the id but serialises `view` at fire time; wheel listener must stay `{passive: false}`; `syncAll` removes stale card elements without the leave animation; empty-state title uses curly quotes.

### 5.4 `features/cards`
- v1: `autosize` 899, `toggleDesc` 907, `createCardEl` 914, `renderTags` 948, `sizeCardEl` 977, `updateCardEl` 1273, `addCard` 1312, `addCardAtCenter` 1324, `deleteCard` 1330, `startCardDrag` 1993, `startGroupDrag` 2017, `startResize` 2072, `copyRef` 2234, `goToCard` 2248; listeners 2163–2228, 2257, 2836, 2860.
- State: R/W `state.cards`/`links`/`frames`, `selected`, `multi`, `hoverCard`, `dragCardId`, `resizingId`, `zTop`, `cardEls`; R `readOnly`, `loaded`, `view`, `editingTag`, `annotating`.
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
- Risks: the ten-step `pointerdown` order (v1-map §4.3); card markup, ids `title-<id>`/`desc-<id>` and class names; skipping value writes into focused textareas; title newlines → spaces; `enter`/`leaving` classes; `zTop` increments; the frames `dblclick` relies on the new card being last in `state.cards` (1621).

### 5.5 `features/selection`
- v1: `paintMulti` 1343, `setMulti` 1344, `setSelected` 1352, `startMarquee` 2048.
- State: R/W `selected`, `multi`; R `annotating`, `state.cards`, `cardEls`, `frameEls`.
```ts
export function paintMulti(): void;
export function setMulti(ids: Iterable<string>): void;
export function setSelected(sel: Selection): void;
export function startMarquee(e: PointerEvent): void;
```
- Risks: `setMulti` collapses size 1 to a single selection; `setSelected` exits annotate mode and clears `multi`; the marquee does not call `maybeApplyPending`.

### 5.6 `features/links`
- v1: `svgEl` 1640, `makeMarker` 1641, `setAttr` 1653, `linkHighlighted` 1654, `renderLinks` 1662, `chainFocus` 1702, `refreshHighlights` 1726, `addLink` 1756, `deleteLink` 1767, `editLinkLabel` 1794, `endLabelEdit` 1804, `dragLine` 2101, `startConnect` 2157; `STYLE_ICON`, `STYLE_NAME`; load-time markers 1651–1652; listeners 1775–1845.
- State: R/W `state.links`, `linkEls`, `hoverLink`, `selected`, `labelEdit`, `connecting`; R `hoverCard`, `hoverPin`, `multi`, `dragCardId`, `resizingId`, `readOnly`.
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
export function dragLine(e: PointerEvent, capEl: Element, fromId: string, fromSide: Side | null,
  onDrop: (target: string, side: Side, tpin: string | null) => void, fromPin?: string | null): void;
export function startConnect(e: PointerEvent, fromId: string, anchorEl: HTMLElement): void;
```
- Risks: `renderLinks` = links, then `renderFrames`, then `refreshHighlights` (order); marker ids `tb-arrow-base`/`tb-arrow-front`; end circles radius 0 under arrows; the reverse action does not swap pins (bug 1: preserve); `addLink` has no read-only check; hover-out timers 260 ms.

### 5.7 `features/frames`
- v1: `createFrameEl` 1443, `sizeTitle` 1453, `renderFrames` 1454, `beginFrameDrop` 1472, `dropDestination` 1478, `tipLine` 1482, `paintFrameDrop` 1486, `trackFrameDrop` 1503, `onDropKey` 1510, `endFrameDrop` 1518, `takeOutOfFrame` 1534, `addFrame` 1552, `deleteFrame` 1568, `startFrameDrag` 1575; `ALT_KEY`, `FRAME_W`, `FRAME_H`; listeners 1516–1517, 1603–1637.
- State: R/W `state.frames`, `frameEls`, `frameDrop`, `frameDragId`, `selected`; R `state.cards`, `cardEls`, `multi`, `readOnly`, `loaded`, `view`.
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
- Risks: `renderFrames` writes frame geometry into `state` (1460); Alt handling via capture listeners on `window`; drop destination excludes home frames; drag tip texts with curly quotes and `kbd`.

### 5.8 `features/pins`
- v1: `pinRect` 1398, `pinEl` 991, `placePinEl` 999, `noteEl` 1003, `renderImage` 1012, `paintPins` 1047, `setAnnotating` 1050, `newPin` 1057, `deletePin` 1064, `focusNote` 1072, `flashPin` 1077, `startAnnotate` 1083, `startPinConnect` 1123, `setHotPin` 1128; `PIN_DEL`; listeners 2229–2233.
- State: R/W `state.cards[].marks/.mseq`, `state.links[].am/.bm`, `annotating`, `selPin`, `pinDrag`, `hoverPin`, `selected`, `zTop`; R `readOnly`, `cardEls`.
```ts
export function initPins(): void;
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
- Risks: percentages and 1e-4 rounding; box minimum 0.02 here vs 0.01 in `clean`; render-signature caches; more than 3 notes collapse; `img.onload` re-renders links.

### 5.9 `features/images`
- v1: `assetUrl` 985, `blobToDataUrl` 1138, `dataUrlToBlob` 1144, `prepareImage` 1150, `storeImage` 1163, `localImageBytes` 1174, `addImageCard` 1179, `addImageFiles` 1191, `collectImages` 1217, `importImages` 1229, `cleanImages` 1244, `hasFiles` 2851; listeners 2743, 2837–2859.
- State: R/W `state.cards`, `state.seq`, `selected`, `zTop`, `lastClient`; R `sync.mode`, `assetsCap`, `boards`, `history`, `readOnly`, `loaded`.
```ts
export function initImages(): void;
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
- v1: `syncPopMode` 2299, `currentTag` 2324, `placePop` 2329, `syncPopSwatches` 2339, `openTagPop` 2343, `closeTagPop` 2354, `updateTag` 2366; load-time swatches/types 2280–2297; listeners 2306–2383.
- State: R/W `editingTag`, `state.cards[].tags`; R `readOnly`, `cardEls`.
```ts
export function initTags(): void;
export function openTagPop(cardId: string, tagId: string): void;
export function closeTagPop(skipSave?: boolean): void;
export function updateTag(patch: Partial<Pick<Tag, 'prop' | 'label' | 'color'>>): void;
export function placePop(): void;
```
- Risks: `syncPopMode`'s parameter shadows `mode`; blank tags are removed only through `closeTagPop`; `#tag-remove` does not call `renderFilter`; swatch and type-button creation order.

### 5.11 `features/filter`
- v1: `renderFilter` 2476, `renderFilterMenu` 2508, `openFilterMenu` 2537, `closeFilterMenu` 2538, `addFilter` 2539, `removeFilter` 2545; listeners 2546–2565.
- State: R/W `filterTags`, `filterKeys`; R `state.cards`, `cardEls`.
```ts
export function initFilter(): void;
export function renderFilter(): void;
export function addFilter(key: string): void;
export function removeFilter(key: string): void;
```
- Risks: placeholder texts; Enter with a `#number` jumps instead of filtering; Escape stops propagation; blur closes on a 0 ms timeout.

### 5.12 `features/history`
- v1: `syncHistUI` 2394, `histReset` 2398, `histCheckpoint` 2408, `histTouch` 2415, `histRemote` 2421, `histApply` 2427, `histBusy` 2439, `undo` 2440, `redo` 2450; listeners 2460–2461.
- State: R/W `history`, `histTimer`, `histMuted`, `state`, `selected`, `multi`, `hoverCard`, `hoverLink`, `tidyUndo`; R `readOnly`, `loaded`, `editingTag`, `labelEdit`, drag flags.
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
- Risks: see §3.5; `histApply` closes the popover and label edit and blurs before replacing `state`.

### 5.13 `features/tidy`
- v1: `tidyBoard` 1849, `animateCards` 1951, `undoTidy` 1971; listeners 1989–1990.
- State: R/W `state.cards`, `state.links`, `tidyUndo`; R `readOnly`, `loaded`, `cardEls`.
```ts
export function initTidy(): void;
export function tidyBoard(): void;
export function animateCards(target: ReadonlyMap<string, Point>, done: () => void): void;
export function undoTidy(): void;
```
- Risks: sides are applied before the animation starts; reduced motion → one frame; `done` order (`scheduleSave`, `fitAll(1)`, toast).

### 5.14 `features/boards`
- v1: `renderBoardUI` 2573, `placeBoardPanel` 2626, `openBoardPanel` 2631, `closeBoardPanel` 2637, `openBoard` 2652, `createBoard` 2672, `renameBoard` 2677, `deleteBoard` 2687; `ICON_EDIT`, `ICON_DEL`; listeners 2641–2643, 2779.
- State: R/W `boards`, `currentId`, `meta`, `state`, `lastSavedJson`, `dirty`, `pendingRemote`, `selected`, `hoverCard`, `hoverLink`, `boardEdit`, `localStore`; R `readOnly`, `loaded`, `writing`, `sync`.
```ts
export function initBoards(): void;
export function renderBoardUI(): void;
export function openBoardPanel(): void;
export function closeBoardPanel(): void;
export function openBoard(id: string): Promise<void>;
export function createBoard(name: string, quiet?: boolean): Promise<void>;
export function renameBoard(id: string, raw: string): Promise<void>;
export function deleteBoard(id: string): Promise<void>;
```
- Risks: `renderBoardUI` returns early while the rename input has focus; `openBoard` order (flush, then replace, then `clearCanvas`, `syncAll`, `histReset`, hash, view); `createBoard('…', true)` leaves the board unsaved; db `delete()` (2693) is not listed in `docs/runtime/README.md`.

### 5.15 `features/io`
- v1: `ioNote` 2710, `snapshotAll` 2711; listeners 2716 (export), 2744 (import).
- State: R `boards`, `currentId`, `meta`, `state`, `readOnly`, `downloadsCap`; W `boards` (import).
```ts
export function initIo(): void;
export function ioNote(text: string, kind?: 'error'): void;
export function snapshotAll(): ExportedBoard[];
```
- Risks: payload key order and 2-space formatting; filename date in UTC; `declined`/`rate_limited` messages; import id/name rules and sequential writes (v1-map §6.4).

### 5.16 `features/desktop`
- v1: `drawAppIcon` 2889, `setupDesktop` 2904. Isolated: only `#install-app` and the `desktop` capability.
```ts
export function setupDesktop(): Promise<void>;
export function drawAppIcon(): string;
```
- Risks: `'opened'`/`'cancelled'` keep the current button; `'installed'` re-reads `state()`.

### 5.17 `features/global`
- v1 listeners: `window` `keydown` 2866 (v1-map §4.4), `window` `resize` 2886, `document` `pointerdown` capture 2384 (tag popover and board panel outside-click). No named functions.
```ts
export function initGlobal(): void;
```
- Risks: shortcut branch order and non-exclusive branches; the outside-click listener must stay one capture listener (or two registered in the same order: tags first, then board panel).

### 5.18 `util`
- v1: `$` 666, `cssId` 984 (dom); `uid` 701 (ids); `sleep` 705 (async); `lsGet` 703, `lsSet` 704 (storage); `clamp` 983 (math); `plural` 2571 (text). `clamp` and `plural` are pure.
```ts
export function $<T extends Element = HTMLElement>(selector: string): T;   // throws if missing (v1 would fail later on null)
export function cssId(v: string): string;
export function uid(): string;
export function sleep(ms: number): Promise<void>;
export function lsGet(key: string): string | null;
export function lsSet(key: string, value: string): void;
export function clamp(v: number, a: number, b: number): number;
export function plural(n: number, one: string, many: string): string;
```

### 5.19 `main.ts`

Boot only, in v1's order (v1-map §5): create DOM handles; call each feature's `initX()` in v1 registration order (frames 1516–1637, links incl. markers 1651–1845, tidy 1989, cards 2163–2277, tags 2280–2387, history 2460, filter 2546, boards 2641–2643, io 2716–2777, boards hash 2779, canvas 2788–2833, images/cards toolbar 2836–2865, global 2866–2886); `setupDesktop()`; initial `view`, `applyView()`, `syncAll()`; then the `claude.use` calls in the order `downloads`, `assets`, `db`, or `startLocal()`. Listener order matters only where two listeners share a target and event (`#viewport` `pointermove` 2804 then 2839; `window` `keydown` capture 1516 vs bubble 2866), but keeping the whole order is cheapest.

---

## 6. Extraction order

### 6.1 Phase 3 (pure): `schema → geometry → graph → filter → history → tidy → sync`

The plan's order is confirmed except that `filter` moves before `history`/`tidy` and the new `graph` is added after `geometry`. `graph`, `filter`, `history` and `tidy` do not depend on each other (table), so any order among them is safe; the proposed one puts the smallest, most closure-free extractions first while the differential harness matures.

| # | Module | Depends on (pure) | v1 closure state the v1 side reads | Reason for position |
|---|---|---|---|---|
| 1 | schema | — | none | Zero dependencies; `clean`/`tagKey`/`nameOf`/`bodyOf` are used by history (`snapState`), filter, sync and store; defines the shared types. |
| 2 | geometry | schema types | `state.cards`, `cardEls`, `dropStart`, `state.frames` (only for `ensureSides`, `linkGeom`, `frameRect`, `frameAt`) | Five of its functions are already closure-free in v1; consumed by links, frames, canvas, selection. |
| 3 | graph | schema types | `state.links` | Two small functions, one already pure. |
| 4 | filter | schema (`tagKey`) | `state.cards`, `filterKeys`, `#filter-input` value | Four small functions, no timing. Plan had it fifth; nothing depends on it being later. |
| 5 | history | schema (`clean`) | `state`, `undoStack`, `redoStack`, `histSnap`, `histTimer`, `readOnly`, `loaded` | Small core, but the split from timers and the post-render `histSnap` (§3.5) needs care. |
| 6 | tidy | schema/geometry types | `state.cards`, `state.links`, `cardEls`, `readOnly`, `loaded`, rAF, `matchMedia` | Largest pure algorithm (≈ 90 lines) with the most numeric surface; benefits from a mature harness. |
| 7 | sync | schema (`nameOf`, `remoteBody`, `bodyOf`), types | `boards`, `currentId`, `lastSavedJson`, `dirty`, `writing`, `pendingRemote`, `loaded`, `localStorage`, `location.hash` | Its v1 logic lives in anonymous closures (`startDb`, `startLocal`), so tests must drive boot through the fake runtime; touches the most timing-sensitive code. Last. |

### 6.2 Phase 4 (store and features)

Dependency data (named-function calls between feature homes, from v1-map §2, with `rectOf` in canvas):

| Feature | Calls functions in |
|---|---|
| shell | — |
| filter (UI) | — (pure filter, store, util) |
| desktop | — |
| io | — (named); listeners call images, persistence, boards |
| canvas | cards, links, filter |
| selection | canvas, links, pins |
| tags | cards, filter, links, persistence |
| images | canvas, io, persistence, shell |
| boards | canvas, persistence, shell, tags |
| history | canvas, links, persistence, shell, tags |
| links | canvas, frames, persistence, pins |
| pins | cards, images, links, persistence, selection |
| tidy | canvas, links, persistence, shell, tags |
| persistence | boards, canvas, history, pins, shell, tags |
| frames | canvas, cards, links, persistence, selection, shell, tidy |
| cards | canvas, frames, links, persistence, pins, selection, shell, tags |

Every feature except shell, filter, desktop and io is in one cycle, so no order avoids calls from extracted code into legacy. The order below extracts each module after as many of its callees as possible; the remaining calls go through `legacy/bridge.ts` (§1).

| # | Module | Calls still bridged to legacy when extracted (named functions; listeners add a few more) | Reason |
|---|---|---|---|
| 1 | store | — | Every feature reads state through it; afterwards legacy reads `store.*` too. |
| 2 | shell | none | Leaf. Used by 7 features. |
| 3 | filter (UI) | none | Leaf. |
| 4 | desktop | none | Isolated capability. |
| 5 | canvas | `updateCardEl`, `renderLinks` | Owns `rectOf`, `toWorld`, `syncAll`, used by 9 features. |
| 6 | tags | `updateCardEl`, `renderLinks`, `scheduleSave`, `maybeApplyPending` | Only 4 callees, 2 of them extracted. |
| 7 | selection | `refreshHighlights`, `setAnnotating` | Small; used by cards, frames, pins, links, canvas listeners. |
| 8 | history (UI) | `endLabelEdit`, `scheduleSave` | Canvas, shell, tags already out. |
| 9 | images | `scheduleSave`, `ioNote` | Canvas, shell already out. |
| 10 | io | `writeBoard`, `handleWriteError`, `openBoard`, `renderBoardUI` (listeners) | Images already out. |
| 11 | tidy | `renderLinks`, `scheduleSave` | Canvas, shell, tags already out. |
| 12 | links | `renderFrames`, `pinRect`, `scheduleSave`, `maybeApplyPending` | Canvas out; links is called by 8 features, so it should leave legacy before them. |
| 13 | frames | `addCard`, `scheduleSave`, `maybeApplyPending` | Links, selection, tidy, canvas, shell out. |
| 14 | pins | `autosize`, `updateCardEl`, `scheduleSave`, `maybeApplyPending` | Images, links, selection out. |
| 15 | cards | `scheduleSave`, `maybeApplyPending` | All other render features out. |
| 16 | boards | `flushNow`, `scheduleSave`, `writeBoard`, `handleWriteError` | Only persistence left. |
| 17 | persistence | none | Highest timing risk (v1-map §7); e2e is the safety net; afterwards the bridge is empty. |
| 18 | global + `main.ts` boot | none | Calls almost every feature; legacy file is empty after this. |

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
| Load order | v1-map §7 T14 | DOM handles must exist before the first `syncAll`. |
| `jsdom` layout | `rectOf`, `pinRect`, `fitAll`, `toWorld` | Differential tests see 0×0 elements; keep `cardEls` empty or stub sizes. |
| Expando state | v1-map §1.1 table | Typed code will want to replace these; any replacement must keep the same lifetimes (per element, per board, per page). |

---

## 8. Suspected v1 bugs

Not fixed, not to be fixed during the refactor. Each needs a `// v1-quirk:` marker when its code is extracted.

| # | Lines | Suspected bug | Why |
|---|---|---|---|
| 1 | 1783–1787 | Reversing a link swaps `a/b` and `as/bs` but not `am/bm`. | After reversing a pin-anchored link, `am` names a pin on the new `b` card: `linkGeom` falls back to a side (`pinOf(l.a, l.am)` is `null`), and the next `clean()` drops `am`/`bm` (`hasPin` fails, 768–769). The pin attachment is lost. |
| 2 | 1971–1979, 2652–2671, 1985–1986 | "Undo" in the tidy toast after switching boards deletes the new board's links. | `openBoard` resets neither `tidyUndo` nor the toast (still visible up to 9 s). `undoTidy` keeps only snapshot links whose ids exist now (1975–1976), which is none on another board, then saves. The same applies after a `hashchange` or a remote reopen. On the same board it also drops links created after the tidy and reverts label/direction edits made since. |
| 3 | 820 | A board over 256 KiB goes view-only instead of showing "Board is too large to save". | Per `docs/runtime/claude-db.d.ts` (47–52) an over-size document fails with `invalid_argument`, which v1 groups with permission loss; the `quota_exceeded` branch (821) covers only store caps. |
| 4 | 704, 797 | Local mode reports "Saved in this browser" when the save failed. | `lsSet` swallows `QuotaExceededError`; `writeBoard` resolves; images live in the same storage (1170), so a full quota is reachable. |
| 5 | 845, 1464, 1624–1627 | A frame title being typed is not protected from remote updates. | `interacting()` ignores focus on `.frame-title` (it is outside `#cards`), although `#frames` `focusout` calls `maybeApplyPending` (1632) as if it were. A remote apply replaces the frame; the next keystroke writes the whole input over the remote title, or, without another keystroke, the typed text is lost on the next render. |
| 6 | 2168, 2276, 2343–2346, 2384–2385 | A new, still-empty tag is left on the card when the user clicks another tag chip. | Clicks on any `.tag` skip `closeTagPop`, and `openTagPop` replaces `editingTag` directly, so the blank-tag cleanup (2357–2359) never runs; the blank tag is saved as an "Untitled" custom tag with the next save. |
| 7 | 723–725 | `clean()` deletes every type-like tag after the first. | A second tag with `prop:'type'` and a known label, or with no `prop` and a type-name label, matches neither branch and is dropped, so a board written by Claude with tags like "Risk" and "Goal" loses one. |
| 8 | 729, 752–753, 3005–3008 | `clean()` is not idempotent as a string, so some remote bodies are re-applied on every snapshot. | For an image card whose `num` is missing or duplicated, `remoteBody(d)` puts `num` last but `currentBody()` (a second `clean`) puts it before `image`, so `json !== lastSavedJson` stays true: every later snapshot re-applies (or parks in `pendingRemote`) the same body until the board is saved, which can briefly revert a local edit after it is written. |
| 9 | 2960, 2968 | `{"boards": null}` in `tether-boards-v2` crashes boot. | `typeof null === 'object'` passes the guard; `Object.keys(null)` throws, `finishLoad` never runs; inside Claude the `.catch(() => startLocal())` (3026) throws again. |
| 10 | 727 | Width cap for image cards applies to cards whose image was dropped. | The cap tests raw `c.image`, not the cleaned `card.image`, so such a card keeps a width up to 1400 (resize later clamps to 720). |
| 11 | 737 | A box pin near the right/bottom edge can extend past the image. | The 0.01 minimum is applied after clamping to `1 − x`. |
| 12 | 713, 720, 735, 756, 762 | Duplicate ids are not removed by `clean()`. | Two cards with one id share one element in `cardEls`; `cardById` returns the first; links and frames reference both. |
| 13 | 856 | `applyRemote` does not prune `multi`, `hoverCard` or `hoverLink`. | After a remote deletion, Delete, F (frame) or drag on the multi-selection act on ids that no longer exist; `addFrame` stores them until the next `clean()`. |
| 14 | 2690, 2696 | Deleting the current board discards unsaved edits even if the delete fails. | `dirty = false` and the timer is cleared before the delete call; on failure the board stays but the edits are never written. |
| 15 | 1797 | `editLinkLabel` sets `selected` without `setSelected`. | A multi-selection is not cleared and card `.selected` classes are not repainted, so a link and a card multi-selection can be active together. |
| 16 | 1549–1550 | "Took N cards out of their frames" counts cards that were not in a frame. | `n = ids.length` includes multi-selected cards without a frame. |
| 17 | 812–815, 822 | Repeated write failures can stack retry timers. | Each failed `flush` schedules a retry, and `finally` may start another `flush` at once when `again` is set. |
| 18 | 894 | A stored view with `k` outside [0.2, 2.5] is accepted. | `restoreView` checks only `k > 0`; zooming then clamps from there. |

---

## 9. Function → module table

All 175 named functions and arrow-function constants of v1, each with exactly one home. Constants, DOM handles and state go where §3–§5 list them; listeners go where v1-map §4 lists them.

| Line | Function | Home | Pure core / change of inputs |
|---|---|---|---|
| 666 | `$` | util/dom | |
| 679 | `typeOf` | schema |  |
| 680 | `cardType` | schema |  |
| 681 | `tagKey` | schema |  |
| 683 | `matchesFilter` | filter | takes `keys` instead of reading `filterKeys` |
| 701 | `uid` | util/ids |  |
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
| 983 | `clamp` | util/math |  |
| 984 | `cssId` | util/dom |  |
| 985 | `assetUrl` | features/images |  |
| 990 | `pinOf` | store |  |
| 991 | `pinEl` | features/pins |  |
| 999 | `placePinEl` | features/pins |  |
| 1003 | `noteEl` | features/pins |  |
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
| 1174 | `localImageBytes` | features/images |  |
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
| 1443 | `createFrameEl` | features/frames |  |
| 1453 | `sizeTitle` | features/frames |  |
| 1454 | `renderFrames` | features/frames |  |
| 1472 | `beginFrameDrop` | features/frames |  |
| 1478 | `dropDestination` | features/frames |  |
| 1482 | `tipLine` | features/frames |  |
| 1486 | `paintFrameDrop` | features/frames |  |
| 1503 | `trackFrameDrop` | features/frames |  |
| 1510 | `onDropKey` | features/frames |  |
| 1518 | `endFrameDrop` | features/frames |  |
| 1534 | `takeOutOfFrame` | features/frames |  |
| 1552 | `addFrame` | features/frames |  |
| 1568 | `deleteFrame` | features/frames |  |
| 1575 | `startFrameDrag` | features/frames |  |
| 1640 | `svgEl` | features/links |  |
| 1641 | `makeMarker` | features/links |  |
| 1653 | `setAttr` | features/links |  |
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
| 1849 | `tidyBoard` | features/tidy | layout (1853–1942) → `tidy.layoutBoard`; snapshot → `tidy.tidySnapshot` |
| 1951 | `animateCards` | features/tidy | easing → `tidy.easeOutCubic` |
| 1971 | `undoTidy` | features/tidy | link filter → `tidy.restoreTidy` |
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
| 2299 | `syncPopMode` | features/tags |  |
| 2324 | `currentTag` | features/tags |  |
| 2329 | `placePop` | features/tags |  |
| 2339 | `syncPopSwatches` | features/tags |  |
| 2343 | `openTagPop` | features/tags |  |
| 2354 | `closeTagPop` | features/tags |  |
| 2366 | `updateTag` | features/tags |  |
| 2393 | `snapState` | history | takes the board |
| 2394 | `syncHistUI` | features/history |  |
| 2398 | `histReset` | features/history | stacks → `history.resetHistory` |
| 2403 | `histPush` | history | operates on a `HistoryState` |
| 2408 | `histCheckpoint` | features/history | commit → `history.commit` |
| 2415 | `histTouch` | features/history |  |
| 2421 | `histRemote` | features/history | commit → `history.commit` |
| 2427 | `histApply` | features/history |  |
| 2439 | `histBusy` | features/history |  |
| 2440 | `undo` | features/history | stack move → `history.undoStep` |
| 2450 | `redo` | features/history | stack move → `history.redoStep` |
| 2466 | `boardTags` | filter | takes `cards` |
| 2476 | `renderFilter` | features/filter |  |
| 2497 | `filterOptions` | filter | takes `cards`, `keys`, input text |
| 2501 | `numQuery` | filter | takes input text, `cards` |
| 2508 | `renderFilterMenu` | features/filter |  |
| 2537 | `openFilterMenu` | features/filter |  |
| 2538 | `closeFilterMenu` | features/filter |  |
| 2539 | `addFilter` | features/filter |  |
| 2545 | `removeFilter` | features/filter |  |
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
| 2815 | `endPointer` | features/canvas |  |
| 2851 | `hasFiles` | features/images |  |
| 2861 | `zoomCenter` | features/canvas |  |
| 2889 | `drawAppIcon` | features/desktop |  |
| 2904 | `setupDesktop` | features/desktop |  |
| 2937 | `pickInitialBoard` | sync | takes hash, last id and boards as arguments |
| 2945 | `finishLoad` | features/persistence |  |
| 2956 | `startLocal` | features/persistence | parsing/migration → `sync.parseLocalStore`, `sync.entriesFromLocal` |
| 2974 | `startDb` | features/persistence | snapshot logic → `sync.skipSnapshot`, `sync.mergeSnapshot`, `sync.remoteAction` |
