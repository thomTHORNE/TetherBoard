// The field's text box and its results list (docs/proposals/toolbar.md
// section 5): what a text finds, the highlighted row, and what Enter or a
// click does. The search rules are in src/search/search.ts; the chips and the
// rings are in features/filter/filter-ui.ts.
import { search, searchesSheets } from '../../search/search';
import type { Group, Hit, HitKind, Range, SearchInput } from '../../search/search';
import { clean } from '../../schema/clean';
import type { Card } from '../../schema/types';
import { cardById, groupOf, store } from '../../store/store';
import { query } from '../../util/dom';
import { openBoard } from '../boards/boards';
import { goToCard } from '../cards/cards';
import { contributedTag } from '../cards/contributed';
import { goToComment } from '../comments/popover';
import { addFilter, removeFilter } from '../filter/filter-ui';
import { goToFrame } from '../frames/frames';
import { goToLane } from '../lanes/lanes-ui';
import { goToLink } from '../links/links';
import { flashPin } from '../pins/pins';
import { offered, runAction } from './actions';
import { fieldState, setField } from './field-state';
import { removePart, showingRow } from './view-chips';

/** The rows' icons: those of the action list in index.html, or drawn here when it has none. */
const ICONS: Readonly<Record<HitKind, string>> = {
  card: '<use href="#i-card"/>',
  filter: '<path d="M1.5 7.5V2h5.5l5.5 5.5-5.5 5.5z"/><circle cx="4.5" cy="4.8" r=".9"/>',
  frame: '<use href="#i-frame"/>',
  lane: '<use href="#i-lane"/>',
  link: '<path d="M6 8a2.5 2.5 0 0 0 3.5 0l2-2A2.5 2.5 0 0 0 8 2.5l-.8.8"/><path d="M8 6a2.5 2.5 0 0 0-3.5 0l-2 2A2.5 2.5 0 0 0 6 11.5l.8-.8"/>',
  note: '<path d="M7 12.5S2.8 8.6 2.8 5.7a4.2 4.2 0 0 1 8.4 0C11.2 8.6 7 12.5 7 12.5z"/><circle cx="7" cy="5.7" r="1.2"/>',
  comment:
    '<path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h7A1.5 1.5 0 0 1 12 3.5v4A1.5 1.5 0 0 1 10.5 9H7l-3 3V9h-.5A1.5 1.5 0 0 1 2 7.5z"/>',
  board: '<use href="#i-board"/>',
  action: '<path d="M8 1.5L3 8h4l-1 4.5L11 6H7z"/>',
};
/** What Enter does, for the rows that don't go somewhere on the board. */
const VERBS: Readonly<Partial<Record<HitKind, string>>> = {
  filter: 'ring',
  board: 'open',
  action: 'run',
};
const FOOT =
  '↑ ↓ move · Enter does what the row says · #12 goes to card 12, #3.2 to its image note · is:focus filters by status · Esc goes back';
/** The id of a category's "N more" row is this and the category's key. */
const MORE = 'more:';

interface FieldEls {
  input: HTMLInputElement;
  menu: HTMLElement;
}

// Private feature state: the elements, set by initResults; the highlighted
// row's id, null for none; whether the list last drawn was empty; and the
// categories the user asked to see in full.
let els: FieldEls | null = null;
let active: string | null = null;
let wasEmpty = false;
let full = new Set<string>();

function ui(): FieldEls {
  if (!els) throw new Error('initResults() has not run');
  return els;
}

// The cards of other sheets' stored bodies, read once per body: a save or a
// remote change brings a new one, and every key typed searches them all.
const stored = new WeakMap<object, readonly Card[]>();

function cardsOf(id: string): readonly Card[] {
  const data = store.boards.get(id)?.data;
  if (typeof data !== 'object' || data === null) return [];
  let cards = stored.get(data);
  if (!cards) stored.set(data, (cards = clean(data).cards));
  return cards;
}

/** The open board's grouping, when it has other sheets to search. */
function sheets(): (SearchInput['sheets'] & { board: string }) | undefined {
  const g = groupOf(store.currentId);
  const open = g?.sheets.find((s) => s.id === store.currentId);
  if (!g || !open || g.sheets.length < 2) return undefined;
  const others = g.sheets
    .filter((s) => s !== open)
    .map((s) => ({ id: s.id, name: s.name, cards: cardsOf(s.id) }));
  return { board: g.name, open: open.name, others };
}

const groups = (): Group[] =>
  search({
    sheets: sheets(),
    board: store.state,
    boards: store.boards.values(),
    currentId: store.currentId,
    keys: store.filterKeys,
    actions: offered(),
    text: ui().input.value,
    all: full,
  });

const rowIds = (gs: readonly Group[]): string[] =>
  gs.flatMap((g) => [...g.hits.map((h) => h.id), ...(g.more ? [MORE + g.key] : [])]);

function span(cls: string, text: string, at: Range | null = null): HTMLSpanElement {
  const el = document.createElement('span');
  el.className = cls;
  if (at) {
    const b = document.createElement('b');
    b.textContent = text.slice(at[0], at[1]);
    el.append(text.slice(0, at[0]), b, text.slice(at[1]));
  } else el.textContent = text;
  return el;
}

function rowEl(id: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'filter-opt' + (id === active ? ' on' : '');
  b.dataset.key = id;
  return b;
}

function hitEl(h: Hit): HTMLButtonElement {
  const b = rowEl(h.id);
  b.innerHTML = `<svg viewBox="0 0 14 14" aria-hidden="true">${ICONS[h.kind]}</svg>`;
  const sub = document.createElement('small');
  sub.append(...span('', h.sub, h.subAt).childNodes);
  b.append(span('tag-label', h.label, h.at), sub);
  if (h.kind === 'card' && h.contributed) b.append(contributedTag());
  b.append(span('filter-verb', h.board ? 'open sheet' : (VERBS[h.kind] ?? 'go to')));
  return b;
}

/** Draws the list for the text as it is now, under the field. */
function render(): void {
  const { input, menu } = ui();
  const gs = groups();
  const ids = rowIds(gs);
  // A row that has gone takes the highlight with it: Enter must not run its neighbour.
  if (active !== null && !ids.includes(active)) active = null;
  if (active === null && wasEmpty) active = ids[0] ?? null;
  wasEmpty = !ids.length;
  menu.textContent = '';
  const list = document.createElement('div');
  list.className = 'filter-list';
  gs.forEach((g) => {
    const row = document.createElement('div');
    row.className = 'filter-group';
    const h = document.createElement('h3');
    h.textContent = g.label;
    if (g.sheet) h.className = 'filter-sheet';
    if (g.sheet === 'open') h.append(span('', 'this sheet'));
    const rows = document.createElement('div');
    rows.append(...g.hits.map(hitEl));
    if (g.more) {
      const b = rowEl(MORE + g.key);
      b.textContent = g.more + ' more';
      rows.append(b);
    }
    row.append(h, rows);
    list.append(row);
  });
  if (!gs.length) {
    const p = document.createElement('div');
    p.className = 'filter-empty';
    p.textContent = input.value.trim()
      ? 'Nothing matches'
      : store.filterTags.length
        ? 'No other tags on this board'
        : 'No tags on this board yet';
    list.append(p);
  }
  const foot = document.createElement('div');
  foot.className = 'filter-foot';
  const board = searchesSheets(input.value) ? sheets()?.board : undefined;
  foot.textContent = board ? `Every sheet of ${board} is searched · Enter goes there` : FOOT;
  const showing = showingRow();
  if (showing) menu.append(showing);
  menu.append(list, foot);
  menu.querySelector('.on')?.scrollIntoView({ block: 'nearest' });
}

/** Redraws the list if it is open (after a change to the board or the filter). */
export function refreshResults(): void {
  if (els && !els.menu.hidden) render();
}

/** Highlights the first row and draws the list: for a new text, or a new filter. */
function restart(): void {
  full = new Set();
  active = rowIds(groups())[0] ?? null;
  setField('search');
  render();
}

function close(): void {
  setField('rest');
  ui().input.blur();
}

function move(by: 1 | -1): void {
  const ids = rowIds(groups());
  const i = active === null ? -1 : ids.indexOf(active);
  active = ids[i < 0 ? 0 : Math.min(ids.length - 1, Math.max(0, i + by))] ?? null;
  render();
}

/** Does what the row says: the row is looked up again, as the board may have changed since it was drawn. */
function run(id: string | null): void {
  const gs = groups();
  const g = gs.find((x) => MORE + x.key === id);
  if (g) {
    // The highlight goes on to the first row that was folded.
    full.add(g.key);
    active = groups().find((x) => x.key === g.key)?.hits[g.hits.length]?.id ?? null;
    render();
    return;
  }
  const hit = gs.flatMap((x) => x.hits).find((h) => h.id === id);
  if (!hit) return render();
  if (hit.kind === 'filter') {
    ui().input.value = '';
    addFilter(hit.target);
    restart();
    return;
  }
  close();
  goTo(hit);
}

async function goToSheet(board: string, cardId: string): Promise<void> {
  await openBoard(board);
  // Saving the board left behind takes a moment: another may have been opened since, or the card deleted.
  const card = store.currentId === board && cardById(cardId);
  if (card) goToCard(card);
}

function goTo(hit: Hit): void {
  if (hit.kind === 'frame') goToFrame(hit.target);
  else if (hit.kind === 'lane') goToLane(hit.target);
  else if (hit.kind === 'link') goToLink(hit.target);
  else if (hit.kind === 'board') void openBoard(hit.target);
  else if (hit.kind === 'action') runAction(hit.target);
  else if (hit.board) void goToSheet(hit.board, hit.target);
  else {
    const card = cardById(hit.target);
    if (!card) return;
    goToCard(card);
    const pin = (card.marks || []).find((p) => p.id === hit.pinId);
    if (pin) flashPin(card, pin);
    if (hit.commentId) goToComment(card.id, hit.commentId);
  }
}

/** Looks up the field's elements and registers their listeners. */
export function initResults(): void {
  const input = query('#filter-input', HTMLInputElement);
  const menu = query('#filter-menu', HTMLElement);
  els = { input, menu };

  input.addEventListener('focus', restart);
  input.addEventListener('input', restart);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      move(e.key === 'ArrowDown' ? 1 : -1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      run(active);
    } else if (e.key === 'Backspace' && !input.value && store.filterTags.length) {
      removeFilter(store.filterTags[store.filterTags.length - 1].key);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      // Keeps the window keydown's Escape (close popover/panel, deselect) from also running.
      e.stopPropagation();
      if (input.value) {
        input.value = '';
        restart();
      } else close();
    }
  });
  // Deferred one task: the list stays open if focus is back in the input by then.
  input.addEventListener('blur', () =>
    setTimeout(() => {
      if (document.activeElement !== input && fieldState() === 'search') setField('rest');
    }, 0),
  );
  window.addEventListener('resize', refreshResults);
  // A press on what is open keeps the focus, and a touch keyboard, where they are.
  query('#field-drop', HTMLElement).addEventListener('pointerdown', (e) => {
    if (fieldState() === 'search') e.preventDefault();
  });
  menu.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('.filter-opt, .chip-x') : null;
    if (!(b instanceof HTMLElement)) return;
    if (b.classList.contains('chip-x')) removePart(b.dataset.key ?? '');
    else run(b.dataset.key ?? null);
  });
}
