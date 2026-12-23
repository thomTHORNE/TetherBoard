// Frames: drawing each frame around its cards, dragging a frame, its title,
// adding and deleting frames, and the drop target shown while cards are
// dragged into or out of a frame (docs/architecture/modules.md section 5.7).
// The rectangle and hit test are in src/geometry/frames.ts.
import type { Card, Frame, Point, Rect } from '../../schema/types';
import { CARD_W } from '../../schema/constants';
import { frameAt, frameRect } from '../../geometry/frames';
import type { RectOf } from '../../geometry/measure';
import type { FrameDrop } from '../../store/store';
import {
  canEdit,
  cardById,
  frameById,
  frameOfCard,
  hasCard,
  minFrameOf,
  store,
} from '../../store/store';
import { flyToRects, measuredRectOf, rectOf, toWorld } from '../canvas/canvas';
import { paintMulti, setSelected, startMarquee } from '../selection/selection';
import { closeTagPop } from '../tags/tags';
import { renderLinks } from '../links/links';
import { animateCards } from '../tidy/tidy-ui';
import { showToast } from '../shell/shell';
import { addCard } from '../cards/cards';
import { closeBoardPanel } from '../boards/boards';
import { maybeApplyPending, scheduleSave } from '../persistence/persistence';
import { frameStatus } from '../../status/status';
import { query } from '../../util/dom';
import { uid } from '../../util/id';
import { ICON_MORE, openFrameMenu } from '../minimize/frame-menu';
import { initSolo, syncSolo } from '../minimize/solo';
import {
  ICON_MINIMIZE,
  ICON_STYLE,
  initMinimize,
  isMinimized,
  paintTile,
  setMinimized,
  toggleMinimized,
  toggleTileStyle,
} from '../minimize/minimize-ui';
import { textWidth } from '../../util/text-width';

interface FramesEls {
  framesLayer: HTMLElement;
  dragTip: HTMLElement;
}

/** Size of a new frame. */
const FRAME_W = 320,
  FRAME_H = 180;
const ALT_KEY = /Mac|iPhone|iPad/.test(navigator.platform || '') ? 'Option' : 'Alt';

// v1 looked these up once at load; the markup is static, so looking them up
// once on first use finds the same elements.
let cached: FramesEls | null = null;

function els(): FramesEls {
  cached ??= {
    framesLayer: query('#frames', HTMLElement),
    dragTip: query('#drag-tip', HTMLElement),
  };
  return cached;
}

/** The title input of a frame element (createFrameEl always makes one; v1 failed on first use otherwise). */
function titleOf(el: Element): HTMLInputElement {
  const t = el.querySelector('.frame-title');
  if (!(t instanceof HTMLInputElement)) throw new TypeError('Frame element has no title input');
  return t;
}

/** The id of the frame element around `el`. v1 dereferenced `closest('.frame')` directly, so a missing one throws a TypeError there. */
function frameIdAround(el: Element): string {
  const frameEl = el.closest('.frame');
  if (!(frameEl instanceof HTMLElement)) throw new TypeError('No frame element around the target');
  return frameIdOf(frameEl);
}

/** createFrameEl sets data-id on every `.frame`, so it is always present. */
function frameIdOf(el: HTMLElement): string {
  return el.dataset.id ?? '';
}

function createFrameEl(fr: Frame): HTMLElement {
  const el = document.createElement('div');
  el.className = 'frame';
  el.dataset.id = fr.id;
  // The count, style button and body show only while the frame is minimized (paintTile).
  el.innerHTML =
    '<div class="frame-head"><input class="frame-title" type="text" maxlength="80" placeholder="Frame" aria-label="Frame title" spellcheck="false" autocomplete="off">' +
    '<span class="frame-badge" hidden></span>' +
    '<span class="tile-count"></span>' +
    '<button class="frame-min" type="button" aria-label="Minimize frame" title="Minimize frame (M)">' +
    ICON_MINIMIZE +
    '</button>' +
    '<button class="frame-style" type="button" aria-label="Show as chip" title="Show as chip">' +
    ICON_STYLE +
    '</button>' +
    // Delete frame is in this menu: a frame has no delete button (row 11B, as on the mockups).
    '<button class="frame-more" type="button" aria-label="Frame menu" title="Minimize, solo, status, delete" aria-haspopup="menu">' +
    ICON_MORE +
    '</button></div>' +
    '<div class="tile-body"><div class="tile-bar"></div><div class="tile-line"></div></div>';
  if (!canEdit()) titleOf(el).readOnly = true;
  els().framesLayer.appendChild(el);
  store.frameEls.set(fr.id, el);
  return el;
}

/**
 * Fits a title input to its text, so a chip tile is only as wide as its title
 * (an input's `size` counts characters, which leaves proportional text far
 * short of it). Measured again only when the text or the frame's look changes.
 */
function sizeTitle(input: HTMLInputElement): void {
  const text = input.value || input.placeholder;
  const look = input.closest('.frame')?.className ?? '';
  const key = look + '\n' + text;
  if (input.dataset.fit === key) return;
  input.dataset.fit = key;
  const cs = getComputedStyle(input);
  const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  input.style.width = Math.ceil(textWidth(text, cs.font) + pad + 2) + 'px';
}

/** Creates any missing frame element and brings every tile up to date. Writes only. */
export function paintTiles(): void {
  syncSolo();
  store.state.frames.forEach((fr) => {
    const el = store.frameEls.get(fr.id) || createFrameEl(fr);
    paintTile(fr, el);
    // Before measureTiles: a chip's width follows its title.
    const t = titleOf(el);
    if (document.activeElement !== t && t.value !== fr.title) t.value = fr.title;
    sizeTitle(t);
  });
}

/** Measures every minimized frame's tile. Call it with the other measurements, before any write. */
export function measureTiles(): void {
  const sizes = new Map<string, { w: number; h: number }>();
  store.minimized.forEach((id) => {
    const el = store.frameEls.get(id);
    if (el) sizes.set(id, { w: el.offsetWidth, h: el.offsetHeight });
  });
  // Replaced, not added to: a frame opened or deleted since drops out.
  store.tileSizes = sizes;
}

/** A minimized frame's tile: at the frame's top-left corner, at its last measured size. */
export function tileRect(fr: Frame): Rect {
  const s = store.tileSizes.get(fr.id);
  return { x: fr.x, y: fr.y, w: s ? s.w : 0, h: s ? s.h : 0 };
}

/** Where a frame is for a drop: its tile while minimized, otherwise its fitted box. */
function dropRect(
  fr: Frame,
  rect: RectOf,
  exclude?: ReadonlySet<string> | null,
  start?: Rect | null,
): Rect {
  return isMinimized(fr.id) ? tileRect(fr) : frameRect(fr, rect, hasCard, exclude, start);
}

/**
 * Draws every frame around its cards (a minimized one as its tile), marks the
 * selected frame, the drop target and the cards in a frame. Outside a drag or
 * drop it stores each open frame's fitted box in the board (so the saved
 * document follows the cards); a tile's box is never stored.
 */
export function renderFrames(rect?: RectOf): void {
  paintTiles();
  if (!rect) {
    rect = measuredRectOf();
    measureTiles();
  }
  const ids = new Set(store.state.frames.map((fr) => fr.id));
  store.frameEls.forEach((el, id) => {
    if (!ids.has(id)) {
      el.remove();
      store.frameEls.delete(id);
    }
  });
  const fd = store.frameDrop;
  store.state.frames.forEach((fr) => {
    // paintTiles has just made every frame's element.
    const el = store.frameEls.get(fr.id) as HTMLElement;
    let at: Point = fr;
    if (!isMinimized(fr.id)) {
      // A home frame keeps its dragged cards (it grows to fit) unless Alt takes them out.
      const r = frameRect(
        fr,
        rect,
        hasCard,
        fd && (fd.alt || !fd.homes.has(fr.id)) ? fd.exclude : null,
        fd && fd.start.get(fr.id),
      );
      // Rendering writes the fitted box back into the board: saved documents and
      // the lastSavedJson comparison depend on it. Same keys, so the order stays.
      if (!fd && !store.frameDragId) Object.assign(fr, r);
      el.style.width = r.w + 'px';
      el.style.height = r.h + 'px';
      at = r;
    }
    el.style.transform = `translate(${at.x}px, ${at.y}px)`;
    const t = titleOf(el);
    // v1-quirk: a focused title is left as typed, but a remote apply can still
    // replace the frame meanwhile (interacting() ignores `.frame-title` focus):
    // the next keystroke writes the typed title over the remote one, or, with
    // none, the typed text is lost on the first render after blur (bug 5).
    if (document.activeElement !== t && t.value !== fr.title) t.value = fr.title;
    sizeTitle(t);
    el.classList.toggle(
      'selected',
      !!store.selected && store.selected.type === 'frame' && store.selected.id === fr.id,
    );
    el.classList.toggle('drop', !!fd && !!fd.target && fd.target === fr.id);
  });
  const members = new Set(store.state.frames.flatMap((fr) => fr.cards));
  // A dropped frame changes how its cards look, never their own status.
  const inDropped = new Set<string>();
  store.state.frames.forEach((fr) => {
    if (frameStatus(fr) === 'dropped') fr.cards.forEach((id) => inDropped.add(id));
  });
  store.cardEls.forEach((el, id) => {
    el.classList.toggle('in-frame', members.has(id));
    el.classList.toggle('in-dropped', inDropped.has(id));
    el.classList.toggle('in-min', !!store.minimized.size && !!minFrameOf(id));
  });
}

/** Starts a frame drop for the cards `ids`, which have just started moving. */
export function beginFrameDrop(ids: readonly string[]): void {
  const exclude = new Set(ids);
  const start = new Map(
    store.state.frames.map((fr): [string, Rect] => [fr.id, dropRect(fr, rectOf)]),
  );
  const homes = new Set(
    store.state.frames.filter((fr) => fr.cards.some((id) => exclude.has(id))).map((fr) => fr.id),
  );
  // v1-quirk: v1 did not reset dropPoint and dropClient here. They are null
  // unless a drop is already running (two pointers dragging at once); carried
  // over so that case is unchanged too.
  const prev = store.frameDrop;
  store.frameDrop = {
    exclude,
    start,
    homes,
    target: null,
    point: prev ? prev.point : null,
    alt: false,
    client: prev ? prev.client : null,
  };
}

/** The smallest frame under the pointer, unless it is one the dragged cards came from. */
function dropDestination(fd: FrameDrop): Frame | null {
  const fr = fd.point
    ? frameAt(store.state.frames, fd.point.x, fd.point.y, (f) =>
        dropRect(f, rectOf, fd.exclude, fd.start.get(f.id)),
      )
    : null;
  return fr && !fd.homes.has(fr.id) ? fr : null;
}

/** Fills the drag tip with text and `<kbd>` keys; frame titles go in as text. */
function tipLine(...parts: (string | { key: string })[]): void {
  const { dragTip } = els();
  dragTip.textContent = '';
  parts.forEach((p) => {
    if (typeof p === 'string') dragTip.append(p);
    else {
      const k = document.createElement('kbd');
      k.textContent = p.key;
      dragTip.appendChild(k);
    }
  });
}

// `point` is fd.point, which both callers have just checked or set.
function paintFrameDrop(fd: FrameDrop, point: Point): void {
  const { dragTip } = els();
  const dest = dropDestination(fd);
  fd.target = dest ? dest.id : null;
  const leaving = fd.alt && !dest;
  fd.exclude.forEach((id) => {
    const ce = store.cardEls.get(id);
    if (ce) ce.classList.toggle('leaving', leaving && !!frameOfCard(id));
  });
  let show = true;
  if (dest)
    tipLine(
      'Move into ' + (dest.title.trim() ? '\u201c' + dest.title.trim() + '\u201d' : 'this frame'),
    );
  else if (!fd.homes.size) show = false;
  else if (fd.alt) tipLine('Release to take out of the frame');
  else {
    const outside = [...fd.homes].every((fid) => {
      const r = fd.start.get(fid);
      return !r || point.x < r.x || point.x > r.x + r.w || point.y < r.y || point.y > r.y + r.h;
    });
    if (outside) tipLine('Frame grows to fit \u00b7 hold ', { key: ALT_KEY }, ' to take it out');
    else show = false;
  }
  dragTip.hidden = !show;
  if (show && fd.client)
    dragTip.style.transform = `translate(${fd.client.x + 16}px, ${fd.client.y + 18}px)`;
  renderFrames();
}

/** Follows the pointer of a card drag: highlights the drop target and updates the drag tip. */
export function trackFrameDrop(ev: PointerEvent): void {
  const fd = store.frameDrop;
  if (!fd) return;
  const point = toWorld(ev.clientX, ev.clientY);
  fd.point = point;
  fd.client = { x: ev.clientX, y: ev.clientY };
  fd.alt = !!ev.altKey;
  paintFrameDrop(fd, point);
}

function onDropKey(e: KeyboardEvent): void {
  const fd = store.frameDrop;
  if (!fd || e.key !== 'Alt') return;
  e.preventDefault();
  fd.alt = e.type === 'keydown';
  if (fd.point) paintFrameDrop(fd, fd.point);
}

/** Ends the drop: moves the dragged cards into the target frame, or out of their frame with Alt. */
export function endFrameDrop(): void {
  const fd = store.frameDrop;
  if (!fd) return;
  const ids = [...fd.exclude];
  const dest = dropDestination(fd);
  ids.forEach((id) => {
    const home = frameOfCard(id);
    if (dest) {
      store.state.frames.forEach((fr) => {
        if (fr !== dest) fr.cards = fr.cards.filter((x) => x !== id);
      });
      if (!dest.cards.includes(id)) dest.cards.push(id);
    } else if (fd.alt && home) home.cards = home.cards.filter((x) => x !== id);
    const ce = store.cardEls.get(id);
    if (ce) ce.classList.remove('leaving');
  });
  store.frameDrop = null;
  els().dragTip.hidden = true;
  if (dest && isMinimized(dest.id)) {
    // The cards go behind the tile: they leave the selection, and their links reroute.
    const sel = store.selected;
    if (sel && sel.type === 'card' && ids.includes(sel.id))
      setSelected({ type: 'frame', id: dest.id });
    if (ids.some((id) => store.multi.has(id))) {
      store.multi = new Set([...store.multi].filter((id) => !ids.includes(id)));
      paintMulti();
    }
    renderLinks();
  } else renderFrames();
}

/** Takes the cards out of their frames, moving any that overlap the frame to its right. */
export function takeOutOfFrame(ids: readonly string[]): void {
  const groups = new Map<Frame, string[]>();
  ids.forEach((id) => {
    const fr = frameOfCard(id);
    if (fr) {
      fr.cards = fr.cards.filter((x) => x !== id);
      groups.set(fr, (groups.get(fr) || []).concat(id));
    }
  });
  if (!groups.size) return;
  const target = new Map(store.state.cards.map((c): [string, Point] => [c.id, { x: c.x, y: c.y }]));
  groups.forEach((gids, fr) => {
    const r = frameRect(fr, rectOf, hasCard);
    const rects = gids.map((id) => ({ id, ...rectOf(id) }));
    const overlaps = rects.some(
      (c) => c.x < r.x + r.w && c.x + c.w > r.x && c.y < r.y + r.h && c.y + c.h > r.y,
    );
    if (!overlaps) return;
    const minX = Math.min(...rects.map((c) => c.x));
    rects.forEach((c) => {
      // rectOf above has already thrown for an id with no card, so every id is in `target`.
      (target.get(c.id) as Point).x = Math.round(r.x + r.w + 40 + (c.x - minX));
    });
  });
  renderFrames();
  animateCards(target, () => {
    renderLinks();
    scheduleSave();
  });
  // v1-quirk: n counts every id passed in, including multi-selected cards
  // that were in no frame (bug 16).
  const n = ids.length;
  showToast(
    n === 1
      ? 'Took #' + (cardById(ids[0]) as Card).num + ' out of the frame'
      : 'Took ' + n + ' cards out of their frames',
    false,
  );
}

/** Frames the selected cards (or adds an empty frame in the middle of the view), selects it and focuses its title. */
export function addFrame(): void {
  if (!canEdit() || !store.loaded) return;
  // v1-quirk: `multi` is not pruned by a remote apply, so ids of cards
  // deleted remotely are stored in the frame until the next clean() (bug 13).
  const ids = store.multi.size
    ? [...store.multi]
    : store.selected && store.selected.type === 'card'
      ? [store.selected.id]
      : [];
  store.state.frames.forEach((fr) => {
    fr.cards = fr.cards.filter((x) => !ids.includes(x));
  });
  const fr: Frame = { id: uid(), title: '', x: 0, y: 0, w: FRAME_W, h: FRAME_H, cards: ids };
  if (!ids.length) {
    const r = query('#viewport', HTMLElement).getBoundingClientRect(),
      p = toWorld(r.left + r.width / 2, r.top + r.height / 2);
    fr.x = Math.round(p.x - FRAME_W / 2);
    fr.y = Math.round(p.y - FRAME_H / 2);
  }
  store.state.frames.push(fr);
  renderFrames();
  setSelected({ type: 'frame', id: fr.id });
  const el = store.frameEls.get(fr.id);
  if (el) requestAnimationFrame(() => titleOf(el).focus());
  scheduleSave();
}

/** Flies the view to the frame, or to its tile while minimized, and selects it. */
export function goToFrame(id: string): void {
  const fr = frameById(id);
  if (!fr) return;
  flyToRects([isMinimized(id) ? tileRect(fr) : frameRect(fr, rectOf, hasCard)]);
  setSelected({ type: 'frame', id });
}

/** Deletes the frame; its cards stay. */
export function deleteFrame(id: string): void {
  if (!canEdit()) return;
  store.state.frames = store.state.frames.filter((fr) => fr.id !== id);
  if (store.selected && store.selected.id === id) store.selected = null;
  // A minimized frame's cards come back into view, so their links reroute.
  // It stays in `minimized` until the next save of that record: an undo brings it back minimized.
  // So does every frame Solo minimized, if this was the Solo frame (syncSolo ends it).
  if (isMinimized(id) || store.solo) renderLinks();
  else renderFrames();
  scheduleSave();
}

function startFrameDrag(e: PointerEvent, fr: Frame, el: HTMLElement): void {
  const cards = fr.cards.map((id) => cardById(id)).filter((c): c is Card => !!c);
  const start = new Map(cards.map((c): [string, Point] => [c.id, { x: c.x, y: c.y }]));
  const sx = e.clientX,
    sy = e.clientY,
    ox = fr.x,
    oy = fr.y;
  let moved = false;
  el.setPointerCapture(e.pointerId);
  const move = (ev: PointerEvent): void => {
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
    if (!moved) {
      moved = true;
      store.frameDragId = fr.id;
      el.classList.add('dragging');
    }
    const dx = (ev.clientX - sx) / store.view.k,
      dy = (ev.clientY - sy) / store.view.k;
    fr.x = Math.round(ox + dx);
    fr.y = Math.round(oy + dy);
    cards.forEach((c) => {
      // Every card in `cards` has an entry in `start`.
      const p = start.get(c.id) as Point;
      c.x = Math.round(p.x + dx);
      c.y = Math.round(p.y + dy);
      const ce = store.cardEls.get(c.id);
      if (!ce) return;
      const pos = `translate(${c.x}px, ${c.y}px)`;
      ce.style.transform = pos;
      ce.style.setProperty('--pos', pos);
    });
    renderLinks();
  };
  const up = (): void => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.classList.remove('dragging');
    if (moved) {
      store.frameDragId = null;
      renderFrames();
      scheduleSave();
    }
    maybeApplyPending();
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

/**
 * Registers the Alt capture listeners on window, then the frame layer's
 * listeners and the add-frame button, in v1's order. v1 registered the Alt
 * listeners a little earlier in the same section, with only function
 * definitions between them and the rest, so registering them here together
 * keeps every listener's position among those on its target.
 */
export function initFrames(): void {
  const { framesLayer } = els();
  window.addEventListener('keydown', onDropKey, true);
  window.addEventListener('keyup', onDropKey, true);

  framesLayer.addEventListener('pointerdown', (e) => {
    if (!(e.target instanceof Element)) return;
    const el = e.target.closest('.frame');
    if (!(el instanceof HTMLElement)) return;
    e.stopPropagation();
    closeBoardPanel();
    if (store.editingTag) closeTagPop();
    const fr = frameById(frameIdOf(el));
    if (!fr) return;
    if (e.target.closest('input, button')) {
      if (!(store.selected && store.selected.id === fr.id))
        setSelected({ type: 'frame', id: fr.id });
      return;
    }
    // v1-quirk: Shift-pointerdown on a frame starts a marquee and returns, so a
    // frame can't be Shift-selected or dragged (bugs.md bug 39).
    if (e.shiftKey && !store.readOnly && e.button === 0) {
      startMarquee(e);
      return;
    }
    const a = document.activeElement;
    // Focus is only ever on an HTML or SVG element here, both of which have blur().
    if (a && a !== document.body && (a instanceof HTMLElement || a instanceof SVGElement)) a.blur();
    setSelected({ type: 'frame', id: fr.id });
    if (canEdit() && e.button === 0) startFrameDrag(e, fr, el);
  });
  framesLayer.addEventListener('dblclick', (e) => {
    if (!(e.target instanceof Element)) return;
    const el = e.target.closest('.frame');
    // A double click on a tile opens the frame instead of adding a card to it.
    if (
      el instanceof HTMLElement &&
      el.classList.contains('min') &&
      !e.target.closest('input, button')
    ) {
      e.stopPropagation();
      setMinimized(frameIdOf(el), false);
      return;
    }
    if (
      !(el instanceof HTMLElement) ||
      e.target.closest('input, button') ||
      !canEdit() ||
      !store.loaded
    )
      return;
    e.stopPropagation();
    const fr = frameById(frameIdOf(el));
    if (!fr) return;
    const p = toWorld(e.clientX, e.clientY);
    addCard(p.x - CARD_W / 2, p.y - 24);
    const card: Card | undefined = store.state.cards[store.state.cards.length - 1];
    if (card) {
      fr.cards.push(card.id);
      renderFrames();
      scheduleSave();
    }
  });
  framesLayer.addEventListener('input', (e) => {
    const t = e.target;
    // Only the title inputs in this layer fire input events.
    if (!(t instanceof HTMLInputElement) || !t.classList.contains('frame-title')) return;
    // A read-only title can still get an input event from the browser's undo.
    if (!canEdit()) return;
    const fr = frameById(frameIdAround(t));
    if (!fr) return;
    fr.title = t.value;
    sizeTitle(t);
    // A tile's width follows its title, and links end on its edge.
    if (isMinimized(fr.id)) renderLinks();
    scheduleSave();
  });
  framesLayer.addEventListener('keydown', (e) => {
    const t = e.target;
    if (
      t instanceof HTMLElement &&
      t.classList.contains('frame-title') &&
      (e.key === 'Enter' || e.key === 'Escape')
    ) {
      e.preventDefault();
      t.blur();
    }
  });
  // v1-quirk: this applies a parked remote update after a title edit, but
  // interacting() never treats a focused title as busy, so one can also land
  // while the title is being typed (bug 5).
  framesLayer.addEventListener('focusout', () => setTimeout(maybeApplyPending, 0));
  framesLayer.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const more = e.target.closest('.frame-more');
    if (more instanceof HTMLElement) {
      openFrameMenu(frameIdAround(more), more, deleteFrame);
      return;
    }
    const min = e.target.closest('.frame-min, .frame-style');
    if (min) {
      if (min.classList.contains('frame-min')) toggleMinimized(frameIdAround(min));
      else toggleTileStyle(frameIdAround(min));
    }
  });
  query('#add-frame', HTMLButtonElement).addEventListener('click', addFrame);
  initMinimize(framesLayer);
  initSolo();
}
