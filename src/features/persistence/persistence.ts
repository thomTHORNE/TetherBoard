// Persistence: saving the open board (debounced, one write at a time, retried
// on failure), view-only mode, applying remote changes when the user is idle,
// and loading the board list from db or localStorage at boot
// (docs/architecture/modules.md section 5.2). The decisions without effects
// are in src/sync/sync.ts; every effect stays here in v1's order. No
// initPersistence(): this module registers nothing at load. The boot tail
// that calls startDb/startLocal stays with the boot code.
import type { CollectionReference, DB, DbError } from '../../types/claude';
import { BOARDS_COLLECTION, LAST_KEY, LOCAL_KEY, OLD_LOCAL_KEY } from '../../schema/keys';
import { clean } from '../../schema/clean';
import type { BoardDoc } from '../../schema/types';
import { metaOf, nameOf, remoteBody } from '../../schema/body';
import {
  classifyWriteError,
  entryFromDoc,
  mergeSnapshot,
  parseLocalStore,
  pickInitialBoard as pickBoard,
  remoteAction,
  retryDelay,
  skipSnapshot,
} from '../../sync/sync';
import { keepMarks } from '../../sync/contributed';
import { mergeBoards } from '../../sync/merge';
import {
  boardAfter,
  canEdit,
  cardById,
  currentBody,
  frameById,
  inboxHooks,
  lockedNow,
  store,
} from '../../store/store';
import { savedStatus, setStatus } from '../shell/shell';
import { syncAll } from '../canvas/canvas';
import { closeTagPop } from '../tags/tags';
import { setAnnotating } from '../pins/pins';
import { histCheckpoint, histRemote, histTouch, syncHistUI } from '../history/history-ui';
import { createBoard, openBoard, renderBoardUI } from '../boards/boards';
import { query } from '../../util/dom';
import { lsGet, lsSet } from '../../util/storage';
import { sleep } from '../../util/async';
import { stopLaneEditing } from '../lanes/lanes-ui';
import { noticeRemoved } from '../comments/removed';
import { renderComments } from '../comments/popover';
import { refreshCrosslinks } from '../crosslinks/crosslinks';
import { loadLocalCrosslinks, watchCrosslinks } from './crosslinks';
import { loadLocalGroups, watchGroups } from './groups';
import { paintLockWords } from '../lock/lock-ui';

interface PersistenceEls {
  app: HTMLElement;
  cardsLayer: HTMLElement;
  statusEl: HTMLElement;
}

// v1 looked these up once at load; the markup is static, so looking them up
// once on first use finds the same elements. The toolbar controls v1 looked
// up on every use, and so does this module.
let cached: PersistenceEls | null = null;

function els(): PersistenceEls {
  cached ??= {
    app: query('#app', HTMLElement),
    cardsLayer: query('#cards', HTMLElement),
    statusEl: query('#status', HTMLElement),
  };
  return cached;
}

/** Touches history, marks the board dirty and writes it 450 ms after the last change (no-op when view-only or no board is open). */
export function scheduleSave(): void {
  if (store.readOnly || !store.currentId) return;
  histTouch();
  store.dirty = true;
  clearTimeout(store.saveTimer ?? undefined);
  store.saveTimer = setTimeout(flush, 450);
  if (store.sync.mode !== 'connecting') setStatus('saving', 'Saving\u2026');
}

/** Stores the board body `json` under `id` (db or localStorage) and updates its board-list entry; rejects if the write fails. */
export async function writeBoard(id: string, json: string): Promise<void> {
  const body: unknown = JSON.parse(json);
  // Every caller passes bodyOf() output, so `body` is an object.
  if (store.sync.mode === 'db')
    await store.sync.db
      .collection(BOARDS_COLLECTION)
      .doc(id)
      .set(body as Record<string, unknown>);
  else {
    store.localStore.boards[id] = body;
    lsSet(LOCAL_KEY, JSON.stringify(store.localStore));
  }
  const b = store.boards.get(id);
  if (b) {
    b.data = body;
    b.name = nameOf(body);
    b.unsaved = false;
  }
}

/**
 * Writes the open board if its body changed since the last save. One write
 * runs at a time: a call during a write asks for one more write after it.
 */
export async function flush(): Promise<void> {
  if (store.sync.mode === 'connecting' || store.readOnly || !store.currentId) return;
  if (store.writing) {
    store.again = true;
    return;
  }
  const id = store.currentId,
    json = currentBody();
  if (json === store.lastSavedJson) {
    store.dirty = false;
    // What is saved is what is on screen, so every applied change is in it.
    inboxHooks.written(id, store.inbox.writes + 1);
    savedStatus();
    maybeApplyPending();
    return;
  }
  store.writing = true;
  const n = ++store.inbox.writes;
  store.inbox.sent = json;
  try {
    await writeBoard(id, json);
    inboxHooks.written(id, n);
    // An edit made during the write asked for another write (`again`), so the
    // board stays dirty until that one is done.
    if (id === store.currentId) {
      store.lastSavedJson = json;
      store.dirty = store.again;
    }
    savedStatus();
    renderBoardUI();
  } catch (err) {
    // v1-quirk: the retry timer is armed even when `again` starts another
    // flush in `finally` below, so repeated failures can stack retry timers
    // (bugs.md bug 17).
    handleWriteError(err, () => {
      if (store.dirty) flush();
    });
  } finally {
    store.writing = false;
    // The follow-up write comes first; a parked remote update waits for it.
    if (store.again) {
      store.again = false;
      flush();
    } else maybeApplyPending();
  }
}

/** Reacts to a failed write: view-only, too large, or a status message and `retry` after a delay. */
export function handleWriteError(err: unknown, retry: () => void): void {
  const action = classifyWriteError(err);
  if (action === 'read-only') setReadOnly(true);
  else if (action === 'too-large') setStatus('error', 'Board is too large to save');
  else {
    setStatus('error', 'Not saved, retrying');
    setTimeout(retry, retryDelay(Math.random()));
  }
}

/** Cancels the pending save, writes the open board now if it is dirty, and waits until no write is running. */
export async function flushNow(): Promise<void> {
  clearTimeout(store.saveTimer ?? undefined);
  if (store.dirty && !store.readOnly) await flush();
  while (store.writing) await sleep(40);
}

/** Turns view-only mode on or off: the open board's controls, create and clean controls, status. */
export function setReadOnly(on: boolean): void {
  store.readOnly = on;
  els().app.classList.toggle('readonly', on);
  query('#clean-images', HTMLButtonElement).hidden = on;
  if (on) inboxHooks.close();
  query('#board-new', HTMLFormElement).hidden = on;
  applyEditable();
  if (on) {
    setStatus('warn', 'View only');
    renderBoardUI();
  }
}

/**
 * Sets the open board's lock (only the user does, with the switch) and saves
 * it. Locking and unlocking add no undo step: `state` does not change.
 */
export function setLocked(on: boolean): void {
  if (store.readOnly || !store.currentId || lockedNow() === on) return;
  if (on) store.meta.lock = true;
  else delete store.meta.lock;
  applyEditable();
  renderBoardUI();
  scheduleSave();
  // A change still queued (the user was holding its card) is rejected now.
  inboxHooks.drain();
}

/**
 * Applies whether the open board may change (`canEdit()`: not view-only, not
 * locked) to its controls: the making buttons, card fields and checkboxes,
 * history buttons, lane editing, annotating and the tag popover.
 */
export function applyEditable(): void {
  const off = !canEdit();
  const locked = lockedNow() && !store.readOnly;
  els().app.classList.toggle('locked', locked);
  // The switch and its action list row (row 13B); view-only hides the switch.
  query('#mode', HTMLElement).hidden = !store.loaded;
  for (const [id, on] of [
    ['#mode-edit', !locked],
    ['#mode-read', locked],
  ] as const) {
    const el = query(id, HTMLElement);
    el.classList.toggle('on', on);
    if (on) el.setAttribute('aria-current', 'true');
    else el.removeAttribute('aria-current');
  }
  query('#lock-toggle', HTMLButtonElement).disabled = store.readOnly || !store.loaded;
  paintLockWords();
  if (!locked) query('#lock-note', HTMLElement).hidden = true;
  query('#new-card', HTMLButtonElement).disabled = off || !store.loaded;
  query('#tidy', HTMLButtonElement).disabled = off || !store.loaded;
  query('#duplicate', HTMLButtonElement).disabled = off || !store.loaded;
  query('#add-frame', HTMLButtonElement).disabled = off || !store.loaded;
  query('#add-lane', HTMLButtonElement).disabled = off || !store.loaded;
  if (off) stopLaneEditing();
  // v1-quirk: only readOnly and loaded are tested, not asset access, so the Image
  // button is enabled without it and choosing a file ends in a toast
  // (bugs.md bug 23; finishLoad does the same).
  query('#add-image', HTMLButtonElement).disabled = off || !store.loaded;
  query('#paste-image', HTMLButtonElement).disabled = off || !store.loaded;
  if (off) query('#paste-pop', HTMLElement).hidden = true;
  if (off && store.annotating) setAnnotating(null);
  syncHistUI();
  query('#empty-new', HTMLButtonElement).hidden = off;
  const { cardsLayer } = els();
  cardsLayer.querySelectorAll('textarea').forEach((t) => {
    t.readOnly = off;
  });
  // Each card's `.check` and description checklist box `.md-task` is a button
  // (cards' markup); the type argument only informs the checker, as v1 set
  // `disabled` on whatever matched.
  cardsLayer.querySelectorAll<HTMLButtonElement>('.check, .md-task').forEach((b) => {
    b.disabled = off;
  });
  // Frame titles drawn before a lock arrived.
  document.querySelectorAll<HTMLInputElement>('#frames .frame-title').forEach((t) => {
    t.readOnly = off;
  });
  if (off) closeTagPop(true);
  renderComments();
  refreshCrosslinks();
}

/**
 * Whether the user is in the middle of something a remote update must not
 * be applied under: a drag, resize, pin drag or connect, the tag popover, or focus in
 * the card layer or the link label input.
 */
export function interacting(): boolean {
  // v1-quirk: focus on a frame title (outside #cards) does not count, so a
  // remote update can replace a title being typed (bugs.md bug 5).
  return !!(
    store.dragCardId ||
    store.frameDragId ||
    store.resizingId ||
    store.pinDrag ||
    store.connecting ||
    store.editingTag ||
    (document.activeElement &&
      (els().cardsLayer.contains(document.activeElement) ||
        document.activeElement.id === 'link-label-input'))
  );
}

/** Merges a parked remote body into the open board if nothing local is unsaved or in progress. */
export function maybeApplyPending(): void {
  inboxHooks.drain();
  const parked = store.pendingRemote;
  if (!parked || store.dirty || store.writing || interacting()) return;
  store.pendingRemote = null;
  // Three ways, this tab winning conflicts: typing done while the body was
  // parked, and changes saved since, stay with the remote edits.
  const merged = mergeBoards(parked.base, { ...store.meta, ...store.state }, parked.body, 'local');
  // Nothing new: the screen is what was parked last (the page's own write
  // coming back, say), so the store holds it: no undo step and no save.
  const shown = currentBody();
  if (remoteBody(merged) === shown && remoteBody(parked.last) === shown) return;
  histCheckpoint();
  const before = store.state.cards;
  store.state = clean(merged);
  store.meta = metaOf(merged);
  // Nothing to save when no write started since parking and the merge gave the
  // remote body back; otherwise the store lacks something the merge kept.
  // On a locked board, marks put back are no reason to write either; they go
  // out with the save that unlocks it (as in applyRemote).
  // Only then: cleaning a body twice can change its text (bugs.md bug 8).
  let last = parked.last;
  if (!canEdit()) {
    const doc = docOf(last);
    last = { ...doc, cards: keepMarks(doc.cards, store.state.cards) };
  }
  const nothingNew = store.inbox.writes === parked.writes && currentBody() === remoteBody(last);
  if (nothingNew) store.lastSavedJson = remoteBody(parked.last);
  const reapplied = settle();
  noticeRemoved(before);
  if (reapplied || !nothingNew) scheduleSave();
}

/**
 * Replaces the open board with a remote body (the board is saved, so replacing
 * and merging agree). The local state is checkpointed first and the
 * pre-remote snapshot pushed after, so undo can revert it.
 */
export function applyRemote(data: unknown): void {
  histCheckpoint();
  const shown = store.state.cards;
  store.state = clean(data);
  store.meta = metaOf(data);
  // What the store holds: taken before lost marks are put back, so they are saved.
  store.lastSavedJson = currentBody();
  const cards = keepMarks(store.state.cards, shown);
  const restored = cards !== store.state.cards;
  store.state.cards = cards;
  const reapplied = settle();
  noticeRemoved(shown);
  // A locked board is not written; the marks go out with the save that unlocks it.
  if (reapplied || (restored && canEdit())) scheduleSave();
}

// What both ways of applying a remote body end with. Returns whether
// unacknowledged changes were applied again, which need a save.
function settle(): boolean {
  // Changes applied but not yet acknowledged go on top again, so a late remote body does not undo them.
  const reapplied = inboxHooks.reapply();
  // v1-quirk: only `selected` is checked against the new board; `multi`,
  // `hoverCard` and `hoverLink` can keep ids that no longer exist
  // (bugs.md bug 13).
  const sel = store.selected;
  if (
    sel &&
    !(sel.type === 'card'
      ? cardById(sel.id)
      : sel.type === 'frame'
        ? frameById(sel.id)
        : store.state.links.find((l) => l.id === sel.id))
  )
    store.selected = null;
  syncAll();
  // A remote body can lock or unlock the board.
  applyEditable();
  histRemote();
  renderBoardUI();
  return reapplied;
}

// A remote body as a document, the way a save would write it.
function docOf(d: unknown): BoardDoc {
  return { ...metaOf(d), ...clean(d) };
}

// Parks a remote body. The first is merged against what was last saved; a
// later one is folded into it, winning conflicts, so a parked edit survives
// the page's own confirmed write coming back as a snapshot.
function park(d: unknown): void {
  const prev = store.pendingRemote;
  const body = docOf(d);
  store.pendingRemote = {
    base: prev
      ? prev.base
      : store.lastSavedJson
        ? (JSON.parse(store.lastSavedJson) as BoardDoc)
        : null,
    body: prev ? mergeBoards(prev.base, body, prev.body, 'local') : body,
    last: d,
    // A write in flight may land after `d` and overwrite it, so it counts as
    // a write started since.
    writes: store.inbox.writes - (store.writing ? 1 : 0),
  };
}

// Reads tether-last-board even when the hash decides; the read has no effect.
function pickInitialBoard(): string | null {
  return pickBoard(location.hash, lsGet(LAST_KEY), store.boards);
}

/** Marks the app loaded, enables the toolbar and opens the first board (or a new, unsaved one). */
export async function finishLoad(): Promise<void> {
  store.loaded = true;
  query('#new-card', HTMLButtonElement).disabled = store.readOnly;
  query('#tidy', HTMLButtonElement).disabled = store.readOnly;
  query('#duplicate', HTMLButtonElement).disabled = store.readOnly;
  query('#add-frame', HTMLButtonElement).disabled = store.readOnly;
  query('#add-lane', HTMLButtonElement).disabled = store.readOnly;
  // v1-quirk: enabled whenever the board is editable, with or without asset
  // access (bugs.md bug 23; see setReadOnly).
  query('#add-image', HTMLButtonElement).disabled = store.readOnly;
  query('#paste-image', HTMLButtonElement).disabled = store.readOnly;
  syncHistUI();
  const id = pickInitialBoard();
  if (id) await openBoard(id);
  else await createBoard('My first board', true);
  if (!store.readOnly) savedStatus();
}

/** Runs on localStorage: reads the saved boards (or migrates the old single board) and loads. */
export function startLocal(): void {
  store.sync = { mode: 'local' };
  const parsed = parseLocalStore(lsGet(LOCAL_KEY), lsGet(OLD_LOCAL_KEY));
  store.localStore = parsed;
  loadLocalGroups();
  loadLocalCrosslinks();
  // v1-quirk: `{"boards": null}` passes parseLocalStore and throws here, after
  // `sync` and `localStore` are set and before finishLoad (bug 9). The list is
  // filled one entry at a time (not from entriesFromLocal) so that a body whose
  // name or createdAt throws leaves the entries before it listed, as in v1.
  Object.keys(parsed.boards).forEach((id) => {
    store.boards.set(id, entryFromDoc(id, parsed.boards[id]));
  });
  store.boardsConfirmed = true;
  // Not awaited, as in v1 (v1-map section 7, T16).
  finishLoad();
}

/**
 * Runs on the db: subscribes to the boards collection, loads on the first
 * usable snapshot, then keeps the list and the open board in step with it.
 */
export function startDb(database: DB): void {
  store.sync = { mode: 'db', db: database };
  setStatus('saving', 'Loading boards\u2026');
  let reached = false;
  const timer = setTimeout(() => {
    if (!reached)
      setStatus('warn', store.loaded ? 'May be out of date' : 'Can\u2019t reach saved boards yet');
  }, 10000);
  let col: CollectionReference;
  try {
    col = store.sync.db.collection(BOARDS_COLLECTION);
  } catch {
    // v1-quirk: the 10 s timer is not cleared here, so when collection()
    // throws, local mode shows "May be out of date" 10 s after boot.
    startLocal();
    return;
  }
  col.onSnapshot(
    (snap) => {
      if (!snap.metadata.fromCache && !reached) {
        reached = true;
        clearTimeout(timer);
      }
      if (skipSnapshot(store.loaded, snap.metadata.fromCache, snap.empty)) return;
      // A throw while building the list (a createdAt unary plus rejects) leaves `boards` as it was.
      const next = mergeSnapshot(
        store.boards,
        snap.docs.map((d) => ({ id: d.id, data: d.data() })),
      );
      const hadCurrent = !!(store.currentId && store.boards.has(store.currentId));
      store.boards = next;
      if (!snap.metadata.fromCache) store.boardsConfirmed = true;
      if (!store.loaded) {
        finishLoad();
        return;
      }
      // The status's data-kind is read from the element, as v1 did: a warn
      // left by the 10 s timer is cleared once the store is reached.
      if (reached && els().statusEl.dataset.kind === 'warn' && !store.readOnly) savedStatus();
      // `busy` is read before remoteAction compares bodies, where v1 read it after;
      // only pure code runs in between, so the value is the same.
      const action = remoteAction({
        currentId: store.currentId,
        hadCurrent,
        boards: store.boards,
        hasPendingWrites: snap.metadata.hasPendingWrites,
        lastSavedJson: store.lastSavedJson,
        busy: !!(store.dirty || store.writing || interacting()),
      });
      if (action.kind === 'reopen') {
        const first = boardAfter(store.currentId);
        store.currentId = null;
        if (first) openBoard(first.id);
        else createBoard('Untitled board', true);
        return;
      }
      if (action.kind === 'defer') park(action.data);
      else if (action.kind === 'apply') {
        // The newer body supersedes one still parked.
        store.pendingRemote = null;
        applyRemote(action.data);
      }
      renderBoardUI();
    },
    (err: unknown) => {
      clearTimeout(timer);
      store.boardsConfirmed = false;
      // Before load, fall back to local first; a permission error then also
      // makes the local boards view-only.
      if (!store.loaded) startLocal();
      // v1 read `err && err.code`; a truthy primitive has no `code` either.
      const code =
        err !== null && typeof err === 'object' ? (err as Partial<DbError>).code : undefined;
      if (code === 'revoked' || code === 'not_granted') setReadOnly(true);
      else {
        setStatus('error', 'Live sync stopped, reload to reconnect');
        // The list just lost what changes a grouping.
        renderBoardUI();
      }
    },
  );
  watchGroups(database);
  watchCrosslinks(database);
}
