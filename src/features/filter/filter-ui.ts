// The tag filter bar: chips for the active filter, the options menu, and the
// `#n` / `#n.p` jump (docs/architecture/modules.md §5.11). The matching rules
// are in src/filter/filter.ts.
import type { FilterTag } from '../../schema/types';
import {
  boardTags,
  filterOptions,
  matchesFilter,
  numQuery,
  statusOptions,
} from '../../filter/filter';
import { cardStatus } from '../../status/status';
import { cardById, store } from '../../store/store';
import { flashPin } from '../pins/pins';
import { goToCard } from '../cards/cards';
import { renderLinks } from '../links/links';
import { query } from '../../util/dom';
import { plural } from '../../util/text';

interface FilterEls {
  box: HTMLDivElement;
  input: HTMLInputElement;
  menu: HTMLDivElement;
  chips: HTMLDivElement;
  count: HTMLSpanElement;
}

// Private feature state (§4): the bar's elements, looked up by initFilter at
// the moment v1 looked them up at load, and the highlighted menu row.
let els: FilterEls | null = null;
let filterActive = 0;

// v1 read these elements from consts, so a render before load reached the
// filter section threw (v1-map T14); it never happens, and this throws too.
function ui(): FilterEls {
  if (!els) throw new Error('initFilter() has not run');
  return els;
}

/** Rebuilds the chips, the cards' `.match` class, the count and the placeholder from `store.filterTags`. */
export function renderFilter(): void {
  const { box, input, menu, chips, count } = ui();
  // filterKeys is replaced, never mutated: it is rebuilt only here.
  store.filterKeys = new Set(store.filterTags.map((t) => t.key));
  chips.textContent = '';
  store.filterTags.forEach((t) => {
    const chip = document.createElement('span');
    chip.className = 'tag';
    chip.style.setProperty('--tc', t.color);
    chip.title =
      (t.prop === 'is' ? 'Status: ' : t.prop === 'type' ? 'Type: ' : 'Custom: ') + t.label;
    const lab = document.createElement('span');
    lab.className = 'tag-label';
    lab.textContent = t.label;
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'chip-x';
    x.dataset.key = t.key;
    x.setAttribute('aria-label', 'Remove filter ' + t.label);
    x.innerHTML = '<svg viewBox="0 0 9 9"><path d="M2 2l5 5M7 2L2 7"/></svg>';
    chip.append(lab, x);
    chips.appendChild(chip);
  });
  let n = 0;
  store.cardEls.forEach((el, id) => {
    const c = cardById(id);
    const on = !!c && matchesFilter(c, store.filterKeys);
    if (on) n++;
    el.classList.toggle('match', on);
  });
  count.textContent = store.filterKeys.size ? plural(n, 'card', 'cards') : '';
  box.classList.toggle('active', store.filterKeys.size > 0);
  input.placeholder = store.filterKeys.size ? 'Add tag' : 'Filter by tag or #number';
  if (!menu.hidden) renderFilterMenu();
  // A tile counts its matching cards, and its size can change with that count.
  if (store.minimized.size) renderLinks();
}

/** What the menu offers for the typed text: statuses first, then board tags. */
function menuOptions(): (FilterTag & { count?: number })[] {
  const { input } = ui();
  const statuses = statusOptions(input.value, store.filterKeys).map((o) => ({
    ...o,
    count: store.state.cards.filter((c) => 'is:' + cardStatus(c) === o.key).length,
  }));
  return [...statuses, ...filterOptions(store.state.cards, store.filterKeys, input.value)];
}

function renderFilterMenu(): void {
  const { input, menu } = ui();
  const opts = menuOptions();
  // v1-quirk: ArrowDown with no options sets filterActive to -1, and this clamp
  // keeps it there, so if options appear without a reset (a render from a tag
  // edit while the menu is open) no row is highlighted and Enter adds nothing.
  filterActive = Math.min(filterActive, Math.max(0, opts.length - 1));
  menu.textContent = '';
  const target = numQuery(input.value, store.state.cards);
  if (target) {
    const g = document.createElement('div');
    g.className = 'filter-goto';
    const b = document.createElement('b');
    b.textContent = target.pin
      ? '#' +
        target.card.num +
        '.' +
        target.pin.n +
        ' ' +
        (target.pin.note || 'Marker ' + target.pin.n)
      : '#' + target.card.num + ' ' + (target.card.title || 'Untitled card');
    g.append('Enter: go to ', b);
    menu.appendChild(g);
  }
  if (!opts.length) {
    const p = document.createElement('div');
    p.className = 'filter-empty';
    p.textContent = boardTags(store.state.cards).length
      ? 'No other tags match'
      : 'No tags on this board yet';
    menu.appendChild(p);
    return;
  }
  let lastProp: FilterTag['prop'] | null = null;
  opts.forEach((t, i) => {
    if (t.prop !== lastProp) {
      lastProp = t.prop;
      const h = document.createElement('h3');
      h.textContent = t.prop === 'is' ? 'Status' : t.prop === 'type' ? 'Type' : 'Custom';
      menu.appendChild(h);
    }
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'filter-opt' + (i === filterActive ? ' on' : '');
    b.dataset.key = t.key;
    const chip = document.createElement('span');
    chip.className = 'tag';
    chip.style.setProperty('--tc', t.color);
    const lab = document.createElement('span');
    lab.className = 'tag-label';
    lab.textContent = t.label;
    chip.appendChild(lab);
    const cnt = document.createElement('small');
    cnt.textContent = String(t.count ?? 0);
    b.append(chip, cnt);
    menu.appendChild(b);
  });
}

function openFilterMenu(): void {
  filterActive = 0;
  ui().menu.hidden = false;
  renderFilterMenu();
}

function closeFilterMenu(): void {
  ui().menu.hidden = true;
}

/** Adds the board tag with this key to the filter, unless it is unknown or already active. */
export function addFilter(key: string): void {
  const { input } = ui();
  const t =
    boardTags(store.state.cards).find((x) => x.key === key) ??
    statusOptions(key, new Set<string>()).find((x) => x.key === key);
  if (!t || store.filterKeys.has(key)) return;
  // filterTags is mutated here but replaced in removeFilter, as in v1.
  store.filterTags.push({ key: t.key, prop: t.prop, label: t.label, color: t.color });
  input.value = '';
  filterActive = 0;
  renderFilter();
}

export function removeFilter(key: string): void {
  store.filterTags = store.filterTags.filter((t) => t.key !== key);
  renderFilter();
}

// The key of a chip or option button. Both always carry data-key; '' stands in
// for a missing one, which, like v1's undefined, matches no tag key (every key
// contains ':').
function keyOf(el: HTMLElement): string {
  return el.dataset.key ?? '';
}

/** Looks up the bar's elements and registers its listeners, in v1's order. */
export function initFilter(): void {
  const box = query('#tag-filter', HTMLDivElement);
  const input = query('#filter-input', HTMLInputElement);
  const menu = query('#filter-menu', HTMLDivElement);
  const chips = query('#filter-chips', HTMLDivElement);
  const count = query('#filter-count', HTMLSpanElement);
  els = { box, input, menu, chips, count };

  // Pointer and click targets here are always elements; v1 would have thrown
  // on anything else, which did nothing, as returning does.
  box.addEventListener('pointerdown', (e) => {
    if (!(e.target instanceof Element)) return;
    if (!e.target.closest('button')) {
      e.preventDefault();
      input.focus();
    }
  });
  input.addEventListener('focus', openFilterMenu);
  input.addEventListener('input', () => {
    filterActive = 0;
    menu.hidden = false;
    renderFilterMenu();
  });
  input.addEventListener('keydown', (e) => {
    const opts = menuOptions();
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      filterActive = Math.min(opts.length - 1, filterActive + 1);
      renderFilterMenu();
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      filterActive = Math.max(0, filterActive - 1);
      renderFilterMenu();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // A `#n` / `#n.p` query jumps to the card instead of adding a filter.
      const target = numQuery(input.value, store.state.cards);
      if (target) {
        input.value = '';
        closeFilterMenu();
        input.blur();
        goToCard(target.card);
        if (target.pin) flashPin(target.card, target.pin);
      } else if (opts[filterActive]) addFilter(opts[filterActive].key);
    } else if (e.key === 'Backspace' && !input.value && store.filterTags.length) {
      removeFilter(store.filterTags[store.filterTags.length - 1].key);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      // Keeps the window keydown's Escape (close popover/panel, deselect) from also running.
      e.stopPropagation();
      if (input.value) {
        input.value = '';
        renderFilterMenu();
      } else {
        closeFilterMenu();
        input.blur();
      }
    }
  });
  // Deferred one task: the menu stays open if focus is back in the input by then.
  input.addEventListener('blur', () =>
    setTimeout(() => {
      if (document.activeElement !== input) closeFilterMenu();
    }, 0),
  );
  menu.addEventListener('pointerdown', (e) => e.preventDefault());
  menu.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const b = e.target.closest('.filter-opt');
    if (b instanceof HTMLElement) {
      addFilter(keyOf(b));
      input.focus();
    }
  });
  chips.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const x = e.target.closest('.chip-x');
    if (x instanceof HTMLElement) removeFilter(keyOf(x));
  });
}
