// Shared types for the board document and the app around it
// (docs/architecture/modules.md §2). Field order in the interfaces is the key
// order clean() produces (v1-map §6.1), which is persisted behaviour.

export type Side = 'top' | 'right' | 'bottom' | 'left';
export type LinkDir = 'forward' | 'both' | 'none';
export type TagProp = 'type' | 'custom';

export interface Tag {
  id: string;
  prop: TagProp;
  label: string;
  color: string;
}

/** Image annotation ("marks" in the document, "pins" in the UI). Coordinates are fractions of the image box. */
export interface Pin {
  id: string;
  n: number;
  x: number;
  y: number;
  note: string;
  w?: number;
  h?: number;
}

export interface CardImage {
  asset: string;
  w: number;
  h: number;
}

/** A message on a card (docs/specs/comments.md). Key order id, by, at, text. */
export interface Comment {
  id: string;
  by: 'author' | 'contributor';
  at: number;
  text: string;
}

export interface Card {
  id: string;
  x: number;
  y: number;
  title: string;
  desc: string;
  done: boolean;
  /** Absent unless focus or dropped; done stays `done` (docs/specs/status.md). */
  status?: 'focus' | 'dropped';
  /** An AI agent added this card. Absent means the user made it. */
  contributed?: true;
  tags: Tag[];
  /** Never empty: the key is left out instead. */
  comments?: Comment[];
  /** Only with comments. */
  commentsResolved?: true;
  w?: number;
  h?: number;
  /** Always present after clean(); its key position varies (v1-map §6.1). */
  num: number;
  image?: CardImage;
  marks?: Pin[];
  mseq?: number;
}

export interface Link {
  id: string;
  a: string;
  b: string;
  dir: LinkDir;
  as?: Side;
  bs?: Side;
  label?: string;
  /** Pin ids on card a / card b. */
  am?: string;
  bm?: string;
}

export interface Frame {
  id: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  cards: string[];
  status?: 'focus' | 'done' | 'dropped';
}

/** clean() output and the live `state`. */
export interface Board {
  cards: Card[];
  seq: number;
  frames: Frame[];
  links: Link[];
  /** Which way top lanes run. Written only with `lanes`, both last (docs/specs/lanes.md). */
  laneDir?: LaneDir;
  lanes?: Lane[];
}

export type LaneDir = 'across' | 'down';

/**
 * A titled divider. A top lane spans the board at `at` (y across, x down). A
 * sub-lane starts at `at` along `parent` and runs at right angles to it, on
 * `side` (1: towards larger coordinates). Key order id, title, at, parent, side.
 */
export interface Lane {
  id: string;
  title: string;
  at: number;
  parent?: string;
  side?: 1 | -1;
}

/** Persisted document body: bodyOf() = { name, createdAt, ...clean(s) }, then `lock` when locked. */
export interface BoardDoc extends Board {
  name: string;
  createdAt: number;
  /** The board lock: written only as `true`, last (docs/board-format.md). */
  lock?: true;
}

export interface BoardMeta {
  name: string;
  createdAt: number;
  /** The open board's lock. Kept out of `state`, so undo and redo never change it. */
  lock?: true;
}

/** One sheet of a grouping. */
export interface Sheet {
  /** The id of the board's document in `boards`. */
  id: string;
  /** The sheet's name. The board's own name does not change with it. */
  name: string;
}

/** Boards grouped under one name (`groups/<id>`). It holds no cards. Key order: name, createdAt, sheets. */
export interface GroupDoc {
  name: string;
  /** When it was grouped. A board in two groupings belongs to the older one. */
  createdAt: number;
  /** In the order shown. */
  sheets: Sheet[];
}

export interface GroupEntry extends GroupDoc {
  id: string;
}

/** One card a link between boards joins. */
export interface CrosslinkEnd {
  /** The id of the card's board in `boards`. */
  board: string;
  /** The card's id. */
  card: string;
  /** The card's number when the link was last changed, 0 if unknown. Shown only once the card is gone. */
  num: number;
  /** The card's title when the link was last changed. Shown only once the card is gone. */
  title: string;
}

/** A link between cards of two boards (`crosslinks/<id>`). Neither board holds it. Key order: a, b, dir, label, createdAt. */
export interface CrosslinkDoc {
  /** The card the link was made from; `forward` points from a to b. */
  a: CrosslinkEnd;
  b: CrosslinkEnd;
  dir: LinkDir;
  label?: string;
  /** When it was made. A card's links to other boards are listed oldest first. */
  createdAt: number;
}

export interface CrosslinkEntry extends CrosslinkDoc {
  id: string;
}

/** One entry of the board list. `data` is the raw body (frozen when it comes from db). */
export interface BoardEntry {
  id: string;
  name: string;
  createdAt: number;
  data: unknown;
  unsaved: boolean;
}

export interface View {
  x: number;
  y: number;
  k: number;
}

export type Selection = { type: 'card' | 'frame' | 'link'; id: string } | null;
export interface PinRef {
  card: string;
  pin: string;
}

export interface TypeDef {
  name: string;
  color: string;
}
export interface FilterTag {
  key: string;
  /** 'is' marks a status option (key `is:<status>`). */
  prop: TagProp | 'is';
  label: string;
  color: string;
}
export interface BoardTag extends FilterTag {
  count: number;
}

export interface Point {
  x: number;
  y: number;
}
export interface Size {
  w: number;
  h: number;
}
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
export interface PinRect extends Rect {
  box: boolean;
}
export interface Anchor extends Point {
  nx: number;
  ny: number;
}
export interface Curve {
  d: string;
  mid: Point;
}
export interface LinkGeometry extends Curve {
  pa: Anchor;
  pb: Anchor;
}

/** localStorage 'tether-boards-v2'. Values are raw bodies. */
export interface LocalStore {
  boards: Record<string, unknown>;
  /** Groupings by id, raw; absent until the first one. */
  groups?: unknown;
  /** Links between boards by id, raw; absent until the first one. */
  crosslinks?: unknown;
}

/** Key order id, name, createdAt, cards, seq, frames, links. */
export interface ExportedBoard extends BoardDoc {
  id: string;
}
export interface ExportFile {
  app: 'tether-board';
  format: 1;
  exportedAt: string;
  boards: ExportedBoard[];
  /** Oldest first; absent when no board is grouped. */
  groups?: GroupEntry[];
  /** Oldest first; absent when there is none between the exported boards. */
  crosslinks?: CrosslinkEntry[];
  /** Asset id → data URL. */
  images?: Record<string, string>;
}

/** A view of any value to read fields from; v1 reads fields off any truthy value. */
export type Fields = { readonly [key: string]: unknown };
