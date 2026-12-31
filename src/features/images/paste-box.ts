// "Paste picture" on touch screens (docs/proposals/duplicate-and-copy-image.md,
// 25D). A phone offers Paste only inside a text field, so the action list's row
// opens a small box to paste into; the picture becomes a card.
import { showToast } from '../shell/shell';
import { addImageFiles } from './images';
import { query } from '../../util/dom';

const pop = (): HTMLElement => query('#paste-pop', HTMLElement);

function close(): void {
  const el = pop();
  if (el.contains(document.activeElement)) (document.activeElement as HTMLElement).blur();
  el.hidden = true;
}

function open(): void {
  pop().hidden = false;
  // The dialog, not the box: no touch keyboard opens before the press on the box.
  pop().focus({ preventScroll: true });
}

/** Registers the row, the box and what closes it. */
export function initPasteBox(): void {
  const row = query('#paste-image', HTMLButtonElement);
  const box = query('#paste-box', HTMLElement);
  const hint = box.textContent;
  const coarse = window.matchMedia('(pointer: coarse)');
  // `hidden`, not CSS: search and the arrow keys pass over hidden rows.
  const sync = (): void => {
    row.hidden = !coarse.matches;
  };
  sync();
  coarse.addEventListener('change', sync);
  row.addEventListener('click', open);
  query('#paste-cancel', HTMLButtonElement).addEventListener('click', close);
  pop().addEventListener('keydown', (e) => {
    // The board's single keys must not act under the box.
    e.stopPropagation();
    if (e.key === 'Escape') close();
  });
  box.addEventListener('paste', (e) => {
    e.preventDefault();
    // The window's own paste would add the picture at the last touch instead.
    e.stopPropagation();
    const files = [...(e.clipboardData?.files ?? [])].filter((f) => /^image\//.test(f.type));
    if (!files.length) {
      showToast('There\u2019s no picture to paste.', false);
      return;
    }
    close();
    void addImageFiles(files);
  });
  // Only a paste is wanted. Put back afterwards, as a touch keyboard's typing can't be refused.
  box.addEventListener('input', () => {
    box.textContent = hint;
  });
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!pop().hidden && !(e.target instanceof Node && pop().contains(e.target))) close();
    },
    true,
  );
}
