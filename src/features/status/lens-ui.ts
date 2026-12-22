// The lens (docs/workflow-map.md row 5): All, Current or Focus, from the
// field's #lens. It only changes how cards, frames and links look (`.ghost`),
// so it works on view-only boards and is never written into a board. The
// choice is this viewer's, one for every board, kept in localStorage.
import { LENS_KEY } from '../../schema/keys';
import { LENSES, lensFaded, parseLens } from '../../status/status';
import type { Lens } from '../../status/status';
import { store } from '../../store/store';
import { query } from '../../util/dom';
import { lsGet, lsRemove, lsSet } from '../../util/storage';
import { refreshView } from '../field/view-chips';
import { renderLinks } from '../links/links';

function paintButtons(): void {
  query('#lens', HTMLElement)
    .querySelectorAll<HTMLButtonElement>('button[data-lens]')
    .forEach((b) => b.setAttribute('aria-checked', String(b.dataset.lens === store.lens)));
}

export function setLens(lens: Lens): void {
  if (lens === store.lens) return;
  store.lens = lens;
  if (lens === 'all') lsRemove(LENS_KEY);
  else lsSet(LENS_KEY, lens);
  paintButtons();
  refreshView();
  renderLinks();
}

/**
 * Fades the cards and frames the lens leaves out, and returns the faded cards
 * so the caller can fade the links that touch them. Called by the full and the
 * partial link redraw, after they measure: a status, link or frame change
 * always redraws links.
 */
export function paintLens(): ReadonlySet<string> {
  const f = lensFaded(store.lens, store.state.cards, store.state.frames, store.state.links);
  store.cardEls.forEach((el, id) => el.classList.toggle('ghost', f.cards.has(id)));
  store.frameEls.forEach((el, id) => el.classList.toggle('ghost', f.frames.has(id)));
  const hint = query('#lens-hint', HTMLElement);
  if (hint.hidden === f.noFocus) hint.hidden = !f.noFocus;
  return f.cards;
}

export function initLens(): void {
  store.lens = parseLens(lsGet(LENS_KEY));
  paintButtons();
  refreshView();
  query('#lens-step', HTMLButtonElement).addEventListener('click', () =>
    setLens(LENSES[(LENSES.indexOf(store.lens) + 1) % LENSES.length] ?? 'all'),
  );
  query('#lens', HTMLElement).addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('button[data-lens]') : null;
    if (b instanceof HTMLButtonElement) setLens(parseLens(b.dataset.lens ?? null));
  });
}
