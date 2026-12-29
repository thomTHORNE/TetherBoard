// The panel with a card's links to other boards (docs/proposals/links-between-sheets.md,
// round 5, mockups 36 to 38): each link is a bubble that opens to show the
// card and the link's tools, and the field below links to another card. It
// stands where the comments do, follows the selection as they do, and lies
// outside #cards, so using it doesn't hold back remote changes.
import { labelled, restyled, reversed } from '../../crosslinks/card-links';
import type { CardLink } from '../../crosslinks/card-links';
import { sameEnds } from '../../graph/graph';
import { parseMarkdown } from '../../markdown/markdown';
import { cardType } from '../../schema/tags';
import type { Card } from '../../schema/types';
import { searchCards } from '../../search/search';
import type { Group, Hit } from '../../search/search';
import {
  canCrosslink,
  canEdit,
  cardById,
  groupOf,
  minFrameOf,
  sortedBoards,
  store,
} from '../../store/store';
import { storedCards } from '../../store/stored-cards';
import { query } from '../../util/dom';
import { uid } from '../../util/id';
import { toScreenPoint } from '../canvas/canvas';
import { renderMarkdown } from '../cards/markdown-view';
import { closeCommentsPopover } from '../comments/popover';
import { addLink, goToLink } from '../links/links';
import type { LooseEnd } from '../links/links';
import { setSelected } from '../selection/selection';
import { byFinger, keepInView, narrow, placeBeside, placeUnder } from '../shell/beside-card';
import { openSideLinks } from '../sidebar/sidebar';
import { changeLink, deleteLink, makeLink } from './change';
import { follow } from './follow';
import { hidePreview } from './pin';
import { boardLabel, canLink, farCard, linksOf, titleOf, WAY_ICON } from './view';

interface Els {
  box: HTMLElement;
  name: HTMLElement;
  num: HTMLElement;
  list: HTMLElement;
  results: HTMLElement;
  field: HTMLElement;
  input: HTMLInputElement;
  link: HTMLButtonElement;
}

const ICON = {
  go: 'M4.5 9.5l5-5M5.5 4.5h4v4',
  reverse: 'M2 4.5h9M8.5 2l2.5 2.5L8.5 7M12 9.5H3M5.5 7L3 9.5l2.5 2.5',
  label: 'M3 3.5h8M7 3.5V11.5',
  delete: 'M4 4l6 6M10 4l-6 6',
} as const;
/** The id of a board's "N more" row is this and the board's id. */
const MORE = 'more:';

// Private feature state: the card whose links show and its board; the open
// bubble; the link whose label is being written, with its field, which is one
// element so a change arriving meanwhile doesn't replace it; what was last
// drawn; and the search's highlighted row and the boards it lists in full.
let cached: Els | null = null;
let shown: string | null = null;
// The line of a drag that ended in empty space: the panel only searches, and stands at its end.
let line: LooseEnd | null = null;
let board: string | null = null;
let opened: string | null = null;
let labelling: { id: string; field: HTMLInputElement; old: string } | null = null;
let drawn = '';
let drawing = false;
let active: string | null = null;
let full = new Set<string>();

function els(): Els {
  cached ??= {
    box: query('#xlinks', HTMLElement),
    name: query('#xlinks-name', HTMLElement),
    num: query('#xlinks-num', HTMLElement),
    list: query('#xlinks-list', HTMLElement),
    results: query('#xlinks-results', HTMLElement),
    field: query('#xlinks-field', HTMLElement),
    input: query('#xlinks-input', HTMLInputElement),
    link: query('#xlinks-link', HTMLButtonElement),
  };
  return cached;
}

// ---------------------------------------------------------------- open, close

/** Opens the card's links to other boards, or closes them if they show. */
export function toggleCrosslinks(id: string): void {
  if (shown === id && !line) closeCrosslinks();
  else open(id);
}

/** A link dragged from the card ended in empty space: searches for the card it is to go to. */
export function openForDrag(id: string, end: LooseEnd): void {
  open(id, end);
  if (line !== end) end.remove();
}

/** Whether the field can find a card to link to; after a drag also without links between boards, on this board. */
const canSearch = (): boolean => canLink() || (!!line && canEdit());

function open(id: string, end: LooseEnd | null = null): void {
  // A focused pin is inside #cards, which would hold back changes to the board.
  const a = document.activeElement;
  if (a instanceof HTMLElement && a.closest('#cards')) a.blur();
  hidePreview();
  const links = linksOf(id);
  if (!cardById(id) || (end ? !canEdit() : !links.length && !canLink())) return;
  closeCrosslinks();
  closeCommentsPopover();
  if (!(store.selected?.type === 'card' && store.selected.id === id))
    setSelected({ type: 'card', id });
  shown = id;
  line = end;
  board = store.currentId;
  // The one the pin names.
  opened = links.find((l) => !farCard(l.far).gone)?.id ?? null;
  const { box, input } = els();
  box.hidden = false;
  update();
  if (narrow()) keepInView(store.cardEls.get(id), box);
  if ((end || !links.length) && !narrow() && !byFinger()) input.focus({ preventScroll: true });
  else box.focus({ preventScroll: true });
}

export function closeCrosslinks(): void {
  if (!shown) return;
  // Its blur would save a label into a panel that is gone.
  endLabel(true);
  shown = opened = active = null;
  dropLine();
  drawn = '';
  full = new Set();
  const { box, list, results, input } = els();
  if (box.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  box.hidden = true;
  input.value = '';
  list.replaceChildren();
  results.replaceChildren();
}

function dropLine(): void {
  line?.remove();
  line = null;
}

/** Esc: leaves the label, or clears the search, or closes the panel. False if it wasn't open. */
export function escapeCrosslinks(): boolean {
  if (!shown) return false;
  const { box, input } = els();
  if (labelling) {
    endLabel(false);
    box.focus({ preventScroll: true });
  } else if (input.value) {
    input.value = '';
    restart();
  } else closeCrosslinks();
  return true;
}

/** Whether the panel's card is still the selected one, and there to stand beside. */
const besideCard = (): boolean =>
  !!shown &&
  board === store.currentId &&
  !!cardById(shown) &&
  store.selected?.type === 'card' &&
  store.selected.id === shown &&
  !minFrameOf(shown);

/** Brings the panel in line with the links, the boards and the selection, or closes it. */
export function renderCrosslinks(): void {
  if (!shown) return;
  if (besideCard() && (linksOf(shown).length || canSearch())) update();
  else closeCrosslinks();
}

export function placeCrosslinks(): void {
  hidePreview();
  if (!shown) return;
  line?.redraw();
  if (line && !narrow()) placeUnder(els().box, toScreenPoint(line.at));
  else placeBeside(els().box, store.cardEls.get(shown), 0);
}

// ---------------------------------------------------------------- drawing

function make(tag: string, cls: string, text = ''): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
}

/** `d` is one of this module's own paths, never data. */
function icon(d: string): SVGElement {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 14 14" aria-hidden="true"><path d="${d}"/></svg>`;
  return t.content.firstElementChild as SVGElement;
}

function button(act: string, cls: string, label: string, d?: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = cls;
  b.dataset.act = act;
  if (d) {
    b.title = label;
    b.setAttribute('aria-label', label);
    b.append(icon(d));
  } else b.textContent = label;
  return b;
}

/** The field a link's label is written in; `old` is what it says now. */
function labelField(old: string): HTMLInputElement {
  const t = document.createElement('input');
  t.type = 'text';
  t.className = 'xl-label';
  t.maxLength = 60;
  t.autocomplete = 'off';
  t.placeholder = 'Label';
  t.value = old;
  t.setAttribute('aria-label', 'Label of the link');
  // A redraw moves the field, which can blur it too.
  t.addEventListener('blur', () => {
    if (!drawing && labelling?.field === t) endLabel(true);
  });
  return t;
}

function meta(l: CardLink, boardName: string): HTMLElement {
  const row = make('div', 'xl-meta');
  const label = labelling?.id === l.id ? labelling.field : l.label ? make('b', '', l.label) : null;
  const arrow = icon(WAY_ICON[l.way]);
  row.append(...(l.way === 'in' ? [arrow, label] : [label, arrow]).filter((e) => e !== null));
  row.append(make('span', '', (label ? '\u00b7 ' : '') + boardName));
  return row;
}

function linkEl(l: CardLink): HTMLElement {
  const far = farCard(l.far);
  const el = make('div', 'xl-link ' + (l.way === 'in' ? 'in' : 'out'));
  el.dataset.id = l.id;
  const name = [
    make('span', 'xl-n', '#' + far.num),
    ' ',
    make(far.gone ? 's' : 'b', '', far.title),
  ];
  const box = make('div', 'xl-bubble');
  const tools = make('div', 'xl-tools');
  el.append(meta(l, far.board), box);
  if (far.gone) {
    box.classList.add('gone');
    box.append(...name, make('div', '', 'This card was deleted.'));
    if (canLink()) {
      tools.append(button('delete', 'xl-btn danger', 'Delete link'));
      el.append(tools);
    }
    return el;
  }
  if (opened !== l.id) {
    box.classList.add('short');
    const open = button('open', 'xl-open', '');
    open.append(...name);
    open.setAttribute('aria-expanded', 'false');
    box.append(open, button('go', 'xl-go', `Go to #${far.num} ${far.title}`, ICON.go));
    return el;
  }
  const type = far.card && cardType(far.card)?.label;
  if (type) box.append(make('div', 'xl-type', type));
  box.append(...name);
  if (far.card?.desc.trim()) {
    const desc = make('div', 'xl-desc cmt-text');
    renderMarkdown(desc, parseMarkdown(far.card.desc), true);
    box.append(desc);
  }
  const go = button('go', 'xl-btn go', 'Go to card');
  go.append(icon(ICON.go));
  tools.append(go);
  if (canLink())
    tools.append(
      button('reverse', 'xl-tool', 'Reverse direction', ICON.reverse),
      button('label', 'xl-tool', 'Edit the label', ICON.label),
      button('style', 'xl-tool', 'Arrow style', WAY_ICON[l.way]),
      button('delete', 'xl-tool', 'Delete link', ICON.delete),
    );
  el.append(tools);
  return el;
}

/** Rebuilds what has changed since it was last drawn. */
function update(): void {
  const card = shown && cardById(shown);
  if (!card) return;
  const { box, name, num, list, results, field, input, link } = els();
  const links = linksOf(card.id);
  const writing = labelling;
  // Locked or deleted meanwhile; one only just made may still be on its way.
  if (
    writing &&
    (!canLink() || (writing.field.isConnected && !links.some((l) => l.id === writing.id)))
  )
    labelling = null;
  const searching = canSearch() && !!input.value.trim();
  name.textContent = searching || line || !links.length ? 'Link to a card' : 'Other boards';
  num.textContent = '#' + card.num;
  box.setAttribute('aria-label', name.textContent + ', card #' + card.num);
  field.hidden = !canSearch();
  list.hidden = searching || !!line || !links.length;
  results.hidden = !searching;
  link.hidden = !searching || !active;
  const sig = JSON.stringify([
    links.map((l) => [l, farCard(l.far)]),
    canLink(),
    opened,
    labelling?.id,
  ]);
  if (sig !== drawn) {
    drawn = sig;
    drawLinks(links);
  }
  if (searching) drawResults();
  placeCrosslinks();
}

function drawLinks(links: readonly CardLink[]): void {
  const { list, box } = els();
  // Rebuilding drops the focus: it goes back to the label's field, or the same button.
  const a = document.activeElement;
  const at = a instanceof HTMLElement && list.contains(a) ? a : null;
  const id = at?.closest<HTMLElement>('.xl-link')?.dataset.id;
  const field = labelling?.field;
  const isNew = !!field && !field.isConnected;
  const top = list.scrollTop;
  drawing = true;
  list.replaceChildren(...links.map(linkEl));
  drawing = false;
  list.scrollTop = top;
  if (field?.isConnected && (isNew || at === field)) {
    field.focus({ preventScroll: true });
    if (isNew) field.select();
    field.scrollIntoView({ block: 'nearest' });
  } else if (at) {
    const row = id ? rowOf(id) : undefined;
    const next =
      row?.querySelector<HTMLElement>(`[data-act="${at.dataset.act ?? 'go'}"]`) ??
      row?.querySelector<HTMLElement>('[data-act]') ??
      box;
    next.focus({ preventScroll: true });
  }
}

const rowOf = (id: string): HTMLElement | undefined =>
  [...els().list.querySelectorAll<HTMLElement>('.xl-link')].find((e) => e.dataset.id === id);

// ---------------------------------------------------------------- the label

function startLabel(id: string): void {
  endLabel(true);
  // A link only just made has no label yet, and may still be on its way.
  const old = (shown && linksOf(shown).find((l) => l.id === id)?.label) || '';
  labelling = { id, field: labelField(old), old };
  update();
}

/** Leaves the label's field, saving what is in it or not. */
function endLabel(save: boolean): void {
  if (!labelling) return;
  const { id, field, old } = labelling;
  labelling = null;
  if (save && field.value.trim() !== old) changeLink(id, (l) => labelled(l, field.value));
  update();
}

// ---------------------------------------------------------------- the search

/** The open board first, then its other sheets, then every other board. */
function searched(): { id: string; label: string; cards: readonly Card[] }[] {
  const here = store.currentId ?? '';
  const sheets = groupOf(here)?.sheets.map((s) => s.id) ?? [];
  const others = canCrosslink() ? [...sheets, ...sortedBoards().map((b) => b.id)] : [];
  const ids = new Set([here, ...others]);
  return [...ids].map((id) => ({
    id,
    label: boardLabel(id),
    cards: id === here ? store.state.cards.filter((c) => c.id !== shown) : storedCards(id),
  }));
}

const groups = (): Group[] => searchCards(searched(), els().input.value, full);
const rowIds = (gs: readonly Group[]): string[] =>
  gs.flatMap((g) => [...g.hits.map((h) => h.id), ...(g.more ? [MORE + g.key] : [])]);

function resultEl(h: Hit): HTMLButtonElement {
  const b = button('pick', 'xl-row', '');
  b.dataset.key = h.id;
  // The label is "#n title".
  const cut = h.label.indexOf(' ');
  b.append(
    make('span', 'xl-row-n', h.label.slice(0, cut)),
    make('span', 'xl-row-t', h.label.slice(cut + 1)),
    make('span', 'xl-row-s', h.sub),
  );
  if (h.id === active) {
    b.classList.add('on');
    b.append(make('span', 'xl-row-v', 'link'), make('kbd', '', 'Enter'));
  }
  return b;
}

function drawResults(): void {
  const { results } = els();
  const gs = groups();
  // A row that has gone takes the highlight with it: Enter must not link its neighbour.
  if (active !== null && !rowIds(gs).includes(active)) active = null;
  els().link.hidden = !active;
  results.replaceChildren(
    ...gs.flatMap((g) => {
      const h = make('h4', '', g.label);
      if (g.key === store.currentId) h.append(make('span', '', ' \u00b7 this board'));
      const rows = g.hits.map(resultEl);
      if (g.more) {
        const more = button('pick', 'xl-row more', g.more + ' more');
        more.dataset.key = MORE + g.key;
        more.classList.toggle('on', active === MORE + g.key);
        rows.push(more);
      }
      return [h, ...rows];
    }),
  );
  if (!gs.length) results.append(make('p', '', 'No card matches'));
  results.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}

/** For a new text: highlights the first row. */
function restart(): void {
  full = new Set();
  active = rowIds(groups())[0] ?? null;
  update();
}

function move(by: 1 | -1): void {
  const ids = rowIds(groups());
  const i = active === null ? -1 : ids.indexOf(active);
  active = ids[i < 0 ? 0 : Math.min(ids.length - 1, Math.max(0, i + by))] ?? null;
  update();
}

function pick(id: string | null): void {
  // The row is looked up again, as a board may have changed since it was drawn.
  const gs = groups();
  const g = gs.find((x) => MORE + x.key === id);
  if (g) {
    full.add(g.key);
    active = groups().find((x) => x.key === g.key)?.hits[g.hits.length]?.id ?? null;
    return update();
  }
  const hit = gs.flatMap((x) => x.hits).find((h) => h.id === id);
  if (hit?.board) linkTo(hit.board, hit.target);
}

function linkTo(toBoard: string, toCard: string): void {
  const from = shown && cardById(shown);
  if (!from || !store.currentId || !canEdit()) return;
  const { input } = els();
  if (toBoard === store.currentId) {
    // On one board it is a link like any other.
    if (!cardById(toCard)) return;
    const pin = line?.pin ?? null;
    addLink(from.id, toCard, line?.side, null, pin);
    const l = store.state.links.find((x) => sameEnds(x, from.id, toCard, pin, null));
    closeCrosslinks();
    if (l) goToLink(l.id);
    return;
  }
  const card = storedCards(toBoard).find((c) => c.id === toCard);
  if (!card || !canLink()) return;
  input.value = '';
  active = null;
  dropLine();
  const there = linksOf(from.id).find((l) => l.far.board === toBoard && l.far.card === toCard);
  if (there) {
    opened = there.id;
    update();
    rowOf(there.id)?.scrollIntoView({ block: 'nearest' });
    return;
  }
  const id = uid();
  const end = (b: string, c: Card) => ({ board: b, card: c.id, num: c.num, title: c.title });
  opened = null;
  makeLink(
    id,
    {
      a: end(store.currentId, from),
      b: end(toBoard, card),
      dir: 'forward',
      createdAt: Date.now(),
    },
    `#${card.num} ${titleOf(card.title)}`,
  );
  startLabel(id);
}

// ---------------------------------------------------------------- listeners

function onClick(e: MouseEvent): void {
  if (!(e.target instanceof Element) || !shown) return;
  const t = e.target;
  if (t.closest('#xlinks-close')) return closeCrosslinks();
  if (t.closest('#xlinks-expand')) {
    closeCrosslinks();
    return openSideLinks();
  }
  if (t.closest('#xlinks-link')) return pick(active);
  const btn = t.closest<HTMLElement>('[data-act]');
  if (btn?.dataset.act === 'pick') return pick(btn.dataset.key ?? null);
  const id = t.closest<HTMLElement>('.xl-link')?.dataset.id;
  const link = linksOf(shown).find((l) => l.id === id);
  if (!btn || !link) return;
  const act = btn.dataset.act;
  if (act === 'open') {
    opened = link.id;
    update();
    rowOf(link.id)?.scrollIntoView({ block: 'nearest' });
  } else if (act === 'go') void follow(link.far, shown);
  else if (!canLink()) return;
  else if (act === 'label') startLabel(link.id);
  else if (act === 'reverse') changeLink(link.id, reversed);
  else if (act === 'style') changeLink(link.id, restyled);
  else if (act === 'delete') {
    // With the last one gone there is nothing left to show.
    if (linksOf(shown).length === 1) closeCrosslinks();
    deleteLink(link.id);
  }
}

function onKeyDown(e: KeyboardEvent): void {
  const { input } = els();
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    escapeCrosslinks();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  // The board's keys are for the board: Delete here must not delete the card.
  e.stopPropagation();
  if (e.isComposing) return;
  if (e.target === labelling?.field && e.key === 'Enter') {
    e.preventDefault();
    endLabel(true);
    els().box.focus({ preventScroll: true });
  } else if (e.target === input) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') move(e.key === 'ArrowDown' ? 1 : -1);
    else if (e.key === 'Enter') pick(active);
    else return;
    e.preventDefault();
  }
}

export function initPanel(): void {
  const { box, input } = els();
  box.addEventListener('click', onClick);
  box.addEventListener('keydown', onKeyDown);
  input.addEventListener('input', restart);
  window.visualViewport?.addEventListener('resize', placeCrosslinks);
  window.visualViewport?.addEventListener('scroll', placeCrosslinks);
}
