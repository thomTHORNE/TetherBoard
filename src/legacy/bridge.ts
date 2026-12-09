// Functions still inside the legacy IIFE that extracted features call
// (docs/architecture/modules.md §1). Legacy fills the table once at load with
// bindLegacy({...}), before any extracted module can call through it. Each
// extraction removes entries; Phase 5 deletes the file. It is write-once
// wiring, not shared state.
import type { Card, Pin } from '../schema/types';

export interface LegacyBridge {
  /** Centres the view on the card and selects it (no-op if the card has no element). */
  goToCard(card: Card): void;
  /** Flashes the pin's marker on the card's image. */
  flashPin(card: Card, pin: Pin): void;
  /** Creates or updates the card's element and returns it. */
  updateCardEl(card: Card): HTMLElement;
  /** Draws every link and the link tools. */
  renderLinks(): void;
  /** Adds an empty card at world (x, y), selects it and focuses its title. */
  addCard(x: number, y: number): void;
  /** Touches history, marks the board dirty and writes it 450 ms after the last change (no-op when view-only or no board is open). */
  scheduleSave(): void;
  /** Applies a parked remote update if nothing local is unsaved or in progress. */
  maybeApplyPending(): void;
  /** Repaints the link highlights, link tools and end handles for the current hover and selection. */
  refreshHighlights(): void;
  /** Enters annotate mode on this card (null: leaves it) and selects the card if it is not already selected. */
  setAnnotating(id: string | null): void;
  /** Hides the link label input (with `commit`, saves its text as the label and the board), then applies a parked remote update; no-op when no label is being edited. */
  endLabelEdit(commit: boolean): void;
  /** Stores the board body `json` under `id` (db or localStorage) and updates its board-list entry; rejects if the write fails. */
  writeBoard(id: string, json: string): Promise<void>;
  /** Reacts to a failed write: view-only, too large, or a status message and `retry` after a delay. */
  handleWriteError(err: unknown, retry: () => void): void;
  /** Switches to the board `id` after flushing the open one (no-op if there is no such board). */
  openBoard(id: string): Promise<void>;
  /** Updates the board button and, if the board panel is open, its list. */
  renderBoardUI(): void;
}

function unbound(): never {
  throw new Error('Legacy bridge used before bindLegacy()');
}

export const legacy: LegacyBridge = {
  goToCard: unbound,
  flashPin: unbound,
  updateCardEl: unbound,
  renderLinks: unbound,
  addCard: unbound,
  scheduleSave: unbound,
  maybeApplyPending: unbound,
  refreshHighlights: unbound,
  setAnnotating: unbound,
  endLabelEdit: unbound,
  writeBoard: unbound,
  handleWriteError: unbound,
  openBoard: unbound,
  renderBoardUI: unbound,
};

export function bindLegacy(fns: LegacyBridge): void {
  // app.js is plain JS, so nothing type-checks this call: fail at boot if an
  // entry is missing, instead of later on the one path that uses it.
  for (const key of Object.keys(legacy) as (keyof LegacyBridge)[]) {
    if (typeof fns[key] !== 'function') throw new Error('bindLegacy: missing ' + key);
  }
  Object.assign(legacy, fns);
}
