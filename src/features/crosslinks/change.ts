// Making, changing and deleting links to other boards, with the message whose
// Undo takes it back: Ctrl+Z covers one board and never touches these links.
import type { CrosslinkDoc } from '../../schema/types';
import { store } from '../../store/store';
import { query } from '../../util/dom';
import { changeCrosslink } from '../persistence/crosslinks';
import { hideToast, showToast } from '../shell/shell';

type Change = (l: CrosslinkDoc | undefined) => CrosslinkDoc | null;

// The message last shown and what its Undo does.
let notice: { text: string; id: string; undo: Change } | null = null;

const failed = (): void =>
  showToast('The link couldn\u2019t be saved. Check the connection and try again.', false);

function offer(text: string, id: string, undo: Change): void {
  // The toast's Undo is now this notice's, not an earlier tidy's.
  store.tidyUndo = null;
  notice = { text, id, undo };
  showToast(text, true);
}

/** Changes a link that exists; one deleted meanwhile stays deleted. */
export function changeLink(id: string, change: (l: CrosslinkDoc) => CrosslinkDoc): void {
  changeCrosslink(id, (l) => (l ? change(l) : null)).catch(failed);
}

export function makeLink(id: string, doc: CrosslinkDoc, to: string): void {
  changeCrosslink(id, () => doc).then(() => offer('Linked to ' + to, id, () => null), failed);
}

export function deleteLink(id: string): void {
  let old: CrosslinkDoc | undefined;
  changeCrosslink(id, (l) => {
    old = l;
    return null;
  }).then(() => {
    const doc = old;
    if (doc) offer('Link deleted', id, (l) => l ?? doc);
  }, failed);
}

export function initChange(): void {
  query('#toast-undo', HTMLButtonElement).addEventListener('click', () => {
    const n = notice;
    notice = null;
    // #toast-undo is shared: act only while the toast showing is still this notice.
    if (!n || query('#toast-text', HTMLElement).textContent !== n.text) return;
    hideToast();
    changeCrosslink(n.id, n.undo).catch(failed);
  });
}
