// Importing a change file into one board (docs/specs/change-files.md section 3):
// the review that takes the boards list's place in the panel, Apply, and the
// toast's Undo after it. The rules for a file are in src/changes/.
import { parseChangeFile } from '../../changes/change-file';
import { lockedNow, store } from '../../store/store';
import { copyText } from '../../util/clipboard';
import { query } from '../../util/dom';
import { isRecord } from '../../util/guards';
import { plural } from '../../util/text';
import {
  closeBoardPanel,
  openBoard,
  openBoardPanel,
  placeBoardPanel,
  renderBoardUI,
} from '../boards/boards';
import { replaceBoard } from '../changes/changes';
import { histCheckpoint, undo } from '../history/history-ui';
import { hideToast, showToast } from '../shell/shell';
import { closePopup } from '../sheets/popup';
import { hideTip } from '../sheets/rows';
import { drawScreen } from './draw';
import { buildScreen } from './screen';
import type { Built, Import, Screen } from './screen';

const CHANGED_LOOKING = 'The board changed while you were looking. Check again.';
const CHANGED_SINCE = 'The board changed since. Undo with Ctrl+Z.';

// The file under review and the screen it shows.
let review: { file: Import; shown: Screen } | null = null;

export function reviewOpen(): boolean {
  return review !== null;
}

/** Drops the file; the boards list is back in the panel. */
export function closeReview(): void {
  if (!review) return;
  review = null;
  const root = query('#change-review', HTMLElement);
  root.hidden = true;
  root.replaceChildren();
  delete root.dataset.state;
  delete query('#board-panel', HTMLElement).dataset.form;
  query('#board-title', HTMLElement).textContent = 'Boards';
  query('#board-count', HTMLElement).textContent = '';
}

/** Shows what `file` comes to on the boards as they are now. */
function show(file: Import, built: Built = buildScreen(file), changed = ''): void {
  const { screen } = built;
  review = { file, shown: screen };
  query('#board-panel', HTMLElement).dataset.form = 'changes';
  query('#board-title', HTMLElement).textContent = screen.title;
  query('#board-count', HTMLElement).textContent = screen.count;
  const root = query('#change-review', HTMLElement);
  root.hidden = false;
  drawScreen(root, screen, changed, {
    cancel: () => {
      closeReview();
      renderBoardUI();
      placeBoardPanel();
    },
    ok: (button) => {
      if (screen.ok?.act === 'apply') apply();
      else if (screen.ok?.act === 'open') void open(file, screen.target, button);
      else
        copyText(screen.report, (ok) => {
          button.textContent = ok ? 'Copied' : 'Couldn’t copy';
          button.focus({ preventScroll: true });
        });
    },
  });
  placeBoardPanel();
}

/** Takes over an import whose file is a change file: nothing changes before Apply. */
export function openChangeFile(parsed: unknown): void {
  openBoardPanel();
  if (query('#board-panel', HTMLElement).hidden) return;
  closePopup('sheet-sub');
  hideTip();
  show({
    parsed: parseChangeFile(parsed, Date.now()),
    ops: isRecord(parsed) ? parsed.ops : undefined,
  });
}

async function open(file: Import, id: string, button: HTMLButtonElement): Promise<void> {
  button.disabled = true;
  await openBoard(id);
  // The panel may have been closed, or another file chosen, meanwhile.
  if (review?.file === file) show(file);
}

function apply(): void {
  if (!review) return;
  // Another tab's permission can end while the preview shows.
  if (store.readOnly) return closeBoardPanel();
  const { file, shown } = review;
  const now = buildScreen(file);
  if (!now.result || JSON.stringify(now.screen) !== JSON.stringify(shown))
    return show(file, now, CHANGED_LOOKING);
  const { board, meta, count, undoable } = now.result;
  closeBoardPanel();
  const step = replaceBoard(board, meta);
  offer('Applied ' + plural(count, 'change', 'changes'), undoable && step);
}

/** The board as the toast's Undo must still find it. */
const mark = () => ({
  boardId: store.currentId,
  snap: store.history.snap,
  depth: store.history.undo.length,
  top: store.history.undo.at(-1),
  name: store.meta.name,
  lock: lockedNow(),
});

// What the toast showing offers to undo.
let offered: { text: string; at: ReturnType<typeof mark> } | null = null;

function offer(text: string, undoable: boolean): void {
  // The toast's Undo is now this one's, not an earlier tidy's.
  store.tidyUndo = null;
  offered = undoable ? { text, at: mark() } : null;
  showToast(text, undoable);
}

function undoImport(): void {
  const o = offered;
  offered = null;
  // #toast-undo is shared: act only while the toast showing is still this one.
  if (!o || o.at.boardId !== store.currentId) return;
  if (query('#toast-text', HTMLElement).textContent !== o.text) return;
  // An edit still waiting for its checkpoint counts as a change since.
  histCheckpoint();
  const now = mark();
  const same = (Object.keys(now) as (keyof typeof now)[]).every((k) => now[k] === o.at[k]);
  if (!same) return showToast(CHANGED_SINCE, false);
  hideToast();
  undo();
}

export function initChangeFile(): void {
  query('#toast-undo', HTMLButtonElement).addEventListener('click', undoImport);
}
