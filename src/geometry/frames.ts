import type { Frame, Rect } from '../schema/types';
import type { RectOf } from './measure';

export const FRAME_PAD = 20,
  FRAME_TOP = 20;

/**
 * A frame's rectangle: the rounded bounding box of its member cards plus
 * padding, or, with no member left, `startRect` (only when `exclude` is
 * given) or the frame's stored rectangle.
 *
 * `hasCard` filters out member ids with no card. `exclude` leaves out cards
 * being dragged; `startRect` is the frame's rectangle when that drag began.
 */
export function frameRect(
  fr: Frame,
  rectOf: RectOf,
  hasCard: (id: string) => boolean,
  exclude?: ReadonlySet<string> | null,
  startRect?: Rect | null,
): Rect {
  const ids = fr.cards.filter((id) => !(exclude && exclude.has(id)) && hasCard(id));
  // v1-quirk: this returns the start rectangle object itself, not a copy.
  if (!ids.length) return (exclude && startRect) || { x: fr.x, y: fr.y, w: fr.w, h: fr.h };
  let x1 = Infinity,
    y1 = Infinity,
    x2 = -Infinity,
    y2 = -Infinity;
  ids.forEach((id) => {
    const r = rectOf(id);
    x1 = Math.min(x1, r.x);
    y1 = Math.min(y1, r.y);
    x2 = Math.max(x2, r.x + r.w);
    y2 = Math.max(y2, r.y + r.h);
  });
  return {
    x: Math.round(x1 - FRAME_PAD),
    y: Math.round(y1 - FRAME_TOP),
    w: Math.round(x2 - x1 + 2 * FRAME_PAD),
    h: Math.round(y2 - y1 + FRAME_TOP + FRAME_PAD),
  };
}

/** The smallest frame (by area) whose rectangle contains (px, py), or null. */
export function frameAt(
  frames: readonly Frame[],
  px: number,
  py: number,
  rectFor: (fr: Frame) => Rect,
): Frame | null {
  let best: Frame | null = null,
    area = Infinity;
  // v1-quirk: edges count as inside, and the strict `<` keeps the earlier
  // frame when two have the same area.
  frames.forEach((fr) => {
    const r = rectFor(fr);
    if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h && r.w * r.h < area) {
      best = fr;
      area = r.w * r.h;
    }
  });
  return best;
}
