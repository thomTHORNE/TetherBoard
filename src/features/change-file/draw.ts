// The review screen's elements, as on the mockups (canvas "TetherBoard change
// files", 1 to 3c). Every text from a file or a board goes in as text.
import { button, el } from '../sheets/dom';
import type { Line, Part, RowIcon, Screen, ScreenRow } from './screen';

const PATHS: Record<RowIcon, string> = {
  added: 'M7 3v8M3 7h8',
  changed: 'M2 12l.6-2.6L9.5 2.5l2 2-6.9 6.9z',
  removed: 'M3 7h8',
};

function icon(name: RowIcon): HTMLElement {
  const s = el('span', 'chg-ico ' + name);
  // Fixed markup only: nothing from a file or a board.
  s.innerHTML = `<svg viewBox="0 0 14 14" aria-hidden="true"><path d="${PATHS[name]}"/></svg>`;
  return s;
}

function line(l: Line): HTMLElement[] {
  if ('reason' in l) return [el('div', 'chg-reason', l.reason)];
  if ('text' in l) return [el('div', 'chg-line', l.text)];
  const diff = el('div', 'chg-diff');
  // A side with no line of its own has no bar.
  if (l.old) diff.append(el('div', 'chg-old', l.old));
  if (l.new) diff.append(el('div', 'chg-new', l.new));
  return [el('div', 'chg-line', l.label), diff];
}

function row(r: ScreenRow): HTMLElement {
  const body = el('div', 'chg-body');
  if (r.title !== undefined) {
    const head = el('div');
    if (r.num !== undefined) head.append(el('span', 'chg-num', '#' + r.num), ' ');
    head.append(el('span', 'chg-title', r.title));
    body.append(head);
  }
  body.append(...r.lines.flatMap(line));
  const e = el('div', 'chg-row', ...(r.icon ? [icon(r.icon), body] : [body]));
  if (r.kind) e.dataset.kind = r.kind;
  return e;
}

const part = (p: Part): Node | string => (typeof p === 'string' ? p : el('b', '', p.b));

export interface Actions {
  cancel(): void;
  ok(button: HTMLButtonElement): void;
}

/**
 * Fills `root` with a screen. `changed` is the warning that the board changed
 * under the one shown before. The focus goes to Cancel or Close, never to Apply.
 */
export function drawScreen(root: HTMLElement, s: Screen, changed: string, actions: Actions): void {
  const parts: HTMLElement[] = [];
  if (s.note)
    parts.push(el('div', 'chg-note', el('span', '', 'Note from the agent:'), ' ' + s.note));
  for (const warn of [changed, s.warn]) if (warn) parts.push(el('div', 'chg-warn', warn));
  if (s.box) parts.push(el('div', 'chg-box ' + s.box.tone, ...s.box.parts.map(part)));
  if (s.sections.length) {
    const rows = el('div', 'chg-rows');
    for (const { head, rows: list } of s.sections) {
      if (head)
        rows.append(
          el('div', 'chg-head', el('span', '', head), el('span', '', String(list.length))),
        );
      rows.append(...list.map(row));
    }
    parts.push(rows);
  }
  const cancel = button('mini', s.cancel);
  cancel.id = 'change-cancel';
  cancel.addEventListener('click', actions.cancel);
  const foot = el('div', 'chg-foot', el('span', '', s.foot), cancel);
  if (s.ok) {
    const ok = button('mini ok', s.ok.label);
    ok.id = 'change-ok';
    ok.addEventListener('click', () => actions.ok(ok));
    foot.append(ok);
  }
  parts.push(foot);
  root.dataset.state = s.state;
  root.replaceChildren(...parts);
  cancel.focus({ preventScroll: true });
}
