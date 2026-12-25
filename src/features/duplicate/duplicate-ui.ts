// Duplicating cards on the open board: from D, the action list and a card's
// number menu. What a copy keeps is in src/duplicate/duplicate.ts.
import { duplicateCards } from '../../duplicate/duplicate';
import { canEdit, frameById, store } from '../../store/store';
import { query } from '../../util/dom';
import { uid } from '../../util/id';
import { syncAll } from '../canvas/canvas';
import { scheduleSave } from '../persistence/persistence';
import { setMulti } from '../selection/selection';
import { showToast } from '../shell/shell';

/** Adds copies of these cards on top and selects them, as one edit. */
export function duplicate(ids: Iterable<string>): void {
  if (!canEdit() || !store.loaded) return;
  const made = duplicateCards(store.state, ids, uid);
  if (!made.cards.length) return;
  store.state.seq = made.seq;
  store.state.cards.push(...made.cards);
  store.state.links.push(...made.links);
  made.frames.forEach((copies, id) => frameById(id)?.cards.push(...copies));
  syncAll();
  made.cards.forEach((c) => {
    const el = store.cardEls.get(c.id);
    if (el) el.style.zIndex = String(++store.zTop);
  });
  setMulti(made.cards.map((c) => c.id));
  scheduleSave();
}

/** Duplicates the selected card or cards; without one, says to select one. */
export function duplicateSelected(): void {
  if (!canEdit() || !store.loaded) return;
  if (store.multi.size) duplicate([...store.multi]);
  else if (store.selected?.type === 'card') duplicate([store.selected.id]);
  else showToast('Select a card to duplicate.', false);
}

/** Registers the action list's row. */
export function initDuplicate(): void {
  query('#duplicate', HTMLButtonElement).addEventListener('click', duplicateSelected);
}
