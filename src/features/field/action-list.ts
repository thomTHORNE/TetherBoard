// The action list (docs/proposals/toolbar.md sections 3 and 4): opening it,
// its keys, and closing it once a row has run. The rows are index.html's.
import { query } from '../../util/dom';
import { ACTIONS, runAction } from './actions';
import { fieldState, setField } from './field-state';

const list = (): HTMLElement => query('#field-actions', HTMLElement);

/** Opens the list and gives it the focus, not the text box: a letter runs a row, and no touch keyboard opens. */
export function openActions(): void {
  setField('actions');
  list().focus({ preventScroll: true });
}

function close(): void {
  setField('rest');
  // A row may have moved the focus already, e.g. to a new card's title.
  const a = document.activeElement;
  if (a instanceof HTMLElement && query('#tag-filter', HTMLElement).contains(a)) a.blur();
}

/** The buttons the arrows walk: each row's first one that can run now. */
const stops = (): HTMLButtonElement[] =>
  [...list().querySelectorAll<HTMLButtonElement>('button.act, #zoom-out')].filter(
    (b) => !b.disabled && !b.hidden,
  );

/** Up and down go from row to row, left and right along a row with several buttons. */
function move(key: string): void {
  const a = document.activeElement;
  const row = a?.closest('.act-row');
  const along = key === 'ArrowLeft' || key === 'ArrowRight';
  const by = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
  const all = along ? [...(row?.querySelectorAll('button') ?? [])] : stops();
  // Up and down leave from the row, wherever along it the focus is.
  const i = all.findIndex((b) => b === a || (!along && !!row?.contains(b)));
  const to = i < 0 ? (by > 0 ? 0 : all.length - 1) : Math.min(all.length - 1, Math.max(0, i + by));
  all[to]?.focus();
}

function onKeyDown(e: KeyboardEvent): void {
  if (e.ctrlKey || e.metaKey || e.altKey) {
    // Undo and redo are rows too, and run from the board's own keys.
    if (/^[zy]$/i.test(e.key)) close();
    return;
  }
  // Every other key is the list's: the board's single keys must not act under it.
  e.stopPropagation();
  if (e.key === 'Escape') {
    e.preventDefault();
    close();
  } else if (e.key.startsWith('Arrow')) {
    e.preventDefault();
    move(e.key);
  } else {
    const action = ACTIONS.find((a) => a.key === e.key.toLowerCase());
    if (!action) return;
    e.preventDefault();
    // Held down, a key counts once.
    if (!e.repeat) runAction(action.name);
  }
}

/** Registers the listeners of the list, of its rows without one of their own, and of the field's Space key. */
export function initActionList(): void {
  const el = list();
  el.addEventListener('keydown', onKeyDown);
  // After the row's own listener.
  el.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('button') : null;
    // The lens, zoom and theme stay open, so the result can be seen and pressed on.
    if (b && b.id !== 'field-search' && !b.closest('[data-stay]')) close();
  });
  el.addEventListener('focusout', (e) => {
    const to = e.relatedTarget;
    // Without the document's focus the window was left, not the list.
    if (fieldState() !== 'actions' || !document.hasFocus()) return;
    if (!(to instanceof Node && query('#tag-filter', HTMLElement).contains(to))) setField('rest');
  });
  query('#field-space', HTMLButtonElement).addEventListener('click', openActions);
  query('#field-search', HTMLButtonElement).addEventListener('click', () =>
    query('#filter-input', HTMLInputElement).focus(),
  );
  query('#field-boards', HTMLButtonElement).addEventListener('click', () =>
    query('#board-btn', HTMLButtonElement).click(),
  );
}
