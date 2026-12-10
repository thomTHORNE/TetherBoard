import { SIDES } from '../schema/constants';
import type { Anchor, PinRect, Rect, Side } from '../schema/types';

// Order is behaviour (nearestSide keeps the earlier side on a tie); see schema/constants.
export { SIDES };

/** The side of `r` that faces the point (tx, ty). */
export function facing(r: Rect, tx: number, ty: number): Side {
  const dx = tx - (r.x + r.w / 2),
    dy = ty - (r.y + r.h / 2);
  // Compares the offset against the box grown by 40 px on each side.
  // v1-quirk: the strict `>` sends an exact tie to the vertical branch, and
  // dy = 0 there gives 'top'.
  if (Math.abs(dx) / (r.w / 2 + 40) > Math.abs(dy) / (r.h / 2 + 40))
    return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'bottom' : 'top';
}

/** The midpoint of a side of `r`, with its outward normal. */
export function sidePoint(r: Rect, side: Side | undefined): Anchor {
  if (side === 'left') return { x: r.x, y: r.y + r.h / 2, nx: -1, ny: 0 };
  if (side === 'right') return { x: r.x + r.w, y: r.y + r.h / 2, nx: 1, ny: 0 };
  if (side === 'top') return { x: r.x + r.w / 2, y: r.y, nx: 0, ny: -1 };
  // v1-quirk: any other value, including a missing or unknown side, is the bottom.
  return { x: r.x + r.w / 2, y: r.y + r.h, nx: 0, ny: 1 };
}

/** The side of `r` whose midpoint is closest to (px, py). */
export function nearestSide(r: Rect, px: number, py: number): Side {
  let best: Side = 'right',
    bd = Infinity;
  // v1-quirk: the strict `<` keeps the earlier side (in SIDES order) on a tie,
  // and if every distance is NaN the result is 'right', which is not SIDES[0].
  SIDES.forEach((s) => {
    const p = sidePoint(r, s);
    const d = Math.hypot(p.x - px, p.y - py);
    if (d < bd) {
      bd = d;
      best = s;
    }
  });
  return best;
}

/** Where a link leaves a pin: a box pin's facing side, or 12 px from a point pin toward the target. */
export function pinAnchor(r: PinRect, tx: number, ty: number): Anchor {
  if (r.box) return sidePoint(r, facing(r, tx, ty));
  // v1-quirk: `|| 1` makes a target on the pin itself (d = 0, or NaN) give a
  // zero offset and a zero normal instead of dividing by zero.
  const dx = tx - r.x,
    dy = ty - r.y,
    d = Math.hypot(dx, dy) || 1;
  return { x: r.x + (dx / d) * 12, y: r.y + (dy / d) * 12, nx: dx / d, ny: dy / d };
}
