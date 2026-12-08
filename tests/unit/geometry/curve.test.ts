// curve against v1. The path text `d` is compared as text: the number
// formatting of the template literal (`0.30000000000000004`, `1e+21`, `-0`
// printed as `0`) is part of what v1 writes into the SVG.
import { describe, expect, it } from 'vitest';
import type { Anchor, Point } from '../../../src/schema/types';
import { curve } from './subject';
import { deepFreeze, expectSame, genNum, makeRng, shape, useV1, type Rng } from './helpers';

const v1 = useV1();

const anchor = (x: number, y: number, nx: number, ny: number): Anchor => ({ x, y, nx, ny });
const RIGHT = (x: number, y: number) => anchor(x, y, 1, 0);
const LEFT = (x: number, y: number) => anchor(x, y, -1, 0);

describe('curve', () => {
  it('draws a cubic between two facing anchors; the offset is capped at 140', () => {
    const got = curve(RIGHT(0, 0), { x: 400, y: 0 }, LEFT(400, 0));
    expect(got).toEqual({ d: 'M 0 0 C 140 0, 260 0, 400 0', mid: { x: 200, y: 0 } });
    expectSame(got, v1().fn.curve(RIGHT(0, 0), { x: 400, y: 0 }, LEFT(400, 0)));
  });

  it('without an end normal (nb = null) the second control point sits 30% of the way from the first to the end', () => {
    const got = curve(RIGHT(0, 0), { x: 400, y: 0 }, null);
    expect(got).toEqual({ d: 'M 0 0 C 140 0, 322 0, 400 0', mid: { x: 223.25, y: 0 } });
    expectSame(got, v1().fn.curve(RIGHT(0, 0), { x: 400, y: 0 }, null));
  });

  it('an undefined nb is treated like null (v1 only tests its truthiness)', () => {
    const pa = RIGHT(0, 0);
    const pb = { x: 400, y: 0 };
    expectSame(curve(pa, pb, undefined as unknown as null), v1().fn.curve(pa, pb, undefined));
    expectSame(curve(pa, pb, undefined as unknown as null), curve(pa, pb, null));
  });

  it('a zero normal still counts as an end anchor (an object is truthy)', () => {
    const pb = { x: 400, y: 0 };
    const zero = anchor(400, 0, 0, 0);
    expectSame(curve(RIGHT(0, 0), pb, zero), v1().fn.curve(RIGHT(0, 0), pb, zero));
    expect(curve(RIGHT(0, 0), pb, zero).d).toBe('M 0 0 C 140 0, 400 0, 400 0');
  });

  it('keeps the first key order: d, then mid { x, y }', () => {
    const got = curve(RIGHT(0, 0), { x: 5, y: 5 }, null);
    expect(Object.keys(got)).toEqual(['d', 'mid']);
    expect(Object.keys(got.mid)).toEqual(['x', 'y']);
  });

  describe('the control offset is 42% of the distance, clamped to [28, 140]', () => {
    // dist 50 -> 21 -> clamped up to 28
    it('lower clamp', () => {
      const got = curve(anchor(0, 0, 0, 1), { x: 30, y: 40 }, anchor(30, 40, 0, -1));
      expect(got.d).toBe('M 0 0 C 0 28, 30 12, 30 40');
      expect(got.mid).toEqual({ x: 15, y: 20 });
      expectSame(got, v1().fn.curve(anchor(0, 0, 0, 1), { x: 30, y: 40 }, anchor(30, 40, 0, -1)));
    });
    it('no distance at all still gets the minimum offset', () => {
      const got = curve(RIGHT(10, 10), { x: 10, y: 10 }, LEFT(10, 10));
      expect(got.d).toBe('M 10 10 C 38 10, -18 10, 10 10');
      expectSame(got, v1().fn.curve(RIGHT(10, 10), { x: 10, y: 10 }, LEFT(10, 10)));
    });
    it('the clamp edges and one step either side of them', () => {
      const lo = 28 / 0.42; // 66.666..., where 0.42 * dist crosses 28
      const hi = 140 / 0.42; // 333.333..., where it crosses 140
      for (const dist of [
        0,
        1,
        66,
        lo,
        lo - 1e-9,
        lo + 1e-9,
        67,
        100,
        200,
        333,
        hi,
        hi - 1e-9,
        hi + 1e-9,
        334,
        1000,
      ]) {
        const pa = RIGHT(0, 0);
        const pb = { x: dist, y: 0 };
        const nb = LEFT(dist, 0);
        expectSame(curve(pa, pb, nb), v1().fn.curve(pa, pb, nb), `dist ${dist}`);
        expectSame(curve(pa, pb, null), v1().fn.curve(pa, pb, null), `dist ${dist}, no nb`);
      }
    });
    it('mid-range offset (dist 100, off 42)', () => {
      const got = curve(RIGHT(0, 0), { x: 100, y: 0 }, LEFT(100, 0));
      expectSame(got, v1().fn.curve(RIGHT(0, 0), { x: 100, y: 0 }, LEFT(100, 0)));
      expect(got.d).toBe(`M 0 0 C ${100 * 0.42} 0, ${100 - 100 * 0.42} 0, 100 0`);
    });
  });

  describe('number formatting of the path text', () => {
    it('prints floating-point noise, exponents and -0 like a template literal', () => {
      const a = curve(anchor(0.1, 0.2, 0, 1), { x: 0.30000000000000004, y: 1e21 }, null);
      expect(a.d).toBe(
        'M 0.1 0.2 C 0.1 140.2, 0.24000000000000005 700000000000000000000, 0.30000000000000004 1e+21',
      );
      expectSame(
        a,
        v1().fn.curve(anchor(0.1, 0.2, 0, 1), { x: 0.30000000000000004, y: 1e21 }, null),
      );

      const b = curve(anchor(1e-7, -1e-7, 0, 1), { x: 1e21, y: 1e-7 }, null);
      expect(b.d).toBe(
        'M 1e-7 -1e-7 C 1e-7 139.9999999, 700000000000000000000 42.00000004, 1e+21 1e-7',
      );
      expectSame(b, v1().fn.curve(anchor(1e-7, -1e-7, 0, 1), { x: 1e21, y: 1e-7 }, null));

      // -0 prints as "0" in the text.
      const pa = anchor(-0, -0, 0, 0);
      const c = curve(pa, { x: -0, y: -0 }, null);
      expect(c.d).toBe('M 0 0 C 0 0, 0 0, 0 0');
      expectSame(c, v1().fn.curve(pa, { x: -0, y: -0 }, null));
      expectSame(
        curve(anchor(-0, 5, 0, 0), { x: -0, y: 5 }, LEFT(-0, 5)),
        v1().fn.curve(anchor(-0, 5, 0, 0), { x: -0, y: 5 }, LEFT(-0, 5)),
      );
    });

    it('prints NaN and Infinity as words', () => {
      const pa = RIGHT(NaN, 0);
      const pb = { x: Infinity, y: -Infinity };
      const got = curve(pa, pb, null);
      expect(got.d).toContain('NaN');
      expect(got.d).toContain('Infinity');
      expectSame(got, v1().fn.curve(pa, pb, null));
      expectSame(
        curve(RIGHT(0, 0), { x: Infinity, y: 0 }, LEFT(Infinity, 0)),
        v1().fn.curve(RIGHT(0, 0), { x: Infinity, y: 0 }, LEFT(Infinity, 0)),
      );
    });
  });

  it('does not change its arguments (frozen inputs work)', () => {
    const pa = deepFreeze(RIGHT(1, 2));
    const pb = deepFreeze({ x: 300, y: 200 });
    const nb = deepFreeze(LEFT(300, 200));
    const before = shape([pa, pb, nb]);
    expectSame(curve(pa, pb, nb), v1().fn.curve(pa, pb, nb));
    expectSame(curve(pa, pb, null), v1().fn.curve(pa, pb, null));
    expect(shape([pa, pb, nb])).toBe(before);
  });

  it('matches v1 on 600 generated curves, with and without an end anchor', () => {
    const r = makeRng(0xc0ffee);
    const normals: [number, number][] = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [0, 0],
      [0.6, 0.8],
      [NaN, 0],
    ];
    const genAnchor = (rng: Rng, p: Point): Anchor => {
      const [nx, ny] = rng.pick(normals);
      return { x: p.x, y: p.y, nx, ny };
    };
    let withNb = 0;
    for (let i = 0; i < 600; i++) {
      const p1 = { x: genNum(r), y: genNum(r) };
      // half of the ends are near the start so the clamps' middle range is used
      const p2 = r.chance(0.5)
        ? { x: genNum(r), y: genNum(r) }
        : { x: p1.x + r.int(700) - 350, y: p1.y + r.int(700) - 350 };
      const pa = genAnchor(r, p1);
      const roll = r.next();
      const nb = roll < 0.45 ? null : roll < 0.9 ? genAnchor(r, p2) : undefined;
      if (nb) withNb++;
      expectSame(curve(pa, p2, nb as Anchor | null), v1().fn.curve(pa, p2, nb), `case ${i}`);
    }
    expect(withNb).toBeGreaterThan(200);
  });
});
