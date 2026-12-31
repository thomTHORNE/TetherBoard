// What the app can do (docs/proposals/toolbar.md section 3): one table that
// the action list's keys and the search read. Each action is a control of
// index.html, so its own listener runs it and its `disabled` says whether it
// can run now.

export interface Action {
  name: string;
  /** The key that runs it while the action list is open. */
  key?: string;
  /** Selector of its control. */
  control: string;
  /** Not offered by search: it is search itself, or its parts are offered instead. */
  unlisted?: true;
}

export const ACTIONS: readonly Action[] = [
  { name: 'New card', key: 'n', control: '#new-card' },
  { name: 'Frame', key: 'f', control: '#add-frame' },
  { name: 'Lane', key: 'l', control: '#add-lane' },
  { name: 'Image', key: 'i', control: '#add-image' },
  // Touch screens only; elsewhere Ctrl/Cmd+V pastes on the board itself.
  { name: 'Paste picture', control: '#paste-image' },
  { name: 'Duplicate', key: 'd', control: '#duplicate' },
  { name: 'Undo', control: '#undo' },
  { name: 'Redo', control: '#redo' },
  { name: 'Tidy', control: '#tidy' },
  { name: 'Search', key: ' ', control: '#field-search', unlisted: true },
  { name: 'Show', key: 'v', control: '#lens-step', unlisted: true },
  { name: 'Show: All', control: '#lens [data-lens="all"]' },
  { name: 'Show: Current', control: '#lens [data-lens="current"]' },
  { name: 'Show: Focus', control: '#lens [data-lens="focus"]' },
  { name: 'Fit the board', key: '0', control: '#zoom-fit' },
  { name: 'Zoom in', control: '#zoom-in' },
  { name: 'Zoom out', control: '#zoom-out' },
  { name: 'Zoom to 100%', control: '#zoom-level' },
  { name: 'Links and Focus list', key: 's', control: '#side-toggle' },
  { name: 'Scanner', key: 'x', control: '#scanner' },
  { name: 'Boards, export, import', key: 'b', control: '#field-boards' },
  { name: 'Theme', control: '#theme-btn' },
  // No key (user decision, 2026-12-23): the switch at the top right is always at hand.
  { name: 'Lock or unlock the board', control: '#lock-toggle' },
  { name: 'Install app', control: '#install-app' },
];

const control = (a: Action): HTMLButtonElement | null =>
  document.querySelector<HTMLButtonElement>(a.control);

/** The actions search may offer: those that can run now. */
export function offered(): Action[] {
  return ACTIONS.filter((a) => {
    const el = control(a);
    return !a.unlisted && !!el && !el.disabled && !el.hidden;
  });
}

/** Runs the action as a click on its control does; one that can't run now does nothing. */
export function runAction(name: string): void {
  const a = ACTIONS.find((x) => x.name === name);
  if (a) control(a)?.click();
}
