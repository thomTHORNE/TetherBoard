// The frame menu, from a frame's "⋯" button: minimize or open it, Solo it,
// minimize all the others, open every frame (docs/architecture/modules.md
// section 5.22). All four change only what this viewer sees, so the menu works
// on a view-only board too.
import { frameById, store } from '../../store/store';
import { isMinimized, toggleMinimized } from './minimize-ui';
import { minimizeOthers, openAll, toggleSolo } from './solo';

export const ICON_MORE =
  '<svg viewBox="0 0 16 16"><circle cx="4" cy="8" r=".9"/><circle cx="8" cy="8" r=".9"/><circle cx="12" cy="8" r=".9"/></svg>';

let menu: HTMLElement | null = null;
let menuFrame: string | null = null;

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
    const b = e.target.closest('button[data-act]');
    if (!(b instanceof HTMLButtonElement) || !menuFrame) return;
    const id = menuFrame;
    closeFrameMenu();
    if (b.dataset.act === 'min') toggleMinimized(id);
    else if (b.dataset.act === 'solo') toggleSolo(id);
    else if (b.dataset.act === 'others') minimizeOthers(id);
    else if (b.dataset.act === 'all') openAll();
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

/** Opens the menu for a frame under its "⋯" button. */
export function openFrameMenu(id: string, button: HTMLElement): void {
  if (!frameById(id)) return;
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
  items.forEach((it) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'menuitem');
    b.dataset.act = it.act;
    const label = document.createElement('span');
    label.textContent = it.label;
    b.appendChild(label);
    if (it.key) {
      const k = document.createElement('kbd');
      k.textContent = it.key;
      b.appendChild(k);
    }
    m.appendChild(b);
  });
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
