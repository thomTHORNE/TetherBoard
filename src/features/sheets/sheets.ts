// The breadcrumb and the sheet menu (docs/proposals/board-sheets.md section 2,
// mockups 1, 3a, 3b, 4a, 4b). The open board's grouping names the board button;
// its sheet has a button of its own, which opens the menu of all the sheets.
import { GROUP_FOLD_KEY } from '../../schema/keys';
import type { GroupEntry, Sheet } from '../../schema/types';
import { canGroup, cardCount, groupHooks, groupOf, store } from '../../store/store';
import { query } from '../../util/dom';
import { lsGet } from '../../util/storage';
import { plural } from '../../util/text';
import { boardLocked, closeBoardPanel, openBoard, renderBoardUI } from '../boards/boards';
import { paintLockWords } from '../lock/lock-ui';
import { deleteSheet, lockSheet, moveSheet, renameSheet, takeOut, undoGrouping } from './actions';
import { openAddMenu } from './add-menu';
import { button, confirmBox, dragRow, el, icon, iconButton, nameForm, padlock } from './dom';
import { openManageForm } from './forms';
import {
  closePopup,
  fillPopup,
  heading,
  initPopups,
  openPopup,
  popupAnchor,
  popupOpen,
  rowButton,
  separator,
  typingInSub,
} from './popup';

const MENU = 'sheet-menu';
const SUB = 'sheet-sub';

// Private feature state: the row of the open menu being renamed or asked about,
// what the menu was last drawn from, and whether a row is being dragged.
let edit: { id: string; kind: 'rename' | 'delete' } | null = null;
let drawn = '';
let dragging = false;

const phone = (): boolean => window.matchMedia('(max-width: 759px)').matches;

function closeMenu(): void {
  edit = null;
  closePopup(MENU);
}

/** Draws the breadcrumb for the open board, and the sheet menu again if what it shows changed. */
export function renderSheets(): void {
  const g = groupOf(store.currentId);
  const sheet = g?.sheets.find((s) => s.id === store.currentId);
  query('#app', HTMLElement).classList.toggle('grouped', !!sheet);
  query('#sheet-crumb', HTMLElement).hidden = !sheet;
  paintLockWords();
  if (!g || !sheet) {
    if (popupOpen(MENU)) closeMenu();
    return;
  }
  query('#board-name', HTMLElement).textContent = g.name;
  const boardBtn = query('#board-btn', HTMLButtonElement);
  boardBtn.title = 'Board: ' + g.name + ' (switch board)';
  query('#sheet-name', HTMLElement).textContent = sheet.name;
  query('#sheet-btn', HTMLButtonElement).title = 'Sheet: ' + sheet.name + ' (switch sheet)';
  if (popupOpen(MENU) && !dragging && !edit && !typingInSub() && look(g) !== drawn) redraw(g);
}

// Everything the menu shows, to redraw it only when that changed.
const look = (g: GroupEntry): string =>
  JSON.stringify([
    g,
    store.currentId,
    canGroup(),
    g.sheets.map((s) => {
      const b = store.boards.get(s.id);
      return b && [cardCount(b), boardLocked(b)];
    }),
  ]);

function redraw(g: GroupEntry): void {
  // The menu beside it belongs to a row that is about to be replaced.
  closePopup(SUB);
  drawn = look(g);
  fillPopup(MENU, menuContent(g));
}

/** Ends a rename or a question: its row is back, with the focus on its menu button. */
function again(): void {
  const key = 'more-' + (edit?.id ?? '');
  edit = null;
  const g = groupOf(store.currentId);
  if (!g || !popupOpen(MENU)) return;
  redraw(g);
  document.querySelector<HTMLElement>(`#${MENU} [data-key="${CSS.escape(key)}"]`)?.focus();
}

function menuContent(g: GroupEntry): Node[] {
  const list = el('div', 'sheet-list', ...g.sheets.map((s) => sheetRow(g, s)));
  // Shown on a phone only, where the bar leaves the board's name out.
  const out: Node[] = [heading(g.name), list];
  if (!canGroup()) return out;
  return [
    ...out,
    separator(),
    rowButton({
      key: 'add',
      icon: 'plus',
      label: 'Add a sheet',
      run: (b) => {
        if (popupAnchor(SUB) === b) return void closePopup(SUB, true);
        openAddMenu(g.id, b, beside(b), closeMenu);
      },
    }),
    rowButton({
      key: 'manage',
      icon: 'group',
      label: 'Manage sheets',
      run: () => {
        closeMenu();
        openManageForm(g.id);
      },
    }),
  ];
}

/** Right of the menu, level with `row`; under the row when there is no room there. */
function beside(row: HTMLElement, up = 0): (width: number) => { x: number; y: number } {
  return (width) => {
    const r = row.getBoundingClientRect();
    const m = (row.closest('.sheet-pop') ?? row).getBoundingClientRect();
    const x = m.right + 6;
    return x + width + 8 <= window.innerWidth
      ? { x, y: r.top - up }
      : { x: m.right - width, y: r.bottom + 2 };
  };
}

function sheetRow(g: GroupEntry, s: Sheet): HTMLElement {
  const b = store.boards.get(s.id);
  const locked = !!b && boardLocked(b);
  const open = s.id === store.currentId;
  const row = el('div', 'sheet-row' + (open ? ' current' : ''));
  row.dataset.id = s.id;
  if (edit?.id === s.id) {
    row.append(
      edit.kind === 'rename'
        ? nameForm(
            s.name,
            'Sheet name',
            'Save',
            (name) => {
              void renameSheet(g.id, s.id, name);
              again();
            },
            again,
          )
        : confirmBox(
            [
              `Delete \u201c${s.name}\u201d and its ${plural(b ? cardCount(b) : 0, 'card', 'cards')}? This can\u2019t be undone.`,
            ],
            'Delete sheet',
            'mini danger solid',
            () => {
              closeMenu();
              void deleteSheet(g.id, s.id);
            },
            again,
          ),
    );
    return row;
  }
  const go = button('sheet-go', icon(open ? 'check' : 'sheet'), el('span', 'sheet-text', s.name));
  go.setAttribute('role', 'menuitem');
  if (open) go.setAttribute('aria-current', 'true');
  go.dataset.key = 'go-' + s.id;
  go.addEventListener('click', () => {
    closeMenu();
    void openBoard(s.id);
  });
  row.append(go);
  if (locked) row.append(padlock());
  row.append(el('span', 'sheet-count', plural(b ? cardCount(b) : 0, 'card', 'cards')));
  if (!canGroup()) return row;
  const grip = el('span', 'sheet-grip', icon('grip'));
  grip.title = 'Drag to reorder';
  dragRow(
    grip,
    row,
    (on) => {
      dragging = on;
      if (on) closePopup(SUB);
    },
    (before) => void moveSheet(g.id, s.id, before),
  );
  const more = iconButton('sheet-more', 'more', 'Actions for ' + s.name);
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');
  more.dataset.key = 'more-' + s.id;
  more.addEventListener('click', () => {
    if (popupAnchor(SUB) === more) closePopup(SUB, true);
    else openSheetActions(g, s, locked, row, more);
  });
  row.append(el('span', 'sheet-acts', grip, more));
  return row;
}

function openSheetActions(
  g: GroupEntry,
  s: Sheet,
  locked: boolean,
  row: HTMLElement,
  more: HTMLElement,
): void {
  const ids = g.sheets.map((x) => x.id);
  const at = ids.indexOf(s.id);
  const then = (run: () => void) => () => {
    closePopup(SUB, true);
    run();
  };
  const ask = (kind: 'rename' | 'delete') => (): void => {
    edit = { id: s.id, kind };
    redraw(g);
  };
  openPopup(
    SUB,
    more,
    [
      // A locked sheet keeps its name and its cards (D3).
      rowButton({
        key: 'rename',
        icon: 'pen',
        label: 'Rename',
        disabled: locked,
        run: ask('rename'),
      }),
      rowButton({
        key: 'up',
        icon: 'up',
        label: 'Move up',
        disabled: at === 0,
        run: then(() => void moveSheet(g.id, s.id, ids[at - 1] ?? null)),
      }),
      rowButton({
        key: 'down',
        icon: 'down',
        label: 'Move down',
        disabled: at === ids.length - 1,
        run: then(() => void moveSheet(g.id, s.id, ids[at + 2] ?? null)),
      }),
      rowButton({
        key: 'lock',
        icon: 'lock',
        label: locked ? 'Unlock this sheet' : 'Lock this sheet',
        run: then(() => void lockSheet(s.id, !locked)),
      }),
      separator(),
      rowButton({
        key: 'out',
        icon: 'ungroup',
        label: 'Take out of ' + g.name,
        run: then(() => void takeOut(g.id, s.id)),
      }),
      separator(),
      rowButton({
        key: 'delete',
        icon: 'bin',
        label: 'Delete sheet',
        danger: true,
        disabled: locked,
        run: ask('delete'),
      }),
    ],
    beside(row, 1),
    'Actions for ' + s.name,
  );
}

function toggleMenu(): void {
  const btn = query('#sheet-btn', HTMLButtonElement);
  if (popupOpen(MENU)) return closeMenu();
  const g = groupOf(store.currentId);
  if (!store.loaded || !g) return;
  closeBoardPanel();
  edit = null;
  drawn = look(g);
  openPopup(
    MENU,
    btn,
    menuContent(g),
    () => {
      const r = btn.getBoundingClientRect();
      // On a phone it starts at the bar's edge, under the row (mockup 1, Phone).
      return { x: phone() ? 12 : r.left, y: r.bottom + 7 };
    },
    'Sheets of ' + g.name,
  );
}

/** Registers the sheet button, the popups' outside press, the grouping toast's Undo and the redraw on a change. */
export function initSheets(): void {
  try {
    const ids: unknown = JSON.parse(lsGet(GROUP_FOLD_KEY) ?? '[]');
    if (Array.isArray(ids)) store.groupFold = new Set(ids.filter((x) => typeof x === 'string'));
  } catch {
    // Not a list: nothing is folded.
  }
  groupHooks.changed = renderBoardUI;
  initPopups();
  query('#sheet-btn', HTMLButtonElement).addEventListener('click', toggleMenu);
  query('#toast-undo', HTMLButtonElement).addEventListener('click', undoGrouping);
  window.addEventListener('resize', () => {
    // A phone's keyboard resizes the window under the name being typed.
    if (!document.activeElement?.closest('.sheet-pop input')) closeMenu();
  });
}
