// Shared helpers for the geometry tests: an exact text of a value, a seeded
// generator, and the "scene" that stands in for v1's closure state (cards,
// card elements, frames) the way the canvas wrapper gives it to the module.
//
// `shape()` is for the checks inside a test (an input left alone, two values
// agreeing): JSON.stringify hides -0, NaN versus null and undefined-valued
// keys, so the exact text is compared.
import { expect } from 'vitest';
import type { PinRect, Rect } from '../../../src/schema/types';
import { type Rng } from '../shared/common';
export { deepFreeze, type Rng, makeRng } from '../shared/common';
export { outcome } from '../shared/snapshot';

/**
 * An exact encoding of a value: -0 is "-0", NaN and undefined are spelled
 * out, keys keep their order, undefined-valued keys and array holes show.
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

/** The two values are the same: same JSON text, and the same exact shape. */
export function expectSame(actual: unknown, expected: unknown, label?: string): void {
  expect(JSON.stringify(actual), label).toBe(JSON.stringify(expected));
  expect(shape(actual), label).toBe(shape(expected));
}

// ---------------------------------------------------------------------------
// Seeded randomness (mulberry32). No dependency, fixed seeds, so a failure
// reproduces with the same case index.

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
// Scene: what v1 kept in closure state for ensureSides, linkGeom, frameRect
// and frameAt, as plain data.
//
// v1's rectOf(id) read `state.cards` and `cardEls`. With no card element it
// answered {x, y, w: c.w || 264, h: 90}; with one it read offsetWidth and
// offsetHeight. pinRect read the element's `.img-box` offsets. A scene gives
// the cards, the element sizes and the frames; `measure(scene)` answers like
// those two functions (`sceneRectOf`, `scenePinRect`), which is the
// measurement the canvas wrapper gives the module.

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

/** The measurement the canvas wrapper passes in, for a scene. */
export function measure(scene: Scene): {
  rectOf: SceneRectOf;
  pinRect: ScenePinRectOf;
  hasCard: (id: string) => boolean;
} {
  // v1's cardById, as a plain function.
  const hasCard = (id: string): boolean => !!scene.cards.find((c) => c.id === id);
  return { rectOf: sceneRectOf(scene), pinRect: scenePinRect(scene), hasCard };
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
