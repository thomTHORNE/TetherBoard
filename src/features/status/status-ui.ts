// Card status in the UI: the menu a card's number opens, and setting a status
// on cards from it or from the 1-4 keys (docs/specs/status.md section 4). The
// rules are in src/status/status.ts. Every change is one edit: one scheduleSave,
// so one undo step however many cards it touches.
import type { Card } from '../../schema/types';
import { STATUSES, cardStatus, setCardStatus, statusLabel } from '../../status/status';
import type { Status } from '../../status/status';
import { canEdit, cardById, store } from '../../store/store';
import { copyPicture } from '../images/copy-picture';
import { copyRef, updateCardEl } from '../cards/cards';
import { renderLinks } from '../links/links';
import { scheduleSave } from '../persistence/persistence';
import { duplicate } from '../duplicate/duplicate-ui';
import { closeFrameMenu } from '../minimize/frame-menu';

let menu: HTMLElement | null = null;
let menuCard: string | null = null;

/** Sets the status on these cards. Cards that already have it are left alone; nothing is saved if none changes. */
export function setCardsStatus(ids: Iterable<string>, s: Status): void {
  if (!canEdit() || !store.loaded) return;
  const changed: Card[] = [];
  for (const id of ids) {
    const card = cardById(id);
    if (!card || cardStatus(card) === s) continue;
    setCardStatus(card, s);
    changed.push(card);
  }
  if (!changed.length) return;
  changed.forEach(updateCardEl);
  // Links to a dropped card fade, and the redraw is not a geometry-only one.
  renderLinks();
  scheduleSave();
}

function item(
  role: 'menuitem' | 'menuitemradio',
  label: string,
  s?: Status,
  key?: string,
): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.setAttribute('role', role);
  // Each status row starts with its icon, as on the mockup (row 11C).
  if (s) {
    const ico = document.createElement('i');
    ico.className = 'st-ico st-' + s;
    ico.setAttribute('aria-hidden', 'true');
    b.appendChild(ico);
  }
  const span = document.createElement('span');
  span.textContent = label;
  b.appendChild(span);
  if (key) {
    const k = document.createElement('span');
    k.className = 'kb';
    k.textContent = key;
    b.appendChild(k);
  }
  return b;
}

function menuEl(): HTMLElement {
  if (menu) return menu;
  const m = document.createElement('div');
  m.id = 'status-menu';
  m.className = 'frame-menu status-menu';
  m.setAttribute('role', 'menu');
  m.hidden = true;
  m.addEventListener('pointerdown', (e) => e.stopPropagation());
  m.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const b = e.target.closest('button');
    const id = menuCard;
    if (!(b instanceof HTMLButtonElement) || !id) return;
    closeStatusMenu();
    const card = cardById(id);
    if (!card) return;
    if (b.dataset.act === 'copy') copyRef(card);
    else if (b.dataset.act === 'picture') void copyPicture(card);
    else if (b.dataset.act === 'duplicate') duplicate([id]);
    else {
      const s = STATUSES.find((x) => x === b.dataset.status);
      if (s) setCardsStatus([id], s);
    }
  });
  m.addEventListener('keydown', (e) => {
    // The menu's own card, which need not be the selected one the window's D copies.
    if ((e.key === 'd' || e.key === 'D') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      e.stopPropagation();
      m.querySelector<HTMLButtonElement>('[data-act="duplicate"]')?.click();
      return;
    }
    const items = [...m.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = items.length;
      items[(i + (e.key === 'ArrowDown' ? 1 : n - 1) + n) % n]?.focus();
    }
  });
  document.body.appendChild(m);
  // A press anywhere else closes it (capture: before anything under the press).
  // A press on a card's number is left to its click, which toggles the menu.
  document.addEventListener(
    'pointerdown',
    (e) => {
      const t = e.target;
      if (!(t instanceof Element) || (!m.contains(t) && !t.closest('.card-num'))) closeStatusMenu();
    },
    true,
  );
  menu = m;
  return m;
}

/** Opens the status menu for a card under its number. */
export function openStatusMenu(card: Card, button: HTMLElement): void {
  const m = menuEl();
  if (menuCard === card.id && !m.hidden) {
    closeStatusMenu();
    return;
  }
  closeFrameMenu();
  const now = cardStatus(card);
  m.textContent = '';
  const copy = item('menuitem', 'Copy reference #' + card.num);
  copy.dataset.act = 'copy';
  m.appendChild(copy);
  if (card.image) {
    const pic = item('menuitem', 'Copy picture');
    pic.dataset.act = 'picture';
    m.appendChild(pic);
  }
  const dup = item('menuitem', 'Duplicate', undefined, 'D');
  dup.dataset.act = 'duplicate';
  m.appendChild(dup);
  const sep = document.createElement('div');
  sep.className = 'menu-sep';
  m.appendChild(sep);
  STATUSES.forEach((s, i) => {
    const b = item('menuitemradio', statusLabel(s), s, String(i + 1));
    b.dataset.status = s;
    b.setAttribute('aria-checked', String(s === now));
    m.appendChild(b);
  });
  menuCard = card.id;
  m.hidden = false;
  const r = button.getBoundingClientRect();
  const x = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth));
  const below = r.bottom + 4;
  const y = below + m.offsetHeight + 8 > window.innerHeight ? r.top - m.offsetHeight - 4 : below;
  m.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  m.querySelector('button')?.focus();
}

/** Closes the menu. True if it was open. */
export function closeStatusMenu(): boolean {
  if (!menu || menu.hidden) return false;
  menu.hidden = true;
  menuCard = null;
  return true;
}
