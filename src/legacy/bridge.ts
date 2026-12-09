// Functions still inside the legacy IIFE that extracted features call
// (docs/architecture/modules.md §1). Legacy fills the table once at load with
// bindLegacy({...}), before any extracted module can call through it. Each
// extraction removes entries; Phase 5 deletes the file. It is write-once
// wiring, not shared state.
import type { Card, Pin, PinRect } from '../schema/types';

export interface LegacyBridge {
  /** Centres the view on the card and selects it (no-op if the card has no element). */
  goToCard(card: Card): void;
  /** Flashes the pin's marker on the card's image. */
  flashPin(card: Card, pin: Pin): void;
  /** Creates or updates the card's element and returns it. */
  updateCardEl(card: Card): HTMLElement;
  /** Adds an empty card at world (x, y), selects it and focuses its title. */
  addCard(x: number, y: number): void;
  /** Touches history, marks the board dirty and writes it 450 ms after the last change (no-op when view-only or no board is open). */
  scheduleSave(): void;
  /** Applies a parked remote update if nothing local is unsaved or in progress. */
  maybeApplyPending(): void;
  /** Enters annotate mode on this card (null: leaves it) and selects the card if it is not already selected. */
  setAnnotating(id: string | null): void;
  /** Stores the board body `json` under `id` (db or localStorage) and updates its board-list entry; rejects if the write fails. */
  writeBoard(id: string, json: string): Promise<void>;
  /** Reacts to a failed write: view-only, too large, or a status message and `retry` after a delay. */
  handleWriteError(err: unknown, retry: () => void): void;
  /** Switches to the board `id` after flushing the open one (no-op if there is no such board). */
  openBoard(id: string): Promise<void>;
  /** Updates the board button and, if the board panel is open, its list. */
  renderBoardUI(): void;
  /** Draws every frame around its cards (storing the fitted box unless a drag or drop is running), marks the selected frame, the drop target and the cards in a frame. */
  renderFrames(): void;
  /** A pin's rectangle in world coordinates, or null when it can't be measured (no card, element, pin or visible image box). */
  pinRect(cardId: string, pinId: string): PinRect | null;
}

function unbound(): never {
  throw new Error('Legacy bridge used before bindLegacy()');
}

export const legacy: LegacyBridge = {
  goToCard: unbound,
  flashPin: unbound,
  updateCardEl: unbound,
  addCard: unbound,
  scheduleSave: unbound,
  maybeApplyPending: unbound,
  setAnnotating: unbound,
  writeBoard: unbound,
  handleWriteError: unbound,
  openBoard: unbound,
  renderBoardUI: unbound,
  renderFrames: unbound,
  pinRect: unbound,
};

export function bindLegacy(fns: LegacyBridge): void {
  // app.js is plain JS, so nothing type-checks this call: fail at boot if an
  // entry is missing, instead of later on the one path that uses it.
  for (const key of Object.keys(legacy) as (keyof LegacyBridge)[]) {
    if (typeof fns[key] !== 'function') throw new Error('bindLegacy: missing ' + key);
  }
  Object.assign(legacy, fns);
}
