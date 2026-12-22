// Colour theme: System, Light or Dark, cycled by the field's #theme-btn.
// app.css reads <html data-theme>: no attribute means System, where its
// prefers-color-scheme rule lets the OS decide (and follow it live). The
// choice belongs to the viewer, not the board, so it is kept in this browser's
// localStorage and never in a board document that other viewers share.
import { query } from '../../util/dom';
import { lsGet, lsRemove, lsSet } from '../../util/storage';

export type ThemeMode = 'system' | 'light' | 'dark';

export const THEME_KEY = 'tether-theme';

const NEXT: Record<ThemeMode, ThemeMode> = { system: 'light', light: 'dark', dark: 'system' };
const LABEL: Record<ThemeMode, string> = { system: 'System', light: 'Light', dark: 'Dark' };

/** The stored choice; anything but 'light' or 'dark' (nothing stored, storage
 * unavailable, a value from elsewhere) is System. */
export function readTheme(): ThemeMode {
  const v = lsGet(THEME_KEY);
  return v === 'light' || v === 'dark' ? v : 'system';
}

/** Shows `mode` on the page and on the button. */
export function applyTheme(mode: ThemeMode): void {
  const root = document.documentElement;
  if (mode === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', mode);
  const btn = query('#theme-btn', HTMLButtonElement);
  btn.dataset.mode = mode;
  btn.setAttribute('aria-label', 'Theme: ' + LABEL[mode]);
  query('#theme-name', HTMLElement).textContent = 'Theme: ' + LABEL[mode];
  btn.title =
    'Theme: ' +
    LABEL[mode] +
    (mode === 'system' ? ' (follows your device)' : '') +
    '. Click for ' +
    LABEL[NEXT[mode]];
}

/** Applies the stored theme and makes the button cycle System, Light, Dark.
 * main.ts runs it first, so the page is drawn in the chosen theme. */
export function initTheme(): void {
  let mode = readTheme();
  applyTheme(mode);
  query('#theme-btn', HTMLButtonElement).addEventListener('click', () => {
    mode = NEXT[mode];
    // System stores nothing, so the key exists only while a choice overrides the OS.
    if (mode === 'system') lsRemove(THEME_KEY);
    else lsSet(THEME_KEY, mode);
    applyTheme(mode);
  });
}
