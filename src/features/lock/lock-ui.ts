// The board lock's controls (docs/proposals/board-lock.md section 7, row 13B):
// the Edit/Read switch, the action list row and the refusal note. What a lock
// stops is decided by `canEdit()` (row 13A); `applyEditable()` paints the
// switch, the row and the chip, so a lock from another tab shows too.
import { lockedNow, openSheet, store } from '../../store/store';
import { lockWords } from '../../lock/words';
import { query } from '../../util/dom';
import type { Point } from '../../schema/types';
import { grabBoard, isBackground } from '../canvas/canvas';
import { setLocked } from '../persistence/persistence';

// L3: the note stays three seconds.
const NOTE_MS = 3000;
/** How far a press on a card, a frame or anything else must move to count as a drag. */
const DRAG_PX = 4;

let noteTimer: ReturnType<typeof setTimeout> | undefined;

/** Locked for this user: view-only has its own status and no switch. */
const refusing = (): boolean => lockedNow() && !store.readOnly && store.loaded;

export function hideLockNote(): void {
  clearTimeout(noteTimer);
  query('#lock-note', HTMLElement).hidden = true;
}

/** Says once, on a change the lock refused, why nothing happened and the way out. */
export function showLockNote(): void {
  if (!refusing()) return;
  query('#lock-note', HTMLElement).hidden = false;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(hideLockNote, NOTE_MS);
}

/** Words the lock's controls for the open board, or for the open sheet of a board. */
export function paintLockWords(): void {
  const locked = lockedNow() && !store.readOnly;
  const w = lockWords(locked, openSheet());
  const set = (id: string, text: string): void => {
    query(id, HTMLElement).textContent = text;
  };
  set('#lock-chip-text', w.chip);
  set('#lock-note-text', w.note);
  set('#lock-toggle-text', w.row);
  set(
    '#actions-foot',
    locked
      ? w.foot
      : 'A key runs its row \u00b7 Space searches \u00b7 \u2191 \u2193 Enter also work \u00b7 Esc closes',
  );
  if (!w.tip) return;
  set('#mode-tip b', w.tip.title);
  set('#mode-tip span', w.tip.text);
}

function unlock(): void {
  hideLockNote();
  setLocked(false);
}

function onSwitch(el: HTMLElement, on: boolean): void {
  const run = (): void => {
    if (store.loaded) setLocked(on);
    if (!on) hideLockNote();
  };
  el.addEventListener('click', run);
  // A click leaves the focus where it was, so the board's keys keep working and no ring shows.
  el.addEventListener('mousedown', (e) => e.preventDefault());
  el.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    // The board's own keys must not see it.
    e.preventDefault();
    e.stopPropagation();
    run();
  });
}

/** A key that types into a card field or a frame title the lock made read-only. */
function typesIntoReadOnly(e: KeyboardEvent): boolean {
  const t = e.target;
  if (!(t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement) || !t.readOnly)
    return false;
  if (!query('#viewport', HTMLElement).contains(t) || e.ctrlKey || e.metaKey || e.altKey)
    return false;
  return e.key.length === 1 || e.key === 'Backspace' || e.key === 'Delete' || e.key === 'Enter';
}

/** Registers the switch, the action list row, the note's button and the refusals the board's own handlers ignore silently. */
export function initLockUI(): void {
  onSwitch(query('#mode-edit', HTMLElement), false);
  onSwitch(query('#mode-read', HTMLElement), true);
  query('#lock-toggle', HTMLButtonElement).addEventListener('click', () =>
    lockedNow() ? unlock() : setLocked(true),
  );
  query('#lock-note-edit', HTMLButtonElement).addEventListener('click', unlock);

  const viewport = query('#viewport', HTMLElement);
  viewport.addEventListener('dblclick', showLockNote);
  viewport.addEventListener('keydown', (e) => {
    if (typesIntoReadOnly(e)) showLockNote();
  });
  initLockedDrag(viewport);
}

/**
 * On a locked board nothing can be dragged, so a drag from a card, a frame or
 * anything else on it moves the board, as one from the background does. Until
 * the press has moved DRAG_PX it is still a click, and selects as always.
 */
function initLockedDrag(viewport: HTMLElement): void {
  // Presses on something, by pointer id, that may still become a drag.
  const pressed = new Map<number, Point>();
  const take = (): void => {
    pressed.forEach((at, id) => grabBoard(id, at));
    pressed.clear();
    // The press may have put the focus in a field, where moving selects text.
    const a = document.activeElement;
    if (a instanceof HTMLElement && viewport.contains(a)) a.blur();
    getSelection()?.removeAllRanges();
    showLockNote();
  };
  // Capturing: a card's own handler stops the press from bubbling.
  viewport.addEventListener(
    'pointerdown',
    (e) => {
      const t = e.target;
      if (!refusing() || !(t instanceof Element) || e.button !== 0) return;
      // A second finger pinches at once, wherever the two are.
      if (!e.isPrimary && pressed.size) take();
      // The canvas pans from here itself; Shift on a frame draws the marquee.
      if (isBackground(t) || t.closest('.tile-peek') || (e.shiftKey && t.closest('.frame'))) return;
      pressed.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (!e.isPrimary) take();
    },
    true,
  );
  // Capturing: before the canvas's own listener, which then pans by this same move.
  window.addEventListener(
    'pointermove',
    (e) => {
      const at = pressed.get(e.pointerId);
      if (at && Math.hypot(e.clientX - at.x, e.clientY - at.y) >= DRAG_PX) take();
    },
    true,
  );
  const end = (e: PointerEvent): void => {
    pressed.delete(e.pointerId);
  };
  window.addEventListener('pointerup', end, true);
  window.addEventListener('pointercancel', end, true);
  // A web link would start the browser's own drag, which ends the pointer's.
  viewport.addEventListener('dragstart', (e) => {
    if (refusing()) e.preventDefault();
  });
}
