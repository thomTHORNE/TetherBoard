// Self-tests of the helpers the sync tests stand on: if shape() were loose,
// the checks that use it would pass too easily.
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import { shape } from './helpers';
import { snapOf } from './rig';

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

describe('snapOf', () => {
  it('snap sets `empty` from the docs unless told otherwise', () => {
    expect(snapOf([]).empty).toBe(true);
    expect(snapOf([{ id: 'a', data: 1 }]).empty).toBe(false);
    expect(snapOf([{ id: 'a', data: 1 }], { empty: true }).empty).toBe(true);
    expect(snapOf([]).fromCache).toBe(false);
    expect(snapOf([]).hasPendingWrites).toBe(false);
  });
});
