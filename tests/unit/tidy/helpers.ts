// Shared helpers for the tidy tests: an exact text of a value, the scenes
// (boards to tidy), what a tidy of a scene does (`tidyRun`), and generators of
// boards. The seeded generator comes from ../shared/common, the snapshot
// recorder from ../shared/snapshot. Nothing here imports the module under
// test except `tidyRun`, which runs its layout.
//
// What the page does around the layout (modules.md section 3.6): tidyBoard
// measures every card (`rectOf`), runs the layout, writes the sides into the
// links, and animateCards moves each card to its target, rounded. `tidyRun`
// does the same on plain data, so a test can read the board after a tidy.
import { errorName, type Rng } from '../shared/common';
import { show } from '../shared/snapshot';
import { layoutLinks, tidySnapshot } from './subject';
export { errorName, type Rng, makeRng } from '../shared/common';

// ---------------------------------------------------------------------------
// Exact comparison.

/**
 * An exact encoding of a value: -0 is "-0", NaN and undefined are spelled
 * out, keys keep their order, undefined-valued keys and array holes show. A
 * Map is its entries in insertion order. Works across realms.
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
  const tag = Object.prototype.toString.call(v);
  if (tag === '[object Map]') return `Map${shape(Array.from(v as Map<unknown, unknown>))}`;
  if (tag === '[object Set]') return `Set${shape(Array.from(v as Set<unknown>))}`;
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

// Differs from the ../shared/common deepFreeze: also freezes the keys and
// values of a Map, which Object.keys does not reach.
export function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze((v as Record<string, unknown>)[k]);
    if (v instanceof Map) {
      for (const [k, x] of v) {
        deepFreeze(k);
        deepFreeze(x);
      }
    }
  }
  return v;
}

/** A deep copy through JSON-free structured cloning, so -0, NaN and undefined survive. */
export const clone = <T>(v: T): T => structuredClone(v);

// ---------------------------------------------------------------------------
// Scenes: the input of one tidy.

export type Rec = Record<string, unknown>;
export type SceneCard = { id: string; x: number; y: number; w?: number } & Rec;
export type SceneLink = { id: string; a: string; b: string } & Rec;
export type Size = { w: number; h: number };
/** A board to tidy. `sizes` (card id to measured size) gives a card the size
 * the page measured; a card without one measures `c.w || 264` by 90. */
export type Scene = {
  cards: SceneCard[];
  links: SceneLink[];
  sizes?: Record<string, Size>;
};

export const card = (id: string, x: number, y: number, extra: Rec = {}): SceneCard => ({
  id,
  x,
  y,
  ...extra,
});
export const link = (id: string, a: string, b: string, extra: Rec = {}): SceneLink => ({
  id,
  a,
  b,
  ...extra,
});

// ---------------------------------------------------------------------------
// A tidy on plain data.

/** Sentinel sides: a link the tidy does not touch keeps them. */
export const KEEP_AS = 'keep-a';
export const KEEP_BS = 'keep-b';

export type Positions = { id: string; x: number; y: number }[];

/** What a tidy of a scene did. */
export type TidyRun = {
  /** The error the layout threw (by name), or null. */
  threw: string | null;
  /** The size measured for each distinct card id, as v1's rectOf reports it. */
  dims: Map<string, Size>;
  /** What the tidy was given (copies), sentinel sides included. */
  input: { cards: SceneCard[]; links: SceneLink[] };
  /** The card positions before and after the animation, in card order. */
  from: Positions;
  final: Positions;
  /** The layout's target, as entries in insertion order (empty when it threw). */
  target: [string, { x: number; y: number }][];
  /** The links after the tidy, as plain data. */
  links: Rec[];
  /** The undo data the tidy took (null when it threw). */
  undo: unknown;
};

const positions = (cards: readonly { id: string; x: number; y: number }[]): Positions =>
  cards.map((c) => ({ id: c.id, x: c.x, y: c.y }));

/**
 * What v1's rectOf says for each distinct card id: the measured size, rounded
 * as an element's offsetWidth and offsetHeight are, or `c.w || 264` by 90 for
 * a card without a measured size. A repeated id measures as its first card.
 */
export function measure(scene: Scene): Map<string, Size> {
  const dims = new Map<string, Size>();
  for (const c of scene.cards) {
    if (dims.has(c.id)) continue;
    const s = scene.sizes?.[c.id];
    dims.set(c.id, s ? { w: Math.round(s.w), h: Math.round(s.h) } : { w: c.w || 264, h: 90 });
  }
  return dims;
}

/**
 * Tidies `scene` the way tidyBoard and animateCards do, with the module's
 * layout: sides are written into the links the layout re-sided (`sentinel`
 * first gives every link sides no tidy writes), and each card moves to its
 * target, rounded.
 */
export function tidyRun(scene: Scene, opts: { sentinel?: boolean } = {}): TidyRun {
  const sentinel = opts.sentinel ?? true;
  const links = scene.links.map((l) => (sentinel ? { ...l, as: KEEP_AS, bs: KEEP_BS } : l));
  const dims = measure(scene);
  const input = { cards: clone(scene.cards), links: clone(links) };
  const from = positions(scene.cards);
  const cards = deepFreeze(clone(scene.cards));
  let laid: ReturnType<typeof layoutLinks> | null = null;
  let threw: string | null = null;
  try {
    laid = layoutLinks(cards, deepFreeze(clone(links)), dims);
  } catch (e) {
    threw = errorName(e);
  }
  if (!laid) {
    return {
      threw,
      dims,
      input,
      from,
      final: positions(scene.cards),
      target: [],
      links: clone(links),
      undo: null,
    };
  }
  const { target, linkSides } = laid;
  // animateCards: `from` is keyed by id, so a repeated id starts both cards
  // from the last one's position.
  const start = new Map(scene.cards.map((c) => [c.id, { x: c.x, y: c.y }]));
  const final = scene.cards.map((c): { id: string; x: number; y: number } => {
    const a = start.get(c.id);
    const b = target.get(c.id);
    if (!a || !b) return { id: c.id, x: c.x, y: c.y };
    return { id: c.id, x: Math.round(a.x + (b.x - a.x) * 1), y: Math.round(a.y + (b.y - a.y) * 1) };
  });
  return {
    threw,
    dims,
    input,
    from,
    final,
    target: Array.from(target, ([k, p]): [string, { x: number; y: number }] => [
      k,
      { x: p.x, y: p.y },
    ]),
    links: links.map((l, i) => {
      const sides = linkSides[i];
      return sides ? { ...l, as: sides.as, bs: sides.bs } : { ...l };
    }),
    undo: tidySnapshot(
      clone(scene.cards) as unknown as Parameters<typeof tidySnapshot>[0],
      clone(links) as unknown as Parameters<typeof tidySnapshot>[1],
    ),
  };
}

// ---------------------------------------------------------------------------
// Generators.

const WIDTHS = [undefined, undefined, undefined, 200, 264, 300, 333.5, 400, 480, 720];

export type GenOptions = {
  /** Number of cards (inclusive range). */
  cards: [number, number];
  /** Expected links per card (0 = no links). */
  density: number;
  /** Chance that a link closes a cycle (goes from a later card back to an earlier one in a chain). */
  cycle?: number;
  /** Chance of a self-link, of a repeated or reversed link. */
  messy?: number;
  /** Coordinates are multiples of this (small steps make ties). */
  grid?: number;
  /** Cards get measured sizes (stub elements) instead of the default 264 x 90. */
  measured?: boolean;
  /** Custom widths on the cards. */
  widths?: boolean;
  /** Fractional and negative coordinates. */
  fractions?: boolean;
};

export function genScene(rng: Rng, o: GenOptions): Scene {
  const n = rng.range(o.cards[0], o.cards[1]);
  const grid = o.grid ?? 1;
  const spread = Math.max(4, Math.ceil(Math.sqrt(n) * 3));
  const cards: SceneCard[] = [];
  const sizes: Record<string, Size> = {};
  for (let i = 0; i < n; i++) {
    const id = `c${i + 1}`;
    let x = rng.range(-spread, spread * 2) * grid;
    let y = rng.range(-spread, spread * 2) * grid;
    if (o.fractions && rng.chance(0.4)) {
      x += rng.pick([0.25, 0.5, -0.5, 0.75, 0.1, -0.3]);
      y += rng.pick([0.25, 0.5, -0.5, 0.75, 0.1, -0.3]);
    }
    const c: SceneCard = { id, x, y };
    if (o.widths) {
      const w = rng.pick(WIDTHS);
      if (w !== undefined) c.w = w;
      else if (rng.chance(0.1)) c.w = 0;
    }
    cards.push(c);
    if (o.measured) {
      sizes[id] = {
        w: rng.chance(0.5) ? 264 : rng.range(150, 720) + (rng.chance(0.2) ? 0.5 : 0),
        h: rng.chance(0.3) ? 105 : rng.range(40, 420) + (rng.chance(0.2) ? 0.5 : 0),
      };
    }
  }
  const links: SceneLink[] = [];
  const count = Math.round(n * o.density * (0.5 + rng.next()));
  const order = rng.shuffle(cards.map((c) => c.id));
  for (let k = 0; k < count; k++) {
    let a: string;
    let b: string;
    const roll = rng.next();
    const messy = o.messy ?? 0;
    if (roll < messy / 3 && n > 0) {
      a = b = rng.pick(order);
    } else if (roll < (messy * 2) / 3 && links.length) {
      const prev = rng.pick(links);
      [a, b] = rng.chance(0.5) ? [prev.a, prev.b] : [prev.b, prev.a];
    } else {
      const i = rng.int(n);
      let j = rng.int(n);
      if (j === i) j = (j + 1) % n;
      a = order[Math.min(i, j)] as string;
      b = order[Math.max(i, j)] as string;
      if (rng.chance(o.cycle ?? 0)) [a, b] = [b, a];
    }
    links.push({ id: `l${k + 1}`, a, b, dir: 'forward' });
  }
  const scene: Scene = { cards, links };
  if (o.measured) scene.sizes = sizes;
  return scene;
}

// ---------------------------------------------------------------------------
// The text a snapshot holds for what the module answered. `show` writes a Map
// of 150 cards one entry per line; these write an entry in a few characters
// and pack many to a line, and fall back to `show` for any shape they do not
// know, so nothing is ever left out.

const PACK_WIDTH = 160;
const SIDE_NAMES = ['top', 'right', 'bottom', 'left'];

/** An id: bare when it is plain letters, digits, `_` and `-` after a letter (so it can't read as anything else), quoted otherwise. */
const idText = (id: string): string =>
  /^[A-Za-z][A-Za-z0-9_-]*$/.test(id) ? id : JSON.stringify(id);

/** Items packed into lines of at most PACK_WIDTH characters, indented, joined by one space. */
function pack(items: readonly string[]): string {
  const lines: string[] = [];
  let line = '  ';
  for (const item of items) {
    if (line.length > 2 && line.length + 1 + item.length > PACK_WIDTH) {
      lines.push(line);
      line = '  ';
    }
    line += (line.length > 2 ? ' ' : '') + item;
  }
  if (line.length > 2) lines.push(line);
  return lines.join('\n');
}

const section = (name: string, items: readonly string[]): string =>
  items.length ? `${name} (${items.length}):\n${pack(items)}` : `${name}: none`;

function isRecordOf(v: unknown, keys: readonly string[]): v is Record<string, unknown> {
  if (v === null || typeof v !== 'object' || Array.isArray(v)) return false;
  if (Object.prototype.toString.call(v) !== '[object Object]') return false;
  const own = Object.keys(v);
  return own.length === keys.length && own.every((k, i) => k === keys[i]);
}

const isMap = (v: unknown): v is Map<unknown, unknown> =>
  Object.prototype.toString.call(v) === '[object Map]';

/** A side as written: the four names bare, anything else through `show`. */
const sideText = (v: unknown): string =>
  typeof v === 'string' && SIDE_NAMES.includes(v) ? v : show(v);

function targetItems(target: unknown): string[] | null {
  if (!isMap(target)) return null;
  const items: string[] = [];
  for (const [id, p] of target) {
    if (typeof id !== 'string' || !isRecordOf(p, ['x', 'y'])) return null;
    items.push(`${idText(id)}=${show(p.x)},${show(p.y)}`);
  }
  return items;
}

function sidesPair(s: unknown): string | null {
  return isRecordOf(s, ['as', 'bs']) ? `${sideText(s.as)}/${sideText(s.bs)}` : null;
}

const linksSection = (links: readonly unknown[]): string =>
  links.length
    ? `links (${links.length}):\n${links.map((l) => `  ${show(l)}`).join('\n')}`
    : 'links: none';

/** What layoutBoard, layoutLinks or restoreTidy answered; a shape not known here is written by `show`. */
export function answerText(got: { ok: unknown } | { threw: string }): string {
  if ('threw' in got) return `threw ${got.threw}`;
  const ok = got.ok;
  if (isRecordOf(ok, ['target', 'sides']) && isMap(ok.sides)) {
    const target = targetItems(ok.target);
    const sides: string[] = [];
    for (const [id, s] of ok.sides) {
      const pair = sidesPair(s);
      if (typeof id !== 'string' || pair === null) return show(got);
      sides.push(`${idText(id)}=${pair}`);
    }
    if (target) return [section('target', target), section('sides', sides)].join('\n');
  } else if (isRecordOf(ok, ['target', 'linkSides']) && Array.isArray(ok.linkSides)) {
    const target = targetItems(ok.target);
    const items: string[] = [];
    for (const s of ok.linkSides as unknown[]) {
      const pair = s === null ? '-' : sidesPair(s);
      if (pair === null) return show(got);
      items.push(pair);
    }
    if (target) return [section('target', target), section('linkSides', items)].join('\n');
  } else if (isRecordOf(ok, ['target', 'links']) && Array.isArray(ok.links)) {
    const target = targetItems(ok.target);
    if (target) return [section('target', target), linksSection(ok.links as unknown[])].join('\n');
  }
  return show(got);
}

/** What tidySnapshot answered: the positions packed, each link as a short array when it is the usual one. */
export function snapshotText(s: unknown): string {
  if (!isRecordOf(s, ['pos', 'links']) || !Array.isArray(s.pos) || !Array.isArray(s.links))
    return show(s);
  const pos: string[] = [];
  for (const p of s.pos as unknown[]) {
    if (!isRecordOf(p, ['id', 'x', 'y']) || typeof p.id !== 'string') return show(s);
    pos.push(`${idText(p.id)}=${show(p.x)},${show(p.y)}`);
  }
  return [section('pos', pos), linksText(s.links as unknown[])].join('\n');
}

const LINK_KEYS = ['id', 'a', 'b', 'dir', 'as', 'bs'];

/**
 * Links as they usually are (the keys above, all strings): when they all share
 * one dir and one pair of sides, those are written once and each link is
 * `id=a>b`; otherwise each link is a JSON array. Any other link is written by
 * `show`.
 */
function linksText(links: readonly unknown[]): string {
  if (!links.length) return 'links: none';
  const usual = links.every(
    (l) => isRecordOf(l, LINK_KEYS) && LINK_KEYS.every((k) => typeof l[k] === 'string'),
  ) as boolean;
  if (usual) {
    const rows = links as Record<string, string>[];
    const first = rows[0] as Record<string, string>;
    if (rows.every((l) => l.dir === first.dir && l.as === first.as && l.bs === first.bs)) {
      const items = rows.map(
        (l) => `${idText(l.id as string)}=${idText(l.a as string)}>${idText(l.b as string)}`,
      );
      return `links (${rows.length}, all ${JSON.stringify([first.dir, first.as, first.bs])}):\n${pack(items)}`;
    }
    return `links (${rows.length}):\n${rows.map((l) => `  ${JSON.stringify(LINK_KEYS.map((k) => l[k]))}`).join('\n')}`;
  }
  return `links (${links.length}):\n${links.map((l) => `  ${show(l)}`).join('\n')}`;
}
