// Shared helpers for the filter tests: an exact text of a value, the scene the
// four functions are called with, and a seeded generator of messy boards (the
// generator and small utilities come from ../shared/common).
//
// `shape()` is for the checks inside a test (an input left alone):
// JSON.stringify hides -0, NaN versus null and undefined-valued keys, so the
// exact text is compared.
import { boardTags, filterOptions, matchesFilter, numQuery } from './subject';
import { type Rng, makeRng } from '../shared/common';
import { outcome, type Outcome, type Snapshotter } from '../shared/snapshot';
export { errorName, deepFreeze, type Rng, makeRng } from '../shared/common';
export { outcome, type Outcome } from '../shared/snapshot';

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

// ---------------------------------------------------------------------------
// The scene. v1's four functions took no arguments; they read module state:
//   matchesFilter  -> filterKeys
//   boardTags      -> state.cards
//   filterOptions  -> #filter-input value, filterKeys, state.cards
//   numQuery       -> #filter-input value, state.cards
// The module takes them as arguments, so a scene is those three things.

export type Scene = {
  /** Cards as given, messy ones included: tests pass wrong types on purpose. */
  cards: readonly unknown[];
  keys: ReadonlySet<string>;
  input: string;
};

const call = (f: unknown, ...args: unknown[]): unknown =>
  (f as (...a: unknown[]) => unknown)(...args);

/** The module's four functions on a scene, one method per function. Each answers with what it returned or the name of what it threw. */
export function runScene(scene: Scene) {
  return {
    matchesFilter: (c: unknown): Outcome => outcome(() => call(matchesFilter, c, scene.keys)),
    boardTags: (): Outcome => outcome(() => call(boardTags, scene.cards)),
    filterOptions: (): Outcome =>
      outcome(() => call(filterOptions, scene.cards, scene.keys, scene.input)),
    numQuery: (): Outcome => outcome(() => call(numQuery, scene.input, scene.cards)),
  };
}

/** Puts an answer into the test's snapshot; returns the value it holds (undefined if it threw). */
export function record(snap: Snapshotter, answer: Outcome, label?: string): unknown {
  snap.add(answer, label);
  return 'ok' in answer ? answer.ok : undefined;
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
