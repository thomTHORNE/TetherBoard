// Minimized frames: minimizing and opening, the tile a minimized frame is drawn
// as, its summary/chip toggle, the peek that lists its cards, and remembering
// all of it in this browser (docs/architecture/modules.md section 5.21). The
// rules are in src/minimize/minimize.ts. Nothing here writes into the board:
// a minimized frame is this viewer's choice alone.
import type { Card, Frame } from '../../schema/types';
import { MIN_KEY } from '../../schema/keys';
import { matchesFilter } from '../../filter/filter';
import {
  fitNames,
  minimizedRecord,
  parseMinimized,
  tileStyleOf,
  tileSummary,
} from '../../minimize/minimize';
import { frameStatus, statusLabel } from '../../status/status';
import { cardById, frameById, minFrameOf, store } from '../../store/store';
import { lsGet, lsRemove, lsSet } from '../../util/storage';
import { plural } from '../../util/text';
import { textWidth } from '../../util/text-width';
import { renderLinks } from '../links/links';
import { paintMulti, setSelected } from '../selection/selection';
import { goToCard } from '../cards/cards';
import { contributedTag } from '../cards/contributed';

/** A card with no title, in the peek and on a tile's matches line. */
const UNTITLED = 'Untitled card';
/** How many cards the peek lists before "and N more". */
const PEEK_MAX = 6;
/** The peek opens after the pointer rests this long on a tile, and closes this long after it leaves. */
const PEEK_OPEN_MS = 250,
  PEEK_CLOSE_MS = 200;

/** The chevron at the front of an open frame's head: it minimizes the frame. */
export const ICON_MINIMIZE = '<svg viewBox="0 0 14 14"><path d="M4 5.5l3 3 3-3"/></svg>';
/** The chevron at the front of a tile: it opens the frame. */
export const ICON_OPEN = '<svg viewBox="0 0 14 14"><path d="M5.5 4l3 3-3 3"/></svg>';
/** The tile's style toggle: shrink a summary to a chip, grow a chip to a summary. */
export const ICON_STYLE = '<svg viewBox="0 0 14 14"><path d="M2.5 9.5h9M4 6.5h6"/></svg>';
const ICON_GROW = '<svg viewBox="0 0 14 14"><path d="M2.5 4.5h9M2.5 7.5h9M2.5 10.5h6"/></svg>';

/** Loads what this browser remembers for the open board. */
export function loadMinimized(): void {
  const rec = parseMinimized(store.currentId ? lsGet(MIN_KEY + store.currentId) : null);
  store.minimized = new Set(rec.min);
  store.chipStyle = new Set(rec.chip);
  store.sumStyle = new Set(rec.sum);
  store.solo = null;
  closePeek();
}

/**
 * Remembers the open board's minimized frames and styles in this browser.
 * During Solo it keeps the frames minimized before it: Solo is not remembered.
 */
export function saveMinimized(): void {
  if (!store.currentId) return;
  const min = store.solo ? store.solo.before : store.minimized;
  const rec = minimizedRecord(min, store.chipStyle, store.state.frames, store.sumStyle);
  if (rec) lsSet(MIN_KEY + store.currentId, JSON.stringify(rec));
  else lsRemove(MIN_KEY + store.currentId);
}

/** Forgets a deleted board's minimized frames. */
export function forgetMinimized(boardId: string): void {
  lsRemove(MIN_KEY + boardId);
}

export function isMinimized(frameId: string): boolean {
  return store.minimized.has(frameId);
}

/**
 * Makes `next` the minimized frames, then redraws. Cards that go behind a tile
 * leave the selection: a hidden card, or a link to one, gives way to its frame.
 */
export function applyMinimized(next: Set<string>): void {
  // The newly minimized frame each newly hidden card goes behind (its first frame, as minFrameOf).
  const hidden = new Map<string, string>();
  const seen = new Set<string>();
  store.state.frames.forEach((fr) =>
    fr.cards.forEach((id) => {
      if (seen.has(id)) return;
      seen.add(id);
      if (next.has(fr.id) && !store.minimized.has(fr.id)) hidden.set(id, fr.id);
    }),
  );
  store.minimized = next;
  const sel = store.selected;
  if (sel && sel.type === 'card' && hidden.has(sel.id))
    setSelected({ type: 'frame', id: hidden.get(sel.id) as string });
  if (sel && sel.type === 'link') {
    const l = store.state.links.find((x) => x.id === sel.id);
    // Its line now ends on a tile, where links are drawn but not edited.
    const fr = l && (hidden.get(l.a) ?? hidden.get(l.b));
    if (fr) setSelected({ type: 'frame', id: fr });
  }
  if ([...store.multi].some((id) => hidden.has(id))) {
    store.multi = new Set([...store.multi].filter((id) => !hidden.has(id)));
    paintMulti();
  }
  if (store.annotating && hidden.has(store.annotating)) store.annotating = null;
  closePeek();
  saveMinimized();
  renderLinks();
}

/** Minimizes or opens one frame. */
export function setMinimized(frameId: string, min: boolean): void {
  if (!frameById(frameId) || store.minimized.has(frameId) === min) return;
  const next = new Set(store.minimized);
  if (min) next.add(frameId);
  else next.delete(frameId);
  applyMinimized(next);
}

export function toggleMinimized(frameId: string): void {
  setMinimized(frameId, !store.minimized.has(frameId));
}

/** Switches a frame's tile between the summary and the chip; the other style is remembered as this viewer's choice. */
export function toggleTileStyle(frameId: string): void {
  const fr = frameById(frameId);
  if (!fr) return;
  const toChip = tileStyleOf(fr, store.chipStyle, store.sumStyle) === 'summary';
  (toChip ? store.sumStyle : store.chipStyle).delete(frameId);
  (toChip ? store.chipStyle : store.sumStyle).add(frameId);
  closePeek();
  saveMinimized();
  renderLinks();
}

/** Opens the minimized frame a card is in, so the card shows. True if one was opened. */
export function revealCard(cardId: string): boolean {
  const fr = minFrameOf(cardId);
  if (!fr) return false;
  setMinimized(fr.id, false);
  return true;
}

/** The cards of a frame that match the active filter. */
function matchesIn(fr: Frame): Card[] {
  if (!store.filterKeys.size) return [];
  return fr.cards
    .map((id) => cardById(id))
    .filter((c): c is Card => !!c && matchesFilter(c, store.filterKeys));
}

/** The matches a tile names on its second line, as many as fit (`fitNames`). */
function matchLine(line: HTMLElement, found: readonly Card[]): string {
  const cs = getComputedStyle(line);
  // Before its first layout the line has no width yet: the summary tile's text column.
  const room = (line.clientWidth || 240) - parseFloat(cs.paddingLeft);
  return fitNames(
    found
      .slice()
      .sort((x, y) => x.num - y.num)
      .map((c) => '#' + c.num + ' ' + (c.title.trim() || UNTITLED)),
    (t) => textWidth(t, cs.font) <= room,
  );
}

function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

/** A part of the frame element that createFrameEl always makes. */
function part(el: HTMLElement, sel: string): HTMLElement {
  const c = el.querySelector(sel);
  if (!(c instanceof HTMLElement)) throw new TypeError('Frame element has no ' + sel);
  return c;
}

/**
 * Brings a frame element's tile up to date: its classes and, while
 * minimized, the count, type bar and done line. Writes only what changed, so
 * a redraw that changes nothing lays nothing out again.
 */
export function paintTile(fr: Frame, el: HTMLElement): void {
  const min = store.minimized.has(fr.id),
    chip = tileStyleOf(fr, store.chipStyle, store.sumStyle) === 'chip';
  const st = frameStatus(fr);
  el.classList.toggle('st-focus', st === 'focus');
  el.classList.toggle('st-done', st === 'done');
  el.classList.toggle('st-dropped', st === 'dropped');
  const badge = part(el, '.frame-badge');
  badge.hidden = st === 'active';
  setText(badge, st === 'focus' ? '\u25cf Focus' : st === 'done' ? '\u2713 Done' : statusLabel(st));
  el.classList.toggle('min', min);
  el.classList.toggle('chip', min && chip);
  // During Solo the other frames' tiles step back, and the Solo frame is tinted.
  el.classList.toggle('faded', min && !!store.solo);
  el.classList.toggle('solo', !!store.solo && store.solo.frame === fr.id);
  const btn = part(el, '.frame-min');
  const label = min ? 'Open frame' : 'Minimize frame';
  if (btn.title !== label + ' (M)') {
    btn.title = label + ' (M)';
    btn.setAttribute('aria-label', label);
    btn.innerHTML = min ? ICON_OPEN : ICON_MINIMIZE;
  }
  const style = part(el, '.frame-style');
  const other = chip ? 'Show as summary' : 'Show as chip';
  if (style.title !== other) {
    style.title = other;
    style.setAttribute('aria-label', other);
    style.innerHTML = chip ? ICON_GROW : ICON_STYLE;
  }
  const s = tileSummary(fr, cardById);
  if (!min) {
    el.classList.remove('match', 'nomatch');
    // An open frame's head reads "⌄ Title · N cards".
    setText(part(el, '.tile-count'), plural(s.count, 'card', 'cards'));
    return;
  }
  // A tile sizes itself; renderFrames sizes only open frames.
  if (el.style.width) el.style.width = '';
  if (el.style.height) el.style.height = '';
  const found = matchesIn(fr);
  const matches = found.length;
  const filtering = store.filterKeys.size > 0;
  el.classList.toggle('match', matches > 0);
  // A tile with nothing the filter wants steps back, like a card that doesn't match.
  el.classList.toggle('nomatch', filtering && !matches);
  const count = part(el, '.tile-count');
  const countText = matches
    ? matches + ' match'
    : chip
      ? st === 'done'
        ? '\u2713 all done'
        : st === 'dropped'
          ? 'dropped'
          : String(s.count)
      : plural(s.count, 'card', 'cards');
  setText(count, countText);
  const line = part(el, '.tile-line');
  // On hover the buttons take the count's place, and the line starts with it.
  if (line.dataset.count !== countText) line.dataset.count = countText;
  if (!matches) delete line.dataset.names;
  if (chip) setText(line, '');
  else if (matches) {
    // Measured only when the matches change: a tile's width is fixed.
    const key = found.map((c) => c.num + ' ' + c.title).join('\n');
    if (line.dataset.names !== key) {
      line.dataset.names = key;
      setText(line, matchLine(line, found));
    }
  } else if (filtering) setText(line, 'no match');
  else setText(line, s.done + ' done · ' + (s.count - s.done) + ' open');
  const bar = part(el, '.tile-bar');
  // The bar's segments as one string, so an unchanged bar is not rebuilt.
  const key = s.types.map((t) => t.color + ':' + t.n).join(',') + '/' + s.count;
  if (bar.dataset.key !== key) {
    bar.dataset.key = key;
    bar.textContent = '';
    s.types.forEach((t) => {
      const seg = document.createElement('span');
      seg.style.flexGrow = String(t.n);
      seg.style.background = t.color;
      seg.title = t.label;
      bar.appendChild(seg);
    });
    const untyped = s.count - s.types.reduce((n, t) => n + t.n, 0);
    if (untyped > 0) {
      const seg = document.createElement('span');
      seg.className = 'untyped';
      seg.style.flexGrow = String(untyped);
      bar.appendChild(seg);
    }
  }
}

// The peek: one popover, for the tile the pointer is on.
let peek: HTMLElement | null = null;
let peekFrame: string | null = null;
let openTimer: ReturnType<typeof setTimeout> | undefined;
let closeTimer: ReturnType<typeof setTimeout> | undefined;

function peekEl(): HTMLElement {
  if (peek) return peek;
  peek = document.createElement('div');
  peek.id = 'tile-peek';
  peek.className = 'tile-peek';
  peek.hidden = true;
  peek.addEventListener('pointerenter', () => clearTimeout(closeTimer));
  peek.addEventListener('pointerleave', () => schedulePeekClose());
  peek.addEventListener('pointerdown', (e) => e.stopPropagation());
  peek.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const b = e.target.closest('button');
    if (!(b instanceof HTMLButtonElement) || !peekFrame) return;
    const frameId = peekFrame;
    if (b.dataset.card) {
      const c = cardById(b.dataset.card);
      setMinimized(frameId, false);
      if (c) goToCard(c);
    } else if (b.dataset.act === 'open') {
      setMinimized(frameId, false);
      setSelected({ type: 'frame', id: frameId });
    }
  });
  document.body.appendChild(peek);
  return peek;
}

function fillPeek(p: HTMLElement, fr: Frame): void {
  const all = fr.cards.map((id) => cardById(id)).filter((c): c is Card => !!c);
  const matches = matchesIn(fr);
  const list = (matches.length ? matches : all).slice().sort((x, y) => x.num - y.num);
  p.textContent = '';
  const head = document.createElement('div');
  head.className = 'peek-head';
  const what = document.createElement('span');
  // Text only: titles are the user's.
  what.textContent =
    (matches.length
      ? plural(matches.length, 'match', 'matches')
      : plural(all.length, 'card', 'cards')) +
    ' in ' +
    (fr.title.trim() || 'this frame');
  const open = document.createElement('button');
  open.type = 'button';
  open.dataset.act = 'open';
  open.textContent = 'Open frame';
  head.append(what, open);
  p.appendChild(head);
  list.slice(0, PEEK_MAX).forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'peek-card';
    b.dataset.card = c.id;
    const num = document.createElement('span');
    num.className = 'peek-num';
    num.textContent = '#' + c.num;
    const dot = document.createElement('span');
    dot.className = 'peek-dot';
    // The card's type colour, as on the tile's bar; no type, no colour.
    const type = c.tags.find((x) => x.prop === 'type');
    if (type) dot.style.background = type.color;
    const t = document.createElement('span');
    t.className = 'peek-title';
    t.textContent = c.title.trim() || UNTITLED;
    b.classList.toggle('done', c.done);
    b.append(num, dot, t);
    if (c.contributed) b.append(contributedTag());
    p.appendChild(b);
  });
  const more = list.length - PEEK_MAX;
  const foot = document.createElement('div');
  foot.className = 'peek-foot';
  foot.textContent =
    (more > 0 ? 'and ' + more + ' more · ' : '') + 'click one to open the frame on it';
  if (list.length) p.appendChild(foot);
}

function showPeek(frameId: string): void {
  const fr = frameById(frameId),
    el = store.frameEls.get(frameId);
  if (!fr || !el || !store.minimized.has(frameId) || store.frameDragId || store.dragCardId) return;
  const p = peekEl();
  peekFrame = frameId;
  fillPeek(p, fr);
  p.hidden = false;
  const r = el.getBoundingClientRect();
  const w = p.offsetWidth,
    h = p.offsetHeight;
  const x = Math.max(8, Math.min(window.innerWidth - w - 8, r.left));
  const below = r.bottom + 6;
  const y = below + h + 8 > window.innerHeight ? Math.max(8, r.top - h - 6) : below;
  p.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
}

function schedulePeekClose(): void {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  closeTimer = setTimeout(closePeek, PEEK_CLOSE_MS);
}

export function closePeek(): void {
  clearTimeout(openTimer);
  clearTimeout(closeTimer);
  peekFrame = null;
  if (peek) peek.hidden = true;
}

/** Hover handling for the tiles in the frame layer: rest on a tile to peek inside it. */
export function initMinimize(framesLayer: HTMLElement): void {
  framesLayer.addEventListener('pointerover', (e) => {
    if (!(e.target instanceof Element) || e.pointerType === 'touch') return;
    const el = e.target.closest('.frame.min');
    if (!(el instanceof HTMLElement)) return;
    const id = el.dataset.id ?? '';
    clearTimeout(closeTimer);
    if (peekFrame === id) return;
    clearTimeout(openTimer);
    openTimer = setTimeout(() => showPeek(id), PEEK_OPEN_MS);
  });
  framesLayer.addEventListener('pointerout', (e) => {
    if (!(e.target instanceof Element)) return;
    const el = e.target.closest('.frame.min');
    if (!el || (e.relatedTarget instanceof Node && el.contains(e.relatedTarget))) return;
    schedulePeekClose();
  });
  // A press anywhere on the tile (a drag, a button) closes the peek.
  framesLayer.addEventListener('pointerdown', closePeek, true);
}
