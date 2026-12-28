// The sheets feature's two popups: the sheet menu, and the smaller menu beside
// it or beside a row of the boards list. They share the frame menu's look.
import { groupHooks } from '../../store/store';
import { button, el, icon } from './dom';
import type { Icon } from './icons';

export interface Row {
  /** Finds the row again after a redraw, so it keeps the focus. */
  key: string;
  icon: Icon;
  label: string;
  /** Faint text at the right end. */
  right?: string;
  disabled?: boolean;
  danger?: boolean;
  run(button: HTMLButtonElement): void;
}

/** A button of a popup. */
export function rowButton(r: Row): HTMLButtonElement {
  const b = button(r.danger ? 'menu-danger' : '', icon(r.icon), el('span', 'sheet-text', r.label));
  if (r.right) b.append(el('span', 'kb', r.right));
  b.setAttribute('role', 'menuitem');
  b.dataset.key = r.key;
  b.disabled = !!r.disabled;
  b.addEventListener('click', () => r.run(b));
  return b;
}

export const separator = (): HTMLElement => el('div', 'menu-sep');
export const heading = (text: string): HTMLElement => el('div', 'sheet-head', text);

type Name = 'sheet-menu' | 'sheet-sub';
const popups = new Map<Name, { el: HTMLElement; anchor: HTMLElement | null }>();

function popup(name: Name): { el: HTMLElement; anchor: HTMLElement | null } {
  let p = popups.get(name);
  if (!p) {
    const m = el('div', 'frame-menu sheet-pop');
    m.id = name;
    m.setAttribute('role', 'menu');
    m.hidden = true;
    m.addEventListener('keydown', (e) => keys(e, name, m));
    document.body.append(m);
    p = { el: m, anchor: null };
    popups.set(name, p);
  }
  return p;
}

function keys(e: KeyboardEvent, name: Name, m: HTMLElement): void {
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    closePopup(name, true);
    return;
  }
  // A field in the popup keeps its own keys, and the board's shortcuts never see them.
  if (e.target instanceof HTMLInputElement) return;
  if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  e.preventDefault();
  const items = [...m.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')];
  const i = items.findIndex((b) => b === document.activeElement);
  const n = items.length;
  items[(i + (e.key === 'ArrowDown' ? 1 : n - 1) + n) % n]?.focus();
}

export function popupOpen(name: Name): boolean {
  const p = popups.get(name);
  return !!p && !p.el.hidden;
}

// A redraw came while a name was typed in the smaller menu, and waits for it to close.
let held = false;
let pressing = false;

/** Is a name being typed in the smaller menu? The redraw asking then leaves it, and the rows under it, alone until it closes. */
export function holdRedraw(): boolean {
  const a = document.activeElement;
  const typing =
    popupOpen('sheet-sub') && a instanceof HTMLInputElement && !!a.closest('#sheet-sub');
  if (typing) held = true;
  return typing;
}

function drawHeld(): void {
  if (!held) return;
  held = false;
  groupHooks.changed();
}

/** The control a popup was opened from, while it is open. */
export function popupAnchor(name: Name): HTMLElement | null {
  return popupOpen(name) ? (popups.get(name)?.anchor ?? null) : null;
}

/** Fills a popup, keeping the focus on the row with the same key. */
export function fillPopup(name: Name, content: Node[]): HTMLElement {
  const m = popup(name).el;
  const a = document.activeElement;
  const key = a instanceof HTMLElement && m.contains(a) ? a.dataset.key : undefined;
  m.replaceChildren(...content);
  if (key)
    [...m.querySelectorAll<HTMLElement>('[data-key]')].find((b) => b.dataset.key === key)?.focus();
  return m;
}

/** Shows a popup at (x, y), kept inside the window, and gives it the focus. */
export function openPopup(
  name: Name,
  anchor: HTMLElement,
  content: Node[],
  at: (width: number) => { x: number; y: number },
  label: string,
): void {
  if (name === 'sheet-menu') closePopup('sheet-sub');
  else closePopup(name);
  fillPopup(name, content);
  const p = popup(name);
  p.anchor = anchor;
  p.el.hidden = false;
  p.el.setAttribute('aria-label', label);
  anchor.setAttribute('aria-expanded', 'true');
  const { x, y } = at(p.el.offsetWidth);
  const fit = (v: number, size: number, room: number): number =>
    Math.max(8, Math.min(v, room - size - 8));
  p.el.style.left = fit(x, p.el.offsetWidth, window.innerWidth) + 'px';
  p.el.style.top = fit(y, p.el.offsetHeight, window.innerHeight) + 'px';
  const first =
    p.el.querySelector<HTMLElement>('[aria-current="true"]') ??
    p.el.querySelector<HTMLElement>('button:not(:disabled)');
  first?.focus({ preventScroll: true });
}

/** Closes a popup (the sheet menu with the one beside it). `back` returns the focus to its control. True if it was open. */
export function closePopup(name: Name, back = false): boolean {
  if (name === 'sheet-menu') closePopup('sheet-sub');
  const p = popups.get(name);
  if (!p || p.el.hidden) return false;
  p.el.hidden = true;
  p.anchor?.setAttribute('aria-expanded', 'false');
  const { anchor } = p;
  p.anchor = null;
  // A press outside must still find, at its click, the row it was on.
  if (!pressing) drawHeld();
  if (!back) return true;
  const key = anchor?.dataset.key;
  // The redraw may have replaced the control.
  if (anchor?.isConnected) anchor.focus();
  else if (key) document.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus();
  return true;
}

/** Escape without the focus in a popup: closes the innermost. True if one was open. */
export function closeInnerPopup(): boolean {
  return closePopup('sheet-sub', true) || closePopup('sheet-menu', true);
}

/** A press outside the popups closes them; one on the sheet menu closes the one beside it. */
export function initPopups(): void {
  document.addEventListener(
    'pointerdown',
    (e) => {
      const t = e.target;
      if (!(t instanceof Node)) return;
      const inside = (n: Name): boolean => {
        const p = popups.get(n);
        // Its own control closes it itself.
        return !!p && (p.el.contains(t) || !!p.anchor?.contains(t));
      };
      if (inside('sheet-sub')) return;
      pressing = true;
      closePopup('sheet-sub');
      if (!inside('sheet-menu')) closePopup('sheet-menu');
      pressing = false;
      if (!held) return;
      const after = (): void => {
        window.removeEventListener('pointerup', after, true);
        window.removeEventListener('pointercancel', after, true);
        // The click comes right after the pointer goes up.
        setTimeout(drawHeld, 0);
      };
      window.addEventListener('pointerup', after, true);
      window.addEventListener('pointercancel', after, true);
    },
    true,
  );
}
