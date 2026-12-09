// Self-tests of the helpers the sync tests stand on: if shape() or outcome()
// were loose, every differential test would pass too easily.
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { comparable, deepFreeze, errorName, makeRng, outcome, shape } from './helpers';
import { makeStubDb, snap } from './rig';

describe('shape', () => {
  it('tells apart what toEqual does not', () => {
    expect(shape(-0)).not.toBe(shape(0));
    expect(shape(NaN)).toBe('NaN');
    expect(shape([undefined])).not.toBe(shape([]));
    expect(shape({ a: undefined })).not.toBe(shape({}));
    expect(shape({ a: 1, b: 2 })).not.toBe(shape({ b: 2, a: 1 }));
    expect(shape('1')).not.toBe(shape(1));
    expect(shape(null)).not.toBe(shape(undefined));
    expect(shape([, 1])).not.toBe(shape([undefined, 1]));
  });

  it('writes a Map as its entries in insertion order', () => {
    const a = new Map([
      ['x', 1],
      ['y', 2],
    ]);
    const b = new Map([
      ['y', 2],
      ['x', 1],
    ]);
    expect(shape(a)).not.toBe(shape(b));
    expect(shape(a)).toBe(shape(new Map(a)));
  });

  it('reads values from another realm the same way', () => {
    const foreign = vm.runInNewContext(
      `({ list: [1, 'a', null], map: new Map([['k', { v: -0 }]]), n: NaN })`,
    );
    const local = { list: [1, 'a', null], map: new Map([['k', { v: -0 }]]), n: NaN };
    expect(shape(foreign)).toBe(shape(local));
  });
});

describe('outcome', () => {
  it('names an error from another realm, which instanceof cannot', () => {
    const foreign = outcome(() => vm.runInNewContext('null.x'));
    expect(foreign).toEqual({ threw: 'TypeError' });
    expect(errorName(vm.runInNewContext('new RangeError("r")'))).toBe('RangeError');
    expect(comparable(foreign)).toBe(comparable(outcome(() => (null as unknown as { x: 1 }).x)));
  });

  it('keeps a returned value apart from a thrown one', () => {
    expect(comparable(outcome(() => 5))).toBe('ok 5');
    expect(comparable(outcome(() => 'threw TypeError'))).not.toBe(
      comparable(outcome(() => (null as unknown as { x: 1 }).x)),
    );
    expect(
      outcome(() => {
        throw 'plain';
      }),
    ).toEqual({ threw: 'string' });
  });
});

describe('deepFreeze, makeRng, snap and the stub database', () => {
  it('freezes deeply', () => {
    const o = deepFreeze({ a: { b: [1, { c: 2 }] } });
    expect(Object.isFrozen(o.a.b[1])).toBe(true);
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

  it('snap sets `empty` from the docs unless told otherwise', () => {
    expect(snap([]).empty).toBe(true);
    expect(snap([{ id: 'a', data: 1 }]).empty).toBe(false);
    expect(snap([{ id: 'a', data: 1 }], { empty: true }).empty).toBe(true);
    expect(snap([]).fromCache).toBe(false);
    expect(snap([]).hasPendingWrites).toBe(false);
  });

  it('the stub delivers the snapshot shape v1 reads', () => {
    const stub = makeStubDb();
    let got: unknown;
    (
      stub.db as {
        collection(p: string): { onSnapshot(n: (s: unknown) => void, e: () => void): void };
      }
    )
      .collection('boards')
      .onSnapshot(
        (s) => {
          got = s;
        },
        () => {},
      );
    stub.deliver(snap([{ id: 'a', data: { name: 'A' } }], { fromCache: true }));
    const s = got as {
      metadata: { fromCache: boolean; hasPendingWrites: boolean };
      empty: boolean;
      docs: { id: string; data(): unknown }[];
    };
    expect(s.metadata).toEqual({ fromCache: true, hasPendingWrites: false });
    expect(s.empty).toBe(false);
    expect(s.docs[0]?.id).toBe('a');
    expect(s.docs[0]?.data()).toEqual({ name: 'A' });
  });
});
