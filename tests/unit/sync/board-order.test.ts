// compareBoards against v1's sortedBoards (line 777): the comparator inside
// `[...boards.values()].sort(...)`. The test lets v1 sort, and also catches the
// comparator v1 passes to Array.prototype.sort, so the raw numbers can be
// compared as well as the order.
import vm from 'node:vm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadV1Oracle, type V1Oracle } from '../../support/v1-oracle';
import { entry, makeRng, mapOf, type Entry } from './helpers';
import { compareBoards } from './subject';

let v1: V1Oracle;
beforeAll(async () => {
  v1 = await loadV1Oracle();
});
afterAll(async () => {
  await v1.close();
});

type Probe = { arm(): void; disarm(): void; cmp(): (a: Entry, b: Entry) => number };
let probe: Probe;
beforeAll(() => {
  // Inside v1's realm, so it sees the Array.prototype v1's array literal has.
  probe = vm.runInContext(
    `(() => {
      const original = Array.prototype.sort;
      let last = null;
      return {
        arm() { Array.prototype.sort = function (c) { last = c; return original.call(this, c); }; },
        disarm() { Array.prototype.sort = original; },
        cmp() { return last; },
      };
    })()`,
    v1.window as unknown as vm.Context,
  ) as Probe;
});

/** v1's order of `entries` and the comparator it used. */
function v1Sort(entries: readonly Entry[]): {
  ids: string[];
  cmp: (a: Entry, b: Entry) => number;
} {
  v1.set('boards', v1.toV1Realm(mapOf(entries)));
  probe.arm();
  let sorted: Entry[];
  try {
    sorted = v1.fn.sortedBoards() as Entry[];
  } finally {
    probe.disarm();
  }
  return { ids: sorted.map((e) => e.id), cmp: probe.cmp() };
}

const ours = (entries: readonly Entry[]): string[] =>
  [...mapOf(entries).values()].sort(compareBoards).map((e) => e.id);

/** Both comparators give the same number (Object.is) for every ordered pair. */
function expectSameNumbers(entries: readonly Entry[], label: string): void {
  const { cmp } = v1Sort(entries);
  for (const a of entries)
    for (const b of entries)
      expect(
        Object.is(compareBoards(a, b), cmp(a, b)),
        `${label}: ${a.id}(${a.createdAt},${a.name}) vs ${b.id}(${b.createdAt},${b.name}): ${compareBoards(a, b)} / ${cmp(a, b)}`,
      ).toBe(true);
}

describe('compareBoards against v1 sortedBoards', () => {
  it('orders by createdAt first, oldest first', () => {
    const list = [entry('c', 'A', 30), entry('a', 'Z', 10), entry('b', 'M', 20)];
    expect(v1Sort(list).ids).toEqual(['a', 'b', 'c']);
    expect(ours(list)).toEqual(['a', 'b', 'c']);
    const [c, a] = list as [Entry, Entry, Entry];
    expect(compareBoards(c, a)).toBeGreaterThan(0);
    expect(compareBoards(a, c)).toBeLessThan(0);
    expectSameNumbers(list, 'createdAt');
  });

  it('breaks createdAt ties by name.localeCompare', () => {
    const list = [entry('z', 'Zed', 5), entry('a', 'Alpha', 5), entry('m', 'Mid', 5)];
    expect(v1Sort(list).ids).toEqual(['a', 'm', 'z']);
    expect(ours(list)).toEqual(['a', 'm', 'z']);
    expectSameNumbers(list, 'name ties');
  });

  it('name ties use locale order, not code unit order', () => {
    // 'a' < 'B' by locale, but 'B' < 'a' by code unit; 'é' sorts next to 'e'.
    const list = [
      entry('B', 'B', 1),
      entry('a', 'a', 1),
      entry('e2', 'é', 1),
      entry('e1', 'e', 1),
      entry('f', 'f', 1),
      entry('A', 'A', 1),
    ];
    expect(ours(list)).toEqual(v1Sort(list).ids);
    expect(ours(list)).not.toEqual(
      [...list].sort((x, y) => (x.name < y.name ? -1 : 1)).map((e) => e.id),
    );
    expectSameNumbers(list, 'locale');
  });

  it('is not numeric-aware: "10" sorts before "9"', () => {
    const list = [entry('n9', '9', 1), entry('n10', '10', 1), entry('n2', '2', 1)];
    expect(v1Sort(list).ids).toEqual(['n10', 'n2', 'n9']);
    expect(ours(list)).toEqual(['n10', 'n2', 'n9']);
  });

  it('boards equal in createdAt and name compare as 0 and keep their list order', () => {
    const list = [entry('x', 'Same', 7), entry('y', 'Same', 7), entry('w', 'Same', 7)];
    expect(compareBoards(list[0] as Entry, list[1] as Entry)).toBe(0);
    expect(v1Sort(list).ids).toEqual(['x', 'y', 'w']);
    expect(ours(list)).toEqual(['x', 'y', 'w']);
    const reversed = [...list].reverse();
    expect(v1Sort(reversed).ids).toEqual(['w', 'y', 'x']);
    expect(ours(reversed)).toEqual(['w', 'y', 'x']);
  });

  it('empty names, empty and one-board lists', () => {
    expect(ours([])).toEqual([]);
    expect(v1Sort([]).ids).toEqual([]);
    const one = [entry('only', '', 0)];
    expect(ours(one)).toEqual(['only']);
    const two = [entry('b', '', 1), entry('a', 'a', 1)];
    expect(v1Sort(two).ids).toEqual(['b', 'a']);
    expect(ours(two)).toEqual(['b', 'a']);
    expectSameNumbers(two, 'empty name');
  });

  it('returns the createdAt difference itself, not just its sign', () => {
    const a = entry('a', 'A', 50);
    const b = entry('b', 'B', 8);
    expect(compareBoards(a, b)).toBe(42);
    expect(compareBoards(b, a)).toBe(-42);
    expectSameNumbers([a, b], 'difference');
  });

  it('unusual createdAt values fall through to the name where the difference is 0 or NaN', () => {
    const odd = [
      entry('nan', 'N', NaN),
      entry('inf1', 'I1', Infinity),
      entry('inf2', 'I2', Infinity),
      entry('ninf', 'NI', -Infinity),
      entry('zero', 'Z', 0),
      entry('negzero', 'NZ', -0),
      entry('neg', 'Neg', -5),
      entry('frac', 'F', 0.5),
      entry('big', 'Big', 1e300),
      entry('huge', 'Huge', Number.MAX_VALUE),
    ];
    expectSameNumbers(odd, 'odd createdAt');
    expect(ours(odd)).toEqual(v1Sort(odd).ids);
    // NaN - n is NaN, which is falsy, so the name decides.
    expect(compareBoards(entry('p', 'a', NaN), entry('q', 'b', 3))).toBeLessThan(0);
    expect(compareBoards(entry('p', 'b', NaN), entry('q', 'a', 3))).toBeGreaterThan(0);
    // -0 and 0 differ by 0.
    expect(compareBoards(entry('p', 'b', -0), entry('q', 'a', 0))).toBeGreaterThan(0);
  });

  it('300 generated lists: same order, same numbers', () => {
    const rng = makeRng(0x5eed10);
    const created = [0, 1, 1, 2, 5, 5, 100, -3, 1.5, NaN, Infinity, -0];
    const names = ['a', 'A', 'b', 'B', 'a', '', ' x', 'é', 'e', 'Z', '10', '9', 'Same', 'Same'];
    for (let i = 0; i < 300; i++) {
      const n = rng.range(0, 8);
      const list = Array.from({ length: n }, (_, k) =>
        entry(`id${k}`, rng.pick(names), rng.pick(created)),
      );
      const shuffled = rng.shuffle(list);
      expect(ours(shuffled), `list ${i}`).toEqual(v1Sort(shuffled).ids);
      expectSameNumbers(shuffled, `list ${i}`);
    }
  });
});
