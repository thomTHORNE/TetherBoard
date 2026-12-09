import { CARD_W, IMG_MAX_W, IMG_W, MAX_W, MIN_W, PALETTE, TYPES } from '../schema/constants';
import { IMG_KEY, LAST_KEY, LOCAL_KEY, OLD_LOCAL_KEY, VIEW_KEY } from '../schema/keys';
import { cardType, typeOf } from '../schema/tags';
import { clean } from '../schema/clean';
import { bodyOf, nameOf } from '../schema/body';
import { facing, nearestSide, pinAnchor, sidePoint } from '../geometry/sides';
import { curve } from '../geometry/curve';
import { ensureSides, linkGeom } from '../geometry/links';
import { frameAt, frameRect } from '../geometry/frames';
import { fitViewToRects, screenToWorld, zoomViewAt } from '../geometry/view';
import { lineageLinks, sameEnds } from '../graph/graph';
import { boardTags, filterOptions, matchesFilter, numQuery } from '../filter/filter';
import { commit, redoStep, resetHistory, snapState, undoStep } from '../history/history';
import { easeOutCubic, layoutLinks, restoreTidy, tidySnapshot } from '../tidy/tidy';
import { classifyWriteError, entryFromDoc, mergeSnapshot, parseLocalStore, pickInitialBoard as pickBoard, remoteAction, retryDelay, skipSnapshot } from '../sync/sync';
import { cardById, cardCount, currentBody, frameById, frameOfCard, pinOf, sortedBoards, store } from '../store/store';

(() => {
  const $ = (s) => document.querySelector(s);
  const viewport = $('#viewport'), world = $('#world'), cardsLayer = $('#cards');
  const marquee = $('#marquee'), backSvg = $('#links-back'), frontSvg = $('#links-front'), linkTools = $('#link-tools'), endA = $('#end-a'), endB = $('#end-b');
  const statusEl = $('#status'), emptyEl = $('#empty'), app = $('#app');
  const pop = $('#tag-pop'), popLabel = $('#tag-label'), popSwatches = $('#tag-swatches');
  const boardBtn = $('#board-btn'), boardPanel = $('#board-panel'), boardList = $('#board-list');
  const NS = 'http://www.w3.org/2000/svg';
  const ICON_FRAME_DEL = '<svg viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5"/></svg>';

  const uid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 10) : Math.random().toString(36).slice(2, 12));
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  /* ---------- status + save ---------- */
  function setStatus(kind, text) { statusEl.dataset.kind = kind; statusEl.textContent = text; }
  function savedStatus() {
    if (store.readOnly) return setStatus('warn', 'View only');
    if (store.sync.mode === 'db') setStatus('saved', 'Saved');
    else if (store.sync.mode === 'local') setStatus('saved', 'Saved in this browser');
  }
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

  /* ---------- view ---------- */
  function applyView() {
    world.style.transform = `translate(${store.view.x}px, ${store.view.y}px) scale(${store.view.k})`;
    const g = 24 * store.view.k;
    viewport.style.backgroundSize = `${g}px ${g}px`;
    viewport.style.backgroundPosition = `${store.view.x}px ${store.view.y}px`;
    $('#zoom-level').textContent = Math.round(store.view.k * 100) + '%';
    clearTimeout(applyView.t);
    if (store.currentId) { const id = store.currentId; applyView.t = setTimeout(() => lsSet(VIEW_KEY + id, JSON.stringify(store.view)), 300); }
  }
  function toWorld(cx, cy) { const r = viewport.getBoundingClientRect(); return screenToWorld(store.view, { x: r.left, y: r.top }, cx, cy); }
  function zoomAt(cx, cy, factor) {
    const r = viewport.getBoundingClientRect();
    const next = zoomViewAt(store.view, { x: r.left, y: r.top }, cx, cy, factor);
    // Assigned in place, not replaced: the persisted view keeps the live object's key order (x,y,k or k,x,y).
    store.view.x = next.x; store.view.y = next.y; store.view.k = next.k;
    applyView();
  }
  function fitAll(maxK = 1.1) {
    if (!store.state.cards.length) { store.view = { x: viewport.clientWidth / 2 - CARD_W / 2, y: viewport.clientHeight / 2 - 60, k: 1 }; applyView(); return; }
    // Replaced, not assigned: the persisted view's key order becomes k,x,y, as in v1.
    store.view = fitViewToRects(store.state.cards.map(c => rectOf(c.id)), viewport.clientWidth, viewport.clientHeight, maxK);
    applyView();
  }
  function restoreView() {
    let saved = null;
    try { saved = JSON.parse(lsGet(VIEW_KEY + store.currentId) || 'null'); } catch (e) {}
    if (saved && isFinite(saved.k) && saved.k > 0 && isFinite(saved.x) && isFinite(saved.y)) { store.view = saved; applyView(); }
    else requestAnimationFrame(() => fitAll(1));
  }

  /* ---------- cards ---------- */
  function autosize(t) {
    if (t.offsetParent === null) return;
    t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px';
    if (t.classList.contains('desc')) {
      const lh = parseFloat(getComputedStyle(t).lineHeight) || 20;
      t.closest('.card').classList.toggle('clamped', t.scrollHeight > lh * 3 + 2);
    }
  }
  function toggleDesc(el, open) {
    el.classList.toggle('desc-open', open);
    const b = el.querySelector('.desc-more');
    b.setAttribute('aria-expanded', String(open));
    b.querySelector('span').textContent = open ? 'Show less' : 'Show more';
    renderLinks();
  }
  function createCardEl(card) {
    const el = document.createElement('div');
    el.className = 'card enter';
    el.dataset.id = card.id;
    el.innerHTML =
      '<div class="grip" aria-hidden="true"></div>' +
      '<button class="card-num" type="button" title="Copy reference"></button>' +
      '<div class="type-row"></div>' +
      '<div class="card-head">' +
        '<button class="check" type="button" role="checkbox" aria-checked="false" aria-label="Mark card as done"><svg viewBox="0 0 16 16"><path d="M3.5 8.5l3 3 6-7"/></svg></button>' +
        '<textarea class="title" rows="1" placeholder="Untitled card" aria-label="Card title" spellcheck="false"></textarea>' +
        '<button class="card-out" type="button" aria-label="Take out of frame" title="Take out of frame"><svg viewBox="0 0 16 16"><path d="M7 3.5H3.5v9h9V9M9.5 3h3.5v3.5M13 3L8 8"/></svg></button>' +
        '<button class="card-del" type="button" aria-label="Delete card" title="Delete card"><svg viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5"/></svg></button>' +
      '</div>' +
      '<div class="img-box" hidden><img alt=""><span class="img-msg">Image unavailable</span><div class="pins"></div>' +
        '<button class="annot-btn" type="button">Annotate</button><span class="annot-hint">Click: point \u00b7 Drag: box \u00b7 Esc: done</span></div>' +
      '<textarea class="desc" rows="1" placeholder="Add a description" aria-label="Card description"></textarea>' +
      '<button class="desc-more" type="button" aria-expanded="false"><span>Show more</span><svg viewBox="0 0 12 12"><path d="M3 4.5l3 3 3-3"/></svg></button>' +
      '<ol class="pin-notes"></ol>' +
      '<button class="notes-more" type="button"><span></span></button>' +
      '<div class="tags"></div>' +
      '<span class="resize" title="Drag to resize, double-click to reset" aria-hidden="true"><svg viewBox="0 0 9 9"><path d="M8 2L2 8M8 5.5L5.5 8"/></svg></span>' +
      '<span class="anchor" data-side="top"></span><span class="anchor" data-side="right"></span>' +
      '<span class="anchor" data-side="bottom"></span><span class="anchor" data-side="left"></span>';
    el.querySelector('.title').id = 'title-' + card.id;
    el.querySelector('.desc').id = 'desc-' + card.id;
    el.addEventListener('pointerenter', () => { store.hoverCard = card.id; refreshHighlights(); });
    el.addEventListener('pointerleave', () => { if (store.hoverCard === card.id) { store.hoverCard = null; refreshHighlights(); } });
    el.addEventListener('animationend', () => el.classList.remove('enter'));
    if (store.readOnly) { el.querySelectorAll('textarea').forEach(t => t.readOnly = true); el.querySelector('.check').disabled = true; }
    cardsLayer.appendChild(el);
    store.cardEls.set(card.id, el);
    return el;
  }
  function renderTags(el, card) {
    const sig = JSON.stringify(card.tags) + store.readOnly;
    if (el._tagSig === sig) return;
    el._tagSig = sig;
    const box = el.querySelector('.tags'), typeRow = el.querySelector('.type-row');
    box.textContent = ''; typeRow.textContent = '';
    card.tags.forEach(t => {
      const b = document.createElement('button');
      const isType = t.prop === 'type';
      b.type = 'button'; b.className = isType ? 'tag type-tag' : 'tag'; b.dataset.tag = t.id;
      b.style.setProperty('--tc', t.color);
      b.title = (isType ? 'Type: ' : 'Custom: ') + (t.label || 'untitled');
      b.setAttribute('aria-label', 'Edit tag ' + b.title);
      const dot = document.createElement('span'); dot.className = 'tag-dot';
      const lab = document.createElement('span'); lab.className = 'tag-label'; lab.textContent = t.label || 'Untitled';
      if (isType && t.label === 'Branch') b.append(dot, lab); else b.append(lab);
      (isType ? typeRow : box).appendChild(b);
    });
    const ty = cardType(card);
    el.classList.toggle('branch', !!ty && ty.label === 'Branch');
    el.classList.toggle('typed', !!ty);
    if (ty) el.style.setProperty('--type-c', ty.color); else el.style.removeProperty('--type-c');
    if (!store.readOnly) {
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'tag-add'; add.textContent = '+ Tag';
      add.setAttribute('aria-label', 'Add tag');
      box.appendChild(add);
    }
  }
  function sizeCardEl(el, card) {
    el.style.width = (card.w || CARD_W) + 'px';
    el.style.minHeight = card.h ? card.h + 'px' : '';
  }
  /* ---------- images + pins ---------- */
  const PIN_DEL = '<svg viewBox="0 0 12 12"><path d="M3 3l6 6M9 3L3 9"/></svg>';
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const cssId = (v) => (window.CSS && CSS.escape ? CSS.escape(v) : String(v).replace(/["\\]/g, '\\$&'));
  function assetUrl(asset) {
    if (!asset) return '';
    if (asset.indexOf('local:') === 0) return lsGet(IMG_KEY + asset.slice(6)) || '';
    return '/_blob/' + encodeURIComponent(asset);
  }
  function pinEl(m) {
    const p = document.createElement('div');
    p.className = 'pin ' + (m.w ? 'box' : 'pt'); p.dataset.pin = m.id;
    placePinEl(p, m);
    const n = document.createElement('span'); n.className = 'pin-n'; n.textContent = m.n; p.appendChild(n);
    if (m.w) { const rs = document.createElement('span'); rs.className = 'pin-rs'; p.appendChild(rs); }
    return p;
  }
  function placePinEl(p, m) {
    p.style.left = (m.x * 100) + '%'; p.style.top = (m.y * 100) + '%';
    if (m.w) { p.style.width = (m.w * 100) + '%'; p.style.height = (m.h * 100) + '%'; }
  }
  function noteEl(m) {
    const li = document.createElement('li'); li.className = 'pn'; li.dataset.pin = m.id;
    const n = document.createElement('button'); n.type = 'button'; n.className = 'pn-n'; n.title = 'Copy reference'; n.textContent = m.n;
    const t = document.createElement('textarea'); t.className = 'pn-text'; t.rows = 1; t.placeholder = 'Describe this spot'; t.setAttribute('aria-label', 'Note ' + m.n);
    if (store.readOnly) t.readOnly = true;
    const d = document.createElement('button'); d.type = 'button'; d.className = 'pn-del'; d.title = 'Delete marker'; d.setAttribute('aria-label', 'Delete marker ' + m.n); d.innerHTML = PIN_DEL;
    li.append(n, t, d);
    return li;
  }
  function renderImage(el, card) {
    const box = el.querySelector('.img-box'), notes = el.querySelector('.pin-notes');
    const has = !!card.image;
    box.hidden = !has;
    el.classList.toggle('has-image', has);
    if (!has) { if (notes.firstChild) { notes.textContent = ''; notes._sig = ''; } el.classList.remove('many-notes', 'annotating'); return; }
    const img = box.querySelector('img');
    if (img.dataset.asset !== card.image.asset) {
      img.dataset.asset = card.image.asset;
      box.classList.remove('broken');
      img.onload = () => { box.classList.remove('broken'); renderLinks(); };
      img.onerror = () => { box.classList.add('broken'); };
      img.src = assetUrl(card.image.asset);
    }
    box.style.aspectRatio = card.image.w && card.image.h ? card.image.w + ' / ' + card.image.h : '16 / 9';
    const isAnn = store.annotating === card.id;
    el.classList.toggle('annotating', isAnn);
    box.querySelector('.annot-btn').textContent = isAnn ? 'Done' : 'Annotate';
    const marks = card.marks || [];
    const pins = box.querySelector('.pins');
    const sig = JSON.stringify(marks.map(m => [m.id, m.n, m.x, m.y, m.w || 0, m.h || 0]));
    if (pins._sig !== sig) { pins._sig = sig; pins.textContent = ''; marks.forEach(m => pins.appendChild(pinEl(m))); }
    const nsig = JSON.stringify(marks.map(m => m.id + ':' + m.n)) + store.readOnly;
    if (notes._sig !== nsig) { notes._sig = nsig; notes.textContent = ''; marks.forEach(m => notes.appendChild(noteEl(m))); }
    el.classList.toggle('many-notes', marks.length > 3);
    [...notes.children].forEach((li, i) => {
      const m = marks[i]; if (!m) return;
      li.classList.toggle('extra', i >= 3);
      const t = li.querySelector('.pn-text');
      if (document.activeElement !== t && t.value !== m.note) t.value = m.note;
      autosize(t);
    });
    el.querySelector('.notes-more span').textContent = el.classList.contains('notes-open') ? 'Show fewer notes' : 'Show all ' + marks.length + ' notes';
    paintPins(el, card);
  }
  function paintPins(el, card) {
    el.querySelectorAll('.pin').forEach(p => p.classList.toggle('sel', !!store.selPin && store.selPin.card === card.id && store.selPin.pin === p.dataset.pin));
  }
  function setAnnotating(id) {
    const prev = store.annotating;
    store.annotating = id; store.selPin = null;
    [prev, id].forEach(cid => { const c = cid && cardById(cid), el = cid && store.cardEls.get(cid); if (c && el) renderImage(el, c); });
    if (id && !(store.selected && store.selected.type === 'card' && store.selected.id === id)) setSelected({ type: 'card', id });
    if (id) { const el = store.cardEls.get(id); if (el) el.style.zIndex = ++store.zTop; }
  }
  function newPin(card, x, y) {
    card.marks = card.marks || [];
    card.mseq = Math.max(+card.mseq || 0, ...card.marks.map(m => m.n)) + 1;
    const m = { id: uid(), n: card.mseq, x: clamp(x, 0, 1), y: clamp(y, 0, 1), note: '' };
    card.marks.push(m);
    return m;
  }
  function deletePin(cardId, pinId) {
    const card = cardById(cardId); if (!card || !card.marks || store.readOnly) return;
    card.marks = card.marks.filter(m => m.id !== pinId);
    store.state.links.forEach(l => { if (l.a === cardId && l.am === pinId) delete l.am; if (l.b === cardId && l.bm === pinId) delete l.bm; });
    if (store.selPin && store.selPin.pin === pinId) store.selPin = null;
    if (store.hoverPin && store.hoverPin.pin === pinId) store.hoverPin = null;
    updateCardEl(card); renderLinks(); scheduleSave();
  }
  function focusNote(el, pinId) {
    const li = el.querySelector('.pn[data-pin="' + cssId(pinId) + '"]'); if (!li) return;
    if (li.classList.contains('extra')) { el.classList.add('notes-open'); const c = cardById(el.dataset.id); if (c) renderImage(el, c); }
    requestAnimationFrame(() => { const t = li.querySelector('.pn-text'); if (t) t.focus(); renderLinks(); });
  }
  function flashPin(card, pin) {
    const el = store.cardEls.get(card.id); if (!el) return;
    const p = el.querySelector('.pin[data-pin="' + cssId(pin.id) + '"]'); if (!p) return;
    p.classList.remove('flash'); void p.offsetWidth; p.classList.add('flash');
    setTimeout(() => p.classList.remove('flash'), 1500);
  }
  function startAnnotate(e, id, el, pinT) {
    e.preventDefault(); e.stopPropagation();
    const card = cardById(id); if (!card) return;
    const box = el.querySelector('.img-box'), r = box.getBoundingClientRect();
    const fx = (cx) => clamp((cx - r.left) / r.width, 0, 1), fy = (cy) => clamp((cy - r.top) / r.height, 0, 1);
    const sx = e.clientX, sy = e.clientY;
    let moved = false, m = null, start = null, pel = null;
    const kind = pinT ? (e.target.closest('.pin-rs') ? 'resize' : 'move') : 'new';
    if (pinT) { m = pinOf(id, pinT.dataset.pin); if (!m) return; start = Object.assign({}, m); pel = pinT; store.selPin = { card: id, pin: m.id }; paintPins(el, card); }
    box.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      if (!moved) { moved = true; store.pinDrag = true; }
      const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
      if (kind === 'move') { m.x = clamp(start.x + dx, 0, 1 - (m.w || 0)); m.y = clamp(start.y + dy, 0, 1 - (m.h || 0)); }
      else if (kind === 'resize') { m.w = clamp(start.w + dx, 0.02, 1 - m.x); m.h = clamp(start.h + dy, 0.02, 1 - m.y); }
      else {
        if (!m) { m = newPin(card, fx(sx), fy(sy)); m.w = 0.02; m.h = 0.02; store.selPin = { card: id, pin: m.id }; renderImage(el, card); }
        m.x = Math.min(fx(sx), fx(ev.clientX)); m.y = Math.min(fy(sy), fy(ev.clientY));
        m.w = Math.max(0.02, Math.abs(fx(ev.clientX) - fx(sx))); m.h = Math.max(0.02, Math.abs(fy(ev.clientY) - fy(sy)));
        m.w = Math.min(m.w, 1 - m.x); m.h = Math.min(m.h, 1 - m.y);
      }
      pel = el.querySelector('.pin[data-pin="' + cssId(m.id) + '"]');
      if (pel) placePinEl(pel, m);
      renderLinks();
    };
    const up = () => {
      box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up);
      store.pinDrag = false;
      if (kind === 'new' && !moved) { m = newPin(card, fx(sx), fy(sy)); store.selPin = { card: id, pin: m.id }; }
      if (m && (moved || kind === 'new')) {
        m.x = Math.round(m.x * 10000) / 10000; m.y = Math.round(m.y * 10000) / 10000;
        if (m.w) { m.w = Math.round(m.w * 10000) / 10000; m.h = Math.round(m.h * 10000) / 10000; }
        updateCardEl(card); renderLinks(); scheduleSave();
        if (kind === 'new') focusNote(el, m.id);
      }
      maybeApplyPending();
    };
    box.addEventListener('pointermove', move); box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
  }
  function startPinConnect(e, cardId, pinT) {
    const pid = pinT.dataset.pin;
    dragLine(e, pinT, cardId, null, (target, side, tpin) => addLink(cardId, target, null, side, pid, tpin), pid);
  }
  let hotPinEls = [];
  function setHotPin(cardEl, pinId) {
    hotPinEls.forEach(x => x.classList.remove('hot')); hotPinEls = [];
    const next = cardEl && pinId ? { card: cardEl.dataset.id, pin: pinId } : null;
    if (next) { hotPinEls = [...cardEl.querySelectorAll('[data-pin="' + cssId(pinId) + '"]')]; hotPinEls.forEach(x => x.classList.add('hot')); }
    const changed = (next && next.card + next.pin) !== (store.hoverPin && store.hoverPin.card + store.hoverPin.pin);
    store.hoverPin = next;
    if (changed) refreshHighlights();
  }

  /* image files */
  async function blobToDataUrl(b) {
    const u = new Uint8Array(await b.arrayBuffer());
    let bin = '';
    for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
    return 'data:' + (b.type || 'image/png') + ';base64,' + btoa(bin);
  }
  function dataUrlToBlob(d) {
    const i = d.indexOf(','), head = d.slice(5, i), bin = atob(d.slice(i + 1));
    const u = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
    return new Blob([u], { type: head.split(';')[0] || 'image/png' });
  }
  async function prepareImage(file) {
    const bmp = await createImageBitmap(file);
    const local = store.sync.mode !== 'db', maxW = local ? 1600 : 2400;
    let w = bmp.width, h = bmp.height;
    const scale = Math.min(1, maxW / w);
    if (scale === 1 && file.size <= (local ? 400000 : 1500000) && /^image\/(png|jpeg|webp|gif)$/.test(file.type)) { if (bmp.close) bmp.close(); return { blob: file, w, h }; }
    w = Math.max(1, Math.round(w * scale)); h = Math.max(1, Math.round(h * scale));
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    c.getContext('2d').drawImage(bmp, 0, 0, w, h);
    if (bmp.close) bmp.close();
    const blob = await new Promise(r => c.toBlob(r, 'image/webp', local ? 0.8 : 0.88));
    return { blob: blob || file, w, h };
  }
  async function storeImage(blob) {
    if (store.sync.mode === 'db') {
      if (!store.assetsCap) { const err = new Error('no assets'); err.code = 'no_assets'; throw err; }
      const r = await store.assetsCap.upload(blob);
      return r.id;
    }
    const key = uid(), data = await blobToDataUrl(blob);
    try { localStorage.setItem(IMG_KEY + key, data); }
    catch (x) { const err = new Error('full'); err.code = 'local_full'; throw err; }
    return 'local:' + key;
  }
  function localImageBytes() {
    let n = 0;
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf(IMG_KEY) === 0) n += (localStorage.getItem(k) || '').length; } } catch (x) {}
    return n;
  }
  function addImageCard(asset, w, h, x, y) {
    store.state.seq = Math.max(+store.state.seq || 0, ...store.state.cards.map(c => c.num || 0)) + 1;
    const card = { id: uid(), num: store.state.seq, x: Math.round(x), y: Math.round(y), w: IMG_W, title: '', desc: '', done: false, tags: [], image: { asset, w, h }, marks: [], mseq: 0 };
    store.state.cards.push(card);
    store.selected = { type: 'card', id: card.id };
    syncAll();
    const el = store.cardEls.get(card.id);
    el.style.zIndex = ++store.zTop;
    requestAnimationFrame(() => el.querySelector('.title').focus());
    scheduleSave();
    return card;
  }
  async function addImageFiles(files, at) {
    if (store.readOnly || !store.loaded) return;
    const list = [...files].filter(f => f && /^image\//.test(f.type));
    if (!list.length) { showToast('That file isn\u2019t an image.', false); return; }
    if (store.sync.mode === 'db' && !store.assetsCap) { showToast('Adding images needs edit access to this board.', false); return; }
    let p = at;
    if (!p) { const r = viewport.getBoundingClientRect(); p = toWorld(r.left + r.width / 2, r.top + r.height / 2); }
    for (const file of list) {
      showToast('Adding image\u2026', false);
      try {
        const { blob, w, h } = await prepareImage(file);
        const asset = await storeImage(blob);
        const ch = Math.round(IMG_W * h / w);
        addImageCard(asset, w, h, p.x - IMG_W / 2, p.y - ch / 2 - 40);
        p = { x: p.x + 36, y: p.y + 36 };
        hideToast();
      } catch (err) {
        const code = err && err.code;
        showToast(code === 'local_full' ? 'This browser\u2019s image storage is full. The online board has room for more images.'
          : code === 'rate_limited' ? 'Too many uploads at once. Try again in a moment.'
          : 'Couldn\u2019t add that image' + (code ? ' (' + code + ')' : '') + '.', false);
        return;
      }
    }
    if (store.sync.mode !== 'db' && localImageBytes() > 3e6) showToast('Images now use over 3 MB of this browser\u2019s storage. The online board has room for more.', false);
  }
  async function collectImages(list) {
    const ids = new Set();
    list.forEach(b => (b.cards || []).forEach(c => { if (c.image && c.image.asset) ids.add(c.image.asset); }));
    const out = {}; let missing = 0;
    for (const id of ids) {
      try {
        if (id.indexOf('local:') === 0) { const d = lsGet(IMG_KEY + id.slice(6)); if (d) out[id] = d; else missing++; }
        else { const r = await fetch(assetUrl(id)); if (r.ok) out[id] = await blobToDataUrl(await r.blob()); else missing++; }
      } catch (x) { missing++; }
    }
    return { images: out, missing };
  }
  async function importImages(images) {
    const map = new Map();
    if (!images || typeof images !== 'object') return map;
    for (const id of Object.keys(images)) {
      const data = images[id];
      if (typeof data !== 'string' || data.indexOf('data:image/') !== 0) continue;
      try {
        if (store.sync.mode === 'db' && id.indexOf('local:') !== 0) { const r = await fetch(assetUrl(id), { method: 'HEAD' }); if (r.ok) continue; }
        if (store.sync.mode !== 'db' && id.indexOf('local:') === 0 && lsGet(IMG_KEY + id.slice(6))) continue;
        map.set(id, await storeImage(dataUrlToBlob(data)));
      } catch (x) {}
    }
    return map;
  }
  let cleanArm = null;
  async function cleanImages(btn) {
    if (store.readOnly) return;
    const used = new Set();
    const scan = (str) => { (String(str).match(/"asset":"([^"]+)"/g) || []).forEach(x => used.add(x.slice(9, -1))); };
    store.boards.forEach(b => scan(JSON.stringify(b.data || {})));
    scan(currentBody());
    store.history.undo.concat(store.history.redo).forEach(scan);
    let unused = [];
    if (store.sync.mode === 'db') {
      if (!store.assetsCap) { ioNote('Cleaning up images needs edit access.', 'error'); return; }
      let res; try { res = await store.assetsCap.list(); } catch (x) { ioNote('Couldn\u2019t list the stored images.', 'error'); return; }
      unused = ((res && res.assets) || []).map(a => a.id).filter(id => !used.has(id));
    } else {
      try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf(IMG_KEY) === 0 && !used.has('local:' + k.slice(IMG_KEY.length))) unused.push(k); } } catch (x) {}
    }
    if (!unused.length) { ioNote('No unused images.'); return; }
    if (!cleanArm) {
      btn.textContent = 'Delete ' + plural(unused.length, 'unused image', 'unused images') + '? Click again';
      cleanArm = setTimeout(() => { cleanArm = null; btn.textContent = 'Clean up images'; }, 5000);
      return;
    }
    clearTimeout(cleanArm); cleanArm = null; btn.textContent = 'Clean up images';
    let n = 0;
    for (const id of unused) {
      try { if (store.sync.mode === 'db') await store.assetsCap.delete(id); else localStorage.removeItem(id); n++; } catch (x) {}
    }
    ioNote('Deleted ' + plural(n, 'unused image', 'unused images') + '.');
  }

  function updateCardEl(card) {
    const el = store.cardEls.get(card.id) || createCardEl(card);
    const pos = `translate(${card.x}px, ${card.y}px)`;
    el.style.setProperty('--pos', pos);
    el.style.transform = pos;
    sizeCardEl(el, card);
    const title = el.querySelector('.title'), desc = el.querySelector('.desc');
    if (document.activeElement !== title && title.value !== card.title) title.value = card.title;
    if (document.activeElement !== desc && desc.value !== card.desc) desc.value = card.desc;
    autosize(title); autosize(desc);
    el.classList.toggle('done', card.done);
    const numEl = el.querySelector('.card-num');
    if (numEl.textContent !== '#' + card.num) { numEl.textContent = '#' + card.num; numEl.setAttribute('aria-label', 'Copy reference #' + card.num); }
    el.querySelector('.check').setAttribute('aria-checked', String(card.done));
    el.classList.toggle('selected', !!store.selected && store.selected.type === 'card' && store.selected.id === card.id);
    el.classList.toggle('multi', store.multi.has(card.id));
    renderTags(el, card);
    renderImage(el, card);
    el.classList.toggle('match', matchesFilter(card, store.filterKeys));
    return el;
  }
  function clearCanvas() {
    store.cardEls.forEach(el => el.remove()); store.cardEls.clear();
    store.linkEls.forEach(g => { g.back.remove(); g.front.remove(); g.lab.remove(); }); store.linkEls.clear();
    store.frameEls.forEach(el => el.remove()); store.frameEls.clear();
    linkTools.classList.remove('show'); endA.classList.remove('show'); endB.classList.remove('show');
    store.multi.clear();
    store.annotating = null; store.selPin = null; store.hoverPin = null;
  }
  function syncAll() {
    const ids = new Set(store.state.cards.map(c => c.id));
    store.cardEls.forEach((el, id) => { if (!ids.has(id)) { el.remove(); store.cardEls.delete(id); } });
    if (store.annotating && !cardById(store.annotating)) { store.annotating = null; store.selPin = null; }
    store.state.cards.forEach(updateCardEl);
    renderLinks();
    renderFilter();
    emptyEl.hidden = !store.loaded || store.state.cards.length > 0;
    $('#empty-title').textContent = store.state.cards.length ? '' : (store.meta.name === 'Untitled board' ? 'Start your map' : 'Start “' + store.meta.name + '”');
  }
  function addCard(x, y) {
    if (store.readOnly || !store.loaded) return;
    store.state.seq = Math.max(+store.state.seq || 0, ...store.state.cards.map(c => c.num || 0)) + 1;
    const card = { id: uid(), num: store.state.seq, x: Math.round(x), y: Math.round(y), title: '', desc: '', done: false, tags: [] };
    store.state.cards.push(card);
    store.selected = { type: 'card', id: card.id };
    syncAll();
    const el = store.cardEls.get(card.id);
    el.style.zIndex = ++store.zTop;
    requestAnimationFrame(() => el.querySelector('.title').focus());
    scheduleSave();
  }
  function addCardAtCenter() {
    const r = viewport.getBoundingClientRect();
    const n = store.state.cards.length % 6;
    const p = toWorld(r.left + r.width / 2, r.top + r.height / 2);
    addCard(p.x - CARD_W / 2 + n * 18, p.y - 50 + n * 18);
  }
  function deleteCard(id) {
    if (store.readOnly) return;
    const el = store.cardEls.get(id);
    store.state.cards = store.state.cards.filter(c => c.id !== id);
    store.state.links = store.state.links.filter(l => l.a !== id && l.b !== id);
    store.state.frames.forEach(fr => { fr.cards = fr.cards.filter(x => x !== id); });
    if (store.selected && store.selected.id === id) store.selected = null;
    if (store.hoverCard === id) store.hoverCard = null;
    if (store.editingTag && store.editingTag.cardId === id) closeTagPop(true);
    if (el) { store.cardEls.delete(id); el.classList.add('leaving'); setTimeout(() => el.remove(), 150); }
    syncAll();
    scheduleSave();
  }
  function paintMulti() { store.cardEls.forEach((el, id) => el.classList.toggle('multi', store.multi.has(id))); }
  function setMulti(ids) {
    store.multi = new Set(ids);
    if (store.multi.size === 1) { const only = [...store.multi][0]; store.multi.clear(); paintMulti(); setSelected({ type: 'card', id: only }); return; }
    store.selected = null;
    store.cardEls.forEach(el => el.classList.remove('selected'));
    paintMulti();
    refreshHighlights();
  }
  function setSelected(sel) {
    if (store.multi.size) { store.multi.clear(); paintMulti(); }
    if (store.annotating && !(sel && sel.type === 'card' && sel.id === store.annotating)) setAnnotating(null);
    store.selected = sel;
    store.cardEls.forEach((el, id) => el.classList.toggle('selected', !!sel && sel.type === 'card' && sel.id === id));
    store.frameEls.forEach((el, id) => el.classList.toggle('selected', !!sel && sel.type === 'frame' && sel.id === id));
    refreshHighlights();
  }

  /* ---------- geometry ---------- */
  function rectOf(id) {
    const c = cardById(id), el = store.cardEls.get(id);
    return { x: c.x, y: c.y, w: el ? el.offsetWidth : (c.w || CARD_W), h: el ? el.offsetHeight : 90 };
  }
  function pinRect(cardId, pinId) {
    const c = cardById(cardId), el = store.cardEls.get(cardId), m = pinOf(cardId, pinId);
    if (!c || !el || !m) return null;
    const box = el.querySelector('.img-box'); if (!box || box.hidden) return null;
    const bx = c.x + box.offsetLeft, by = c.y + box.offsetTop, bw = box.offsetWidth, bh = box.offsetHeight;
    return m.w ? { x: bx + m.x * bw, y: by + m.y * bh, w: m.w * bw, h: m.h * bh, box: true } : { x: bx + m.x * bw, y: by + m.y * bh, w: 0, h: 0, box: false };
  }

  /* ---------- frames ---------- */
  const framesLayer = $('#frames');
  const FRAME_W = 320, FRAME_H = 180;
  const ALT_KEY = /Mac|iPhone|iPad/.test(navigator.platform || '') ? 'Option' : 'Alt';
  const dragTip = $('#drag-tip');
  function createFrameEl(fr) {
    const el = document.createElement('div');
    el.className = 'frame'; el.dataset.id = fr.id;
    el.innerHTML = '<div class="frame-head"><input class="frame-title" type="text" maxlength="80" placeholder="Frame" aria-label="Frame title" spellcheck="false" autocomplete="off">' +
      '<button class="frame-del" type="button" aria-label="Delete frame (keeps its cards)" title="Delete frame (keeps its cards)">' + ICON_FRAME_DEL + '</button></div>';
    if (store.readOnly) el.querySelector('.frame-title').readOnly = true;
    framesLayer.appendChild(el);
    store.frameEls.set(fr.id, el);
    return el;
  }
  function sizeTitle(input) { input.size = Math.max(6, Math.min(60, (input.value || input.placeholder).length + 1)); }
  function renderFrames() {
    const ids = new Set(store.state.frames.map(fr => fr.id));
    store.frameEls.forEach((el, id) => { if (!ids.has(id)) { el.remove(); store.frameEls.delete(id); } });
    store.state.frames.forEach(fr => {
      const el = store.frameEls.get(fr.id) || createFrameEl(fr);
      const fd = store.frameDrop;
      const r = frameRect(fr, rectOf, id => !!cardById(id), fd && (fd.alt || !fd.homes.has(fr.id)) ? fd.exclude : null, fd && fd.start.get(fr.id));
      if (!fd && !store.frameDragId) Object.assign(fr, r);
      el.style.transform = `translate(${r.x}px, ${r.y}px)`;
      el.style.width = r.w + 'px'; el.style.height = r.h + 'px';
      const t = el.querySelector('.frame-title');
      if (document.activeElement !== t && t.value !== fr.title) t.value = fr.title;
      sizeTitle(t);
      el.classList.toggle('selected', !!store.selected && store.selected.type === 'frame' && store.selected.id === fr.id);
      el.classList.toggle('drop', !!fd && !!fd.target && fd.target === fr.id);
    });
    const members = new Set(store.state.frames.flatMap(fr => fr.cards));
    store.cardEls.forEach((el, id) => el.classList.toggle('in-frame', members.has(id)));
  }
  function beginFrameDrop(ids) {
    const exclude = new Set(ids);
    const start = new Map(store.state.frames.map(fr => [fr.id, frameRect(fr, rectOf, id => !!cardById(id))]));
    const homes = new Set(store.state.frames.filter(fr => fr.cards.some(id => exclude.has(id))).map(fr => fr.id));
    // v1-quirk: v1 did not reset dropPoint and dropClient here. They are null
    // unless a drop is already running (two pointers dragging at once); carried
    // over so that case is unchanged too.
    const prev = store.frameDrop;
    store.frameDrop = { exclude, start, homes, target: null, point: prev ? prev.point : null, alt: false, client: prev ? prev.client : null };
  }
  function dropDestination() {
    const fd = store.frameDrop;
    const fr = fd.point ? frameAt(store.state.frames, fd.point.x, fd.point.y, f => frameRect(f, rectOf, id => !!cardById(id), fd.exclude, fd.start.get(f.id))) : null;
    return fr && !fd.homes.has(fr.id) ? fr : null;
  }
  function tipLine(...parts) {
    dragTip.textContent = '';
    parts.forEach(p => { if (typeof p === 'string') dragTip.append(p); else { const k = document.createElement('kbd'); k.textContent = p.key; dragTip.appendChild(k); } });
  }
  function paintFrameDrop() {
    const fd = store.frameDrop;
    const dest = dropDestination();
    fd.target = dest ? dest.id : null;
    const leaving = fd.alt && !dest;
    fd.exclude.forEach(id => { const ce = store.cardEls.get(id); if (ce) ce.classList.toggle('leaving', leaving && !!frameOfCard(id)); });
    let show = true;
    if (dest) tipLine('Move into ' + (dest.title.trim() ? '“' + dest.title.trim() + '”' : 'this frame'));
    else if (!fd.homes.size) show = false;
    else if (fd.alt) tipLine('Release to take out of the frame');
    else {
      const outside = [...fd.homes].every(fid => { const r = fd.start.get(fid); return !r || fd.point.x < r.x || fd.point.x > r.x + r.w || fd.point.y < r.y || fd.point.y > r.y + r.h; });
      if (outside) tipLine('Frame grows to fit · hold ', { key: ALT_KEY }, ' to take it out'); else show = false;
    }
    dragTip.hidden = !show;
    if (show && fd.client) dragTip.style.transform = `translate(${fd.client.x + 16}px, ${fd.client.y + 18}px)`;
    renderFrames();
  }
  function trackFrameDrop(ev) {
    const fd = store.frameDrop;
    if (!fd) return;
    fd.point = toWorld(ev.clientX, ev.clientY);
    fd.client = { x: ev.clientX, y: ev.clientY };
    fd.alt = !!ev.altKey;
    paintFrameDrop();
  }
  function onDropKey(e) {
    const fd = store.frameDrop;
    if (!fd || e.key !== 'Alt') return;
    e.preventDefault();
    fd.alt = e.type === 'keydown';
    if (fd.point) paintFrameDrop();
  }
  window.addEventListener('keydown', onDropKey, true);
  window.addEventListener('keyup', onDropKey, true);
  function endFrameDrop() {
    const fd = store.frameDrop;
    if (!fd) return;
    const ids = [...fd.exclude];
    const dest = dropDestination();
    ids.forEach(id => {
      const home = frameOfCard(id);
      if (dest) {
        store.state.frames.forEach(fr => { if (fr !== dest) fr.cards = fr.cards.filter(x => x !== id); });
        if (!dest.cards.includes(id)) dest.cards.push(id);
      } else if (fd.alt && home) home.cards = home.cards.filter(x => x !== id);
      const ce = store.cardEls.get(id); if (ce) ce.classList.remove('leaving');
    });
    store.frameDrop = null;
    dragTip.hidden = true;
    renderFrames();
  }
  function takeOutOfFrame(ids) {
    const groups = new Map();
    ids.forEach(id => { const fr = frameOfCard(id); if (fr) { fr.cards = fr.cards.filter(x => x !== id); groups.set(fr, (groups.get(fr) || []).concat(id)); } });
    if (!groups.size) return;
    const target = new Map(store.state.cards.map(c => [c.id, { x: c.x, y: c.y }]));
    groups.forEach((gids, fr) => {
      const r = frameRect(fr, rectOf, id => !!cardById(id));
      const rects = gids.map(id => ({ id, ...rectOf(id) }));
      const overlaps = rects.some(c => c.x < r.x + r.w && c.x + c.w > r.x && c.y < r.y + r.h && c.y + c.h > r.y);
      if (!overlaps) return;
      const minX = Math.min(...rects.map(c => c.x));
      rects.forEach(c => { target.get(c.id).x = Math.round(r.x + r.w + 40 + (c.x - minX)); });
    });
    renderFrames();
    animateCards(target, () => { renderLinks(); scheduleSave(); });
    const n = ids.length;
    showToast(n === 1 ? 'Took #' + cardById(ids[0]).num + ' out of the frame' : 'Took ' + n + ' cards out of their frames', false);
  }
  function addFrame() {
    if (store.readOnly || !store.loaded) return;
    const ids = store.multi.size ? [...store.multi] : (store.selected && store.selected.type === 'card' ? [store.selected.id] : []);
    store.state.frames.forEach(fr => { fr.cards = fr.cards.filter(x => !ids.includes(x)); });
    const fr = { id: uid(), title: '', x: 0, y: 0, w: FRAME_W, h: FRAME_H, cards: ids };
    if (!ids.length) {
      const r = viewport.getBoundingClientRect(), p = toWorld(r.left + r.width / 2, r.top + r.height / 2);
      fr.x = Math.round(p.x - FRAME_W / 2); fr.y = Math.round(p.y - FRAME_H / 2);
    }
    store.state.frames.push(fr);
    renderFrames();
    setSelected({ type: 'frame', id: fr.id });
    const el = store.frameEls.get(fr.id);
    if (el) requestAnimationFrame(() => el.querySelector('.frame-title').focus());
    scheduleSave();
  }
  function deleteFrame(id) {
    if (store.readOnly) return;
    store.state.frames = store.state.frames.filter(fr => fr.id !== id);
    if (store.selected && store.selected.id === id) store.selected = null;
    renderFrames();
    scheduleSave();
  }
  function startFrameDrag(e, fr, el) {
    const cards = fr.cards.map(cardById).filter(Boolean);
    const start = new Map(cards.map(c => [c.id, { x: c.x, y: c.y }]));
    const sx = e.clientX, sy = e.clientY, ox = fr.x, oy = fr.y;
    let moved = false;
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      if (!moved) { moved = true; store.frameDragId = fr.id; el.classList.add('dragging'); }
      const dx = (ev.clientX - sx) / store.view.k, dy = (ev.clientY - sy) / store.view.k;
      fr.x = Math.round(ox + dx); fr.y = Math.round(oy + dy);
      cards.forEach(c => {
        const p = start.get(c.id);
        c.x = Math.round(p.x + dx); c.y = Math.round(p.y + dy);
        const ce = store.cardEls.get(c.id); if (!ce) return;
        const pos = `translate(${c.x}px, ${c.y}px)`;
        ce.style.transform = pos; ce.style.setProperty('--pos', pos);
      });
      renderLinks();
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.classList.remove('dragging');
      if (moved) { store.frameDragId = null; renderFrames(); scheduleSave(); }
      maybeApplyPending();
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  framesLayer.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.frame'); if (!el) return;
    e.stopPropagation();
    closeBoardPanel();
    if (store.editingTag) closeTagPop();
    const fr = frameById(el.dataset.id); if (!fr) return;
    if (e.target.closest('input, button')) { if (!(store.selected && store.selected.id === fr.id)) setSelected({ type: 'frame', id: fr.id }); return; }
    if (e.shiftKey && !store.readOnly && e.button === 0) { startMarquee(e); return; }
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    setSelected({ type: 'frame', id: fr.id });
    if (!store.readOnly && e.button === 0) startFrameDrag(e, fr, el);
  });
  framesLayer.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.frame'); if (!el || e.target.closest('input, button') || store.readOnly || !store.loaded) return;
    e.stopPropagation();
    const fr = frameById(el.dataset.id); if (!fr) return;
    const p = toWorld(e.clientX, e.clientY);
    addCard(p.x - CARD_W / 2, p.y - 24);
    const card = store.state.cards[store.state.cards.length - 1];
    if (card) { fr.cards.push(card.id); renderFrames(); scheduleSave(); }
  });
  framesLayer.addEventListener('input', (e) => {
    const t = e.target; if (!t.classList.contains('frame-title')) return;
    const fr = frameById(t.closest('.frame').dataset.id); if (!fr) return;
    fr.title = t.value; sizeTitle(t); scheduleSave();
  });
  framesLayer.addEventListener('keydown', (e) => {
    if (e.target.classList.contains('frame-title') && (e.key === 'Enter' || e.key === 'Escape')) { e.preventDefault(); e.target.blur(); }
  });
  framesLayer.addEventListener('focusout', () => setTimeout(maybeApplyPending, 0));
  framesLayer.addEventListener('click', (e) => {
    const b = e.target.closest('.frame-del'); if (!b) return;
    deleteFrame(b.closest('.frame').dataset.id);
  });
  $('#add-frame').addEventListener('click', addFrame);

  /* ---------- links ---------- */
  function svgEl(tag, cls, parent) { const e = document.createElementNS(NS, tag); e.setAttribute('class', cls); parent.appendChild(e); return e; }
  function makeMarker(svg, id, cls) {
    let defs = svg.querySelector('defs');
    if (!defs) { defs = document.createElementNS(NS, 'defs'); svg.insertBefore(defs, svg.firstChild); }
    const m = document.createElementNS(NS, 'marker');
    [['id', id], ['viewBox', '0 0 10 10'], ['refX', '9'], ['refY', '5'], ['markerWidth', '15'], ['markerHeight', '15'], ['markerUnits', 'userSpaceOnUse'], ['orient', 'auto-start-reverse']]
      .forEach(([k, v]) => m.setAttribute(k, v));
    const p = document.createElementNS(NS, 'path');
    p.setAttribute('d', 'M1 1.5 L9 5 L1 8.5 z'); p.setAttribute('class', cls);
    m.appendChild(p); defs.appendChild(m);
  }
  makeMarker(backSvg, 'tb-arrow-base', 'arrow-base');
  makeMarker(frontSvg, 'tb-arrow-front', 'arrow-front');
  const setAttr = (el, name, val) => { if (val) el.setAttribute(name, val); else el.removeAttribute(name); };
  function linkHighlighted(l) {
    if (store.selected && store.selected.type === 'link' && store.selected.id === l.id) return true;
    if (store.hoverLink === l.id) return true;
    if (store.hoverPin && store.hoverCard === store.hoverPin.card) return (l.a === store.hoverPin.card && l.am === store.hoverPin.pin) || (l.b === store.hoverPin.card && l.bm === store.hoverPin.pin);
    if (store.multi.size && (store.multi.has(l.a) || store.multi.has(l.b))) return true;
    const focus = store.dragCardId || store.resizingId || store.hoverCard || (store.connecting && store.connecting.from) || (store.selected && store.selected.type === 'card' ? store.selected.id : null);
    return !!focus && (l.a === focus || l.b === focus);
  }
  function renderLinks() {
    const ids = new Set(store.state.links.map(l => l.id));
    store.linkEls.forEach((g, id) => { if (!ids.has(id)) { g.back.remove(); g.front.remove(); g.lab.remove(); store.linkEls.delete(id); } });
    store.state.links.forEach(l => {
      let g = store.linkEls.get(l.id);
      if (!g) {
        const back = svgEl('g', 'lb', backSvg), front = svgEl('g', 'lf', frontSvg);
        g = {
          back, front,
          base: svgEl('path', 'link-base', back), hit: svgEl('path', 'link-hit', back),
          ea: svgEl('circle', 'end-base', back), eb: svgEl('circle', 'end-base', back),
          top: svgEl('path', 'link-front', front),
          fa: svgEl('circle', 'end-front', front), fb: svgEl('circle', 'end-front', front)
        };
        g.lab = document.createElement('span'); g.lab.className = 'link-label'; g.lab.dataset.link = l.id;
        labelsLayer.appendChild(g.lab);
        g.hit.dataset.link = l.id;
        g.hit.addEventListener('pointerenter', () => { clearTimeout(linkTools._t); store.hoverLink = l.id; refreshHighlights(); });
        g.hit.addEventListener('pointerleave', () => { linkTools._t = setTimeout(() => { if (store.hoverLink === l.id) { store.hoverLink = null; refreshHighlights(); } }, 260); });
        store.linkEls.set(l.id, g);
      }
      const geo = linkGeom(l, rectOf, pinRect);
      g.geo = geo;
      [g.base, g.hit, g.top].forEach(p => p.setAttribute('d', geo.d));
      g.lab.hidden = !l.label;
      if (l.label) { g.lab.textContent = l.label; g.lab.style.left = geo.mid.x + 'px'; g.lab.style.top = geo.mid.y + 'px'; }
      const arrowEnd = l.dir === 'forward' || l.dir === 'both', arrowStart = l.dir === 'both';
      setAttr(g.base, 'marker-end', arrowEnd ? 'url(#tb-arrow-base)' : '');
      setAttr(g.base, 'marker-start', arrowStart ? 'url(#tb-arrow-base)' : '');
      setAttr(g.top, 'marker-end', arrowEnd ? 'url(#tb-arrow-front)' : '');
      setAttr(g.top, 'marker-start', arrowStart ? 'url(#tb-arrow-front)' : '');
      [[g.ea, geo.pa, arrowStart], [g.fa, geo.pa, arrowStart], [g.eb, geo.pb, arrowEnd], [g.fb, geo.pb, arrowEnd]].forEach(([c, p, hidden]) => {
        c.setAttribute('cx', p.x); c.setAttribute('cy', p.y); c.setAttribute('r', hidden ? '0' : '3');
      });
    });
    renderFrames();
    refreshHighlights();
  }
  const STYLE_ICON = { forward: 'M2 7h10M9 4l3 3-3 3', both: 'M2 7h10M9 4l3 3-3 3M5 4L2 7l3 3', none: 'M2 7h10' };
  const STYLE_NAME = { forward: 'One-way arrow', both: 'Two-way arrow', none: 'No arrow' };
  function chainFocus() {
    if (store.hoverLink || store.hoverPin || store.multi.size || store.connecting || store.dragCardId || store.resizingId) return null;
    return store.hoverCard || (store.selected && store.selected.type === 'card' ? store.selected.id : null);
  }
  function refreshHighlights() {
    const focus = chainFocus();
    const lineage = focus ? lineageLinks(store.state.links, focus) : null;
    store.state.links.forEach(l => {
      const g = store.linkEls.get(l.id); if (!g) return;
      const on = linkHighlighted(l);
      const far = !on && !!lineage && lineage.has(l.id);
      g.top.classList.toggle('far', far); g.base.classList.toggle('far', far);
      g.top.classList.toggle('on', on); g.fa.classList.toggle('on', on); g.fb.classList.toggle('on', on); g.lab.classList.toggle('on', on);
    });
    const busy = !!(store.connecting || store.dragCardId || store.resizingId);
    const showId = !store.readOnly && !busy && (store.hoverLink || (store.selected && store.selected.type === 'link' ? store.selected.id : null));
    const g = showId && store.linkEls.get(showId);
    const link = showId && store.state.links.find(l => l.id === showId);
    if (g && g.geo && link) {
      linkTools.style.left = g.geo.mid.x + 'px'; linkTools.style.top = g.geo.mid.y + 'px';
      linkTools.dataset.link = showId; linkTools.classList.add('show');
      $('#lt-style-icon').setAttribute('d', STYLE_ICON[link.dir] || STYLE_ICON.none);
      const styleBtn = linkTools.querySelector('[data-act="style"]');
      styleBtn.title = STYLE_NAME[link.dir] + ' (click to change)';
    } else linkTools.classList.remove('show');
    const selLink = !store.readOnly && !busy && store.selected && store.selected.type === 'link' && store.linkEls.get(store.selected.id);
    if (selLink && selLink.geo) {
      endA.style.left = selLink.geo.pa.x + 'px'; endA.style.top = selLink.geo.pa.y + 'px';
      endB.style.left = selLink.geo.pb.x + 'px'; endB.style.top = selLink.geo.pb.y + 'px';
      endA.classList.add('show'); endB.classList.add('show');
    } else { endA.classList.remove('show'); endB.classList.remove('show'); }
  }
  function addLink(a, b, as, bs, am, bm) {
    if (a === b || store.state.links.some(l => sameEnds(l, a, b, am, bm))) return;
    const link = { id: uid(), a, b, dir: 'forward' };
    if (as) link.as = as;
    if (bs) link.bs = bs;
    if (am) link.am = am;
    if (bm) link.bm = bm;
    store.state.links.push(link);
    renderLinks();
    scheduleSave();
  }
  function deleteLink(id) {
    if (store.readOnly) return;
    store.state.links = store.state.links.filter(l => l.id !== id);
    if (store.hoverLink === id) store.hoverLink = null;
    if (store.selected && store.selected.id === id) store.selected = null;
    renderLinks();
    scheduleSave();
  }
  linkTools.addEventListener('pointerenter', () => clearTimeout(linkTools._t));
  linkTools.addEventListener('pointerleave', () => { linkTools._t = setTimeout(() => { store.hoverLink = null; refreshHighlights(); }, 260); });
  linkTools.addEventListener('pointerdown', (e) => e.stopPropagation());
  linkTools.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]'); if (!btn || store.readOnly) return;
    const l = store.state.links.find(x => x.id === linkTools.dataset.link); if (!l) return;
    if (btn.dataset.act === 'delete') { deleteLink(l.id); return; }
    if (btn.dataset.act === 'label') { editLinkLabel(l.id); return; }
    if (btn.dataset.act === 'reverse') {
      ensureSides(l, rectOf);
      [l.a, l.b] = [l.b, l.a]; [l.as, l.bs] = [l.bs, l.as];
      if (l.dir === 'none') l.dir = 'forward';
    }
    if (btn.dataset.act === 'style') l.dir = l.dir === 'forward' ? 'both' : (l.dir === 'both' ? 'none' : 'forward');
    renderLinks();
    scheduleSave();
  });
  const labelsLayer = $('#link-labels'), labelInput = $('#link-label-input');
  function editLinkLabel(id) {
    const l = store.state.links.find(x => x.id === id), g = store.linkEls.get(id); if (!l || !g || store.readOnly) return;
    store.labelEdit = id;
    store.hoverLink = null; store.selected = { type: 'link', id }; refreshHighlights();
    linkTools.classList.remove('show');
    labelInput.value = l.label || '';
    labelInput.style.left = g.geo.mid.x + 'px'; labelInput.style.top = g.geo.mid.y + 'px';
    labelInput.hidden = false;
    labelInput.focus(); labelInput.select();
  }
  function endLabelEdit(commit) {
    if (!store.labelEdit) return;
    const l = store.state.links.find(x => x.id === store.labelEdit);
    store.labelEdit = null; labelInput.hidden = true;
    if (commit && l) {
      const v = labelInput.value.trim().slice(0, 60);
      if (v) l.label = v; else delete l.label;
      renderLinks(); scheduleSave();
    }
    maybeApplyPending();
  }
  labelInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); endLabelEdit(true); }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); endLabelEdit(false); }
  });
  labelInput.addEventListener('blur', () => endLabelEdit(true));
  labelInput.addEventListener('pointerdown', (e) => e.stopPropagation());
  labelsLayer.addEventListener('pointerdown', (e) => {
    const lab = e.target.closest('.link-label'); if (!lab) return;
    e.stopPropagation();
    setSelected({ type: 'link', id: lab.dataset.link });
  });
  labelsLayer.addEventListener('dblclick', (e) => {
    const lab = e.target.closest('.link-label'); if (!lab) return;
    e.stopPropagation(); editLinkLabel(lab.dataset.link);
  });
  [endA, endB].forEach(h => h.addEventListener('pointerdown', (e) => {
    if (store.readOnly || e.button !== 0 || !store.selected || store.selected.type !== 'link') return;
    const l = store.state.links.find(x => x.id === store.selected.id); if (!l) return;
    ensureSides(l, rectOf);
    const moveA = h === endA;
    const fixedId = moveA ? l.b : l.a, fixedSide = moveA ? l.bs : l.as, fixedPin = moveA ? l.bm : l.am;
    dragLine(e, h, fixedId, fixedSide, (target, side, tpin) => {
      const otherA = moveA ? target : l.a, otherB = moveA ? l.b : target;
      const pinA = moveA ? tpin : l.am, pinB = moveA ? l.bm : tpin;
      if (store.state.links.some(x => x.id !== l.id && sameEnds(x, otherA, otherB, pinA, pinB))) { refreshHighlights(); return; }
      if (moveA) { l.a = target; l.as = side; if (tpin) l.am = tpin; else delete l.am; }
      else { l.b = target; l.bs = side; if (tpin) l.bm = tpin; else delete l.bm; }
      renderLinks();
      scheduleSave();
    }, fixedPin);
  }));

  /* ---------- tidy (auto-arrange) ---------- */
  function tidyBoard() {
    if (store.readOnly || !store.loaded || store.state.cards.length < 2) return;
    closeTagPop(true);
    const before = tidySnapshot(store.state.cards, store.state.links);
    const ids = store.state.cards.map(c => c.id);
    const dims = new Map(ids.map(id => { const r = rectOf(id); return [id, { w: r.w, h: r.h }]; }));
    // Throws on a link to a missing card, before anything below changes the board.
    const { target, linkSides } = layoutLinks(store.state.cards, store.state.links, dims);
    // Per link object, not by id: v1 re-sided each link on its own ends, even when two links share an id.
    store.state.links.forEach((l, i) => { const s = linkSides[i]; if (s) { l.as = s.as; l.bs = s.bs; } });

    store.tidyUndo = before;
    animateCards(target, () => {
      scheduleSave();
      fitAll(1);
      showToast('Arranged ' + plural(store.state.cards.length, 'card', 'cards') + '.', true);
    });
  }
  function animateCards(target, done) {
    const from = new Map(store.state.cards.map(c => [c.id, { x: c.x, y: c.y }]));
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dur = reduce ? 0 : 380, t0 = performance.now();
    animateCards.running = true;
    const step = (now) => {
      const t = dur ? Math.min(1, (now - t0) / dur) : 1;
      const e = easeOutCubic(t);
      store.state.cards.forEach(c => {
        const a = from.get(c.id), b = target.get(c.id); if (!a || !b) return;
        c.x = Math.round(a.x + (b.x - a.x) * e); c.y = Math.round(a.y + (b.y - a.y) * e);
        const el = store.cardEls.get(c.id); if (!el) return;
        const pos = `translate(${c.x}px, ${c.y}px)`;
        el.style.transform = pos; el.style.setProperty('--pos', pos);
      });
      renderLinks();
      if (t < 1) requestAnimationFrame(step); else { animateCards.running = false; done(); }
    };
    requestAnimationFrame(step);
  }
  function undoTidy() {
    if (!store.tidyUndo || store.readOnly) return;
    const snap = store.tidyUndo; store.tidyUndo = null;
    const restored = restoreTidy(snap, store.state.links, id => !!cardById(id));
    const target = restored.target;
    store.state.links = restored.links;
    hideToast();
    animateCards(target, () => { renderLinks(); scheduleSave(); });
  }
  const toast = $('#toast');
  function showToast(text, withUndo) {
    $('#toast-text').textContent = text;
    $('#toast-undo').hidden = !withUndo;
    toast.hidden = false;
    clearTimeout(toast._t);
    toast._t = setTimeout(hideToast, 9000);
  }
  function hideToast() { toast.hidden = true; clearTimeout(toast._t); }
  $('#toast-undo').addEventListener('click', undoTidy);
  $('#tidy').addEventListener('click', tidyBoard);

  /* ---------- card drag + resize ---------- */
  function startCardDrag(e, id, el) {
    const card = cardById(id); if (!card) return;
    const sx = e.clientX, sy = e.clientY, ox = card.x, oy = card.y;
    let moved = false;
    el.style.zIndex = ++store.zTop;
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const dx = (ev.clientX - sx) / store.view.k, dy = (ev.clientY - sy) / store.view.k;
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      if (!moved) { moved = true; store.dragCardId = id; el.classList.add('dragging'); beginFrameDrop([id]); }
      card.x = Math.round(ox + dx); card.y = Math.round(oy + dy);
      const pos = `translate(${card.x}px, ${card.y}px)`;
      el.style.transform = pos; el.style.setProperty('--pos', pos);
      trackFrameDrop(ev);
      renderLinks();
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.classList.remove('dragging');
      if (moved) { store.dragCardId = null; endFrameDrop(); refreshHighlights(); scheduleSave(); }
      maybeApplyPending();
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  function startGroupDrag(e, ids, el, collapseOnClick) {
    const id = el.dataset.id;
    const cards = ids.map(cardById).filter(Boolean);
    const start = new Map(cards.map(c => [c.id, { x: c.x, y: c.y }]));
    const sx = e.clientX, sy = e.clientY;
    let moved = false;
    cards.forEach(c => { const ce = store.cardEls.get(c.id); if (ce) ce.style.zIndex = ++store.zTop; });
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      if (!moved) { moved = true; store.dragCardId = id; cards.forEach(c => { const ce = store.cardEls.get(c.id); if (ce) ce.classList.add('dragging'); }); beginFrameDrop(cards.map(c => c.id)); }
      const dx = (ev.clientX - sx) / store.view.k, dy = (ev.clientY - sy) / store.view.k;
      cards.forEach(c => {
        const p = start.get(c.id);
        c.x = Math.round(p.x + dx); c.y = Math.round(p.y + dy);
        const ce = store.cardEls.get(c.id); if (!ce) return;
        const pos = `translate(${c.x}px, ${c.y}px)`;
        ce.style.transform = pos; ce.style.setProperty('--pos', pos);
      });
      trackFrameDrop(ev);
      renderLinks();
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      cards.forEach(c => { const ce = store.cardEls.get(c.id); if (ce) ce.classList.remove('dragging'); });
      if (moved) { store.dragCardId = null; endFrameDrop(); refreshHighlights(); scheduleSave(); }
      else if (collapseOnClick) setSelected({ type: 'card', id });
      maybeApplyPending();
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  function startMarquee(e) {
    e.preventDefault();
    const base = new Set(store.multi.size ? store.multi : (store.selected && store.selected.type === 'card' ? [store.selected.id] : []));
    const sx = e.clientX, sy = e.clientY, vr = viewport.getBoundingClientRect();
    viewport.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const x1 = Math.min(sx, ev.clientX), y1 = Math.min(sy, ev.clientY), x2 = Math.max(sx, ev.clientX), y2 = Math.max(sy, ev.clientY);
      marquee.style.left = (x1 - vr.left) + 'px'; marquee.style.top = (y1 - vr.top) + 'px';
      marquee.style.width = (x2 - x1) + 'px'; marquee.style.height = (y2 - y1) + 'px';
      marquee.hidden = false;
      const a = toWorld(x1, y1), b = toWorld(x2, y2);
      const hits = store.state.cards.filter(c => { const r = rectOf(c.id); return r.x < b.x && r.x + r.w > a.x && r.y < b.y && r.y + r.h > a.y; }).map(c => c.id);
      store.multi = new Set([...base, ...hits]);
      store.selected = null;
      store.cardEls.forEach(ce => ce.classList.remove('selected'));
      paintMulti(); refreshHighlights();
    };
    const up = () => {
      viewport.removeEventListener('pointermove', move); viewport.removeEventListener('pointerup', up); viewport.removeEventListener('pointercancel', up);
      marquee.hidden = true;
      if (store.multi.size === 1) setMulti(store.multi); else refreshHighlights();
    };
    viewport.addEventListener('pointermove', move); viewport.addEventListener('pointerup', up); viewport.addEventListener('pointercancel', up);
  }
  function startResize(e, id, el, handle) {
    e.preventDefault(); e.stopPropagation();
    const card = cardById(id); if (!card) return;
    const sx = e.clientX, sy = e.clientY, w0 = el.offsetWidth, h0 = el.offsetHeight;
    let moved = false;
    el.style.zIndex = ++store.zTop;
    handle.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 2) return;
      if (!moved) { moved = true; store.resizingId = id; el.classList.add('resizing'); document.body.classList.add('resizing'); }
      card.w = Math.round(Math.min(card.image ? IMG_MAX_W : MAX_W, Math.max(MIN_W, w0 + (ev.clientX - sx) / store.view.k)));
      card.h = Math.round(Math.max(60, h0 + (ev.clientY - sy) / store.view.k));
      sizeCardEl(el, card);
      el.querySelectorAll('textarea').forEach(autosize);
      renderLinks();
    };
    const up = () => {
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      el.classList.remove('resizing'); document.body.classList.remove('resizing');
      if (moved) {
        if (card.h && el.offsetHeight > card.h + 1) card.h = el.offsetHeight;
        store.resizingId = null; refreshHighlights(); scheduleSave();
      }
      maybeApplyPending();
    };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  }

  /* ---------- connecting ---------- */
  function dragLine(e, capEl, fromId, fromSide, onDrop, fromPin) {
    e.preventDefault(); e.stopPropagation();
    const temp = svgEl('path', 'link-temp', frontSvg), dot = svgEl('circle', 'temp-dot', frontSvg);
    dot.setAttribute('r', '4');
    store.connecting = { from: fromId, target: null, side: null };
    document.body.classList.add('connecting');
    capEl.setPointerCapture(e.pointerId);
    const clearHot = () => {
      const el = store.connecting.target && store.cardEls.get(store.connecting.target);
      if (el) { el.classList.remove('drop-target'); el.querySelectorAll('.anchor.hot').forEach(a => a.classList.remove('hot')); }
    };
    const track = (ev) => {
      const p = toWorld(ev.clientX, ev.clientY);
      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      const tEl = hit && hit.closest ? hit.closest('.card') : null;
      const tid = tEl && tEl.dataset.id !== fromId ? tEl.dataset.id : null;
      if (tid !== store.connecting.target) { clearHot(); store.connecting.target = tid; if (tid) store.cardEls.get(tid).classList.add('drop-target'); }
      const ra = rectOf(fromId), fr = fromPin ? pinRect(fromId, fromPin) : null;
      const pa = fr ? pinAnchor(fr, p.x, p.y) : sidePoint(ra, fromSide || facing(ra, p.x, p.y));
      let geo;
      if (tid) {
        const rb = rectOf(tid), side = nearestSide(rb, p.x, p.y);
        store.connecting.side = side;
        const pinHit = hit.closest('[data-pin]');
        const tp = pinHit && tEl.contains(pinHit) ? pinHit.dataset.pin : null;
        const tr = tp ? pinRect(tid, tp) : null;
        store.connecting.pin = tr ? tp : null;
        store.cardEls.get(tid).querySelectorAll('.anchor').forEach(a => a.classList.toggle('hot', !tr && a.dataset.side === side));
        const pb = tr ? pinAnchor(tr, pa.x, pa.y) : sidePoint(rb, side);
        geo = { ...curve(pa, pb, pb), pb };
      } else {
        store.connecting.side = null; store.connecting.pin = null;
        geo = { ...curve(pa, { x: p.x, y: p.y }, null), pb: p };
      }
      temp.setAttribute('d', geo.d);
      dot.setAttribute('cx', geo.pb.x); dot.setAttribute('cy', geo.pb.y);
    };
    track(e);
    refreshHighlights();
    const end = (cancel) => {
      capEl.removeEventListener('pointermove', track); capEl.removeEventListener('pointerup', up); capEl.removeEventListener('pointercancel', cancelFn);
      window.removeEventListener('keydown', esc, true);
      const target = store.connecting.target, side = store.connecting.side, tpin = store.connecting.pin || null;
      clearHot();
      temp.remove(); dot.remove();
      store.connecting = null;
      document.body.classList.remove('connecting');
      if (!cancel && target && side) onDrop(target, side, tpin); else refreshHighlights();
      maybeApplyPending();
    };
    const up = () => end(false);
    const cancelFn = () => end(true);
    const esc = (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); try { capEl.releasePointerCapture(e.pointerId); } catch (x) {} end(true); } };
    capEl.addEventListener('pointermove', track); capEl.addEventListener('pointerup', up); capEl.addEventListener('pointercancel', cancelFn);
    window.addEventListener('keydown', esc, true);
  }
  function startConnect(e, fromId, anchorEl) {
    const side = anchorEl.dataset.side;
    dragLine(e, anchorEl, fromId, side, (target, targetSide, tpin) => addLink(fromId, target, side, targetSide, null, tpin));
  }

  /* ---------- card events (delegated) ---------- */
  cardsLayer.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.card'); if (!el) return;
    e.stopPropagation();
    closeBoardPanel();
    const id = el.dataset.id;
    if (store.editingTag && !e.target.closest('.tag')) closeTagPop();
    if (e.target.closest('.anchor')) { if (!store.readOnly && e.button === 0) startConnect(e, id, e.target.closest('.anchor')); return; }
    const pinT = e.target.closest('.pin'), boxT = e.target.closest('.img-box');
    if (!store.readOnly && e.button === 0 && store.annotating === id && boxT && !e.target.closest('button') && !e.shiftKey) {
      if (!(store.selected && store.selected.type === 'card' && store.selected.id === id)) setSelected({ type: 'card', id });
      startAnnotate(e, id, el, pinT); return;
    }
    if (pinT && !store.readOnly && e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (!(store.selected && store.selected.type === 'card' && store.selected.id === id)) setSelected({ type: 'card', id });
      startPinConnect(e, id, pinT); return;
    }
    const onContent = !!e.target.closest('textarea, button, .resize');
    if ((e.shiftKey || e.ctrlKey || e.metaKey) && !store.readOnly && e.button === 0 && !onContent) {
      e.preventDefault();
      const set = new Set(store.multi.size ? store.multi : (store.selected && store.selected.type === 'card' ? [store.selected.id] : []));
      if (set.has(id)) set.delete(id); else set.add(id);
      if (!set.size) setSelected(null); else setMulti(set);
      if (store.multi.size > 1 && store.multi.has(id)) startGroupDrag(e, [...store.multi], el, false);
      return;
    }
    if (store.multi.size > 1 && store.multi.has(id) && !store.readOnly && e.button === 0 && !onContent) {
      if (document.activeElement && cardsLayer.contains(document.activeElement)) document.activeElement.blur();
      startGroupDrag(e, [...store.multi], el, true);
      return;
    }
    if (!(store.selected && store.selected.type === 'card' && store.selected.id === id)) setSelected({ type: 'card', id });
    if (store.readOnly || e.button !== 0) return;
    if (e.target.closest('.resize')) { startResize(e, id, el, e.target.closest('.resize')); return; }
    if (e.target.closest('textarea, button')) return;
    if (document.activeElement && el.contains(document.activeElement)) document.activeElement.blur();
    startCardDrag(e, id, el);
  });
  cardsLayer.addEventListener('dblclick', (e) => {
    const ibox = e.target.closest('.img-box');
    if (ibox && !store.readOnly && !e.target.closest('button')) { const cid = ibox.closest('.card').dataset.id; if (store.annotating !== cid) setAnnotating(cid); return; }
    const handle = e.target.closest('.resize'); if (!handle || store.readOnly) return;
    e.stopPropagation();
    const card = cardById(handle.closest('.card').dataset.id); if (!card) return;
    delete card.w; delete card.h;
    updateCardEl(card); renderLinks(); scheduleSave();
  });
  cardsLayer.addEventListener('input', (e) => {
    const t = e.target; if (t.tagName !== 'TEXTAREA') return;
    const card = cardById(t.closest('.card').dataset.id); if (!card) return;
    if (t.classList.contains('pn-text')) {
      const m = pinOf(card.id, t.closest('.pn').dataset.pin); if (!m) return;
      m.note = t.value.slice(0, 500); autosize(t); renderLinks(); scheduleSave(); return;
    }
    if (t.classList.contains('title')) card.title = t.value.replace(/\n/g, ' ');
    else card.desc = t.value;
    autosize(t);
    renderLinks();
    scheduleSave();
  });
  cardsLayer.addEventListener('keydown', (e) => {
    if (e.target.classList.contains('title') && e.key === 'Enter') { e.preventDefault(); e.target.closest('.card').querySelector('.desc').focus(); }
    if (e.target.tagName === 'TEXTAREA' && e.key === 'Escape') { e.preventDefault(); e.target.blur(); }
    if (e.target.classList.contains('pn-text') && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.blur(); }
  });
  cardsLayer.addEventListener('focusout', (e) => { setTimeout(maybeApplyPending, 0); if (e.target.classList.contains('desc')) requestAnimationFrame(renderLinks); });
  cardsLayer.addEventListener('focusin', (e) => { if (e.target.classList.contains('desc')) requestAnimationFrame(renderLinks); });
  cardsLayer.addEventListener('pointerover', (e) => {
    const t = e.target.closest ? e.target.closest('[data-pin]') : null;
    if (t) setHotPin(t.closest('.card'), t.dataset.pin); else if (store.hoverPin) setHotPin(null, null);
  });
  cardsLayer.addEventListener('pointerleave', () => { if (store.hoverPin) setHotPin(null, null); });
  function copyRef(card, pin) {
    const ref = '#' + card.num + (pin ? '.' + pin.n : '');
    const t = document.createElement('textarea'); t.value = ref; t.style.position = 'fixed'; t.style.opacity = '0';
    document.body.appendChild(t); t.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (x) { ok = false; }
    t.remove();
    if (ok) { showToast('Copied ' + ref, false); return; }
    const blocked = () => showToast('Card ' + ref + ' (copy blocked here)', false);
    if (!navigator.clipboard || !navigator.clipboard.writeText) { blocked(); return; }
    let settled = false;
    const late = setTimeout(() => { if (!settled) blocked(); }, 800);
    navigator.clipboard.writeText(ref).then(() => { settled = true; clearTimeout(late); showToast('Copied ' + ref, false); }, () => { settled = true; clearTimeout(late); blocked(); });
  }
  function goToCard(card) {
    const el = store.cardEls.get(card.id); if (!el) return;
    const vr = viewport.getBoundingClientRect();
    store.view.x = vr.width / 2 - (card.x + el.offsetWidth / 2) * store.view.k;
    store.view.y = vr.height / 2 - (card.y + el.offsetHeight / 2) * store.view.k;
    applyView();
    setSelected({ type: 'card', id: card.id });
    el.style.zIndex = ++store.zTop;
  }
  cardsLayer.addEventListener('click', (e) => {
    const el = e.target.closest('.card'); if (!el) return;
    const card = cardById(el.dataset.id); if (!card) return;
    if (e.target.closest('.card-num')) { copyRef(card); return; }
    if (e.target.closest('.desc-more')) { toggleDesc(el, !el.classList.contains('desc-open')); return; }
    if (e.target.closest('.pn-n')) { copyRef(card, pinOf(card.id, e.target.closest('.pn').dataset.pin)); return; }
    if (e.target.closest('.notes-more')) { el.classList.toggle('notes-open'); renderImage(el, card); renderLinks(); return; }
    if (store.readOnly) return;
    if (e.target.closest('.check')) { card.done = !card.done; updateCardEl(card); scheduleSave(); return; }
    if (e.target.closest('.card-del')) { deleteCard(card.id); return; }
    if (e.target.closest('.annot-btn')) { setAnnotating(store.annotating === card.id ? null : card.id); return; }
    if (e.target.closest('.pn-del')) { deletePin(card.id, e.target.closest('.pn').dataset.pin); return; }
    if (e.target.closest('.card-out')) { takeOutOfFrame(store.multi.has(card.id) ? [...store.multi] : [card.id]); return; }
    if (e.target.closest('.tag-add')) {
      const tag = { id: uid(), prop: cardType(card) ? 'custom' : 'type', label: '', color: PALETTE[card.tags.length % PALETTE.length] };
      card.tags.push(tag); updateCardEl(card); renderLinks();
      openTagPop(card.id, tag.id); return;
    }
    const chip = e.target.closest('.tag');
    if (chip) openTagPop(card.id, chip.dataset.tag);
  });

  /* ---------- tag popover ---------- */
  PALETTE.forEach(c => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'swatch'; b.style.setProperty('--sw', c); b.dataset.color = c;
    b.setAttribute('role', 'radio'); b.setAttribute('aria-label', 'Color ' + c);
    popSwatches.appendChild(b);
  });
  const customWrap = document.createElement('label');
  customWrap.className = 'swatch custom'; customWrap.title = 'Custom color';
  customWrap.innerHTML = '<input type="color" id="tag-color-custom" aria-label="Custom color">';
  popSwatches.appendChild(customWrap);
  const customInput = customWrap.querySelector('input');
  const propSeg = $('#tag-prop'), typeList = $('#type-list'), customFields = $('#custom-fields');
  TYPES.forEach(([name, color]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'tag'; b.dataset.type = name; b.setAttribute('role', 'radio');
    b.style.setProperty('--tc', color); b.textContent = name;
    typeList.appendChild(b);
  });
  let popMode = 'custom';
  function syncPopMode(mode) {
    popMode = mode;
    propSeg.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(b.dataset.prop === mode)));
    typeList.hidden = mode !== 'type'; customFields.hidden = mode !== 'custom';
    const ct = currentTag();
    typeList.querySelectorAll('button').forEach(b => b.setAttribute('aria-checked', String(!!ct && !!ct.tag && ct.tag.prop === 'type' && ct.tag.label === b.dataset.type)));
  }
  propSeg.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-prop]'); if (!b) return;
    const ct = currentTag(); if (!ct || !ct.tag) return;
    if (b.dataset.prop === 'custom' && ct.tag.prop === 'type') updateTag({ prop: 'custom' });
    syncPopMode(b.dataset.prop);
    placePop();
    if (b.dataset.prop === 'custom') requestAnimationFrame(() => { popLabel.focus(); popLabel.select(); });
  });
  typeList.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-type]'); if (!b) return;
    const ct = currentTag(); if (!ct || !ct.tag) return;
    const t = typeOf(b.dataset.type);
    ct.card.tags = ct.card.tags.filter(x => x.id === ct.tag.id || x.prop !== 'type');
    Object.assign(ct.tag, { prop: 'type', label: t.name, color: t.color });
    updateCardEl(ct.card); renderLinks(); renderFilter();
    closeTagPop();
  });

  function currentTag() {
    if (!store.editingTag) return null;
    const c = cardById(store.editingTag.cardId);
    return c ? { card: c, tag: c.tags.find(t => t.id === store.editingTag.tagId) } : null;
  }
  function placePop() {
    const ct = currentTag(); if (!ct || !ct.tag || !store.cardEls.get(ct.card.id)) return;
    const chip = store.cardEls.get(ct.card.id).querySelector(`.tag[data-tag="${ct.tag.id}"]`);
    const r = (chip || store.cardEls.get(ct.card.id)).getBoundingClientRect();
    const pw = 236, ph = pop.offsetHeight || 190;
    const left = Math.min(Math.max(8, r.left), window.innerWidth - pw - 8);
    let top = r.bottom + 8;
    if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 8);
    pop.style.left = left + 'px'; pop.style.top = top + 'px';
  }
  function syncPopSwatches(color) {
    popSwatches.querySelectorAll('.swatch[data-color]').forEach(s => s.setAttribute('aria-checked', String(s.dataset.color.toLowerCase() === color.toLowerCase())));
    customInput.value = color;
  }
  function openTagPop(cardId, tagId) {
    if (store.readOnly) return;
    store.editingTag = { cardId, tagId };
    const ct = currentTag(); if (!ct || !ct.tag) { store.editingTag = null; return; }
    popLabel.value = ct.tag.label;
    syncPopSwatches(ct.tag.color);
    syncPopMode(ct.tag.prop === 'type' ? 'type' : 'custom');
    pop.hidden = false;
    placePop();
    if (popMode === 'custom') requestAnimationFrame(() => { popLabel.focus(); popLabel.select(); });
  }
  function closeTagPop(skipSave) {
    if (!store.editingTag) return;
    const ct = currentTag();
    if (ct && ct.tag && !ct.tag.label.trim()) {
      ct.card.tags = ct.card.tags.filter(t => t.id !== ct.tag.id);
      updateCardEl(ct.card); renderLinks();
    }
    store.editingTag = null; pop.hidden = true;
    renderFilter();
    if (!skipSave) scheduleSave();
    maybeApplyPending();
  }
  function updateTag(patch) {
    const ct = currentTag(); if (!ct || !ct.tag) return;
    Object.assign(ct.tag, patch);
    updateCardEl(ct.card); renderLinks(); placePop();
    scheduleSave();
  }
  popLabel.addEventListener('input', () => updateTag({ label: popLabel.value }));
  popLabel.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); closeTagPop(); } });
  popSwatches.addEventListener('click', (e) => { const s = e.target.closest('.swatch[data-color]'); if (s) { updateTag({ color: s.dataset.color }); syncPopSwatches(s.dataset.color); } });
  customInput.addEventListener('input', () => { updateTag({ color: customInput.value }); syncPopSwatches(customInput.value); });
  $('#tag-done').addEventListener('click', () => closeTagPop());
  $('#tag-remove').addEventListener('click', () => {
    const ct = currentTag(); if (!ct) return;
    ct.card.tags = ct.card.tags.filter(t => t.id !== store.editingTag.tagId);
    updateCardEl(ct.card); renderLinks();
    store.editingTag = null; pop.hidden = true; scheduleSave(); maybeApplyPending();
  });
  pop.addEventListener('pointerdown', (e) => e.stopPropagation());
  document.addEventListener('pointerdown', (e) => {
    if (store.editingTag && !pop.contains(e.target) && !e.target.closest('.tag')) closeTagPop();
    if (!boardPanel.hidden && !boardPanel.contains(e.target) && !boardBtn.contains(e.target)) closeBoardPanel();
  }, true);

  /* ---------- history ---------- */
  const undoBtn = $('#undo'), redoBtn = $('#redo');
  function syncHistUI() {
    undoBtn.disabled = store.readOnly || !store.loaded || !(store.history.undo.length || store.histTimer);
    redoBtn.disabled = store.readOnly || !store.loaded || !store.history.redo.length;
  }
  function histReset() {
    clearTimeout(store.histTimer); store.histTimer = null;
    store.history = resetHistory(snapState(store.state));
    syncHistUI();
  }
  function histCheckpoint() {
    clearTimeout(store.histTimer); store.histTimer = null;
    commit(store.history, snapState(store.state));
    syncHistUI();
  }
  function histTouch() {
    if (store.histMuted) return;
    clearTimeout(store.histTimer);
    store.histTimer = setTimeout(histCheckpoint, 500);
    syncHistUI();
  }
  // v1-quirk: unlike histCheckpoint, doesn't clear a pending checkpoint timer.
  // Invisible today: the only caller, applyRemote, runs histCheckpoint first,
  // which clears it. It matters only if another caller is added.
  function histRemote() {
    commit(store.history, snapState(store.state));
    syncHistUI();
  }
  function histApply(json) {
    if (store.editingTag) closeTagPop(true);
    if (store.labelEdit) endLabelEdit(false);
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    store.state = clean(JSON.parse(json));
    store.selected = null; store.multi.clear(); store.hoverCard = null; store.hoverLink = null;
    store.tidyUndo = null; hideToast();
    syncAll();
    // v1-quirk: recomputed after syncAll, never the applied string: rendering
    // can change the board (T9), and a stale snap would make the next
    // checkpoint push a non-change and wipe redo.
    store.history.snap = snapState(store.state);
    store.histMuted = true; scheduleSave(); store.histMuted = false;
    syncHistUI();
  }
  const histBusy = () => !!(store.dragCardId || store.frameDragId || store.resizingId || store.connecting);
  function undo() {
    if (store.readOnly || !store.loaded || histBusy()) return;
    histCheckpoint();
    const prev = undoStep(store.history);
    if (prev === null) return;
    // v1-quirk: a histPush inside histApply replaces the redo array; putting
    // the old one back keeps the redo entries. Relies on histPush replacing,
    // not emptying, the array.
    const keep = store.history.redo;
    histApply(prev);
    store.history.redo = keep; syncHistUI();
  }
  function redo() {
    if (store.readOnly || !store.loaded || histBusy()) return;
    histCheckpoint();
    const next = redoStep(store.history);
    if (next === null) return;
    const keep = store.history.redo;
    histApply(next);
    store.history.redo = keep; syncHistUI();
  }
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);

  /* ---------- tag filter ---------- */
  const filterBox = $('#tag-filter'), filterInput = $('#filter-input'), filterMenu = $('#filter-menu'), filterChips = $('#filter-chips'), filterCount = $('#filter-count');
  let filterActive = 0;
  function renderFilter() {
    store.filterKeys = new Set(store.filterTags.map(t => t.key));
    filterChips.textContent = '';
    store.filterTags.forEach(t => {
      const chip = document.createElement('span');
      chip.className = 'tag'; chip.style.setProperty('--tc', t.color);
      chip.title = (t.prop === 'type' ? 'Type: ' : 'Custom: ') + t.label;
      const lab = document.createElement('span'); lab.className = 'tag-label'; lab.textContent = t.label;
      const x = document.createElement('button'); x.type = 'button'; x.className = 'chip-x'; x.dataset.key = t.key;
      x.setAttribute('aria-label', 'Remove filter ' + t.label);
      x.innerHTML = '<svg viewBox="0 0 9 9"><path d="M2 2l5 5M7 2L2 7"/></svg>';
      chip.append(lab, x);
      filterChips.appendChild(chip);
    });
    let n = 0;
    store.cardEls.forEach((el, id) => { const c = cardById(id); const on = !!c && matchesFilter(c, store.filterKeys); if (on) n++; el.classList.toggle('match', on); });
    filterCount.textContent = store.filterKeys.size ? plural(n, 'card', 'cards') : '';
    filterBox.classList.toggle('active', store.filterKeys.size > 0);
    filterInput.placeholder = store.filterKeys.size ? 'Add tag' : 'Filter by tag or #number';
    if (!filterMenu.hidden) renderFilterMenu();
  }
  function renderFilterMenu() {
    const opts = filterOptions(store.state.cards, store.filterKeys, filterInput.value);
    filterActive = Math.min(filterActive, Math.max(0, opts.length - 1));
    filterMenu.textContent = '';
    const target = numQuery(filterInput.value, store.state.cards);
    if (target) {
      const g = document.createElement('div'); g.className = 'filter-goto';
      const b = document.createElement('b');
      b.textContent = target.pin ? '#' + target.card.num + '.' + target.pin.n + ' ' + (target.pin.note || 'Marker ' + target.pin.n) : '#' + target.card.num + ' ' + (target.card.title || 'Untitled card');
      g.append('Enter: go to ', b);
      filterMenu.appendChild(g);
    }
    if (!opts.length) {
      const p = document.createElement('div'); p.className = 'filter-empty';
      p.textContent = boardTags(store.state.cards).length ? 'No other tags match' : 'No tags on this board yet';
      filterMenu.appendChild(p); return;
    }
    let lastProp = null;
    opts.forEach((t, i) => {
      if (t.prop !== lastProp) { lastProp = t.prop; const h = document.createElement('h3'); h.textContent = t.prop === 'type' ? 'Type' : 'Custom'; filterMenu.appendChild(h); }
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'filter-opt' + (i === filterActive ? ' on' : ''); b.dataset.key = t.key;
      const chip = document.createElement('span'); chip.className = 'tag'; chip.style.setProperty('--tc', t.color);
      const lab = document.createElement('span'); lab.className = 'tag-label'; lab.textContent = t.label; chip.appendChild(lab);
      const cnt = document.createElement('small'); cnt.textContent = t.count;
      b.append(chip, cnt);
      filterMenu.appendChild(b);
    });
  }
  function openFilterMenu() { filterActive = 0; filterMenu.hidden = false; renderFilterMenu(); }
  function closeFilterMenu() { filterMenu.hidden = true; }
  function addFilter(key) {
    const t = boardTags(store.state.cards).find(x => x.key === key); if (!t || store.filterKeys.has(key)) return;
    store.filterTags.push({ key: t.key, prop: t.prop, label: t.label, color: t.color });
    filterInput.value = ''; filterActive = 0;
    renderFilter();
  }
  function removeFilter(key) { store.filterTags = store.filterTags.filter(t => t.key !== key); renderFilter(); }
  filterBox.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) { e.preventDefault(); filterInput.focus(); } });
  filterInput.addEventListener('focus', openFilterMenu);
  filterInput.addEventListener('input', () => { filterActive = 0; filterMenu.hidden = false; renderFilterMenu(); });
  filterInput.addEventListener('keydown', (e) => {
    const opts = filterOptions(store.state.cards, store.filterKeys, filterInput.value);
    if (e.key === 'ArrowDown') { e.preventDefault(); filterActive = Math.min(opts.length - 1, filterActive + 1); renderFilterMenu(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); filterActive = Math.max(0, filterActive - 1); renderFilterMenu(); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const target = numQuery(filterInput.value, store.state.cards);
      if (target) { filterInput.value = ''; closeFilterMenu(); filterInput.blur(); goToCard(target.card); if (target.pin) flashPin(target.card, target.pin); }
      else if (opts[filterActive]) addFilter(opts[filterActive].key);
    }
    else if (e.key === 'Backspace' && !filterInput.value && store.filterTags.length) { removeFilter(store.filterTags[store.filterTags.length - 1].key); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (filterInput.value) { filterInput.value = ''; renderFilterMenu(); } else { closeFilterMenu(); filterInput.blur(); } }
  });
  filterInput.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== filterInput) closeFilterMenu(); }, 0));
  filterMenu.addEventListener('pointerdown', (e) => e.preventDefault());
  filterMenu.addEventListener('click', (e) => { const b = e.target.closest('.filter-opt'); if (b) { addFilter(b.dataset.key); filterInput.focus(); } });
  filterChips.addEventListener('click', (e) => { const x = e.target.closest('.chip-x'); if (x) removeFilter(x.dataset.key); });

  /* ---------- boards ---------- */
  const ICON_EDIT = '<svg viewBox="0 0 14 14"><path d="M9.5 2.5l2 2L5 11l-2.5.5L3 9z"/></svg>';
  const ICON_DEL = '<svg viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5"/></svg>';
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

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
  const ioMsg = $('#io-msg');
  function ioNote(text, kind) { ioMsg.textContent = text; ioMsg.dataset.kind = kind || ''; }
  function snapshotAll() {
    return sortedBoards().map(b => b.id === store.currentId
      ? { id: b.id, name: store.meta.name, createdAt: store.meta.createdAt, ...clean(store.state) }
      : { id: b.id, name: b.name, createdAt: b.createdAt, ...clean(b.data || {}) });
  }
  $('#export-boards').addEventListener('click', async () => {
    const list = snapshotAll();
    ioNote('Preparing export\u2026');
    const { images, missing } = await collectImages(list);
    const body = { app: 'tether-board', format: 1, exportedAt: new Date().toISOString(), boards: list };
    if (Object.keys(images).length) body.images = images;
    const payload = JSON.stringify(body, null, 2);
    if (missing) setTimeout(() => ioNote(plural(missing, 'image', 'images') + ' couldn\u2019t be included.', 'error'), 2500);
    const filename = 'tether-boards-' + new Date().toISOString().slice(0, 10) + '.json';
    const n = plural(list.length, 'board', 'boards');
    if (store.downloadsCap) {
      try { await store.downloadsCap.save({ filename, data: payload }); ioNote('Exported ' + n + ' to ' + filename + '.'); }
      catch (err) {
        const code = err && err.code;
        if (code === 'declined') ioNote('Export cancelled.');
        else if (code === 'rate_limited') ioNote('Another save is open. Try again in a moment.', 'error');
        else ioNote('Export isn’t available in this view. Open the board in a browser to export.', 'error');
      }
      return;
    }
    if (window.claude && typeof window.claude.use === 'function') { ioNote('Export isn’t available in this view.', 'error'); return; }
    const url = URL.createObjectURL(new Blob([payload], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    ioNote('Exported ' + n + ' to ' + filename + '.');
  });
  $('#clean-images').addEventListener('click', (e) => cleanImages(e.currentTarget));
  $('#import-file').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file || store.readOnly) return;
    if (file.size > 96 * 1024 * 1024) { ioNote('That file is too large to be a Tether export.', 'error'); return; }
    let parsed;
    try { parsed = JSON.parse(await file.text()); } catch (err) { ioNote('That file isn’t valid JSON.', 'error'); return; }
    const incoming = parsed && parsed.app === 'tether-board' && Array.isArray(parsed.boards) ? parsed.boards : null;
    if (!incoming || !incoming.length) { ioNote('No Tether boards found in that file.', 'error'); return; }
    if (parsed.images) {
      ioNote('Importing images\u2026');
      const imgMap = await importImages(parsed.images);
      incoming.forEach(src => { if (src && Array.isArray(src.cards)) src.cards.forEach(c => { if (c && c.image && imgMap.has(c.image.asset)) c.image.asset = imgMap.get(c.image.asset); }); });
    }
    const names = new Set([...store.boards.values()].map(b => b.name));
    const created = [];
    ioNote('Importing ' + plural(incoming.length, 'board', 'boards') + '…');
    for (let i = 0; i < incoming.length; i++) {
      const src = incoming[i] || {};
      const keepId = typeof src.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(src.id) && !store.boards.has(src.id);
      const id = keepId ? src.id : uid();
      let name = nameOf(src);
      if (names.has(name)) name = (name + ' (imported)').slice(0, 80);
      names.add(name);
      const createdAt = Date.now() + i;
      const json = bodyOf(name, createdAt, src);
      store.boards.set(id, { id, name, createdAt, data: JSON.parse(json), unsaved: true });
      try { await writeBoard(id, json); created.push(id); }
      catch (err) { store.boards.delete(id); handleWriteError(err, () => {}); ioNote('Import stopped after ' + plural(created.length, 'board', 'boards') + '.', 'error'); renderBoardUI(); return; }
    }
    ioNote('Imported ' + plural(created.length, 'board', 'boards') + '.');
    renderBoardUI();
    if (created[0]) { await openBoard(created[0]); }
  });

  window.addEventListener('hashchange', () => {
    const m = location.hash.match(/^#b-([A-Za-z0-9_-]+)$/);
    if (m && store.boards.has(m[1]) && m[1] !== store.currentId) openBoard(m[1]);
  });

  /* ---------- canvas: pan, pinch, wheel, create ---------- */
  const pointers = new Map();
  let pan = null, pinch = null;
  const isBackground = (t) => t === viewport || t === world || t === cardsLayer || t === backSvg || (t.closest && t.closest('#links-back') && !t.classList.contains('link-hit'));
  viewport.addEventListener('pointerdown', (e) => {
    const hitLink = e.target.classList && e.target.classList.contains('link-hit');
    if (hitLink) { setSelected({ type: 'link', id: e.target.dataset.link }); return; }
    if (!isBackground(e.target)) return;
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    if (e.shiftKey && !store.readOnly && e.button === 0 && e.pointerType !== 'touch') { startMarquee(e); return; }
    if (store.selected || store.multi.size) setSelected(null);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    viewport.setPointerCapture(e.pointerId);
    if (pointers.size === 1) { pan = { x: e.clientX, y: e.clientY, vx: store.view.x, vy: store.view.y }; viewport.classList.add('panning'); }
    else if (pointers.size === 2) {
      const [p1, p2] = [...pointers.values()];
      pinch = { d: Math.hypot(p2.x - p1.x, p2.y - p1.y), k: store.view.k };
      pan = null;
    }
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const [p1, p2] = [...pointers.values()];
      const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      zoomAt((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, (pinch.k * d / pinch.d) / store.view.k);
    } else if (pan) {
      store.view.x = pan.vx + (e.clientX - pan.x); store.view.y = pan.vy + (e.clientY - pan.y); applyView();
    }
  });
  const endPointer = (e) => {
    pointers.delete(e.pointerId);
    if (pointers.size < 2) pinch = null;
    if (pointers.size === 0) { pan = null; viewport.classList.remove('panning'); }
  };
  viewport.addEventListener('pointerup', endPointer);
  viewport.addEventListener('pointercancel', endPointer);
  viewport.addEventListener('dblclick', (e) => {
    if (!isBackground(e.target) || store.readOnly || !store.loaded) return;
    const p = toWorld(e.clientX, e.clientY);
    addCard(p.x - CARD_W / 2, p.y - 24);
  });
  viewport.addEventListener('wheel', (e) => {
    if (e.target.closest && e.target.closest('textarea') && !e.ctrlKey) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0045));
    else { store.view.x -= e.deltaX; store.view.y -= e.deltaY; applyView(); }
    if (store.editingTag) placePop();
  }, { passive: false });

  /* ---------- toolbar + keys ---------- */
  $('#new-card').addEventListener('click', addCardAtCenter);
  $('#add-image').addEventListener('click', () => $('#image-file').click());
  $('#image-file').addEventListener('change', (e) => { const files = [...(e.target.files || [])]; e.target.value = ''; if (files.length) addImageFiles(files); });
  viewport.addEventListener('pointermove', (e) => { store.lastClient = { x: e.clientX, y: e.clientY }; });
  window.addEventListener('paste', (e) => {
    const a = document.activeElement;
    if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT')) return;
    const items = [...((e.clipboardData && e.clipboardData.items) || [])];
    const files = items.filter(i => i.kind === 'file' && /^image\//.test(i.type)).map(i => i.getAsFile()).filter(Boolean);
    if (!files.length || store.readOnly || !store.loaded) return;
    e.preventDefault();
    const r = viewport.getBoundingClientRect();
    const inside = store.lastClient && store.lastClient.x >= r.left && store.lastClient.x <= r.right && store.lastClient.y >= r.top && store.lastClient.y <= r.bottom;
    addImageFiles(files, inside ? toWorld(store.lastClient.x, store.lastClient.y) : null);
  });
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  viewport.addEventListener('dragover', (e) => { if (!hasFiles(e) || store.readOnly) return; e.preventDefault(); viewport.classList.add('drop-image'); });
  viewport.addEventListener('dragleave', (e) => { if (e.target === viewport) viewport.classList.remove('drop-image'); });
  viewport.addEventListener('drop', (e) => {
    viewport.classList.remove('drop-image');
    if (!hasFiles(e) || store.readOnly) return;
    e.preventDefault();
    addImageFiles(e.dataTransfer.files, toWorld(e.clientX, e.clientY));
  });
  $('#empty-new').addEventListener('click', addCardAtCenter);
  const zoomCenter = (f) => { const r = viewport.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); };
  $('#zoom-in').addEventListener('click', () => zoomCenter(1.2));
  $('#zoom-out').addEventListener('click', () => zoomCenter(1 / 1.2));
  $('#zoom-level').addEventListener('click', () => zoomCenter(1 / store.view.k));
  $('#zoom-fit').addEventListener('click', () => fitAll());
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
  function drawAppIcon() {
    const s = 256, c = document.createElement('canvas');
    c.width = c.height = s;
    const g = c.getContext('2d');
    const rr = (x, y, w, h, r) => { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); };
    rr(8, 8, 240, 240, 56); g.fillStyle = '#14171c'; g.fill();
    g.lineWidth = 3; g.strokeStyle = '#272c34'; g.stroke();
    g.lineWidth = 12; g.lineCap = 'round';
    g.strokeStyle = '#2783de';
    g.beginPath(); g.moveTo(128, 90); g.bezierCurveTo(168, 90, 168, 166, 140, 166); g.stroke();
    rr(48, 56, 96, 68, 16); g.fillStyle = '#171a1f'; g.fill(); g.lineWidth = 10; g.strokeStyle = '#2783de'; g.stroke();
    rr(112, 136, 96, 68, 16); g.fillStyle = '#171a1f'; g.fill(); g.strokeStyle = '#8a919c'; g.stroke();
    g.beginPath(); g.arc(144, 90, 11, 0, Math.PI * 2); g.fillStyle = '#2783de'; g.fill();
    return c.toDataURL('image/png');
  }
  async function setupDesktop() {
    if (!(window.claude && typeof window.claude.use === 'function')) return;
    let desktop = null;
    try { desktop = await window.claude.use('desktop'); } catch (e) { return; }
    if (!desktop) return;
    if (desktop.window) {
      if (desktop.app && desktop.app.dock) desktop.app.dock.setIcon(drawAppIcon()).catch(() => {});
      return;
    }
    if (!desktop.install) return;
    const btn = $('#install-app'), label = btn.querySelector('span');
    const offer = (st) => {
      if (st === 'opened' || st === 'cancelled') return;
      const canOpen = st === 'installed' && typeof desktop.install.open === 'function';
      if (canOpen || st === 'available') {
        label.textContent = canOpen ? 'Open app' : 'Install app';
        btn.title = canOpen ? 'Open Tether in its own window' : 'Install Tether as an app on this computer';
        btn.dataset.mode = canOpen ? 'open' : 'install';
        btn.hidden = false;
      } else btn.hidden = true;
    };
    btn.addEventListener('click', () => {
      const call = btn.dataset.mode === 'open' ? desktop.install.open() : desktop.install.request();
      call.then((res) => {
        if (res === 'installed') return desktop.install.state().then(offer);
        offer(res);
      }).catch(() => {});
    });
    try { offer(await desktop.install.state()); } catch (e) {}
  }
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
