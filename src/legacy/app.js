import { CARD_W } from '../schema/constants';
import { cardById, store } from '../store/store';
import { initFilter, renderFilter } from '../features/filter/filter-ui';
import { setupDesktop } from '../features/desktop/desktop';
import { applyView, initCanvas, initZoomControls, syncAll } from '../features/canvas/canvas';
import { closeTagPop, closeTagPopOnOutsidePress, initTags, placePop } from '../features/tags/tags';
import { paintMulti, setMulti, setSelected } from '../features/selection/selection';
import { initHistory, redo, undo } from '../features/history/history-ui';
import { initCleanImages, initImages } from '../features/images/images';
import { initIo } from '../features/io/io';
import { initTidy } from '../features/tidy/tidy-ui';
import { deleteLink, initLinks } from '../features/links/links';
import { addFrame, deleteFrame, initFrames } from '../features/frames/frames';
import { deletePin, setAnnotating } from '../features/pins/pins';
import { addCardAtCenter, deleteCard, initCards } from '../features/cards/cards';
import { closeBoardPanel, initBoards, placeBoardPanel } from '../features/boards/boards';
import { startDb, startLocal } from '../features/persistence/persistence';

(() => {
  const $ = (s) => document.querySelector(s);
  const viewport = $('#viewport');
  const boardBtn = $('#board-btn'), boardPanel = $('#board-panel');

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
