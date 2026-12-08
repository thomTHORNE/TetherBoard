import type { Point, Rect, View } from '../schema/types';

/** The world point under screen point (cx, cy); `origin` is the viewport's top-left on screen. */
export function screenToWorld(view: View, origin: Point, cx: number, cy: number): Point {
  return { x: (cx - origin.x - view.x) / view.k, y: (cy - origin.y - view.y) / view.k };
}

/**
 * The view after zooming by `factor` around screen point (cx, cy), which
 * stays over the same world point. The zoom is clamped to [0.2, 2.5].
 *
 * Returns a new { x, y, k }. v1 changed `view` in place, and the persisted
 * view keeps the key order of the live object, so the caller assigns these
 * fields onto it rather than replacing it.
 */
export function zoomViewAt(
  view: View,
  origin: Point,
  cx: number,
  cy: number,
  factor: number,
): View {
  // v1-quirk: Math.min/Math.max pass a NaN factor through, giving a NaN zoom.
  const k = Math.min(2.5, Math.max(0.2, view.k * factor));
  const px = cx - origin.x,
    py = cy - origin.y;
  return {
    x: px - (px - view.x) * (k / view.k),
    y: py - (py - view.y) * (k / view.k),
    k,
  };
}

/**
 * The view that fits every rectangle into a `width` x `height` viewport with
 * 90 px of padding (40 px more at the top, for the toolbar), zoom at most
 * `maxK` and at least 0.2. `rects` must not be empty.
 *
 * Returns { k, x, y } in that key order: v1 replaced `view` with this object,
 * and the persisted view keeps its key order.
 */
export function fitViewToRects(
  rects: readonly Rect[],
  width: number,
  height: number,
  maxK: number,
): View {
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  rects.forEach((r) => {
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w);
    y2 = Math.max(y2, r.y + r.h);
  });
  const W = width,
    H = height,
    pad = 90;
  // v1-quirk: the 0.2 floor is applied last, so it wins over a smaller maxK;
  // a zero-size box with a 180 px viewport gives 0 / 0 and a NaN zoom.
  const k = Math.max(
    0.2,
    Math.min(maxK, (W - pad * 2) / (x2 - x1), (H - pad * 2 - 40) / (y2 - y1)),
  );
  return { k, x: (W - (x2 - x1) * k) / 2 - x1 * k, y: (H - (y2 - y1) * k) / 2 - y1 * k + 20 };
}
