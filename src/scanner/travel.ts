// How the Scanner travels (docs/proposals/scanner.md section 4): speed, limits
// and glide. Pure; points are the crosshair's place in board coordinates.
import type { Point, Rect } from '../schema/types';

/** How far past the outermost cards the crosshair may go, in board px. */
export const MARGIN = 200;

export interface Bounds {
  x: readonly [number, number];
  y: readonly [number, number];
}

/** The box around every item, or null without items. */
export function boundsOf(items: readonly Rect[]): Bounds | null {
  if (!items.length) return null;
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const r of items) {
    x0 = Math.min(x0, r.x);
    x1 = Math.max(x1, r.x + r.w);
    y0 = Math.min(y0, r.y);
    y1 = Math.max(y1, r.y + r.h);
  }
  return { x: [x0, x1], y: [y0, y1] };
}

/** What a pointer move of `px` in `ms` is multiplied by: 1 when slow, up to 4.5 when fast. */
export function speedUp(px: number, ms: number): number {
  const v = px / Math.max(4, Math.min(40, ms));
  const q = Math.max(0, Math.min(1, (v - 0.3) / 2.5));
  return 1 + 3.5 * q * q * (3 - 2 * q);
}

/** `p`, kept within the bounds and their margin. */
export function clampPoint(p: Point, b: Bounds): Point {
  const keep = (v: number, [lo, hi]: readonly [number, number]): number =>
    Math.max(lo - MARGIN, Math.min(hi + MARGIN, v));
  return { x: keep(p.x, b.x), y: keep(p.y, b.y) };
}

/** Where a glide from `from` to `to` is after `s` seconds. */
export function glide(from: Point, to: Point, s: number): Point {
  const f = 1 - Math.exp(-10 * s);
  return { x: from.x + (to.x - from.x) * f, y: from.y + (to.y - from.y) * f };
}
