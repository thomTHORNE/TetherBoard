// The status line (#status) and the toast (#toast), docs/architecture/modules.md
// §5.1. v1 looked #status and #toast up once at load; the markup is static, so
// looking them up once on first use finds the same elements. #toast-text and
// #toast-undo are looked up on every showToast, as v1 did.
import { store } from '../../store/store';
import { query } from '../../util/dom';

export type StatusKind = 'idle' | 'saving' | 'saved' | 'warn' | 'error';

// Private feature state (§4): the cached elements, and the one auto-hide timer
// every toast shares (v1 kept it as the expando `toast._t`).
let statusEl: HTMLElement | null = null;
let toastEl: HTMLElement | null = null;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export function setStatus(kind: StatusKind, text: string): void {
  statusEl ??= query('#status', HTMLElement);
  statusEl.dataset.kind = kind;
  statusEl.textContent = text;
  // The bar cuts a long one short.
  statusEl.title = text;
}

/** The resting status for the current mode; says nothing while still connecting. */
export function savedStatus(): void {
  if (store.readOnly) return setStatus('warn', 'View only');
  if (store.sync.mode === 'db') setStatus('saved', 'Saved');
  else if (store.sync.mode === 'local') setStatus('saved', 'Saved in this browser');
}

/** `withSave` shows Save picture (features/images/copy-picture.ts). */
export function showToast(text: string, withUndo: boolean, withSave = false): void {
  query('#toast-text', HTMLElement).textContent = text;
  query('#toast-undo', HTMLButtonElement).hidden = !withUndo;
  query('#toast-save', HTMLButtonElement).hidden = !withSave;
  toastEl ??= query('#toast', HTMLElement);
  toastEl.hidden = false;
  // A new toast replaces the one showing and restarts the 9 s countdown.
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 9000);
}

export function hideToast(): void {
  toastEl ??= query('#toast', HTMLElement);
  toastEl.hidden = true;
  clearTimeout(toastTimer);
}
