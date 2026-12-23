// The Scanner's maths (docs/proposals/scanner.md section 4): travel, heatmaps, jumps.
import { describe, expect, it } from 'vitest';
import {
  crossed,
  curveOf,
  heatScale,
  itemAt,
  litWeight,
  type ScanItem,
} from '../../../src/scanner/heat';
import { itemNear, nextItem } from '../../../src/scanner/jump';
import { boundsOf, clampPoint, glide, speedUp } from '../../../src/scanner/travel';

const item = (id: string, x: number, y: number, n = 1): ScanItem => ({
  id,
  x,
  y,
  w: 264,
  h: 84,
  n,
});
// Two cards sharing no row or column: the case where plain heatmaps mislead.
const A = item('a', 0, 0);
const B = item('b', 1000, 600);
const board = [A, B, item('c', 400, 20), item('d', 420, 900)];

describe('travel', () => {
  it('slow moves are exact and fast ones travel up to 4.5 times as far', () => {
    expect(speedUp(2, 16)).toBe(1);
    expect(speedUp(1, 0)).toBe(1);
    expect(speedUp(500, 16)).toBe(4.5);
    expect(speedUp(24.8, 16)).toBeCloseTo(2.75, 5);
    // A long pause is held at 40 ms, so the first move after it isn't slowed to nothing.
    expect(speedUp(80, 5000)).toBe(speedUp(80, 40));
  });

  it('keeps the crosshair within 200 px of the cards', () => {
    const b = boundsOf(board)!;
    expect(b).toEqual({ x: [0, 1264], y: [0, 984] });
    expect(clampPoint({ x: -900, y: 5000 }, b)).toEqual({ x: -200, y: 1184 });
    expect(clampPoint({ x: 10, y: 20 }, b)).toEqual({ x: 10, y: 20 });
    expect(boundsOf([])).toBeNull();
  });

  it('glides towards the target without passing it', () => {
    const from = { x: 0, y: 100 },
      to = { x: 100, y: 0 };
    const p = glide(from, to, 0.1);
    expect(p.x).toBeCloseTo(63.2, 1);
    expect(p.y).toBeCloseTo(36.8, 1);
    expect(glide(from, to, 0)).toEqual(from);
    expect(glide(from, to, 60).x).toBeCloseTo(100, 5);
  });
});

describe('heatmaps', () => {
  it('fit the whole board on the shorter side of the mark', () => {
    expect(heatScale([0, 1264], 640, 1240)).toBeCloseTo((600 - 14) / 1664, 10);
    // Too small a window still gives a usable scale.
    expect(heatScale([0, 1264], 5, 8)).toBeGreaterThan(0);
  });

  it('the solid edge is under the mark exactly when a card is under the crosshair', () => {
    const touches = (axis: 'x' | 'y', p: { x: number; y: number }): boolean =>
      crossed(board, axis, p).some(([a, b]) => p[axis] >= a && p[axis] <= b);
    let hits = 0,
      misled = 0;
    for (let x = -200; x <= 1400; x += 13)
      for (let y = -200; y <= 1100; y += 11) {
        const p = { x, y };
        const on = !!itemAt(board, p);
        expect([touches('x', p), touches('y', p)]).toEqual([on, on]);
        if (on) hits++;
        // Both plain heatmaps would show a card here.
        else if (
          board.some((r) => x >= r.x && x <= r.x + r.w) &&
          board.some((r) => y >= r.y && y <= r.y + r.h)
        )
          misled++;
      }
    expect(hits).toBeGreaterThan(100);
    expect(misled).toBeGreaterThan(100);
  });

  it('light the cards near the line, fully on it', () => {
    const p = { x: 5000, y: 42 };
    expect(litWeight(A, 'x', p, 250)).toBe(1);
    expect(litWeight(B, 'x', p, 250)).toBeLessThan(0.001);
    expect(litWeight(A, 'x', { x: 0, y: 209 }, 250)).toBeCloseTo(Math.exp(-0.75), 10);
  });

  it('are higher where more cards are, and a tile counts as the cards it holds', () => {
    const top = (items: ScanItem[]): number =>
      Math.max(...curveOf(items, 'x', [0, 1264], 0.4).heights);
    const one = top([A]);
    expect(one).toBeCloseTo(25 * (1 - Math.exp(-0.4)), 4);
    expect(top([A, item('e', 0, 300)])).toBeGreaterThan(one);
    expect(top([item('t', 0, 0, 5)])).toBeCloseTo(25 * (1 - Math.exp(-2)), 4);
    expect(Math.max(...curveOf([], 'x', [0, 1264], 0.4).heights)).toBe(0);
  });

  it('put a card’s curve at its place, soft at the edges, from both ends of the board', () => {
    const { from, heights } = curveOf([B], 'x', [0, 1264], 0.5);
    const at = (px: number): number => heights[Math.round((px - from) / 2)];
    expect(at(566)).toBeGreaterThan(8);
    expect(at(500 - 6)).toBeGreaterThan(0);
    expect(at(500 - 6)).toBeLessThan(at(566));
    expect(at(400)).toBe(0);
    // The outermost card's soft edge is inside the curve.
    expect(at(632 + 20)).toBeLessThan(0.1);
  });
});

describe('jumps', () => {
  it('go to the next card in the direction, preferring the same row', () => {
    const p = { x: 132, y: 42 };
    expect(nextItem(board, p, 'x', 1)?.id).toBe('c');
    expect(nextItem(board, p, 'x', -1)).toBeUndefined();
    expect(nextItem(board, { x: 532, y: 62 }, 'y', 1)?.id).toBe('d');
    expect(nextItem(board, { x: 1132, y: 642 }, 'y', -1)?.id).toBe('c');
  });

  it('a press on a heatmap finds the card there, nearest the crosshair', () => {
    expect(itemNear(board, 'x', 500, { x: 0, y: 0 })?.id).toBe('c');
    expect(itemNear(board, 'x', 500, { x: 0, y: 1000 })?.id).toBe('d');
    expect(itemNear([], 'x', 500, { x: 0, y: 0 })).toBeUndefined();
  });
});
