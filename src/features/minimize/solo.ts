// Solo: one frame stays open and every other frame minimizes, until Esc or
// the toolbar chip's × ends it and the frames minimized before come back
// exactly (docs/architecture/modules.md section 5.22). Like minimizing, it is
// this viewer's alone and never written into the board; it is not remembered
// across loads either: the stored record keeps the frames minimized before it.
import { frameById, store } from '../../store/store';
import { query } from '../../util/dom';
import { applyMinimized, saveMinimized } from './minimize-ui';

/** Keeps `id` open and minimizes every other frame. Starting another Solo keeps the first one's "before". */
export function startSolo(id: string): void {
  if (!frameById(id)) return;
  const before = store.solo ? store.solo.before : [...store.minimized];
  store.solo = { frame: id, before };
  applyMinimized(new Set(store.state.frames.filter((fr) => fr.id !== id).map((fr) => fr.id)));
}

/** Ends Solo: exactly the frames minimized before it are minimized again. */
export function endSolo(): void {
  if (!store.solo) return;
  const before = new Set(store.solo.before);
  store.solo = null;
  applyMinimized(before);
}

export function toggleSolo(id: string): void {
  if (store.solo && store.solo.frame === id) endSolo();
  else startSolo(id);
}

/** Minimizes every frame but `id`, to stay that way (not Solo: Esc does not undo it). */
export function minimizeOthers(id: string): void {
  store.solo = null;
  applyMinimized(new Set(store.state.frames.filter((fr) => fr.id !== id).map((fr) => fr.id)));
}

/** Opens every frame, ending any Solo. */
export function openAll(): void {
  store.solo = null;
  applyMinimized(new Set());
}

/**
 * Called on every redraw, before measuring: a Solo whose frame has gone
 * (deleted here, by undo or by another viewer) ends quietly, and the toolbar
 * chip names the frame. Changes no geometry, so redrawing goes on as usual.
 */
export function syncSolo(): void {
  if (store.solo && !frameById(store.solo.frame)) {
    store.minimized = new Set(store.solo.before);
    store.solo = null;
    saveMinimized();
  }
  const chip = query('#solo-chip', HTMLElement);
  const fr = store.solo && frameById(store.solo.frame);
  if (chip.hidden !== !fr) chip.hidden = !fr;
  if (fr) {
    // Text only: the title is the user's.
    const name = fr.title.trim() || 'Untitled frame';
    const label = query('#solo-name', HTMLElement);
    if (label.textContent !== name) label.textContent = name;
  }
}

/** The toolbar chip's × ends Solo. */
export function initSolo(): void {
  query('#solo-end', HTMLButtonElement).addEventListener('click', endSolo);
}
