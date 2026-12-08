// Shared helpers for the filter tests: the v1 oracle hook, strict comparison,
// the v1 scene setup and a seeded generator of messy boards. Copied from the
// graph tests (this folder does not import from other test folders).
//
// Why a strict comparison: JSON.stringify is the first check, but it hides
// -0, NaN versus null and undefined-valued keys, so `shape()` is used too.
import { afterAll, beforeAll, expect } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../../support/v1-oracle';
import { boardTags, filterOptions, matchesFilter, numQuery } from './subject';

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

/** The name of what was thrown, read without `instanceof`: v1 runs in a vm
 * context, a separate realm, so its TypeError is not an `Error` of this one. */
export function errorName(e: unknown): string {
  return e !== null && typeof e === 'object' && 'name' in e
    ? String((e as { name: unknown }).name)
    : typeof e;
}

/** What a call returned (as exact shape text and as JSON text) or the name of what it threw. */
export type Outcome = { ok: unknown; shape: string; json: string } | { threw: string };

export function outcome(run: () => unknown): Outcome {
  try {
    const value = run();
    return { ok: value, shape: shape(value), json: JSON.stringify(value) ?? 'undefined' };
  } catch (e) {
    return { threw: errorName(e) };
  }
}

/** The comparable part of an outcome: shape and JSON text, or the error name. */
export function comparable(o: Outcome): string {
  return 'threw' in o ? `threw ${o.threw}` : `${o.shape}\n${o.json}`;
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

// ---------------------------------------------------------------------------
// The v1 scene. v1's four functions take no arguments; they read module state:
//   matchesFilter  -> filterKeys
//   boardTags      -> state.cards
//   filterOptions  -> #filter-input value, filterKeys, state.cards
//   numQuery       -> #filter-input value, state.cards
// The same card objects go to both sides (v1's `state.cards` and the new
// function's argument), so results can be compared by identity as well.

export type Scene = {
  /** Cards as given, messy ones included: tests pass wrong types on purpose. */
  cards: readonly unknown[];
  keys: ReadonlySet<string>;
  input: string;
};

type InputLike = { value: string };

/** Puts the scene into v1: `state.cards`, `filterKeys` and the input's value. Returns the value the input really holds (the DOM may sanitise it); the new side is given that. */
export function installScene(v1: V1Oracle, scene: Scene): string {
  v1.set('state', { cards: scene.cards, links: [], frames: [], seq: 0 });
  v1.set('filterKeys', scene.keys);
  const input = v1.window.document.querySelector('#filter-input') as unknown as InputLike | null;
  if (!input) throw new Error('v1 has no #filter-input');
  input.value = scene.input;
  return input.value;
}

const call = (f: unknown, ...args: unknown[]): unknown =>
  (f as (...a: unknown[]) => unknown)(...args);

export type Pair = { want: Outcome; got: Outcome };

/** v1 and the new module on the same scene, one method per function. */
export function runBoth(v1: V1Oracle, scene: Scene) {
  const input = installScene(v1, scene);
  return {
    input,
    matchesFilter: (c: unknown): Pair => ({
      want: outcome(() => v1.fn.matchesFilter(c)),
      got: outcome(() => call(matchesFilter, c, scene.keys)),
    }),
    boardTags: (): Pair => ({
      want: outcome(() => v1.fn.boardTags()),
      got: outcome(() => call(boardTags, scene.cards)),
    }),
    filterOptions: (): Pair => ({
      want: outcome(() => v1.fn.filterOptions()),
      got: outcome(() => call(filterOptions, scene.cards, scene.keys, input)),
    }),
    numQuery: (): Pair => ({
      want: outcome(() => v1.fn.numQuery()),
      got: outcome(() => call(numQuery, input, scene.cards)),
    }),
  };
}

/** Fails unless the new module returned exactly what v1 returned (shape and JSON text), or threw an error of the same name. Returns the new module's value (undefined if it threw). */
export function expectSame(pair: Pair, label?: string): unknown {
  expect(comparable(pair.got), label).toBe(comparable(pair.want));
  return 'ok' in pair.got ? pair.got.ok : undefined;
}

// ---------------------------------------------------------------------------
// Builders for the hand-picked cases.

/** A tag as clean() stores it: id, prop, label, color. */
export const tag = (prop: string, label: unknown, color: unknown = '#123456'): unknown => ({
  id: 't',
  prop,
  label,
  color,
});

/** A card with the given tags (and extra keys, e.g. `num`, `marks`). */
export const card = (
  tags: unknown,
  extra: Record<string, unknown> = {},
): Record<string, unknown> => ({
  id: 'c' + String(extra.num ?? ''),
  x: 0,
  y: 0,
  title: '',
  desc: '',
  done: false,
  tags,
  ...extra,
});

export const keysOf = (...keys: string[]): ReadonlySet<string> => new Set(keys);

// ---------------------------------------------------------------------------
// Generator of messy boards.

/** Labels chosen to stress trim, case folding, accents and locale ordering. */
export const LABELS: readonly string[] = [
  'Goal',
  'goal',
  ' GOAL ',
  'Action',
  'Open question',
  'decision',
  'Risk',
  'Branch',
  'alpha',
  'Alpha',
  'ALPHA',
  'beta',
  'Beta',
  'zeta',
  'Zeta',
  'a',
  'A',
  'b',
  'B',
  'z',
  'Z',
  'é',
  'e\u0301',
  'E',
  'e',
  'f',
  'ä',
  'a\u0308',
  'ae',
  'ö',
  'o',
  'oz',
  'ß',
  'ss',
  'ç',
  'c',
  'd',
  'İstanbul',
  'istanbul',
  'ISTANBUL',
  'ǆ',
  'Ǆ',
  'dž',
  '10',
  '9',
  '2',
  '#5',
  '#5.',
  '5.2',
  'v1.0',
  'x y',
  'x  y',
  'x\ty',
  '日本',
  '漢字',
  'ひらがな',
  '😀',
  '😀 smile',
  'a-b',
  'a_b',
  'a b',
  'A B',
  '_',
  '-',
  '.',
  '',
  ' ',
  '   ',
  '\t',
  '\u00a0',
  '\ufeff',
  ' \u00a0 ',
  'tab\t',
  '\u00a0nbsp',
];

const COLORS: readonly unknown[] = [
  '#387dc9',
  '#50946e',
  '#cf5148',
  '#9a6bb4',
  '#cb9434',
  '#7d7a75',
  'red',
  '',
  undefined,
  null,
  3,
];

// `bad` is 0 for a board of well-formed cards (what clean() produces) and 1 for
// a board with wrong types sprinkled in. Most boards are well-formed, so the
// comparison reaches the normal paths often and the throwing paths sometimes.
function genTag(rng: Rng, bad: number): unknown {
  const roll = rng.next();
  const prop = roll < 0.35 ? 'type' : roll < 0.97 ? 'custom' : rng.pick(['other', 'Type', '', 'x']);
  const label = rng.chance(0.03 * bad)
    ? rng.pick([undefined, null, 5, ['a'], {}])
    : rng.pick(LABELS);
  return { id: 't' + rng.int(1000), prop, label, color: rng.pick(COLORS) };
}

function genMarks(rng: Rng, bad: number): unknown {
  if (rng.chance(0.3)) return undefined;
  if (rng.chance(0.08 * bad)) return rng.pick([null, 0, '', 'abc', {}, 7, { find: 1 }]);
  const n = rng.int(4);
  const marks: unknown[] = [];
  for (let i = 0; i < n; i++) {
    const pn = rng.chance(0.85) ? 1 + rng.int(4) : rng.pick([0, -1, '2', 1.5, NaN, undefined]);
    marks.push({ id: 'p' + i, n: pn, x: 0.5, y: 0.5, note: rng.chance(0.5) ? '' : 'note' });
  }
  return marks;
}

function genCard(rng: Rng, index: number, bad: number): Record<string, unknown> {
  const tags: unknown[] = [];
  const nTags = rng.int(5);
  for (let i = 0; i < nTags; i++) tags.push(genTag(rng, bad));
  const c: Record<string, unknown> = {
    id: 'c' + index,
    x: rng.int(500),
    y: rng.int(500),
    title: rng.chance(0.5) ? '' : 'Title ' + index,
    desc: '',
    done: false,
    tags: rng.chance(0.04 * bad) ? rng.pick([undefined, null, 'abc', {}, 3]) : tags,
  };
  const numRoll = rng.next();
  if (numRoll < 0.8) c.num = index + 1;
  else if (numRoll < 0.9)
    c.num = 1 + rng.int(6); // duplicates
  else if (numRoll < 0.94) c.num = 0;
  else c.num = rng.pick(['3', '03', null, undefined, NaN, -1, 2.5, 1e21, true]);
  const marks = genMarks(rng, bad);
  if (marks !== undefined) c.marks = marks;
  return c;
}

/** What a user (or a stale chip) could have in the filter box. */
function genInput(rng: Rng, cards: readonly unknown[]): string {
  const roll = rng.next();
  const num = (): number => {
    const c = cards[rng.int(Math.max(1, cards.length))] as { num?: unknown } | null | undefined;
    const n = c?.num;
    return typeof n === 'number' && Number.isFinite(n) ? n : rng.int(10);
  };
  if (roll < 0.1) return '';
  if (roll < 0.15) return rng.pick([' ', '  ', '\t', '\u00a0', ' \ufeff ']);
  if (roll < 0.35) return rng.pick(LABELS).slice(0, 1 + rng.int(4));
  if (roll < 0.45) return rng.pick(LABELS);
  if (roll < 0.6) return (rng.chance(0.7) ? '#' : '') + num();
  if (roll < 0.7) return '#' + String(num()).padStart(1 + rng.int(4), '0');
  if (roll < 0.85) return (rng.chance(0.6) ? '#' : '') + num() + '.' + rng.int(6);
  if (roll < 0.9) {
    // Aim at a real pin: a card that has marks, and one of its pin numbers.
    const withMarks = cards.filter((c) => Array.isArray((c as { marks?: unknown } | null)?.marks));
    const c = withMarks[rng.int(withMarks.length)] as
      { num?: unknown; marks: { n?: unknown }[] } | undefined;
    const m = c?.marks[rng.int(c.marks.length)];
    if (c && m) return `#${String(c.num)}.${String(m.n)}`;
  }
  return rng.pick([
    '#',
    '.',
    '#.',
    '#5.',
    '5.',
    '.5',
    '#5.2.3',
    '# 5',
    '#-1',
    '+5',
    '5e1',
    '#0x5',
    '#５',
    ' #3 ',
    '\t#3\t',
    ' 2.1 ',
    '##3',
    '#3 .1',
    '99999999999999999999',
    '9007199254740993',
    '#1.0',
    '#0',
    '0.0',
    '000',
    '#00.01',
    '1,5',
    '٣',
  ]);
}

/** One messy board: wrong types, duplicate and missing numbers, odd tags, stale or untrimmed filter keys, and a filter-box text. Same seed, same board. */
export function genScene(seed: number): Scene {
  const rng = makeRng(seed);
  const bad = rng.chance(0.3) ? 1 : 0;
  const n = rng.chance(0.08) ? 0 : 1 + rng.int(12);
  const cards: unknown[] = [];
  for (let i = 0; i < n; i++) cards.push(genCard(rng, i, bad));
  if (n > 0 && rng.chance(0.1 * bad)) {
    cards.splice(rng.int(n), 0, rng.pick([null, undefined, 5, 'x']));
  }

  const own: string[] = [];
  for (const c of cards) {
    const tags = (c as { tags?: unknown } | null | undefined)?.tags;
    if (!Array.isArray(tags)) continue;
    for (const t of tags) {
      const { prop, label } = (t ?? {}) as { prop?: unknown; label?: unknown };
      if (typeof label === 'string') own.push(`${String(prop)}:${label.trim().toLowerCase()}`);
    }
  }
  const keys = new Set<string>();
  const nKeys = rng.chance(0.25) ? 0 : 1 + rng.int(3);
  for (let i = 0; i < nKeys; i++) {
    const r = rng.next();
    if (r < 0.6 && own.length) keys.add(rng.pick(own));
    else if (r < 0.8) keys.add(rng.pick(['custom:', 'type:goal', 'custom:gone', 'type:', 'x:y']));
    else
      keys.add(
        rng.pick(['custom: goal', 'Custom:goal', 'custom:Goal ', 'custom:GOAL', ' custom:a']),
      );
  }
  let input = genInput(rng, cards);
  if (rng.chance(0.15)) {
    const pad = rng.pick([' ', '\t', String.fromCharCode(0xa0), ' \t ']);
    input = pad + input + rng.pick(['', pad]);
  }
  return { cards, keys, input };
}
