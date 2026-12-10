// Self-tests of the helpers every area shares. They moved here from the
// history and sync helper tests, case for case.
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { deepFreeze, errorName, makeRng } from './helpers';

describe('errorName', () => {
  it('reads an error name across realms (an oracle TypeError is not an Error here)', () => {
    const foreign = vm.runInNewContext('try { null.x } catch (e) { e }') as unknown;
    expect(foreign instanceof Error).toBe(false);
    expect(errorName(foreign)).toBe('TypeError');
    expect(errorName(vm.runInNewContext('new RangeError("r")'))).toBe('RangeError');
    expect(errorName('str')).toBe('string');
    expect(errorName(null)).toBe('object');
  });
});

describe('deepFreeze', () => {
  it('freezes nested values', () => {
    const v = deepFreeze({ a: [{ b: 1 }] });
    expect(Object.isFrozen(v.a[0])).toBe(true);
    const o = deepFreeze({ a: { b: [1, { c: 2 }] } });
    expect(Object.isFrozen(o.a.b[1])).toBe(true);
  });
});

describe('makeRng', () => {
  it('is deterministic and covers its range', () => {
    const a = makeRng(5);
    const b = makeRng(5);
    const seen = new Set<number>();
    for (let i = 0; i < 200; i++) {
      const x = a.int(10);
      expect(x).toBe(b.int(10));
      seen.add(x);
    }
    expect(seen.size).toBe(10);
    expect(makeRng(1).next()).not.toBe(makeRng(2).next());
  });

  it('the same seed gives the same sequence, and different seeds differ', () => {
    const a = makeRng(7);
    const b = makeRng(7);
    expect(Array.from({ length: 5 }, () => a.next())).toEqual(
      Array.from({ length: 5 }, () => b.next()),
    );
    expect(makeRng(8).next()).not.toBe(makeRng(7).next());
    const r = makeRng(3);
    for (let i = 0; i < 200; i++) {
      const x = r.range(2, 5);
      expect(x >= 2 && x <= 5).toBe(true);
    }
    expect(makeRng(1).shuffle([1, 2, 3, 4, 5, 6]).sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
