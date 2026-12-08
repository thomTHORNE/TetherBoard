import type { Link, LinkGeometry } from '../schema/types';
import { curve } from './curve';
import type { PinRectOf, RectOf } from './measure';
import { facing, pinAnchor, sidePoint } from './sides';

/**
 * Fills a link's missing sides in place, each facing the other card's centre.
 * Measures a, then b, and only when a side is missing.
 */
export function ensureSides(l: Link, rectOf: RectOf): void {
  // v1-quirk: rendering writes into the link (and so into the board state);
  // the filled sides are saved with the next edit. Any truthy side, even an
  // unknown name, counts as present.
  if (l.as && l.bs) return;
  const ra = rectOf(l.a),
    rb = rectOf(l.b);
  if (!l.as) l.as = facing(ra, rb.x + rb.w / 2, rb.y + rb.h / 2);
  if (!l.bs) l.bs = facing(rb, ra.x + ra.w / 2, ra.y + ra.h / 2);
}

/** Where a link starts and ends, and its path. Calls ensureSides first. */
export function linkGeom(l: Link, rectOf: RectOf, pinRect: PinRectOf): LinkGeometry {
  ensureSides(l, rectOf);
  // The measurement order (pins, then b, a, b) is v1's; the callers' functions read the DOM.
  const ra = l.am ? pinRect(l.a, l.am) : null,
    rb = l.bm ? pinRect(l.b, l.bm) : null;
  const toward = rb ? { x: rb.x + rb.w / 2, y: rb.y + rb.h / 2 } : sidePoint(rectOf(l.b), l.bs);
  const pa = ra ? pinAnchor(ra, toward.x, toward.y) : sidePoint(rectOf(l.a), l.as);
  const pb = rb ? pinAnchor(rb, pa.x, pa.y) : sidePoint(rectOf(l.b), l.bs);
  return { pa, pb, ...curve(pa, pb, pb) };
}
