// pickInitialBoard(hash, last, boards): snapshots of what it answers for the
// hash, the 'tether-last-board' value and the list v1's pickInitialBoard (line
// 2937) reads from location.hash, localStorage and its `boards` Map.
import { describe, expect, it } from 'vitest';
import { useSnapshot } from '../shared/snapshot';
import { entry, makeRng, mapOf, type Entry } from './helpers';
import { hashAfterSet } from './rig';
import { pickInitialBoard } from './subject';

const snap = useSnapshot();

type Pick = { ours: string | null; hash: string };

/**
 * Asks the module for `hash`, `last` and `boards`. `boards` is keyed as given
 * (a key may differ from its entry's id). The module gets the hash a browser
 * reads back, as it may have encoded what was set.
 */
function pick(hash: string, last: string | null, boards: ReadonlyMap<string, Entry>): Pick {
  const seen = hashAfterSet(hash);
  const ours = pickInitialBoard(seen, last, boards);
  snap.add(ours, `${JSON.stringify(hash)} ${JSON.stringify(last)}`);
  return { ours, hash: seen };
}

const A = entry('a', 'Alpha', 10);
const B = entry('b', 'Beta', 20);
const C = entry('c', 'Gamma', 30);
const three = mapOf([C, A, B]); // insertion order is not the sort order

describe('pickInitialBoard', () => {
  it('takes the board named by the hash first', () => {
    const r = pick('#b-b', 'c', three);
    expect(r.ours).toBe('b');
  });

  it('a hash naming a missing board falls back to the last board', () => {
    const r = pick('#b-zzz', 'c', three);
    expect(r.ours).toBe('c');
  });

  it('a hash naming a missing board, and no last board: the oldest board', () => {
    const r = pick('#b-zzz', null, three);
    expect(r.ours).toBe('a');
  });

  it('a last board that is missing falls back to the oldest board', () => {
    const r = pick('', 'gone', three);
    expect(r.ours).toBe('a');
  });

  it('no hash, no last board: the oldest by createdAt, not the first inserted', () => {
    const r = pick('', null, three);
    expect(r.ours).toBe('a');
  });

  it('createdAt ties are broken by name, as in compareBoards', () => {
    const tied = mapOf([entry('z', 'Zed', 5), entry('m', 'Mid', 5), entry('k', 'Kay', 5)]);
    const r = pick('', null, tied);
    expect(r.ours).toBe('k');
  });

  it('no boards: null', () => {
    for (const [hash, last] of [
      ['', null],
      ['#b-a', 'a'],
    ] as const) {
      const r = pick(hash, last, new Map());
      expect(r.ours).toBeNull();
    }
  });

  it('an empty last-board value counts as none', () => {
    const r = pick('', '', three);
    expect(r.ours).toBe('a');
  });

  it('the hash wins over the last board even when both exist', () => {
    const r = pick('#b-a', 'b', three);
    expect(r.ours).toBe('a');
  });

  // The pattern is /^#b-([A-Za-z0-9_-]+)$/. Whatever the browser makes of the
  // text, v1 and the module read the same string.
  const idsWithOddChars = mapOf([
    entry('a-b_c', 'Dash', 1),
    entry('A1', 'Upper', 2),
    entry('a.b', 'Dot', 3),
    entry('é', 'Accent', 4),
    entry('a b', 'Space', 5),
    entry('a/b', 'Slash', 6),
    entry('x', 'Plain', 7),
  ]);
  it.each([
    ['#b-a-b_c', 'a-b_c'],
    ['#b-A1', 'A1'],
    ['#b-a1', 'x'],
    ['#b-', 'x'],
    ['#b', 'x'],
    ['#', 'x'],
    ['', 'x'],
    ['#B-A1', 'x'],
    ['#b-a.b', 'x'],
    ['#b-a/b', 'x'],
    ['#b-a b', 'x'],
    ['#b-a%20b', 'x'],
    ['#b-é', 'x'],
    ['#c-A1', 'x'],
    ['#b-A1&x', 'x'],
    ['#b-A1#', 'x'],
    ['#/b-A1', 'x'],
    ['#b--', 'x'],
  ] as const)('hash %j', (hash, expected) => {
    const r = pick(hash, null, idsWithOddChars);
    // Only the hashes the pattern accepts name a board; the others give the
    // oldest board ('a-b_c').
    if (expected === 'x') expect(r.ours, `hash read back as ${r.hash}`).toBe('a-b_c');
    else expect(r.ours, `hash read back as ${r.hash}`).toBe(expected);
  });

  it('looks the id up as a key, but answers a fallback with the entry id', () => {
    // Keys and entry ids agree in v1's data; if they did not, the hash and
    // last branches return the key and the fallback returns the entry's id.
    const odd = new Map([
      ['k1', entry('e1', 'One', 1)],
      ['k2', entry('e2', 'Two', 2)],
    ]);
    const byHash = pick('#b-k2', null, odd);
    expect(byHash.ours).toBe('k2');
    const byLast = pick('', 'k2', odd);
    expect(byLast.ours).toBe('k2');
    const byFirst = pick('', null, odd);
    expect(byFirst.ours).toBe('e1');
    const byEntryId = pick('#b-e2', null, odd);
    expect(byEntryId.ours).toBe('e1');
  });

  it('an entry with an empty id comes back as the empty string', () => {
    const r = pick('', null, new Map([['', entry('', 'Blank', 0)]]));
    expect(r.ours).toBe('');
  });

  it('300 generated cases', () => {
    const rng = makeRng(0x5eed20);
    const ids = ['a', 'b', 'c', 'd', 'a-b', 'A', '1', 'x_y'];
    const hashes = (): string => {
      const id = rng.pick([...ids, 'zz', 'a b', 'é', '']);
      return rng.pick(['#b-' + id, '#b-' + id, '#' + id, '#b-' + id + '/', '', '#B-' + id]);
    };
    const reached = new Set<string>();
    for (let i = 0; i < 300; i++) {
      const n = rng.range(0, 5);
      const list: Entry[] = rng
        .shuffle(ids)
        .slice(0, n)
        .map((id) =>
          entry(id, rng.pick(['A', 'B', 'a', '', 'Same']), rng.pick([0, 1, 1, 2, NaN, 5])),
        );
      const boards = mapOf(list);
      const last = rng.chance(0.3) ? null : rng.chance(0.2) ? '' : rng.pick([...ids, 'gone']);
      const hash = hashes();
      const r = pick(hash, last, boards);
      reached.add(
        r.ours === null
          ? 'none'
          : r.hash === '#b-' + r.ours
            ? 'hash'
            : r.ours === last
              ? 'last'
              : 'first',
      );
    }
    expect([...reached].sort()).toEqual(['first', 'hash', 'last', 'none']);
  });
});
