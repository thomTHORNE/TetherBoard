// Undo/redo stack rules (v1's history core). Timers, buttons and applying a
// snapshot stay with the caller. Every function mutates the caller-owned
// HistoryState in place, as v1 mutated its module-level arrays.
import { clean } from '../schema/clean';

export const HIST_MAX = 100;

/** v1's `undoStack`, `redoStack` and `histSnap` (the last checkpoint; null before the first). */
export interface HistoryState {
  undo: string[];
  redo: string[];
  snap: string | null;
}

/** The text history compares and stores: the cleaned board, without `meta`. */
export function snapState(board: unknown): string {
  return JSON.stringify(clean(board));
}

export function resetHistory(snap: string): HistoryState {
  return { undo: [], redo: [], snap };
}

export function histPush(h: HistoryState, prev: string): void {
  h.undo.push(prev);
  // v1-quirk: `if`, not `while`: a stack already over the cap loses one entry per push.
  if (h.undo.length > HIST_MAX) h.undo.shift();
  // A new array, not emptied in place: undo/redo hold the old one across
  // applying a snapshot and put it back, so its entries must survive.
  h.redo = [];
}

/** The shared body of v1's histCheckpoint and histRemote (without their timer and UI work). */
export function commit(h: HistoryState, cur: string): void {
  // Only null means "no checkpoint yet"; an empty string is pushed like any other.
  if (h.snap !== null && cur !== h.snap) histPush(h, h.snap);
  h.snap = cur;
}

/**
 * v1's undo stack move: parks the current snapshot on redo and returns the
 * entry to apply, or null (changing nothing) when there is none. Leaves
 * `snap` alone: the caller recomputes it after rendering the applied board.
 */
export function undoStep(h: HistoryState): string | null {
  if (!h.undo.length) return null;
  // v1-quirk: a null snap would be pushed as is; unreachable, as v1 checkpoints first.
  h.redo.push(h.snap as string);
  // The length was checked above, so pop() returns an entry.
  return h.undo.pop() as string;
}

/** v1's redo stack move; a plain push to undo (no cap, redo not cleared). */
export function redoStep(h: HistoryState): string | null {
  if (!h.redo.length) return null;
  // Same order as v1: pop first, then push.
  const next = h.redo.pop() as string;
  // v1-quirk: a null snap would be pushed as is; unreachable, as v1 checkpoints first.
  h.undo.push(h.snap as string);
  return next;
}
