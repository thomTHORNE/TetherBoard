import { CARD_W } from '../schema/constants';
import { LAST_KEY, LOCAL_KEY, OLD_LOCAL_KEY } from '../schema/keys';
import { clean } from '../schema/clean';
import { nameOf } from '../schema/body';
import { classifyWriteError, entryFromDoc, mergeSnapshot, parseLocalStore, pickInitialBoard as pickBoard, remoteAction, retryDelay, skipSnapshot } from '../sync/sync';
import { cardById, currentBody, frameById, sortedBoards, store } from '../store/store';
import { savedStatus, setStatus } from '../features/shell/shell';
import { initFilter, renderFilter } from '../features/filter/filter-ui';
import { setupDesktop } from '../features/desktop/desktop';
import { applyView, initCanvas, initZoomControls, syncAll } from '../features/canvas/canvas';
import { closeTagPop, closeTagPopOnOutsidePress, initTags, placePop } from '../features/tags/tags';
import { paintMulti, setMulti, setSelected } from '../features/selection/selection';
import { histCheckpoint, histRemote, histTouch, initHistory, redo, syncHistUI, undo } from '../features/history/history-ui';
import { initCleanImages, initImages } from '../features/images/images';
import { initIo } from '../features/io/io';
import { initTidy } from '../features/tidy/tidy-ui';
import { deleteLink, initLinks } from '../features/links/links';
import { addFrame, deleteFrame, initFrames } from '../features/frames/frames';
import { deletePin, setAnnotating } from '../features/pins/pins';
import { addCardAtCenter, deleteCard, initCards } from '../features/cards/cards';
import { closeBoardPanel, createBoard, initBoards, openBoard, placeBoardPanel, renderBoardUI } from '../features/boards/boards';
import { bindLegacy } from './bridge';
import { lsGet, lsSet } from '../util/storage';
import { sleep } from '../util/async';

(() => {
  const $ = (s) => document.querySelector(s);
  const viewport = $('#viewport'), cardsLayer = $('#cards');
  const statusEl = $('#status'), app = $('#app');
  const boardBtn = $('#board-btn'), boardPanel = $('#board-panel');

  /* ---------- status + save ---------- */
  function scheduleSave() {
    if (store.readOnly || !store.currentId) return;
    histTouch();
    store.dirty = true;
    clearTimeout(store.saveTimer);
    store.saveTimer = setTimeout(flush, 450);
    if (store.sync.mode !== 'connecting') setStatus('saving', 'Saving…');
  }
  async function writeBoard(id, json) {
    const body = JSON.parse(json);
    if (store.sync.mode === 'db') await store.sync.db.collection('boards').doc(id).set(body);
    else { store.localStore.boards[id] = body; lsSet(LOCAL_KEY, JSON.stringify(store.localStore)); }
    const b = store.boards.get(id);
    if (b) { b.data = body; b.name = nameOf(body); b.unsaved = false; }
  }
  async function flush() {
    if (store.sync.mode === 'connecting' || store.readOnly || !store.currentId) return;
    if (store.writing) { store.again = true; return; }
    const id = store.currentId, json = currentBody();
    if (json === store.lastSavedJson) { store.dirty = false; savedStatus(); maybeApplyPending(); return; }
    store.writing = true;
    try {
      await writeBoard(id, json);
      if (id === store.currentId) { store.lastSavedJson = json; store.dirty = store.again; }
      savedStatus();
      renderBoardUI();
    } catch (err) { handleWriteError(err, () => { if (store.dirty) flush(); }); }
    finally {
      store.writing = false;
      if (store.again) { store.again = false; flush(); } else maybeApplyPending();
    }
  }
  function handleWriteError(err, retry) {
    const action = classifyWriteError(err);
    if (action === 'read-only') setReadOnly(true);
    else if (action === 'too-large') setStatus('error', 'Board is too large to save');
    else { setStatus('error', 'Not saved, retrying'); setTimeout(retry, retryDelay(Math.random())); }
  }
  async function flushNow() {
    clearTimeout(store.saveTimer);
    if (store.dirty && !store.readOnly) await flush();
    while (store.writing) await sleep(40);
  }
  function setReadOnly(on) {
    store.readOnly = on;
    app.classList.toggle('readonly', on);
    $('#new-card').disabled = on || !store.loaded;
    $('#tidy').disabled = on || !store.loaded;
    $('#add-frame').disabled = on || !store.loaded;
    $('#add-image').disabled = on || !store.loaded;
    $('#clean-images').hidden = on;
    if (on && store.annotating) setAnnotating(null);
    syncHistUI();
    $('#empty-new').hidden = on;
    $('#board-new').hidden = on;
    cardsLayer.querySelectorAll('textarea').forEach(t => { t.readOnly = on; });
    cardsLayer.querySelectorAll('.check').forEach(b => { b.disabled = on; });
    if (on) { closeTagPop(true); setStatus('warn', 'View only'); renderBoardUI(); }
  }
  const interacting = () => !!(store.dragCardId || store.frameDragId || store.resizingId || store.pinDrag || store.connecting || store.editingTag || (document.activeElement && (cardsLayer.contains(document.activeElement) || document.activeElement.id === 'link-label-input')));
  function maybeApplyPending() {
    if (!store.pendingRemote || store.dirty || store.writing || interacting()) return;
    const data = store.pendingRemote; store.pendingRemote = null;
    applyRemote(data);
  }
  function applyRemote(data) {
    histCheckpoint();
    store.state = clean(data);
    store.meta = { name: nameOf(data), createdAt: +data.createdAt || 0 };
    store.lastSavedJson = currentBody();
    if (store.selected && !(store.selected.type === 'card' ? cardById(store.selected.id) : store.selected.type === 'frame' ? frameById(store.selected.id) : store.state.links.find(l => l.id === store.selected.id))) store.selected = null;
    syncAll();
    histRemote();
    renderBoardUI();
  }

  /* ---------- frames ---------- */
  initFrames();

  /* ---------- links ---------- */
  initLinks();

  /* ---------- tidy (auto-arrange) ---------- */
  initTidy();

  /* ---------- cards: drag, resize, delegated events ---------- */
  initCards();

  /* ---------- tag popover ---------- */
  initTags();
  document.addEventListener('pointerdown', (e) => {
    closeTagPopOnOutsidePress(e.target);
    if (!boardPanel.hidden && !boardPanel.contains(e.target) && !boardBtn.contains(e.target)) closeBoardPanel();
  }, true);

  /* ---------- history ---------- */
  initHistory();

  /* ---------- tag filter ---------- */
  // Every entry is a function declaration (hoisted) at the top of this file, so
  // all can be bound here. Nothing reaches the bridge first: initFrames,
  // initLinks, initTidy, initCards, initTags and initHistory, earlier, only make
  // elements and register listeners, and cards and pins render first in the
  // boot syncAll at the end.
  bindLegacy({ scheduleSave, maybeApplyPending, writeBoard, handleWriteError, flushNow });
  initFilter();

  /* ---------- boards ---------- */
  initBoards();

  /* ---------- export / import ---------- */
  initIo();
  initCleanImages();

  /* ---------- canvas: pan, pinch, wheel, create ---------- */
  initCanvas();

  /* ---------- toolbar + keys ---------- */
  $('#new-card').addEventListener('click', addCardAtCenter);
  initImages();
  $('#empty-new').addEventListener('click', addCardAtCenter);
  initZoomControls();
  window.addEventListener('keydown', (e) => {
    const a = document.activeElement;
    const typing = a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT');
    if (e.key === 'Escape') { if (store.editingTag) closeTagPop(); else if (!boardPanel.hidden) closeBoardPanel(); else if (store.annotating && !typing) setAnnotating(null); else if (store.selected || store.multi.size) setSelected(null); return; }
    if (typing || store.readOnly || !store.loaded) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && store.annotating && store.selPin && store.selPin.card === store.annotating) { e.preventDefault(); deletePin(store.selPin.card, store.selPin.pin); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && (store.selected || store.multi.size)) {
      e.preventDefault();
      if (store.multi.size) { const ids = [...store.multi]; store.multi.clear(); paintMulti(); ids.forEach(deleteCard); }
      else if (store.selected.type === 'card') deleteCard(store.selected.id); else if (store.selected.type === 'frame') deleteFrame(store.selected.id); else deleteLink(store.selected.id);
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); if (store.state.cards.length) setMulti(store.state.cards.map(c => c.id)); }
    if ((e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); addCardAtCenter(); }
    if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); addFrame(); }
    if ((e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey && !e.altKey && store.selected && store.selected.type === 'card') {
      const c = cardById(store.selected.id); if (c && c.image) { e.preventDefault(); setAnnotating(store.annotating === c.id ? null : c.id); }
    }
  });
  window.addEventListener('resize', () => { if (store.editingTag) placePop(); if (!boardPanel.hidden) placeBoardPanel(); });

  /* ---------- desktop app ---------- */
  setupDesktop();

  /* ---------- boot ---------- */
  // Reads tether-last-board even when the hash decides; the read has no effect.
  function pickInitialBoard() { return pickBoard(location.hash, lsGet(LAST_KEY), store.boards); }
  async function finishLoad() {
    store.loaded = true;
    $('#new-card').disabled = store.readOnly;
    $('#tidy').disabled = store.readOnly;
    $('#add-frame').disabled = store.readOnly;
    $('#add-image').disabled = store.readOnly;
    syncHistUI();
    const id = pickInitialBoard();
    if (id) await openBoard(id); else await createBoard('My first board', true);
    if (!store.readOnly) savedStatus();
  }
  function startLocal() {
    store.sync = { mode: 'local' };
    const parsed = parseLocalStore(lsGet(LOCAL_KEY), lsGet(OLD_LOCAL_KEY));
    store.localStore = parsed;
    // v1-quirk: `{"boards": null}` passes parseLocalStore and throws here, after
    // `sync` and `localStore` are set and before finishLoad (bug 9). The list is
    // filled one entry at a time (not from entriesFromLocal) so that a body whose
    // name or createdAt throws leaves the entries before it listed, as in v1.
    Object.keys(parsed.boards).forEach(id => { store.boards.set(id, entryFromDoc(id, parsed.boards[id])); });
    finishLoad();
  }
  function startDb(database) {
    store.sync = { mode: 'db', db: database };
    setStatus('saving', 'Loading boards…');
    let reached = false;
    const timer = setTimeout(() => { if (!reached) setStatus('warn', store.loaded ? 'May be out of date' : 'Can’t reach saved boards yet'); }, 10000);
    let col;
    try { col = store.sync.db.collection('boards'); } catch (e) { startLocal(); return; }
    col.onSnapshot((snap) => {
      if (!snap.metadata.fromCache && !reached) { reached = true; clearTimeout(timer); }
      if (skipSnapshot(store.loaded, snap.metadata.fromCache, snap.empty)) return;
      // A throw while building the list (a createdAt unary plus rejects) leaves `boards` as it was.
      const next = mergeSnapshot(store.boards, snap.docs.map(d => ({ id: d.id, data: d.data() })));
      const hadCurrent = !!(store.currentId && store.boards.has(store.currentId));
      store.boards = next;
      if (!store.loaded) { finishLoad(); return; }
      if (reached && statusEl.dataset.kind === 'warn' && !store.readOnly) savedStatus();
      // `busy` is read before remoteAction compares bodies, where v1 read it after;
      // only pure code runs in between, so the value is the same.
      const action = remoteAction({ currentId: store.currentId, hadCurrent, boards: store.boards, hasPendingWrites: snap.metadata.hasPendingWrites, lastSavedJson: store.lastSavedJson, busy: !!(store.dirty || store.writing || interacting()) });
      if (action.kind === 'reopen') {
        store.currentId = null;
        const first = sortedBoards()[0];
        if (first) openBoard(first.id); else createBoard('Untitled board', true);
        return;
      }
      if (action.kind === 'defer') store.pendingRemote = action.data;
      else if (action.kind === 'apply') applyRemote(action.data);
      renderBoardUI();
    }, (err) => {
      clearTimeout(timer);
      if (!store.loaded) startLocal();
      if (err && (err.code === 'revoked' || err.code === 'not_granted')) setReadOnly(true);
      else setStatus('error', 'Live sync stopped, reload to reconnect');
    });
  }

  store.view = { x: viewport.clientWidth / 2 - CARD_W / 2, y: viewport.clientHeight / 2 - 80, k: 1 };
  applyView();
  syncAll();
  if (window.claude && typeof window.claude.use === 'function') {
    window.claude.use('downloads').then((d) => { store.downloadsCap = d || null; }).catch(() => {});
    window.claude.use('assets').then((a) => { store.assetsCap = a || null; }).catch(() => {});
    window.claude.use('db').then((database) => { if (database) startDb(database); else startLocal(); }).catch(() => startLocal());
  } else {
    startLocal();
  }
})();
