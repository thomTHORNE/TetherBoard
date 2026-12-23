// The board lock's controls (docs/proposals/board-lock.md section 7, row 13B):
// the Edit/Read switch, the action list row and the refusal note. What a lock
// stops is decided by `canEdit()` (row 13A); `applyEditable()` paints the
// switch, the row and the chip, so a lock from another tab shows too.
import { lockedNow, store } from '../../store/store';
import { query } from '../../util/dom';
import { setLocked } from '../persistence/persistence';

// L3: the note stays three seconds.
const NOTE_MS = 3000;
/** How far a press on a card, frame or lane must move to count as a drag. */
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
  // A press that would drag a card, frame or lane; a click only selects.
  let from: { x: number; y: number } | null = null;
  // Capturing: a card's own handler stops the press from bubbling.
  viewport.addEventListener(
    'pointerdown',
    (e) => {
      const t = e.target instanceof Element ? e.target : null;
      from =
        refusing() && t?.closest('.card, .frame, .lane-hit')
          ? { x: e.clientX, y: e.clientY }
          : null;
    },
    true,
  );
  window.addEventListener('pointermove', (e) => {
    if (!from || !e.buttons || Math.hypot(e.clientX - from.x, e.clientY - from.y) < DRAG_PX) return;
    from = null;
    showLockNote();
  });
  window.addEventListener('pointerup', () => (from = null), true);
  window.addEventListener('pointercancel', () => (from = null), true);
}
