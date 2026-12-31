// The two forms that take the boards panel's place: Group boards (mockup 2b)
// and Manage sheets (mockup 3c). They keep their own draft, so a board
// arriving meanwhile doesn't take back what was typed; saving goes by the
// newest grouping (actions.ts).
import type { Sheet } from '../../schema/types';
import { suggestBoardName, suggestSheetName } from '../../groups/groups';
import { cardCount, groupOf, shownGroups, sortedBoards, store } from '../../store/store';
import { query } from '../../util/dom';
import { plural } from '../../util/text';
import { boardLocked, closeBoardPanel, openBoardPanel, renderBoardUI } from '../boards/boards';
import { groupBoards, saveSheets } from './actions';
import { button, dragRow, el, icon, nameInput, padlock } from './dom';

interface Pick {
  id: string;
  /** The board's own name. */
  board: string;
  on: boolean;
  sheet: string;
  /** The sheet name was typed, so a new board name no longer changes it. */
  typed: boolean;
  /** Listed among the sheets (Manage sheets). */
  listed: boolean;
}

interface Draft {
  /** The grouping being managed; null while making one. */
  group: string | null;
  name: string;
  picks: Pick[];
  shown: string[];
}

let draft: Draft | null = null;

export function formOpen(): boolean {
  return draft !== null;
}

/** Leaves the form; the boards list is back in the panel. */
export function closeForm(): void {
  if (!draft) return;
  draft = null;
  const form = query('#group-form', HTMLFormElement);
  form.hidden = true;
  form.replaceChildren();
  form.onsubmit = null;
  delete query('#board-panel', HTMLElement).dataset.form;
  query('#board-title', HTMLElement).textContent = 'Boards';
}

const picked = (d: Draft): Pick[] => d.picks.filter((p) => p.on);

/** The boards that are in no grouping, as unticked rows. */
const freePicks = (group: string): Pick[] =>
  sortedBoards()
    .filter((b) => !groupOf(b.id))
    .map((b) => ({
      id: b.id,
      board: b.name,
      on: false,
      sheet: suggestSheetName(b.name, group),
      typed: false,
      listed: false,
    }));

/** Opens Group boards in the panel, with the board it was started from ticked. */
export function openGroupForm(boardId: string): void {
  const name = suggestBoardName(store.boards.get(boardId)?.name ?? '');
  const picks = freePicks(name);
  picks.forEach((p) => (p.on = p.id === boardId));
  show({ group: null, name, picks, shown: [] });
}

/** Opens the boards panel on Manage sheets. */
export function openManageForm(groupId: string): void {
  const g = shownGroups().find((x) => x.id === groupId);
  if (!g) return;
  openBoardPanel();
  const sheets = g.sheets.map((s): Pick => {
    const board = store.boards.get(s.id)?.name ?? '';
    return { id: s.id, board, on: true, sheet: s.name, typed: true, listed: true };
  });
  const shown = g.sheets.map((s) => s.id);
  show({ group: groupId, name: g.name, picks: [...sheets, ...freePicks(g.name)], shown });
}

function show(d: Draft): void {
  draft = d;
  store.boardEdit = null;
  const panel = query('#board-panel', HTMLElement);
  panel.dataset.form = d.group ? 'manage' : 'group';
  const form = query('#group-form', HTMLFormElement);
  form.hidden = false;
  query('#board-title', HTMLElement).textContent = d.group ? 'Manage sheets' : 'Group boards';

  const name = nameInput(d.name, 'Name of the board');
  name.id = 'group-name';
  name.addEventListener('input', () => {
    d.name = name.value;
    rename(d);
    count(d);
  });
  const label = el('label', '', 'Name of the board');
  label.htmlFor = name.id;
  const cancel = button('mini', 'Cancel');
  cancel.addEventListener('click', () => {
    if (d.group) return closeBoardPanel();
    closeForm();
    renderBoardUI();
  });
  const ok = el('button', 'mini ok', 'Save');
  ok.type = 'submit';
  ok.id = 'group-ok';
  const rows = el('div', 'group-rows');
  rows.id = 'group-rows';
  form.replaceChildren(
    el('div', 'group-name', label, name),
    rows,
    el(
      'div',
      'group-foot',
      el(
        'span',
        '',
        d.group ? 'Drag to reorder. Untick to take a sheet out.' : 'No card moves or changes.',
      ),
      cancel,
      ok,
    ),
  );
  form.onsubmit = (e) => {
    e.preventDefault();
    if (!ok.disabled) void submit(d, ok);
  };
  draw(d);
  if (!d.group) {
    name.focus();
    name.select();
  } else cancel.focus({ preventScroll: true });
}

// A new board name changes the sheet names nobody typed.
function rename(d: Draft): void {
  d.picks.forEach((p) => {
    if (p.typed) return;
    p.sheet = suggestSheetName(p.board, d.name);
    const input = document.querySelector(`#group-rows [data-id="${CSS.escape(p.id)}"] .pick-name`);
    if (input instanceof HTMLInputElement) input.value = p.sheet;
  });
}

function count(d: Draft): void {
  const n = picked(d).length;
  query('#board-count', HTMLElement).textContent = d.group
    ? plural(n, 'sheet', 'sheets')
    : n + ' ticked';
  const ok = query('#group-ok', HTMLButtonElement);
  if (!d.group) ok.textContent = n > 1 ? `Group ${n} boards` : 'Group boards';
  ok.disabled = !d.name.trim() || (!d.group && n < 2);
}

function draw(d: Draft): void {
  const rows = query('#group-rows', HTMLElement);
  if (!d.group) {
    rows.replaceChildren(
      el('div', 'group-heads', el('span', '', 'Boards to group'), el('span', '', 'Sheet name')),
      el('div', '', ...d.picks.map((p) => pickRow(d, p))),
    );
  } else {
    const others = d.picks.filter((p) => !p.listed);
    rows.replaceChildren(
      el('div', 'sheet-head', 'Sheets'),
      el('div', '', ...d.picks.filter((p) => p.listed).map((p) => pickRow(d, p))),
      ...(others.length
        ? [
            el('div', 'menu-sep'),
            el('div', 'sheet-head', 'Other boards'),
            el('div', '', ...others.map((p) => pickRow(d, p))),
          ]
        : []),
    );
  }
  count(d);
}

function pickRow(d: Draft, p: Pick): HTMLElement {
  const b = store.boards.get(p.id);
  const locked = !!b && boardLocked(b);
  const tick = el('input');
  tick.type = 'checkbox';
  tick.checked = p.on;
  tick.setAttribute('aria-label', d.group ? `${p.board} is a sheet` : p.board);
  tick.addEventListener('change', () => {
    p.on = tick.checked;
    if (p.on && !p.listed) {
      // A board brought in goes to the end of the sheets.
      p.listed = true;
      d.picks = d.group ? [...d.picks.filter((x) => x !== p), p] : d.picks;
    }
    draw(d);
    const again = document.querySelector(
      `#group-rows [data-id="${CSS.escape(p.id)}"] input[type="checkbox"]`,
    );
    if (again instanceof HTMLElement) again.focus();
  });
  const board = el('span', 'pick-board', p.board);
  const named = p.on || (d.group !== null && p.listed);
  // Not a label where there is a grip: letting go of it would tick the box.
  const row = el(d.group && named ? 'div' : 'label', 'pick' + (p.on ? ' on' : ''));
  row.dataset.id = p.id;
  if (!named) {
    row.append(tick, board);
    if (locked) row.append(padlock());
    if (d.group && b) row.append(el('span', 'pick-count', plural(cardCount(b), 'card', 'cards')));
    return row;
  }
  const name = nameInput(p.sheet, 'Sheet name for ' + p.board);
  name.className = 'pick-name';
  // A locked sheet keeps its name (D3); a board not grouped yet has no sheet name to keep.
  name.disabled = !p.on || (locked && d.shown.includes(p.id));
  name.addEventListener('input', () => {
    p.sheet = name.value;
    p.typed = true;
  });
  if (!d.group) {
    row.append(tick, board);
    if (locked) row.append(padlock());
    row.append(name);
    return row;
  }
  const grip = el('span', 'sheet-grip', icon('grip'));
  grip.title = 'Drag to reorder';
  dragRow(
    grip,
    row,
    () => {},
    (before) => {
      const rest = d.picks.filter((x) => x !== p);
      const at = rest.findIndex((x) => x.id === before);
      // Last among the sheets: before the first board that is none.
      const end = rest.findIndex((x) => !x.listed);
      rest.splice(at >= 0 ? at : end >= 0 ? end : rest.length, 0, p);
      d.picks = rest;
    },
  );
  row.append(grip, tick, name, board);
  if (locked) row.append(padlock());
  return row;
}

async function submit(d: Draft, ok: HTMLButtonElement): Promise<void> {
  const name = d.name.trim();
  const sheets = picked(d).map((p): Sheet => ({ id: p.id, name: p.sheet.trim() || p.board }));
  ok.disabled = true;
  const saved = await (d.group
    ? saveSheets(d.group, name, sheets, d.shown)
    : groupBoards(name, sheets));
  // The panel may have been closed, or another form opened, meanwhile.
  if (draft !== d) return;
  if (saved) closeBoardPanel();
  else count(d);
}
