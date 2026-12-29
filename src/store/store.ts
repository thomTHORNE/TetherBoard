// The one home of the app's shared mutable state (docs/architecture/modules.md
// §4): v1's top-level `let`s that more than one feature reads, plus selectors
// over them. Each field keeps v1's initial value; features read and
// write `store.<field>` where v1 used the bare binding, so a reassignment
// (`store.multi = new Set(...)`) and an in-place change (`store.multi.clear()`)
// stay what they were in v1. Selectors read `store` when called.
import type { CollectionReference, DB, Assets, Downloads } from '../types/claude';
import type { Change } from '../changes/changes';
import type {
  Board,
  BoardDoc,
  BoardEntry,
  BoardMeta,
  Card,
  FilterTag,
  Frame,
  CrosslinkEntry,
  GroupEntry,
  LinkGeometry,
  LocalStore,
  Pin,
  PinRef,
  Point,
  Rect,
  Selection,
  Side,
  View,
} from '../schema/types';
import type { HistoryState } from '../history/history';
import type { TidySnapshot } from '../tidy/tidy';
import type { Lens } from '../status/status';
import { bodyOf } from '../schema/body';
import { compareBoards } from '../sync/sync';
import { sheetAfter, visibleGroups } from '../groups/groups';

/**
 * v1's `mode` and `db` pair. v1 kept `db` after falling back to local mode;
 * here it is dropped, which changes nothing: v1 read `db` only while
 * `mode === 'db'`.
 */
export type SyncMode = { mode: 'connecting' } | { mode: 'local' } | { mode: 'db'; db: DB };

/** A link being dragged out (v1's `connecting`). `pin` is set once the pointer has been over a card. */
export interface Connecting {
  from: string;
  target: string | null;
  side: Side | null;
  pin?: string | null;
}

/**
 * A frame drop in progress: v1's seven `drop*` bindings, non-null exactly
 * when v1's `dropExclude` was. v1 set and cleared them together, except that
 * starting a drop left `dropPoint` and `dropClient` as they were.
 */
export interface FrameDrop {
  /** Ids of the cards being dragged. */
  exclude: Set<string>;
  /** Frame id → its rectangle when the drag began. */
  start: Map<string, Rect>;
  /** Ids of the frames that held a dragged card. */
  homes: Set<string>;
  /** Frame highlighted as the drop target. */
  target: string | null;
  /** Pointer in world coordinates. */
  point: Point | null;
  /** Alt/Option held. */
  alt: boolean;
  /** Pointer in client coordinates (where the drag tip goes). */
  client: Point | null;
}

/** The elements of one rendered link. */
export interface LinkEls {
  back: SVGGElement;
  front: SVGGElement;
  base: SVGPathElement;
  hit: SVGPathElement;
  ea: SVGCircleElement;
  eb: SVGCircleElement;
  top: SVGPathElement;
  fa: SVGCircleElement;
  fb: SVGCircleElement;
  lab: HTMLSpanElement;
  /** The geometry from the last render. */
  geo?: LinkGeometry;
}

/** One change document of the open board, as this session has met it (docs/specs/changes.md section 4). */
export interface InboxEntry {
  id: string;
  boardId: string;
  col: CollectionReference;
  raw: Record<string, unknown>;
  /** Null when the document did not parse. */
  change: Change | null;
  state: 'queued' | 'applied' | 'rejected' | 'done';
  /** Board writes started when it was applied: a write numbered above this contains it. */
  mark: number;
  acked: boolean;
  /** Writes to this document, one at a time. */
  chain: Promise<void>;
}

/** The change inbox: its listener, the documents met this session, and the count of board writes started. */
export interface Inbox {
  unsub: (() => void) | null;
  boardId: string | null;
  entries: Map<string, InboxEntry>;
  /** Ids of the documents in the last snapshot. */
  docs: Set<string>;
  writes: number;
  /** The body the write in flight carries. */
  sent: string;
  /** A pointer is down: a gesture may be under way, and it holds the objects it started with. */
  down: boolean;
}

/**
 * What persistence and boards call into the inbox. The inbox registers itself
 * at boot (initChanges); until then, and in tests of other features, they do nothing.
 */
export interface InboxHooks {
  /** The open board changed: listen to its changes, or stop. */
  open(): void;
  /** Stop listening (view-only). */
  close(): void;
  /** Apply what is waiting and no longer held. */
  drain(): void;
  /** A remote body replaced the board: apply the unacknowledged changes again. True if any remain (a save must follow). */
  reapply(): boolean;
  /** A board write numbered `n` (or the saved state, when none was needed) is confirmed. */
  written(boardId: string, n: number): void;
  /** The open board was deleted: delete the change documents held. */
  removed(): void;
}

/** What persistence calls when the groupings changed. The sheets feature registers itself at boot (initSheets). */
export interface GroupHooks {
  changed(): void;
}

export interface Store {
  multi: Set<string>;
  filterTags: FilterTag[];
  filterKeys: Set<string>;
  boards: Map<string, BoardEntry>;
  /** Whether `boards` is the whole list: not a cached copy, and still followed. */
  boardsConfirmed: boolean;
  /** Groupings of boards as stored; `visibleGroups` (groups/groups.ts) says which hold. */
  groups: Map<string, GroupEntry>;
  /** Whether groupings are read and may be changed. */
  groupsReady: boolean;
  /** Settles when the last change to a grouping has been written (or failed). */
  groupQueue: Promise<void>;
  /** The usable links between boards, oldest first. */
  crosslinks: Map<string, CrosslinkEntry>;
  /** Whether links between boards are read and may be changed. */
  crosslinksReady: boolean;
  /** Settles when the last change to a link between boards has been written (or failed). */
  crosslinkQueue: Promise<void>;
  /** Ids of the groupings folded in the boards list (kept in this browser). */
  groupFold: Set<string>;
  currentId: string | null;
  meta: BoardMeta;
  state: Board;
  view: View;
  selected: Selection;
  /** The selected lane, if any; never at the same time as `selected` or `multi`. */
  selectedLane: string | null;
  hoverCard: string | null;
  hoverLink: string | null;
  /** The sidebar row under the pointer or the keyboard: its card and, for a link row, the link. */
  sideHover: { card: string; link: string | null } | null;
  dragCardId: string | null;
  resizingId: string | null;
  connecting: Connecting | null;
  readOnly: boolean;
  loaded: boolean;
  sync: SyncMode;
  localStore: LocalStore;
  lastSavedJson: string | null;
  dirty: boolean;
  writing: boolean;
  again: boolean;
  saveTimer: ReturnType<typeof setTimeout> | null;
  /**
   * A remote body parked until the user is idle, then merged in. `base`: what
   * the board was saved as when the first body was parked; `body`: the cleaned
   * body (the fold of several); `last`: the raw body of the latest, and
   * `writes`: the board-write count then (docs/specs/merge.md section 2).
   */
  pendingRemote: { base: BoardDoc | null; body: BoardDoc; last: unknown; writes: number } | null;
  editingTag: { cardId: string; tagId: string } | null;
  /** What the boards list is asking about: a board, or (`group-rename`, `ungroup`) a grouping. */
  boardEdit: { id: string; kind: 'rename' | 'delete' | 'group-rename' | 'ungroup' } | null;
  zTop: number;
  readonly cardEls: Map<string, HTMLElement>;
  readonly linkEls: Map<string, LinkEls>;
  assetsCap: Assets | null;
  annotating: string | null;
  selPin: PinRef | null;
  pinDrag: boolean;
  hoverPin: PinRef | null;
  lastClient: Point | null;
  readonly frameEls: Map<string, HTMLElement>;
  frameDragId: string | null;
  frameDrop: FrameDrop | null;
  /** Frames this viewer has minimized on the open board (kept in this browser, never in the board). */
  minimized: Set<string>;
  /** Frames this viewer chose to show as a chip when minimized. */
  chipStyle: Set<string>;
  /** Frames this viewer chose to show as a summary; a frame in neither set follows its status (tileStyleOf). */
  sumStyle: Set<string>;
  /** Each minimized frame's tile size as last measured, so a drag finds drop targets without measuring. */
  tileSizes: Map<string, { w: number; h: number }>;
  /** Solo: the one frame kept open, and the frames minimized before it began (restored when it ends). */
  solo: { frame: string; before: string[] } | null;
  /** This viewer's lens, on every board (kept in this browser, never in a board). */
  lens: Lens;
  labelEdit: string | null;
  tidyUndo: TidySnapshot | null;
  /**
   * v1's `undoStack`, `redoStack` and `histSnap`. histReset replaces the whole
   * object, as v1 replaced all three bindings: always read it through `store`.
   */
  history: HistoryState;
  histTimer: ReturnType<typeof setTimeout> | null;
  histMuted: boolean;
  downloadsCap: Downloads | null;
  inbox: Inbox;
}

// In v1's declaration order. `view` is replaced at boot; until then nothing reads it.
export const store: Store = {
  multi: new Set(),
  filterTags: [],
  filterKeys: new Set(),
  boards: new Map(),
  boardsConfirmed: false,
  groups: new Map(),
  groupsReady: false,
  groupQueue: Promise.resolve(),
  crosslinks: new Map(),
  crosslinksReady: false,
  crosslinkQueue: Promise.resolve(),
  groupFold: new Set(),
  currentId: null,
  meta: { name: 'Untitled board', createdAt: 0 },
  state: { cards: [], links: [], frames: [], seq: 0 },
  view: { x: 0, y: 0, k: 1 },
  selected: null,
  selectedLane: null,
  hoverCard: null,
  hoverLink: null,
  sideHover: null,
  dragCardId: null,
  resizingId: null,
  connecting: null,
  readOnly: false,
  loaded: false,
  sync: { mode: 'connecting' },
  localStore: { boards: {} },
  lastSavedJson: null,
  dirty: false,
  writing: false,
  again: false,
  saveTimer: null,
  pendingRemote: null,
  editingTag: null,
  boardEdit: null,
  zTop: 1,
  cardEls: new Map(),
  linkEls: new Map(),
  assetsCap: null,
  annotating: null,
  selPin: null,
  pinDrag: false,
  hoverPin: null,
  lastClient: null,
  frameEls: new Map(),
  frameDragId: null,
  frameDrop: null,
  minimized: new Set(),
  chipStyle: new Set(),
  sumStyle: new Set(),
  tileSizes: new Map(),
  solo: null,
  lens: 'all',
  labelEdit: null,
  tidyUndo: null,
  history: { undo: [], redo: [], snap: null },
  histTimer: null,
  histMuted: false,
  downloadsCap: null,
  inbox: {
    unsub: null,
    boardId: null,
    entries: new Map(),
    docs: new Set(),
    writes: 0,
    sent: '',
    down: false,
  },
};

export const inboxHooks: InboxHooks = {
  open() {},
  close() {},
  drain() {},
  reapply: () => false,
  written() {},
  removed() {},
};

export const groupHooks: GroupHooks = { changed() {} };

/** Lets features/persistence/crosslinks.ts ask for a redraw without importing the interface. */
export const crosslinkHooks: GroupHooks = { changed() {} };

// v1-quirk: with duplicate ids (clean() keeps them) these find the first match.
export function cardById(id: string): Card | undefined {
  return store.state.cards.find((c) => c.id === id);
}

export function hasCard(id: string): boolean {
  return !!cardById(id);
}

export function frameById(id: string): Frame | undefined {
  return store.state.frames.find((fr) => fr.id === id);
}

export function frameOfCard(cardId: string): Frame | undefined {
  return store.state.frames.find((fr) => fr.cards.includes(cardId));
}

/** The minimized frame a card is in, if any: the card is hidden behind that frame's tile. */
export function minFrameOf(cardId: string): Frame | undefined {
  if (!store.minimized.size) return undefined;
  const fr = frameOfCard(cardId);
  return fr && store.minimized.has(fr.id) ? fr : undefined;
}

export function pinOf(cardId: string, pinId: string): Pin | null {
  const c = cardById(cardId);
  return c && c.marks ? c.marks.find((m) => m.id === pinId) || null : null;
}

/** The open board's document body as saved (compared with `lastSavedJson`). */
export function currentBody(): string {
  return bodyOf(store.meta.name, store.meta.createdAt, store.state, lockedNow());
}

/** Whether the open board is locked (docs/proposals/board-lock.md). */
export function lockedNow(): boolean {
  return store.meta.lock === true;
}

/** Whether the open board may change: this tab can save and the board isn't locked. */
export function canEdit(): boolean {
  return !store.readOnly && !lockedNow();
}

/** The groupings as they hold, oldest first, without those that have no sheet to show. */
export function shownGroups(): GroupEntry[] {
  return visibleGroups(store.groups, (id) => store.boards.has(id)).filter((g) => g.sheets.length);
}

/** The grouping a board is a sheet of. */
export function groupOf(boardId: string | null): GroupEntry | undefined {
  return shownGroups().find((g) => g.sheets.some((s) => s.id === boardId));
}

/** The open board as a sheet: its sheet name, its board's name and whether that has other sheets; null in no grouping. */
export function openSheet(): { name: string; board: string; others: boolean } | null {
  const g = groupOf(store.currentId);
  const sheet = g?.sheets.find((s) => s.id === store.currentId);
  return g && sheet ? { name: sheet.name, board: g.name, others: g.sheets.length > 1 } : null;
}

/** Whether groupings may be changed: not view-only, and both lists are confirmed. */
export function canGroup(): boolean {
  return !store.readOnly && store.groupsReady && store.boardsConfirmed;
}

/** Whether links between boards may be changed: not view-only, and both lists are confirmed. The open board's lock is the interface's to check. */
export function canCrosslink(): boolean {
  return !store.readOnly && store.crosslinksReady && store.boardsConfirmed;
}

export function sortedBoards(): BoardEntry[] {
  return [...store.boards.values()].sort(compareBoards);
}

/** The board to open when the open one, `gone`, was deleted: another sheet of its board, else the oldest. */
export function boardAfter(gone: string | null): BoardEntry | undefined {
  const next = gone && sheetAfter(store.groups, (id) => store.boards.has(id), gone);
  return (next && store.boards.get(next)) || sortedBoards()[0];
}

/** Cards on a board: the live count for the open board, else from its stored body. */
export function cardCount(b: BoardEntry): number {
  if (b.id === store.currentId) return store.state.cards.length;
  // Same result as v1's `b.data && Array.isArray(b.data.cards)`: a stored body
  // is JSON, so a primitive or null one has no `cards` and counts 0.
  const d = b.data;
  return typeof d === 'object' && d !== null && 'cards' in d && Array.isArray(d.cards)
    ? d.cards.length
    : 0;
}
