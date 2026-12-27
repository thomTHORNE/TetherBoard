// The Scanner (docs/proposals/scanner.md): a crosshair fixed at the centre, the
// board gliding under it as the pointer moves, and two heatmaps of where cards
// are. It changes only this viewer's view, never the board, so it also works
// on a locked or view-only one. While it runs, #scan-layer lies over the whole
// page and takes the pointer, and a capture listener takes the keys: nothing
// meant for the Scanner may reach the board.
import type { Point } from '../../schema/types';
import { matchesFilter } from '../../filter/filter';
import { itemAt, middle, type Axis, type ScanItem } from '../../scanner/heat';
import { itemNear, nextItem } from '../../scanner/jump';
import { boundsOf, clampPoint, glide, speedUp, type Bounds } from '../../scanner/travel';
import { cardById, minFrameOf, store } from '../../store/store';
import { query } from '../../util/dom';
import { centreView, measuredRectOf, viewCentre, zoomAt } from '../canvas/canvas';
import { tileRect } from '../frames/frames';
import { isPlacing, laneEscape } from '../lanes/lanes-ui';
import { heatmap, type Heatmap } from './heatmap';

/** Distance from a screen edge at which the board keeps gliding when the pointer isn't captured, and its speed in px/s. */
const EDGE = 8;
const EDGE_SPEED = 900;
/** A second click this soon after the one that ended a scan is the other half of a double-click. */
const DOUBLE_MS = 500;
const HINT = 'Scanner: move to travel · arrows jump to a card';

interface Scan {
  /** Where the glide is heading. */
  target: Point;
  /** What the heatmaps, the plus and the jumps know: cards passing the filter, and tiles. */
  items: ScanItem[];
  /** The box around every card, whatever the filter. */
  bounds: Bounds;
  /** The browser refused to capture the pointer, so where it is on the screen steers. */
  free: boolean;
  /** The last pointer position while it isn't captured; null outside the window. */
  pointer: Point | null;
  /** When the pointer last moved. */
  moved: number;
  /** The pointer has been captured, so losing it means Esc. */
  captured: boolean;
}

interface Els {
  button: HTMLButtonElement;
  view: HTMLElement;
  layer: HTMLElement;
  hint: HTMLElement;
  say: HTMLElement;
  lines: SVGPathElement;
  edge: SVGPathElement;
  ticks: SVGPathElement;
  plus: SVGPathElement;
  across: HTMLCanvasElement;
  down: HTMLCanvasElement;
  maps: Record<Axis, Heatmap>;
}

let cached: Els | null = null;
let scan: Scan | null = null;
let listening: AbortController | null = null;
let frame = 0;
let refreshing = 0;
let lastFrame = 0;

function els(): Els {
  if (cached) return cached;
  const across = query('#scan-x canvas', HTMLCanvasElement),
    down = query('#scan-y canvas', HTMLCanvasElement);
  cached = {
    button: query('#scanner', HTMLButtonElement),
    view: query('#scan-view', HTMLElement),
    layer: query('#scan-layer', HTMLElement),
    hint: query('#scan-hint', HTMLElement),
    say: query('#scan-say', HTMLElement),
    lines: query('#scan-view .scan-lines', SVGPathElement),
    edge: query('#scan-view .scan-edge', SVGPathElement),
    ticks: query('#scan-view .scan-ticks', SVGPathElement),
    plus: query('#scan-view .scan-plus', SVGPathElement),
    across,
    down,
    maps: { x: heatmap(across, 'x'), y: heatmap(down, 'y') },
  };
  return cached;
}

const calm = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const captured = (): boolean => document.pointerLockElement === els().layer;

/** Every card that can be seen, and each minimized frame's tile for the cards behind it. */
function measure(): { items: ScanItem[]; bounds: Bounds | null } {
  const rect = measuredRectOf();
  const filtering = store.filterKeys.size > 0;
  const all: ScanItem[] = [];
  const shown: ScanItem[] = [];
  const tiles = new Map<string, { all: number; shown: number }>();
  for (const c of store.state.cards) {
    const on = !filtering || matchesFilter(c, store.filterKeys);
    const fr = store.minimized.size ? minFrameOf(c.id) : undefined;
    if (fr) {
      const t = tiles.get(fr.id) ?? { all: 0, shown: 0 };
      t.all++;
      if (on) t.shown++;
      tiles.set(fr.id, t);
      continue;
    }
    const item = { id: c.id, n: 1, ...rect(c.id) };
    all.push(item);
    if (on) shown.push(item);
  }
  for (const fr of store.state.frames) {
    const t = tiles.get(fr.id);
    if (!t) continue;
    const item = { id: fr.id, n: t.shown, ...tileRect(fr) };
    all.push(item);
    if (t.shown) shown.push(item);
  }
  return { items: shown, bounds: boundsOf(all) };
}

/** Measures the cards and the window again and redraws. Ends the scan when no card is left. */
function setUp(): void {
  if (!scan) return;
  const { items, bounds } = measure();
  if (!bounds) {
    endScan();
    return;
  }
  scan.items = items;
  scan.bounds = bounds;
  const { view, hint, lines, edge, ticks, plus, across, down, maps } = els();
  hint.textContent = items.length ? HINT : 'Scanner: no cards match the filter';
  const w = view.clientWidth,
    h = view.clientHeight;
  // On half pixels, so a hairline is one pixel wide.
  const x = Math.floor(w / 2) + 0.5,
    y = Math.floor(h / 2) + 0.5;
  lines.setAttribute('d', `M0 ${y}H${w}M${x} 0V${h}`);
  // `out` is how much longer each stroke is at both ends, for the edge around them.
  const tickPath = (out: number): string => {
    const long = 4 + 2 * out;
    return [-66, 62]
      .map((at) => `M${x + at - out} ${y}h${long}M${x} ${y + at - out}v${long}`)
      .join('');
  };
  const plusPath = (out: number): string =>
    `M${x - 12 - out} ${y}h${24 + 2 * out}M${x} ${y - 12 - out}v${24 + 2 * out}`;
  edge.setAttribute('d', tickPath(1.5) + plusPath(1.5));
  ticks.setAttribute('d', tickPath(0));
  plus.setAttribute('d', plusPath(0));
  const css = getComputedStyle(view);
  const colours = {
    grey: css.getPropertyValue('--scan-heat'),
    ink: css.getPropertyValue('--fg'),
  };
  maps.x.setUp(items, bounds, w / 2 - across.getBoundingClientRect().left, colours);
  maps.y.setUp(items, bounds, h / 2 - down.getBoundingClientRect().top, colours);
  paint();
}

function paint(): void {
  if (!scan) return;
  const { view, plus, maps } = els();
  const centre = viewCentre();
  plus.classList.toggle('on', !!itemAt(scan.items, centre));
  maps.x.draw(centre, (0.35 * view.clientHeight) / store.view.k);
  maps.y.draw(centre, (0.35 * view.clientWidth) / store.view.k);
}

/** The screen edge the free pointer rests at, per axis: -1, 0 or 1. */
function edges(): Point {
  const p = scan?.pointer;
  if (!p || !scan?.free) return { x: 0, y: 0 };
  const at = (v: number, size: number): number => (v < EDGE ? -1 : v >= size - EDGE ? 1 : 0);
  return { x: at(p.x, window.innerWidth), y: at(p.y, window.innerHeight) };
}

function step(now: number): void {
  frame = 0;
  if (!scan) return;
  const s = Math.max(0, now - lastFrame) / 1000;
  lastFrame = now;
  const e = edges();
  const pushing = e.x !== 0 || e.y !== 0;
  if (pushing) {
    // Capped, so the board doesn't leap after a stall. The glide needs no cap: it can't overshoot.
    const by = (EDGE_SPEED * Math.min(0.05, s)) / store.view.k;
    head({ x: scan.target.x + e.x * by, y: scan.target.y + e.y * by });
  }
  const at = viewCentre(),
    to = scan.target;
  const near = Math.hypot(to.x - at.x, to.y - at.y) * store.view.k < 0.5;
  // Landed on whole pixels, so card text is sharp.
  if (near || calm()) centreView(to, !pushing);
  else centreView(glide(at, to, s));
  paint();
  if (pushing || !(near || calm())) wake();
}

/** Runs the glide until it lands. */
function wake(): void {
  if (frame) return;
  frame = requestAnimationFrame(step);
}

/** Sets where the glide is heading, within reach of the cards. */
function head(to: Point): void {
  if (!scan) return;
  scan.target = clampPoint(to, scan.bounds);
  if (frame) return;
  // The first frame of a glide is a whole one, not the time since the last glide.
  lastFrame = performance.now() - 16;
  wake();
}

function goTo(item: ScanItem | undefined): void {
  if (!item) return;
  head({ x: middle(item, 'x'), y: middle(item, 'y') });
  const card = cardById(item.id);
  els().say.textContent = card
    ? `#${card.num} ${card.title}`
    : (store.state.frames.find((f) => f.id === item.id)?.title ?? '');
}

/** The heatmap under a free pointer, and how far along it. */
function heatmapAt(p: Point): { axis: Axis; px: number } | null {
  const { across, down } = els();
  const x = across.getBoundingClientRect(),
    y = down.getBoundingClientRect();
  if (p.y >= x.top && p.x >= x.left && p.x <= x.right) return { axis: 'x', px: p.x - x.left };
  if (p.x >= y.left && p.y >= y.top && p.y <= y.bottom) return { axis: 'y', px: p.y - y.top };
  return null;
}

function onMove(e: PointerEvent): void {
  if (!scan) return;
  let dx = e.movementX,
    dy = e.movementY;
  if (!captured()) {
    // Still asking: a pointer resting at an edge would set the board gliding.
    if (!scan.free) return;
    const was = scan.pointer;
    scan.pointer = { x: e.clientX, y: e.clientY };
    // At an edge the board glides by itself; on a heatmap it waits for the click.
    const pushing = edges();
    if (pushing.x || pushing.y) {
      head(scan.target);
      return;
    }
    if (!was || heatmapAt(scan.pointer)) return;
    dx = e.clientX - was.x;
    dy = e.clientY - was.y;
  }
  if (!dx && !dy) return;
  const f = speedUp(Math.hypot(dx, dy), e.timeStamp - scan.moved) / store.view.k;
  scan.moved = e.timeStamp;
  head({ x: scan.target.x + dx * f, y: scan.target.y + dy * f });
}

function onClick(e: MouseEvent): void {
  if (!scan) return;
  const hit = captured() ? null : heatmapAt({ x: e.clientX, y: e.clientY });
  if (hit) {
    const centre = viewCentre();
    goTo(itemNear(scan.items, hit.axis, els().maps[hit.axis].boardAt(hit.px, centre), centre));
    return;
  }
  endScan();
  // The layer is gone, so a double-click's second half lands on the board and would add a card.
  const swallow = (d: MouseEvent): void => d.stopImmediatePropagation();
  window.addEventListener('dblclick', swallow, true);
  setTimeout(() => window.removeEventListener('dblclick', swallow, true), DOUBLE_MS);
}

function onWheel(e: WheelEvent): void {
  if (!scan) return;
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) {
    // Not zoomCenter: that is the middle of the room the sidebar leaves.
    const { clientWidth, clientHeight } = els().view;
    zoomAt(clientWidth / 2, clientHeight / 2, Math.exp(-e.deltaY * 0.0045));
    paint();
  } else
    head({
      x: scan.target.x + e.deltaX / store.view.k,
      y: scan.target.y + e.deltaY / store.view.k,
    });
}

const ARROWS: Record<string, [Axis, 1 | -1]> = {
  ArrowLeft: ['x', -1],
  ArrowRight: ['x', 1],
  ArrowUp: ['y', -1],
  ArrowDown: ['y', 1],
};

function onKey(e: KeyboardEvent): void {
  if (!scan) return;
  // The app sees no key while scanning; the browser keeps its own shortcuts, but not an undo of typed text.
  e.stopImmediatePropagation();
  const mod = e.ctrlKey || e.metaKey || e.altKey;
  if (mod ? /^[zya]$/i.test(e.key) : !/^F\d+$/.test(e.key)) e.preventDefault();
  if (mod) return;
  const arrow = ARROWS[e.key];
  if (arrow) goTo(nextItem(scan.items, scan.target, ...arrow));
  // Held from starting it, X must not end it.
  else if (e.key === 'Escape' || (e.key.toLowerCase() === 'x' && !e.repeat)) endScan();
}

/** Captures the pointer. A browser may refuse, e.g. just after Esc; the free pointer then steers. */
function capture(layer: HTMLElement, asker: Scan): void {
  const refused = (): void => {
    asker.free = true;
  };
  // Browsers answer with this event, newer ones with the promise too.
  document.addEventListener('pointerlockerror', refused, { signal: listening?.signal });
  try {
    const asked = layer.requestPointerLock() as Promise<void> | undefined;
    asked?.catch(refused);
  } catch {
    refused();
  }
}

function onCapture(): void {
  // Granted only after the scan ended.
  if (!scan) {
    if (captured()) document.exitPointerLock();
  } else if (captured()) {
    scan.captured = true;
    scan.free = false;
    scan.pointer = null;
  }
  // The browser keeps the Esc that frees the pointer to itself.
  else if (scan.captured) endScan();
}

function startScan(): void {
  if (scan || !store.loaded || !store.state.cards.length) return;
  if (isPlacing()) laneEscape();
  const a = document.activeElement;
  if (a instanceof HTMLElement) a.blur();
  const { bounds } = measure();
  if (!bounds) return;
  scan = {
    target: viewCentre(),
    items: [],
    bounds,
    free: false,
    pointer: null,
    moved: 0,
    captured: false,
  };
  const { view, layer, say } = els();
  view.hidden = layer.hidden = false;
  say.textContent = '';
  listening = new AbortController();
  const { signal } = listening;
  layer.addEventListener('pointermove', onMove, { signal });
  layer.addEventListener('pointerleave', () => scan && (scan.pointer = null), { signal });
  layer.addEventListener('click', onClick, { signal });
  layer.addEventListener('contextmenu', (e) => e.preventDefault(), { signal });
  layer.addEventListener('wheel', onWheel, { signal, passive: false });
  window.addEventListener('keydown', onKey, { signal, capture: true });
  window.addEventListener('paste', (e) => e.stopImmediatePropagation(), { signal, capture: true });
  window.addEventListener('blur', endScan, { signal });
  window.addEventListener('resize', setUp, { signal });
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', setUp, { signal });
  setUp();
  // Unless setUp found no card to scan.
  if (scan) capture(layer, scan);
}

/** Ends a running scan where the crosshair is. */
export function endScan(): void {
  if (!scan) return;
  scan = null;
  listening?.abort();
  cancelAnimationFrame(frame);
  frame = 0;
  const { view, layer } = els();
  if (captured()) document.exitPointerLock();
  view.hidden = layer.hidden = true;
  // A glide cut short lands on whole pixels too.
  centreView(viewCentre(), true);
}

/** After a redraw of the board: whether the Scanner is available, and what a running one shows. */
export function refreshScan(): void {
  els().button.disabled = !store.loaded || !store.state.cards.length;
  // Next frame, once the redraw that called this has finished with the page.
  if (scan && !refreshing)
    refreshing = requestAnimationFrame(() => {
      refreshing = 0;
      setUp();
    });
}

/** Registers the action list's row, which needs a mouse or trackpad: touch gets its own Scanner later. */
export function initScanner(): void {
  const { button } = els();
  button.hidden = !window.matchMedia('(any-pointer: fine)').matches;
  button.addEventListener('click', startScan);
  document.addEventListener('pointerlockchange', onCapture);
}
