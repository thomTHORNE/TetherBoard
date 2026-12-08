// Shared helpers for the history tests: the v1 oracle with a JSON.parse spy,
// strict comparison, a seeded generator, the v1 scene setup and a generator of
// small, valid boards and edits. Copied in part from the filter tests (this
// folder does not import from other test folders). Nothing here imports the
// module under test; that is rig.ts.
//
// Why a strict comparison: stacks are arrays of JSON text, so a plain
// toEqual would do, but `shape()` also works across realms (v1's arrays come
// from the oracle's window) and tells null from the text "null".
import { afterAll, beforeAll } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../../support/v1-oracle';

/** The oracle and the texts v1 passed to JSON.parse since the test last cleared the list. */
export type Harness = { v1: V1Oracle; parsed: string[] };

/**
 * One shared oracle per test file. v1's history functions only touch a few
 * top-level bindings, and `startRig` puts all of them back, so a fresh window
 * per test would only cost time.
 *
 * `window.JSON.parse` is wrapped so a test can see which snapshot text v1
 * applied (histApply calls `JSON.parse(json)` first). The window's JSON is its
 * own realm's object, not Node's, so nothing outside the sandbox is touched.
 */
export function useHarness(): () => Harness {
  let hx: Harness | null = null;
  beforeAll(async () => {
    const v1 = await loadV1Oracle();
    const parsed: string[] = [];
    const win = v1.window as unknown as { JSON: JSON };
    const real = win.JSON;
    win.JSON = Object.create(real, {
      parse: {
        configurable: true,
        writable: true,
        value: (text: string, reviver?: Parameters<JSON['parse']>[1]) => {
          parsed.push(String(text));
          return real.parse(text, reviver);
        },
      },
    }) as JSON;
    hx = { v1, parsed };
  });
  afterAll(async () => {
    await hx?.v1.close();
    hx = null;
  });
  return () => {
    if (!hx) throw new Error('the v1 oracle is not loaded yet');
    return hx;
  };
}

/** The top-level bindings the history functions read, as the "v1 test setup" in modules.md section 3.5 needs them. */
const READY: Readonly<Record<string, unknown>> = {
  readOnly: false,
  loaded: true,
  // scheduleSave (called by histApply) returns at once while there is no current board.
  currentId: null,
  dragCardId: null,
  frameDragId: null,
  resizingId: null,
  connecting: null,
  editingTag: null,
  labelEdit: null,
  tidyUndo: null,
  histMuted: false,
  selected: null,
};

/** Puts v1 in the state undo/redo need, with `state` set to `board` (any value) and the history left as it is. */
export function readyV1(v1: V1Oracle, board: unknown): void {
  for (const [name, value] of Object.entries(READY)) v1.set(name, value);
  v1.set('state', board);
}

/** A board as v1 itself makes it: v1's clean(), so it lives in the oracle's realm. */
export const v1Board = (v1: V1Oracle, plain: unknown): unknown => v1.fn.clean(plain);

// ---------------------------------------------------------------------------
// Exact comparison.

/**
 * An exact encoding of a value: -0 is "-0", NaN and undefined are spelled
 * out, keys keep their order, undefined-valued keys and array holes show.
 * Works across realms.
 */
export function shape(v: unknown): string {
  if (v === undefined) return 'undefined';
  if (v === null) return 'null';
  switch (typeof v) {
    case 'number':
      return Object.is(v, -0) ? '-0' : String(v);
    case 'string':
      return JSON.stringify(v);
    case 'boolean':
      return String(v);
    case 'bigint':
      return `${v}n`;
    case 'symbol':
      return 'symbol';
    case 'function':
      return 'function';
    default:
  }
  if (Array.isArray(v)) {
    const parts: string[] = [];
    for (let i = 0; i < v.length; i++) parts.push(i in v ? shape(v[i]) : '<hole>');
    return `[${parts.join(',')}]`;
  }
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .map((k) => `${JSON.stringify(k)}:${shape(o[k])}`)
    .join(',')}}`;
}

/** The name of what was thrown, read without `instanceof`: v1 runs in a vm
 * context, a separate realm, so its TypeError is not an `Error` of this one. */
export function errorName(e: unknown): string {
  return e !== null && typeof e === 'object' && 'name' in e
    ? String((e as { name: unknown }).name)
    : typeof e;
}

/** What a call returned (as exact shape text) or the name of what it threw. */
export type Outcome = { ok: unknown; shape: string } | { threw: string };

export function outcome(run: () => unknown): Outcome {
  try {
    const value = run();
    return { ok: value, shape: shape(value) };
  } catch (e) {
    return { threw: errorName(e) };
  }
}

/** The comparable part of an outcome: the shape text, or the error name. */
export const comparable = (o: Outcome): string =>
  'threw' in o ? `threw ${o.threw}` : `ok ${o.shape}`;

export function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze((v as Record<string, unknown>)[k]);
  }
  return v;
}

// ---------------------------------------------------------------------------
// Seeded randomness (mulberry32). No dependency, fixed seeds, so a failure
// reproduces with the same index.

export type Rng = {
  next(): number;
  int(n: number): number;
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
};

export function makeRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (n) => Math.floor(next() * n),
    chance: (p) => next() < p,
    pick: (items) => items[Math.floor(next() * items.length)] as never,
  };
}

// ---------------------------------------------------------------------------
// Small, valid boards and edits, the kind a user makes. They are plain JSON in
// the shape clean() produces (v1 runs them through its own clean() before it
// holds them, so ids and card numbers come out right). Links are made without
// sides on purpose: v1's render fills `as`/`bs` in (v1-map T9), which is what
// makes a snapshot differ from the state it was applied to.

export type Rec = Record<string, unknown>;
export type PlainBoard = { cards: Rec[]; links: Rec[]; frames: Rec[]; seq: number };

export const emptyBoard = (): PlainBoard => ({ cards: [], links: [], frames: [], seq: 0 });

/** A card as clean() stores it, without `num` (clean numbers it). */
export const cardAt = (id: string, x: number, y = 0, title = ''): Rec => ({
  id,
  x,
  y,
  title,
  desc: '',
  done: false,
  tags: [],
});

/** A board from hand-made parts. */
export const boardOf = (cards: Rec[], links: Rec[] = [], frames: Rec[] = []): PlainBoard => ({
  cards,
  links,
  frames,
  seq: 0,
});

/** The i-th board of a family whose members all differ: one card at x = i. */
export const nthBoard = (i: number): PlainBoard => boardOf([cardAt('c1', i)]);

/** Two cards joined by a link that has no sides: v1's render adds `as`/`bs`. */
export const unsidedLinkBoard = (x = 0): PlainBoard =>
  boardOf(
    [cardAt('c1', x), cardAt('c2', x + 400, 0, 'b')],
    [{ id: 'l1', a: 'c1', b: 'c2', dir: 'forward' }],
  );

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

function freshId(rng: Rng, prefix: string, taken: readonly Rec[]): string {
  for (;;) {
    const id = prefix + rng.int(1_000_000).toString(36);
    if (!taken.some((r) => r.id === id)) return id;
  }
}

const TITLES = ['', 'Idea', 'Goal', 'Next step', 'Why?', 'Risk', 'Done', 'a', 'b'];

function newCard(rng: Rng, board: PlainBoard): Rec {
  return {
    id: freshId(rng, 'c', board.cards),
    x: rng.int(900),
    y: rng.int(600),
    title: rng.pick(TITLES),
    desc: '',
    done: false,
    tags: [],
  };
}

/** A board of 0 to 4 cards with a few links and sometimes a frame. */
export function genSmallBoard(rng: Rng): PlainBoard {
  const board = emptyBoard();
  const n = rng.int(5);
  for (let i = 0; i < n; i++) board.cards.push(newCard(rng, board));
  board.seq = n;
  board.cards.forEach((c, i) => (c.num = i + 1));
  if (n >= 2) {
    const links = rng.int(3);
    for (let i = 0; i < links; i++) addLink(rng, board);
  }
  if (n >= 1 && rng.chance(0.3)) addFrame(rng, board);
  return board;
}

function addLink(rng: Rng, board: PlainBoard): void {
  if (board.cards.length < 2) return;
  const a = rng.pick(board.cards).id as string;
  let b = rng.pick(board.cards).id as string;
  if (b === a) b = board.cards.find((c) => c.id !== a)?.id as string;
  const link: Rec = {
    id: freshId(rng, 'l', board.links),
    a,
    b,
    dir: rng.pick(['forward', 'both', 'none']),
  };
  if (rng.chance(0.2)) {
    link.as = rng.pick(['top', 'right', 'bottom', 'left']);
    link.bs = rng.pick(['top', 'right', 'bottom', 'left']);
  }
  board.links.push(link);
}

function addFrame(rng: Rng, board: PlainBoard): void {
  const inside = board.cards
    .filter((c) => !board.frames.some((f) => (f.cards as unknown[]).includes(c.id)))
    .filter(() => rng.chance(0.5))
    .map((c) => c.id);
  board.frames.push({
    id: freshId(rng, 'f', board.frames),
    title: rng.pick(['', 'Group', 'Phase 1']),
    x: rng.int(300),
    y: rng.int(300),
    w: 320 + rng.int(300),
    h: 180 + rng.int(200),
    cards: inside,
  });
}

/** One user edit of a board (a new object; the input is not changed). An edit may leave the board as it was. */
export function editBoard(rng: Rng, board: PlainBoard): PlainBoard {
  const b = clone(board);
  const roll = rng.next();
  if (roll < 0.08) return b;
  if (roll < 0.3 || b.cards.length === 0) {
    b.cards.push(newCard(rng, b));
    return b;
  }
  const card = rng.pick(b.cards);
  if (roll < 0.5) {
    card.x = (card.x as number) + rng.int(200) - 100;
    card.y = (card.y as number) + rng.int(200) - 100;
  } else if (roll < 0.6) card.title = rng.pick(TITLES) + rng.int(100);
  else if (roll < 0.65) card.done = !card.done;
  else if (roll < 0.75) addLink(rng, b);
  else if (roll < 0.8) {
    b.links.splice(rng.int(b.links.length + 1), 1);
  } else if (roll < 0.87) addFrame(rng, b);
  else if (roll < 0.9 && b.frames.length) b.frames.splice(rng.int(b.frames.length), 1);
  else {
    // Delete the card and what hangs on it, as the app does.
    b.cards = b.cards.filter((c) => c.id !== card.id);
    b.links = b.links.filter((l) => l.a !== card.id && l.b !== card.id);
    for (const f of b.frames) f.cards = (f.cards as unknown[]).filter((id) => id !== card.id);
  }
  return b;
}
