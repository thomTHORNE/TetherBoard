// Shared helpers for the sync tests: exact comparison, a seeded generator, and
// small builders. Copied in part from the tidy tests (this folder does not
// import from other test folders). Nothing here imports the module under test;
// that is subject.ts.

import { expect } from 'vitest';

// ---------------------------------------------------------------------------
// Exact comparison.

/**
 * An exact encoding of a value: -0 is "-0", NaN and undefined are spelled
 * out, keys keep their order, undefined-valued keys and array holes show. A
 * Map is its entries in insertion order. Works across realms (v1 runs in a vm
 * context), because it reads the type tag, not `instanceof`.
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

/** Exact comparison by shape(): key order, -0, undefined and Map order count,
 * and values from another realm (v1's, or a shim's) compare like local ones,
 * which toStrictEqual does not allow. */
export function expectShape(actual: unknown, expected: unknown, message?: string): void {
  expect(shape(actual), message).toBe(shape(expected));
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
// Builders.

/** One entry of the board list, in v1's key order. */
export type Entry = {
  id: string;
  name: string;
  createdAt: number;
  data: unknown;
  unsaved: boolean;
};

export const entry = (
  id: string,
  name: string,
  createdAt: number,
  data: unknown = {},
  unsaved = false,
): Entry => ({ id, name, createdAt, data, unsaved });

/** A board body as the db would hold it. */
export const body = (name: unknown, createdAt: unknown, extra: Record<string, unknown> = {}) => ({
  name,
  createdAt,
  cards: [],
  seq: 0,
  frames: [],
  links: [],
  ...extra,
});

export const card = (id: string, x = 0, y = 0, extra: Record<string, unknown> = {}) => ({
  id,
  x,
  y,
  title: 'T-' + id,
  desc: '',
  done: false,
  tags: [],
  num: 1,
  ...extra,
});

/** `+x || 0`, v1's createdAt coercion. */
export const numOr0 = (x: unknown): number => +(x as number) || 0;

/** The Map a module function takes, from entries (keyed by their ids). */
export const mapOf = (entries: readonly Entry[]): Map<string, Entry> =>
  new Map(entries.map((e) => [e.id, e]));
