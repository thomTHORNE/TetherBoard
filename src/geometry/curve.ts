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
