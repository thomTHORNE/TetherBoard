// Boards: the board button and panel (list, rename, delete, new board),
// switching boards, and opening a board named in the URL hash
// (docs/architecture/modules.md section 5.14). Saving the open board is
// persistence's job (src/features/persistence).
import { LAST_KEY, LOCAL_KEY, VIEW_KEY, BOARDS_COLLECTION } from '../../schema/keys';
import { clean } from '../../schema/clean';
import { bodyOf } from '../../schema/body';
import {
  boardAfter,
  cardCount,
  currentBody,
  inboxHooks,
  lockedNow,
  shownGroups,
  sortedBoards,
  store,
} from '../../store/store';
import type { BoardEntry } from '../../schema/types';
import { lockOf } from '../../lock/lock';
import { clearCanvas, restoreView, syncAll } from '../canvas/canvas';
import { forgetMinimized, loadMinimized } from '../minimize/minimize-ui';
import { closeTagPop } from '../tags/tags';
import { forgetSeen } from '../comments/seen';
import { refreshCrosslinks } from '../crosslinks/crosslinks';
import { histReset } from '../history/history-ui';
import { savedStatus } from '../shell/shell';
import {
  applyEditable,
  flushNow,
  handleWriteError,
  scheduleSave,
  writeBoard,
} from '../persistence/persistence';
import { query } from '../../util/dom';
import { uid } from '../../util/id';
import { lsRemove, lsSet } from '../../util/storage';
import { sleep } from '../../util/async';
import { plural } from '../../util/text';
import { listEntries } from '../../groups/groups';
import { closeForm, formOpen } from '../sheets/forms';
import { closeReview, reviewOpen } from '../change-file/change-file';
import { renderExportOpen } from '../io/io';
import { closePopup, popupAnchor, holdRedraw } from '../sheets/popup';
import { groupButton, groupRows, hideTip } from '../sheets/rows';
import { renderSheets } from '../sheets/sheets';

interface BoardsEls {
  boardBtn: HTMLButtonElement;
  boardPanel: HTMLElement;
  boardList: HTMLElement;
  cardsLayer: HTMLElement;
}

const ICON_LOCK =
  '<svg viewBox="0 0 14 14" aria-label="Locked"><rect class="lock-body" x="2.5" y="6.5" width="9" height="6" rx="1.5"/><path d="M4.5 6.5V4.5a2.5 2.5 0 0 1 5 0v2"/></svg>';
const ICON_EDIT = '<svg viewBox="0 0 14 14"><path d="M9.5 2.5l2 2L5 11l-2.5.5L3 9z"/></svg>';
const ICON_DEL =
  '<svg viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5"/></svg>';

// v1 looked these up once at load; the markup is static, so looking them up
// once on first use finds the same elements. #board-name, #board-count and
// #board-new-name v1 looked up on every use, and so does this module.
let cached: BoardsEls | null = null;

function els(): BoardsEls {
  cached ??= {
    boardBtn: query('#board-btn', HTMLButtonElement),
    boardPanel: query('#board-panel', HTMLElement),
    boardList: query('#board-list', HTMLElement),
    cardsLayer: query('#cards', HTMLElement),
  };
  return cached;
}

/**
 * Updates the board button and, while the panel is open, rebuilds its list.
 * Board names go in through textContent and attributes only, never as markup.
 */
export function renderBoardUI(): void {
  const { boardBtn, boardPanel, boardList } = els();
  query('#board-name', HTMLElement).textContent = store.currentId ? store.meta.name : 'Boards';
  boardBtn.title = store.currentId
    ? 'Board: ' + store.meta.name + ' (switch board)'
    : 'Switch board';
  // In a grouping, its name takes the board's place and the sheet gets its own button.
  renderSheets();
  renderExportOpen();
  refreshCrosslinks();
  if (boardPanel.hidden || formOpen() || reviewOpen()) return;
  // A rebuild would replace the rename input under the user's cursor.
  const typing = boardList.querySelector('.row-edit input');
  if (
    store.boardEdit &&
    (store.boardEdit.kind === 'rename' || store.boardEdit.kind === 'group-rename') &&
    typing &&
    typing === document.activeElement
  )
    return;
  // So would a new sheet's name lose the row its menu belongs to.
  if (boardPanel.contains(popupAnchor('sheet-sub')) && holdRedraw()) return;
  // The rows a menu or the tooltip points at are about to be replaced.
  if (boardPanel.contains(popupAnchor('sheet-sub'))) closePopup('sheet-sub');
  hideTip();
  const list = listEntries(sortedBoards(), shownGroups());
  query('#board-count', HTMLElement).textContent = plural(list.length, 'board', 'boards');
  boardList.textContent = '';
  list.forEach((entry) => {
    if ('group' in entry) {
      boardList.append(...groupRows(entry.group));
      return;
    }
    const b = entry.board;
    const li = document.createElement('li');
    li.className = 'board-row' + (b.id === store.currentId ? ' current' : '');
    const name = b.id === store.currentId ? store.meta.name : b.name;
    if (store.boardEdit && store.boardEdit.id === b.id && store.boardEdit.kind === 'rename') {
      const form = document.createElement('form');
      form.className = 'row-edit';
      const input = document.createElement('input');
      input.type = 'text';
      input.maxLength = 80;
      input.value = name;
      input.id = 'rename-' + b.id;
      input.setAttribute('aria-label', 'Board name');
      const ok = document.createElement('button');
      ok.type = 'submit';
      ok.className = 'mini ok';
      ok.textContent = 'Save';
      form.append(input, ok);
      form.addEventListener('submit', (ev) => {
        ev.preventDefault();
        renameBoard(b.id, input.value);
      });
      input.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape') {
          ev.preventDefault();
          ev.stopPropagation();
          store.boardEdit = null;
          renderBoardUI();
        }
      });
      li.appendChild(form);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    } else if (
      store.boardEdit &&
      store.boardEdit.id === b.id &&
      store.boardEdit.kind === 'delete'
    ) {
      const box = document.createElement('div');
      box.className = 'row-confirm';
      const p = document.createElement('p');
      p.textContent =
        'Delete \u201c' +
        name +
        '\u201d and its ' +
        plural(cardCount(b), 'card', 'cards') +
        '? This can\u2019t be undone.';
      const row = document.createElement('div');
      const cancel = document.createElement('button');
      cancel.type = 'button';
      cancel.className = 'mini';
      cancel.textContent = 'Cancel';
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'mini danger solid';
      del.textContent = 'Delete board';
      cancel.addEventListener('click', () => {
        store.boardEdit = null;
        renderBoardUI();
      });
      del.addEventListener('click', () => deleteBoard(b.id));
      row.append(cancel, del);
      box.append(p, row);
      li.appendChild(box);
    } else {
      const open = document.createElement('button');
      open.type = 'button';
      open.className = 'board-open';
      const t = document.createElement('b');
      t.textContent = name;
      const s = document.createElement('small');
      s.textContent =
        plural(cardCount(b), 'card', 'cards') + (b.id === store.currentId ? ' \u00b7 open' : '');
      open.append(t, s);
      if (boardLocked(b)) {
        const lock = document.createElement('span');
        lock.className = 'row-lock';
        lock.title = 'Locked for everyone';
        lock.innerHTML = ICON_LOCK;
        s.append(lock);
      }
      open.addEventListener('click', () => {
        closeBoardPanel();
        openBoard(b.id);
      });
      li.appendChild(open);
      // Also on a locked board: grouping changes nothing in it.
      const group = groupButton(b.id);
      if (group) li.append(group);
      if (!store.readOnly && !boardLocked(b)) {
        const ren = document.createElement('button');
        ren.type = 'button';
        ren.className = 'row-btn';
        ren.innerHTML = ICON_EDIT;
        ren.setAttribute('aria-label', 'Rename ' + name);
        ren.title = 'Rename';
        ren.addEventListener('click', () => {
          store.boardEdit = { id: b.id, kind: 'rename' };
          renderBoardUI();
        });
        const del = document.createElement('button');
        del.type = 'button';
        del.className = 'row-btn del';
        del.innerHTML = ICON_DEL;
        del.setAttribute('aria-label', 'Delete ' + name);
        del.title = 'Delete board';
        del.addEventListener('click', () => {
          store.boardEdit = { id: b.id, kind: 'delete' };
          renderBoardUI();
        });
        li.append(ren, del);
      }
    }
    boardList.appendChild(li);
  });
}

/** Whether a board is locked: the open one by its meta, any other by its stored body. */
export function boardLocked(b: BoardEntry): boolean {
  return b.id === store.currentId ? lockedNow() : lockOf(b.data);
}

/** Puts the panel under the board button, kept 8 px inside the window's left and right edges. */
export function placeBoardPanel(): void {
  const { boardBtn, boardPanel } = els();
  const r = boardBtn.getBoundingClientRect();
  boardPanel.style.left =
    Math.min(Math.max(8, r.left), window.innerWidth - boardPanel.offsetWidth - 8) + 'px';
  boardPanel.style.top = r.bottom + 7 + 'px';
}

/** Opens the board panel (not before the board list has loaded). */
export function openBoardPanel(): void {
  if (!store.loaded) return;
  const { boardBtn, boardPanel } = els();
  store.boardEdit = null;
  closeForm();
  closeReview();
  boardPanel.hidden = false;
  boardBtn.setAttribute('aria-expanded', 'true');
  renderBoardUI();
  placeBoardPanel();
}

/** Hides the board panel if it is open and ends any board-name edit. */
export function closeBoardPanel(): void {
  const { boardBtn, boardPanel } = els();
  if (boardPanel.hidden) return;
  boardPanel.hidden = true;
  closeForm();
  closeReview();
  closePopup('sheet-sub');
  hideTip();
  boardBtn.setAttribute('aria-expanded', 'false');
  store.boardEdit = null;
}

/** Switches to the board `id` after flushing the open one (no-op if there is no such board). */
export async function openBoard(id: string): Promise<void> {
  if (!store.boards.has(id)) return;
  if (id === store.currentId) {
    renderBoardUI();
    return;
  }
  closeTagPop(true);
  if (document.activeElement && els().cardsLayer.contains(document.activeElement))
    (document.activeElement as HTMLElement).blur();
  await flushNow();
  // The board may have been deleted (by a snapshot) during the flush.
  const b = store.boards.get(id);
  if (!b) return;
  store.currentId = id;
  store.meta = { name: b.name, createdAt: b.createdAt };
  if (lockOf(b.data)) store.meta.lock = true;
  store.state = clean(b.data || {});
  store.lastSavedJson = b.unsaved ? null : currentBody();
  // v1-quirk: `dirty` is cleared without a status update, so after a remote
  // deletion of a board with an unsaved edit the status stays "Saving\u2026".
  // `tidyUndo` and the tidy toast are not reset either, so the toast's Undo
  // on the new board drops its links (bugs.md bug 2).
  store.dirty = false;
  store.pendingRemote = null;
  store.selected = null;
  store.hoverCard = null;
  store.hoverLink = null;
  clearCanvas();
  loadMinimized();
  syncAll();
  applyEditable();
  histReset();
  lsSet(LAST_KEY, id);
  if (location.hash !== '#b-' + id) location.hash = 'b-' + id;
  restoreView();
  renderBoardUI();
  inboxHooks.open();
}

/**
 * Adds an empty board and opens it. A `quiet` board stays unsaved (nothing is
 * written) until its first edit. Resolves with its id once it is open.
 */
export function createBoard(name: string, quiet?: boolean): Promise<string> {
  // Not async: the entry is added and openBoard starts synchronously, and the
  // returned promise is openBoard's chained once, as in v1.
  const id = uid();
  store.boards.set(id, {
    id,
    name: (name || 'Untitled board').slice(0, 80),
    createdAt: Date.now(),
    data: { cards: [], links: [] },
    unsaved: true,
  });
  return openBoard(id).then(() => {
    if (!quiet) scheduleSave();
    return id;
  });
}

/**
 * Renames a board: the open one through the next save, any other one with a
 * write of its stored body under the new name (retried on failure).
 */
export async function renameBoard(id: string, raw: string): Promise<void> {
  const name = (String(raw || '').trim() || 'Untitled board').slice(0, 80);
  store.boardEdit = null;
  const entry = store.boards.get(id);
  // A locked board's name is part of what the lock keeps.
  if (entry && boardLocked(entry)) return renderBoardUI();
  if (id === store.currentId) {
    store.meta.name = name;
    const b = store.boards.get(id);
    if (b) b.name = name;
    scheduleSave();
    renderBoardUI();
    syncAll();
    return;
  }
  const b = store.boards.get(id);
  if (!b) return;
  b.name = name;
  renderBoardUI();
  try {
    await writeBoard(id, bodyOf(name, b.createdAt, b.data || {}));
    savedStatus();
  } catch (err) {
    handleWriteError(err, () => renameBoard(id, name));
  }
}

/**
 * Deletes a board (its document, or its local entry, and its saved view). If
 * it was open, the next sheet of its board opens, else the first remaining
 * board, or a new empty one. Resolves with whether the board is gone.
 */
export async function deleteBoard(id: string): Promise<boolean> {
  store.boardEdit = null;
  const b = store.boards.get(id);
  if (!b) return true;
  if (boardLocked(b)) {
    renderBoardUI();
    return false;
  }
  if (id === store.currentId) {
    // v1-quirk: the pending save is dropped before the delete is tried, so if
    // the delete fails the board stays with its unsaved edits never written
    // (bugs.md bug 14).
    clearTimeout(store.saveTimer ?? undefined);
    store.dirty = false;
    while (store.writing) await sleep(40);
  }
  try {
    // A board that was never saved has nothing stored to delete.
    if (!b.unsaved) {
      if (store.sync.mode === 'db')
        await store.sync.db.collection(BOARDS_COLLECTION).doc(id).delete();
      else {
        delete store.localStore.boards[id];
        lsSet(LOCAL_KEY, JSON.stringify(store.localStore));
      }
    }
  } catch (err) {
    // v1-quirk: the retry is a no-op, so a transient failure shows "Not
    // saved, retrying" while nothing retries; the board stays listed.
    handleWriteError(err, () => {});
    return false;
  }
  if (id === store.currentId) inboxHooks.removed();
  store.boards.delete(id);
  lsRemove(VIEW_KEY + id);
  forgetMinimized(id);
  forgetSeen(id);
  if (id === store.currentId) {
    store.currentId = null;
    const next = boardAfter(id);
    if (next) await openBoard(next.id);
    else await createBoard('Untitled board', true);
  }
  renderBoardUI();
  savedStatus();
  return true;
}

/**
 * Registers the board button, panel Escape and new-board listeners, then the
 * window's hashchange, in v1's order.
 */
export function initBoards(): void {
  const { boardBtn, boardPanel } = els();
  boardBtn.addEventListener('click', () =>
    boardPanel.hidden ? openBoardPanel() : closeBoardPanel(),
  );
  boardPanel.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !store.boardEdit) {
      e.stopPropagation();
      closeBoardPanel();
      boardBtn.focus();
    }
  });
  query('#board-new', HTMLFormElement).addEventListener('submit', (e) => {
    e.preventDefault();
    const input = query('#board-new-name', HTMLInputElement);
    const name = input.value.trim();
    if (!name || store.readOnly) return;
    input.value = '';
    closeBoardPanel();
    createBoard(name);
  });
  // v1 registered this after the export/import listeners; those are on other
  // targets, so registering it here keeps its order among window's hashchange listeners.
  window.addEventListener('hashchange', () => {
    const m = location.hash.match(/^#b-([A-Za-z0-9_-]+)$/);
    if (m && store.boards.has(m[1]) && m[1] !== store.currentId) openBoard(m[1]);
  });
}
