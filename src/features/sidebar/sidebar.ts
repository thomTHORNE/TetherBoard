// The sidebar (docs/proposals/links-focus-sidebar.md, row 17A, mockups Desktop
// 5A, 5C, 5D and 5E; docs/proposals/card-comments.md, row 24C, mockup G1): the
// selected card's links and comments, and the board's open conversations and
// Focus cards. features/comments/popover.ts fills Comments. This only reads the board, so it works on view-only and
// locked ones; whether it is open and what is folded is this viewer's, for
// every board.
import type { Card } from '../../schema/types';
import { SIDE_KEY } from '../../schema/keys';
import { cardType } from '../../schema/tags';
import { neighbours } from '../../graph/graph';
import type { Neighbour } from '../../graph/graph';
import { cardStatus, focusCards, statusLabel } from '../../status/status';
import { cardById, minFrameOf, store } from '../../store/store';
import { query } from '../../util/dom';
import { lsGet, lsSet } from '../../util/storage';
import { openConversations } from '../../comments/comments';
import { rectOf } from '../canvas/canvas';
import type { CardLink } from '../../crosslinks/card-links';
import { renderComments } from '../comments/popover';
import { unseen } from '../comments/seen';
import { follow } from '../crosslinks/follow';
import { toggleCrosslinks } from '../crosslinks/panel';
import { farCard, linksOf, WAY_ICON } from '../crosslinks/view';
import { jumpTo, refreshHighlights } from '../links/links';

const NS = 'http://www.w3.org/2000/svg';
const ICON = {
  out: 'M2 7h10M8.5 3.5L12 7l-3.5 3.5',
  in: 'M12 7H2M5.5 3.5L2 7l3.5 3.5',
  both: 'M2 7h10M4.5 4.5L2 7l2.5 2.5M9.5 4.5L12 7l-2.5 2.5',
  none: 'M2 7h10',
  done: 'M3 7.5l2.7 2.7L11 4.5',
  go: 'M4.5 9.5l5-5M5.5 4.5h4v4',
} as const;
const PARTS = ['links', 'comments', 'open', 'focus'] as const;
type Part = (typeof PARTS)[number];

// Private feature state: the card shown, which outlives its selection, and the
// board it is on; what the rows were last drawn from; the ringed element.
let shown: string | null = null;
let board: string | null = null;
let drawn = '';
let ringed: Element | null = null;

const side = (): HTMLElement => query('#side', HTMLElement);
const part = (p: Part): HTMLElement => query('#side-' + p, HTMLElement);
const narrow = (): boolean => window.matchMedia('(max-width: 759px)').matches;

/** How much of the canvas's right side the sidebar covers. A narrow window's covers all of it, and closes before the view moves. */
export function sideWidth(): number {
  const el = side();
  return el.hidden || narrow() ? 0 : el.offsetWidth;
}

function save(): void {
  const fold = PARTS.filter((p) => part(p).classList.contains('folded'));
  // Open over the whole of a narrow window is not a state to come back to.
  lsSet(SIDE_KEY, JSON.stringify({ open: !side().hidden && !narrow(), fold }));
}

function setOpen(open: boolean): void {
  side().hidden = !open;
  if (!open) store.sideHover = null;
  save();
  refreshHighlights();
}

export function toggleSidebar(): void {
  setOpen(!!side().hidden);
}

/** The card whose comments the sidebar shows now, or null: it is closed, Comments is folded, or there is no card. */
export function sideComments(): string | null {
  return side().hidden || part('comments').classList.contains('folded') ? null : shown;
}

/** Opens the sidebar at the selected card's comments. */
export function openSideComments(): void {
  setFolded('comments', false);
  setOpen(true);
}

/** Opens the sidebar at the selected card's links. */
export function openSideLinks(): void {
  setFolded('links', false);
  setOpen(true);
  // For the keyboard, which was in the panel this replaces.
  query('#side-links .side-head', HTMLElement).focus({ preventScroll: true });
}

function setFolded(p: Part, folded: boolean): void {
  part(p).classList.toggle('folded', folded);
  query(`#side-${p} .side-head`, HTMLElement).setAttribute('aria-expanded', String(!folded));
}

/** An element with a class and, as text only, the board's own words. */
function make(tag: string, cls: string, text = ''): HTMLElement {
  const e = document.createElement(tag);
  e.className = cls;
  e.textContent = text;
  return e;
}

const titleOf = (c: Card): string => c.title.trim() || 'Untitled card';

function svgEl(d: string): SVGSVGElement {
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 14 14');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', d);
  svg.appendChild(p);
  return svg;
}

function rowEl(card: Card, icon?: keyof typeof ICON, link?: Neighbour['link']): HTMLElement {
  const b = make('button', 'side-row');
  b.setAttribute('type', 'button');
  b.dataset.card = card.id;
  b.title = titleOf(card) + (link?.label ? ' (' + link.label + ')' : '');
  if (icon) {
    const svg = svgEl(ICON[icon]);
    svg.setAttribute('aria-hidden', 'true');
    b.appendChild(svg);
  }
  const st = cardStatus(card);
  const dot = make('span', 'side-dot');
  dot.dataset.status = st;
  // As on the card: any type tag, and the colour it was saved with.
  const type = cardType(card);
  dot.classList.toggle('typed', !!type);
  if (type) dot.style.setProperty('--type-c', type.color);
  b.append(
    dot,
    make('span', 'side-num', '#' + card.num),
    make('span', 'side-title', titleOf(card)),
  );
  b.classList.toggle('dropped', st === 'dropped');
  b.classList.toggle('done', st === 'done');
  if (link) {
    b.dataset.link = link.id;
    b.appendChild(link.label ? make('small', '', link.label) : make('small', 'side-off'));
  }
  if (st === 'done') {
    const tick = svgEl(ICON.done);
    tick.classList.add('side-tick');
    tick.setAttribute('role', 'img');
    tick.setAttribute('aria-label', 'Done');
    b.appendChild(tick);
  }
  return b;
}

/** A link to a card on another board: a click goes there, or to the panel if that card was deleted. */
function farRow(l: CardLink): HTMLElement {
  const far = farCard(l.far);
  const b = make('button', 'side-far');
  b.setAttribute('type', 'button');
  b.dataset.far = l.id;
  b.title = far.gone ? 'This card was deleted' : far.title;
  const meta = make('span', 'xl-meta');
  const arrow = svgEl(WAY_ICON[l.way]);
  arrow.setAttribute('aria-hidden', 'true');
  meta.append(arrow);
  if (l.label) meta.append(make('b', '', l.label));
  meta.append(make('span', '', (l.label ? '\u00b7 ' : '') + far.board));
  const title = make('span', 'side-far-title');
  title.append(
    make('span', 'xl-n', '#' + far.num),
    ' ',
    make(far.gone ? 's' : 'span', '', far.title),
  );
  const text = make('span', '');
  text.append(meta, title);
  b.append(text);
  if (!far.gone) {
    const go = svgEl(ICON.go);
    go.setAttribute('aria-hidden', 'true');
    b.append(go);
  }
  return b;
}

/** A row of Open comments: the number of new ones, or of all. */
function openRow(card: Card): HTMLElement {
  const b = make('button', 'side-row');
  b.setAttribute('type', 'button');
  b.dataset.card = card.id;
  b.title = titleOf(card);
  const fresh = unseen(card).length;
  const count = make(
    'span',
    'side-talk',
    fresh ? fresh + ' new' : String(card.comments?.length ?? 0),
  );
  count.classList.toggle('new', !!fresh);
  b.append(
    make('span', 'side-num', '#' + card.num),
    make('span', 'side-title', titleOf(card)),
    count,
  );
  if (card.id === shown) b.setAttribute('aria-current', 'true');
  return b;
}

/** Marks the rows without a label whose card is outside the part of the canvas that shows. */
function paintOffScreen(): void {
  const { x, y, k } = store.view;
  const vp = query('#viewport', HTMLElement);
  const w = vp.clientWidth - sideWidth(),
    h = vp.clientHeight;
  side()
    .querySelectorAll<HTMLElement>('.side-off')
    .forEach((el) => {
      const id = el.closest<HTMLElement>('.side-row')?.dataset.card;
      // A card behind a tile isn't drawn where it is saved.
      if (!id || !cardById(id) || minFrameOf(id)) return;
      const r = rectOf(id);
      const out =
        (r.x + r.w) * k + x <= 0 ||
        r.x * k + x >= w ||
        (r.y + r.h) * k + y <= 0 ||
        r.y * k + y >= h;
      el.textContent = out ? 'off screen' : '';
    });
}

/** The view has come to rest. */
export function sideViewSettled(): void {
  if (!side().hidden) paintOffScreen();
}

/** Rings the card of the row under the pointer or the keyboard, or the tile it is behind. */
function paintRing(): void {
  const id = store.sideHover?.card;
  const tile = id && minFrameOf(id);
  const el = (tile ? store.frameEls.get(tile.id) : id && store.cardEls.get(id)) || null;
  if (el === ringed) return;
  ringed?.classList.remove('side-hit');
  el?.classList.add('side-hit');
  ringed = el;
}

/**
 * Brings the sidebar in line with the selection and the board. Every redraw of
 * the highlights calls it, so it rebuilds the rows only when what they show
 * has changed, and never during a drag.
 */
export function renderSidebar(): void {
  if (store.dragCardId || store.resizingId) return;
  if (board !== store.currentId) {
    board = store.currentId;
    shown = null;
  }
  // Followed while closed too, so opening it shows the last card.
  if (store.selected && store.selected.type === 'card') shown = store.selected.id;
  const card = (shown && cardById(shown)) || null;
  if (!card) shown = null;
  if (side().hidden) {
    drawn = '';
    paintRing();
    return;
  }
  const near = neighbours(card ? store.state.links : [], card ? card.id : '');
  const away = card ? linksOf(card.id) : [];
  const focus = focusCards(store.state.cards);
  const open = openConversations(store.state.cards);
  const face = (c: Card | undefined): unknown =>
    c && [c.id, c.num, c.title, cardStatus(c), cardType(c)?.color, c.x, c.y];
  const rows = (list: Neighbour[]): unknown =>
    list.map((n) => [n.link.id, n.link.dir, n.link.label, face(cardById(n.card))]);
  const sig = JSON.stringify([
    board,
    card && face(card),
    rows(near.out),
    rows(near.in),
    rows(near.loose),
    away.map((l) => [l, { ...farCard(l.far), card: null }]),
    focus.map(face),
    card?.comments?.length,
    open.map((c) => [c.id, c.num, c.title, c.comments?.length, unseen(c).length]),
    [...store.minimized],
  ]);
  if (sig !== drawn) {
    drawn = sig;
    draw(card, near, away, focus, open);
  }
  paintRing();
}

function draw(
  card: Card | null,
  near: ReturnType<typeof neighbours>,
  away: readonly CardLink[],
  focus: Card[],
  open: Card[],
): void {
  // Rebuilding drops the focused row; the keyboard goes on from the same card's, or the top.
  const active = document.activeElement;
  const from =
    active instanceof HTMLElement && active.closest('.side-row, .side-far') ? active : null;
  const home = from?.closest('section')?.id;
  // The rows under the pointer are new: it enters them again if it is still there.
  store.sideHover = null;

  query('#side-none', HTMLElement).hidden = !!card;
  const top = query('#side-card', HTMLButtonElement);
  top.hidden = part('links').hidden = part('comments').hidden = !card;
  query('#side-comments .side-count', HTMLElement).textContent = String(
    card?.comments?.length ?? 0,
  );
  const links = query('#side-links .side-body', HTMLElement);
  if (card) {
    top.replaceChildren(
      make('span', 'side-num', '#' + card.num + ' \u00b7 ' + statusLabel(cardStatus(card))),
      make('b', '', titleOf(card)),
    );
    let count = 0;
    const list: HTMLElement[] = [];
    const group = (name: string, found: Neighbour[], icon: (n: Neighbour) => keyof typeof ICON) => {
      const els = found.flatMap((n) => {
        const c = cardById(n.card);
        return c ? [rowEl(c, icon(n), n.link)] : [];
      });
      if (!els.length) return;
      count += els.length;
      list.push(make('h4', '', name + ' ' + els.length), ...els);
    };
    group('Out', near.out, () => 'out');
    group('In', near.in, () => 'in');
    group('Both ways or no arrow', near.loose, (n) => (n.link.dir === 'both' ? 'both' : 'none'));
    if (away.length) {
      count += away.length;
      list.push(make('h4', '', 'On other boards ' + away.length), ...away.map(farRow));
    }
    if (!count) {
      const p = make('p', 'side-empty', 'No links yet.');
      p.appendChild(make('span', 'side-how', ' Drag from the edge of the card to make one.'));
      list.push(p);
    }
    links.replaceChildren(...list);
    query('#side-links .side-count', HTMLElement).textContent = String(count);
  } else links.replaceChildren();

  const list = query('#side-open .side-body', HTMLElement);
  const at = list.scrollTop;
  query('#side-open .side-count', HTMLElement).textContent = String(open.length);
  list.replaceChildren(
    ...(open.length ? open.map(openRow) : [make('p', 'side-empty', 'No open comments.')]),
  );
  list.scrollTop = at;

  query('#side-focus .side-count', HTMLElement).textContent = String(focus.length);
  const none = make('p', 'side-empty', 'No Focus cards yet.');
  none.appendChild(make('span', 'side-how', ' Press 1 on a card.'));
  query('#side-focus .side-body', HTMLElement).replaceChildren(
    ...(focus.length ? focus.map((c) => rowEl(c)) : [none]),
  );
  paintOffScreen();
  if (from) {
    const same = [...side().querySelectorAll<HTMLElement>('.side-row, .side-far')].find(
      (r) =>
        r.dataset.card === from.dataset.card &&
        r.dataset.far === from.dataset.far &&
        r.closest('section')?.id === home,
    );
    (same ?? top).focus({ preventScroll: !same });
  }
}

/** The row under the pointer or the keyboard lights its link and card. */
function setHover(t: EventTarget | null): void {
  const row = t instanceof Element ? t.closest<HTMLElement>('.side-row') : null;
  const next = row?.dataset.card
    ? { card: row.dataset.card, link: row.dataset.link ?? null }
    : null;
  if (next?.card === store.sideHover?.card && next?.link === store.sideHover?.link) return;
  store.sideHover = next;
  refreshHighlights();
}

/** What was stored: anything unreadable is closed, with nothing folded. */
function stored(): { open: boolean; fold: unknown[] } {
  try {
    const v: unknown = JSON.parse(lsGet(SIDE_KEY) ?? 'null');
    if (typeof v === 'object' && v !== null)
      return {
        open: 'open' in v && v.open === true,
        fold: 'fold' in v && Array.isArray(v.fold) ? v.fold : [],
      };
  } catch {
    // Not ours, or cut short.
  }
  return { open: false, fold: [] };
}

export function initSidebar(): void {
  const el = side();
  const { open, fold } = stored();
  PARTS.forEach((p) => {
    setFolded(p, fold.includes(p));
    query(`#side-${p} .side-head`, HTMLElement).addEventListener('click', () => {
      setFolded(p, !part(p).classList.contains('folded'));
      save();
      if (p === 'comments') renderComments();
    });
  });
  el.hidden = !open || narrow();
  query('#side-toggle', HTMLButtonElement).addEventListener('click', toggleSidebar);
  query('#side-close', HTMLButtonElement).addEventListener('click', () => setOpen(false));
  el.addEventListener('pointerover', (e) => {
    // A finger has no hover: its tap goes straight to the card.
    if (e.pointerType !== 'touch') setHover(e.target);
  });
  el.addEventListener('pointerleave', () => setHover(null));
  el.addEventListener('focusin', (e) => {
    if (e.target instanceof Element && e.target.matches(':focus-visible')) setHover(e.target);
  });
  el.addEventListener('focusout', () => setHover(null));
  el.addEventListener('click', (e) => {
    const away = e.target instanceof Element && e.target.closest<HTMLElement>('.side-far');
    const link = away && shown && linksOf(shown).find((l) => l.id === away.dataset.far);
    if (link && shown) {
      const from = shown;
      if (narrow()) setOpen(false);
      if (!farCard(link.far).gone) return void follow(link.far, from);
      jumpTo(from);
      return toggleCrosslinks(from);
    }
    const row = e.target instanceof Element ? e.target.closest('.side-row, #side-card') : null;
    const id = row instanceof HTMLElement && (row.dataset.card ?? shown);
    if (!id) return;
    if (narrow()) setOpen(false);
    jumpTo(id);
  });
  window.addEventListener('resize', sideViewSettled);
}
