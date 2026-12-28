// Groupings in the boards list (mockups 2a, 3d, 3e): a heading that folds, its
// menu, its sheets, and the button that starts grouping on a separate board.
import { GROUP_FOLD_KEY } from '../../schema/keys';
import type { GroupEntry } from '../../schema/types';
import { canGroup, cardCount, groupOf, store } from '../../store/store';
import { lsSet } from '../../util/storage';
import { plural } from '../../util/text';
import { boardLocked, closeBoardPanel, openBoard, renderBoardUI } from '../boards/boards';
import { renameGroup, ungroup } from './actions';
import { openAddMenu } from './add-menu';
import { button, confirmBox, el, icon, iconButton, nameForm, padlock } from './dom';
import { openGroupForm } from './forms';
import { closePopup, openPopup, popupAnchor, rowButton, separator } from './popup';

function ask(edit: typeof store.boardEdit): void {
  store.boardEdit = edit;
  renderBoardUI();
}

/** The list rows of a grouping: its heading and, unless folded, its sheets. */
export function groupRows(g: GroupEntry): HTMLElement[] {
  const folded = store.groupFold.has(g.id);
  return [headRow(g, folded), ...(folded ? [] : g.sheets.map((s) => sheetItem(s.id, s.name)))];
}

function headRow(g: GroupEntry, folded: boolean): HTMLElement {
  const li = el('li', 'board-row group-row');
  li.dataset.group = g.id;
  const cancel = (): void => ask(null);
  const edit = store.boardEdit?.id === g.id ? store.boardEdit.kind : null;
  if (edit === 'group-rename') {
    const save = (name: string): void => {
      ask(null);
      void renameGroup(g.id, name);
    };
    li.append(nameForm(g.name, 'Board name', 'Save', save, cancel));
    return li;
  }
  if (edit === 'ungroup') {
    const n = g.sheets.length;
    li.append(
      confirmBox(
        [
          'Ungroup ',
          el('b', '', g.name),
          n === 1
            ? '? Its sheet becomes a separate board again, under its old name. No card is deleted.'
            : `? Its ${n} sheets become separate boards again, under their old names. No card is deleted.`,
        ],
        'Ungroup',
        'mini ok',
        () => {
          ask(null);
          void ungroup(g.id);
        },
        cancel,
      ),
    );
    return li;
  }
  const open = folded && g.sheets.some((s) => s.id === store.currentId);
  const fold = button(
    'group-fold',
    icon('fold'),
    el('b', '', g.name),
    el('small', '', plural(g.sheets.length, 'sheet', 'sheets') + (open ? ' \u00b7 open' : '')),
  );
  fold.setAttribute('aria-expanded', String(!folded));
  fold.addEventListener('click', () => toggleFold(g.id));
  li.append(fold);
  if (!canGroup()) return li;
  const more = iconButton('sheet-more', 'more', 'Actions for ' + g.name);
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');
  more.dataset.key = 'group-' + g.id;
  more.addEventListener('click', () => {
    if (popupAnchor('sheet-sub') === more) closePopup('sheet-sub', true);
    else openGroupMenu(g, more);
  });
  li.append(more);
  return li;
}

function openGroupMenu(g: GroupEntry, more: HTMLElement): void {
  const at = (): { x: number; y: number } => {
    const r = more.getBoundingClientRect();
    return { x: r.left + 8, y: r.bottom + 1 };
  };
  const then = (kind: 'group-rename' | 'ungroup') => (): void => {
    closePopup('sheet-sub');
    ask({ id: g.id, kind });
  };
  openPopup(
    'sheet-sub',
    more,
    [
      rowButton({ key: 'rename', icon: 'pen', label: 'Rename', run: then('group-rename') }),
      rowButton({
        key: 'add',
        icon: 'plus',
        label: 'Add a sheet',
        run: () => openAddMenu(g.id, more, at, closeBoardPanel),
      }),
      separator(),
      rowButton({ key: 'ungroup', icon: 'ungroup', label: 'Ungroup', run: then('ungroup') }),
    ],
    at,
    'Actions for ' + g.name,
  );
}

function toggleFold(id: string): void {
  if (!store.groupFold.delete(id)) store.groupFold.add(id);
  // Groupings that are gone are forgotten here; only a confirmed list says so.
  const kept = [...store.groupFold].filter((x) => !store.groupsReady || store.groups.has(x));
  lsSet(GROUP_FOLD_KEY, JSON.stringify(kept));
  renderBoardUI();
}

function sheetItem(id: string, name: string): HTMLElement {
  const b = store.boards.get(id);
  const open = id === store.currentId;
  const go = button(
    'sheet-open' + (open ? ' current' : ''),
    icon('sheet'),
    el('span', 'sheet-text', name),
    el('small', '', (b ? cardCount(b) : 0) + (open ? ' \u00b7 open' : '')),
  );
  if (b && boardLocked(b)) go.append(padlock());
  go.addEventListener('click', () => {
    closeBoardPanel();
    void openBoard(id);
  });
  return el('li', 'sheet-item', go);
}

const TIP = 'Group with other boards';
let tip: HTMLElement | null = null;

function showTip(at: HTMLElement): void {
  if (!tip) {
    tip = el('div', '', TIP);
    tip.id = 'row-tip';
    // It repeats the button's name, which a screen reader has already read.
    tip.setAttribute('aria-hidden', 'true');
    document.body.append(tip);
  }
  tip.hidden = false;
  const r = at.getBoundingClientRect();
  tip.style.left = Math.min(r.left + 13, window.innerWidth - tip.offsetWidth - 8) + 'px';
  tip.style.top = r.bottom + 2 + 'px';
}

/** Hides the tooltip; also needed when its button is replaced under the pointer. */
export function hideTip(): void {
  if (tip) tip.hidden = true;
}

/** The button that starts grouping from a separate board's row; null when there is nothing to group it with. */
export function groupButton(boardId: string): HTMLElement | null {
  const others = [...store.boards.keys()].some((id) => id !== boardId && !groupOf(id));
  if (!canGroup() || !others) return null;
  const b = iconButton('row-group', 'group', TIP);
  b.addEventListener('pointerenter', () => showTip(b));
  b.addEventListener('focus', () => {
    if (b.matches(':focus-visible')) showTip(b);
  });
  for (const off of ['pointerleave', 'blur', 'click']) b.addEventListener(off, hideTip);
  b.addEventListener('click', () => openGroupForm(boardId));
  return b;
}
