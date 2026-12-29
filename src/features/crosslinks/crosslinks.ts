// Links to cards on other boards (docs/proposals/links-between-sheets.md, row
// 28B): starts the pin, the panel, "Back to" and the messages with Undo.
import { crosslinkHooks } from '../../store/store';
import { initChange } from './change';
import { initFollow, renderBack } from './follow';
import { initPanel, renderCrosslinks } from './panel';
import { initPins, renderPins } from './pin';

/** Redraws everything that names a link, a card or a board: called when any of them may have changed. */
export function refreshCrosslinks(): void {
  renderPins();
  renderCrosslinks();
  renderBack();
}

export function initCrosslinks(): void {
  crosslinkHooks.changed = refreshCrosslinks;
  initPins();
  initPanel();
  initFollow();
  initChange();
}
