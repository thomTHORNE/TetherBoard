// pointNearEnd: where a link's jump buttons sit and which way they point.
import { describe, expect, it } from 'vitest';
import type { Anchor } from '../../../src/schema/types';
import { pointNearEnd } from '../../../src/geometry/curve';

const anchor = (x: number, y: number, nx: number, ny: number): Anchor => ({ x, y, nx, ny });

describe('pointNearEnd', () => {
  it('on a straight link, sits dist along the line from either end and points at the other', () => {
    const pa = anchor(0, 0, 1, 0),
      pb = anchor(400, 0, -1, 0);
    const a = pointNearEnd(pa, pb, 'a', 26);
    expect(a.y).toBeCloseTo(0);
    expect(a.x).toBeGreaterThanOrEqual(26);
    expect(a.x).toBeLessThan(34);
    expect(a.angle).toBeCloseTo(0);
    const b = pointNearEnd(pa, pb, 'b', 26);
    expect(b.x).toBeLessThanOrEqual(374);
    expect(b.x).toBeGreaterThan(366);
    expect(Math.abs(b.angle)).toBeCloseTo(Math.PI);
  });

  it('leaves along the end normal when the link bends', () => {
    // Out of the bottom of one card, into the left side of another.
    const pa = anchor(0, 0, 0, 1),
      pb = anchor(300, 300, -1, 0);
    const a = pointNearEnd(pa, pb, 'a', 20);
    expect(a.y).toBeGreaterThanOrEqual(20);
    expect(Math.abs(a.x)).toBeLessThan(4);
    expect(a.angle).toBeGreaterThan(Math.PI / 4);
    expect(a.angle).toBeLessThan((3 * Math.PI) / 4);
    const b = pointNearEnd(pa, pb, 'b', 20);
    expect(b.x).toBeLessThanOrEqual(280);
    expect(Math.abs(b.y - 300)).toBeLessThan(4);
    expect(Math.abs(b.angle)).toBeGreaterThan((3 * Math.PI) / 4);
  });

  it('a link shorter than dist gives its midpoint', () => {
    const pa = anchor(0, 0, 1, 0),
      pb = anchor(10, 0, -1, 0);
    const a = pointNearEnd(pa, pb, 'a', 50);
    expect(a.x).toBeCloseTo(5);
    expect(a.y).toBeCloseTo(0);
  });
});
