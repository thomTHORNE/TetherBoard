// Shared helpers for the sync tests: exact comparison, a seeded generator, and
// small builders. The generator, deepFreeze and the error-name reader come from
// ../shared/helpers. Nothing here imports the module under test; that is
// subject.ts.

import { expect } from 'vitest';
import { errorName } from '../shared/helpers';
export { errorName, deepFreeze, type Rng, makeRng } from '../shared/helpers';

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

/** What a call returned (as exact shape text) or the name of what it threw. */
export type Outcome = { ok: unknown; shape: string } | { threw: string };

// Not shared: it builds on this area's `shape` (Map and Set handling differs by area).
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

// ---------------------------------------------------------------------------
// Seeded randomness (mulberry32). Fixed seeds, so a failure reproduces.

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
