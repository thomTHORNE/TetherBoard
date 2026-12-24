// Draws one Scanner heatmap (docs/proposals/scanner.md section 2): grey contour
// lines for every card, ink ones for the cards near the crosshair's line, a
// solid edge for the cards it crosses, and the mark. The maths is in src/scanner/heat.ts.
import type { Point } from '../../schema/types';
import {
  crossed,
  curveOf,
  heatScale,
  litWeight,
  STEP,
  type Axis,
  type Curve,
  type ScanItem,
} from '../../scanner/heat';
import type { Bounds } from '../../scanner/travel';

/** The heatmap's thickness: the canvas's size across its axis. */
const THICK = 28;

export interface Colours {
  grey: string;
  /** The text's colour: what is lit, and the mark. No hue, as blue means enough elsewhere (Desktop 6c, B). */
  ink: string;
}

export interface Heatmap {
  /** Takes new cards or a new size. The grey curve is computed here, once, and only slid by `draw`. */
  setUp(items: readonly ScanItem[], bounds: Bounds, mark: number, colours: Colours): void;
  /** Draws it with the crosshair at `centre`; `reach` is how far from its line cards light up, in board px. */
  draw(centre: Point, reach: number): void;
  /** The board coordinate at `px` along the heatmap, with the crosshair at `centre`. */
  boardAt(px: number, centre: Point): number;
}

export function heatmap(canvas: HTMLCanvasElement, axis: Axis): Heatmap {
  let items: readonly ScanItem[] = [];
  let range: readonly [number, number] = [0, 0];
  let colours: Colours = { grey: '', ink: '' };
  let grey: Curve = { from: 0, heights: new Float32Array(0) };
  let mark = 0,
    length = 0,
    scale = 1;

  /** The curve as four contour lines, sample 0 at `start`. Along, then across: `draw` turns the axes. */
  function contours(g: CanvasRenderingContext2D, { from, heights }: Curve, start: number): void {
    const x0 = start + from;
    const first = Math.max(0, Math.floor(-x0 / STEP)),
      last = Math.min(heights.length - 1, Math.ceil((length - x0) / STEP));
    g.beginPath();
    for (let line = 1; line <= 4; line++) {
      let drawing = false;
      for (let i = first; i <= last; i++) {
        const h = (heights[i] * line) / 4;
        if (h <= 0.4) drawing = false;
        else if (drawing) g.lineTo(x0 + i * STEP, THICK - h);
        else {
          g.moveTo(x0 + i * STEP, THICK - h);
          drawing = true;
        }
      }
    }
    g.stroke();
  }

  return {
    setUp(nextItems, bounds, nextMark, nextColours) {
      items = nextItems;
      range = bounds[axis];
      colours = nextColours;
      mark = nextMark;
      length = axis === 'x' ? canvas.clientWidth : canvas.clientHeight;
      scale = heatScale(range, mark, length);
      grey = curveOf(items, axis, range, scale);
      const dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(canvas.clientWidth * dpr);
      canvas.height = Math.round(canvas.clientHeight * dpr);
    },
    draw(centre, reach) {
      const g = canvas.getContext('2d');
      if (!g) return;
      const dpr = window.devicePixelRatio || 1;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
      // Both are drawn lying down; the vertical one swaps the axes.
      if (axis === 'x') g.setTransform(dpr, 0, 0, dpr, 0, 0);
      else g.setTransform(0, dpr, dpr, 0, 0, 0);
      const start = mark - (centre[axis] - range[0]) * scale;
      g.lineWidth = 1;
      g.strokeStyle = colours.grey;
      g.globalAlpha = 0.6;
      contours(g, grey, start);
      g.globalAlpha = 1;
      g.strokeStyle = colours.ink;
      const lit = curveOf(items, axis, range, scale, (r) => litWeight(r, axis, centre, reach));
      contours(g, lit, start);
      g.fillStyle = colours.ink;
      for (const [a, b] of crossed(items, axis, centre))
        g.fillRect(start + (a - range[0]) * scale, 0, Math.max(1.5, (b - a) * scale), 2.5);
      g.fillRect(mark - 0.75, 0, 1.5, THICK);
    },
    boardAt: (px, centre) => centre[axis] + (px - mark) / scale,
  };
}
