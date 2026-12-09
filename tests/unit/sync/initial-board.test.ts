// pickInitialBoard(hash, last, boards) against v1's pickInitialBoard (line
// 2937), which reads location.hash, localStorage 'tether-last-board' and its
// `boards` Map. The test sets those three in v1, calls it, and gives the
// module the same values.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../../support/v1-oracle';
import { entry, makeRng, mapOf, type Entry } from './helpers';
import { LAST_KEY } from './rig';
import { pickInitialBoard } from './subject';

let v1: V1Oracle;
beforeAll(async () => {
  v1 = await loadV1Oracle();
});
afterAll(async () => {
  await v1.close();
});

type Pick = { v1: string | null; ours: string | null; hash: string };

/**
 * Puts `hash`, `last` and `boards` in v1 and asks both. `boards` is keyed as
 * given (a key may differ from its entry's id). The module gets the hash v1
 * reads back, as a browser may have encoded what was set.
 */
async function pick(
  hash: string,
  last: string | null,
  boards: ReadonlyMap<string, Entry>,
): Promise<Pick> {
  const win = v1.window;
  // v1 listens for hashchange and opens a board it knows: show it none.
  v1.set('boards', v1.toV1Realm(new Map()));
  win.location.hash = hash;
  await v1.advance(0);
  if (last === null) win.localStorage.removeItem(LAST_KEY);
  else win.localStorage.setItem(LAST_KEY, last);
  v1.set('boards', v1.toV1Realm(new Map(boards)));
  const seen = win.location.hash;
  const theirs = v1.fn.pickInitialBoard() as string | null;
  const lastRead = win.localStorage.getItem(LAST_KEY);
  return { v1: theirs, ours: pickInitialBoard(seen, lastRead, boards), hash: seen };
}

const A = entry('a', 'Alpha', 10);
const B = entry('b', 'Beta', 20);
const C = entry('c', 'Gamma', 30);
const three = mapOf([C, A, B]); // insertion order is not the sort order

describe('pickInitialBoard against v1', () => {
  it('takes the board named by the hash first', async () => {
    const r = await pick('#b-b', 'c', three);
    expect(r.v1).toBe('b');
    expect(r.ours).toBe('b');
  });

  it('a hash naming a missing board falls back to the last board', async () => {
    const r = await pick('#b-zzz', 'c', three);
    expect(r.v1).toBe('c');
    expect(r.ours).toBe('c');
  });

  it('a hash naming a missing board, and no last board: the oldest board', async () => {
    const r = await pick('#b-zzz', null, three);
    expect(r.v1).toBe('a');
    expect(r.ours).toBe('a');
  });

  it('a last board that is missing falls back to the oldest board', async () => {
    const r = await pick('', 'gone', three);
    expect(r.v1).toBe('a');
    expect(r.ours).toBe('a');
  });

  it('no hash, no last board: the oldest by createdAt, not the first inserted', async () => {
    const r = await pick('', null, three);
    expect(r.v1).toBe('a');
    expect(r.ours).toBe('a');
  });

  it('createdAt ties are broken by name, as in compareBoards', async () => {
    const tied = mapOf([entry('z', 'Zed', 5), entry('m', 'Mid', 5), entry('k', 'Kay', 5)]);
    const r = await pick('', null, tied);
    expect(r.v1).toBe('k');
    expect(r.ours).toBe('k');
  });

  it('no boards: null', async () => {
    for (const [hash, last] of [
      ['', null],
      ['#b-a', 'a'],
    ] as const) {
      const r = await pick(hash, last, new Map());
      expect(r.v1).toBeNull();
      expect(r.ours).toBeNull();
    }
  });

  it('an empty last-board value counts as none', async () => {
    const r = await pick('', '', three);
    expect(r.v1).toBe('a');
    expect(r.ours).toBe('a');
  });

  it('the hash wins over the last board even when both exist', async () => {
    const r = await pick('#b-a', 'b', three);
    expect(r.v1).toBe('a');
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
  ] as const)('hash %j', async (hash, expected) => {
    const r = await pick(hash, null, idsWithOddChars);
    expect(r.ours, `hash read back as ${r.hash}`).toBe(r.v1);
    // Only the hashes the pattern accepts name a board; the others give the
    // oldest board ('a-b_c').
    if (expected === 'x') expect(r.v1).toBe('a-b_c');
    else expect(r.v1).toBe(expected);
  });

  it('looks the id up as a key, but answers a fallback with the entry id', async () => {
    // Keys and entry ids agree in v1's data; if they did not, the hash and
    // last branches return the key and the fallback returns the entry's id.
    const odd = new Map([
      ['k1', entry('e1', 'One', 1)],
      ['k2', entry('e2', 'Two', 2)],
    ]);
    const byHash = await pick('#b-k2', null, odd);
    expect(byHash.v1).toBe('k2');
    expect(byHash.ours).toBe('k2');
    const byLast = await pick('', 'k2', odd);
    expect(byLast.v1).toBe('k2');
    expect(byLast.ours).toBe('k2');
    const byFirst = await pick('', null, odd);
    expect(byFirst.v1).toBe('e1');
    expect(byFirst.ours).toBe('e1');
    const byEntryId = await pick('#b-e2', null, odd);
    expect(byEntryId.v1).toBe('e1');
    expect(byEntryId.ours).toBe('e1');
  });

  it('an entry with an empty id comes back as the empty string', async () => {
    const r = await pick('', null, new Map([['', entry('', 'Blank', 0)]]));
    expect(r.v1).toBe('');
    expect(r.ours).toBe('');
  });

  it('300 generated cases', async () => {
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
      const r = await pick(hash, last, boards);
      expect(r.ours, `case ${i}: ${hash} / ${last} / ${[...boards.keys()]}`).toBe(r.v1);
      reached.add(
        r.v1 === null
          ? 'none'
          : r.hash === '#b-' + r.v1
            ? 'hash'
            : r.v1 === last
              ? 'last'
              : 'first',
      );
    }
    expect([...reached].sort()).toEqual(['first', 'hash', 'last', 'none']);
  });
});
