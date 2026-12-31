// The canvas: the view (pan, zoom, fit, the saved view per board), syncing the
// rendered cards with the board, and the viewport's pointer, wheel and
// double-click handling (docs/architecture/modules.md section 5.3). The view math is
// in src/geometry/view.ts.
import type { Card, Point, Rect, View } from '../../schema/types';
import { CARD_W } from '../../schema/constants';
import { VIEW_KEY } from '../../schema/keys';
import { fitViewToRects, screenToWorld, zoomViewAt } from '../../geometry/view';
import type { RectOf } from '../../geometry/measure';
import { canEdit, cardById, store } from '../../store/store';
import { renderFilter } from '../filter/filter-ui';
import { placePop } from '../tags/tags';
import { placeComments } from '../comments/popover';
import { placeCrosslinks } from '../crosslinks/panel';
import { setSelected, startMarquee } from '../selection/selection';
import { renderLinks } from '../links/links';
import { addCard, updateCardEl } from '../cards/cards';
import { renderLanes, selectLane } from '../lanes/lanes-ui';
import { endScan } from '../scanner/scanner';
import { sideViewSettled, sideWidth } from '../sidebar/sidebar';
import { query } from '../../util/dom';
import { lsGet, lsSet } from '../../util/storage';

interface CanvasEls {
  viewport: HTMLElement;
  world: HTMLElement;
  cardsLayer: HTMLElement;
  backSvg: SVGSVGElement;
  linkTools: HTMLElement;
  endA: HTMLElement;
  endB: HTMLElement;
  emptyEl: HTMLElement;
}

// Private feature state (section 4). v1 looked these elements up once at load; the
// markup is static, so looking them up once on first use finds the same ones.
// #zoom-level and #empty-title are looked up on every use, as v1 did.
let cached: CanvasEls | null = null;
// The pending write of the view to localStorage (v1's expando `applyView.t`).
let viewSaveTimer: ReturnType<typeof setTimeout> | undefined;
// Drops #world's transform hint once the view has been still this long (bug 56).
let settleTimer: ReturnType<typeof setTimeout> | undefined;
const SETTLE_MS = 150;
// Pointers down on the background, the running pan and the running pinch.
const pointers = new Map<number, Point>();
let pan: { x: number; y: number; vx: number; vy: number } | null = null;
let pinch: { d: number; k: number } | null = null;
// The animation frame of a running flyTo; any other change of view stops it.
let flight = 0;
/** True while redrawWhenShown waits for the page to show. */
let awaitingSize = false;

function els(): CanvasEls {
  cached ??= {
    viewport: query('#viewport', HTMLElement),
    world: query('#world', HTMLElement),
    cardsLayer: query('#cards', HTMLElement),
    backSvg: query('#links-back', SVGSVGElement),
    linkTools: query('#link-tools', HTMLElement),
    endA: query('#end-a', HTMLElement),
    endB: query('#end-b', HTMLElement),
    emptyEl: query('#empty', HTMLElement),
  };
  return cached;
}

/** Paints `store.view` and saves it for the current board 300 ms after the last change. */
export function applyView(): void {
  const { viewport, world } = els();
  world.style.transform = `translate(${store.view.x}px, ${store.view.y}px) scale(${store.view.k})`;
  // While the view moves, Chromium shrinks one drawing of the board instead of
  // redrawing it every frame. Kept on, that drawing stays at full size: zoomed
  // out its tiles outgrow a small GPU budget and parts of the board go blank
  // (bug 56). Once the view is still, the board is redrawn at the zoom shown.
  world.classList.add('moving');
  clearTimeout(settleTimer);
  settleTimer = setTimeout(() => {
    world.classList.remove('moving');
    sideViewSettled();
  }, SETTLE_MS);
  const g = 24 * store.view.k;
  viewport.style.backgroundSize = `${g}px ${g}px`;
  viewport.style.backgroundPosition = `${store.view.x}px ${store.view.y}px`;
  query('#zoom-level', HTMLElement).textContent = Math.round(store.view.k * 100) + '%';
  // Lanes are drawn in screen coordinates, so every change of view redraws them.
  renderLanes();
  placeComments();
  placeCrosslinks();
  clearTimeout(viewSaveTimer);
  if (store.currentId) {
    // The board is fixed now, but the view is read when the timer fires.
    const id = store.currentId;
    viewSaveTimer = setTimeout(() => lsSet(VIEW_KEY + id, JSON.stringify(store.view)), 300);
  }
}

/** The width of the canvas the sidebar leaves free, from its left edge: what the view centres and fits in. */
export function freeWidth(): number {
  return els().viewport.clientWidth - sideWidth();
}

/** Stops a running flyTo where it is. */
function stopFlight(): void {
  cancelAnimationFrame(flight);
  flight = 0;
}

/**
 * Moves the view to `target` in a short eased flight (at once under reduced
 * motion). The world point at the viewport's centre and the zoom (in log
 * space) are what interpolate, so the destination glides in without swinging.
 */
export function flyTo(target: View): void {
  stopFlight();
  const { viewport } = els();
  const cx = freeWidth() / 2,
    cy = viewport.clientHeight / 2;
  const from = { ...store.view };
  const w0 = { x: (cx - from.x) / from.k, y: (cy - from.y) / from.k };
  const w1 = { x: (cx - target.x) / target.k, y: (cy - target.y) / target.k };
  const land = (): void => {
    store.view = { ...target };
    applyView();
  };
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    land();
    return;
  }
  const MS = 320;
  const start = performance.now();
  const step = (now: number): void => {
    const t = Math.min(1, (now - start) / MS);
    if (t >= 1) {
      flight = 0;
      land();
      return;
    }
    const e = 1 - Math.pow(1 - t, 3);
    const k = from.k * Math.pow(target.k / from.k, e);
    const wx = w0.x + (w1.x - w0.x) * e,
      wy = w0.y + (w1.y - w0.y) * e;
    store.view = { k, x: cx - wx * k, y: cy - wy * k };
    applyView();
    flight = requestAnimationFrame(step);
  };
  flight = requestAnimationFrame(step);
}

/** The view that centres the card and zooms to it (at most 100%, as far out as it needs to fit). */
export function viewOfCard(id: string): View {
  return viewOfRects([rectOf(id)]);
}

function viewOfRects(rects: readonly Rect[]): View {
  const { viewport } = els();
  return fitViewToRects(rects, freeWidth(), viewport.clientHeight, 1);
}

/** Flies to the view that centres these boxes, at most at 100%. */
export function flyToRects(rects: readonly Rect[]): void {
  flyTo(viewOfRects(rects));
}

/** The world point under the client point (cx, cy). */
export function toWorld(cx: number, cy: number): Point {
  const r = els().viewport.getBoundingClientRect();
  return screenToWorld(store.view, { x: r.left, y: r.top }, cx, cy);
}

/** The window's coordinates of a point on the board. */
export function toScreenPoint(p: Point): Point {
  const { x, y, k } = store.view;
  const r = query('#viewport', HTMLElement).getBoundingClientRect();
  return { x: p.x * k + x + r.left, y: p.y * k + y + r.top };
}

export function zoomAt(cx: number, cy: number, factor: number): void {
  stopFlight();
  const r = els().viewport.getBoundingClientRect();
  const next = zoomViewAt(store.view, { x: r.left, y: r.top }, cx, cy, factor);
  // Assigned in place, not replaced: the persisted view keeps the live object's key order (x,y,k or k,x,y).
  store.view.x = next.x;
  store.view.y = next.y;
  store.view.k = next.k;
  applyView();
}

/** Zooms by `factor` around the middle of the free canvas. */
export function zoomCenter(factor: number): void {
  const r = els().viewport.getBoundingClientRect();
  zoomAt(r.left + freeWidth() / 2, r.top + r.height / 2, factor);
}

/** The world point at the middle of the viewport. */
export function viewCentre(): Point {
  const { viewport } = els();
  return {
    x: (viewport.clientWidth / 2 - store.view.x) / store.view.k,
    y: (viewport.clientHeight / 2 - store.view.y) / store.view.k,
  };
}

/** Moves the view so `p` is in the middle, at the same zoom; `whole` puts the view on whole pixels. */
export function centreView(p: Point, whole = false): void {
  stopFlight();
  const { viewport } = els();
  const x = viewport.clientWidth / 2 - p.x * store.view.k,
    y = viewport.clientHeight / 2 - p.y * store.view.k;
  // In place, as zoomAt: the persisted view keeps its key order.
  store.view.x = whole ? Math.round(x) : x;
  store.view.y = whole ? Math.round(y) : y;
  applyView();
}

/** Fits every card into the viewport, zoom at most `maxK`; an empty board gets the default view. */
export function fitAll(maxK = 1.1): void {
  stopFlight();
  const { viewport } = els();
  if (!store.state.cards.length) {
    store.view = {
      x: freeWidth() / 2 - CARD_W / 2,
      y: viewport.clientHeight / 2 - 60,
      k: 1,
    };
    applyView();
    return;
  }
  // Replaced, not assigned: the persisted view's key order becomes k,x,y, as in v1.
  store.view = fitViewToRects(
    store.state.cards.map((c) => rectOf(c.id)),
    freeWidth(),
    viewport.clientHeight,
    maxK,
  );
  applyView();
}

/**
 * Undoes a scroll of the viewport. Its overflow is hidden, but the browser
 * still scrolls it to show a focused field or caret past the edge, and nothing
 * scrolls it back. The view doesn't know of a scroll: lanes would end short of
 * the edge, and new cards and links land beside the pointer (bug 75). To keep
 * what has the focus in sight, the view pans by as much instead.
 */
function unscroll(): void {
  const { viewport } = els();
  const { scrollLeft, scrollTop } = viewport;
  if (!scrollLeft && !scrollTop) return;
  viewport.scrollTo(0, 0);
  if (!viewport.contains(document.activeElement)) return;
  stopFlight();
  // In place, as zoomAt: the persisted view keeps its key order.
  store.view.x -= scrollLeft;
  store.view.y -= scrollTop;
  applyView();
}

/**
 * Draws the board again once its page is shown, for a board drawn while the
 * page was hidden, such as by a closed panel. It was measured with no size:
 * links met at the cards' corners, titles showed one line, lanes had no length
 * (bug 76). No resize event tells of it, since the window kept its size. A new
 * observer reports as soon as the viewport has a size; one that was already
 * watching misses a page hidden and shown between two frames.
 */
function redrawWhenShown(): void {
  const { viewport } = els();
  if (viewport.clientWidth || awaitingSize) return;
  awaitingSize = true;
  new ResizeObserver((_, observer) => {
    if (!viewport.clientWidth) return;
    observer.disconnect();
    awaitingSize = false;
    if (store.loaded) syncAll();
  }).observe(viewport);
}

/** Restores the current board's saved view, or fits the board on the next frame. */
export function restoreView(): void {
  stopFlight();
  let saved: unknown = null;
  try {
    saved = JSON.parse(lsGet(VIEW_KEY + store.currentId) || 'null');
  } catch {
    // An unreadable saved view counts as none.
  }
  if (isSavedView(saved)) {
    // Replaced by the parsed object itself, so it keeps the saved key order.
    store.view = saved;
    applyView();
  } else requestAnimationFrame(() => fitAll(1));
}

// v1's check with the global isFinite, which coerces: Number(v) is the same
// ToNumber for anything JSON.parse returns, and `Number(k) > 0` is how `k > 0`
// compares. A primitive has no k, x or y, so it fails as it did in v1.
// v1-quirk: the predicate says View, but a value that only coerces to a finite
// number (a numeric string, null, true, '', [5]) passes and is kept as is, and
// so are extra keys. Later arithmetic coerces it, except that a pan adds to a
// string x or y by concatenation. A k outside [0.2, 2.5] passes too (bugs.md, bug 18).
function isSavedView(v: unknown): v is View {
  if (typeof v !== 'object' || v === null) return false;
  return (
    'k' in v &&
    coercesToFinite(v.k) &&
    Number(v.k) > 0 &&
    'x' in v &&
    coercesToFinite(v.x) &&
    'y' in v &&
    coercesToFinite(v.y)
  );
}

function coercesToFinite(v: unknown): boolean {
  return Number.isFinite(Number(v));
}

/** Removes every rendered card, link and frame and resets the per-board UI state. */
export function clearCanvas(): void {
  endScan();
  const { linkTools, endA, endB } = els();
  store.cardEls.forEach((el) => el.remove());
  store.cardEls.clear();
  store.linkEls.forEach((g) => {
    g.back.remove();
    g.front.remove();
    g.lab.remove();
  });
  store.linkEls.clear();
  store.frameEls.forEach((el) => el.remove());
  store.frameEls.clear();
  linkTools.classList.remove('show');
  endA.classList.remove('show');
  endB.classList.remove('show');
  store.multi.clear();
  store.annotating = null;
  store.selPin = null;
  store.hoverPin = null;
}

/** Brings the rendered cards, links, filter and empty state in line with `store.state`. */
export function syncAll(): void {
  const ids = new Set(store.state.cards.map((c) => c.id));
  // Stale cards go at once, without the `leaving` animation deleteCard uses.
  store.cardEls.forEach((el, id) => {
    if (!ids.has(id)) {
      el.remove();
      store.cardEls.delete(id);
    }
  });
  if (store.annotating && !cardById(store.annotating)) {
    store.annotating = null;
    store.selPin = null;
  }
  store.state.cards.forEach((c) => updateCardEl(c));
  renderLinks();
  renderFilter();
  // A board with lanes is not empty, though it has no cards.
  els().emptyEl.hidden =
    !store.loaded || store.state.cards.length > 0 || !!store.state.lanes?.length;
  query('#empty-title', HTMLElement).textContent = store.state.cards.length
    ? ''
    : store.meta.name === 'Untitled board'
      ? 'Start your map'
      : 'Start \u201c' + store.meta.name + '\u201d';
  renderLanes();
  redrawWhenShown();
}

/**
 * The card's box in world coordinates: measured from its element, or, before
 * it is rendered, its stored width (or the default) and a height of 90.
 */
export function rectOf(id: string): Rect {
  // v1-quirk: an unknown id is not checked. Reading `c.x` of undefined throws
  // the engine's own TypeError, exactly as v1 did; links.spec pins its message
  // (a link to a card deleted mid-drag reaches here).
  const c = cardById(id) as Card,
    el = store.cardEls.get(id);
  return {
    x: c.x,
    y: c.y,
    w: el ? el.offsetWidth : c.w || CARD_W,
    h: el ? el.offsetHeight : 90,
  };
}

/**
 * A `rectOf` that measures every rendered card now, once, and then answers
 * from those sizes, with `rectOf`'s results (positions are still read live).
 * A redraw writes positions between its reads, and each read after a write
 * made the browser lay out the whole page again. Only for a redraw that
 * changes no card's size, as drawing links and frames does not.
 */
export function measuredRectOf(): RectOf {
  const sizes = new Map<string, { w: number; h: number }>();
  store.cardEls.forEach((el, id) => sizes.set(id, { w: el.offsetWidth, h: el.offsetHeight }));
  return (id) => {
    // Unchecked as in rectOf: an unknown id throws the same TypeError.
    const c = cardById(id) as Card,
      s = sizes.get(id);
    return { x: c.x, y: c.y, w: s ? s.w : c.w || CARD_W, h: s ? s.h : 90 };
  };
}

/** True for the empty canvas: the viewport, world, card layer, the back link layer except a link's hit path, or a lane's title where it can't be edited. */
export function isBackground(t: EventTarget | null): boolean {
  const { viewport, world, cardsLayer, backSvg } = els();
  if (t === viewport || t === world || t === cardsLayer || t === backSvg) return true;
  // v1 tested for `closest`, which only elements have.
  if (!(t instanceof Element)) return false;
  // It takes the pointer only to show itself in full on hover.
  if (t.classList.contains('lane-title')) return !canEdit();
  return !!t.closest('#links-back') && !t.classList.contains('link-hit');
}

/**
 * The pointer, pressed at `at` (client pixels), holds the board from now on:
 * alone it pans, with a second one it pinches. A press on the background does
 * this; on a locked board, so does a drag from anything else (lock-ui).
 */
export function grabBoard(pointerId: number, at: Point): void {
  const { viewport } = els();
  stopFlight();
  pointers.set(pointerId, at);
  viewport.setPointerCapture(pointerId);
  // The pan and the pinch keep the view they started from.
  if (pointers.size === 1) {
    pan = { x: at.x, y: at.y, vx: store.view.x, vy: store.view.y };
    viewport.classList.add('panning');
  } else if (pointers.size === 2) {
    const [p1, p2] = [...pointers.values()];
    pinch = { d: Math.hypot(p2.x - p1.x, p2.y - p1.y), k: store.view.k };
    pan = null;
  }
}

function endPointer(e: PointerEvent): void {
  const { viewport } = els();
  pointers.delete(e.pointerId);
  // v1-quirk: after a pinch the remaining finger neither pans (pan was nulled
  // when the second finger went down) nor clears `.panning`, which stays until
  // the last pointer lifts (bugs.md bug 35).
  if (pointers.size < 2) pinch = null;
  if (pointers.size === 0) {
    pan = null;
    viewport.classList.remove('panning');
  }
}

/** Registers the viewport's pan, pinch, wheel and double-click listeners, in v1's order. */
export function initCanvas(): void {
  const { viewport } = els();
  viewport.addEventListener('scroll', unscroll);
  viewport.addEventListener('pointerdown', (e) => {
    const t = e.target;
    // Only the link hit paths renderLinks draws carry this class; each has data-link.
    if (t instanceof SVGElement && t.classList.contains('link-hit')) {
      setSelected({ type: 'link', id: t.dataset.link ?? '' });
      return;
    }
    if (!isBackground(t)) return;
    const a = document.activeElement;
    // Focus is only ever on an HTML or SVG element here, both of which have blur().
    if (a && a !== document.body && (a instanceof HTMLElement || a instanceof SVGElement)) a.blur();
    if (e.shiftKey && !store.readOnly && e.button === 0 && e.pointerType !== 'touch') {
      startMarquee(e);
      return;
    }
    if (store.selected || store.multi.size) setSelected(null);
    if (store.selectedLane) selectLane(null);
    grabBoard(e.pointerId, { x: e.clientX, y: e.clientY });
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const [p1, p2] = [...pointers.values()];
      const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      zoomAt((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, (pinch.k * d) / pinch.d / store.view.k);
    } else if (pan) {
      store.view.x = pan.vx + (e.clientX - pan.x);
      store.view.y = pan.vy + (e.clientY - pan.y);
      applyView();
    }
  });
  viewport.addEventListener('pointerup', endPointer);
  viewport.addEventListener('pointercancel', endPointer);
  viewport.addEventListener('dblclick', (e) => {
    if (!isBackground(e.target) || !canEdit() || !store.loaded) return;
    const p = toWorld(e.clientX, e.clientY);
    addCard(p.x - CARD_W / 2, p.y - 24);
  });
  // Not passive: it cancels the browser's own scrolling and pinch zoom.
  viewport.addEventListener(
    'wheel',
    (e) => {
      // A textarea scrolls itself, unless the wheel is a (ctrl) pinch zoom.
      const t = e.target;
      if (t instanceof Element && t.closest('textarea') && !e.ctrlKey) return;
      // A wide table or code block scrolls sideways; anything else moves the board.
      const wide = t instanceof Element && !e.ctrlKey && !e.metaKey && t.closest('.md-wide');
      if (
        wide &&
        wide.scrollWidth > wide.clientWidth &&
        (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))
      )
        return;
      e.preventDefault();
      stopFlight();
      if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0045));
      else {
        store.view.x -= e.deltaX;
        store.view.y -= e.deltaY;
        applyView();
      }
      if (store.editingTag) placePop();
    },
    { passive: false },
  );
}

/** Registers the zoom buttons' listeners, in v1's order. */
export function initZoomControls(): void {
  query('#zoom-in', HTMLElement).addEventListener('click', () => zoomCenter(1.2));
  query('#zoom-out', HTMLElement).addEventListener('click', () => zoomCenter(1 / 1.2));
  query('#zoom-level', HTMLElement).addEventListener('click', () => zoomCenter(1 / store.view.k));
  query('#zoom-fit', HTMLElement).addEventListener('click', () => fitAll());
}
