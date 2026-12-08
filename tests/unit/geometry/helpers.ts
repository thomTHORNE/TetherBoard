// Shared helpers for the geometry tests: the v1 oracle hook, strict
// comparison, a seeded generator, and the "scene" that sets v1's closure
// state (cards, card elements, frames, viewport) the same way for v1 and for
// the new module.
//
// Why a strict comparison: JSON.stringify is the first check (key order is
// behaviour: the path `d` text, the persisted view), but it hides -0, NaN
// versus null and undefined-valued keys, so `shape()` is checked as well.
import { afterAll, beforeAll, expect } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../../support/v1-oracle';
import type { PinRect, Rect } from '../../../src/schema/types';

/** One shared oracle per test file. Each test sets the v1 state it needs. */
export function useV1(): () => V1Oracle {
  let v1: V1Oracle | null = null;
  beforeAll(async () => {
    v1 = await loadV1Oracle();
  });
  afterAll(async () => {
    await v1?.close();
    v1 = null;
  });
  return () => {
    if (!v1) throw new Error('the v1 oracle is not loaded yet');
    return v1;
  };
}

/**
 * An exact encoding of a value: -0 is "-0", NaN and undefined are spelled
 * out, keys keep their order, undefined-valued keys and array holes show.
 * Works across realms (v1's objects come from the oracle's window).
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

/** What a call did: its result as a `shape`, or the name of what it threw.
 * The name is read without `instanceof`: v1 runs in a vm context, a separate
 * realm, so its TypeError is not an `Error` of this realm. */
export function outcome(fn: () => unknown): { ok: string } | { threw: string } {
  try {
    return { ok: shape(fn()) };
  } catch (e) {
    return {
      threw:
        e !== null && typeof e === 'object' && 'name' in e
          ? String((e as { name: unknown }).name)
          : typeof e,
    };
  }
}

/** The new and the v1 value agree: same JSON text, and the same exact shape. */
export function expectSame(actual: unknown, expected: unknown, label?: string): void {
  expect(JSON.stringify(actual), label).toBe(JSON.stringify(expected));
  expect(shape(actual), label).toBe(shape(expected));
}

/** Both calls return the same thing (exact shape), or both throw the same kind of error. */
export function expectSameOutcome(
  actual: () => unknown,
  expected: () => unknown,
  label?: string,
): void {
  expect(outcome(actual), label).toEqual(outcome(expected));
}

/** Like expectSameOutcome, and also the argument each call may have changed
 * (`ensureSides` fills the link in place, even when a later step throws). */
export function expectSameOutcomeAndTarget(
  actual: { run: () => unknown; target: unknown },
  expected: { run: () => unknown; target: unknown },
  label?: string,
): void {
  const got = { ...outcome(actual.run), target: shape(actual.target) };
  const want = { ...outcome(expected.run), target: shape(expected.target) };
  expect(got, label).toEqual(want);
}

export function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze((v as Record<string, unknown>)[k]);
  }
  return v;
}

// ---------------------------------------------------------------------------
// Seeded randomness (mulberry32). No dependency, fixed seeds, so a failure
// reproduces with the same case index.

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

/** Numbers whose text or arithmetic is easy to get wrong. */
const SPECIAL: readonly number[] = [
  0,
  -0,
  0.5,
  -0.5,
  1.5,
  2.5,
  -2.5,
  0.1,
  0.2,
  0.30000000000000004,
  1 / 3,
  123.456789,
  4.35,
  99.99999999999999,
  1e-7,
  -1e-7,
  1e6,
  -1e6,
  1e15,
  -1e15,
  2 ** 53,
  1e21,
  -1e21,
  1e300,
];
const WILD: readonly number[] = [NaN, Infinity, -Infinity];

/** A coordinate: mostly moderate integers and fractions, sometimes negative,
 * fractional, huge, `-0`; rarely NaN or infinite (`wild`). */
export function genNum(r: Rng, wild = 0.02): number {
  const p = r.next();
  if (p < wild) return r.pick(WILD);
  if (p < 0.2) return r.pick(SPECIAL);
  if (p < 0.5) return r.int(3001) - 1500;
  if (p < 0.8) return (r.int(30001) - 15000) / 8; // exact binary fractions
  return Math.round((r.next() * 4000 - 2000) * 1000) / 1000; // decimals with long text
}

/** A width or height: mostly positive, sometimes zero, negative or odd. */
export function genSize(r: Rng): number {
  const p = r.next();
  if (p < 0.08) return 0;
  if (p < 0.12) return -r.int(300) - 1;
  if (p < 0.15) return r.pick(SPECIAL);
  if (p < 0.17) return r.pick(WILD);
  if (p < 0.5) return r.int(700) + 1;
  if (p < 0.8) return (r.int(8000) + 1) / 8;
  return Math.round(r.next() * 900 * 100) / 100;
}

export function genRect(r: Rng): Rect {
  return { x: genNum(r), y: genNum(r), w: genSize(r), h: genSize(r) };
}

/** A point near a rectangle half the time (so the facing and nearest-side
 * branches all get used), anywhere otherwise. */
export function genTarget(r: Rng, rect: Rect): { x: number; y: number } {
  if (r.chance(0.5) && [rect.x, rect.y, rect.w, rect.h].every(Number.isFinite)) {
    return {
      x: rect.x + rect.w / 2 + (r.next() - 0.5) * (rect.w + 400),
      y: rect.y + rect.h / 2 + (r.next() - 0.5) * (rect.h + 400),
    };
  }
  return { x: genNum(r), y: genNum(r) };
}

// ---------------------------------------------------------------------------
// Scene: v1's closure state for ensureSides, linkGeom, frameRect and frameAt.
//
// v1's rectOf(id) reads `state.cards` and `cardEls`. With no card element it
// answers {x, y, w: c.w || 264, h: 90}; with one it reads offsetWidth and
// offsetHeight. pinRect reads the element's `.img-box` offsets. happy-dom has
// no layout, so a scene gives the elements stubbed sizes. The new module gets
// the same measurement as plain functions (`sceneRectOf`, `scenePinRect`),
// and installScene checks that they agree with v1's own rectOf and pinRect
// before a test uses them.

export type BoxSpec = {
  left: number;
  top: number;
  width: number;
  height: number;
  hidden?: boolean;
};
export type ElSpec = { width: number; height: number; box?: BoxSpec | null };
export type MarkSpec = {
  id: string;
  x: number;
  y: number;
  w?: number;
  h?: number;
};
export type SceneCard = { id: string; x: number; y: number; w?: number; marks?: MarkSpec[] };
export type SceneFrame = {
  id: string;
  title: string;
  x: number;
  y: number;
  w: number;
  h: number;
  cards: string[];
};
export type Scene = {
  cards: SceneCard[];
  /** Card id to its stubbed element (cards without one stay out of `cardEls`). */
  els: Map<string, ElSpec>;
  frames: SceneFrame[];
};

export type SceneRectOf = (id: string) => Rect;
export type ScenePinRectOf = (cardId: string, pinId: string) => PinRect | null;

const CARD_W = 264; // v1's card width default; rectOf uses it for cards without an element

export const sceneRectOf =
  (scene: Scene): SceneRectOf =>
  (id) => {
    // v1-quirk: rectOf throws a TypeError for an id that is not a card; the
    // cast keeps that behaviour (a dangling link end reaches this).
    const c = scene.cards.find((x) => x.id === id) as SceneCard;
    const el = scene.els.get(id);
    return { x: c.x, y: c.y, w: el ? el.width : c.w || CARD_W, h: el ? el.height : 90 };
  };

export const scenePinRect =
  (scene: Scene): ScenePinRectOf =>
  (cardId, pinId) => {
    const c = scene.cards.find((x) => x.id === cardId);
    const el = scene.els.get(cardId);
    const m = c && c.marks ? c.marks.find((x) => x.id === pinId) || null : null;
    if (!c || !el || !m) return null;
    const box = el.box;
    if (!box || box.hidden) return null;
    const bx = c.x + box.left;
    const by = c.y + box.top;
    const bw = box.width;
    const bh = box.height;
    return m.w
      ? {
          x: bx + m.x * bw,
          y: by + m.y * bh,
          w: m.w * bw,
          h: (m.h as number) * bh,
          box: true,
        }
      : { x: bx + m.x * bw, y: by + m.y * bh, w: 0, h: 0, box: false };
  };

type DomLike = {
  appendChild(child: unknown): unknown;
  className: string;
  hidden: boolean;
};

function define(target: object, props: Record<string, number>): void {
  for (const [k, value] of Object.entries(props))
    Object.defineProperty(target, k, { value, configurable: true });
}

function makeEl(v1: V1Oracle, spec: ElSpec): unknown {
  const doc = v1.window.document;
  const el = doc.createElement('div');
  define(el, { offsetWidth: spec.width, offsetHeight: spec.height });
  if (spec.box) {
    const box = doc.createElement('div') as unknown as DomLike;
    box.className = 'img-box';
    define(box, {
      offsetLeft: spec.box.left,
      offsetTop: spec.box.top,
      offsetWidth: spec.box.width,
      offsetHeight: spec.box.height,
    });
    box.hidden = !!spec.box.hidden;
    el.appendChild(box as never);
  }
  return el;
}

/**
 * Puts the scene into v1: `state` (cards and frames, links empty), `cardEls`,
 * and no drag in progress (`dropStart = null`). Cards are used by reference,
 * so v1 and the test see the same objects. Returns the measurement functions
 * for the new side, after checking they equal v1's.
 */
export function installScene(
  v1: V1Oracle,
  scene: Scene,
): { rectOf: SceneRectOf; pinRect: ScenePinRectOf; hasCard: (id: string) => boolean } {
  v1.set('state', { cards: scene.cards, links: [], frames: scene.frames, seq: 0 });
  v1.set('dropStart', null);
  const cardEls = v1.get('cardEls') as Map<string, unknown>;
  cardEls.clear();
  for (const [id, spec] of scene.els) cardEls.set(id, makeEl(v1, spec));

  const rectOf = sceneRectOf(scene);
  const pinRect = scenePinRect(scene);
  const ids = new Set<string>([...scene.cards.map((c) => c.id), 'ghost']);
  for (const id of ids) {
    expect(
      outcome(() => rectOf(id)),
      `scene rectOf(${id}) differs from v1's`,
    ).toEqual(outcome(() => v1.fn.rectOf(id)));
    for (const pin of ['p1', 'p2', 'p3', 'p9', '']) {
      expect(
        outcome(() => pinRect(id, pin)),
        `scene pinRect(${id}, ${pin}) differs from v1's`,
      ).toEqual(outcome(() => v1.fn.pinRect(id, pin)));
    }
  }
  // v1's cardById, as a plain function.
  const hasCard = (id: string): boolean => !!scene.cards.find((c) => c.id === id);
  return { rectOf, pinRect, hasCard };
}

/** Gives v1's #viewport a position and size (happy-dom has none). */
export function stubViewport(
  v1: V1Oracle,
  o: { left: number; top: number; width: number; height: number },
): void {
  const el = v1.get('viewport') as object;
  (el as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({
    left: o.left,
    top: o.top,
    right: o.left + o.width,
    bottom: o.top + o.height,
    width: o.width,
    height: o.height,
    x: o.left,
    y: o.top,
  });
  define(el, { clientWidth: o.width, clientHeight: o.height });
}

// ---------------------------------------------------------------------------
// Scene generation

const FRACTIONS: readonly number[] = [0, 0.1, 0.25, 0.5, 0.75, 1, 1.5, -0.2, 1 / 3, 0.999];

function genBox(r: Rng): BoxSpec | null {
  if (r.chance(0.1)) return null;
  return {
    left: genNum(r, 0),
    top: genNum(r, 0),
    width: genSize(r),
    height: genSize(r),
    hidden: r.chance(0.1),
  };
}

function genMarks(r: Rng): MarkSpec[] {
  const marks: MarkSpec[] = [];
  const n = r.int(4);
  for (let i = 0; i < n; i++) {
    const m: MarkSpec = {
      id: r.pick(['p1', 'p2', 'p3']),
      x: r.pick(FRACTIONS),
      y: r.pick(FRACTIONS),
    };
    if (r.chance(0.5)) {
      m.w = r.pick([...FRACTIONS, 0, 0.3]);
      if (r.chance(0.8)) m.h = r.pick(FRACTIONS);
    }
    marks.push(m);
  }
  return marks;
}

export function genScene(r: Rng): Scene {
  const n = 1 + r.int(6);
  const cards: SceneCard[] = [];
  const els = new Map<string, ElSpec>();
  for (let i = 0; i < n; i++) {
    const id = r.chance(0.05) && cards.length ? (cards[0] as SceneCard).id : `c${i + 1}`;
    const c: SceneCard = { id, x: genNum(r), y: genNum(r) };
    if (r.chance(0.5)) c.w = r.chance(0.2) ? 0 : genSize(r);
    if (r.chance(0.6)) c.marks = genMarks(r);
    cards.push(c);
    // Cards with pins mostly have an element (and so an image box), so that
    // pin geometry is reached often.
    if (r.chance(c.marks ? 0.9 : 0.5) && !els.has(id))
      els.set(id, { width: genSize(r), height: genSize(r), box: genBox(r) });
  }
  const ids = [...cards.map((c) => c.id), 'ghost'];
  const frames: SceneFrame[] = [];
  const fn = r.int(5);
  for (let i = 0; i < fn; i++) {
    const members: string[] = [];
    const m = r.int(5);
    for (let j = 0; j < m; j++) members.push(r.pick(ids));
    frames.push({
      id: `f${i + 1}`,
      title: `Frame ${i + 1}`,
      x: genNum(r),
      y: genNum(r),
      w: genSize(r),
      h: genSize(r),
      cards: members,
    });
  }
  return { cards, els, frames };
}

/** A scene whose cards have plain integer coordinates, so that frames and
 * points can be placed by hand. */
export function plainScene(
  cards: { id: string; x: number; y: number; w?: number }[],
  frames: SceneFrame[] = [],
): Scene {
  return { cards, els: new Map(), frames };
}

export function frame(
  id: string,
  cards: string[],
  box: { x: number; y: number; w: number; h: number } = { x: 7, y: 8, w: 9, h: 10 },
): SceneFrame {
  return { id, title: id, ...box, cards };
}

const SIDE_VALUES: readonly unknown[] = ['top', 'right', 'bottom', 'left', 'center', '', null, 0];
const PIN_VALUES: readonly unknown[] = ['p1', 'p2', 'p3', 'p9', '', 'p1', 'p2'];

/** A link between cards of the scene (or a missing one), with sides and pin
 * ids sometimes missing and sometimes junk, in a varying key order. */
export function genLinkFor(r: Rng, scene: Scene): Record<string, unknown> {
  const ids = scene.cards.map((c) => c.id);
  const end = (): string => (r.chance(0.06) ? 'ghost' : r.pick(ids));
  const entries: [string, unknown][] = [
    ['id', 'l1'],
    ['a', end()],
    ['b', r.chance(0.08) ? (ids[0] as string) : end()],
    ['dir', r.pick(['forward', 'both', 'none'])],
  ];
  if (r.chance(0.6)) entries.push(['as', r.pick(SIDE_VALUES)]);
  if (r.chance(0.6)) entries.push(['bs', r.pick(SIDE_VALUES)]);
  if (r.chance(0.55)) entries.push(['am', r.pick(PIN_VALUES)]);
  if (r.chance(0.55)) entries.push(['bm', r.pick(PIN_VALUES)]);
  if (r.chance(0.25)) {
    for (let i = entries.length - 1; i > 0; i--) {
      const j = r.int(i + 1);
      [entries[i], entries[j]] = [entries[j] as [string, unknown], entries[i] as [string, unknown]];
    }
  }
  return Object.fromEntries(entries);
}
