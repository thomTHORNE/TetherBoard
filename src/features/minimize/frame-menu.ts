// The frame menu, from a frame's "⋯" button: minimize or open it, Solo it,
// minimize all the others, open every frame (docs/architecture/modules.md
// section 5.22). Those four change only what this viewer sees, so the menu
// works on a view-only board too; its Status group and Delete frame edit the
// board and are left out there.
import { frameById, store } from '../../store/store';
import { STATUSES, frameStatus, setFrameStatus, statusLabel } from '../../status/status';
import type { Status } from '../../status/status';
import { renderLinks } from '../links/links';
import { scheduleSave } from '../persistence/persistence';
import { isMinimized, toggleMinimized } from './minimize-ui';
import { minimizeOthers, openAll, toggleSolo } from './solo';

export const ICON_MORE =
  '<svg viewBox="0 0 16 16"><circle cx="4" cy="8" r=".9"/><circle cx="8" cy="8" r=".9"/><circle cx="12" cy="8" r=".9"/></svg>';

let menu: HTMLElement | null = null;
let menuFrame: string | null = null;
/** Deletes a frame. Passed in by the frames module, which this one must not import. */
let deleteOf: ((id: string) => void) | null = null;

type Item = { act: string; label: string; key?: string };

function menuEl(): HTMLElement {
  if (menu) return menu;
  const m = document.createElement('div');
  m.id = 'frame-menu';
  m.className = 'frame-menu';
  m.setAttribute('role', 'menu');
  m.hidden = true;
  m.addEventListener('pointerdown', (e) => e.stopPropagation());
  m.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const b = e.target.closest('button[data-act], button[data-status]');
    if (!(b instanceof HTMLButtonElement) || !menuFrame) return;
    const id = menuFrame;
    closeFrameMenu();
    if (b.dataset.status) {
      const s = STATUSES.find((x) => x === b.dataset.status);
      if (s) setStatusOf(id, s);
    } else if (b.dataset.act === 'min') toggleMinimized(id);
    else if (b.dataset.act === 'solo') toggleSolo(id);
    else if (b.dataset.act === 'others') minimizeOthers(id);
    else if (b.dataset.act === 'all') openAll();
    else if (b.dataset.act === 'delete') deleteOf?.(id);
  });
  m.addEventListener('keydown', (e) => {
    const items = [...m.querySelectorAll('button')];
    const i = items.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = items.length;
      items[(i + (e.key === 'ArrowDown' ? 1 : n - 1) + n) % n]?.focus();
    }
  });
  document.body.appendChild(m);
  // A press anywhere else closes it (capture: it runs before anything under the press).
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!(e.target instanceof Node && m.contains(e.target))) closeFrameMenu();
    },
    true,
  );
  menu = m;
  return m;
}

/** Sets a frame's status: one edit, saved and undoable. */
function setStatusOf(id: string, s: Status): void {
  const fr = frameById(id);
  if (!fr || store.readOnly || frameStatus(fr) === s) return;
  setFrameStatus(fr, s);
  // The full redraw paints the frame, its tile and its cards' in-dropped look.
  renderLinks();
  scheduleSave();
}

/**
 * Opens the menu for a frame under its "⋯" button. `del` deletes a frame; a
 * tile has no delete button, so the menu is the way to delete one.
 */
export function openFrameMenu(id: string, button: HTMLElement, del?: (id: string) => void): void {
  const frame = frameById(id);
  if (!frame) return;
  const m = menuEl();
  if (menuFrame === id && !m.hidden) {
    closeFrameMenu();
    return;
  }
  const min = isMinimized(id);
  const solo = !!store.solo && store.solo.frame === id;
  const items: Item[] = [
    { act: 'min', label: min ? 'Open' : 'Minimize', key: 'M' },
    { act: 'solo', label: solo ? 'End solo' : 'Solo this frame', key: 'Shift M' },
    { act: 'others', label: 'Minimize all others' },
    { act: 'all', label: 'Open all frames' },
  ];
  m.textContent = '';
  // One button per item; its label is text only.
  const add = (role: string, label: string, key?: string): HTMLButtonElement => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', role);
    const span = document.createElement('span');
    span.textContent = label;
    b.appendChild(span);
    if (key) {
      // Plain text, as on the mockups, not a boxed key.
      const k = document.createElement('span');
      k.className = 'kb';
      k.textContent = key;
      b.appendChild(k);
    }
    m.appendChild(b);
    return b;
  };
  items.forEach((it) => (add('menuitem', it.label, it.key).dataset.act = it.act));
  deleteOf = del ?? null;
  const sep = () => {
    const d = document.createElement('div');
    d.className = 'menu-sep';
    m.appendChild(d);
  };
  // Status and Delete edit the board, so a viewer who can't edit doesn't get them.
  if (!store.readOnly) {
    const now = frameStatus(frame);
    sep();
    const head = document.createElement('div');
    head.className = 'menu-head';
    head.setAttribute('role', 'presentation');
    head.textContent = 'Status';
    m.appendChild(head);
    STATUSES.forEach((s) => {
      const b = add('menuitemradio', statusLabel(s));
      b.setAttribute('aria-checked', String(s === now));
      b.dataset.status = s;
    });
    if (del) {
      sep();
      const b = add('menuitem', 'Delete frame');
      b.className = 'menu-danger';
      b.dataset.act = 'delete';
    }
  }
  menuFrame = id;
  m.hidden = false;
  const r = button.getBoundingClientRect();
  const x = Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth));
  const below = r.bottom + 4;
  const y = below + m.offsetHeight + 8 > window.innerHeight ? r.top - m.offsetHeight - 4 : below;
  m.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  m.querySelector('button')?.focus();
}

/** Closes the menu. True if it was open. */
export function closeFrameMenu(): boolean {
  if (!menu || menu.hidden) return false;
  menu.hidden = true;
  menuFrame = null;
  return true;
}
