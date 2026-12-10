// Functions still inside the legacy IIFE that extracted features call
// (docs/architecture/modules.md §1). Legacy fills the table once at load with
// bindLegacy({...}), before any extracted module can call through it. Each
// extraction removes entries; Phase 5 deletes the file. It is write-once
// wiring, not shared state.

export interface LegacyBridge {
  /** Touches history, marks the board dirty and writes it 450 ms after the last change (no-op when view-only or no board is open). */
  scheduleSave(): void;
  /** Applies a parked remote update if nothing local is unsaved or in progress. */
  maybeApplyPending(): void;
  /** Stores the board body `json` under `id` (db or localStorage) and updates its board-list entry; rejects if the write fails. */
  writeBoard(id: string, json: string): Promise<void>;
  /** Reacts to a failed write: view-only, too large, or a status message and `retry` after a delay. */
  handleWriteError(err: unknown, retry: () => void): void;
  /** Switches to the board `id` after flushing the open one (no-op if there is no such board). */
  openBoard(id: string): Promise<void>;
  /** Updates the board button and, if the board panel is open, its list. */
  renderBoardUI(): void;
  /** Hides the board panel if it is open and ends any board-name edit. */
  closeBoardPanel(): void;
}

function unbound(): never {
  throw new Error('Legacy bridge used before bindLegacy()');
}

export const legacy: LegacyBridge = {
  scheduleSave: unbound,
  maybeApplyPending: unbound,
  writeBoard: unbound,
  handleWriteError: unbound,
  openBoard: unbound,
  renderBoardUI: unbound,
  closeBoardPanel: unbound,
};

export function bindLegacy(fns: LegacyBridge): void {
  // app.js is plain JS, so nothing type-checks this call: fail at boot if an
  // entry is missing, instead of later on the one path that uses it.
  for (const key of Object.keys(legacy) as (keyof LegacyBridge)[]) {
    if (typeof fns[key] !== 'function') throw new Error('bindLegacy: missing ' + key);
  }
  Object.assign(legacy, fns);
}
