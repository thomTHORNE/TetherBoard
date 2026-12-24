// The toast that puts comments back (docs/specs/comments.md section 6). Ctrl+Z
// never touches comments, so deleting one has its own Undo here, and so does a
// whole board written without them by an agent or an older tab.
import { lostComments, restoreComments } from '../../comments/comments';
import type { LostComments } from '../../comments/comments';
import type { Card } from '../../schema/types';
import { canEdit, store } from '../../store/store';
import { query } from '../../util/dom';
import { plural } from '../../util/text';
import { syncAll } from '../canvas/canvas';
import { histCheckpoint } from '../history/history-ui';
import { scheduleSave } from '../persistence/persistence';
import { hideToast, showToast } from '../shell/shell';

// The notice last shown: what its Undo puts back, and on which board.
let notice: { lost: LostComments[]; boardId: string | null; text: string } | null = null;

/** After a remote body was applied: offers to put back the comments `before` had. */
export function noticeRemoved(before: readonly Card[]): void {
  // On a locked or view-only board nothing could be put back.
  if (!canEdit()) return;
  const lost = lostComments(before, store.state.cards);
  if (!lost.length) return;
  const n = lost.reduce((sum, l) => sum + l.comments.length, 0);
  offer(lost, plural(n, 'comment', 'comments') + ' removed');
}

/** After the user deleted a comment of `before`, the card as it was. */
export function noticeDeleted(before: Card): void {
  offer(lostComments([before], store.state.cards), 'Comment deleted');
}

function offer(lost: LostComments[], text: string): void {
  // The toast's Undo is now this notice's, not an earlier tidy's.
  store.tidyUndo = null;
  notice = { lost, boardId: store.currentId, text };
  showToast(text, true);
}

function restore(): void {
  const d = notice;
  notice = null;
  // #toast-undo is shared: act only while the toast showing is still this notice.
  if (!d || d.boardId !== store.currentId || !canEdit()) return;
  if (query('#toast-text', HTMLElement).textContent !== d.text) return;
  restoreComments(store.state.cards, d.lost);
  hideToast();
  syncAll();
  scheduleSave();
  // At once, so deleting the card next can't undo past the restored comments.
  histCheckpoint();
}

export function initRemoved(): void {
  query('#toast-undo', HTMLButtonElement).addEventListener('click', restore);
}
