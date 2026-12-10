// Self-tests of the comparison helpers, the scene (v1's layout state as plain
// data) and the generators: the comparisons must be able to fail, and the
// scene must measure as v1's rectOf and pinRect did.
import { describe, expect, it } from 'vitest';
import {
  expectSame,
  genNum,
  genRect,
  genScene,
  genSize,
  makeRng,
  measure,
  outcome,
  shape,
  type Scene,
} from './helpers';

describe('shape and expectSame', () => {
  it('tell -0 from 0, NaN from null, and notice key order and undefined keys', () => {
    expect(shape(-0)).not.toBe(shape(0));
    expect(shape(NaN)).not.toBe(shape(null));
    expect(shape({ a: 1, b: 2 })).not.toBe(shape({ b: 2, a: 1 }));
    expect(shape({ a: 1, b: undefined })).not.toBe(shape({ a: 1 }));
    expect(shape([1, , 3])).not.toBe(shape([1, undefined, 3]));
    expect(() => expectSame({ x: -0 }, { x: 0 })).toThrow();
    expect(() => expectSame({ x: NaN }, { x: null })).toThrow();
    expect(() => expectSame({ a: 1, b: 2 }, { b: 2, a: 1 })).toThrow();
    expect(() => expectSame({ x: 1 }, { x: 1 })).not.toThrow();
  });

  it('compare path text exactly (a different number format fails)', () => {
    expect(() => expectSame({ d: 'M 0.1 0' }, { d: 'M 0.10 0' })).toThrow();
  });
});

describe('the scene', () => {
  const scene: Scene = {
    cards: [
      { id: 'a', x: 10, y: 20 },
      { id: 'b', x: 0, y: 0, w: 300 },
      {
        id: 'i',
        x: 100,
        y: 200,
        marks: [
          { id: 'p1', x: 0.5, y: 0.25 },
          { id: 'p2', x: 0.1, y: 0.2, w: 0.5, h: 0.5 },
          { id: 'p3', x: 0, y: 0, w: 0.5 },
        ],
      },
      { id: 'h', x: 0, y: 0, marks: [{ id: 'p1', x: 0, y: 0 }] },
    ],
    els: new Map([
      ['i', { width: 300.5, height: 200.25, box: { left: 10, top: 20, width: 280, height: 160 } }],
      ['h', { width: 1, height: 1, box: { left: 0, top: 0, width: 1, height: 1, hidden: true } }],
    ]),
    frames: [],
  };

  it('measures like v1 did (no element: width field or 264 by 90; an element: its size)', () => {
    const { rectOf } = measure(scene);
    expect(rectOf('a')).toEqual({ x: 10, y: 20, w: 264, h: 90 });
    expect(rectOf('b')).toEqual({ x: 0, y: 0, w: 300, h: 90 });
    expect(rectOf('i')).toEqual({ x: 100, y: 200, w: 300.5, h: 200.25 });
    expect(outcome(() => rectOf('nobody'))).toEqual({ threw: 'TypeError' });
  });

  it('measures dots, boxes and a missing pin box like v1 did', () => {
    const { pinRect } = measure(scene);
    // box at (100 + 10, 200 + 20), 280 x 160
    expect(pinRect('i', 'p1')).toEqual({ x: 110 + 140, y: 220 + 40, w: 0, h: 0, box: false });
    expect(pinRect('i', 'p2')).toEqual({ x: 110 + 28, y: 220 + 32, w: 140, h: 80, box: true });
    // a box pin without a height: NaN height
    expect(pinRect('i', 'p3')?.h).toBeNaN();
    // hidden box, no element, no such pin, no such card: null
    expect(pinRect('h', 'p1')).toBeNull();
    expect(pinRect('a', 'p1')).toBeNull();
    expect(pinRect('i', 'p9')).toBeNull();
    expect(pinRect('ghost', 'p1')).toBeNull();
  });

  it('measures each scene on its own: elements and frames do not carry over', () => {
    measure(scene);
    const other = measure({ cards: [{ id: 'i', x: 1, y: 2 }], els: new Map(), frames: [] });
    expect(other.rectOf('i')).toEqual({ x: 1, y: 2, w: 264, h: 90 });
    expect(other.pinRect('i', 'p1')).toBeNull();
    expect(other.hasCard('i')).toBe(true);
    expect(other.hasCard('a')).toBe(false);
  });
});

describe('the generators', () => {
  it('reach negative, zero, fractional, huge, -0 and non-finite values', () => {
    const r = makeRng(7);
    const sizes = Array.from({ length: 800 }, () => genSize(r));
    const nums = Array.from({ length: 800 }, () => genNum(r));
    expect(sizes.some((s) => s === 0)).toBe(true);
    expect(sizes.some((s) => s < 0)).toBe(true);
    expect(sizes.some((s) => Number.isFinite(s) && !Number.isInteger(s))).toBe(true);
    expect(sizes.some((s) => Math.abs(s) >= 1e15 && Number.isFinite(s))).toBe(true);
    expect(nums.some((n) => Object.is(n, -0))).toBe(true);
    expect(nums.some((n) => Number.isNaN(n))).toBe(true);
    expect(nums.some((n) => n === Infinity || n === -Infinity)).toBe(true);
    expect(nums.some((n) => n < 0)).toBe(true);
  });

  it('are repeatable from a seed and differ between seeds', () => {
    const a = Array.from(
      { length: 20 },
      (
        (r) => () =>
          genRect(r)
      )(makeRng(42)),
    );
    const b = Array.from(
      { length: 20 },
      (
        (r) => () =>
          genRect(r)
      )(makeRng(42)),
    );
    const c = Array.from(
      { length: 20 },
      (
        (r) => () =>
          genRect(r)
      )(makeRng(43)),
    );
    expect(shape(a)).toBe(shape(b));
    expect(shape(a)).not.toBe(shape(c));
  });

  it('scenes include image boxes, hidden boxes, dots, boxes, frames and duplicate ids', () => {
    const r = makeRng(99);
    let box = 0;
    let hidden = 0;
    let dot = 0;
    let boxPin = 0;
    let frames = 0;
    let dup = 0;
    for (let i = 0; i < 300; i++) {
      const s = genScene(r);
      for (const el of s.els.values()) {
        if (el.box) box++;
        if (el.box?.hidden) hidden++;
      }
      for (const c of s.cards)
        for (const m of c.marks ?? []) {
          if (m.w) boxPin++;
          else dot++;
        }
      frames += s.frames.length;
      if (new Set(s.cards.map((c) => c.id)).size < s.cards.length) dup++;
    }
    for (const n of [box, hidden, dot, boxPin, frames, dup]) expect(n).toBeGreaterThan(10);
  });
});
