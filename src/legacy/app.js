import { CARD_W } from '../schema/constants';
import { LAST_KEY, LOCAL_KEY, OLD_LOCAL_KEY, VIEW_KEY } from '../schema/keys';
import { clean } from '../schema/clean';
import { bodyOf, nameOf } from '../schema/body';
import { classifyWriteError, entryFromDoc, mergeSnapshot, parseLocalStore, pickInitialBoard as pickBoard, remoteAction, retryDelay, skipSnapshot } from '../sync/sync';
import { cardById, cardCount, currentBody, frameById, sortedBoards, store } from '../store/store';
import { savedStatus, setStatus } from '../features/shell/shell';
import { initFilter, renderFilter } from '../features/filter/filter-ui';
import { setupDesktop } from '../features/desktop/desktop';
import { applyView, clearCanvas, initCanvas, initZoomControls, restoreView, syncAll } from '../features/canvas/canvas';
import { closeTagPop, closeTagPopOnOutsidePress, initTags, placePop } from '../features/tags/tags';
import { paintMulti, setMulti, setSelected } from '../features/selection/selection';
import { histCheckpoint, histRemote, histReset, histTouch, initHistory, redo, syncHistUI, undo } from '../features/history/history-ui';
import { initCleanImages, initImages } from '../features/images/images';
import { initIo } from '../features/io/io';
import { initTidy } from '../features/tidy/tidy-ui';
import { deleteLink, initLinks } from '../features/links/links';
import { addFrame, deleteFrame, initFrames } from '../features/frames/frames';
import { deletePin, setAnnotating } from '../features/pins/pins';
import { addCardAtCenter, deleteCard, initCards } from '../features/cards/cards';
import { bindLegacy } from './bridge';
import { plural } from '../util/text';
import { lsGet, lsSet } from '../util/storage';
import { uid } from '../util/id';

(() => {
  const $ = (s) => document.querySelector(s);
  const viewport = $('#viewport'), cardsLayer = $('#cards');
  const statusEl = $('#status'), app = $('#app');
  const boardBtn = $('#board-btn'), boardPanel = $('#board-panel'), boardList = $('#board-list');

  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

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
  // Every entry is a function declaration (hoisted), so openBoard and
  // renderBoardUI below, which io calls, and closeBoardPanel, which frames and
  // cards call, can be bound here. Nothing reaches the bridge first: initFrames,
  // initLinks, initTidy, initCards, initTags and initHistory, earlier, only make
  // elements and register listeners, and cards and pins render first in the
  // boot syncAll at the end.
  bindLegacy({ scheduleSave, maybeApplyPending, writeBoard, handleWriteError, openBoard, renderBoardUI, closeBoardPanel });
  initFilter();

  /* ---------- boards ---------- */
  const ICON_EDIT = '<svg viewBox="0 0 14 14"><path d="M9.5 2.5l2 2L5 11l-2.5.5L3 9z"/></svg>';
  const ICON_DEL = '<svg viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5"/></svg>';

  function renderBoardUI() {
    $('#board-name').textContent = store.currentId ? store.meta.name : 'Boards';
    boardBtn.title = store.currentId ? 'Board: ' + store.meta.name + ' (switch board)' : 'Switch board';
    if (boardPanel.hidden) return;
    const typing = boardList.querySelector('.row-edit input');
    if (store.boardEdit && store.boardEdit.kind === 'rename' && typing && typing === document.activeElement) return;
    const list = sortedBoards();
    $('#board-count').textContent = plural(list.length, 'board', 'boards');
    boardList.textContent = '';
    list.forEach(b => {
      const li = document.createElement('li');
      li.className = 'board-row' + (b.id === store.currentId ? ' current' : '');
      const name = b.id === store.currentId ? store.meta.name : b.name;
      if (store.boardEdit && store.boardEdit.id === b.id && store.boardEdit.kind === 'rename') {
        const form = document.createElement('form'); form.className = 'row-edit';
        const input = document.createElement('input'); input.type = 'text'; input.maxLength = 80; input.value = name; input.id = 'rename-' + b.id;
        input.setAttribute('aria-label', 'Board name');
        const ok = document.createElement('button'); ok.type = 'submit'; ok.className = 'mini ok'; ok.textContent = 'Save';
        form.append(input, ok);
        form.addEventListener('submit', (ev) => { ev.preventDefault(); renameBoard(b.id, input.value); });
        input.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); store.boardEdit = null; renderBoardUI(); } });
        li.appendChild(form);
        requestAnimationFrame(() => { input.focus(); input.select(); });
      } else if (store.boardEdit && store.boardEdit.id === b.id && store.boardEdit.kind === 'delete') {
        const box = document.createElement('div'); box.className = 'row-confirm';
        const p = document.createElement('p');
        p.textContent = 'Delete “' + name + '” and its ' + plural(cardCount(b), 'card', 'cards') + '? This can’t be undone.';
        const row = document.createElement('div');
        const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'mini'; cancel.textContent = 'Cancel';
        const del = document.createElement('button'); del.type = 'button'; del.className = 'mini danger solid'; del.textContent = 'Delete board';
        cancel.addEventListener('click', () => { store.boardEdit = null; renderBoardUI(); });
        del.addEventListener('click', () => deleteBoard(b.id));
        row.append(cancel, del); box.append(p, row); li.appendChild(box);
      } else {
        const open = document.createElement('button'); open.type = 'button'; open.className = 'board-open';
        const t = document.createElement('b'); t.textContent = name;
        const s = document.createElement('small'); s.textContent = plural(cardCount(b), 'card', 'cards') + (b.id === store.currentId ? ' · open' : '');
        open.append(t, s);
        open.addEventListener('click', () => { closeBoardPanel(); openBoard(b.id); });
        li.appendChild(open);
        if (!store.readOnly) {
          const ren = document.createElement('button'); ren.type = 'button'; ren.className = 'row-btn'; ren.innerHTML = ICON_EDIT;
          ren.setAttribute('aria-label', 'Rename ' + name); ren.title = 'Rename';
          ren.addEventListener('click', () => { store.boardEdit = { id: b.id, kind: 'rename' }; renderBoardUI(); });
          const del = document.createElement('button'); del.type = 'button'; del.className = 'row-btn del'; del.innerHTML = ICON_DEL;
          del.setAttribute('aria-label', 'Delete ' + name); del.title = 'Delete board';
          del.addEventListener('click', () => { store.boardEdit = { id: b.id, kind: 'delete' }; renderBoardUI(); });
          li.append(ren, del);
        }
      }
      boardList.appendChild(li);
    });
  }
  function placeBoardPanel() {
    const r = boardBtn.getBoundingClientRect();
    boardPanel.style.left = Math.min(Math.max(8, r.left), window.innerWidth - boardPanel.offsetWidth - 8) + 'px';
    boardPanel.style.top = (r.bottom + 8) + 'px';
  }
  function openBoardPanel() {
    if (!store.loaded) return;
    store.boardEdit = null;
    boardPanel.hidden = false; boardBtn.setAttribute('aria-expanded', 'true');
    renderBoardUI(); placeBoardPanel();
  }
  function closeBoardPanel() {
    if (boardPanel.hidden) return;
    boardPanel.hidden = true; boardBtn.setAttribute('aria-expanded', 'false'); store.boardEdit = null;
  }
  boardBtn.addEventListener('click', () => (boardPanel.hidden ? openBoardPanel() : closeBoardPanel()));
  boardPanel.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !store.boardEdit) { e.stopPropagation(); closeBoardPanel(); boardBtn.focus(); } });
  $('#board-new').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#board-new-name');
    const name = input.value.trim(); if (!name || store.readOnly) return;
    input.value = '';
    closeBoardPanel();
    createBoard(name);
  });

  async function openBoard(id) {
    if (!store.boards.has(id)) return;
    if (id === store.currentId) { renderBoardUI(); return; }
    closeTagPop(true);
    if (document.activeElement && cardsLayer.contains(document.activeElement)) document.activeElement.blur();
    await flushNow();
    const b = store.boards.get(id); if (!b) return;
    store.currentId = id;
    store.meta = { name: b.name, createdAt: b.createdAt };
    store.state = clean(b.data || {});
    store.lastSavedJson = b.unsaved ? null : currentBody();
    store.dirty = false; store.pendingRemote = null; store.selected = null; store.hoverCard = null; store.hoverLink = null;
    clearCanvas();
    syncAll();
    histReset();
    lsSet(LAST_KEY, id);
    if (location.hash !== '#b-' + id) location.hash = 'b-' + id;
    restoreView();
    renderBoardUI();
  }
  function createBoard(name, quiet) {
    const id = uid();
    store.boards.set(id, { id, name: (name || 'Untitled board').slice(0, 80), createdAt: Date.now(), data: { cards: [], links: [] }, unsaved: true });
    return openBoard(id).then(() => { if (!quiet) scheduleSave(); });
  }
  async function renameBoard(id, raw) {
    const name = (String(raw || '').trim() || 'Untitled board').slice(0, 80);
    store.boardEdit = null;
    if (id === store.currentId) { store.meta.name = name; const b = store.boards.get(id); if (b) b.name = name; scheduleSave(); renderBoardUI(); syncAll(); return; }
    const b = store.boards.get(id); if (!b) return;
    b.name = name;
    renderBoardUI();
    try { await writeBoard(id, bodyOf(name, b.createdAt, b.data || {})); savedStatus(); }
    catch (err) { handleWriteError(err, () => renameBoard(id, name)); }
  }
  async function deleteBoard(id) {
    store.boardEdit = null;
    const b = store.boards.get(id); if (!b) return;
    if (id === store.currentId) { clearTimeout(store.saveTimer); store.dirty = false; while (store.writing) await sleep(40); }
    try {
      if (!b.unsaved) {
        if (store.sync.mode === 'db') await store.sync.db.collection('boards').doc(id).delete();
        else { delete store.localStore.boards[id]; lsSet(LOCAL_KEY, JSON.stringify(store.localStore)); }
      }
    } catch (err) { handleWriteError(err, () => {}); return; }
    store.boards.delete(id);
    try { localStorage.removeItem(VIEW_KEY + id); } catch (e) {}
    if (id === store.currentId) {
      store.currentId = null;
      const next = sortedBoards()[0];
      if (next) await openBoard(next.id); else await createBoard('Untitled board', true);
    }
    renderBoardUI();
    savedStatus();
  }
  /* ---------- export / import ---------- */
  initIo();
  initCleanImages();

  window.addEventListener('hashchange', () => {
    const m = location.hash.match(/^#b-([A-Za-z0-9_-]+)$/);
    if (m && store.boards.has(m[1]) && m[1] !== store.currentId) openBoard(m[1]);
  });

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
