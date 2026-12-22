// The field's three states (docs/proposals/toolbar.md section 1): at rest, the
// action list, and search. Everything that differs between them is set here.
import { query } from '../../util/dom';
import { foldChips } from './view-chips';

export type FieldState = 'rest' | 'actions' | 'search';

const REST_TEXT = 'Do, find or show';
const LIST_TEXT = 'Press a key, or Space to search';

let state: FieldState = 'rest';

export const fieldState = (): FieldState => state;

/** A phone, or a touch screen of any size: without a Space key, a tap has to reach the actions too. */
const byTouch = (): boolean => window.matchMedia('(max-width: 759px), (pointer: coarse)').matches;

/** Puts what is open right under the field. */
function placeDrop(): void {
  const bottom = query('#tag-filter', HTMLElement).getBoundingClientRect().bottom;
  query('#field-drop', HTMLElement).style.top = bottom + 7 + 'px';
}

/** Shows `next`. Set again for a new text, as a tap's search shows the actions only without one. */
export function setField(next: FieldState): void {
  state = next;
  const box = query('#tag-filter', HTMLElement);
  const input = query('#filter-input', HTMLInputElement);
  box.classList.toggle('open', next !== 'rest');
  box.classList.toggle('acting', next === 'actions');
  input.placeholder = next === 'actions' ? LIST_TEXT : REST_TEXT;
  const drop = query('#field-drop', HTMLElement);
  drop.hidden = next === 'rest';
  query('#filter-menu', HTMLElement).hidden = next !== 'search';
  const both = next === 'search' && !input.value.trim() && byTouch();
  query('#field-actions', HTMLElement).hidden = next !== 'actions' && !both;
  drop.classList.toggle('both', both);
  if (next === 'rest') {
    // The text goes too, as the field then says only what the view shows.
    input.value = '';
    foldChips();
  } else placeDrop();
}

export function initFieldState(): void {
  window.addEventListener('resize', () => {
    if (state !== 'rest') placeDrop();
  });
}
