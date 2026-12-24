// The Scanner's jumps to a card (docs/proposals/scanner.md sections 2 and 4). Pure.
import type { Point } from '../schema/types';
import { gap, middle, other, type Axis, type ScanItem } from './heat';

/** How far ahead an item must be to count as the next one: past the one the crosshair is on. */
const AHEAD = { x: 60, y: 40 } as const;

const cheapest = (
  items: readonly ScanItem[],
  cost: (r: ScanItem) => number,
): ScanItem | undefined => {
  let best: ScanItem | undefined,
    least = Infinity;
  for (const r of items) {
    const c = cost(r);
    if (c < least) {
      least = c;
      best = r;
    }
  }
  return best;
};

/** The next item from `p` along the axis (`dir` 1 is right or down); being off to the side counts against it. */
export function nextItem(
  items: readonly ScanItem[],
  p: Point,
  axis: Axis,
  dir: 1 | -1,
): ScanItem | undefined {
  const side = other(axis);
  return cheapest(items, (r) => {
    const ahead = (middle(r, axis) - p[axis]) * dir;
    return ahead < AHEAD[axis] ? Infinity : ahead + 2.5 * Math.abs(middle(r, side) - p[side]);
  });
}

/** The item a press on a heatmap means: at the pressed place on its axis, nearest the crosshair on the other. */
export function itemNear(
  items: readonly ScanItem[],
  axis: Axis,
  v: number,
  p: Point,
): ScanItem | undefined {
  const side = other(axis);
  return cheapest(items, (r) => 4 * gap(r, axis, v) + Math.abs(middle(r, side) - p[side]));
}
