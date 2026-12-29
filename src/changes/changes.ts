// The change inbox, pure part (docs/specs/changes.md sections 1-3): parse a
// change document and apply it, all or nothing, to a board. No DOM, no state.
import { addComment, editComment } from '../comments/comments';
import { bodyOf, nameOf } from '../schema/body';
import { clean } from '../schema/clean';
import { COMMENT_MAX } from '../schema/constants';
import { BOARDS_COLLECTION } from '../schema/keys';
import { typeOf } from '../schema/tags';
import type { Board, BoardMeta, Card, Frame, LaneDir, Link } from '../schema/types';
import { STATUSES, setCardStatus, setFrameStatus } from '../status/status';
import type { Status } from '../status/status';
import { isRecord } from '../util/guards';

export const MAX_OPS = 50;
export const NOTE_MAX = 120;
export const MAX_BOARD_BYTES = 200_000;
export const ACK_DELETE_MS = 60_000;
export const REJECT_KEEP_MS = 7 * 86_400_000;

export function changesPath(boardId: string): string {
  return BOARDS_COLLECTION + '/' + boardId + '/changes';
}

export type ChangeState = 'pending' | 'applied' | 'rejected';
/** Anything but the two states the app writes counts as pending. */
export function changeState(data: unknown): ChangeState {
  const s = isRecord(data) ? data.state : undefined;
  return s === 'applied' || s === 'rejected' ? s : 'pending';
}

export interface ChangeError {
  op: number;
  reason: string;
}

type Rec = Record<string, unknown>;
type Obj = Rec & { id: string };
type Patch = { id: string; set?: Rec; unset?: string[] };

export type ChangeOp =
  | { op: 'addCard'; card: Obj }
  | ({ op: 'patchCard' } & Patch)
  | { op: 'setStatus'; id: string; status: Status }
  | {
      op: 'editText';
      card: string;
      field: 'title' | 'desc';
      old: string;
      new: string;
      all?: boolean;
    }
  | { op: 'addTag'; card: string; tag: Obj }
  | { op: 'removeTag'; card: string; tag?: string; label?: string }
  | { op: 'removeCard'; id: string }
  | { op: 'addComment'; card: string; comment: { id: string; text: string } }
  | { op: 'editComment'; card: string; id: string; text: string }
  | { op: 'addLink'; link: Obj & { a: string; b: string } }
  | ({ op: 'patchLink' } & Patch)
  | { op: 'removeLink'; id: string }
  | { op: 'addFrame'; frame: Obj }
  | ({ op: 'patchFrame' } & Patch)
  | { op: 'removeFrame'; id: string }
  | { op: 'frameCards'; frame: string; add?: string[]; remove?: string[] }
  | { op: 'addLane'; lane: Obj; dir?: LaneDir }
  | { op: 'patchLane'; id: string; set: Rec }
  | { op: 'removeLane'; id: string }
  | { op: 'renameBoard'; name: string };

export interface Change {
  id: string;
  at: string;
  note: string;
  ops: readonly ChangeOp[];
}

const isRec = (v: unknown): v is Rec => isRecord(v) && !Array.isArray(v);
const isStr = (v: unknown): v is string => typeof v === 'string';
const oneOf =
  (...l: readonly unknown[]) =>
  (v: unknown): boolean =>
    l.includes(v);
const hasId = (v: unknown): boolean => isRec(v) && isStr(v.id);

// Field checks by code: s string, n non-empty string, b boolean, a string array,
// r object, i object with a string id, l a link, m a comment, others enums.
const CHECK: Record<string, (v: unknown) => boolean> = {
  s: isStr,
  n: (v) => isStr(v) && v !== '',
  b: (v) => typeof v === 'boolean',
  a: (v) => Array.isArray(v) && v.every(isStr),
  r: isRec,
  i: hasId,
  l: (v) => hasId(v) && isStr((v as Rec).a) && isStr((v as Rec).b),
  m: (v) => hasId(v) && isStr((v as Rec).text),
  st: oneOf(...STATUSES),
  fld: oneOf('title', 'desc'),
  dir: oneOf('across', 'down'),
};

type Spec = readonly (readonly [name: string, code: string, optional?: true])[];
const PATCH: Spec = [
  ['id', 's'],
  ['set', 'r', true],
  ['unset', 'a', true],
];
const SPECS: Record<ChangeOp['op'], Spec> = {
  addCard: [['card', 'i']],
  patchCard: PATCH,
  setStatus: [
    ['id', 's'],
    ['status', 'st'],
  ],
  editText: [
    ['card', 's'],
    ['field', 'fld'],
    ['old', 'n'],
    ['new', 's'],
    ['all', 'b', true],
  ],
  addTag: [
    ['card', 's'],
    ['tag', 'i'],
  ],
  removeTag: [
    ['card', 's'],
    ['tag', 's', true],
    ['label', 's', true],
  ],
  removeCard: [['id', 's']],
  addComment: [
    ['card', 's'],
    ['comment', 'm'],
  ],
  editComment: [
    ['card', 's'],
    ['id', 's'],
    ['text', 's'],
  ],
  addLink: [['link', 'l']],
  patchLink: PATCH,
  removeLink: [['id', 's']],
  addFrame: [['frame', 'i']],
  patchFrame: PATCH,
  removeFrame: [['id', 's']],
  frameCards: [
    ['frame', 's'],
    ['add', 'a', true],
    ['remove', 'a', true],
  ],
  addLane: [
    ['lane', 'i'],
    ['dir', 'dir', true],
  ],
  patchLane: [
    ['id', 's'],
    ['set', 'r'],
  ],
  removeLane: [['id', 's']],
  renameBoard: [['name', 's']],
};

// Keys a patch may set and unset; any other key rejects the change.
const ALLOWED: Partial<Record<ChangeOp['op'], readonly [set: string, unset: string]>> = {
  patchCard: ['x y title desc w h', 'w h'],
  patchLink: ['dir as bs label am bm', 'as bs label am bm'],
  patchFrame: ['title x y w h status', 'status'],
  patchLane: ['title at', ''],
};

/** The reason an op is not well formed, or null. Ids are not checked against a board. */
function opProblem(o: unknown): string | null {
  if (!isRec(o) || !isStr(o.op) || !Object.hasOwn(SPECS, o.op)) return 'bad op';
  const kind = o.op as ChangeOp['op'];
  for (const [name, code, optional] of SPECS[kind]) {
    if (!(optional && o[name] === undefined) && !CHECK[code](o[name])) return `bad field: ${name}`;
  }
  if (kind === 'removeTag' && (o.tag === undefined) === (o.label === undefined))
    return 'bad field: tag';
  if (SPECS[kind] === PATCH && o.set === undefined && o.unset === undefined)
    return 'bad field: set';
  const allowed = ALLOWED[kind];
  if (allowed) {
    const keys = [
      ...Object.keys((o.set as Rec | undefined) ?? {}).map((k) => [k, allowed[0]] as const),
      ...((o.unset as string[] | undefined) ?? []).map((k) => [k, allowed[1]] as const),
    ];
    for (const [k, list] of keys)
      if (!list.split(' ').includes(k)) return `field not allowed: ${k}`;
  }
  if (
    kind === 'patchFrame' &&
    isRec(o.set) &&
    o.set.status !== undefined &&
    !CHECK.st(o.set.status)
  )
    return 'bad field: status';
  if (kind === 'addComment' || kind === 'editComment') {
    const text = (kind === 'addComment' ? (o.comment as Rec).text : o.text) as string;
    if (!text.trim()) return 'bad field: text';
    // Rejected, never cut, so the agent can shorten it.
    if (text.length > COMMENT_MAX) return 'comment too long';
  }
  return null;
}

export function parseChange(
  id: string,
  data: unknown,
  maxOps = MAX_OPS,
): { ok: true; change: Change } | { ok: false; error: ChangeError } {
  const fail = (op: number, reason: string) => ({ ok: false as const, error: { op, reason } });
  if (!isRec(data)) return fail(-1, 'not a change');
  if (data.v !== 1) return fail(-1, 'unsupported version');
  if (!isStr(data.at)) return fail(-1, 'bad field: at');
  const ops = data.ops;
  if (!Array.isArray(ops) || !ops.length || ops.length > maxOps) return fail(-1, 'bad field: ops');
  for (let i = 0; i < ops.length; i++) {
    const reason = opProblem(ops[i]);
    if (reason) return fail(i, reason);
  }
  const note = isStr(data.note) ? data.note.slice(0, NOTE_MAX) : '';
  return { ok: true, change: { id, at: data.at, note, ops: ops as ChangeOp[] } };
}

export function orderChanges<T extends Pick<Change, 'id' | 'at'>>(changes: readonly T[]): T[] {
  const lt = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
  return [...changes].sort((a, b) => lt(a.at, b.at) || lt(a.id, b.id));
}

// Applying ---------------------------------------------------------------

const byId = <T extends { id: string }>(l: readonly T[] | undefined, id: string): T | undefined =>
  l?.find((x) => x.id === id);
const without = (l: readonly string[], drop: readonly string[]): string[] =>
  l.filter((x) => !drop.includes(x));
const NO_CARD = 'no such card';

/** Sets and unsets keys on a target, as one patch op says. */
function patch(target: object, op: { set?: Rec; unset?: string[] }): void {
  const t = target as Rec;
  Object.assign(t, op.set);
  for (const k of op.unset ?? []) delete t[k];
}

const laneKept = (w: Board, id: string): string | undefined =>
  clean(w).lanes?.some((l) => l.id === id) ? undefined : 'lane not kept';

interface Ctx {
  name: string;
  at: number;
  /** Cards this change removed, by id. */
  removed: Map<string, Card>;
}

/** Runs one op on the working board `w`, which is already clean. Returns a reason to reject. */
function step(w: Board, op: ChangeOp, ctx: Ctx): string | undefined {
  const card = (id: string): Card | undefined => byId(w.cards, id);
  switch (op.op) {
    case 'addCard': {
      if (card(op.card.id)) return;
      const want = Math.floor(Number(op.card.num));
      const top = Math.max(w.seq, ...w.cards.map((c) => c.num));
      const num = want > 0 && !w.cards.some((c) => c.num === want) ? want : top + 1;
      // Only agents write changes, so the app marks the card itself, whatever the op says.
      const added = { ...op.card, contributed: true, num } as unknown as Card;
      // Comments come in by their own op only, so an agent can't write as the Author.
      delete added.comments;
      delete added.commentsResolved;
      // Removed and added again is one undo step in which the card never went away, so
      // undo would not bring its conversation back.
      const old = ctx.removed.get(op.card.id);
      if (old?.comments) added.comments = old.comments;
      if (old?.commentsResolved) added.commentsResolved = true;
      w.cards.push(added);
      w.seq = Math.max(w.seq, num);
      return;
    }
    case 'patchCard': {
      const c = card(op.id);
      if (!c) return NO_CARD;
      patch(c, op);
      return;
    }
    case 'setStatus': {
      const c = card(op.id);
      if (!c) return NO_CARD;
      setCardStatus(c, op.status);
      return;
    }
    case 'editText': {
      const c = card(op.card);
      if (!c) return NO_CARD;
      const text = c[op.field];
      const n = text.split(op.old).length - 1;
      if (!n) return !op.new || text.includes(op.new) ? undefined : 'text not found';
      if (n > 1 && !op.all) return `text occurs ${n} times`;
      // split/join, not replace(): the new text is literal, with no $ patterns.
      c[op.field] = text.split(op.old).join(op.new);
      return;
    }
    case 'addTag': {
      const c = card(op.card);
      if (!c) return NO_CARD;
      if (c.tags.some((t) => t.id === op.tag.id)) return;
      // clean() keeps one type tag per card and drops a second: the new one replaces.
      if (op.tag.prop !== 'custom' && typeOf(op.tag.label))
        c.tags = c.tags.filter((t) => t.prop !== 'type');
      c.tags.push({ ...op.tag } as unknown as Card['tags'][number]);
      return;
    }
    case 'removeTag': {
      const c = card(op.card);
      if (!c) return NO_CARD;
      const key = (op.label ?? '').trim().toLowerCase();
      c.tags = c.tags.filter((t) =>
        op.tag !== undefined ? t.id !== op.tag : t.label.trim().toLowerCase() !== key,
      );
      return;
    }
    case 'removeCard': {
      const c = card(op.id);
      if (c) ctx.removed.set(op.id, c);
      w.cards = w.cards.filter((x) => x.id !== op.id);
      return;
    }
    case 'addComment': {
      const c = card(op.card);
      if (!c) return NO_CARD;
      const { id, text } = op.comment;
      addComment(c, { id, by: 'contributor', text }, ctx.at);
      return;
    }
    case 'editComment': {
      const c = card(op.card);
      if (!c) return NO_CARD;
      const said = byId(c.comments, op.id);
      if (!said) return 'no such comment';
      if (said.by === 'author') return 'not yours';
      editComment(c, op.id, op.text);
      return;
    }
    case 'addLink': {
      const { a, b, id } = op.link;
      if (byId(w.links, id)) return;
      if (a === b || !card(a) || !card(b)) return 'bad link ends';
      w.links.push({ ...op.link, dir: op.link.dir ?? 'forward' } as unknown as Link);
      return;
    }
    case 'patchLink': {
      const l = byId(w.links, op.id);
      if (!l) return 'no such link';
      patch(l, op);
      return;
    }
    case 'removeLink':
      w.links = w.links.filter((l) => l.id !== op.id);
      return;
    case 'addFrame': {
      if (byId(w.frames, op.frame.id)) return;
      const ids = Array.isArray(op.frame.cards) ? (op.frame.cards as unknown[]) : [];
      const mine = ids.filter((id): id is string => isStr(id) && !!card(id));
      w.frames.forEach((f) => (f.cards = without(f.cards, mine)));
      w.frames.push({ ...op.frame, cards: mine } as unknown as Frame);
      return;
    }
    case 'patchFrame': {
      const f = byId(w.frames, op.id);
      if (!f) return 'no such frame';
      const { status, ...rest } = op.set ?? {};
      patch(f, { set: rest, unset: op.unset });
      if (status !== undefined) setFrameStatus(f, status as Status);
      return;
    }
    case 'removeFrame':
      w.frames = w.frames.filter((f) => f.id !== op.id);
      return;
    case 'frameCards': {
      const f = byId(w.frames, op.frame);
      if (!f) return 'no such frame';
      const add = op.add ?? [];
      if (add.some((id) => !card(id))) return NO_CARD;
      w.frames.forEach((o) => o !== f && (o.cards = without(o.cards, add)));
      f.cards = without(f.cards, op.remove ?? []);
      add.forEach((id) => f.cards.includes(id) || f.cards.push(id));
      return;
    }
    case 'addLane': {
      if (byId(w.lanes, op.lane.id)) return;
      if (!w.lanes?.length && op.dir) w.laneDir = op.dir;
      w.lanes = [
        ...(w.lanes ?? []),
        { ...op.lane } as unknown as NonNullable<Board['lanes']>[number],
      ];
      return laneKept(w, op.lane.id);
    }
    case 'patchLane': {
      const l = byId(w.lanes, op.id);
      if (!l) return 'no such lane';
      patch(l, op);
      return laneKept(w, op.id);
    }
    case 'removeLane':
      if (w.lanes) w.lanes = w.lanes.filter((l) => l.id !== op.id);
      return;
    case 'renameBoard':
      ctx.name = nameOf({ name: op.name });
      return;
  }
}

export function applyChange(
  board: Board,
  meta: BoardMeta,
  change: Change,
  now: number = Date.now(),
): { ok: true; board: Board; meta: BoardMeta; noop: boolean } | { ok: false; error: ChangeError } {
  let w = clean(board);
  // Cleaned twice, so the text of both sides has the key order clean() settles on.
  const before = JSON.stringify(clean(w));
  // A comment is dated when its change was written, but never in the future.
  const at = Date.parse(change.at);
  const ctx: Ctx = {
    name: meta.name,
    at: Number.isNaN(at) ? now : Math.min(at, now),
    removed: new Map(),
  };
  for (let i = 0; i < change.ops.length; i++) {
    const reason = step(w, change.ops[i], ctx);
    if (reason) return { ok: false, error: { op: i, reason } };
    w = clean(w);
  }
  if (
    new TextEncoder().encode(bodyOf(ctx.name, meta.createdAt, w, meta.lock === true)).length >
    MAX_BOARD_BYTES
  )
    return { ok: false, error: { op: -1, reason: 'board too large' } };
  return {
    ok: true,
    board: w,
    meta: { ...meta, name: ctx.name },
    noop: JSON.stringify(w) === before && ctx.name === meta.name,
  };
}

export interface Targets {
  cards: Set<string>;
  links: Set<string>;
  frames: Set<string>;
  lanes: Set<string>;
}

/** The ids a change touches that the user could be holding. Adds touch nothing. */
export function targetsOf(change: Change): Targets {
  const t: Targets = { cards: new Set(), links: new Set(), frames: new Set(), lanes: new Set() };
  for (const o of change.ops) {
    switch (o.op) {
      case 'patchCard':
      case 'setStatus':
      case 'removeCard':
        t.cards.add(o.id);
        break;
      case 'addCard':
        t.cards.add(o.card.id);
        break;
      case 'editText':
      case 'addTag':
      case 'removeTag':
      case 'addComment':
      case 'editComment':
        t.cards.add(o.card);
        break;
      case 'patchLink':
      case 'removeLink':
        t.links.add(o.id);
        break;
      case 'patchFrame':
      case 'removeFrame':
        t.frames.add(o.id);
        break;
      case 'frameCards':
        t.frames.add(o.frame);
        [...(o.add ?? []), ...(o.remove ?? [])].forEach((id) => t.cards.add(id));
        break;
      case 'patchLane':
      case 'removeLane':
        t.lanes.add(o.id);
        break;
    }
  }
  return t;
}

export function appliedBody(data: Record<string, unknown>, at: string): Record<string, unknown> {
  return { ...data, state: 'applied', appliedAt: at };
}

export function rejectedBody(
  data: Record<string, unknown>,
  error: ChangeError,
  at: string,
): Record<string, unknown> {
  return {
    ...data,
    state: 'rejected',
    error: { op: error.op, reason: error.reason },
    rejectedAt: at,
  };
}
