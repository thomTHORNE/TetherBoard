// The Scanner's heatmaps (docs/proposals/scanner.md sections 2 and 4). Each
// shows one axis of the board: how many cards are where, which are near the
// crosshair's line and which it crosses. Pure: the feature measures and draws.
import type { Point, Rect } from '../schema/types';
import { MARGIN } from './travel';

export type Axis = 'x' | 'y';

/** A card, or a minimized frame's tile standing for `n` cards. */
export interface ScanItem extends Rect {
  id: string;
  n: number;
}

/** Sampling step of a curve, and how far a card's edges soften, in heatmap px. */
export const STEP = 2;
const SOFT = 7;
/** Room kept between the outermost cards and the end of the heatmap. */
const PAD = 14;
/** The tallest a contour gets. */
const TALL = 25;

export const other = (axis: Axis): Axis => (axis === 'x' ? 'y' : 'x');
export const sizeOn = (r: Rect, axis: Axis): number => (axis === 'x' ? r.w : r.h);
export const middle = (r: Rect, axis: Axis): number => r[axis] + sizeOn(r, axis) / 2;

/** Distance from the coordinate `v` to the item along the axis; 0 when it is within it, edges included. */
export function gap(r: Rect, axis: Axis, v: number): number {
  return Math.max(r[axis] - v, v - r[axis] - sizeOn(r, axis), 0);
}

/** The item under the point: the last one, as later cards are drawn on top. */
export function itemAt<T extends Rect>(items: readonly T[], p: Point): T | undefined {
  return items.findLast((r) => !gap(r, 'x', p.x) && !gap(r, 'y', p.y));
}

/**
 * Heatmap px per board px. The mark stays at `mark` on a heatmap `length`
 * long, so the whole board has to fit on the shorter side of it.
 */
export function heatScale(
  [lo, hi]: readonly [number, number],
  mark: number,
  length: number,
): number {
  return Math.max(1, Math.min(mark, length - mark) - PAD) / (hi - lo + 2 * MARGIN);
}

/** How lit an item is: 1 on the crosshair's line, fading with distance over `reach` board px. */
export function litWeight(r: Rect, axis: Axis, centre: Point, reach: number): number {
  const across = other(axis);
  return Math.exp(-3 * (gap(r, across, centre[across]) / reach) ** 2);
}

/** Where the crosshair's line crosses items: their extents along the axis. */
export function crossed(
  items: readonly Rect[],
  axis: Axis,
  centre: Point,
): Array<[number, number]> {
  const across = other(axis);
  return items
    .filter((r) => !gap(r, across, centre[across]))
    .map((r) => [r[axis], r[axis] + sizeOn(r, axis)]);
}

/** A heatmap curve: contour heights every STEP px. Sample 0 is `from` px from the board's low end. */
export interface Curve {
  from: number;
  heights: Float32Array;
}

/** The curve of the items along the axis, each counted `n` times its weight. */
export function curveOf(
  items: readonly ScanItem[],
  axis: Axis,
  [lo, hi]: readonly [number, number],
  scale: number,
  weight: (r: ScanItem) => number = () => 1,
): Curve {
  const from = -3 * SOFT;
  const heights = new Float32Array(Math.ceil(((hi - lo) * scale + 6 * SOFT) / STEP) + 1);
  for (const r of items) {
    const w = weight(r) * r.n;
    if (w < 0.03) continue;
    const a = (r[axis] - lo) * scale - from,
      b = a + sizeOn(r, axis) * scale;
    const last = Math.min(heights.length - 1, Math.floor((b + 3 * SOFT) / STEP));
    for (let i = Math.max(0, Math.ceil((a - 3 * SOFT) / STEP)); i <= last; i++) {
      const d = Math.max(a - i * STEP, i * STEP - b, 0);
      heights[i] += w * Math.exp(-((d / SOFT) ** 2));
    }
  }
  for (let i = 0; i < heights.length; i++) heights[i] = TALL * (1 - Math.exp(-0.4 * heights[i]));
  return { from, heights };
}
