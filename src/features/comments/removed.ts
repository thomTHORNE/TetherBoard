// The "comments removed" notice (docs/specs/comments.md section 6): an agent or
// an older tab can write the whole board without its comments, and Ctrl+Z does
// not bring comments back, so the toast's Undo does.
import { lostComments, restoreComments } from '../../comments/comments';
import type { LostComments } from '../../comments/comments';
import type { Card } from '../../schema/types';
import { canEdit, store } from '../../store/store';
import { query } from '../../util/dom';
import { plural } from '../../util/text';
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
  const text = plural(n, 'comment', 'comments') + ' removed';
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
  scheduleSave();
  // At once, so deleting the card next can't undo past the restored comments.
  histCheckpoint();
}

export function initComments(): void {
  query('#toast-undo', HTMLButtonElement).addEventListener('click', restore);
}
