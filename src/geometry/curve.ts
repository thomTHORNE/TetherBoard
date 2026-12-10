import type { Anchor, Curve, Point } from '../schema/types';

/**
 * The cubic Bézier from `pa` to `pb` and its midpoint. With an end normal
 * `nb` the curve arrives along it; without one (a link being dragged) the
 * second control point sits 30% of the way back toward the first.
 */
export function curve(pa: Anchor, pb: Point, nb: Anchor | null): Curve {
  const dist = Math.hypot(pb.x - pa.x, pb.y - pa.y);
  // Clamped with Math.min/Math.max as v1 does, so a NaN distance gives a NaN offset.
  const off = Math.max(28, Math.min(140, dist * 0.42));
  const c1 = { x: pa.x + pa.nx * off, y: pa.y + pa.ny * off };
  const c2 = nb
    ? { x: pb.x + nb.nx * off, y: pb.y + nb.ny * off }
    : { x: pb.x - (pb.x - c1.x) * 0.3, y: pb.y - (pb.y - c1.y) * 0.3 };
  // v1-quirk: numbers go into the path through a template literal, so -0 is
  // written "0" and large or tiny values use exponent notation ("1e+21").
  const d = `M ${pa.x} ${pa.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${pb.x} ${pb.y}`;
  const mid = {
    x: (pa.x + 3 * c1.x + 3 * c2.x + pb.x) / 8,
    y: (pa.y + 3 * c1.y + 3 * c2.y + pb.y) / 8,
  };
  return { d, mid };
}

/** A point on a link's curve and the direction the curve runs there, away from the end it was measured from. */
export interface CurvePoint extends Point {
  /** Radians, screen convention (y down): 0 points right, π/2 down. */
  angle: number;
}

/**
 * The point on the link curve `curve(pa, pb, pb)` about `dist` along the line
 * from one end (`a` = from pa, `b` = from pb), and the direction toward the
 * other end. Where the jump buttons sit; sampled, since a cubic has no closed
 * arc length. A curve shorter than `dist` gives its midpoint.
 */
export function pointNearEnd(pa: Anchor, pb: Anchor, end: 'a' | 'b', dist: number): CurvePoint {
  const len = Math.hypot(pb.x - pa.x, pb.y - pa.y);
  const off = Math.max(28, Math.min(140, len * 0.42));
  const c1 = { x: pa.x + pa.nx * off, y: pa.y + pa.ny * off };
  const c2 = { x: pb.x + pb.nx * off, y: pb.y + pb.ny * off };
  const at = (t: number): Point => {
    const u = 1 - t;
    return {
      x: u * u * u * pa.x + 3 * u * u * t * c1.x + 3 * u * t * t * c2.x + t * t * t * pb.x,
      y: u * u * u * pa.y + 3 * u * u * t * c1.y + 3 * u * t * t * c2.y + t * t * t * pb.y,
    };
  };
  const from = end === 'a' ? pa : pb;
  const STEPS = 64;
  let t = 0.5;
  for (let i = 1; i <= STEPS / 2; i++) {
    const s = i / STEPS;
    const p = at(end === 'a' ? s : 1 - s);
    if (Math.hypot(p.x - from.x, p.y - from.y) >= dist) {
      t = end === 'a' ? s : 1 - s;
      break;
    }
  }
  const p = at(t);
  // The direction of travel, read from a nearby sample toward the far end.
  const q = at(end === 'a' ? Math.min(1, t + 0.01) : Math.max(0, t - 0.01));
  return { x: p.x, y: p.y, angle: Math.atan2(q.y - p.y, q.x - p.x) };
}
