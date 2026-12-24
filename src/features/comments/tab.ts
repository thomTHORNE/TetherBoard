// The comments tab on a card's right edge (docs/proposals/card-comments.md
// section 2, mockup Q2): how many comments, how many new ones, a tick when
// resolved, and "+" on hover for a card without any.
import type { Card } from '../../schema/types';
import { plural } from '../../util/text';
import { unseen } from './seen';

const ICON = {
  open: 'M2 3.2a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v5.6a1 1 0 0 1-1 1H6.6L4 12V9.8H3a1 1 0 0 1-1-1z',
  done: 'M3 7.3l2.8 2.8L11 4.5',
  none: 'M7 3v8M3 7h8',
} as const;

export const TAB_HTML =
  '<button class="cmt-tab" type="button"><svg viewBox="0 0 14 14" aria-hidden="true"><path/></svg><span></span></button>';

// Below this height the tab at its usual place would cover the right link
// handle or the resize corner, so it moves out past the corner (`.cmt-low`).
const LOW = 108;

const sizes = new ResizeObserver((entries) => {
  entries.forEach((e) => {
    if (e.target instanceof HTMLElement)
      e.target.classList.toggle('cmt-low', e.target.offsetHeight < LOW);
  });
});

/** Keeps the card's tab clear of its handles as the card's height changes. */
export function watchTab(el: HTMLElement): void {
  sizes.observe(el);
}

/** Draws the card's tab. */
export function renderTab(el: HTMLElement, card: Card): void {
  // Every card element has the tab (createCardEl).
  const tab = el.querySelector('.cmt-tab') as HTMLElement;
  const all = card.comments?.length ?? 0;
  const fresh = unseen(card).length;
  const kind = !all ? 'none' : fresh ? 'new' : card.commentsResolved ? 'done' : 'open';
  const label = {
    none: 'Add a comment',
    new: plural(fresh, 'new comment', 'new comments'),
    done: 'Resolved comments',
    open: plural(all, 'comment', 'comments'),
  }[kind];
  if (tab.getAttribute('aria-label') === label) return;
  tab.setAttribute('aria-label', label);
  tab.dataset.kind = kind;
  // Each tab has one path and one span (TAB_HTML).
  (tab.querySelector('path') as SVGPathElement).setAttribute(
    'd',
    ICON[kind === 'new' ? 'open' : kind],
  );
  (tab.querySelector('span') as HTMLElement).textContent =
    kind === 'new' ? String(fresh) : kind === 'open' ? String(all) : '';
}
