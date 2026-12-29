// The change inbox in the app (docs/specs/changes.md section 4): listens to
// boards/<id>/changes, applies each change on top of the open board once the
// user is not holding what it touches, and marks the document applied only
// after a board write that came after it. The rules for a change are in
// src/changes/changes.ts; persistence and boards reach this module through
// `inboxHooks` in the store, registered by initChanges at boot.
import {
  ACK_DELETE_MS,
  REJECT_KEEP_MS,
  appliedBody,
  applyChange,
  changeState,
  changesPath,
  orderChanges,
  parseChange,
  rejectedBody,
  targetsOf,
} from '../../changes/changes';
import type { Change, ChangeError, Targets } from '../../changes/changes';
import type { Board, BoardMeta } from '../../schema/types';
import type { DocumentReference, QuerySnapshot } from '../../types/claude';
import { currentBody, inboxHooks, lockedNow, store } from '../../store/store';
import type { InboxEntry } from '../../store/store';
import { syncAll } from '../canvas/canvas';
import { histCheckpoint, histRemote } from '../history/history-ui';
import { renderBoardUI } from '../boards/boards';
import { scheduleSave } from '../persistence/persistence';
import { showToast } from '../shell/shell';

const isoNow = (): string => new Date().toISOString();

/** Queues a write to the entry's document behind the earlier ones; a failure is ignored (the next open handles it). */
function write(e: InboxEntry, job: (doc: DocumentReference) => Promise<void>): void {
  e.chain = e.chain.then(() => job(e.col.doc(e.id))).catch(() => {});
}

const del = (e: InboxEntry): void => write(e, (d) => d.delete());

function reject(e: InboxEntry, error: ChangeError): void {
  e.state = 'rejected';
  write(e, (d) => d.set(rejectedBody(e.raw, error, isoNow())));
}

/** Marks the document applied, and deletes it ACK_DELETE_MS later so the agent can read the outcome. */
function ack(e: InboxEntry): void {
  if (e.acked) return;
  e.acked = true;
  write(e, (d) => d.set(appliedBody(e.raw, isoNow())));
  setTimeout(() => del(e), ACK_DELETE_MS);
}

function stop(): void {
  const ib = store.inbox;
  ib.unsub?.();
  ib.unsub = null;
  ib.boardId = null;
  ib.entries = new Map();
  ib.docs = new Set();
}

/** Listens to the open board's changes, if this viewer may apply them. */
function open(): void {
  stop();
  const id = store.currentId;
  if (!id || store.sync.mode !== 'db' || store.readOnly || store.boards.get(id)?.unsaved) return;
  const ib = store.inbox;
  ib.boardId = id;
  try {
    const col = store.sync.db.collection(changesPath(id));
    ib.unsub = col.onSnapshot(
      (snap) => onSnapshot(id, col, snap),
      () => ib.boardId === id && stop(),
    );
  } catch {
    stop();
  }
}

function onSnapshot(boardId: string, col: InboxEntry['col'], snap: QuerySnapshot): void {
  const ib = store.inbox;
  if (ib.boardId !== boardId) return;
  const now = Date.now();
  ib.docs = new Set(snap.docs.map((d) => d.id));
  // A change an agent withdrew before it was applied.
  ib.entries.forEach((e, id) => e.state === 'queued' && !ib.docs.has(id) && ib.entries.delete(id));
  for (const d of snap.docs) {
    const raw = d.data();
    if (!raw || ib.entries.has(d.id)) continue;
    const e: InboxEntry = {
      id: d.id,
      boardId,
      col,
      raw,
      change: null,
      state: 'queued',
      mark: -1,
      acked: false,
      chain: Promise.resolve(),
    };
    const state = changeState(raw);
    if (state === 'pending') {
      const r = parseChange(d.id, raw);
      ib.entries.set(d.id, e);
      if (r.ok) e.change = r.change;
      else reject(e, r.error);
    } else {
      // Outcomes the app wrote earlier: tidy them up once they are old enough.
      const at = Date.parse(String(state === 'applied' ? raw.appliedAt : raw.rejectedAt));
      if (now - at > (state === 'applied' ? ACK_DELETE_MS : REJECT_KEEP_MS)) {
        e.state = 'done';
        ib.entries.set(d.id, e);
        del(e);
      }
    }
  }
  drain();
}

const meets = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean =>
  [...a].some((id) => b.has(id));

/** What the user is holding right now, as the ids a change must not touch. */
function held(): Targets {
  const t: Targets = { cards: new Set(), links: new Set(), frames: new Set(), lanes: new Set() };
  const { dragCardId, resizingId, editingTag, connecting, labelEdit, frameDragId } = store;
  if (dragCardId) {
    t.cards.add(dragCardId);
    if (store.multi.size > 1 && store.multi.has(dragCardId))
      store.multi.forEach((id) => t.cards.add(id));
  }
  if (resizingId) t.cards.add(resizingId);
  if (editingTag) t.cards.add(editingTag.cardId);
  if (store.pinDrag && store.annotating) t.cards.add(store.annotating);
  if (connecting) t.cards.add(connecting.from);
  if (labelEdit) t.links.add(labelEdit);
  if (frameDragId) t.frames.add(frameDragId);
  const a = document.activeElement;
  const card = a?.matches('textarea, input') ? a.closest<HTMLElement>('.card') : null;
  if (card?.dataset.id) t.cards.add(card.dataset.id);
  const frame = a?.matches('.frame-title') ? a.closest<HTMLElement>('.frame') : null;
  if (frame?.dataset.id) t.frames.add(frame.dataset.id);
  return t;
}

/** The parsed entries in `state`, in the order their changes apply. */
function inOrder(pick: (e: InboxEntry) => boolean): (InboxEntry & { change: Change })[] {
  const es = [...store.inbox.entries.values()].filter(
    (e): e is InboxEntry & { change: Change } => !!e.change && pick(e),
  );
  return orderChanges(es.map((e) => ({ id: e.id, at: e.change.at, e }))).map((x) => x.e);
}

/**
 * Applies the queued changes in order, except those that touch what is held or
 * what an earlier waiting change touches. On a locked board every queued
 * change is rejected with `locked`: only the user unlocks, and Claude sends it again.
 */
function drain(): void {
  const ib = store.inbox;
  if (!ib.boardId || ib.boardId !== store.currentId || store.readOnly) return;
  if (lockedNow()) {
    inOrder((e) => e.state === 'queued').forEach((e) => reject(e, { op: -1, reason: 'locked' }));
    return;
  }
  // A gesture keeps the objects it took at pointerdown; applying would drop the rest of it.
  const { dragCardId, frameDragId, resizingId, pinDrag, connecting } = store;
  if (ib.down || dragCardId || frameDragId || resizingId || pinDrag || connecting) return;
  const queued = inOrder((e) => e.state === 'queued');
  if (!queued.length) return;
  const block = held();
  for (const e of queued) {
    const t = targetsOf(e.change);
    const wait =
      meets(t.cards, block.cards) ||
      meets(t.links, block.links) ||
      meets(t.frames, block.frames) ||
      meets(t.lanes, block.lanes);
    if (wait) {
      (['cards', 'links', 'frames', 'lanes'] as const).forEach((k) =>
        t[k].forEach((id) => block[k].add(id)),
      );
    } else applyOne(e);
  }
}

/** Drops ids that no longer exist from what is selected or hovered. */
function prune(): void {
  const { cards, links, frames, lanes } = store.state;
  const has = (l: readonly { id: string }[], id: string): boolean => l.some((x) => x.id === id);
  const sel = store.selected;
  if (sel && !has(sel.type === 'card' ? cards : sel.type === 'frame' ? frames : links, sel.id))
    store.selected = null;
  store.multi.forEach((id) => has(cards, id) || store.multi.delete(id));
  if (store.hoverCard && !has(cards, store.hoverCard)) store.hoverCard = null;
  if (store.hoverLink && !has(links, store.hoverLink)) store.hoverLink = null;
  if (store.selectedLane && !has(lanes ?? [], store.selectedLane)) store.selectedLane = null;
}

function applyOne(e: InboxEntry & { change: Change }): void {
  const { change } = e;
  const r = applyChange(store.state, store.meta, change);
  if (!r.ok) return reject(e, r.error);
  e.state = 'applied';
  e.mark = store.inbox.writes;
  if (r.noop) {
    // Nothing to save: acknowledge now, or let the write in flight do it if it carries
    // the whole board; else the follow-up write (the edit's timer or `again`) does.
    if (!store.dirty && !store.writing) ack(e);
    else if (store.writing && currentBody() === store.inbox.sent) e.mark = store.inbox.writes - 1;
    return;
  }
  replaceBoard(r.board, r.meta);
  if (change.note) showToast('Contributed: ' + change.note, false);
}

/**
 * Puts what a change gave in place of the open board, as one undo step, and
 * saves it: for the inbox and for an imported change file. False when it left
 * no step to undo (only comments or the name differ, or drawing undid it).
 */
export function replaceBoard(board: Board, meta: BoardMeta): boolean {
  histCheckpoint();
  const before = store.history.snap;
  store.state = board;
  store.meta = meta;
  prune();
  syncAll();
  renderBoardUI();
  histRemote();
  scheduleSave();
  return store.history.undo.at(-1) === before;
}

/** After a remote body replaced the board: puts the unacknowledged changes on top again. */
function reapply(): boolean {
  // The remote body locked the board: a change not saved yet is not kept, and says so.
  if (lockedNow()) {
    inOrder((x) => x.state === 'applied' && !x.acked).forEach((e) =>
      reject(e, { op: -1, reason: 'locked' }),
    );
    return false;
  }
  for (const e of inOrder((x) => x.state === 'applied' && !x.acked)) {
    const r = applyChange(store.state, store.meta, e.change);
    if (!r.ok) e.state = 'done';
    else if (!r.noop) {
      store.state = r.board;
      store.meta = r.meta;
    }
  }
  // A save follows while any remain, so its no-diff path acknowledges them.
  return inOrder((x) => x.state === 'applied' && !x.acked).length > 0;
}

/** A board write numbered `n` resolved: every change applied before it started is saved. */
function written(boardId: string, n: number): void {
  store.inbox.entries.forEach((e) => {
    if (e.boardId === boardId && e.state === 'applied' && !e.acked && e.mark < n) ack(e);
  });
}

/** The open board was deleted: its change documents go too (best effort). */
function removed(): void {
  const ib = store.inbox;
  const { boardId } = ib;
  if (!boardId || store.sync.mode !== 'db') return;
  const col = store.sync.db.collection(changesPath(boardId));
  ib.docs.forEach((id) => {
    try {
      col
        .doc(id)
        .delete()
        .catch(() => {});
    } catch {
      /* best effort */
    }
  });
}

export function initChanges(): void {
  const ib = store.inbox;
  window.addEventListener('pointerdown', () => (ib.down = true), true);
  const up = (): void => {
    ib.down = false;
    // After the gesture's own handlers have run.
    setTimeout(drain, 0);
  };
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
  Object.assign(inboxHooks, { open, close: stop, drain, reapply, written, removed });
}
