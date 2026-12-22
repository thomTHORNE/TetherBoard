// The tag filter: chips for the active filter, the rings and the count
// (docs/architecture/modules.md §5.11). The matching rules are in
// src/filter/filter.ts; the bar's text box and results list are in
// features/field/results.ts.
import { boardTags, matchesFilter, statusOptions } from '../../filter/filter';
import { cardById, store } from '../../store/store';
import { refreshResults } from '../field/results';
import { renderLinks } from '../links/links';
import { query } from '../../util/dom';
import { plural } from '../../util/text';

interface FilterEls {
  box: HTMLDivElement;
  input: HTMLInputElement;
  chips: HTMLDivElement;
  count: HTMLSpanElement;
}

// Private feature state (§4): the bar's elements, looked up by initFilter at
// the moment v1 looked them up at load.
let els: FilterEls | null = null;

// v1 read these elements from consts, so a render before load reached the
// filter section threw (v1-map T14); it never happens, and this throws too.
function ui(): FilterEls {
  if (!els) throw new Error('initFilter() has not run');
  return els;
}

/** Rebuilds the chips, the cards' `.match` class, the count and the placeholder from `store.filterTags`. */
export function renderFilter(): void {
  const { box, input, chips, count } = ui();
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
  input.placeholder = store.filterKeys.size ? 'Search' : 'Search or filter';
  refreshResults();
  // A tile counts its matching cards, and its size can change with that count.
  if (store.minimized.size) renderLinks();
}

/** Adds the board tag with this key to the filter, unless it is unknown or already active. */
export function addFilter(key: string): void {
  const t =
    boardTags(store.state.cards).find((x) => x.key === key) ??
    statusOptions(key, new Set<string>()).find((x) => x.key === key);
  if (!t || store.filterKeys.has(key)) return;
  // filterTags is mutated here but replaced in removeFilter, as in v1.
  store.filterTags.push({ key: t.key, prop: t.prop, label: t.label, color: t.color });
  renderFilter();
}

export function removeFilter(key: string): void {
  store.filterTags = store.filterTags.filter((t) => t.key !== key);
  renderFilter();
}

// The key of a chip's × button. It always carries data-key; '' stands in
// for a missing one, which, like v1's undefined, matches no tag key (every key
// contains ':').
function keyOf(el: HTMLElement): string {
  return el.dataset.key ?? '';
}

/** Looks up the bar's elements and registers its listeners, in v1's order. */
export function initFilter(): void {
  const box = query('#tag-filter', HTMLDivElement);
  const input = query('#filter-input', HTMLInputElement);
  const chips = query('#filter-chips', HTMLDivElement);
  const count = query('#filter-count', HTMLSpanElement);
  els = { box, input, chips, count };

  // Pointer and click targets here are always elements; v1 would have thrown
  // on anything else, which did nothing, as returning does.
  box.addEventListener('pointerdown', (e) => {
    if (!(e.target instanceof Element)) return;
    if (!e.target.closest('button')) {
      e.preventDefault();
      input.focus();
    }
  });
  chips.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const x = e.target.closest('.chip-x');
    if (x instanceof HTMLElement) removeFilter(keyOf(x));
  });
}
