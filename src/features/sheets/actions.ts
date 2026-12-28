// What the user can do to a grouping and its sheets
// (docs/proposals/board-sheets.md sections 2 and 3). Every change to a
// grouping goes through changeGroup, which writes only `groups`. Boards are
// written in three cases: saved for the first time before being grouped, a
// lock, and Delete sheet, the only one that removes cards.
import { bodyOf } from '../../schema/body';
import type { GroupDoc, Sheet } from '../../schema/types';
import {
  applyForm,
  moveSheet as moved,
  renameSheet as renamed,
  suggestSheetName,
  withoutSheet,
} from '../../groups/groups';
import { groupOf, shownGroups, store } from '../../store/store';
import { query } from '../../util/dom';
import { uid } from '../../util/id';
import { plural } from '../../util/text';
import { boardLocked, createBoard, deleteBoard, renderBoardUI } from '../boards/boards';
import { changeGroup } from '../persistence/groups';
import { flushNow, handleWriteError, setLocked, writeBoard } from '../persistence/persistence';
import { hideToast, savedStatus, showToast } from '../shell/shell';

// The grouping the toast showing offers to undo.
let made: { id: string; text: string } | null = null;

// The last lock asked for per sheet, so that a retry of an older one is dropped.
const lockAsked = new Map<string, boolean>();

/** Runs a change to an existing grouping. False, with a toast, when it could not be saved. */
async function change(id: string, next: (g: GroupDoc) => GroupDoc | null): Promise<boolean> {
  return attempt(() => changeGroup(id, (g) => (g ? next(g) : null)));
}

async function attempt(run: () => Promise<unknown>): Promise<boolean> {
  try {
    await run();
    return true;
  } catch {
    showToast('That couldn\u2019t be saved. Try again.', false);
    return false;
  }
}

/** Saves a board that was never saved, as a grouping lists only stored boards. Rejects if it can't. */
async function ensureSaved(id: string): Promise<void> {
  const b = store.boards.get(id);
  if (!b) throw new Error('No such board');
  if (!b.unsaved) return;
  if (id === store.currentId) {
    // flush() writes it: what is on screen differs from "nothing saved yet".
    store.dirty = true;
    await flushNow();
  } else await writeBoard(id, bodyOf(b.name, b.createdAt, b.data || {}));
  if (store.boards.get(id)?.unsaved) throw new Error('Not saved');
}

/** Groups boards that are in no grouping yet under `name`. */
export async function groupBoards(name: string, sheets: readonly Sheet[]): Promise<boolean> {
  const id = uid();
  // One may have been deleted or grouped elsewhere while the form was open.
  const free = (): Sheet[] => sheets.filter((s) => store.boards.has(s.id) && !groupOf(s.id));
  const ok = await attempt(async () => {
    for (const s of free()) await ensureSaved(s.id);
    await changeGroup(id, () => ({ name, createdAt: Date.now(), sheets: free() }));
  });
  const n = shownGroups().find((g) => g.id === id)?.sheets.length;
  if (!ok || !n) return ok;
  const text = `${plural(n, 'board is now a sheet', 'boards are now sheets')} of `;
  // The toast's Undo is now this one's, not an earlier tidy's.
  store.tidyUndo = null;
  made = { id, text: text + name };
  showToast(made.text, true);
  const b = document.createElement('b');
  b.textContent = name;
  query('#toast-text', HTMLElement).replaceChildren(text, b);
  return true;
}

/** The toast's Undo after grouping: removes the grouping again. */
export function undoGrouping(): void {
  const m = made;
  made = null;
  // #toast-undo is shared: act only while the toast showing is still this one.
  if (!m || query('#toast-text', HTMLElement).textContent !== m.text) return;
  hideToast();
  void ungroup(m.id);
}

/** Removes a grouping; its sheets are separate boards again. */
export function ungroup(id: string): Promise<boolean> {
  return change(id, () => null);
}

export function renameGroup(id: string, name: string): Promise<boolean> {
  return change(id, (g) => ({ ...g, name }));
}

// A locked sheet keeps its name (D3), also when it was locked while the name was typed.
function isLocked(id: string): boolean {
  const b = store.boards.get(id);
  return !!b && boardLocked(b);
}

export function renameSheet(group: string, id: string, name: string): Promise<boolean> {
  return change(group, (g) => (isLocked(id) ? g : renamed(g, id, name)));
}

/** Puts a sheet just before `before`, or last. */
export function moveSheet(group: string, id: string, before: string | null): Promise<boolean> {
  return change(group, (g) => moved(g, id, before));
}

/** Takes a sheet out: it is a separate board again. */
export function takeOut(group: string, id: string): Promise<boolean> {
  return change(group, (g) => withoutSheet(g, id));
}

const withSheet = (g: GroupDoc, sheet: Sheet): GroupDoc => ({
  ...withoutSheet(g, sheet.id),
  sheets: [...withoutSheet(g, sheet.id).sheets, sheet],
});

/** Adds a new empty sheet and opens it. Its board has the sheet's name (D6). */
export function addEmptySheet(group: string, name: string): Promise<boolean> {
  return attempt(async () => {
    const id = await createBoard(name);
    // The board first: stopped here, it is a separate board.
    await ensureSaved(id);
    await changeGroup(group, (g) => (g ? withSheet(g, { id, name }) : null));
  });
}

/** Makes a separate board a sheet of a grouping. */
export function bringIn(group: string, id: string): Promise<boolean> {
  return attempt(async () => {
    await ensureSaved(id);
    if (groupOf(id)) return;
    const name = store.boards.get(id)?.name ?? '';
    await changeGroup(group, (g) =>
      g ? withSheet(g, { id, name: suggestSheetName(name, g.name) }) : null,
    );
  });
}

/** Saves what the Manage sheets form holds. `shown`: the sheets it was opened with. */
export function saveSheets(
  group: string,
  name: string,
  sheets: readonly Sheet[],
  shown: readonly string[],
): Promise<boolean> {
  return attempt(async () => {
    for (const s of sheets)
      if (!shown.includes(s.id) && store.boards.has(s.id)) await ensureSaved(s.id);
    await changeGroup(group, (g) => {
      if (!g) return null;
      // A board deleted or grouped elsewhere while the form was open stays out.
      const mine = sheets
        .filter((s) => (groupOf(s.id)?.id ?? group) === group)
        .map((s) => (isLocked(s.id) && g.sheets.find((x) => x.id === s.id)) || s);
      return applyForm(g, name, mine, shown);
    });
  });
}

/** Deletes a sheet's board with its cards, then its place in the grouping. The next sheet opens if it was open. */
export async function deleteSheet(group: string, id: string): Promise<void> {
  // A delete that failed keeps the board, so it keeps its place too.
  if (await deleteBoard(id)) await takeOut(group, id);
}

/** Locks or unlocks one sheet; the others are left alone. */
export async function lockSheet(id: string, on: boolean): Promise<void> {
  lockAsked.set(id, on);
  if (id === store.currentId) return setLocked(on);
  const b = store.boards.get(id);
  if (!b || store.readOnly) return;
  try {
    await writeBoard(id, bodyOf(b.name, b.createdAt, b.data || {}, on));
    renderBoardUI();
    savedStatus();
  } catch (err) {
    handleWriteError(err, () => {
      if (lockAsked.get(id) === on) void lockSheet(id, on);
    });
  }
}
