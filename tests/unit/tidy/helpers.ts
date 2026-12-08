// Shared helpers for the tidy tests: strict comparison, a seeded generator, the
// v1 oracle set up to run its real tidyBoard / undoTidy, and generators of
// boards. Copied in part from the history tests (this folder does not import
// from other test folders). Nothing here imports the module under test; that
// is subject.ts.
//
// How v1 is driven (modules.md section 3.6 "v1 test setup"): tidyBoard needs
// readOnly false, loaded true, at least 2 cards, an empty cardEls (so a card
// measures `c.w || 264` by 90), reduced motion (so animateCards finishes in
// one rAF step) and a viewport size for fitAll(1). v1 never hands out the
// layout it computed, so the harness reads it from two places:
//   - the card positions and link sides v1 ends up with, and
//   - the `target` Map v1 builds (Map.prototype.set in the oracle's realm is
//     watched while the call runs; the first Map holding {x, y} values is
//     tidyBoard's `target`, which also tells us its insertion order).
import vm from 'node:vm';
import { afterAll, beforeAll, expect } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../../support/v1-oracle';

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
// Seeded randomness (mulberry32). Fixed seeds, so a failure reproduces.

export type Rng = {
  next(): number;
  int(n: number): number;
  range(lo: number, hi: number): number;
  chance(p: number): boolean;
  pick<T>(items: readonly T[]): T;
  shuffle<T>(items: readonly T[]): T[];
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
  const int = (n: number): number => Math.floor(next() * n);
  return {
    next,
    int,
    range: (lo, hi) => lo + int(hi - lo + 1),
    chance: (p) => next() < p,
    pick: (items) => items[int(items.length)] as never,
    shuffle: (items) => {
      const out = [...items];
      for (let i = out.length - 1; i > 0; i--) {
        const j = int(i + 1);
        [out[i], out[j]] = [out[j] as never, out[i] as never];
      }
      return out;
    },
  };
}

// ---------------------------------------------------------------------------
// Scenes: the input of one tidy.

export type Rec = Record<string, unknown>;
export type SceneCard = { id: string; x: number; y: number; w?: number } & Rec;
export type SceneLink = { id: string; a: string; b: string } & Rec;
export type Size = { w: number; h: number };
/** A board to tidy. `sizes` (card id to measured size) puts a stub element
 * of that size in v1's cardEls; without it cardEls is empty (264 x 90). */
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
// The oracle.

export const VIEWPORT = { width: 1000, height: 700 };

/** Sentinel sides: a link v1's tidy does not touch keeps them, and v1's
 * render does not replace them (it fills only missing sides). */
export const KEEP_AS = 'keep-a';
export const KEEP_BS = 'keep-b';

export type Harness = {
  v1: V1Oracle;
  /** Element to the size layout reports (stub card elements and #viewport). */
  boxes: WeakMap<object, Size>;
};

/** One shared oracle per test file; every run puts v1's state back. */
export function useHarness(): () => Harness {
  let hx: Harness | null = null;
  beforeAll(async () => {
    const boxes = new WeakMap<object, Size>();
    const v1 = await loadV1Oracle({
      viewport: VIEWPORT,
      layout: (el) => {
        if ((el as unknown as { id?: string }).id === 'viewport')
          return { width: VIEWPORT.width, height: VIEWPORT.height };
        const s = boxes.get(el);
        return s ? { width: s.w, height: s.h } : null;
      },
    });
    hx = { v1, boxes };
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

export type Spy = { first(): ReadonlyMap<string, unknown> | null; stop(): void };

/** Watches Map.prototype.set in the oracle's realm. The first Map that gets a
 * {x, y} value is tidyBoard's `target` (undoTidy's `target` likewise). */
export function spyOnTarget(v1: V1Oracle): Spy {
  const ctx = v1.window as unknown as vm.Context;
  const spy = vm.runInContext(
    `(() => {
      const proto = Map.prototype, original = proto.set, seen = [];
      proto.set = function set(k, v) {
        if (seen.length === 0 && v !== null && typeof v === 'object' &&
            typeof v.x === 'number' && typeof v.y === 'number') seen.push(this);
        return original.call(this, k, v);
      };
      return { seen, stop() { proto.set = original; } };
    })()`,
    ctx,
  ) as { seen: Map<string, unknown>[]; stop(): void };
  return { first: () => spy.seen[0] ?? null, stop: () => spy.stop() };
}

const READY: Readonly<Record<string, unknown>> = {
  readOnly: false,
  loaded: true,
  // scheduleSave (called when an animation ends) returns at once without a current board.
  currentId: null,
  editingTag: null,
  tidyUndo: null,
};

/** v1 as tidyBoard and undoTidy need it, with `reduce` setting prefers-reduced-motion. */
export function readyV1(v1: V1Oracle, reduce = true): void {
  for (const [name, value] of Object.entries(READY)) v1.set(name, value);
  (v1.window as unknown as { matchMedia: unknown }).matchMedia = () => ({ matches: reduce });
  v1.fn.hideToast();
}

/** Puts `scene` into v1 as its state and, for a scene with sizes, stub elements into cardEls. */
export function loadScene(hx: Harness, scene: Scene): void {
  const { v1 } = hx;
  const cardEls = v1.get('cardEls') as Map<string, unknown>;
  cardEls.clear();
  const doc = v1.window.document;
  for (const [id, size] of Object.entries(scene.sizes ?? {})) {
    const el = doc.createElement('div');
    hx.boxes.set(el, size);
    cardEls.set(id, el);
  }
  const cards = v1.toV1Realm(clone(scene.cards));
  v1.set('state', {
    cards,
    links: v1.toV1Realm(clone(scene.links)),
    frames: v1.toV1Realm([]),
    seq: 0,
  });
}

export type Positions = { id: string; x: number; y: number }[];

/** What v1 did with a scene. */
export type V1Tidy = {
  /** The error v1 threw out of tidyBoard (by name), or null. */
  threw: string | null;
  /** The size v1 measured for each distinct card id, as rectOf reports it. */
  dims: Map<string, Size>;
  /** What v1 was given (test-realm copies), sentinel sides included. */
  input: { cards: SceneCard[]; links: SceneLink[] };
  /** v1's card positions before and after the animation, in card order. */
  from: Positions;
  final: Positions;
  /** The `target` Map v1 built, as entries in insertion order (empty when it never made one). */
  target: [string, { x: number; y: number }][];
  /** v1's links after the tidy, as plain data. */
  links: Rec[];
  /** v1's `tidyUndo` after the tidy. */
  undo: unknown;
  /** Exceptions v1 reported by itself (timers, callbacks). */
  errors: unknown[];
};

const positions = (cards: readonly { id: string; x: number; y: number }[]): Positions =>
  cards.map((c) => ({ id: c.id, x: c.x, y: c.y }));

/** Runs v1's own tidyBoard on `scene` and settles the animation. */
export async function runV1Tidy(
  hx: Harness,
  scene: Scene,
  opts: { sentinel?: boolean; spoofCount?: boolean } = {},
): Promise<V1Tidy> {
  const { v1 } = hx;
  const sentinel = opts.sentinel ?? true;
  readyV1(v1);
  const links = scene.links.map((l) => (sentinel ? { ...l, as: KEEP_AS, bs: KEEP_BS } : l));
  loadScene(hx, { ...scene, links });
  v1.errors.length = 0;

  const state = (): { cards: SceneCard[]; links: SceneLink[] } =>
    v1.get('state') as { cards: SceneCard[]; links: SceneLink[] };
  const dims = new Map<string, Size>();
  for (const c of state().cards) {
    if (dims.has(c.id)) continue;
    const r = v1.fn.rectOf(c.id) as { w: number; h: number };
    dims.set(c.id, { w: r.w, h: r.h });
  }
  const from = positions(state().cards);
  if (opts.spoofCount) {
    // tidyBoard's `state.cards.length < 2` guard is the first read of the
    // length; it sees 2 once, so the body below it runs on 0 or 1 cards.
    let first = true;
    state().cards = new Proxy(state().cards, {
      get(target, prop, receiver) {
        if (prop === 'length' && first) {
          first = false;
          return 2;
        }
        return Reflect.get(target, prop, receiver) as unknown;
      },
    });
  }

  const spy = spyOnTarget(v1);
  let threw: string | null = null;
  try {
    v1.fn.tidyBoard();
  } catch (e) {
    threw = errorName(e);
  }
  // One rAF step is due after 16 ms; with reduced motion it is the last.
  await v1.advance(20);
  const target = spy.first();
  spy.stop();
  v1.fn.hideToast();

  const entries = target
    ? Array.from(
        target as Map<string, { x: number; y: number }>,
        ([k, p]): [string, { x: number; y: number }] => [k, { x: p.x, y: p.y }],
      )
    : [];
  const result: V1Tidy = {
    threw,
    dims,
    input: { cards: clone(scene.cards), links: clone(links) },
    from,
    final: positions(state().cards),
    target: entries,
    links: v1.toTestRealm(state().links) as unknown as Rec[],
    undo: v1.get('tidyUndo'),
    errors: [...v1.errors],
  };
  (v1.get('cardEls') as Map<string, unknown>).clear();
  return result;
}

/**
 * Harness self-check, run on every v1 result: the card positions v1 ended
 * with are exactly what animateCards makes of the Map taken as `target`
 * (`Math.round(a + (b - a) * 1)`), so the Map is the right one.
 */
export function expectTargetIsWhatV1Applied(run: V1Tidy, label = ''): void {
  expect(run.errors, `${label}: errors in v1`).toEqual([]);
  if (run.threw) return;
  const target = new Map(run.target);
  run.from.forEach((a, i) => {
    const b = target.get(a.id);
    const f = run.final[i] as { x: number; y: number };
    if (!b) {
      expect(shape(f), `${label}: card ${a.id} without a target stays`).toBe(shape(a));
      return;
    }
    expect(shape([f.x, f.y]), `${label}: card ${a.id} applied`).toBe(
      shape([Math.round(a.x + (b.x - a.x)), Math.round(a.y + (b.y - a.y))]),
    );
  });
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
