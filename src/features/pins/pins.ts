// Pins: an image card's picture, its markers (points and boxes) and their
// numbered notes, annotate mode (placing, moving and resizing markers),
// dragging a link out of a marker, and marker hover (docs/architecture/modules.md
// section 5.8). Marker positions are fractions of the image box, so they
// follow the card at any width.
import type { Card, Pin, PinRect, PinRef } from '../../schema/types';
import type { PinRectOf } from '../../geometry/measure';
import { canEdit, cardById, pinOf, store } from '../../store/store';
import { openForDrag } from '../crosslinks/panel';
import { addLink, dragLine, refreshHighlights, renderLinks } from '../links/links';
import { setSelected } from '../selection/selection';
import { assetUrl } from '../images/images';
import { autosize, updateCardEl } from '../cards/cards';
import { maybeApplyPending, scheduleSave } from '../persistence/persistence';
import { uid } from '../../util/id';

const PIN_DEL = '<svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3L3 9"/></svg>';

/**
 * Render caches as v1 kept them: an expando on the `.pins` and `.pin-notes`
 * elements holding the signature of what they last drew (private feature
 * state, modules.md section 4). Only this module reads or writes `_sig`.
 */
interface SigCache {
  _sig?: string;
}

// The marker and note elements of the hovered pin, which carry `.hot`. A
// private DOM cache (modules.md section 4): only setHotPin reads or writes it,
// like links' private hoverOutTimer.
let hotPinEls: Element[] = [];

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

/** Escapes an id for an attribute selector; without CSS.escape, only `"` and `\` are escaped, as v1 did. */
function cssId(v: string): string {
  return window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&');
}

function pinEl(m: Pin): HTMLDivElement {
  const p = document.createElement('div');
  p.className = 'pin ' + (m.w ? 'box' : 'pt');
  p.dataset.pin = m.id;
  placePinEl(p, m);
  const n = document.createElement('span');
  n.className = 'pin-n';
  n.textContent = String(m.n);
  p.appendChild(n);
  if (m.w) {
    const rs = document.createElement('span');
    rs.className = 'pin-rs';
    p.appendChild(rs);
  }
  return p;
}

function placePinEl(p: HTMLElement, m: Pin): void {
  p.style.left = m.x * 100 + '%';
  p.style.top = m.y * 100 + '%';
  if (m.w) {
    p.style.width = m.w * 100 + '%';
    // A box pin has both w and h (clean() and startAnnotate set them together);
    // without h this gives 'NaN%', which the browser ignores, as in v1.
    p.style.height = (m.h as number) * 100 + '%';
  }
}

function noteEl(m: Pin): HTMLLIElement {
  const li = document.createElement('li');
  li.className = 'pn';
  li.dataset.pin = m.id;
  const n = document.createElement('button');
  n.type = 'button';
  n.className = 'pn-n';
  n.title = 'Copy reference';
  n.textContent = String(m.n);
  const t = document.createElement('textarea');
  t.className = 'pn-text';
  t.rows = 1;
  t.placeholder = 'Describe this spot';
  t.setAttribute('aria-label', 'Note ' + m.n);
  if (!canEdit()) t.readOnly = true;
  const d = document.createElement('button');
  d.type = 'button';
  d.className = 'pn-del';
  d.title = 'Delete marker';
  d.setAttribute('aria-label', 'Delete marker ' + m.n);
  d.innerHTML = PIN_DEL;
  li.append(n, t, d);
  return li;
}

/**
 * Shows or hides the card's image box and draws its picture, markers and
 * notes. Markers and notes are rebuilt only when their signature changes;
 * note text is written only into notes that don't have focus.
 */
export function renderImage(el: HTMLElement, card: Card): void {
  // Every card element has these (createCardEl's markup); v1 failed on first use otherwise.
  const box = el.querySelector('.img-box') as HTMLElement,
    notes = el.querySelector('.pin-notes') as HTMLElement & SigCache;
  const image = card.image;
  const has = !!image;
  box.hidden = !has;
  el.classList.toggle('has-image', has);
  if (!image) {
    if (notes.firstChild) {
      notes.textContent = '';
      notes._sig = '';
    }
    el.classList.remove('many-notes', 'annotating');
    return;
  }
  const img = box.querySelector('img') as HTMLImageElement;
  // The asset id is the cache key, so the picture loads only when it changes.
  if (img.dataset.asset !== image.asset) {
    img.dataset.asset = image.asset;
    box.classList.remove('broken');
    img.onload = () => {
      box.classList.remove('broken');
      renderLinks();
    };
    img.onerror = () => {
      box.classList.add('broken');
    };
    img.src = assetUrl(image.asset);
  }
  box.style.aspectRatio = image.w && image.h ? image.w + ' / ' + image.h : '16 / 9';
  const isAnn = store.annotating === card.id;
  el.classList.toggle('annotating', isAnn);
  (box.querySelector('.annot-btn') as HTMLElement).textContent = isAnn ? 'Done' : 'Annotate';
  const marks = card.marks || [];
  const pins = box.querySelector('.pins') as HTMLElement & SigCache;
  const sig = JSON.stringify(marks.map((m) => [m.id, m.n, m.x, m.y, m.w || 0, m.h || 0]));
  if (pins._sig !== sig) {
    pins._sig = sig;
    pins.textContent = '';
    marks.forEach((m) => pins.appendChild(pinEl(m)));
  }
  // The read-only flag is part of the key because noteEl sets readOnly on the textareas.
  const nsig = JSON.stringify(marks.map((m) => m.id + ':' + m.n)) + String(!canEdit());
  if (notes._sig !== nsig) {
    notes._sig = nsig;
    notes.textContent = '';
    marks.forEach((m) => notes.appendChild(noteEl(m)));
  }
  el.classList.toggle('many-notes', marks.length > 3);
  [...notes.children].forEach((li, i) => {
    const m = marks[i];
    if (!m) return;
    li.classList.toggle('extra', i >= 3);
    // Every note element has a textarea (noteEl).
    const t = li.querySelector('.pn-text') as HTMLTextAreaElement;
    if (document.activeElement !== t && t.value !== m.note) t.value = m.note;
    autosize(t);
  });
  (el.querySelector('.notes-more span') as HTMLElement).textContent = el.classList.contains(
    'notes-open',
  )
    ? 'Show fewer notes'
    : 'Show all ' + marks.length + ' notes';
  paintPins(el, card);
}

/** Marks the selected pin's marker on this card with `.sel`. */
export function paintPins(el: HTMLElement, card: Card): void {
  // Markers are divs (pinEl).
  el.querySelectorAll<HTMLElement>('.pin').forEach((p) =>
    p.classList.toggle(
      'sel',
      !!store.selPin && store.selPin.card === card.id && store.selPin.pin === p.dataset.pin,
    ),
  );
}

/** Enters annotate mode on this card (null: leaves it) and selects the card if it is not already selected. */
export function setAnnotating(id: string | null): void {
  const prev = store.annotating;
  store.annotating = id;
  store.selPin = null;
  // The card being left first, then the card entered.
  [prev, id].forEach((cid) => {
    const c = cid && cardById(cid),
      el = cid && store.cardEls.get(cid);
    if (c && el) renderImage(el, c);
  });
  // setSelected would call back here with null for any other card; `annotating`
  // is already this card, so it doesn't.
  if (id && !(store.selected && store.selected.type === 'card' && store.selected.id === id))
    setSelected({ type: 'card', id });
  if (id) {
    const el = store.cardEls.get(id);
    if (el) el.style.zIndex = String(++store.zTop);
  }
}

/** Adds a point pin at (x, y) (fractions of the image box, clamped to 0..1) with the card's next number. */
export function newPin(card: Card, x: number, y: number): Pin {
  card.marks = card.marks || [];
  card.mseq = Math.max(+(card.mseq as number) || 0, ...card.marks.map((m) => m.n)) + 1;
  const m: Pin = { id: uid(), n: card.mseq, x: clamp(x, 0, 1), y: clamp(y, 0, 1), note: '' };
  card.marks.push(m);
  return m;
}

/** Removes the pin and every link end attached to it (no-op when view-only or there is no such card). */
export function deletePin(cardId: string, pinId: string): void {
  const card = cardById(cardId);
  if (!card || !card.marks || !canEdit()) return;
  card.marks = card.marks.filter((m) => m.id !== pinId);
  // The link stays, attached to the card's side instead.
  store.state.links.forEach((l) => {
    if (l.a === cardId && l.am === pinId) delete l.am;
    if (l.b === cardId && l.bm === pinId) delete l.bm;
  });
  if (store.selPin && store.selPin.pin === pinId) store.selPin = null;
  if (store.hoverPin && store.hoverPin.pin === pinId) store.hoverPin = null;
  updateCardEl(card);
  renderLinks();
  scheduleSave();
}

/** Focuses the pin's note on the next frame, first opening the notes list if the note is collapsed. */
export function focusNote(el: HTMLElement, pinId: string): void {
  const li = el.querySelector('.pn[data-pin="' + cssId(pinId) + '"]');
  if (!li) return;
  if (li.classList.contains('extra')) {
    el.classList.add('notes-open');
    // Card elements always carry data-id (createCardEl).
    const c = cardById(el.dataset.id as string);
    if (c) renderImage(el, c);
  }
  requestAnimationFrame(() => {
    const t = li.querySelector<HTMLElement>('.pn-text');
    if (t) t.focus();
    renderLinks();
  });
}

/** Flashes the pin's marker on the card's image. */
export function flashPin(card: Card, pin: Pin): void {
  const el = store.cardEls.get(card.id);
  if (!el) return;
  const p = el.querySelector<HTMLElement>('.pin[data-pin="' + cssId(pin.id) + '"]');
  if (!p) return;
  p.classList.remove('flash');
  // Forces a reflow so the animation restarts when the class goes back on.
  void p.offsetWidth;
  p.classList.add('flash');
  setTimeout(() => p.classList.remove('flash'), 1500);
}

/**
 * Handles a press on the image box in annotate mode: on a marker it moves it
 * (or resizes a box from its corner); elsewhere a click adds a point and a
 * drag draws a box. Positions are rounded to 1e-4 on release.
 */
export function startAnnotate(
  e: PointerEvent,
  id: string,
  el: HTMLElement,
  pinT: HTMLElement | null,
): void {
  e.preventDefault();
  e.stopPropagation();
  const card = cardById(id);
  if (!card) return;
  // Every card element has an image box (createCardEl's markup).
  const box = el.querySelector('.img-box') as HTMLElement,
    r = box.getBoundingClientRect();
  const fx = (cx: number): number => clamp((cx - r.left) / r.width, 0, 1),
    fy = (cy: number): number => clamp((cy - r.top) / r.height, 0, 1);
  const sx = e.clientX,
    sy = e.clientY;
  let moved = false,
    m: Pin | null = null,
    start: Pin | null = null,
    // The pressed marker; each move looks the marker up again, as v1 did,
    // since a new box is only drawn on the first move.
    pel: HTMLElement | null = null;
  // A press on a marker comes from an element inside it.
  const kind = pinT ? ((e.target as Element).closest('.pin-rs') ? 'resize' : 'move') : 'new';
  if (pinT) {
    // Markers always carry data-pin (pinEl).
    m = pinOf(id, pinT.dataset.pin as string);
    if (!m) return;
    start = Object.assign({}, m);
    pel = pinT;
    store.selPin = { card: id, pin: m.id };
    paintPins(el, card);
  }
  box.setPointerCapture(e.pointerId);
  const move = (ev: PointerEvent): void => {
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
    if (!moved) {
      moved = true;
      store.pinDrag = true;
    }
    const dx = (ev.clientX - sx) / r.width,
      dy = (ev.clientY - sy) / r.height;
    if (kind === 'move') {
      // m and start are set for 'move' and 'resize' (the pinT branch above).
      const p = m as Pin,
        s = start as Pin;
      p.x = clamp(s.x + dx, 0, 1 - (p.w || 0));
      p.y = clamp(s.y + dy, 0, 1 - (p.h || 0));
    } else if (kind === 'resize') {
      const p = m as Pin,
        s = start as Pin;
      // Only box markers have the resize corner (pinEl), so w and h are set.
      // The 0.02 minimum is this gesture's own; clean() uses 0.01.
      p.w = clamp((s.w as number) + dx, 0.02, 1 - p.x);
      p.h = clamp((s.h as number) + dy, 0.02, 1 - p.y);
    } else {
      // A box is created on the first move past the threshold, so a click makes a point.
      if (!m) {
        m = newPin(card, fx(sx), fy(sy));
        m.w = 0.02;
        m.h = 0.02;
        store.selPin = { card: id, pin: m.id };
        renderImage(el, card);
      }
      m.x = Math.min(fx(sx), fx(ev.clientX));
      m.y = Math.min(fy(sy), fy(ev.clientY));
      m.w = Math.max(0.02, Math.abs(fx(ev.clientX) - fx(sx)));
      m.h = Math.max(0.02, Math.abs(fy(ev.clientY) - fy(sy)));
      m.w = Math.min(m.w, 1 - m.x);
      m.h = Math.min(m.h, 1 - m.y);
    }
    const cur = m as Pin;
    pel = el.querySelector<HTMLElement>('.pin[data-pin="' + cssId(cur.id) + '"]');
    if (pel) placePinEl(pel, cur);
    renderLinks();
  };
  const up = (): void => {
    box.removeEventListener('pointermove', move);
    box.removeEventListener('pointerup', up);
    box.removeEventListener('pointercancel', up);
    store.pinDrag = false;
    if (kind === 'new' && !moved) {
      m = newPin(card, fx(sx), fy(sy));
      store.selPin = { card: id, pin: m.id };
    }
    if (m && (moved || kind === 'new')) {
      m.x = Math.round(m.x * 10000) / 10000;
      m.y = Math.round(m.y * 10000) / 10000;
      if (m.w) {
        m.w = Math.round(m.w * 10000) / 10000;
        // A box pin has h whenever it has w (see placePinEl).
        m.h = Math.round((m.h as number) * 10000) / 10000;
      }
      updateCardEl(card);
      renderLinks();
      scheduleSave();
      if (kind === 'new') focusNote(el, m.id);
    }
    maybeApplyPending();
  };
  box.addEventListener('pointermove', move);
  box.addEventListener('pointerup', up);
  box.addEventListener('pointercancel', up);
}

/** Drags a new link out of a pin's marker; dropped on another card, links the pin to it. */
export function startPinConnect(e: PointerEvent, cardId: string, pinT: HTMLElement): void {
  const pid = pinT.dataset.pin;
  dragLine(
    e,
    pinT,
    cardId,
    null,
    (target, side, tpin) => addLink(cardId, target, null, side, pid, tpin),
    pid,
    (line) => openForDrag(cardId, line),
  );
}

/** Marks the hovered pin's marker and note with `.hot` (null: none) and refreshes link highlights when the hovered pin changes. */
export function setHotPin(cardEl: HTMLElement | null, pinId: string | null): void {
  hotPinEls.forEach((x) => x.classList.remove('hot'));
  hotPinEls = [];
  // Card elements always carry data-id (createCardEl).
  const next: PinRef | null =
    cardEl && pinId ? { card: cardEl.dataset.id as string, pin: pinId } : null;
  // The same test as for `next`, repeated so that TypeScript narrows both.
  if (cardEl && pinId) {
    hotPinEls = [...cardEl.querySelectorAll('[data-pin="' + cssId(pinId) + '"]')];
    hotPinEls.forEach((x) => x.classList.add('hot'));
  }
  // v1-quirk: pins are compared by card id + pin id concatenated, so two
  // different pins whose ids concatenate to the same string (card "ab" pin
  // "c", card "a" pin "bc") count as unchanged and highlights aren't refreshed.
  // Only reachable with hand-written ids; uid() ids all have 10 characters.
  const changed =
    (next && next.card + next.pin) !== (store.hoverPin && store.hoverPin.card + store.hoverPin.pin);
  store.hoverPin = next;
  if (changed) refreshHighlights();
}

/** A pin's rectangle in world coordinates, or null when it can't be measured (no card, element, pin or visible image box). */
export function pinRect(cardId: string, pinId: string): PinRect | null {
  const c = cardById(cardId),
    el = store.cardEls.get(cardId),
    m = pinOf(cardId, pinId);
  if (!c || !el || !m) return null;
  const box = measureBox(el);
  return box && pinInBox(c, m, box);
}

type BoxSize = { left: number; top: number; w: number; h: number };

/** The card's image box, relative to the card, or null without a visible one. */
function measureBox(el: HTMLElement): BoxSize | null {
  const box = el.querySelector<HTMLElement>('.img-box');
  if (!box || box.hidden) return null;
  return { left: box.offsetLeft, top: box.offsetTop, w: box.offsetWidth, h: box.offsetHeight };
}

function pinInBox(c: Card, m: Pin, box: BoxSize): PinRect {
  const bx = c.x + box.left,
    by = c.y + box.top,
    bw = box.w,
    bh = box.h;
  return m.w
    ? // A box pin has h whenever it has w (see placePinEl).
      { x: bx + m.x * bw, y: by + m.y * bh, w: m.w * bw, h: (m.h as number) * bh, box: true }
    : { x: bx + m.x * bw, y: by + m.y * bh, w: 0, h: 0, box: false };
}

/**
 * A `pinRect` that measures every image box now, once, and then answers from
 * those sizes, for the same reason as canvas's `measuredRectOf`.
 */
export function measuredPinRect(): PinRectOf {
  const boxes = new Map<string, BoxSize | null>();
  store.state.cards.forEach((c) => {
    const el = c.image ? store.cardEls.get(c.id) : undefined;
    if (el) boxes.set(c.id, measureBox(el));
  });
  return (cardId, pinId) => {
    const c = cardById(cardId),
      el = store.cardEls.get(cardId),
      m = pinOf(cardId, pinId);
    if (!c || !el || !m) return null;
    // A card measured as image-less has no box, as pinRect would find.
    const box = boxes.has(cardId) ? boxes.get(cardId) : measureBox(el);
    return box ? pinInBox(c, m, box) : null;
  };
}
