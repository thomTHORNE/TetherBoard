// The board lock (docs/proposals/board-lock.md section 3). Pure: no DOM, no state.
import type { Fields } from '../schema/types';

/** Whether a stored body is locked: only `"lock": true` locks, anything else counts as unlocked. */
export function lockOf(doc: unknown): boolean {
  return typeof doc === 'object' && doc !== null && (doc as Fields).lock === true;
}
