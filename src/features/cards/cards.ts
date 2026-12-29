// Cards: each card's element and its rendering, adding and deleting cards,
// dragging one card or a multi-selection, resizing, copying a card's reference,
// jumping to a card, and the card layer's delegated listeners
// (docs/architecture/modules.md section 5.4). Images and pins inside a card are
// in src/features/pins, tags' popover in src/features/tags.
import type { Card, Pin, Point, Tag } from '../../schema/types';
import { CARD_W, IMG_MAX_W, MAX_W, MIN_W, PALETTE } from '../../schema/constants';
import { cardType } from '../../schema/tags';
import { matchesFilter } from '../../filter/filter';
import { cardStatus, setCardStatus } from '../../status/status';
import { canEdit, cardById, pinOf, store } from '../../store/store';
import { applyView, freeWidth, syncAll, toWorld } from '../canvas/canvas';
import { refreshHighlights, renderLinks, startConnect } from '../links/links';
import { beginFrameDrop, endFrameDrop, takeOutOfFrame, trackFrameDrop } from '../frames/frames';
import { revealCard } from '../minimize/minimize-ui';
import {
  deletePin,
  renderImage,
  setAnnotating,
  setHotPin,
  startAnnotate,
  startPinConnect,
} from '../pins/pins';
import { setMulti, setSelected } from '../selection/selection';
import { closeTagPop, openTagPop } from '../tags/tags';
import { showToast } from '../shell/shell';
import { closeBoardPanel } from '../boards/boards';
import { toggleComments } from '../comments/popover';
import { toggleCrosslinks } from '../crosslinks/panel';
import { PIN_HTML, renderPin } from '../crosslinks/pin';
import { TAB_HTML, renderTab, watchTab } from '../comments/tab';
import { openStatusMenu } from '../status/status-ui';
import { maybeApplyPending, scheduleSave } from '../persistence/persistence';
import { query } from '../../util/dom';
import { copyPicture } from '../images/copy-picture';
import { copyText } from '../../util/clipboard';
import { uid } from '../../util/id';
import { sourceOffset } from '../../markdown/locate';
import { parseMarkdown } from '../../markdown/markdown';
import {
  continueList,
  indentItems,
  insertLink,
  toggleTask,
  wrapSelection,
} from '../../markdown/edit';
import type { TextEdit } from '../../markdown/edit';
import { CONTRIBUTED_HTML } from './contributed';
import { renderMarkdown } from './markdown-view';

interface CardsEls {
  viewport: HTMLElement;
  cardsLayer: HTMLElement;
}

/**
 * The tag render cache as v1 kept it: an expando on the card element holding
 * the signature of the tags it last drew (private feature state, modules.md
 * section 4). Only renderTags reads or writes `_tagSig`.
 */
interface TagSigCache {
  _tagSig?: string;
}

/** The description text the formatted view last drew, kept on the view element (private feature state). */
interface MdSrcCache {
  _mdSrc?: string;
}

// v1 looked these up once at load; the markup is static, so looking them up
// once on first use finds the same elements.
let cached: CardsEls | null = null;

function els(): CardsEls {
  cached ??= {
    viewport: query('#viewport', HTMLElement),
    cardsLayer: query('#cards', HTMLElement),
  };
  return cached;
}

/**
 * The height of an element's content. The description grows to fill a card
 * taller than its content, and a grown box's scrollHeight is the box, not the
 * text, so growth is off while it is read. Titles and image notes grow in
 * width instead: turning that off would measure them wider than they are.
 */
function contentHeight(el: HTMLElement): number {
  if (!el.matches('.desc, .desc-view')) return el.scrollHeight;
  el.style.flex = 'none';
  const h = el.scrollHeight;
  el.style.flex = '';
  return h;
}

/** Sizes a textarea to its content (no-op while hidden); a description also sets `.clamped` on its card (setClamped). */
export function autosize(t: HTMLTextAreaElement): void {
  if (t.offsetParent === null) return;
  t.style.height = 'auto';
  const h = contentHeight(t);
  t.style.height = h + 'px';
  // A description is always inside its card (createCardEl).
  if (t.classList.contains('desc')) setClamped(t.closest('.card') as HTMLElement, t, h);
}

/**
 * Sets `.clamped` on the card when its description, `h` px tall, is past three
 * lines and taller than the room the clamped card leaves it: a card resized
 * past its text shows it all and needs no "Show more". The room is read with
 * the card clamped and closed; a card without a saved height leaves three
 * lines, and a description being typed is not clamped, so neither is read.
 */
function setClamped(el: HTMLElement, box: HTMLElement, h: number): void {
  const lh = parseFloat(getComputedStyle(box).lineHeight) || 20;
  let clamped = h > lh * 3 + 2;
  if (clamped && el.style.minHeight && document.activeElement !== box) {
    const open = el.classList.contains('desc-open');
    el.classList.add('clamped');
    el.classList.remove('desc-open');
    clamped = h > box.clientHeight + 1;
    el.classList.toggle('desc-open', open);
  }
  el.classList.toggle('clamped', clamped);
}

/** Opens or collapses the card's description. */
export function toggleDesc(el: HTMLElement, open: boolean): void {
  el.classList.toggle('desc-open', open);
  // Every card element has the button and its label (createCardEl).
  const b = el.querySelector('.desc-more') as HTMLElement;
  b.setAttribute('aria-expanded', String(open));
  (b.querySelector('span') as HTMLElement).textContent = open ? 'Show less' : 'Show more';
  renderLinks();
}

/**
 * Draws the description's formatted view (only when its text changed) and
 * shows it in place of the textarea when there is text. A description being
 * edited is left alone unless `blurred` (its focusout, where focus has not
 * moved yet). Past three lines the view clamps the card, as the textarea does
 * (setClamped).
 */
function renderDesc(el: HTMLElement, card: Card, blurred = false): void {
  // Every card element has both (createCardEl).
  const desc = el.querySelector('.desc') as HTMLTextAreaElement,
    view = el.querySelector('.desc-view') as HTMLElement & MdSrcCache;
  if (!blurred && document.activeElement === desc) return;
  el.classList.remove('desc-edit');
  const md = card.desc.trim() !== '';
  el.classList.toggle('md', md);
  if (view._mdSrc !== card.desc) {
    view._mdSrc = card.desc;
    renderMarkdown(view, parseMarkdown(card.desc), !canEdit());
  }
  if (md && view.offsetParent !== null) setClamped(el, view, contentHeight(view));
}

/** Swaps the formatted view for the textarea and puts the caret at the end of the text. */
function editDesc(el: HTMLElement): void {
  if (!canEdit()) return;
  const desc = el.querySelector('.desc') as HTMLTextAreaElement;
  el.classList.add('desc-edit');
  autosize(desc);
  desc.focus();
  desc.setSelectionRange(desc.value.length, desc.value.length);
}

/** The text node and character at a point of the page, or null. */
function textAt(x: number, y: number): { node: Node; at: number } | null {
  // Older Safari has only the second of these.
  if (typeof document.caretPositionFromPoint === 'function') {
    const p = document.caretPositionFromPoint(x, y);
    return p && { node: p.offsetNode, at: p.offset };
  }
  const r = document.caretRangeFromPoint(x, y);
  return r && { node: r.startContainer, at: r.startOffset };
}

/** Where in the description's text a point of its formatted view is; the end when that can't be told. */
function descOffsetAt(view: HTMLElement, src: string, x: number, y: number): number {
  const hit = textAt(x, y);
  const runs: string[] = [];
  let run = -1;
  const walk = document.createTreeWalker(view, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n === hit?.node) run = runs.length;
    runs.push(n.nodeValue ?? '');
  }
  return hit && run !== -1 ? sourceOffset(src, runs, run, hit.at) : src.length;
}

/**
 * Opens the description for editing with the caret where the formatted view
 * was clicked. The raw text can be much taller than the view (addresses, table
 * marks), so when the caret would be off screen the board moves to bring it
 * back under the pointer.
 */
function editDescAt(el: HTMLElement, view: HTMLElement, e: MouseEvent): void {
  const desc = el.querySelector('.desc') as HTMLTextAreaElement;
  const at = descOffsetAt(view, desc.value, e.clientX, e.clientY);
  el.classList.add('desc-edit');
  autosize(desc);
  desc.focus({ preventScroll: true });
  desc.setSelectionRange(at, at);
  // The text up to the caret, in a copy: a textarea can't say where its caret is.
  const probe = desc.cloneNode() as HTMLTextAreaElement;
  probe.removeAttribute('id');
  probe.style.height = 'auto';
  probe.value = desc.value.slice(0, at);
  desc.after(probe);
  const h = contentHeight(probe);
  probe.remove();
  const y = desc.getBoundingClientRect().top + h * store.view.k;
  const vr = els().viewport.getBoundingClientRect();
  if (y > vr.top + 24 && y < vr.bottom - 24) return;
  store.view.y += e.clientY - y;
  applyView();
}

/** Applies a markdown editing helper's change to the description and saves it like typing. */
function applyEdit(t: HTMLTextAreaElement, edit: TextEdit): void {
  t.setRangeText(edit.insert, edit.from, edit.to);
  t.setSelectionRange(edit.selStart, edit.selEnd);
  t.dispatchEvent(new Event('input', { bubbles: true }));
}

/** Creates the card's element in the card layer and registers it in `cardEls`. */
export function createCardEl(card: Card): HTMLElement {
  const el = document.createElement('div');
  el.className = 'card enter';
  el.dataset.id = card.id;
  el.innerHTML =
    '<div class="from" title="Added by an AI agent" hidden>' +
    CONTRIBUTED_HTML +
    '</div>' +
    '<div class="grip" aria-hidden="true"></div>' +
    // The state sits right before the number: "● Focus · #3" (row 11C).
    '<div class="card-meta"><span class="card-state" hidden></span>' +
    '<button class="card-num" type="button" title="Copy reference"></button></div>' +
    '<div class="type-row"></div>' +
    '<div class="card-head">' +
    '<button class="check" type="button" role="checkbox" aria-checked="false" aria-label="Mark card as done"><svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7"/></svg></button>' +
    '<textarea class="title" rows="1" placeholder="Untitled card" aria-label="Card title" spellcheck="false"></textarea>' +
    '<button class="card-out" type="button" aria-label="Take out of frame" title="Take out of frame"><svg viewBox="0 0 16 16"><path d="M7 3.5H3.5v9h9V9M9.5 3h3.5v3.5M13 3L8 8"/></svg></button>' +
    '<button class="card-del" type="button" aria-label="Delete card" title="Delete card"><svg viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5"/></svg></button>' +
    '</div>' +
    '<div class="img-box" hidden><img alt=""><span class="img-msg">Image unavailable</span><div class="pins"></div>' +
    '<div class="img-btns"><button class="img-copy" type="button" title="Copy picture (Ctrl/Cmd+C)">Copy</button>' +
    '<button class="annot-btn" type="button">Annotate</button></div><span class="annot-hint">Click: point \u00b7 Drag: box \u00b7 Esc: done</span></div>' +
    '<textarea class="desc" rows="1" placeholder="Add a description" aria-label="Card description"></textarea>' +
    '<div class="desc-view" tabindex="0" aria-label="Card description"></div>' +
    '<button class="desc-more" type="button" aria-expanded="false"><span>Show more</span><svg viewBox="0 0 12 12"><path d="M3 4.5l3 3 3-3"/></svg></button>' +
    '<ol class="pin-notes"></ol>' +
    '<button class="notes-more" type="button"><span></span></button>' +
    '<div class="tags"></div>' +
    TAB_HTML +
    PIN_HTML +
    '<span class="resize" title="Drag to resize, double-click to reset" aria-hidden="true"><svg viewBox="0 0 9 9"><path d="M8 2L2 8M8 5.5L5.5 8"/></svg></span>' +
    '<span class="anchor" data-side="top"></span><span class="anchor" data-side="right"></span>' +
    '<span class="anchor" data-side="bottom"></span><span class="anchor" data-side="left"></span>';
  // The markup above has exactly one of each.
  (el.querySelector('.title') as HTMLElement).id = 'title-' + card.id;
  (el.querySelector('.desc') as HTMLElement).id = 'desc-' + card.id;
  el.addEventListener('pointerenter', () => {
    store.hoverCard = card.id;
    refreshHighlights();
  });
  el.addEventListener('pointerleave', () => {
    if (store.hoverCard === card.id) {
      store.hoverCard = null;
      refreshHighlights();
    }
  });
  el.addEventListener('animationend', () => el.classList.remove('enter'));
  if (!canEdit()) {
    el.querySelectorAll('textarea').forEach((t) => (t.readOnly = true));
    (el.querySelector('.check') as HTMLButtonElement).disabled = true;
  }
  els().cardsLayer.appendChild(el);
  watchTab(el);
  store.cardEls.set(card.id, el);
  return el;
}

/** Rebuilds the card's tag chips and type row when its tags (or the view-only flag) changed. */
export function renderTags(el: HTMLElement, card: Card): void {
  const cache = el as HTMLElement & TagSigCache;
  // The view-only flag is part of the key because the add button depends on it.
  const sig = JSON.stringify(card.tags) + String(!canEdit());
  if (cache._tagSig === sig) return;
  cache._tagSig = sig;
  // Every card element has both containers (createCardEl).
  const box = el.querySelector('.tags') as HTMLElement,
    typeRow = el.querySelector('.type-row') as HTMLElement;
  box.textContent = '';
  typeRow.textContent = '';
  card.tags.forEach((t) => {
    const b = document.createElement('button');
    const isType = t.prop === 'type';
    b.type = 'button';
    b.className = isType ? 'tag type-tag' : 'tag';
    b.dataset.tag = t.id;
    b.style.setProperty('--tc', t.color);
    b.title = (isType ? 'Type: ' : 'Custom: ') + (t.label || 'untitled');
    b.setAttribute('aria-label', 'Edit tag ' + b.title);
    const dot = document.createElement('span');
    dot.className = 'tag-dot';
    const lab = document.createElement('span');
    lab.className = 'tag-label';
    lab.textContent = t.label || 'Untitled';
    if (isType && t.label === 'Branch') b.append(dot, lab);
    else b.append(lab);
    (isType ? typeRow : box).appendChild(b);
  });
  const ty = cardType(card);
  el.classList.toggle('branch', !!ty && ty.label === 'Branch');
  el.classList.toggle('typed', !!ty);
  if (ty) el.style.setProperty('--type-c', ty.color);
  else el.style.removeProperty('--type-c');
  if (canEdit()) {
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'tag-add';
    add.textContent = '+ Tag';
    add.setAttribute('aria-label', 'Add tag');
    box.appendChild(add);
  }
}

/** Applies the card's stored width (or the default) and minimum height. */
export function sizeCardEl(el: HTMLElement, card: Card): void {
  el.style.width = (card.w || CARD_W) + 'px';
  el.style.minHeight = card.h ? card.h + 'px' : '';
}

/** Creates or updates the card's element and returns it. */
export function updateCardEl(card: Card): HTMLElement {
  const el = store.cardEls.get(card.id) || createCardEl(card);
  const pos = `translate(${card.x}px, ${card.y}px)`;
  el.style.setProperty('--pos', pos);
  el.style.transform = pos;
  sizeCardEl(el, card);
  // Every card element has both textareas (createCardEl).
  const title = el.querySelector('.title') as HTMLTextAreaElement,
    desc = el.querySelector('.desc') as HTMLTextAreaElement;
  // A focused field keeps what is being typed.
  if (document.activeElement !== title && title.value !== card.title) title.value = card.title;
  if (document.activeElement !== desc && desc.value !== card.desc) desc.value = card.desc;
  el.classList.toggle('contributed', card.contributed === true);
  (el.querySelector('.from') as HTMLElement).hidden = card.contributed !== true;
  autosize(title);
  autosize(desc);
  el.classList.toggle('done', card.done);
  const st = cardStatus(card);
  el.classList.toggle('st-focus', st === 'focus');
  el.classList.toggle('st-dropped', st === 'dropped');
  const stateEl = el.querySelector('.card-state') as HTMLElement;
  stateEl.hidden = st !== 'focus' && st !== 'dropped';
  if (!stateEl.hidden) stateEl.textContent = st === 'focus' ? 'Focus' : 'Dropped';
  const numEl = el.querySelector('.card-num') as HTMLElement;
  if (numEl.textContent !== '#' + card.num) {
    numEl.textContent = '#' + card.num;
    numEl.setAttribute('aria-label', 'Copy reference #' + card.num);
  }
  (el.querySelector('.check') as HTMLElement).setAttribute('aria-checked', String(card.done));
  el.classList.toggle(
    'selected',
    !!store.selected && store.selected.type === 'card' && store.selected.id === card.id,
  );
  el.classList.toggle('multi', store.multi.has(card.id));
  renderTags(el, card);
  renderTab(el, card);
  renderPin(el, card);
  renderImage(el, card);
  // After the tags and the image, which take room from a clamped description.
  renderDesc(el, card);
  el.classList.toggle('match', matchesFilter(card, store.filterKeys));
  return el;
}

/** Adds an empty card at world (x, y), selects it and focuses its title. */
export function addCard(x: number, y: number): void {
  if (!canEdit() || !store.loaded) return;
  store.state.seq =
    Math.max(+store.state.seq || 0, ...store.state.cards.map((c) => c.num || 0)) + 1;
  // Key order is the saved order. Appended last: the frames' dblclick takes the
  // last card as the one just added.
  const card: Card = {
    id: uid(),
    num: store.state.seq,
    x: Math.round(x),
    y: Math.round(y),
    title: '',
    desc: '',
    done: false,
    tags: [],
  };
  store.state.cards.push(card);
  store.selected = { type: 'card', id: card.id };
  syncAll();
  // syncAll has just created the element.
  const el = store.cardEls.get(card.id) as HTMLElement;
  el.style.zIndex = String(++store.zTop);
  requestAnimationFrame(() => (el.querySelector('.title') as HTMLElement).focus());
  scheduleSave();
}

/** Adds a card in the middle of the view, each one offset a little from the last (six steps, then round again). */
export function addCardAtCenter(): void {
  const r = els().viewport.getBoundingClientRect();
  const n = store.state.cards.length % 6;
  const p = toWorld(r.left + freeWidth() / 2, r.top + r.height / 2);
  addCard(p.x - CARD_W / 2 + n * 18, p.y - 50 + n * 18);
}

/** Deletes the card with its links and frame memberships; its element fades out. */
export function deleteCard(id: string): void {
  if (!canEdit()) return;
  const el = store.cardEls.get(id);
  store.state.cards = store.state.cards.filter((c) => c.id !== id);
  store.state.links = store.state.links.filter((l) => l.a !== id && l.b !== id);
  store.state.frames.forEach((fr) => {
    fr.cards = fr.cards.filter((x) => x !== id);
  });
  if (store.selected && store.selected.id === id) store.selected = null;
  if (store.hoverCard === id) store.hoverCard = null;
  if (store.editingTag && store.editingTag.cardId === id) closeTagPop(true);
  if (el) {
    // Out of cardEls first, so syncAll doesn't remove it at once.
    store.cardEls.delete(id);
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 150);
  }
  syncAll();
  scheduleSave();
}

/** Drags one card from this pointerdown; it moves only past 3 px. */
export function startCardDrag(e: PointerEvent, id: string, el: HTMLElement): void {
  const card = cardById(id);
  if (!card) return;
  const sx = e.clientX,
    sy = e.clientY,
    ox = card.x,
    oy = card.y;
  let moved = false;
  const only = new Set([id]);
  el.style.zIndex = String(++store.zTop);
  el.setPointerCapture(e.pointerId);
  const move = (ev: PointerEvent): void => {
    const dx = (ev.clientX - sx) / store.view.k,
      dy = (ev.clientY - sy) / store.view.k;
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
    if (!moved) {
      moved = true;
      store.dragCardId = id;
      el.classList.add('dragging');
      beginFrameDrop([id]);
    }
    card.x = Math.round(ox + dx);
    card.y = Math.round(oy + dy);
    const pos = `translate(${card.x}px, ${card.y}px)`;
    el.style.transform = pos;
    el.style.setProperty('--pos', pos);
    trackFrameDrop(ev);
    renderLinks(only);
  };
  const up = (): void => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    el.classList.remove('dragging');
    if (moved) {
      store.dragCardId = null;
      endFrameDrop();
      refreshHighlights();
      scheduleSave();
    }
    maybeApplyPending();
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

/**
 * Drags the cards `ids` together from a pointerdown on `el`; they move only
 * past 3 px. With `collapseOnClick`, a press without a move selects just this card.
 */
export function startGroupDrag(
  e: PointerEvent,
  ids: string[],
  el: HTMLElement,
  collapseOnClick: boolean,
): void {
  // Card elements always carry data-id (createCardEl).
  const id = el.dataset.id as string;
  const cards = ids.map((i) => cardById(i)).filter((c): c is Card => !!c);
  const start = new Map(cards.map((c): [string, Point] => [c.id, { x: c.x, y: c.y }]));
  const moving = new Set(start.keys());
  const sx = e.clientX,
    sy = e.clientY;
  let moved = false;
  cards.forEach((c) => {
    const ce = store.cardEls.get(c.id);
    if (ce) ce.style.zIndex = String(++store.zTop);
  });
  el.setPointerCapture(e.pointerId);
  const move = (ev: PointerEvent): void => {
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
    if (!moved) {
      moved = true;
      store.dragCardId = id;
      cards.forEach((c) => {
        const ce = store.cardEls.get(c.id);
        if (ce) ce.classList.add('dragging');
      });
      beginFrameDrop(cards.map((c) => c.id));
    }
    const dx = (ev.clientX - sx) / store.view.k,
      dy = (ev.clientY - sy) / store.view.k;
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
    trackFrameDrop(ev);
    renderLinks(moving);
  };
  const up = (): void => {
    el.removeEventListener('pointermove', move);
    el.removeEventListener('pointerup', up);
    el.removeEventListener('pointercancel', up);
    cards.forEach((c) => {
      const ce = store.cardEls.get(c.id);
      if (ce) ce.classList.remove('dragging');
    });
    if (moved) {
      store.dragCardId = null;
      endFrameDrop();
      refreshHighlights();
      scheduleSave();
    } else if (collapseOnClick) setSelected({ type: 'card', id });
    maybeApplyPending();
  };
  el.addEventListener('pointermove', move);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
}

/**
 * Resizes the card from its corner handle; it changes only past 2 px. Width
 * is clamped to MIN_W..MAX_W (IMG_MAX_W for an image card), height to at least
 * 60, and on release a height its content outgrew is raised to fit.
 */
export function startResize(
  e: PointerEvent,
  id: string,
  el: HTMLElement,
  handle: HTMLElement,
): void {
  e.preventDefault();
  e.stopPropagation();
  const card = cardById(id);
  if (!card) return;
  const sx = e.clientX,
    sy = e.clientY,
    w0 = el.offsetWidth,
    h0 = el.offsetHeight;
  let moved = false;
  el.style.zIndex = String(++store.zTop);
  handle.setPointerCapture(e.pointerId);
  const move = (ev: PointerEvent): void => {
    if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 2) return;
    if (!moved) {
      moved = true;
      store.resizingId = id;
      el.classList.add('resizing');
      document.body.classList.add('resizing');
    }
    card.w = Math.round(
      Math.min(
        card.image ? IMG_MAX_W : MAX_W,
        Math.max(MIN_W, w0 + (ev.clientX - sx) / store.view.k),
      ),
    );
    card.h = Math.round(Math.max(60, h0 + (ev.clientY - sy) / store.view.k));
    sizeCardEl(el, card);
    el.querySelectorAll('textarea').forEach(autosize);
    renderDesc(el, card);
    renderLinks(new Set([id]));
  };
  const up = (): void => {
    handle.removeEventListener('pointermove', move);
    handle.removeEventListener('pointerup', up);
    handle.removeEventListener('pointercancel', up);
    el.classList.remove('resizing');
    document.body.classList.remove('resizing');
    if (moved) {
      if (card.h && el.offsetHeight > card.h + 1) card.h = el.offsetHeight;
      store.resizingId = null;
      refreshHighlights();
      scheduleSave();
    }
    maybeApplyPending();
  };
  handle.addEventListener('pointermove', move);
  handle.addEventListener('pointerup', up);
  handle.addEventListener('pointercancel', up);
}

/** Copies `#num` (or `#num.pin`) and says so in a toast. */
export function copyRef(card: Card, pin?: Pin | null): void {
  const ref = '#' + card.num + (pin ? '.' + pin.n : '');
  copyText(ref, (ok) =>
    showToast(ok ? 'Copied ' + ref : 'Card ' + ref + ' (copy blocked here)', false),
  );
}

/** Centres the view on the card and selects it (no-op if the card has no element). */
export function goToCard(card: Card): void {
  const el = store.cardEls.get(card.id);
  if (!el) return;
  // A card behind a tile comes into view: its frame opens.
  revealCard(card.id);
  const vr = els().viewport.getBoundingClientRect();
  store.view.x = freeWidth() / 2 - (card.x + el.offsetWidth / 2) * store.view.k;
  store.view.y = vr.height / 2 - (card.y + el.offsetHeight / 2) * store.view.k;
  applyView();
  setSelected({ type: 'card', id: card.id });
  el.style.zIndex = String(++store.zTop);
}

// The listeners below read the event target unguarded, as v1 did: inside the
// card layer it is always an element, and the elements they look up around it
// are always there (createCardEl, pins' noteEl). Only pointerover checked.

/** The card layer's pointerdown, in v1's order (docs/archive/v1-map.md section 4.3). */
function onPointerDown(e: PointerEvent): void {
  const { cardsLayer } = els();
  const target = e.target as Element;
  const el = target.closest<HTMLElement>('.card');
  if (!el) return;
  e.stopPropagation();
  closeBoardPanel();
  const id = el.dataset.id as string;
  if (store.editingTag && !target.closest('.tag')) closeTagPop();
  const anchor = target.closest<HTMLElement>('.anchor');
  if (anchor) {
    if (canEdit() && e.button === 0) startConnect(e, id, anchor);
    return;
  }
  const pinT = target.closest<HTMLElement>('.pin'),
    boxT = target.closest('.img-box');
  if (
    canEdit() &&
    e.button === 0 &&
    store.annotating === id &&
    boxT &&
    !target.closest('button') &&
    !e.shiftKey
  ) {
    if (!(store.selected && store.selected.type === 'card' && store.selected.id === id))
      setSelected({ type: 'card', id });
    startAnnotate(e, id, el, pinT);
    return;
  }
  if (pinT && canEdit() && e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
    if (!(store.selected && store.selected.type === 'card' && store.selected.id === id))
      setSelected({ type: 'card', id });
    startPinConnect(e, id, pinT);
    return;
  }
  const onContent = !!target.closest('textarea, button, .resize, .desc-view');
  if ((e.shiftKey || e.ctrlKey || e.metaKey) && !store.readOnly && e.button === 0 && !onContent) {
    e.preventDefault();
    const set = new Set<string>(
      store.multi.size
        ? store.multi
        : store.selected && store.selected.type === 'card'
          ? [store.selected.id]
          : [],
    );
    if (set.has(id)) set.delete(id);
    else set.add(id);
    if (!set.size) setSelected(null);
    else setMulti(set);
    // Selecting works on a locked board; moving does not.
    if (canEdit() && store.multi.size > 1 && store.multi.has(id))
      startGroupDrag(e, [...store.multi], el, false);
    return;
  }
  if (store.multi.size > 1 && store.multi.has(id) && canEdit() && e.button === 0 && !onContent) {
    // Focus inside the card layer is on a textarea or a button.
    if (document.activeElement && cardsLayer.contains(document.activeElement))
      (document.activeElement as HTMLElement).blur();
    startGroupDrag(e, [...store.multi], el, true);
    return;
  }
  if (!(store.selected && store.selected.type === 'card' && store.selected.id === id))
    setSelected({ type: 'card', id });
  if (!canEdit() || e.button !== 0) return;
  const handle = target.closest<HTMLElement>('.resize');
  if (handle) {
    startResize(e, id, el, handle);
    return;
  }
  if (target.closest('textarea, button, .desc-view')) return;
  if (document.activeElement && el.contains(document.activeElement))
    (document.activeElement as HTMLElement).blur();
  startCardDrag(e, id, el);
}

/** A click on the formatted description opens it at that place; links, boxes and scrollbars keep their own clicks. */
function onMouseDown(e: MouseEvent): void {
  const target = e.target as Element;
  const view = target.closest<HTMLElement>('.desc-view');
  if (!view || !canEdit() || e.button !== 0 || target.closest('a, button')) return;
  const wide = target.closest<HTMLElement>('.md-wide');
  if (wide && e.clientY > wide.getBoundingClientRect().top + wide.clientHeight * store.view.k)
    return;
  // The view must not take focus: it is about to be hidden.
  e.preventDefault();
  editDescAt(view.closest('.card') as HTMLElement, view, e);
}

function onDblClick(e: MouseEvent): void {
  const target = e.target as Element;
  const ibox = target.closest('.img-box');
  // v1-quirk: in Chromium this branch is never reached for a real double-click:
  // the pointer capture of the card drag retargets the dblclick, so annotate
  // mode opens only from the Annotate button or the M key (bugs.md bug 20).
  if (ibox && canEdit() && !target.closest('button')) {
    const cid = (ibox.closest('.card') as HTMLElement).dataset.id as string;
    if (store.annotating !== cid) setAnnotating(cid);
    return;
  }
  const handle = target.closest('.resize');
  if (!handle || !canEdit()) return;
  e.stopPropagation();
  const card = cardById((handle.closest('.card') as HTMLElement).dataset.id as string);
  if (!card) return;
  // Back to the default width and the content's height.
  delete card.w;
  delete card.h;
  updateCardEl(card);
  renderLinks();
  scheduleSave();
}

function onInput(e: Event): void {
  const t = e.target;
  // v1 tested tagName === 'TEXTAREA'; the same elements pass.
  // A read-only field can still get an input event from the browser's undo.
  if (!(t instanceof HTMLTextAreaElement) || !canEdit()) return;
  const card = cardById((t.closest('.card') as HTMLElement).dataset.id as string);
  if (!card) return;
  if (t.classList.contains('pn-text')) {
    const m = pinOf(card.id, (t.closest('.pn') as HTMLElement).dataset.pin as string);
    if (!m) return;
    // v1-quirk: the note is saved cut to 500 characters, but the textarea has
    // no maxlength and keeps showing everything typed until a render after blur
    // writes the cut note back, so the rest is lost without warning.
    m.note = t.value.slice(0, 500);
    autosize(t);
    renderLinks(new Set([card.id]));
    scheduleSave();
    return;
  }
  // A title is one line: a pasted newline is stored as a space.
  if (t.classList.contains('title')) card.title = t.value.replace(/\n/g, ' ');
  else card.desc = t.value;
  autosize(t);
  // Typing changes this card's size and title only.
  renderLinks(new Set([card.id]));
  scheduleSave();
}

function onKeyDown(e: KeyboardEvent): void {
  // Keys go to the focused textarea or button.
  const t = e.target as HTMLElement;
  if (t.classList.contains('title') && e.key === 'Enter') {
    e.preventDefault();
    editDesc(t.closest('.card') as HTMLElement);
  }
  if (t.classList.contains('desc') && canEdit() && !e.altKey && !e.isComposing) {
    const ta = t as HTMLTextAreaElement;
    const [a, b, v] = [ta.selectionStart, ta.selectionEnd, ta.value];
    const mod = (e.ctrlKey || e.metaKey) && !e.shiftKey;
    const key = e.key.toLowerCase();
    const MARKS: Record<string, string> = { b: '**', i: '*', e: '`' };
    let edit: TextEdit | null = null;
    if (mod && MARKS[key]) edit = wrapSelection(v, a, b, MARKS[key]);
    else if (mod && key === 'k') edit = insertLink(v, a, b);
    else if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey)
      edit = continueList(v, a, b);
    // Tab nests list items; anywhere else it moves focus as usual (null).
    else if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey) edit = indentItems(v, a, b, e.shiftKey);
    if (edit) {
      e.preventDefault();
      applyEdit(ta, edit);
    }
  }
  if (t.tagName === 'TEXTAREA' && e.key === 'Escape') {
    e.preventDefault();
    t.blur();
  }
  if (t.classList.contains('pn-text') && e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    t.blur();
  }
}

function onClick(e: MouseEvent): void {
  const target = e.target as Element;
  const el = target.closest<HTMLElement>('.card');
  if (!el) return;
  const card = cardById(el.dataset.id as string);
  if (!card) return;
  const numBtn = target.closest<HTMLElement>('.card-num');
  if (numBtn) {
    // The number opens the status menu, which has Copy reference; a viewer who can't edit gets the copy at once.
    if (!canEdit()) copyRef(card);
    else openStatusMenu(card, numBtn);
    return;
  }
  if (target.closest('.img-copy')) {
    void copyPicture(card);
    return;
  }
  if (target.closest('.cmt-tab')) {
    toggleComments(card.id);
    return;
  }
  if (target.closest('.xl-pin')) {
    toggleCrosslinks(card.id);
    return;
  }
  if (target.closest('.desc-more')) {
    toggleDesc(el, !el.classList.contains('desc-open'));
    return;
  }
  if (target.closest('.pn-n')) {
    copyRef(card, pinOf(card.id, (target.closest('.pn') as HTMLElement).dataset.pin as string));
    return;
  }
  if (target.closest('.notes-more')) {
    el.classList.toggle('notes-open');
    renderImage(el, card);
    renderLinks();
    return;
  }
  if (!canEdit()) return;
  const task = target.closest<HTMLElement>('.md-task');
  if (task) {
    card.desc = toggleTask(card.desc, Number(task.dataset.line));
    updateCardEl(card);
    renderLinks();
    scheduleSave();
    return;
  }
  if (target.closest('.check')) {
    // Ticking is Done, unticking is Active: either way the status key goes.
    setCardStatus(card, card.done ? 'active' : 'done');
    updateCardEl(card);
    // A dropped card's links fade; ticking it makes it Done, so they come back.
    renderLinks();
    scheduleSave();
    return;
  }
  if (target.closest('.card-del')) {
    deleteCard(card.id);
    return;
  }
  if (target.closest('.annot-btn')) {
    setAnnotating(store.annotating === card.id ? null : card.id);
    return;
  }
  if (target.closest('.pn-del')) {
    deletePin(card.id, (target.closest('.pn') as HTMLElement).dataset.pin as string);
    return;
  }
  if (target.closest('.card-out')) {
    takeOutOfFrame(store.multi.has(card.id) ? [...store.multi] : [card.id]);
    return;
  }
  if (target.closest('.tag-add')) {
    // The first tag is the card's type; once it has one, new tags are custom.
    const tag: Tag = {
      id: uid(),
      prop: cardType(card) ? 'custom' : 'type',
      label: '',
      color: PALETTE[card.tags.length % PALETTE.length],
    };
    card.tags.push(tag);
    updateCardEl(card);
    renderLinks();
    openTagPop(card.id, tag.id);
    return;
  }
  const chip = target.closest<HTMLElement>('.tag');
  // Tag chips always carry data-tag (renderTags).
  if (chip) openTagPop(card.id, chip.dataset.tag as string);
}

/**
 * Registers the card layer's delegated listeners in v1's order: pointerdown,
 * dblclick, input, keydown, focusout, focusin, the pin-hover pointerover and
 * pointerleave, then click. v1 had only function declarations (copyRef,
 * goToCard) between the pin-hover listeners and click, so one call keeps
 * every listener's position among those on the layer.
 */
export function initCards(): void {
  const { cardsLayer } = els();
  cardsLayer.addEventListener('pointerdown', onPointerDown);
  cardsLayer.addEventListener('mousedown', onMouseDown);
  cardsLayer.addEventListener('dblclick', onDblClick);
  cardsLayer.addEventListener('input', onInput);
  cardsLayer.addEventListener('keydown', onKeyDown);
  cardsLayer.addEventListener('focusout', (e) => {
    setTimeout(maybeApplyPending, 0);
    const t = e.target as Element;
    if (t.classList.contains('desc')) {
      const el = t.closest('.card') as HTMLElement;
      const card = cardById(el.dataset.id as string);
      if (card) renderDesc(el, card, true);
      requestAnimationFrame(() => renderLinks());
    }
  });
  cardsLayer.addEventListener('focusin', (e) => {
    const t = e.target as Element;
    // Tab to the formatted view opens the text for editing; a click is onMouseDown's, and
    // a press on a table's scrollbar, which also focuses the view, only scrolls.
    if (t.matches('.desc-view:focus-visible')) editDesc(t.closest('.card') as HTMLElement);
    if (t.classList.contains('desc')) requestAnimationFrame(() => renderLinks());
  });
  cardsLayer.addEventListener('pointerover', (e) => {
    // v1 tested for `closest`, which only elements have.
    const t = e.target instanceof Element ? e.target.closest<HTMLElement>('[data-pin]') : null;
    // Markers and notes carry data-pin (pins' pinEl, noteEl).
    if (t) setHotPin(t.closest<HTMLElement>('.card'), t.dataset.pin as string);
    else if (store.hoverPin) setHotPin(null, null);
  });
  cardsLayer.addEventListener('pointerleave', () => {
    if (store.hoverPin) setHotPin(null, null);
  });
  cardsLayer.addEventListener('click', onClick);
}
