// Undo/redo around the pure stack rules in src/history/history.ts: the
// checkpoint timer, the toolbar buttons, and applying a snapshot to the board
// (docs/architecture/modules.md section 5.12).
import { keepComments } from '../../comments/comments';
import { clean } from '../../schema/clean';
import type { Board } from '../../schema/types';
import { commit, redoStep, resetHistory, snapState, undoStep } from '../../history/history';
import { canEdit, store } from '../../store/store';
import { syncAll } from '../canvas/canvas';
import { hideToast } from '../shell/shell';
import { closeTagPop } from '../tags/tags';
import { endLabelEdit } from '../links/links';
import { scheduleSave } from '../persistence/persistence';
import { query } from '../../util/dom';

interface HistoryEls {
  undoBtn: HTMLButtonElement;
  redoBtn: HTMLButtonElement;
}

// Private feature state (section 4). v1 looked the buttons up once at load;
// the markup is static, so looking them up once on first use finds the same ones.
let cached: HistoryEls | null = null;

function els(): HistoryEls {
  cached ??= {
    undoBtn: query('#undo', HTMLButtonElement),
    redoBtn: query('#redo', HTMLButtonElement),
  };
  return cached;
}

/** Enables the undo and redo buttons; undo is also enabled while a checkpoint is pending. */
export function syncHistUI(): void {
  const { undoBtn, redoBtn } = els();
  undoBtn.disabled = !canEdit() || !store.loaded || !(store.history.undo.length || store.histTimer);
  // v1-quirk: a new edit leaves the redo stack alone until its checkpoint runs
  // (500 ms later), so Redo looks enabled meanwhile (bugs.md bug 26).
  redoBtn.disabled = !canEdit() || !store.loaded || !store.history.redo.length;
}

/** Starts a fresh history at the current board (on opening a board). */
export function histReset(): void {
  clearTimeout(store.histTimer ?? undefined);
  store.histTimer = null;
  store.history = resetHistory(snapState(store.state));
  syncHistUI();
}

/** Records the current board as an undo step if it changed since the last checkpoint. */
export function histCheckpoint(): void {
  clearTimeout(store.histTimer ?? undefined);
  store.histTimer = null;
  commit(store.history, snapState(store.state));
  syncHistUI();
}

/** Called on every local change: checkpoints 500 ms after the last one (not while applying a snapshot). */
export function histTouch(): void {
  if (store.histMuted) return;
  clearTimeout(store.histTimer ?? undefined);
  store.histTimer = setTimeout(histCheckpoint, 500);
  syncHistUI();
}

// v1-quirk: unlike histCheckpoint, doesn't clear a pending checkpoint timer.
// Invisible today: every caller (a remote body replaced or merged, an agent
// change) runs histCheckpoint first, which clears it.
/** Records a remote update as an undo step. */
export function histRemote(): void {
  commit(store.history, snapState(store.state));
  syncHistUI();
}

function histApply(json: string): void {
  if (store.editingTag) closeTagPop(true);
  if (store.labelEdit) endLabelEdit(false);
  const a = document.activeElement;
  // Focus is only ever on an HTML or SVG element here, both of which have blur().
  if (a && a !== document.body && (a instanceof HTMLElement || a instanceof SVGElement)) a.blur();
  // Comments of cards that exist now stay as they are.
  store.state = clean(keepComments(JSON.parse(json) as Board, store.state.cards));
  store.selected = null;
  store.multi.clear();
  store.hoverCard = null;
  store.hoverLink = null;
  store.tidyUndo = null;
  hideToast();
  syncAll();
  // v1-quirk: recomputed after syncAll, never the applied string: rendering
  // can change the board (T9), and a stale snap would make the next
  // checkpoint push a non-change and wipe redo.
  store.history.snap = snapState(store.state);
  store.histMuted = true;
  scheduleSave();
  store.histMuted = false;
  syncHistUI();
}

// Read at call time: undo and redo are ignored in the middle of a drag, resize or connect.
function histBusy(): boolean {
  return !!(store.dragCardId || store.frameDragId || store.resizingId || store.connecting);
}

export function undo(): void {
  if (!canEdit() || !store.loaded || histBusy()) return;
  histCheckpoint();
  const prev = undoStep(store.history);
  if (prev === null) return;
  // v1-quirk: a histPush inside histApply replaces the redo array; putting
  // the old one back keeps the redo entries. Relies on histPush replacing,
  // not emptying, the array.
  const keep = store.history.redo;
  histApply(prev);
  store.history.redo = keep;
  syncHistUI();
}

export function redo(): void {
  if (!canEdit() || !store.loaded || histBusy()) return;
  histCheckpoint();
  const next = redoStep(store.history);
  if (next === null) return;
  const keep = store.history.redo;
  histApply(next);
  store.history.redo = keep;
  syncHistUI();
}

/** Registers the undo then the redo button listener (v1's order). */
export function initHistory(): void {
  const { undoBtn, redoBtn } = els();
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
}
