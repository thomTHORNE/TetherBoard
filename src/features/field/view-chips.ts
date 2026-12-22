// The composed view (docs/proposals/toolbar.md section 2): what shapes this
// viewer's view - the lens, Solo and the filters, in that order - as chips on
// the field's one line at rest, and in full in the open list's "Showing" row.
import { statusLabel } from '../../status/status';
import { frameById, store } from '../../store/store';
import { query } from '../../util/dom';
import { fitCount } from '../../util/fit';
import { removeFilter } from '../filter/filter-ui';
import { endSolo } from '../minimize/solo';
import { setLens } from '../status/lens-ui';
import { refreshResults } from './results';

/** The field's gap and side padding, and the room kept for "+N" and for the text box (app.css `.tag-filter`). */
const GAP = 7;
const PADDING = 20;
const MORE = 32;
const INPUT = 8;

const CROSS = '<svg viewBox="0 0 9 9"><path d="M2 2l5 5M7 2L2 7"/></svg>';

/**
 * One part of the view as a chip: with a colour for a filter, which rings
 * cards; without one, grey with an eye, for what fades or hides the rest.
 */
export function viewChip(key: string, label: string, title: string, color?: string): HTMLElement {
  const chip = document.createElement('span');
  chip.className = 'tag view-chip';
  chip.title = title;
  if (color) chip.style.setProperty('--tc', color);
  else {
    chip.classList.add('fades');
    chip.append(query('#lens-chip svg', SVGElement).cloneNode(true));
  }
  const lab = document.createElement('span');
  lab.className = 'tag-label';
  lab.textContent = label;
  const x = document.createElement('button');
  x.type = 'button';
  x.className = 'chip-x';
  x.dataset.key = key;
  x.innerHTML = CROSS;
  chip.append(lab, x);
  return chip;
}

/** The name of the frame Solo keeps open, or null without Solo. */
function soloName(): string | null {
  const fr = store.solo && frameById(store.solo.frame);
  return fr ? fr.title.trim() || 'Untitled frame' : null;
}

/** Takes one part out of the view; `key` is 'lens', 'solo' or a filter's key (which contains ':'). */
export function removePart(key: string): void {
  if (key === 'lens') setLens('all');
  else if (key === 'solo') endSolo();
  else removeFilter(key);
}

/** The open list's row with every part in full, or null when nothing shapes the view. */
export function showingRow(): HTMLElement | null {
  const solo = soloName();
  const chips: (HTMLElement | string)[] = [];
  const add = (key: string, label: string, color?: string): void => {
    const chip = viewChip(key, label, label, color);
    chip.lastElementChild?.setAttribute('aria-label', 'Remove ' + label);
    chips.push(chip);
  };
  if (store.lens !== 'all') add('lens', lensName());
  if (solo !== null) add('solo', 'Solo: ' + solo);
  if (store.filterTags.length > 1) chips.push('any of');
  store.filterTags.forEach((t) => add(t.key, t.label, t.color));
  if (!chips.length) return null;
  const row = document.createElement('div');
  row.className = 'filter-group filter-showing';
  const h = document.createElement('h3');
  h.textContent = 'Showing';
  const body = document.createElement('div');
  body.append(...chips);
  row.append(h, body);
  return row;
}

const lensName = (): string => (store.lens === 'current' ? 'Current' : statusLabel('focus'));

/** Folds the chips that don't fit on the line into "+N". The open field shows none, so there is nothing to measure. */
export function foldChips(): void {
  const box = query('#tag-filter', HTMLElement);
  if (box.classList.contains('open')) return;
  // Not those of the list, which is inside the field too.
  const chips = [
    ...box.querySelectorAll<HTMLElement>(':scope > .view-chip, #filter-chips > .view-chip'),
  ].filter((c) => !c.hidden);
  const more = query('#filter-more', HTMLButtonElement);
  chips.forEach((c) => c.classList.remove('folded'));
  more.hidden = true;
  if (!chips.length) return;
  // At their full width, not as the line has shrunk them.
  box.classList.add('measure');
  const wide = (el: Element): number => el.getBoundingClientRect().width;
  // The word, the count and the key each take a gap too, when they are shown.
  const beside = ['#field-lead', '#filter-count', '#field-space'].map((q) =>
    wide(query(q, HTMLElement)),
  );
  const room =
    box.clientWidth -
    PADDING -
    INPUT -
    GAP -
    // The hint shrinks to nothing, but for its gap.
    (query('#lens-hint', HTMLElement).hidden ? 0 : GAP) -
    beside.reduce((n, w) => n + (w && w + GAP), 0);
  const n = fitCount(chips.map(wide), GAP, room, MORE);
  box.classList.remove('measure');
  chips.forEach((c, i) => c.classList.toggle('folded', i >= n));
  more.hidden = n === chips.length;
  more.textContent = '+' + (chips.length - n);
}

/** Writes the view in the field, and in the list if it is open: after a change to the lens, Solo or the filter. */
export function refreshView(): void {
  const lens = query('#lens-chip', HTMLElement);
  const solo = query('#solo-chip', HTMLElement);
  const name = soloName();
  lens.hidden = store.lens === 'all';
  query('#lens-name', HTMLElement).textContent = lensName();
  solo.hidden = name === null;
  solo.title = 'Solo: ' + (name ?? '');
  query('#solo-name', HTMLElement).textContent = name ?? '';
  query('#tag-filter', HTMLElement).classList.toggle(
    'showing',
    !lens.hidden || !solo.hidden || store.filterTags.length > 0,
  );
  foldChips();
  refreshResults();
}

/** Registers the listeners of the lens chip's × and of "+N", which opens the list. */
export function initViewChips(): void {
  query('#lens-end', HTMLButtonElement).addEventListener('click', () => setLens('all'));
  query('#filter-more', HTMLButtonElement).addEventListener('click', () =>
    query('#filter-input', HTMLInputElement).focus(),
  );
  window.addEventListener('resize', foldChips);
}
