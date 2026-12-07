
(() => {
  const $ = (s) => document.querySelector(s);
  const viewport = $('#viewport'), world = $('#world'), cardsLayer = $('#cards');
  let multi = new Set();
  const marquee = $('#marquee'), backSvg = $('#links-back'), frontSvg = $('#links-front'), linkTools = $('#link-tools'), endA = $('#end-a'), endB = $('#end-b');
  const statusEl = $('#status'), emptyEl = $('#empty'), app = $('#app');
  const pop = $('#tag-pop'), popLabel = $('#tag-label'), popSwatches = $('#tag-swatches');
  const boardBtn = $('#board-btn'), boardPanel = $('#board-panel'), boardList = $('#board-list');
  const NS = 'http://www.w3.org/2000/svg';
  const LOCAL_KEY = 'tether-boards-v2', OLD_LOCAL_KEY = 'tether-board-v1', VIEW_KEY = 'tether-view-v2-', LAST_KEY = 'tether-last-board';
  const PALETTE = ['#7d7a75', '#9f765a', '#d27b2d', '#cb9434', '#50946e', '#387dc9', '#9a6bb4', '#c14c8a', '#cf5148'];
  const CARD_W = 264, MIN_W = 200, MAX_W = 720, IMG_MAX_W = 1400, IMG_W = 480, IMG_KEY = 'tether-img-';
  const ICON_FRAME_DEL = '<svg viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5"/></svg>';
  const TYPES = [['Goal', '#387dc9'], ['Action', '#50946e'], ['Open question', '#cf5148'], ['Decision', '#9a6bb4'], ['Assumption', '#cb9434'], ['Risk', '#d27b2d'], ['Context', '#7d7a75'], ['Branch', '#c14c8a']];
  const typeOf = (label) => { const k = String(label || '').trim().toLowerCase(); const t = TYPES.find(([n]) => n.toLowerCase() === k); return t ? { name: t[0], color: t[1] } : null; };
  const cardType = (card) => card.tags.find(t => t.prop === 'type');
  const tagKey = (t) => t.prop + ':' + t.label.trim().toLowerCase();
  let filterTags = [], filterKeys = new Set();
  const matchesFilter = (card) => filterKeys.size > 0 && card.tags.some(t => filterKeys.has(tagKey(t)));

  let boards = new Map();          // id -> {id, name, createdAt, data, unsaved}
  let currentId = null;
  let meta = { name: 'Untitled board', createdAt: 0 };
  let state = { cards: [], links: [], frames: [], seq: 0 };
  let view = { x: 0, y: 0, k: 1 };
  let selected = null;
  let hoverCard = null, hoverLink = null, dragCardId = null, resizingId = null;
  let connecting = null;
  let readOnly = false, loaded = false, mode = 'connecting';
  let db = null, localStore = { boards: {} };
  let lastSavedJson = null, dirty = false, writing = false, again = false, saveTimer = null, pendingRemote = null;
  let editingTag = null, boardEdit = null; // boardEdit: {id, kind:'rename'|'delete'}
  let zTop = 1;
  const cardEls = new Map(), linkEls = new Map();
  let assetsCap = null, annotating = null, selPin = null, pinDrag = false, hoverPin = null, lastClient = null;

  const uid = () => (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, '').slice(0, 10) : Math.random().toString(36).slice(2, 12));
  const cardById = (id) => state.cards.find(c => c.id === id);
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const nameOf = (d) => (String((d && d.name) || '').trim() || 'Untitled board').slice(0, 80);

  /* ---------- state shape ---------- */
  function clean(src) {
    const cards = Array.isArray(src && src.cards) ? src.cards : [];
    const links = Array.isArray(src && src.links) ? src.links : [];
    const out = {
      cards: cards.filter(c => c && typeof c.id === 'string').map(c => {
        const card = {
          id: c.id, x: Math.round(+c.x || 0), y: Math.round(+c.y || 0),
          title: String(c.title || ''), desc: String(c.desc || ''), done: !!c.done,
          tags: []
        };
        let typed = false;
        (Array.isArray(c.tags) ? c.tags : []).filter(t => t && typeof t.id === 'string').forEach(t => {
          const label = String(t.label || ''), known = typeOf(label);
          const color = /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : PALETTE[0];
          const wantsType = t.prop === 'type' || (t.prop !== 'custom' && !!known);
          if (wantsType && known && !typed) { typed = true; card.tags.push({ id: t.id, prop: 'type', label: known.name, color: known.color }); }
          else if (!(wantsType && known)) card.tags.push({ id: t.id, prop: 'custom', label, color });
        });
        if (+c.w > 0) card.w = Math.round(Math.min(c.image ? IMG_MAX_W : MAX_W, Math.max(MIN_W, +c.w)));
        if (+c.h > 0) card.h = Math.round(+c.h);
        if (+c.num > 0) card.num = Math.floor(+c.num);
        if (c.image && typeof c.image.asset === 'string' && c.image.asset) {
          card.image = { asset: c.image.asset.slice(0, 200), w: Math.max(0, Math.round(+c.image.w || 0)), h: Math.max(0, Math.round(+c.image.h || 0)) };
          const cl = (v) => Math.min(1, Math.max(0, +v || 0));
          const seen = new Set();
          let ms = Math.max(0, Math.floor(+c.mseq || 0));
          card.marks = (Array.isArray(c.marks) ? c.marks : []).filter(m => m && typeof m.id === 'string').map(m => {
            const o = { id: m.id, n: Math.floor(+m.n || 0), x: cl(m.x), y: cl(m.y), note: String(m.note || '').slice(0, 500) };
            if (+m.w > 0 && +m.h > 0) { o.w = Math.max(0.01, Math.min(cl(m.w), 1 - o.x)); o.h = Math.max(0.01, Math.min(cl(m.h), 1 - o.y)); }
            return o;
          });
          card.marks.forEach(m => { if (m.n > 0 && !seen.has(m.n)) { seen.add(m.n); ms = Math.max(ms, m.n); } else m.n = 0; });
          card.marks.forEach(m => { if (!m.n) m.n = ++ms; });
          card.mseq = ms;
        }
        return card;
      })
    };
    const ids = new Set(out.cards.map(c => c.id));
    const cardMap = new Map(out.cards.map(c => [c.id, c]));
    const hasPin = (cid, pid) => { const c = cardMap.get(cid); return typeof pid === 'string' && !!c && !!c.marks && c.marks.some(m => m.id === pid); };
    const seenNums = new Set();
    let seq = Math.max(0, Math.floor(+(src && src.seq) || 0));
    out.cards.forEach(c => { if (c.num && !seenNums.has(c.num)) { seenNums.add(c.num); seq = Math.max(seq, c.num); } else delete c.num; });
    out.cards.forEach(c => { if (!c.num) c.num = ++seq; });
    out.seq = seq;
    const used = new Set();
    out.frames = (Array.isArray(src && src.frames) ? src.frames : []).filter(fr => fr && typeof fr.id === 'string').map(fr => ({
      id: fr.id, title: String(fr.title || '').slice(0, 80),
      x: Math.round(+fr.x || 0), y: Math.round(+fr.y || 0),
      w: Math.max(160, Math.round(+fr.w || 320)), h: Math.max(100, Math.round(+fr.h || 180)),
      cards: (Array.isArray(fr.cards) ? fr.cards : []).filter(id => ids.has(id) && !used.has(id) && !!used.add(id))
    }));
    out.links = links.filter(l => l && typeof l.id === 'string' && ids.has(l.a) && ids.has(l.b) && l.a !== l.b)
      .map(l => {
        const o = { id: l.id, a: l.a, b: l.b, dir: ['forward', 'both', 'none'].includes(l.dir) ? l.dir : 'none' };
        if (['top', 'right', 'bottom', 'left'].includes(l.as)) o.as = l.as;
        if (['top', 'right', 'bottom', 'left'].includes(l.bs)) o.bs = l.bs;
        if (typeof l.label === 'string' && l.label.trim()) o.label = l.label.trim().slice(0, 60);
        if (hasPin(l.a, l.am)) o.am = l.am;
        if (hasPin(l.b, l.bm)) o.bm = l.bm;
        return o;
      });
    return out;
  }
  const bodyOf = (name, createdAt, s) => JSON.stringify({ name, createdAt: +createdAt || 0, ...clean(s) });
  const currentBody = () => bodyOf(meta.name, meta.createdAt, state);
  const remoteBody = (d) => bodyOf(nameOf(d), d && d.createdAt, d);
  const sortedBoards = () => [...boards.values()].sort((a, b) => (a.createdAt - b.createdAt) || a.name.localeCompare(b.name));

  /* ---------- status + save ---------- */
  function setStatus(kind, text) { statusEl.dataset.kind = kind; statusEl.textContent = text; }
  function savedStatus() {
    if (readOnly) return setStatus('warn', 'View only');
    if (mode === 'db') setStatus('saved', 'Saved');
    else if (mode === 'local') setStatus('saved', 'Saved in this browser');
  }
  function scheduleSave() {
    if (readOnly || !currentId) return;
    histTouch();
    dirty = true;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 450);
    if (mode !== 'connecting') setStatus('saving', 'Saving…');
  }
  async function writeBoard(id, json) {
    const body = JSON.parse(json);
    if (mode === 'db') await db.collection('boards').doc(id).set(body);
    else { localStore.boards[id] = body; lsSet(LOCAL_KEY, JSON.stringify(localStore)); }
    const b = boards.get(id);
    if (b) { b.data = body; b.name = nameOf(body); b.unsaved = false; }
  }
  async function flush() {
    if (mode === 'connecting' || readOnly || !currentId) return;
    if (writing) { again = true; return; }
    const id = currentId, json = currentBody();
    if (json === lastSavedJson) { dirty = false; savedStatus(); maybeApplyPending(); return; }
    writing = true;
    try {
      await writeBoard(id, json);
      if (id === currentId) { lastSavedJson = json; dirty = again; }
      savedStatus();
      renderBoardUI();
    } catch (err) { handleWriteError(err, () => { if (dirty) flush(); }); }
    finally {
      writing = false;
      if (again) { again = false; flush(); } else maybeApplyPending();
    }
  }
  function handleWriteError(err, retry) {
    const code = err && err.code;
    if (code === 'invalid_argument' || code === 'revoked' || code === 'not_granted') setReadOnly(true);
    else if (code === 'quota_exceeded') setStatus('error', 'Board is too large to save');
    else { setStatus('error', 'Not saved, retrying'); setTimeout(retry, 1500 + Math.random() * 1500); }
  }
  async function flushNow() {
    clearTimeout(saveTimer);
    if (dirty && !readOnly) await flush();
    while (writing) await sleep(40);
  }
  function setReadOnly(on) {
    readOnly = on;
    app.classList.toggle('readonly', on);
    $('#new-card').disabled = on || !loaded;
    $('#tidy').disabled = on || !loaded;
    $('#add-frame').disabled = on || !loaded;
    $('#add-image').disabled = on || !loaded;
    $('#clean-images').hidden = on;
    if (on && annotating) setAnnotating(null);
    syncHistUI();
    $('#empty-new').hidden = on;
    $('#board-new').hidden = on;
    cardsLayer.querySelectorAll('textarea').forEach(t => { t.readOnly = on; });
    cardsLayer.querySelectorAll('.check').forEach(b => { b.disabled = on; });
    if (on) { closeTagPop(true); setStatus('warn', 'View only'); renderBoardUI(); }
  }
  const interacting = () => !!(dragCardId || frameDragId || resizingId || pinDrag || connecting || editingTag || (document.activeElement && (cardsLayer.contains(document.activeElement) || document.activeElement.id === 'link-label-input')));
  function maybeApplyPending() {
    if (!pendingRemote || dirty || writing || interacting()) return;
    const data = pendingRemote; pendingRemote = null;
    applyRemote(data);
  }
  function applyRemote(data) {
    histCheckpoint();
    state = clean(data);
    meta = { name: nameOf(data), createdAt: +data.createdAt || 0 };
    lastSavedJson = currentBody();
    if (selected && !(selected.type === 'card' ? cardById(selected.id) : selected.type === 'frame' ? frameById(selected.id) : state.links.find(l => l.id === selected.id))) selected = null;
    syncAll();
    histRemote();
    renderBoardUI();
  }

  /* ---------- view ---------- */
  function applyView() {
    world.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.k})`;
    const g = 24 * view.k;
    viewport.style.backgroundSize = `${g}px ${g}px`;
    viewport.style.backgroundPosition = `${view.x}px ${view.y}px`;
    $('#zoom-level').textContent = Math.round(view.k * 100) + '%';
    clearTimeout(applyView.t);
    if (currentId) { const id = currentId; applyView.t = setTimeout(() => lsSet(VIEW_KEY + id, JSON.stringify(view)), 300); }
  }
  function toWorld(cx, cy) { const r = viewport.getBoundingClientRect(); return { x: (cx - r.left - view.x) / view.k, y: (cy - r.top - view.y) / view.k }; }
  function zoomAt(cx, cy, factor) {
    const r = viewport.getBoundingClientRect();
    const k = Math.min(2.5, Math.max(0.2, view.k * factor));
    const px = cx - r.left, py = cy - r.top;
    view.x = px - (px - view.x) * (k / view.k);
    view.y = py - (py - view.y) * (k / view.k);
    view.k = k;
    applyView();
  }
  function fitAll(maxK = 1.1) {
    if (!state.cards.length) { view = { x: viewport.clientWidth / 2 - CARD_W / 2, y: viewport.clientHeight / 2 - 60, k: 1 }; applyView(); return; }
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    state.cards.forEach(c => { const r = rectOf(c.id); x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y); x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h); });
    const W = viewport.clientWidth, H = viewport.clientHeight, pad = 90;
    const k = Math.max(0.2, Math.min(maxK, (W - pad * 2) / (x2 - x1), (H - pad * 2 - 40) / (y2 - y1)));
    view = { k, x: (W - (x2 - x1) * k) / 2 - x1 * k, y: (H - (y2 - y1) * k) / 2 - y1 * k + 20 };
    applyView();
  }
  function restoreView() {
    let saved = null;
    try { saved = JSON.parse(lsGet(VIEW_KEY + currentId) || 'null'); } catch (e) {}
    if (saved && isFinite(saved.k) && saved.k > 0 && isFinite(saved.x) && isFinite(saved.y)) { view = saved; applyView(); }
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
    el.addEventListener('pointerenter', () => { hoverCard = card.id; refreshHighlights(); });
    el.addEventListener('pointerleave', () => { if (hoverCard === card.id) { hoverCard = null; refreshHighlights(); } });
    el.addEventListener('animationend', () => el.classList.remove('enter'));
    if (readOnly) { el.querySelectorAll('textarea').forEach(t => t.readOnly = true); el.querySelector('.check').disabled = true; }
    cardsLayer.appendChild(el);
    cardEls.set(card.id, el);
    return el;
  }
  function renderTags(el, card) {
    const sig = JSON.stringify(card.tags) + readOnly;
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
    if (!readOnly) {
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
  const pinOf = (cardId, pinId) => { const c = cardById(cardId); return c && c.marks ? c.marks.find(m => m.id === pinId) || null : null; };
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
    if (readOnly) t.readOnly = true;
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
    const isAnn = annotating === card.id;
    el.classList.toggle('annotating', isAnn);
    box.querySelector('.annot-btn').textContent = isAnn ? 'Done' : 'Annotate';
    const marks = card.marks || [];
    const pins = box.querySelector('.pins');
    const sig = JSON.stringify(marks.map(m => [m.id, m.n, m.x, m.y, m.w || 0, m.h || 0]));
    if (pins._sig !== sig) { pins._sig = sig; pins.textContent = ''; marks.forEach(m => pins.appendChild(pinEl(m))); }
    const nsig = JSON.stringify(marks.map(m => m.id + ':' + m.n)) + readOnly;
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
    el.querySelectorAll('.pin').forEach(p => p.classList.toggle('sel', !!selPin && selPin.card === card.id && selPin.pin === p.dataset.pin));
  }
  function setAnnotating(id) {
    const prev = annotating;
    annotating = id; selPin = null;
    [prev, id].forEach(cid => { const c = cid && cardById(cid), el = cid && cardEls.get(cid); if (c && el) renderImage(el, c); });
    if (id && !(selected && selected.type === 'card' && selected.id === id)) setSelected({ type: 'card', id });
    if (id) { const el = cardEls.get(id); if (el) el.style.zIndex = ++zTop; }
  }
  function newPin(card, x, y) {
    card.marks = card.marks || [];
    card.mseq = Math.max(+card.mseq || 0, ...card.marks.map(m => m.n)) + 1;
    const m = { id: uid(), n: card.mseq, x: clamp(x, 0, 1), y: clamp(y, 0, 1), note: '' };
    card.marks.push(m);
    return m;
  }
  function deletePin(cardId, pinId) {
    const card = cardById(cardId); if (!card || !card.marks || readOnly) return;
    card.marks = card.marks.filter(m => m.id !== pinId);
    state.links.forEach(l => { if (l.a === cardId && l.am === pinId) delete l.am; if (l.b === cardId && l.bm === pinId) delete l.bm; });
    if (selPin && selPin.pin === pinId) selPin = null;
    if (hoverPin && hoverPin.pin === pinId) hoverPin = null;
    updateCardEl(card); renderLinks(); scheduleSave();
  }
  function focusNote(el, pinId) {
    const li = el.querySelector('.pn[data-pin="' + cssId(pinId) + '"]'); if (!li) return;
    if (li.classList.contains('extra')) { el.classList.add('notes-open'); const c = cardById(el.dataset.id); if (c) renderImage(el, c); }
    requestAnimationFrame(() => { const t = li.querySelector('.pn-text'); if (t) t.focus(); renderLinks(); });
  }
  function flashPin(card, pin) {
    const el = cardEls.get(card.id); if (!el) return;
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
    if (pinT) { m = pinOf(id, pinT.dataset.pin); if (!m) return; start = Object.assign({}, m); pel = pinT; selPin = { card: id, pin: m.id }; paintPins(el, card); }
    box.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
      if (!moved) { moved = true; pinDrag = true; }
      const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
      if (kind === 'move') { m.x = clamp(start.x + dx, 0, 1 - (m.w || 0)); m.y = clamp(start.y + dy, 0, 1 - (m.h || 0)); }
      else if (kind === 'resize') { m.w = clamp(start.w + dx, 0.02, 1 - m.x); m.h = clamp(start.h + dy, 0.02, 1 - m.y); }
      else {
        if (!m) { m = newPin(card, fx(sx), fy(sy)); m.w = 0.02; m.h = 0.02; selPin = { card: id, pin: m.id }; renderImage(el, card); }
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
      pinDrag = false;
      if (kind === 'new' && !moved) { m = newPin(card, fx(sx), fy(sy)); selPin = { card: id, pin: m.id }; }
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
    const changed = (next && next.card + next.pin) !== (hoverPin && hoverPin.card + hoverPin.pin);
    hoverPin = next;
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
    const local = mode !== 'db', maxW = local ? 1600 : 2400;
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
    if (mode === 'db') {
      if (!assetsCap) { const err = new Error('no assets'); err.code = 'no_assets'; throw err; }
      const r = await assetsCap.upload(blob);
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
    state.seq = Math.max(+state.seq || 0, ...state.cards.map(c => c.num || 0)) + 1;
    const card = { id: uid(), num: state.seq, x: Math.round(x), y: Math.round(y), w: IMG_W, title: '', desc: '', done: false, tags: [], image: { asset, w, h }, marks: [], mseq: 0 };
    state.cards.push(card);
    selected = { type: 'card', id: card.id };
    syncAll();
    const el = cardEls.get(card.id);
    el.style.zIndex = ++zTop;
    requestAnimationFrame(() => el.querySelector('.title').focus());
    scheduleSave();
    return card;
  }
  async function addImageFiles(files, at) {
    if (readOnly || !loaded) return;
    const list = [...files].filter(f => f && /^image\//.test(f.type));
    if (!list.length) { showToast('That file isn\u2019t an image.', false); return; }
    if (mode === 'db' && !assetsCap) { showToast('Adding images needs edit access to this board.', false); return; }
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
    if (mode !== 'db' && localImageBytes() > 3e6) showToast('Images now use over 3 MB of this browser\u2019s storage. The online board has room for more.', false);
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
        if (mode === 'db' && id.indexOf('local:') !== 0) { const r = await fetch(assetUrl(id), { method: 'HEAD' }); if (r.ok) continue; }
        if (mode !== 'db' && id.indexOf('local:') === 0 && lsGet(IMG_KEY + id.slice(6))) continue;
        map.set(id, await storeImage(dataUrlToBlob(data)));
      } catch (x) {}
    }
    return map;
  }
  let cleanArm = null;
  async function cleanImages(btn) {
    if (readOnly) return;
    const used = new Set();
    const scan = (str) => { (String(str).match(/"asset":"([^"]+)"/g) || []).forEach(x => used.add(x.slice(9, -1))); };
    boards.forEach(b => scan(JSON.stringify(b.data || {})));
    scan(currentBody());
    undoStack.concat(redoStack).forEach(scan);
    let unused = [];
    if (mode === 'db') {
      if (!assetsCap) { ioNote('Cleaning up images needs edit access.', 'error'); return; }
      let res; try { res = await assetsCap.list(); } catch (x) { ioNote('Couldn\u2019t list the stored images.', 'error'); return; }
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
      try { if (mode === 'db') await assetsCap.delete(id); else localStorage.removeItem(id); n++; } catch (x) {}
    }
    ioNote('Deleted ' + plural(n, 'unused image', 'unused images') + '.');
  }

  function updateCardEl(card) {
    const el = cardEls.get(card.id) || createCardEl(card);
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
    el.classList.toggle('selected', !!selected && selected.type === 'card' && selected.id === card.id);
    el.classList.toggle('multi', multi.has(card.id));
    renderTags(el, card);
    renderImage(el, card);
    el.classList.toggle('match', matchesFilter(card));
    return el;
  }
  function clearCanvas() {
    cardEls.forEach(el => el.remove()); cardEls.clear();
    linkEls.forEach(g => { g.back.remove(); g.front.remove(); g.lab.remove(); }); linkEls.clear();
    frameEls.forEach(el => el.remove()); frameEls.clear();
    linkTools.classList.remove('show'); endA.classList.remove('show'); endB.classList.remove('show');
    multi.clear();
    annotating = null; selPin = null; hoverPin = null;
  }
  function syncAll() {
    const ids = new Set(state.cards.map(c => c.id));
    cardEls.forEach((el, id) => { if (!ids.has(id)) { el.remove(); cardEls.delete(id); } });
    if (annotating && !cardById(annotating)) { annotating = null; selPin = null; }
    state.cards.forEach(updateCardEl);
    renderLinks();
    renderFilter();
    emptyEl.hidden = !loaded || state.cards.length > 0;
    $('#empty-title').textContent = state.cards.length ? '' : (meta.name === 'Untitled board' ? 'Start your map' : 'Start “' + meta.name + '”');
  }
  function addCard(x, y) {
    if (readOnly || !loaded) return;
    state.seq = Math.max(+state.seq || 0, ...state.cards.map(c => c.num || 0)) + 1;
    const card = { id: uid(), num: state.seq, x: Math.round(x), y: Math.round(y), title: '', desc: '', done: false, tags: [] };
    state.cards.push(card);
    selected = { type: 'card', id: card.id };
    syncAll();
    const el = cardEls.get(card.id);
    el.style.zIndex = ++zTop;
    requestAnimationFrame(() => el.querySelector('.title').focus());
    scheduleSave();
  }
  function addCardAtCenter() {
    const r = viewport.getBoundingClientRect();
    const n = state.cards.length % 6;
    const p = toWorld(r.left + r.width / 2, r.top + r.height / 2);
    addCard(p.x - CARD_W / 2 + n * 18, p.y - 50 + n * 18);
  }
  function deleteCard(id) {
    if (readOnly) return;
    const el = cardEls.get(id);
    state.cards = state.cards.filter(c => c.id !== id);
    state.links = state.links.filter(l => l.a !== id && l.b !== id);
    state.frames.forEach(fr => { fr.cards = fr.cards.filter(x => x !== id); });
    if (selected && selected.id === id) selected = null;
    if (hoverCard === id) hoverCard = null;
    if (editingTag && editingTag.cardId === id) closeTagPop(true);
    if (el) { cardEls.delete(id); el.classList.add('leaving'); setTimeout(() => el.remove(), 150); }
    syncAll();
    scheduleSave();
  }
  function paintMulti() { cardEls.forEach((el, id) => el.classList.toggle('multi', multi.has(id))); }
  function setMulti(ids) {
    multi = new Set(ids);
    if (multi.size === 1) { const only = [...multi][0]; multi.clear(); paintMulti(); setSelected({ type: 'card', id: only }); return; }
    selected = null;
    cardEls.forEach(el => el.classList.remove('selected'));
    paintMulti();
    refreshHighlights();
  }
  function setSelected(sel) {
    if (multi.size) { multi.clear(); paintMulti(); }
    if (annotating && !(sel && sel.type === 'card' && sel.id === annotating)) setAnnotating(null);
    selected = sel;
    cardEls.forEach((el, id) => el.classList.toggle('selected', !!sel && sel.type === 'card' && sel.id === id));
    frameEls.forEach((el, id) => el.classList.toggle('selected', !!sel && sel.type === 'frame' && sel.id === id));
    refreshHighlights();
  }

  /* ---------- geometry ---------- */
  function rectOf(id) {
    const c = cardById(id), el = cardEls.get(id);
    return { x: c.x, y: c.y, w: el ? el.offsetWidth : (c.w || CARD_W), h: el ? el.offsetHeight : 90 };
  }
  function facing(r, tx, ty) {
    const dx = tx - (r.x + r.w / 2), dy = ty - (r.y + r.h / 2);
    if (Math.abs(dx) / (r.w / 2 + 40) > Math.abs(dy) / (r.h / 2 + 40)) return dx > 0 ? 'right' : 'left';
    return dy > 0 ? 'bottom' : 'top';
  }
  function sidePoint(r, side) {
    if (side === 'left') return { x: r.x, y: r.y + r.h / 2, nx: -1, ny: 0 };
    if (side === 'right') return { x: r.x + r.w, y: r.y + r.h / 2, nx: 1, ny: 0 };
    if (side === 'top') return { x: r.x + r.w / 2, y: r.y, nx: 0, ny: -1 };
    return { x: r.x + r.w / 2, y: r.y + r.h, nx: 0, ny: 1 };
  }
  function curve(pa, pb, nb) {
    const dist = Math.hypot(pb.x - pa.x, pb.y - pa.y);
    const off = Math.max(28, Math.min(140, dist * 0.42));
    const c1 = { x: pa.x + pa.nx * off, y: pa.y + pa.ny * off };
    const c2 = nb ? { x: pb.x + nb.nx * off, y: pb.y + nb.ny * off } : { x: pb.x - (pb.x - c1.x) * 0.3, y: pb.y - (pb.y - c1.y) * 0.3 };
    const d = `M ${pa.x} ${pa.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${pb.x} ${pb.y}`;
    const mid = { x: (pa.x + 3 * c1.x + 3 * c2.x + pb.x) / 8, y: (pa.y + 3 * c1.y + 3 * c2.y + pb.y) / 8 };
    return { d, mid };
  }
  const SIDES = ['top', 'right', 'bottom', 'left'];
  function nearestSide(r, px, py) {
    let best = 'right', bd = Infinity;
    SIDES.forEach(s => { const p = sidePoint(r, s); const d = Math.hypot(p.x - px, p.y - py); if (d < bd) { bd = d; best = s; } });
    return best;
  }
  function ensureSides(l) {
    if (l.as && l.bs) return;
    const ra = rectOf(l.a), rb = rectOf(l.b);
    if (!l.as) l.as = facing(ra, rb.x + rb.w / 2, rb.y + rb.h / 2);
    if (!l.bs) l.bs = facing(rb, ra.x + ra.w / 2, ra.y + ra.h / 2);
  }
  function pinRect(cardId, pinId) {
    const c = cardById(cardId), el = cardEls.get(cardId), m = pinOf(cardId, pinId);
    if (!c || !el || !m) return null;
    const box = el.querySelector('.img-box'); if (!box || box.hidden) return null;
    const bx = c.x + box.offsetLeft, by = c.y + box.offsetTop, bw = box.offsetWidth, bh = box.offsetHeight;
    return m.w ? { x: bx + m.x * bw, y: by + m.y * bh, w: m.w * bw, h: m.h * bh, box: true } : { x: bx + m.x * bw, y: by + m.y * bh, w: 0, h: 0, box: false };
  }
  function pinAnchor(r, tx, ty) {
    if (r.box) return sidePoint(r, facing(r, tx, ty));
    const dx = tx - r.x, dy = ty - r.y, d = Math.hypot(dx, dy) || 1;
    return { x: r.x + dx / d * 12, y: r.y + dy / d * 12, nx: dx / d, ny: dy / d };
  }
  function linkGeom(l) {
    ensureSides(l);
    const ra = l.am ? pinRect(l.a, l.am) : null, rb = l.bm ? pinRect(l.b, l.bm) : null;
    const toward = rb ? { x: rb.x + rb.w / 2, y: rb.y + rb.h / 2 } : sidePoint(rectOf(l.b), l.bs);
    const pa = ra ? pinAnchor(ra, toward.x, toward.y) : sidePoint(rectOf(l.a), l.as);
    const pb = rb ? pinAnchor(rb, pa.x, pa.y) : sidePoint(rectOf(l.b), l.bs);
    return { pa, pb, ...curve(pa, pb, pb) };
  }

  /* ---------- frames ---------- */
  const framesLayer = $('#frames'), frameEls = new Map();
  const FRAME_PAD = 20, FRAME_TOP = 20, FRAME_W = 320, FRAME_H = 180;
  let frameDragId = null, dropExclude = null, dropStart = null, dropTarget = null, dropPoint = null;
  let dropHomes = null, dropAlt = false, dropClient = null;
  const ALT_KEY = /Mac|iPhone|iPad/.test(navigator.platform || '') ? 'Option' : 'Alt';
  const dragTip = $('#drag-tip');
  const frameById = (id) => state.frames.find(fr => fr.id === id);
  const frameOfCard = (cid) => state.frames.find(fr => fr.cards.includes(cid));
  function frameRect(fr, exclude) {
    const ids = fr.cards.filter(id => !(exclude && exclude.has(id)) && cardById(id));
    if (!ids.length) return (exclude && dropStart && dropStart.get(fr.id)) || { x: fr.x, y: fr.y, w: fr.w, h: fr.h };
    let x1 = Infinity, y1 = Infinity, x2 = -Infinity, y2 = -Infinity;
    ids.forEach(id => { const r = rectOf(id); x1 = Math.min(x1, r.x); y1 = Math.min(y1, r.y); x2 = Math.max(x2, r.x + r.w); y2 = Math.max(y2, r.y + r.h); });
    return { x: Math.round(x1 - FRAME_PAD), y: Math.round(y1 - FRAME_TOP), w: Math.round(x2 - x1 + 2 * FRAME_PAD), h: Math.round(y2 - y1 + FRAME_TOP + FRAME_PAD) };
  }
  function frameAt(px, py, exclude) {
    let best = null, area = Infinity;
    state.frames.forEach(fr => {
      const r = frameRect(fr, exclude);
      if (px >= r.x && px <= r.x + r.w && py >= r.y && py <= r.y + r.h && r.w * r.h < area) { best = fr; area = r.w * r.h; }
    });
    return best;
  }
  function createFrameEl(fr) {
    const el = document.createElement('div');
    el.className = 'frame'; el.dataset.id = fr.id;
    el.innerHTML = '<div class="frame-head"><input class="frame-title" type="text" maxlength="80" placeholder="Frame" aria-label="Frame title" spellcheck="false" autocomplete="off">' +
      '<button class="frame-del" type="button" aria-label="Delete frame (keeps its cards)" title="Delete frame (keeps its cards)">' + ICON_FRAME_DEL + '</button></div>';
    if (readOnly) el.querySelector('.frame-title').readOnly = true;
    framesLayer.appendChild(el);
    frameEls.set(fr.id, el);
    return el;
  }
  function sizeTitle(input) { input.size = Math.max(6, Math.min(60, (input.value || input.placeholder).length + 1)); }
  function renderFrames() {
    const ids = new Set(state.frames.map(fr => fr.id));
    frameEls.forEach((el, id) => { if (!ids.has(id)) { el.remove(); frameEls.delete(id); } });
    state.frames.forEach(fr => {
      const el = frameEls.get(fr.id) || createFrameEl(fr);
      const r = frameRect(fr, dropExclude && (dropAlt || !dropHomes.has(fr.id)) ? dropExclude : null);
      if (!dropExclude && !frameDragId) Object.assign(fr, r);
      el.style.transform = `translate(${r.x}px, ${r.y}px)`;
      el.style.width = r.w + 'px'; el.style.height = r.h + 'px';
      const t = el.querySelector('.frame-title');
      if (document.activeElement !== t && t.value !== fr.title) t.value = fr.title;
      sizeTitle(t);
      el.classList.toggle('selected', !!selected && selected.type === 'frame' && selected.id === fr.id);
      el.classList.toggle('drop', !!dropTarget && dropTarget === fr.id);
    });
    const members = new Set(state.frames.flatMap(fr => fr.cards));
    cardEls.forEach((el, id) => el.classList.toggle('in-frame', members.has(id)));
  }
  function beginFrameDrop(ids) {
    dropExclude = new Set(ids);
    dropStart = new Map(state.frames.map(fr => [fr.id, frameRect(fr)]));
    dropHomes = new Set(state.frames.filter(fr => fr.cards.some(id => dropExclude.has(id))).map(fr => fr.id));
    dropTarget = null; dropAlt = false;
  }
  function dropDestination() {
    const fr = dropPoint ? frameAt(dropPoint.x, dropPoint.y, dropExclude) : null;
    return fr && !dropHomes.has(fr.id) ? fr : null;
  }
  function tipLine(...parts) {
    dragTip.textContent = '';
    parts.forEach(p => { if (typeof p === 'string') dragTip.append(p); else { const k = document.createElement('kbd'); k.textContent = p.key; dragTip.appendChild(k); } });
  }
  function paintFrameDrop() {
    const dest = dropDestination();
    dropTarget = dest ? dest.id : null;
    const leaving = dropAlt && !dest;
    dropExclude.forEach(id => { const ce = cardEls.get(id); if (ce) ce.classList.toggle('leaving', leaving && !!frameOfCard(id)); });
    let show = true;
    if (dest) tipLine('Move into ' + (dest.title.trim() ? '“' + dest.title.trim() + '”' : 'this frame'));
    else if (!dropHomes.size) show = false;
    else if (dropAlt) tipLine('Release to take out of the frame');
    else {
      const outside = [...dropHomes].every(fid => { const r = dropStart.get(fid); return !r || dropPoint.x < r.x || dropPoint.x > r.x + r.w || dropPoint.y < r.y || dropPoint.y > r.y + r.h; });
      if (outside) tipLine('Frame grows to fit · hold ', { key: ALT_KEY }, ' to take it out'); else show = false;
    }
    dragTip.hidden = !show;
    if (show && dropClient) dragTip.style.transform = `translate(${dropClient.x + 16}px, ${dropClient.y + 18}px)`;
    renderFrames();
  }
  function trackFrameDrop(ev) {
    if (!dropExclude) return;
    dropPoint = toWorld(ev.clientX, ev.clientY);
    dropClient = { x: ev.clientX, y: ev.clientY };
    dropAlt = !!ev.altKey;
    paintFrameDrop();
  }
  function onDropKey(e) {
    if (!dropExclude || e.key !== 'Alt') return;
    e.preventDefault();
    dropAlt = e.type === 'keydown';
    if (dropPoint) paintFrameDrop();
  }
  window.addEventListener('keydown', onDropKey, true);
  window.addEventListener('keyup', onDropKey, true);
  function endFrameDrop() {
    if (!dropExclude) return;
    const ids = [...dropExclude];
    const dest = dropDestination();
    ids.forEach(id => {
      const home = frameOfCard(id);
      if (dest) {
        state.frames.forEach(fr => { if (fr !== dest) fr.cards = fr.cards.filter(x => x !== id); });
        if (!dest.cards.includes(id)) dest.cards.push(id);
      } else if (dropAlt && home) home.cards = home.cards.filter(x => x !== id);
      const ce = cardEls.get(id); if (ce) ce.classList.remove('leaving');
    });
    dropExclude = null; dropStart = null; dropTarget = null; dropPoint = null; dropHomes = null; dropAlt = false; dropClient = null;
    dragTip.hidden = true;
    renderFrames();
  }
  function takeOutOfFrame(ids) {
    const groups = new Map();
    ids.forEach(id => { const fr = frameOfCard(id); if (fr) { fr.cards = fr.cards.filter(x => x !== id); groups.set(fr, (groups.get(fr) || []).concat(id)); } });
    if (!groups.size) return;
    const target = new Map(state.cards.map(c => [c.id, { x: c.x, y: c.y }]));
    groups.forEach((gids, fr) => {
      const r = frameRect(fr);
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
    if (readOnly || !loaded) return;
    const ids = multi.size ? [...multi] : (selected && selected.type === 'card' ? [selected.id] : []);
    state.frames.forEach(fr => { fr.cards = fr.cards.filter(x => !ids.includes(x)); });
    const fr = { id: uid(), title: '', x: 0, y: 0, w: FRAME_W, h: FRAME_H, cards: ids };
    if (!ids.length) {
      const r = viewport.getBoundingClientRect(), p = toWorld(r.left + r.width / 2, r.top + r.height / 2);
      fr.x = Math.round(p.x - FRAME_W / 2); fr.y = Math.round(p.y - FRAME_H / 2);
    }
    state.frames.push(fr);
    renderFrames();
    setSelected({ type: 'frame', id: fr.id });
    const el = frameEls.get(fr.id);
    if (el) requestAnimationFrame(() => el.querySelector('.frame-title').focus());
    scheduleSave();
  }
  function deleteFrame(id) {
    if (readOnly) return;
    state.frames = state.frames.filter(fr => fr.id !== id);
    if (selected && selected.id === id) selected = null;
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
      if (!moved) { moved = true; frameDragId = fr.id; el.classList.add('dragging'); }
      const dx = (ev.clientX - sx) / view.k, dy = (ev.clientY - sy) / view.k;
      fr.x = Math.round(ox + dx); fr.y = Math.round(oy + dy);
      cards.forEach(c => {
        const p = start.get(c.id);
        c.x = Math.round(p.x + dx); c.y = Math.round(p.y + dy);
        const ce = cardEls.get(c.id); if (!ce) return;
        const pos = `translate(${c.x}px, ${c.y}px)`;
        ce.style.transform = pos; ce.style.setProperty('--pos', pos);
      });
      renderLinks();
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.classList.remove('dragging');
      if (moved) { frameDragId = null; renderFrames(); scheduleSave(); }
      maybeApplyPending();
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  framesLayer.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.frame'); if (!el) return;
    e.stopPropagation();
    closeBoardPanel();
    if (editingTag) closeTagPop();
    const fr = frameById(el.dataset.id); if (!fr) return;
    if (e.target.closest('input, button')) { if (!(selected && selected.id === fr.id)) setSelected({ type: 'frame', id: fr.id }); return; }
    if (e.shiftKey && !readOnly && e.button === 0) { startMarquee(e); return; }
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    setSelected({ type: 'frame', id: fr.id });
    if (!readOnly && e.button === 0) startFrameDrag(e, fr, el);
  });
  framesLayer.addEventListener('dblclick', (e) => {
    const el = e.target.closest('.frame'); if (!el || e.target.closest('input, button') || readOnly || !loaded) return;
    e.stopPropagation();
    const fr = frameById(el.dataset.id); if (!fr) return;
    const p = toWorld(e.clientX, e.clientY);
    addCard(p.x - CARD_W / 2, p.y - 24);
    const card = state.cards[state.cards.length - 1];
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
    if (selected && selected.type === 'link' && selected.id === l.id) return true;
    if (hoverLink === l.id) return true;
    if (hoverPin && hoverCard === hoverPin.card) return (l.a === hoverPin.card && l.am === hoverPin.pin) || (l.b === hoverPin.card && l.bm === hoverPin.pin);
    if (multi.size && (multi.has(l.a) || multi.has(l.b))) return true;
    const focus = dragCardId || resizingId || hoverCard || (connecting && connecting.from) || (selected && selected.type === 'card' ? selected.id : null);
    return !!focus && (l.a === focus || l.b === focus);
  }
  function renderLinks() {
    const ids = new Set(state.links.map(l => l.id));
    linkEls.forEach((g, id) => { if (!ids.has(id)) { g.back.remove(); g.front.remove(); g.lab.remove(); linkEls.delete(id); } });
    state.links.forEach(l => {
      let g = linkEls.get(l.id);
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
        g.hit.addEventListener('pointerenter', () => { clearTimeout(linkTools._t); hoverLink = l.id; refreshHighlights(); });
        g.hit.addEventListener('pointerleave', () => { linkTools._t = setTimeout(() => { if (hoverLink === l.id) { hoverLink = null; refreshHighlights(); } }, 260); });
        linkEls.set(l.id, g);
      }
      const geo = linkGeom(l);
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
    if (hoverLink || hoverPin || multi.size || connecting || dragCardId || resizingId) return null;
    return hoverCard || (selected && selected.type === 'card' ? selected.id : null);
  }
  function lineageLinks(start) {
    const found = new Set();
    const walk = (forward) => {
      const seen = new Set([start]), queue = [start];
      while (queue.length) {
        const cur = queue.shift();
        state.links.forEach(l => {
          const loose = l.dir === 'both' || l.dir === 'none';
          let next = null;
          if ((forward || loose) && l.a === cur) next = l.b;
          else if ((!forward || loose) && l.b === cur) next = l.a;
          if (next === null) return;
          found.add(l.id);
          if (!seen.has(next)) { seen.add(next); queue.push(next); }
        });
      }
    };
    walk(true); walk(false);
    return found;
  }
  function refreshHighlights() {
    const focus = chainFocus();
    const lineage = focus ? lineageLinks(focus) : null;
    state.links.forEach(l => {
      const g = linkEls.get(l.id); if (!g) return;
      const on = linkHighlighted(l);
      const far = !on && !!lineage && lineage.has(l.id);
      g.top.classList.toggle('far', far); g.base.classList.toggle('far', far);
      g.top.classList.toggle('on', on); g.fa.classList.toggle('on', on); g.fb.classList.toggle('on', on); g.lab.classList.toggle('on', on);
    });
    const busy = !!(connecting || dragCardId || resizingId);
    const showId = !readOnly && !busy && (hoverLink || (selected && selected.type === 'link' ? selected.id : null));
    const g = showId && linkEls.get(showId);
    const link = showId && state.links.find(l => l.id === showId);
    if (g && g.geo && link) {
      linkTools.style.left = g.geo.mid.x + 'px'; linkTools.style.top = g.geo.mid.y + 'px';
      linkTools.dataset.link = showId; linkTools.classList.add('show');
      $('#lt-style-icon').setAttribute('d', STYLE_ICON[link.dir] || STYLE_ICON.none);
      const styleBtn = linkTools.querySelector('[data-act="style"]');
      styleBtn.title = STYLE_NAME[link.dir] + ' (click to change)';
    } else linkTools.classList.remove('show');
    const selLink = !readOnly && !busy && selected && selected.type === 'link' && linkEls.get(selected.id);
    if (selLink && selLink.geo) {
      endA.style.left = selLink.geo.pa.x + 'px'; endA.style.top = selLink.geo.pa.y + 'px';
      endB.style.left = selLink.geo.pb.x + 'px'; endB.style.top = selLink.geo.pb.y + 'px';
      endA.classList.add('show'); endB.classList.add('show');
    } else { endA.classList.remove('show'); endB.classList.remove('show'); }
  }
  const sameEnds = (l, a, b, am, bm) => (l.a === a && l.b === b && (l.am || null) === (am || null) && (l.bm || null) === (bm || null))
    || (l.a === b && l.b === a && (l.am || null) === (bm || null) && (l.bm || null) === (am || null));
  function addLink(a, b, as, bs, am, bm) {
    if (a === b || state.links.some(l => sameEnds(l, a, b, am, bm))) return;
    const link = { id: uid(), a, b, dir: 'forward' };
    if (as) link.as = as;
    if (bs) link.bs = bs;
    if (am) link.am = am;
    if (bm) link.bm = bm;
    state.links.push(link);
    renderLinks();
    scheduleSave();
  }
  function deleteLink(id) {
    if (readOnly) return;
    state.links = state.links.filter(l => l.id !== id);
    if (hoverLink === id) hoverLink = null;
    if (selected && selected.id === id) selected = null;
    renderLinks();
    scheduleSave();
  }
  linkTools.addEventListener('pointerenter', () => clearTimeout(linkTools._t));
  linkTools.addEventListener('pointerleave', () => { linkTools._t = setTimeout(() => { hoverLink = null; refreshHighlights(); }, 260); });
  linkTools.addEventListener('pointerdown', (e) => e.stopPropagation());
  linkTools.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-act]'); if (!btn || readOnly) return;
    const l = state.links.find(x => x.id === linkTools.dataset.link); if (!l) return;
    if (btn.dataset.act === 'delete') { deleteLink(l.id); return; }
    if (btn.dataset.act === 'label') { editLinkLabel(l.id); return; }
    if (btn.dataset.act === 'reverse') {
      ensureSides(l);
      [l.a, l.b] = [l.b, l.a]; [l.as, l.bs] = [l.bs, l.as];
      if (l.dir === 'none') l.dir = 'forward';
    }
    if (btn.dataset.act === 'style') l.dir = l.dir === 'forward' ? 'both' : (l.dir === 'both' ? 'none' : 'forward');
    renderLinks();
    scheduleSave();
  });
  const labelsLayer = $('#link-labels'), labelInput = $('#link-label-input');
  let labelEdit = null;
  function editLinkLabel(id) {
    const l = state.links.find(x => x.id === id), g = linkEls.get(id); if (!l || !g || readOnly) return;
    labelEdit = id;
    hoverLink = null; selected = { type: 'link', id }; refreshHighlights();
    linkTools.classList.remove('show');
    labelInput.value = l.label || '';
    labelInput.style.left = g.geo.mid.x + 'px'; labelInput.style.top = g.geo.mid.y + 'px';
    labelInput.hidden = false;
    labelInput.focus(); labelInput.select();
  }
  function endLabelEdit(commit) {
    if (!labelEdit) return;
    const l = state.links.find(x => x.id === labelEdit);
    labelEdit = null; labelInput.hidden = true;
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
    if (readOnly || e.button !== 0 || !selected || selected.type !== 'link') return;
    const l = state.links.find(x => x.id === selected.id); if (!l) return;
    ensureSides(l);
    const moveA = h === endA;
    const fixedId = moveA ? l.b : l.a, fixedSide = moveA ? l.bs : l.as, fixedPin = moveA ? l.bm : l.am;
    dragLine(e, h, fixedId, fixedSide, (target, side, tpin) => {
      const otherA = moveA ? target : l.a, otherB = moveA ? l.b : target;
      const pinA = moveA ? tpin : l.am, pinB = moveA ? l.bm : tpin;
      if (state.links.some(x => x.id !== l.id && sameEnds(x, otherA, otherB, pinA, pinB))) { refreshHighlights(); return; }
      if (moveA) { l.a = target; l.as = side; if (tpin) l.am = tpin; else delete l.am; }
      else { l.b = target; l.bs = side; if (tpin) l.bm = tpin; else delete l.bm; }
      renderLinks();
      scheduleSave();
    }, fixedPin);
  }));

  /* ---------- tidy (auto-arrange) ---------- */
  let tidyUndo = null;
  function tidyBoard() {
    if (readOnly || !loaded || state.cards.length < 2) return;
    closeTagPop(true);
    const before = { pos: state.cards.map(c => ({ id: c.id, x: c.x, y: c.y })), links: state.links.map(l => ({ ...l })) };
    const ids = state.cards.map(c => c.id);
    const dims = new Map(ids.map(id => { const r = rectOf(id); return [id, { w: r.w, h: r.h }]; }));
    const out = new Map(ids.map(i => [i, []])), inn = new Map(ids.map(i => [i, []]));
    state.links.forEach(l => { out.get(l.a).push(l.b); inn.get(l.b).push(l.a); });

    const byPos = [...ids].sort((p, q) => (cardById(p).x - cardById(q).x) || (cardById(p).y - cardById(q).y));
    const mark = new Map(), dagOut = new Map(ids.map(i => [i, []])), dagIn = new Map(ids.map(i => [i, []])), post = [];
    const dfs = (n) => {
      mark.set(n, 1);
      out.get(n).forEach(m => { if (mark.get(m) === 1) return; dagOut.get(n).push(m); dagIn.get(m).push(n); if (!mark.get(m)) dfs(m); });
      mark.set(n, 2); post.push(n);
    };
    byPos.filter(id => !inn.get(id).length).concat(byPos).forEach(n => { if (!mark.get(n)) dfs(n); });
    const layer = new Map();
    post.slice().reverse().forEach(n => layer.set(n, Math.max(0, ...dagIn.get(n).map(p => (layer.get(p) || 0) + 1))));

    const comp = new Map(), comps = [];
    byPos.forEach(id => {
      if (comp.has(id)) return;
      const list = [], st = [id]; comp.set(id, comps.length);
      while (st.length) { const n = st.pop(); list.push(n); out.get(n).concat(inn.get(n)).forEach(m => { if (!comp.has(m)) { comp.set(m, comps.length); st.push(m); } }); }
      comps.push(list);
    });
    const GX = 110, GY = 40, GC = 120;
    const target = new Map(), colOf = new Map(), centerY = new Map();
    const originX = Math.min(...state.cards.map(c => c.x)), originY = Math.min(...state.cards.map(c => c.y));
    let cursorY = originY;
    const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;

    comps.filter(c => c.length > 1).forEach(list => {
      const minL = Math.min(...list.map(id => layer.get(id)));
      const maxL = Math.max(...list.map(id => layer.get(id)));
      const cols = Array.from({ length: maxL - minL + 1 }, () => []);
      list.forEach(id => cols[layer.get(id) - minL].push(id));
      cols.forEach(col => col.sort((p, q) => cardById(p).y - cardById(q).y));
      const idx = new Map();
      cols.forEach(col => col.forEach((id, i) => idx.set(id, i)));
      const bary = (id, nbrs) => { const v = nbrs.map(n => idx.get(n)).filter(x => x !== undefined); return v.length ? mean(v) : idx.get(id); };
      for (let it = 0; it < 4; it++) {
        for (let c = 1; c < cols.length; c++) { cols[c].sort((p, q) => bary(p, dagIn.get(p)) - bary(q, dagIn.get(q))); cols[c].forEach((id, i) => idx.set(id, i)); }
        for (let c = cols.length - 2; c >= 0; c--) { cols[c].sort((p, q) => bary(p, dagOut.get(p)) - bary(q, dagOut.get(q))); cols[c].forEach((id, i) => idx.set(id, i)); }
      }
      const cy = new Map();
      cols.forEach(col => { let y = 0; col.forEach(id => { const h = dims.get(id).h; cy.set(id, y + h / 2); y += h + GY; }); });
      const place = (col, desired) => {
        let bottom = -Infinity;
        col.forEach(id => {
          const h = dims.get(id).h;
          let c = desired.has(id) ? desired.get(id) : cy.get(id);
          if (c - h / 2 < bottom + GY) c = bottom + GY + h / 2;
          cy.set(id, c); bottom = c + h / 2;
        });
      };
      const down = () => { for (let c = 1; c < cols.length; c++) { const d = new Map(); cols[c].forEach(id => { const ps = dagIn.get(id).filter(p => cy.has(p)); if (ps.length) d.set(id, mean(ps.map(p => cy.get(p)))); }); place(cols[c], d); } };
      const up = () => { for (let c = cols.length - 2; c >= 0; c--) { const d = new Map(); cols[c].forEach(id => { const ss = dagOut.get(id).filter(s => cy.has(s)); if (ss.length) d.set(id, mean(ss.map(s => cy.get(s)))); }); place(cols[c], d); } };
      for (let it = 0; it < 6; it++) { down(); up(); }
      down();
      let top = Infinity, bottom = -Infinity;
      list.forEach(id => { top = Math.min(top, cy.get(id) - dims.get(id).h / 2); bottom = Math.max(bottom, cy.get(id) + dims.get(id).h / 2); });
      let x = originX;
      cols.forEach((col, ci) => {
        const w = Math.max(...col.map(id => dims.get(id).w));
        col.forEach(id => {
          target.set(id, { x: Math.round(x), y: Math.round(cursorY + cy.get(id) - dims.get(id).h / 2 - top) });
          colOf.set(id, ci); centerY.set(id, cy.get(id));
        });
        x += w + GX;
      });
      cursorY += (bottom - top) + GC;
    });

    const loose = comps.filter(c => c.length === 1).map(c => c[0]);
    if (loose.length) {
      const perRow = Math.max(1, Math.min(5, Math.ceil(Math.sqrt(loose.length))));
      for (let r = 0; r * perRow < loose.length; r++) {
        const row = loose.slice(r * perRow, r * perRow + perRow);
        let x = originX;
        row.forEach(id => { target.set(id, { x: Math.round(x), y: Math.round(cursorY) }); x += dims.get(id).w + GX; });
        cursorY += Math.max(...row.map(id => dims.get(id).h)) + GY;
      }
    }

    state.links.forEach(l => {
      if (!colOf.has(l.a) || !colOf.has(l.b) || comp.get(l.a) !== comp.get(l.b)) return;
      const ca = colOf.get(l.a), cb = colOf.get(l.b);
      if (ca < cb) { l.as = 'right'; l.bs = 'left'; }
      else if (ca > cb) { l.as = 'left'; l.bs = 'right'; }
      else if (centerY.get(l.a) <= centerY.get(l.b)) { l.as = 'bottom'; l.bs = 'top'; }
      else { l.as = 'top'; l.bs = 'bottom'; }
    });

    tidyUndo = before;
    animateCards(target, () => {
      scheduleSave();
      fitAll(1);
      showToast('Arranged ' + plural(state.cards.length, 'card', 'cards') + '.', true);
    });
  }
  function animateCards(target, done) {
    const from = new Map(state.cards.map(c => [c.id, { x: c.x, y: c.y }]));
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const dur = reduce ? 0 : 380, t0 = performance.now();
    animateCards.running = true;
    const step = (now) => {
      const t = dur ? Math.min(1, (now - t0) / dur) : 1;
      const e = 1 - Math.pow(1 - t, 3);
      state.cards.forEach(c => {
        const a = from.get(c.id), b = target.get(c.id); if (!a || !b) return;
        c.x = Math.round(a.x + (b.x - a.x) * e); c.y = Math.round(a.y + (b.y - a.y) * e);
        const el = cardEls.get(c.id); if (!el) return;
        const pos = `translate(${c.x}px, ${c.y}px)`;
        el.style.transform = pos; el.style.setProperty('--pos', pos);
      });
      renderLinks();
      if (t < 1) requestAnimationFrame(step); else { animateCards.running = false; done(); }
    };
    requestAnimationFrame(step);
  }
  function undoTidy() {
    if (!tidyUndo || readOnly) return;
    const snap = tidyUndo; tidyUndo = null;
    const target = new Map(snap.pos.map(p => [p.id, { x: p.x, y: p.y }]));
    const keep = new Set(state.links.map(l => l.id));
    state.links = snap.links.filter(l => keep.has(l.id) && cardById(l.a) && cardById(l.b));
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
    el.style.zIndex = ++zTop;
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const dx = (ev.clientX - sx) / view.k, dy = (ev.clientY - sy) / view.k;
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      if (!moved) { moved = true; dragCardId = id; el.classList.add('dragging'); beginFrameDrop([id]); }
      card.x = Math.round(ox + dx); card.y = Math.round(oy + dy);
      const pos = `translate(${card.x}px, ${card.y}px)`;
      el.style.transform = pos; el.style.setProperty('--pos', pos);
      trackFrameDrop(ev);
      renderLinks();
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      el.classList.remove('dragging');
      if (moved) { dragCardId = null; endFrameDrop(); refreshHighlights(); scheduleSave(); }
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
    cards.forEach(c => { const ce = cardEls.get(c.id); if (ce) ce.style.zIndex = ++zTop; });
    el.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 3) return;
      if (!moved) { moved = true; dragCardId = id; cards.forEach(c => { const ce = cardEls.get(c.id); if (ce) ce.classList.add('dragging'); }); beginFrameDrop(cards.map(c => c.id)); }
      const dx = (ev.clientX - sx) / view.k, dy = (ev.clientY - sy) / view.k;
      cards.forEach(c => {
        const p = start.get(c.id);
        c.x = Math.round(p.x + dx); c.y = Math.round(p.y + dy);
        const ce = cardEls.get(c.id); if (!ce) return;
        const pos = `translate(${c.x}px, ${c.y}px)`;
        ce.style.transform = pos; ce.style.setProperty('--pos', pos);
      });
      trackFrameDrop(ev);
      renderLinks();
    };
    const up = () => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up);
      cards.forEach(c => { const ce = cardEls.get(c.id); if (ce) ce.classList.remove('dragging'); });
      if (moved) { dragCardId = null; endFrameDrop(); refreshHighlights(); scheduleSave(); }
      else if (collapseOnClick) setSelected({ type: 'card', id });
      maybeApplyPending();
    };
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  }
  function startMarquee(e) {
    e.preventDefault();
    const base = new Set(multi.size ? multi : (selected && selected.type === 'card' ? [selected.id] : []));
    const sx = e.clientX, sy = e.clientY, vr = viewport.getBoundingClientRect();
    viewport.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const x1 = Math.min(sx, ev.clientX), y1 = Math.min(sy, ev.clientY), x2 = Math.max(sx, ev.clientX), y2 = Math.max(sy, ev.clientY);
      marquee.style.left = (x1 - vr.left) + 'px'; marquee.style.top = (y1 - vr.top) + 'px';
      marquee.style.width = (x2 - x1) + 'px'; marquee.style.height = (y2 - y1) + 'px';
      marquee.hidden = false;
      const a = toWorld(x1, y1), b = toWorld(x2, y2);
      const hits = state.cards.filter(c => { const r = rectOf(c.id); return r.x < b.x && r.x + r.w > a.x && r.y < b.y && r.y + r.h > a.y; }).map(c => c.id);
      multi = new Set([...base, ...hits]);
      selected = null;
      cardEls.forEach(ce => ce.classList.remove('selected'));
      paintMulti(); refreshHighlights();
    };
    const up = () => {
      viewport.removeEventListener('pointermove', move); viewport.removeEventListener('pointerup', up); viewport.removeEventListener('pointercancel', up);
      marquee.hidden = true;
      if (multi.size === 1) setMulti(multi); else refreshHighlights();
    };
    viewport.addEventListener('pointermove', move); viewport.addEventListener('pointerup', up); viewport.addEventListener('pointercancel', up);
  }
  function startResize(e, id, el, handle) {
    e.preventDefault(); e.stopPropagation();
    const card = cardById(id); if (!card) return;
    const sx = e.clientX, sy = e.clientY, w0 = el.offsetWidth, h0 = el.offsetHeight;
    let moved = false;
    el.style.zIndex = ++zTop;
    handle.setPointerCapture(e.pointerId);
    const move = (ev) => {
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < 2) return;
      if (!moved) { moved = true; resizingId = id; el.classList.add('resizing'); document.body.classList.add('resizing'); }
      card.w = Math.round(Math.min(card.image ? IMG_MAX_W : MAX_W, Math.max(MIN_W, w0 + (ev.clientX - sx) / view.k)));
      card.h = Math.round(Math.max(60, h0 + (ev.clientY - sy) / view.k));
      sizeCardEl(el, card);
      el.querySelectorAll('textarea').forEach(autosize);
      renderLinks();
    };
    const up = () => {
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      el.classList.remove('resizing'); document.body.classList.remove('resizing');
      if (moved) {
        if (card.h && el.offsetHeight > card.h + 1) card.h = el.offsetHeight;
        resizingId = null; refreshHighlights(); scheduleSave();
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
    connecting = { from: fromId, target: null, side: null };
    document.body.classList.add('connecting');
    capEl.setPointerCapture(e.pointerId);
    const clearHot = () => {
      const el = connecting.target && cardEls.get(connecting.target);
      if (el) { el.classList.remove('drop-target'); el.querySelectorAll('.anchor.hot').forEach(a => a.classList.remove('hot')); }
    };
    const track = (ev) => {
      const p = toWorld(ev.clientX, ev.clientY);
      const hit = document.elementFromPoint(ev.clientX, ev.clientY);
      const tEl = hit && hit.closest ? hit.closest('.card') : null;
      const tid = tEl && tEl.dataset.id !== fromId ? tEl.dataset.id : null;
      if (tid !== connecting.target) { clearHot(); connecting.target = tid; if (tid) cardEls.get(tid).classList.add('drop-target'); }
      const ra = rectOf(fromId), fr = fromPin ? pinRect(fromId, fromPin) : null;
      const pa = fr ? pinAnchor(fr, p.x, p.y) : sidePoint(ra, fromSide || facing(ra, p.x, p.y));
      let geo;
      if (tid) {
        const rb = rectOf(tid), side = nearestSide(rb, p.x, p.y);
        connecting.side = side;
        const pinHit = hit.closest('[data-pin]');
        const tp = pinHit && tEl.contains(pinHit) ? pinHit.dataset.pin : null;
        const tr = tp ? pinRect(tid, tp) : null;
        connecting.pin = tr ? tp : null;
        cardEls.get(tid).querySelectorAll('.anchor').forEach(a => a.classList.toggle('hot', !tr && a.dataset.side === side));
        const pb = tr ? pinAnchor(tr, pa.x, pa.y) : sidePoint(rb, side);
        geo = { ...curve(pa, pb, pb), pb };
      } else {
        connecting.side = null; connecting.pin = null;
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
      const target = connecting.target, side = connecting.side, tpin = connecting.pin || null;
      clearHot();
      temp.remove(); dot.remove();
      connecting = null;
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
    if (editingTag && !e.target.closest('.tag')) closeTagPop();
    if (e.target.closest('.anchor')) { if (!readOnly && e.button === 0) startConnect(e, id, e.target.closest('.anchor')); return; }
    const pinT = e.target.closest('.pin'), boxT = e.target.closest('.img-box');
    if (!readOnly && e.button === 0 && annotating === id && boxT && !e.target.closest('button') && !e.shiftKey) {
      if (!(selected && selected.type === 'card' && selected.id === id)) setSelected({ type: 'card', id });
      startAnnotate(e, id, el, pinT); return;
    }
    if (pinT && !readOnly && e.button === 0 && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (!(selected && selected.type === 'card' && selected.id === id)) setSelected({ type: 'card', id });
      startPinConnect(e, id, pinT); return;
    }
    const onContent = !!e.target.closest('textarea, button, .resize');
    if ((e.shiftKey || e.ctrlKey || e.metaKey) && !readOnly && e.button === 0 && !onContent) {
      e.preventDefault();
      const set = new Set(multi.size ? multi : (selected && selected.type === 'card' ? [selected.id] : []));
      if (set.has(id)) set.delete(id); else set.add(id);
      if (!set.size) setSelected(null); else setMulti(set);
      if (multi.size > 1 && multi.has(id)) startGroupDrag(e, [...multi], el, false);
      return;
    }
    if (multi.size > 1 && multi.has(id) && !readOnly && e.button === 0 && !onContent) {
      if (document.activeElement && cardsLayer.contains(document.activeElement)) document.activeElement.blur();
      startGroupDrag(e, [...multi], el, true);
      return;
    }
    if (!(selected && selected.type === 'card' && selected.id === id)) setSelected({ type: 'card', id });
    if (readOnly || e.button !== 0) return;
    if (e.target.closest('.resize')) { startResize(e, id, el, e.target.closest('.resize')); return; }
    if (e.target.closest('textarea, button')) return;
    if (document.activeElement && el.contains(document.activeElement)) document.activeElement.blur();
    startCardDrag(e, id, el);
  });
  cardsLayer.addEventListener('dblclick', (e) => {
    const ibox = e.target.closest('.img-box');
    if (ibox && !readOnly && !e.target.closest('button')) { const cid = ibox.closest('.card').dataset.id; if (annotating !== cid) setAnnotating(cid); return; }
    const handle = e.target.closest('.resize'); if (!handle || readOnly) return;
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
    if (t) setHotPin(t.closest('.card'), t.dataset.pin); else if (hoverPin) setHotPin(null, null);
  });
  cardsLayer.addEventListener('pointerleave', () => { if (hoverPin) setHotPin(null, null); });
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
    const el = cardEls.get(card.id); if (!el) return;
    const vr = viewport.getBoundingClientRect();
    view.x = vr.width / 2 - (card.x + el.offsetWidth / 2) * view.k;
    view.y = vr.height / 2 - (card.y + el.offsetHeight / 2) * view.k;
    applyView();
    setSelected({ type: 'card', id: card.id });
    el.style.zIndex = ++zTop;
  }
  cardsLayer.addEventListener('click', (e) => {
    const el = e.target.closest('.card'); if (!el) return;
    const card = cardById(el.dataset.id); if (!card) return;
    if (e.target.closest('.card-num')) { copyRef(card); return; }
    if (e.target.closest('.desc-more')) { toggleDesc(el, !el.classList.contains('desc-open')); return; }
    if (e.target.closest('.pn-n')) { copyRef(card, pinOf(card.id, e.target.closest('.pn').dataset.pin)); return; }
    if (e.target.closest('.notes-more')) { el.classList.toggle('notes-open'); renderImage(el, card); renderLinks(); return; }
    if (readOnly) return;
    if (e.target.closest('.check')) { card.done = !card.done; updateCardEl(card); scheduleSave(); return; }
    if (e.target.closest('.card-del')) { deleteCard(card.id); return; }
    if (e.target.closest('.annot-btn')) { setAnnotating(annotating === card.id ? null : card.id); return; }
    if (e.target.closest('.pn-del')) { deletePin(card.id, e.target.closest('.pn').dataset.pin); return; }
    if (e.target.closest('.card-out')) { takeOutOfFrame(multi.has(card.id) ? [...multi] : [card.id]); return; }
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
    if (!editingTag) return null;
    const c = cardById(editingTag.cardId);
    return c ? { card: c, tag: c.tags.find(t => t.id === editingTag.tagId) } : null;
  }
  function placePop() {
    const ct = currentTag(); if (!ct || !ct.tag || !cardEls.get(ct.card.id)) return;
    const chip = cardEls.get(ct.card.id).querySelector(`.tag[data-tag="${ct.tag.id}"]`);
    const r = (chip || cardEls.get(ct.card.id)).getBoundingClientRect();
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
    if (readOnly) return;
    editingTag = { cardId, tagId };
    const ct = currentTag(); if (!ct || !ct.tag) { editingTag = null; return; }
    popLabel.value = ct.tag.label;
    syncPopSwatches(ct.tag.color);
    syncPopMode(ct.tag.prop === 'type' ? 'type' : 'custom');
    pop.hidden = false;
    placePop();
    if (popMode === 'custom') requestAnimationFrame(() => { popLabel.focus(); popLabel.select(); });
  }
  function closeTagPop(skipSave) {
    if (!editingTag) return;
    const ct = currentTag();
    if (ct && ct.tag && !ct.tag.label.trim()) {
      ct.card.tags = ct.card.tags.filter(t => t.id !== ct.tag.id);
      updateCardEl(ct.card); renderLinks();
    }
    editingTag = null; pop.hidden = true;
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
    ct.card.tags = ct.card.tags.filter(t => t.id !== editingTag.tagId);
    updateCardEl(ct.card); renderLinks();
    editingTag = null; pop.hidden = true; scheduleSave(); maybeApplyPending();
  });
  pop.addEventListener('pointerdown', (e) => e.stopPropagation());
  document.addEventListener('pointerdown', (e) => {
    if (editingTag && !pop.contains(e.target) && !e.target.closest('.tag')) closeTagPop();
    if (!boardPanel.hidden && !boardPanel.contains(e.target) && !boardBtn.contains(e.target)) closeBoardPanel();
  }, true);

  /* ---------- history ---------- */
  const HIST_MAX = 100;
  const undoBtn = $('#undo'), redoBtn = $('#redo');
  let undoStack = [], redoStack = [], histSnap = null, histTimer = null, histMuted = false;
  const snapState = () => JSON.stringify(clean(state));
  function syncHistUI() {
    undoBtn.disabled = readOnly || !loaded || !(undoStack.length || histTimer);
    redoBtn.disabled = readOnly || !loaded || !redoStack.length;
  }
  function histReset() {
    clearTimeout(histTimer); histTimer = null;
    undoStack = []; redoStack = []; histSnap = snapState();
    syncHistUI();
  }
  function histPush(prev) {
    undoStack.push(prev);
    if (undoStack.length > HIST_MAX) undoStack.shift();
    redoStack = [];
  }
  function histCheckpoint() {
    clearTimeout(histTimer); histTimer = null;
    const cur = snapState();
    if (histSnap !== null && cur !== histSnap) histPush(histSnap);
    histSnap = cur;
    syncHistUI();
  }
  function histTouch() {
    if (histMuted) return;
    clearTimeout(histTimer);
    histTimer = setTimeout(histCheckpoint, 500);
    syncHistUI();
  }
  function histRemote() {
    const cur = snapState();
    if (histSnap !== null && cur !== histSnap) histPush(histSnap);
    histSnap = cur;
    syncHistUI();
  }
  function histApply(json) {
    if (editingTag) closeTagPop(true);
    if (labelEdit) endLabelEdit(false);
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    state = clean(JSON.parse(json));
    selected = null; multi.clear(); hoverCard = null; hoverLink = null;
    tidyUndo = null; hideToast();
    syncAll();
    histSnap = snapState();
    histMuted = true; scheduleSave(); histMuted = false;
    syncHistUI();
  }
  const histBusy = () => !!(dragCardId || frameDragId || resizingId || connecting);
  function undo() {
    if (readOnly || !loaded || histBusy()) return;
    histCheckpoint();
    if (!undoStack.length) return;
    redoStack.push(histSnap);
    const prev = undoStack.pop();
    const keep = redoStack;
    histApply(prev);
    redoStack = keep; syncHistUI();
  }
  function redo() {
    if (readOnly || !loaded || histBusy()) return;
    histCheckpoint();
    if (!redoStack.length) return;
    const next = redoStack.pop();
    undoStack.push(histSnap);
    const keep = redoStack;
    histApply(next);
    redoStack = keep; syncHistUI();
  }
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);

  /* ---------- tag filter ---------- */
  const filterBox = $('#tag-filter'), filterInput = $('#filter-input'), filterMenu = $('#filter-menu'), filterChips = $('#filter-chips'), filterCount = $('#filter-count');
  let filterActive = 0;
  function boardTags() {
    const m = new Map();
    state.cards.forEach(c => c.tags.forEach(t => {
      if (!t.label.trim()) return;
      const k = tagKey(t);
      if (!m.has(k)) m.set(k, { key: k, prop: t.prop, label: t.label.trim(), color: t.color, count: 0 });
      m.get(k).count++;
    }));
    return [...m.values()].sort((a, b) => (a.prop === b.prop ? 0 : a.prop === 'type' ? -1 : 1) || a.label.localeCompare(b.label));
  }
  function renderFilter() {
    filterKeys = new Set(filterTags.map(t => t.key));
    filterChips.textContent = '';
    filterTags.forEach(t => {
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
    cardEls.forEach((el, id) => { const c = cardById(id); const on = !!c && matchesFilter(c); if (on) n++; el.classList.toggle('match', on); });
    filterCount.textContent = filterKeys.size ? plural(n, 'card', 'cards') : '';
    filterBox.classList.toggle('active', filterKeys.size > 0);
    filterInput.placeholder = filterKeys.size ? 'Add tag' : 'Filter by tag or #number';
    if (!filterMenu.hidden) renderFilterMenu();
  }
  function filterOptions() {
    const q = filterInput.value.trim().toLowerCase();
    return boardTags().filter(t => !filterKeys.has(t.key) && (!q || t.label.toLowerCase().includes(q)));
  }
  const numQuery = () => {
    const m = filterInput.value.trim().match(/^#?(\d+)(?:\.(\d+))?$/); if (!m) return null;
    const card = state.cards.find(c => c.num === +m[1]); if (!card) return null;
    if (!m[2]) return { card, pin: null };
    const pin = (card.marks || []).find(p => p.n === +m[2]);
    return pin ? { card, pin } : null;
  };
  function renderFilterMenu() {
    const opts = filterOptions();
    filterActive = Math.min(filterActive, Math.max(0, opts.length - 1));
    filterMenu.textContent = '';
    const target = numQuery();
    if (target) {
      const g = document.createElement('div'); g.className = 'filter-goto';
      const b = document.createElement('b');
      b.textContent = target.pin ? '#' + target.card.num + '.' + target.pin.n + ' ' + (target.pin.note || 'Marker ' + target.pin.n) : '#' + target.card.num + ' ' + (target.card.title || 'Untitled card');
      g.append('Enter: go to ', b);
      filterMenu.appendChild(g);
    }
    if (!opts.length) {
      const p = document.createElement('div'); p.className = 'filter-empty';
      p.textContent = boardTags().length ? 'No other tags match' : 'No tags on this board yet';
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
    const t = boardTags().find(x => x.key === key); if (!t || filterKeys.has(key)) return;
    filterTags.push({ key: t.key, prop: t.prop, label: t.label, color: t.color });
    filterInput.value = ''; filterActive = 0;
    renderFilter();
  }
  function removeFilter(key) { filterTags = filterTags.filter(t => t.key !== key); renderFilter(); }
  filterBox.addEventListener('pointerdown', (e) => { if (!e.target.closest('button')) { e.preventDefault(); filterInput.focus(); } });
  filterInput.addEventListener('focus', openFilterMenu);
  filterInput.addEventListener('input', () => { filterActive = 0; filterMenu.hidden = false; renderFilterMenu(); });
  filterInput.addEventListener('keydown', (e) => {
    const opts = filterOptions();
    if (e.key === 'ArrowDown') { e.preventDefault(); filterActive = Math.min(opts.length - 1, filterActive + 1); renderFilterMenu(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); filterActive = Math.max(0, filterActive - 1); renderFilterMenu(); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const target = numQuery();
      if (target) { filterInput.value = ''; closeFilterMenu(); filterInput.blur(); goToCard(target.card); if (target.pin) flashPin(target.card, target.pin); }
      else if (opts[filterActive]) addFilter(opts[filterActive].key);
    }
    else if (e.key === 'Backspace' && !filterInput.value && filterTags.length) { removeFilter(filterTags[filterTags.length - 1].key); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (filterInput.value) { filterInput.value = ''; renderFilterMenu(); } else { closeFilterMenu(); filterInput.blur(); } }
  });
  filterInput.addEventListener('blur', () => setTimeout(() => { if (document.activeElement !== filterInput) closeFilterMenu(); }, 0));
  filterMenu.addEventListener('pointerdown', (e) => e.preventDefault());
  filterMenu.addEventListener('click', (e) => { const b = e.target.closest('.filter-opt'); if (b) { addFilter(b.dataset.key); filterInput.focus(); } });
  filterChips.addEventListener('click', (e) => { const x = e.target.closest('.chip-x'); if (x) removeFilter(x.dataset.key); });

  /* ---------- boards ---------- */
  const ICON_EDIT = '<svg viewBox="0 0 14 14"><path d="M9.5 2.5l2 2L5 11l-2.5.5L3 9z"/></svg>';
  const ICON_DEL = '<svg viewBox="0 0 16 16"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M5 4.5l.6 8.5h4.8l.6-8.5"/></svg>';
  const cardCount = (b) => (b.id === currentId ? state.cards.length : ((b.data && Array.isArray(b.data.cards)) ? b.data.cards.length : 0));
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

  function renderBoardUI() {
    $('#board-name').textContent = currentId ? meta.name : 'Boards';
    boardBtn.title = currentId ? 'Board: ' + meta.name + ' (switch board)' : 'Switch board';
    if (boardPanel.hidden) return;
    const typing = boardList.querySelector('.row-edit input');
    if (boardEdit && boardEdit.kind === 'rename' && typing && typing === document.activeElement) return;
    const list = sortedBoards();
    $('#board-count').textContent = plural(list.length, 'board', 'boards');
    boardList.textContent = '';
    list.forEach(b => {
      const li = document.createElement('li');
      li.className = 'board-row' + (b.id === currentId ? ' current' : '');
      const name = b.id === currentId ? meta.name : b.name;
      if (boardEdit && boardEdit.id === b.id && boardEdit.kind === 'rename') {
        const form = document.createElement('form'); form.className = 'row-edit';
        const input = document.createElement('input'); input.type = 'text'; input.maxLength = 80; input.value = name; input.id = 'rename-' + b.id;
        input.setAttribute('aria-label', 'Board name');
        const ok = document.createElement('button'); ok.type = 'submit'; ok.className = 'mini ok'; ok.textContent = 'Save';
        form.append(input, ok);
        form.addEventListener('submit', (ev) => { ev.preventDefault(); renameBoard(b.id, input.value); });
        input.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.preventDefault(); ev.stopPropagation(); boardEdit = null; renderBoardUI(); } });
        li.appendChild(form);
        requestAnimationFrame(() => { input.focus(); input.select(); });
      } else if (boardEdit && boardEdit.id === b.id && boardEdit.kind === 'delete') {
        const box = document.createElement('div'); box.className = 'row-confirm';
        const p = document.createElement('p');
        p.textContent = 'Delete “' + name + '” and its ' + plural(cardCount(b), 'card', 'cards') + '? This can’t be undone.';
        const row = document.createElement('div');
        const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'mini'; cancel.textContent = 'Cancel';
        const del = document.createElement('button'); del.type = 'button'; del.className = 'mini danger solid'; del.textContent = 'Delete board';
        cancel.addEventListener('click', () => { boardEdit = null; renderBoardUI(); });
        del.addEventListener('click', () => deleteBoard(b.id));
        row.append(cancel, del); box.append(p, row); li.appendChild(box);
      } else {
        const open = document.createElement('button'); open.type = 'button'; open.className = 'board-open';
        const t = document.createElement('b'); t.textContent = name;
        const s = document.createElement('small'); s.textContent = plural(cardCount(b), 'card', 'cards') + (b.id === currentId ? ' · open' : '');
        open.append(t, s);
        open.addEventListener('click', () => { closeBoardPanel(); openBoard(b.id); });
        li.appendChild(open);
        if (!readOnly) {
          const ren = document.createElement('button'); ren.type = 'button'; ren.className = 'row-btn'; ren.innerHTML = ICON_EDIT;
          ren.setAttribute('aria-label', 'Rename ' + name); ren.title = 'Rename';
          ren.addEventListener('click', () => { boardEdit = { id: b.id, kind: 'rename' }; renderBoardUI(); });
          const del = document.createElement('button'); del.type = 'button'; del.className = 'row-btn del'; del.innerHTML = ICON_DEL;
          del.setAttribute('aria-label', 'Delete ' + name); del.title = 'Delete board';
          del.addEventListener('click', () => { boardEdit = { id: b.id, kind: 'delete' }; renderBoardUI(); });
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
    if (!loaded) return;
    boardEdit = null;
    boardPanel.hidden = false; boardBtn.setAttribute('aria-expanded', 'true');
    renderBoardUI(); placeBoardPanel();
  }
  function closeBoardPanel() {
    if (boardPanel.hidden) return;
    boardPanel.hidden = true; boardBtn.setAttribute('aria-expanded', 'false'); boardEdit = null;
  }
  boardBtn.addEventListener('click', () => (boardPanel.hidden ? openBoardPanel() : closeBoardPanel()));
  boardPanel.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !boardEdit) { e.stopPropagation(); closeBoardPanel(); boardBtn.focus(); } });
  $('#board-new').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#board-new-name');
    const name = input.value.trim(); if (!name || readOnly) return;
    input.value = '';
    closeBoardPanel();
    createBoard(name);
  });

  async function openBoard(id) {
    if (!boards.has(id)) return;
    if (id === currentId) { renderBoardUI(); return; }
    closeTagPop(true);
    if (document.activeElement && cardsLayer.contains(document.activeElement)) document.activeElement.blur();
    await flushNow();
    const b = boards.get(id); if (!b) return;
    currentId = id;
    meta = { name: b.name, createdAt: b.createdAt };
    state = clean(b.data || {});
    lastSavedJson = b.unsaved ? null : currentBody();
    dirty = false; pendingRemote = null; selected = null; hoverCard = null; hoverLink = null;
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
    boards.set(id, { id, name: (name || 'Untitled board').slice(0, 80), createdAt: Date.now(), data: { cards: [], links: [] }, unsaved: true });
    return openBoard(id).then(() => { if (!quiet) scheduleSave(); });
  }
  async function renameBoard(id, raw) {
    const name = (String(raw || '').trim() || 'Untitled board').slice(0, 80);
    boardEdit = null;
    if (id === currentId) { meta.name = name; const b = boards.get(id); if (b) b.name = name; scheduleSave(); renderBoardUI(); syncAll(); return; }
    const b = boards.get(id); if (!b) return;
    b.name = name;
    renderBoardUI();
    try { await writeBoard(id, bodyOf(name, b.createdAt, b.data || {})); savedStatus(); }
    catch (err) { handleWriteError(err, () => renameBoard(id, name)); }
  }
  async function deleteBoard(id) {
    boardEdit = null;
    const b = boards.get(id); if (!b) return;
    if (id === currentId) { clearTimeout(saveTimer); dirty = false; while (writing) await sleep(40); }
    try {
      if (!b.unsaved) {
        if (mode === 'db') await db.collection('boards').doc(id).delete();
        else { delete localStore.boards[id]; lsSet(LOCAL_KEY, JSON.stringify(localStore)); }
      }
    } catch (err) { handleWriteError(err, () => {}); return; }
    boards.delete(id);
    try { localStorage.removeItem(VIEW_KEY + id); } catch (e) {}
    if (id === currentId) {
      currentId = null;
      const next = sortedBoards()[0];
      if (next) await openBoard(next.id); else await createBoard('Untitled board', true);
    }
    renderBoardUI();
    savedStatus();
  }
  /* ---------- export / import ---------- */
  let downloadsCap = null;
  const ioMsg = $('#io-msg');
  function ioNote(text, kind) { ioMsg.textContent = text; ioMsg.dataset.kind = kind || ''; }
  function snapshotAll() {
    return sortedBoards().map(b => b.id === currentId
      ? { id: b.id, name: meta.name, createdAt: meta.createdAt, ...clean(state) }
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
    if (downloadsCap) {
      try { await downloadsCap.save({ filename, data: payload }); ioNote('Exported ' + n + ' to ' + filename + '.'); }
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
    if (!file || readOnly) return;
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
    const names = new Set([...boards.values()].map(b => b.name));
    const created = [];
    ioNote('Importing ' + plural(incoming.length, 'board', 'boards') + '…');
    for (let i = 0; i < incoming.length; i++) {
      const src = incoming[i] || {};
      const keepId = typeof src.id === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(src.id) && !boards.has(src.id);
      const id = keepId ? src.id : uid();
      let name = nameOf(src);
      if (names.has(name)) name = (name + ' (imported)').slice(0, 80);
      names.add(name);
      const createdAt = Date.now() + i;
      const json = bodyOf(name, createdAt, src);
      boards.set(id, { id, name, createdAt, data: JSON.parse(json), unsaved: true });
      try { await writeBoard(id, json); created.push(id); }
      catch (err) { boards.delete(id); handleWriteError(err, () => {}); ioNote('Import stopped after ' + plural(created.length, 'board', 'boards') + '.', 'error'); renderBoardUI(); return; }
    }
    ioNote('Imported ' + plural(created.length, 'board', 'boards') + '.');
    renderBoardUI();
    if (created[0]) { await openBoard(created[0]); }
  });

  window.addEventListener('hashchange', () => {
    const m = location.hash.match(/^#b-([A-Za-z0-9_-]+)$/);
    if (m && boards.has(m[1]) && m[1] !== currentId) openBoard(m[1]);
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
    if (e.shiftKey && !readOnly && e.button === 0 && e.pointerType !== 'touch') { startMarquee(e); return; }
    if (selected || multi.size) setSelected(null);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    viewport.setPointerCapture(e.pointerId);
    if (pointers.size === 1) { pan = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y }; viewport.classList.add('panning'); }
    else if (pointers.size === 2) {
      const [p1, p2] = [...pointers.values()];
      pinch = { d: Math.hypot(p2.x - p1.x, p2.y - p1.y), k: view.k };
      pan = null;
    }
  });
  viewport.addEventListener('pointermove', (e) => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinch && pointers.size >= 2) {
      const [p1, p2] = [...pointers.values()];
      const d = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      zoomAt((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, (pinch.k * d / pinch.d) / view.k);
    } else if (pan) {
      view.x = pan.vx + (e.clientX - pan.x); view.y = pan.vy + (e.clientY - pan.y); applyView();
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
    if (!isBackground(e.target) || readOnly || !loaded) return;
    const p = toWorld(e.clientX, e.clientY);
    addCard(p.x - CARD_W / 2, p.y - 24);
  });
  viewport.addEventListener('wheel', (e) => {
    if (e.target.closest && e.target.closest('textarea') && !e.ctrlKey) return;
    e.preventDefault();
    if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.0045));
    else { view.x -= e.deltaX; view.y -= e.deltaY; applyView(); }
    if (editingTag) placePop();
  }, { passive: false });

  /* ---------- toolbar + keys ---------- */
  $('#new-card').addEventListener('click', addCardAtCenter);
  $('#add-image').addEventListener('click', () => $('#image-file').click());
  $('#image-file').addEventListener('change', (e) => { const files = [...(e.target.files || [])]; e.target.value = ''; if (files.length) addImageFiles(files); });
  viewport.addEventListener('pointermove', (e) => { lastClient = { x: e.clientX, y: e.clientY }; });
  window.addEventListener('paste', (e) => {
    const a = document.activeElement;
    if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT')) return;
    const items = [...((e.clipboardData && e.clipboardData.items) || [])];
    const files = items.filter(i => i.kind === 'file' && /^image\//.test(i.type)).map(i => i.getAsFile()).filter(Boolean);
    if (!files.length || readOnly || !loaded) return;
    e.preventDefault();
    const r = viewport.getBoundingClientRect();
    const inside = lastClient && lastClient.x >= r.left && lastClient.x <= r.right && lastClient.y >= r.top && lastClient.y <= r.bottom;
    addImageFiles(files, inside ? toWorld(lastClient.x, lastClient.y) : null);
  });
  const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  viewport.addEventListener('dragover', (e) => { if (!hasFiles(e) || readOnly) return; e.preventDefault(); viewport.classList.add('drop-image'); });
  viewport.addEventListener('dragleave', (e) => { if (e.target === viewport) viewport.classList.remove('drop-image'); });
  viewport.addEventListener('drop', (e) => {
    viewport.classList.remove('drop-image');
    if (!hasFiles(e) || readOnly) return;
    e.preventDefault();
    addImageFiles(e.dataTransfer.files, toWorld(e.clientX, e.clientY));
  });
  $('#empty-new').addEventListener('click', addCardAtCenter);
  const zoomCenter = (f) => { const r = viewport.getBoundingClientRect(); zoomAt(r.left + r.width / 2, r.top + r.height / 2, f); };
  $('#zoom-in').addEventListener('click', () => zoomCenter(1.2));
  $('#zoom-out').addEventListener('click', () => zoomCenter(1 / 1.2));
  $('#zoom-level').addEventListener('click', () => zoomCenter(1 / view.k));
  $('#zoom-fit').addEventListener('click', () => fitAll());
  window.addEventListener('keydown', (e) => {
    const a = document.activeElement;
    const typing = a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT');
    if (e.key === 'Escape') { if (editingTag) closeTagPop(); else if (!boardPanel.hidden) closeBoardPanel(); else if (annotating && !typing) setAnnotating(null); else if (selected || multi.size) setSelected(null); return; }
    if (typing || readOnly || !loaded) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'y' || e.key === 'Y')) { e.preventDefault(); redo(); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && annotating && selPin && selPin.card === annotating) { e.preventDefault(); deletePin(selPin.card, selPin.pin); return; }
    if ((e.key === 'Delete' || e.key === 'Backspace') && (selected || multi.size)) {
      e.preventDefault();
      if (multi.size) { const ids = [...multi]; multi.clear(); paintMulti(); ids.forEach(deleteCard); }
      else if (selected.type === 'card') deleteCard(selected.id); else if (selected.type === 'frame') deleteFrame(selected.id); else deleteLink(selected.id);
    }
    if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) { e.preventDefault(); if (state.cards.length) setMulti(state.cards.map(c => c.id)); }
    if ((e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); addCardAtCenter(); }
    if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) { e.preventDefault(); addFrame(); }
    if ((e.key === 'm' || e.key === 'M') && !e.ctrlKey && !e.metaKey && !e.altKey && selected && selected.type === 'card') {
      const c = cardById(selected.id); if (c && c.image) { e.preventDefault(); setAnnotating(annotating === c.id ? null : c.id); }
    }
  });
  window.addEventListener('resize', () => { if (editingTag) placePop(); if (!boardPanel.hidden) placeBoardPanel(); });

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
  function pickInitialBoard() {
    const m = location.hash.match(/^#b-([A-Za-z0-9_-]+)$/);
    if (m && boards.has(m[1])) return m[1];
    const last = lsGet(LAST_KEY);
    if (last && boards.has(last)) return last;
    const first = sortedBoards()[0];
    return first ? first.id : null;
  }
  async function finishLoad() {
    loaded = true;
    $('#new-card').disabled = readOnly;
    $('#tidy').disabled = readOnly;
    $('#add-frame').disabled = readOnly;
    $('#add-image').disabled = readOnly;
    syncHistUI();
    const id = pickInitialBoard();
    if (id) await openBoard(id); else await createBoard('My first board', true);
    if (!readOnly) savedStatus();
  }
  function startLocal() {
    mode = 'local';
    let store = null;
    try { store = JSON.parse(lsGet(LOCAL_KEY) || 'null'); } catch (e) {}
    if (!store || typeof store.boards !== 'object') {
      store = { boards: {} };
      try {
        const old = JSON.parse(lsGet(OLD_LOCAL_KEY) || 'null');
        if (old && Array.isArray(old.cards) && old.cards.length) store.boards.main = { name: 'My board', createdAt: 0, ...clean(old) };
      } catch (e) {}
    }
    localStore = store;
    Object.keys(store.boards).forEach(id => {
      const d = store.boards[id] || {};
      boards.set(id, { id, name: nameOf(d), createdAt: +d.createdAt || 0, data: d, unsaved: false });
    });
    finishLoad();
  }
  function startDb(database) {
    db = database;
    mode = 'db';
    setStatus('saving', 'Loading boards…');
    let reached = false;
    const timer = setTimeout(() => { if (!reached) setStatus('warn', loaded ? 'May be out of date' : 'Can’t reach saved boards yet'); }, 10000);
    let col;
    try { col = db.collection('boards'); } catch (e) { startLocal(); return; }
    col.onSnapshot((snap) => {
      if (!snap.metadata.fromCache && !reached) { reached = true; clearTimeout(timer); }
      if (!loaded && snap.metadata.fromCache && snap.empty) return;
      const next = new Map();
      snap.docs.forEach(d => {
        const data = d.data() || {};
        const prev = boards.get(d.id);
        next.set(d.id, { id: d.id, name: nameOf(data), createdAt: +data.createdAt || 0, data, unsaved: false, _prev: prev });
      });
      boards.forEach((b, id) => { if (b.unsaved && !next.has(id)) next.set(id, b); });
      next.forEach(b => delete b._prev);
      const hadCurrent = currentId && boards.has(currentId);
      boards = next;
      if (!loaded) { finishLoad(); return; }
      if (reached && statusEl.dataset.kind === 'warn' && !readOnly) savedStatus();
      if (currentId && !boards.has(currentId) && hadCurrent) {
        currentId = null;
        const first = sortedBoards()[0];
        if (first) openBoard(first.id); else createBoard('Untitled board', true);
        return;
      }
      const cur = currentId && boards.get(currentId);
      if (cur && !cur.unsaved && !snap.metadata.hasPendingWrites) {
        const json = remoteBody(cur.data);
        if (json !== lastSavedJson) {
          if (dirty || writing || interacting()) pendingRemote = cur.data;
          else applyRemote(cur.data);
        }
      }
      renderBoardUI();
    }, (err) => {
      clearTimeout(timer);
      if (!loaded) startLocal();
      if (err && (err.code === 'revoked' || err.code === 'not_granted')) setReadOnly(true);
      else setStatus('error', 'Live sync stopped, reload to reconnect');
    });
  }

  view = { x: viewport.clientWidth / 2 - CARD_W / 2, y: viewport.clientHeight / 2 - 80, k: 1 };
  applyView();
  syncAll();
  if (window.claude && typeof window.claude.use === 'function') {
    window.claude.use('downloads').then((d) => { downloadsCap = d || null; }).catch(() => {});
    window.claude.use('assets').then((a) => { assetsCap = a || null; }).catch(() => {});
    window.claude.use('db').then((database) => { if (database) startDb(database); else startLocal(); }).catch(() => startLocal());
  } else {
    startLocal();
  }
})();
