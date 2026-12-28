// Small builders the sheets feature's menus, rows and forms share. Names go in
// as text only, never as markup.
import { ICONS } from './icons';
import type { Icon } from './icons';

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...content: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (className) e.className = className;
  e.append(...content);
  return e;
}

export function icon(name: Icon): HTMLElement {
  const s = el('span', 'sheet-ico');
  s.innerHTML = ICONS[name];
  return s;
}

export function button(className: string, ...content: (Node | string)[]): HTMLButtonElement {
  const b = el('button', className, ...content);
  b.type = 'button';
  return b;
}

export function iconButton(className: string, name: Icon, label: string): HTMLButtonElement {
  const b = button(className, icon(name));
  b.setAttribute('aria-label', label);
  return b;
}

/** A text input for a name, at most 80 characters as stored names are. */
export function nameInput(value: string, label: string): HTMLInputElement {
  const i = el('input');
  i.type = 'text';
  i.maxLength = 80;
  i.autocomplete = 'off';
  i.value = value;
  i.setAttribute('aria-label', label);
  return i;
}

/** The padlock of a locked sheet or board. */
export function padlock(): HTMLElement {
  const s = el('span', 'row-lock');
  s.title = 'Locked for everyone';
  s.setAttribute('role', 'img');
  s.setAttribute('aria-label', 'Locked');
  s.innerHTML = ICONS.lock.replace('<rect ', '<rect class="lock-body" ');
  return s;
}

/** A one-field form in place of a row: Enter or the button submits, Escape cancels. */
export function nameForm(
  value: string,
  label: string,
  ok: string,
  submit: (name: string) => void,
  cancel: () => void,
): HTMLFormElement {
  const input = nameInput(value, label);
  const save = el('button', 'mini ok', ok);
  save.type = 'submit';
  const form = el('form', 'row-edit', input, save);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = input.value.trim();
    if (name) submit(name);
    else input.focus();
  });
  form.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    cancel();
  });
  requestAnimationFrame(() => {
    input.focus();
    input.select();
  });
  return form;
}

/** A question in place of a row, with Cancel and the button that does it. */
export function confirmBox(
  text: (Node | string)[],
  ok: string,
  okClass: string,
  run: () => void,
  cancel: () => void,
): HTMLElement {
  const no = button('mini', 'Cancel');
  const yes = button(okClass, ok);
  no.addEventListener('click', cancel);
  yes.addEventListener('click', run);
  requestAnimationFrame(() => no.focus({ preventScroll: true }));
  return el('div', 'row-confirm', el('p', '', ...text), el('div', '', no, yes));
}

/**
 * Lets `grip` drag `row` among its siblings with a `data-id`. `drop` gets the
 * id of the row it now stands before, or null when it is last; `busy` says
 * when a drag runs, so nothing redraws the rows under it.
 */
export function dragRow(
  grip: HTMLElement,
  row: HTMLElement,
  busy: (on: boolean) => void,
  drop: (before: string | null) => void,
): void {
  grip.addEventListener('pointerdown', (down) => {
    if (down.button !== 0) return;
    down.preventDefault();
    const list = row.parentElement;
    if (!list) return;
    const rows = (): HTMLElement[] =>
      [...list.querySelectorAll<HTMLElement>(':scope > [data-id]')].filter((r) => r !== row);
    const start = row.nextSibling;
    busy(true);
    row.classList.add('dragging');
    const move = (e: PointerEvent): void => {
      if (e.pointerId !== down.pointerId) return;
      const others = rows();
      const next = others.find((r) => {
        const b = r.getBoundingClientRect();
        return e.clientY < b.top + b.height / 2;
      });
      const last = others[others.length - 1];
      // Only when it moves: re-inserting a row in place would restart its hover.
      if (next && row.nextElementSibling !== next) next.before(row);
      else if (!next && last && last.nextElementSibling !== row) last.after(row);
    };
    // The window's, as moving the row in the document drops a pointer capture.
    const end = (e: PointerEvent): void => {
      if (e.pointerId !== down.pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      row.classList.remove('dragging');
      const moved = row.nextSibling !== start;
      if (moved && e.type === 'pointercancel') list.insertBefore(row, start);
      const after = row.nextElementSibling;
      busy(false);
      if (moved && e.type === 'pointerup')
        drop(after instanceof HTMLElement ? (after.dataset.id ?? null) : null);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
  });
}
