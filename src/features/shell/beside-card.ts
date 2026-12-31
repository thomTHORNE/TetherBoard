// Where a panel about one card stands: beside the card, or on a phone as a
// sheet from the bottom, above the on-screen keyboard. The comments and the
// links to other boards share it.
import { store } from '../../store/store';
import { flyTo, freeWidth } from '../canvas/canvas';

export const narrow = (): boolean => window.matchMedia('(max-width: 759px)').matches;
export const byFinger = (): boolean => window.matchMedia('(pointer: coarse)').matches;

/** How much of the window's bottom the on-screen keyboard covers, 0 without one. */
export function keyboardHeight(): number {
  const vv = window.visualViewport;
  const hidden = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
  // Browsers also shrink the view a little for their own bars; a keyboard is taller.
  return hidden > 100 ? hidden : 0;
}

/** Puts the panel beside the card, to the right if there is room, its top `up` px above the card's; or as a sheet. */
export function placeBeside(box: HTMLElement, el: HTMLElement | undefined, up: number): void {
  if (narrow()) {
    const keyboard = keyboardHeight();
    box.style.left = box.style.top = '';
    box.style.bottom = keyboard + 'px';
    box.style.maxHeight =
      (keyboard && window.visualViewport
        ? window.visualViewport.height - 56
        : Math.round(window.innerHeight * 0.57)) + 'px';
    return;
  }
  box.style.bottom = box.style.maxHeight = '';
  if (!el) return;
  const card = el.getBoundingClientRect();
  const tab = el.querySelector('.cmt-tab')?.getBoundingClientRect() ?? card;
  const w = box.offsetWidth,
    h = box.offsetHeight;
  const right = Math.max(card.right, tab.right) + 12;
  const room = freeWidth() - w - 12;
  const left = card.left - w - 22;
  const x = right <= room ? right : left >= 12 ? left : room;
  const y = Math.min(card.top - up, window.innerHeight - h - 12);
  box.style.left = Math.round(Math.max(12, x)) + 'px';
  box.style.top = Math.round(Math.max(58, y)) + 'px';
}

/** Puts the panel under a point of the window, or as near as it fits. */
export function placeUnder(box: HTMLElement, at: { x: number; y: number }): void {
  box.style.bottom = box.style.maxHeight = '';
  const x = Math.min(at.x - 24, freeWidth() - box.offsetWidth - 12);
  const y = Math.min(at.y + 14, window.innerHeight - box.offsetHeight - 12);
  box.style.left = Math.round(Math.max(12, x)) + 'px';
  box.style.top = Math.round(Math.max(58, y)) + 'px';
}

/** Moves the board so the card stands between the top edge and the sheet. */
export function keepInView(el: HTMLElement | undefined, box: HTMLElement): void {
  if (!el) return;
  const r = el.getBoundingClientRect();
  const TOP = 108;
  const { k, x, y } = store.view;
  const dy = r.top < TOP - 12 || r.bottom > box.offsetTop - 12 ? TOP - r.top : 0;
  const dx =
    r.left < 8 || r.right > window.innerWidth - 8 ? (window.innerWidth - r.width) / 2 - r.left : 0;
  if (dx || dy) flyTo({ k, x: x + dx, y: y + dy });
}
