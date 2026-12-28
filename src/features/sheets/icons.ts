// The sheets feature's icons, from the mockups. Static markup: no data joins these strings.
const svg = (body: string): string =>
  `<svg viewBox="0 0 14 14" aria-hidden="true" focusable="false">${body}</svg>`;

export const ICONS = {
  sheet: svg(
    '<rect x="3" y="1.8" width="8" height="10.4" rx="1.5"/><path d="M5.2 5h3.6M5.2 7.5h3.6"/>',
  ),
  check: svg('<path d="M3 7.3l2.8 2.8L11 4.5"/>'),
  plus: svg('<path d="M7 3v8M3 7h8"/>'),
  group: svg(
    '<rect x="1.8" y="4.2" width="8" height="8" rx="1.6"/><path d="M4.8 1.8h6a1.6 1.6 0 0 1 1.6 1.6v6"/>',
  ),
  more: svg(
    '<circle cx="3" cy="7" r=".9" fill="currentColor"/><circle cx="7" cy="7" r=".9" fill="currentColor"/><circle cx="11" cy="7" r=".9" fill="currentColor"/>',
  ),
  fold: svg('<path d="M3.5 5.5l3.5 3 3.5-3"/>'),
  grip: svg('<path d="M4.5 4.5h5M4.5 7h5M4.5 9.5h5"/>'),
  pen: svg('<path d="M2 12l.6-2.6L9.5 2.5l2 2-6.9 6.9z"/>'),
  up: svg('<path d="M7 11.5v-9M3.5 6L7 2.5 10.5 6"/>'),
  down: svg('<path d="M7 2.5v9M3.5 8L7 11.5 10.5 8"/>'),
  lock: svg(
    '<rect x="2.5" y="6.5" width="9" height="6" rx="1.5"/><path d="M4.5 6.5V4.5a2.5 2.5 0 0 1 5 0v2"/>',
  ),
  ungroup: svg(
    '<rect x="1.8" y="5.8" width="6.4" height="6.4" rx="1.4"/><path d="M8.5 5.5l4-4M9.3 1.5h3.2v3.2"/>',
  ),
  bin: svg('<path d="M2.5 4h9M5.5 4V2.7h3V4M4 4l.5 7.3h5L10 4"/>'),
  board: svg('<rect x="1.5" y="2" width="11" height="10" rx="2"/><path d="M5.5 2v10"/>'),
} as const;

export type Icon = keyof typeof ICONS;
