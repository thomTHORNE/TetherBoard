// Generators of messy snapshot docs and local stores. Seeded, so a failing
// case reproduces. Nothing here imports the module under test.
import { card, type Rng } from './helpers';

/** Board ids, a few of them numeric-looking (they sort first in an object's
 * keys) or named like Object.prototype members. */
export const IDS: readonly string[] = ['a', 'b', 'c', 'd', 'e', 'f', '1', '2', '10', 'toString'];

/** Board names: blank, padded, long, wrong types, and duplicates (name ties). */
export const NAMES: readonly unknown[] = [
  'Alpha',
  'Beta',
  'alpha',
  '  Gamma  ',
  'Same',
  'Same',
  'B',
  'b',
  'Ünï',
  '',
  '   ',
  undefined,
  null,
  7,
  0,
  true,
  ['x'],
  { n: 1 },
  'x'.repeat(90),
];

/** createdAt values: ties, strings, junk. */
export const CREATED: readonly unknown[] = [
  0,
  1,
  2,
  2,
  3,
  5,
  '5',
  '',
  'abc',
  null,
  undefined,
  true,
  false,
  [],
  [4],
  1.5,
  -3,
  1e15,
  'Infinity',
];

/** What db's data() can return: mostly a board body, sometimes nothing or
 * not an object. Bodies are plain data (JSON-like) except for the odd NaN. */
export function genData(rng: Rng): unknown {
  const r = rng.next();
  if (r < 0.04) return rng.pick([null, undefined, 0, '', false]);
  if (r < 0.08) return rng.pick([5, 'str', true, [], [1, 2]]);
  const o: Record<string, unknown> = {};
  if (!rng.chance(0.08)) o.name = rng.pick(NAMES);
  if (!rng.chance(0.1)) o.createdAt = rng.pick(CREATED);
  const n = rng.pick([0, 0, 1, 1, 2, 3]);
  const cards: unknown[] = [];
  for (let i = 0; i < n; i++) {
    const c: Record<string, unknown> = card(`c${i}`, rng.range(0, 400), rng.range(0, 300), {
      title: rng.pick(['A', 'B', 'Idea', '']),
    });
    // An image card without a number: clean() writes `num` at another place
    // the second time, so the body is not stable as text (bug 8).
    if (rng.chance(0.15)) {
      delete c.num;
      c.image = { asset: 'asset-' + i, w: 100, h: 80 };
    }
    cards.push(c);
  }
  o.cards = cards;
  if (rng.chance(0.5)) o.seq = rng.range(0, 5);
  if (rng.chance(0.2)) o.frames = [];
  if (rng.chance(0.2)) o.links = [];
  if (rng.chance(0.1)) o.extra = rng.pick([1, 'x', null, [1]]);
  return o;
}

/** A body that survives JSON (for localStorage and for the 'JSON' db). */
export function genJsonData(rng: Rng): unknown {
  const d = genData(rng);
  if (d === undefined) return null;
  return JSON.parse(JSON.stringify(d));
}

/** A raw tether-boards-v2 value, or what lsGet could return in its place. */
export function genLocalRaw(rng: Rng): string | null {
  const r = rng.next();
  if (r < 0.06) return null;
  if (r < 0.12) return rng.pick(['', 'null', 'not json', '{', '[]', '5', '"x"', 'true', 'false']);
  if (r < 0.2)
    return JSON.stringify(rng.pick([{}, { boards: 5 }, { boards: 'x' }, { boards: true }]));
  // `{boards: <X>}`. null (bug 9: v1 throws) and arrays are accepted by v1's check.
  const shapeKind = rng.next();
  let boards: unknown;
  if (shapeKind < 0.04) boards = null;
  else if (shapeKind < 0.1) boards = [];
  else if (shapeKind < 0.14) boards = [genJsonData(rng), null];
  else {
    const ids = rng.shuffle(IDS).slice(0, rng.range(0, 4));
    const obj: Record<string, unknown> = {};
    for (const id of ids) {
      obj[id] = rng.chance(0.1)
        ? rng.pick([null, 0, '', false, 5, 'str', true, []])
        : genJsonData(rng);
    }
    boards = obj;
  }
  const store: Record<string, unknown> = { boards };
  if (rng.chance(0.15)) store.other = rng.pick([1, 'x', { a: 1 }]);
  return JSON.stringify(store);
}

/** A raw tether-board-v1 value (the old single-board format). */
export function genLegacyRaw(rng: Rng): string | null {
  const r = rng.next();
  if (r < 0.35) return null;
  if (r < 0.45) return rng.pick(['', 'null', 'oops', '[]', '5', '"x"', '{}']);
  const old: Record<string, unknown> = {};
  const kind = rng.next();
  if (kind < 0.12) old.cards = rng.pick(['x', 5, null, {}, true]);
  else if (kind < 0.3) old.cards = [];
  else {
    const n = rng.range(1, 3);
    old.cards = Array.from({ length: n }, (_, i) =>
      rng.chance(0.2) ? rng.pick([null, 5, 'x', {}]) : card(`l${i}`, rng.range(0, 300), 10),
    );
  }
  if (rng.chance(0.5)) old.seq = rng.range(0, 4);
  if (rng.chance(0.3)) old.links = [];
  if (rng.chance(0.3)) old.name = 'Old name';
  if (rng.chance(0.2)) old.createdAt = 99;
  return JSON.stringify(old);
}
