// Shared helpers for the schema tests: the v1 oracle hook, strict comparison,
// a seeded random generator and a generator of messy board input.
//
// Why a strict comparison: JSON.stringify is the first check (key order is
// persisted behaviour), but it hides -0, NaN versus null and undefined-valued
// keys, so `shape()` is checked as well.
import { afterAll, beforeAll, expect } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../../support/v1-oracle';

/** One shared oracle per test file. The seven schema functions are pure, so
 * a fresh window per test would only cost time. */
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

/** JSON with every object's keys sorted: equality that ignores key order. */
export function canon(v: unknown): string {
  return JSON.stringify(v, (_k, val: unknown) => {
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      const o = val as Record<string, unknown>;
      const sorted: Record<string, unknown> = {};
      for (const k of Object.keys(o).sort()) sorted[k] = o[k];
      return sorted;
    }
    return val;
  });
}

export function deepFreeze<T>(v: T): T {
  if (v && typeof v === 'object' && !Object.isFrozen(v)) {
    Object.freeze(v);
    for (const k of Object.keys(v)) deepFreeze((v as Record<string, unknown>)[k]);
  }
  return v;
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
export function expectSame(actual: unknown, expected: unknown): void {
  expect(JSON.stringify(actual)).toBe(JSON.stringify(expected));
  expect(shape(actual)).toBe(shape(expected));
}

/** Both calls return the same thing, or both throw the same kind of error. */
export function expectSameOutcome(actual: () => unknown, expected: () => unknown): void {
  expect(outcome(actual)).toEqual(outcome(expected));
}

/**
 * Runs `clean` (new) and `v1clean` on separate copies of `input` and checks:
 * same result (JSON and shape), neither call changed its input, and the new
 * one also works on a frozen input (strict mode would throw on a write).
 * Returns the result.
 */
export function compareClean(
  clean: (src: unknown) => unknown,
  v1clean: (src: unknown) => unknown,
  input: unknown,
  frozen = false,
): unknown {
  return compareCleanMade(clean, v1clean, () => structuredClone(input), frozen);
}

/** Like compareClean, for input that structuredClone cannot copy (functions, symbols). */
export function compareCleanMade(
  clean: (src: unknown) => unknown,
  v1clean: (src: unknown) => unknown,
  make: () => unknown,
  frozen = false,
): unknown {
  const a = make();
  const b = make();
  if (frozen) {
    deepFreeze(a);
    deepFreeze(b);
  }
  const before = shape(a);
  const got = clean(a);
  const want = v1clean(b);
  expect(shape(a), 'the new clean() changed its input').toBe(before);
  expect(shape(b), 'v1 clean() changed its input (the oracle assumption is wrong)').toBe(before);
  expectSame(got, want);
  return want;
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

const TYPE_NAMES = [
  'Goal',
  'Action',
  'Open question',
  'Decision',
  'Assumption',
  'Risk',
  'Context',
  'Branch',
];

/** Numbers and number-like junk, for every numeric field. */
export const NUMS: readonly unknown[] = [
  0,
  -0,
  1,
  2,
  3,
  4,
  5,
  6,
  7,
  10,
  90,
  100,
  150,
  159,
  160,
  161,
  199,
  200,
  264,
  300,
  719,
  720,
  721,
  1000,
  1399,
  1400,
  1401,
  5000,
  -1,
  -5,
  -50,
  -0.4,
  0.4,
  0.5,
  1.5,
  2.5,
  -0.5,
  -1.5,
  3.7,
  300.5,
  1e21,
  NaN,
  Infinity,
  -Infinity,
  '',
  '0',
  '3',
  '12',
  ' 7 ',
  '12px',
  '1e3',
  '-3',
  '0x10',
  'abc',
  '4.6',
  null,
  undefined,
  true,
  false,
  [],
  [4],
  [1, 2],
  {},
];

/** Fractions of an image box, for pins. */
export const FRACS: readonly unknown[] = [
  0,
  0,
  0.1,
  0.25,
  0.5,
  0.6,
  0.99,
  0.995,
  1,
  1,
  1.5,
  -0.2,
  0.005,
  '0.3',
  NaN,
  'x',
  null,
  undefined,
  true,
];

export const STRS: readonly unknown[] = [
  '',
  'a',
  'Hello',
  ' ',
  '  padded  ',
  'x'.repeat(60),
  'x'.repeat(61),
  'x'.repeat(80),
  'x'.repeat(81),
  'y'.repeat(200),
  'y'.repeat(501),
  0,
  1,
  null,
  undefined,
  true,
  false,
  ['a', 'b'],
  {},
  'ünï 😀',
  '<b>&"\'',
];

const CARD_IDS = ['a', 'b', 'c', 'd', 'e', 'f'];
const JUNK_ITEMS: readonly unknown[] = [null, undefined, 0, 5, 'str', true, [], {}, { id: 5 }];
const JUNK_CONTAINERS: readonly unknown[] = [
  null,
  undefined,
  {},
  'abc',
  5,
  true,
  { length: 1, 0: { id: 'a' } },
];

function idOf(r: Rng, pool: readonly string[]): unknown {
  if (r.chance(0.04)) return r.pick([5, null, undefined, {}, ['a'], true]);
  return r.pick(pool);
}

/** Sets `key` unless the draw says "missing". */
function put(r: Rng, o: Record<string, unknown>, key: string, value: unknown, missing = 0.1): void {
  if (!r.chance(missing)) o[key] = value;
}

function list<T>(r: Rng, max: number, make: () => T): T[] {
  const out: T[] = [];
  const n = r.int(max + 1);
  for (let i = 0; i < n; i++) out.push(make());
  return out;
}

function genTag(r: Rng): unknown {
  if (r.chance(0.05)) return r.pick(JUNK_ITEMS);
  const label = r.pick<unknown>([
    ...TYPE_NAMES,
    ...TYPE_NAMES.map((n) => n.toUpperCase()),
    ' risk ',
    ' goal',
    'open  question',
    'urgent',
    'Needs work',
    '',
    ' ',
    5,
    null,
    undefined,
    ['goal'],
    {},
  ]);
  const t: Record<string, unknown> = {};
  put(r, t, 'id', idOf(r, ['t1', 't2', 't3', 't4']), 0.03);
  put(
    r,
    t,
    'prop',
    r.pick<unknown>(['type', 'type', 'custom', 'custom', undefined, 'weird', null, 5, 'Type']),
    0.2,
  );
  put(r, t, 'label', label, 0.05);
  put(
    r,
    t,
    'color',
    r.pick<unknown>([
      '#7d7a75',
      '#ABCDEF',
      '#AbCdEf',
      '#abc',
      '#12345g',
      'red',
      '',
      5,
      null,
      ' #aabbcc',
      ['#aabbcc'],
      '#1234567',
      '#aabbcc\n',
    ]),
    0.2,
  );
  if (r.chance(0.1)) t.extra = 1;
  return t;
}

function genPin(r: Rng): unknown {
  if (r.chance(0.05)) return r.pick(JUNK_ITEMS);
  const m: Record<string, unknown> = {};
  put(r, m, 'id', idOf(r, ['p1', 'p2', 'p3', 'p4']), 0.03);
  put(
    r,
    m,
    'n',
    r.pick<unknown>([1, 2, 3, 4, 0, -1, '2', 2.7, 0.5, 1.9, null, undefined, 'x', NaN, 99]),
    0.1,
  );
  put(r, m, 'x', r.pick(FRACS), 0.1);
  put(r, m, 'y', r.pick(FRACS), 0.1);
  put(r, m, 'note', r.pick(STRS), 0.2);
  if (r.chance(0.5)) {
    put(r, m, 'w', r.pick(FRACS), 0);
    put(r, m, 'h', r.pick(FRACS), 0.2);
  }
  return m;
}

function genImage(r: Rng): unknown {
  if (r.chance(0.35)) return undefined;
  const img = r.pick<unknown>([
    null,
    'str',
    true,
    0,
    [],
    { w: 1 },
    { asset: '', w: 10 },
    { asset: 5 },
    { asset: ['a'] },
    'valid',
    'valid',
    'valid',
    'valid',
    'valid',
    'valid',
    'valid',
    'valid',
    'long',
  ]);
  if (img === 'valid' || img === 'long') {
    const o: Record<string, unknown> = { asset: img === 'long' ? 'z'.repeat(250) : 'asset-1' };
    put(r, o, 'w', r.pick(NUMS), 0.2);
    put(r, o, 'h', r.pick(NUMS), 0.2);
    return o;
  }
  return img;
}

function genCard(r: Rng): unknown {
  if (r.chance(0.05)) return r.pick(JUNK_ITEMS);
  const c: Record<string, unknown> = {};
  put(r, c, 'id', idOf(r, CARD_IDS), 0.03);
  put(r, c, 'x', r.pick(NUMS));
  put(r, c, 'y', r.pick(NUMS));
  put(r, c, 'title', r.pick(STRS), 0.15);
  put(r, c, 'desc', r.pick(STRS), 0.3);
  put(r, c, 'done', r.pick(STRS), 0.3);
  put(r, c, 'tags', r.chance(0.05) ? r.pick(JUNK_CONTAINERS) : list(r, 4, () => genTag(r)), 0.2);
  put(r, c, 'w', r.pick(NUMS), 0.5);
  put(r, c, 'h', r.pick(NUMS), 0.6);
  put(
    r,
    c,
    'num',
    r.pick<unknown>([1, 2, 3, 4, 5, 0, -1, 2.5, 0.5, '3', 'x', 7, 12, NaN, null]),
    0.35,
  );
  const image = genImage(r);
  if (image !== undefined) c.image = image;
  if (r.chance(0.5)) {
    c.marks = r.chance(0.05) ? r.pick(JUNK_CONTAINERS) : list(r, 5, () => genPin(r));
    put(r, c, 'mseq', r.pick(NUMS), 0.4);
  }
  if (r.chance(0.1)) c.extra = { deep: [1, 2] };
  return c;
}

function genFrame(r: Rng): unknown {
  if (r.chance(0.05)) return r.pick(JUNK_ITEMS);
  const f: Record<string, unknown> = {};
  put(r, f, 'id', idOf(r, ['f1', 'f2', 'f3']), 0.03);
  put(r, f, 'title', r.pick(STRS), 0.2);
  put(r, f, 'x', r.pick(NUMS));
  put(r, f, 'y', r.pick(NUMS));
  put(r, f, 'w', r.pick(NUMS), 0.3);
  put(r, f, 'h', r.pick(NUMS), 0.3);
  put(
    r,
    f,
    'cards',
    r.chance(0.05)
      ? r.pick(JUNK_CONTAINERS)
      : list(r, 5, () => r.pick<unknown>([...CARD_IDS, 'zz', 5, null, undefined, 'a', 'b'])),
    0.1,
  );
  return f;
}

function genLink(r: Rng): unknown {
  if (r.chance(0.05)) return r.pick(JUNK_ITEMS);
  const ends = [...CARD_IDS.slice(0, 5), 'zz'];
  const l: Record<string, unknown> = {};
  put(r, l, 'id', idOf(r, ['l1', 'l2', 'l3', 'l4']), 0.03);
  put(r, l, 'a', r.chance(0.04) ? r.pick([5, null, {}]) : r.pick(ends), 0.03);
  put(r, l, 'b', r.chance(0.04) ? r.pick([5, null, {}]) : r.pick(ends), 0.03);
  put(
    r,
    l,
    'dir',
    r.pick<unknown>(['forward', 'both', 'none', 'FORWARD', '', null, undefined, 5, 'backward']),
    0.15,
  );
  const sides: readonly unknown[] = [
    'top',
    'right',
    'bottom',
    'left',
    'Top',
    '',
    null,
    5,
    'center',
  ];
  put(r, l, 'as', r.pick(sides), 0.3);
  put(r, l, 'bs', r.pick(sides), 0.3);
  put(
    r,
    l,
    'label',
    r.pick<unknown>([...STRS, '  hi  ', '   ', 'x'.repeat(100), ' ' + 'y'.repeat(70), 'label']),
    0.4,
  );
  const pins: readonly unknown[] = ['p1', 'p1', 'p2', 'p2', 'p3', 'p4', 'p9', 5, null, ''];
  put(r, l, 'am', r.pick(pins), 0.25);
  put(r, l, 'bm', r.pick(pins), 0.25);
  return l;
}

/** One messy board, as a db document or an imported file might hold it. */
export function genBoard(r: Rng): unknown {
  if (r.chance(0.03)) return r.pick<unknown>([null, undefined, 0, 'x', [], 5, true]);
  const b: Record<string, unknown> = {};
  const container = (make: () => unknown, max: number): unknown =>
    r.chance(0.04) ? r.pick(JUNK_CONTAINERS) : list(r, max, make);
  put(
    r,
    b,
    'links',
    container(() => genLink(r), 6),
    0.1,
  );
  put(
    r,
    b,
    'cards',
    container(() => genCard(r), 7),
    0.05,
  );
  put(r, b, 'seq', r.pick(NUMS), 0.3);
  put(
    r,
    b,
    'frames',
    container(() => genFrame(r), 3),
    0.2,
  );
  if (r.chance(0.2)) b.extra = [1, { a: 2 }];
  return b;
}

/** True when a card's image is truthy but invalid and its width is over the
 * plain cap: v1 caps the width by the raw `image` before it drops the image,
 * so a second clean() would cap it again at a lower value. */
export function hasImageCapQuirk(board: unknown): boolean {
  const cards = (board as { cards?: unknown } | null | undefined)?.cards;
  if (!Array.isArray(cards)) return false;
  return cards.some((c: unknown) => {
    if (!c || typeof c !== 'object') return false;
    const card = c as { image?: unknown; w?: unknown };
    const asset = (card.image as { asset?: unknown } | undefined | null)?.asset;
    const valid = !!card.image && typeof asset === 'string' && asset !== '';
    return !!card.image && !valid && +(card.w as number) > 720;
  });
}

/**
 * Whether a second clean() is expected to leave `once` (= clean(input))
 * unchanged as a value. Three v1 quirks break that, and the properties skip
 * them (the differential tests still cover them):
 * - the raw-image width cap (see hasImageCapQuirk);
 * - a card `h` in (0, 0.5) is kept as 0, and 0 is dropped by the next pass;
 * - numbers beyond 2^53 or infinite: `++seq` stops changing the value, so
 *   card numbers repeat.
 */
export function isSecondPassStable(input: unknown, once: unknown): boolean {
  if (hasImageCapQuirk(input)) return false;
  if (/e\+|Infinity/.test(shape(once))) return false;
  const cards = (once as { cards: { h?: unknown }[] }).cards;
  return !cards.some((c) => c.h === 0);
}
