// Shared helpers for the history tests: an exact text of a value and a
// generator of small, valid boards and edits. The seeded generator comes from
// ../shared/common, the snapshot recorder from ../shared/snapshot. Nothing
// here imports the module under test; that is rig.ts.
import type { Rng } from '../shared/common';
export { deepFreeze, type Rng, makeRng } from '../shared/common';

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
