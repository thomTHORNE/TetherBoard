// Boot only. The stylesheet is imported first; the build puts it back in
// <head> where v1's <style> was (see vite.config.ts).
import './styles/app.css';
// Boot runs v1's load-time sequence (docs/archive/v1-map.md section 5) in
// v1's order. v1 ran its script as a classic <script>, the last element of
// <body>, while document.readyState was still 'loading'. As a module this is
// deferred and runs at 'interactive', just before DOMContentLoaded. Every
// element v1 queries already exists in both cases, and v1 never reads
// readyState, document.currentScript or DOMContentLoaded, so nothing changes.
// It runs in strict mode; it creates no implicit globals. v1's script was one
// IIFE; module scope is already private, so its body runs unwrapped, in the
// same order.
import { CARD_W } from './schema/constants';
import { store } from './store/store';
import { initFilter } from './features/filter/filter-ui';
import { initActionList } from './features/field/action-list';
import { initFieldState } from './features/field/field-state';
import { initResults } from './features/field/results';
import { initViewChips } from './features/field/view-chips';
import { setupDesktop } from './features/desktop/desktop';
import { applyView, initCanvas, initZoomControls, syncAll } from './features/canvas/canvas';
import { initTags } from './features/tags/tags';
import { initHistory } from './features/history/history-ui';
import { initCleanImages, initImages } from './features/images/images';
import { initCopyPicture } from './features/images/copy-picture';
import { initPasteBox } from './features/images/paste-box';
import { initIo } from './features/io/io';
import { initTidy } from './features/tidy/tidy-ui';
import { initLinks } from './features/links/links';
import { initFrames } from './features/frames/frames';
import { initCards } from './features/cards/cards';
import { initBoards } from './features/boards/boards';
import { initSheets } from './features/sheets/sheets';
import { startDb, startLocal } from './features/persistence/persistence';
import {
  initEmptyNewButton,
  initGlobal,
  initNewCardButton,
  initOutsidePress,
} from './features/global/global';
import { initDuplicate } from './features/duplicate/duplicate-ui';
import { initLockUI } from './features/lock/lock-ui';
import { initTheme } from './features/theme/theme';
import { initLens } from './features/status/lens-ui';
import { initSidebar } from './features/sidebar/sidebar';
import { initLanes } from './features/lanes/lanes-ui';
import { initScanner } from './features/scanner/scanner';
import { initChanges } from './features/changes/changes';
import { initComments } from './features/comments/popover';
import { initRemoved } from './features/comments/removed';
import { initCrosslinks } from './features/crosslinks/crosslinks';
import { initChangeFile } from './features/change-file/change-file';
import { query } from './util/dom';

const viewport = query('#viewport', HTMLElement);

/* ---------- theme ---------- */
// New since v1, so it has no v1 position: first, so nothing is drawn in the
// wrong theme. Its one listener is on #theme-btn, which nothing else listens to.
initTheme();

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
initOutsidePress();

/* ---------- history ---------- */
initHistory();

/* ---------- tag filter ---------- */
initFilter();
initFieldState();
initResults();
initActionList();
initViewChips();

/* ---------- lens ---------- */
// New since v1; read before the first board renders, so it opens already faded.
initLens();

/* ---------- sidebar ---------- */
// New since v1; read before the first board renders, so the view it restores
// or fits already leaves room for an open one.
initSidebar();

/* ---------- lanes ---------- */
// New since v1; its listeners are on lane elements and its own controls, plus
// a capture press and keydown that act only while a lane is being placed.
initLanes();

/* ---------- comments ---------- */
// New since v1: listeners on the popover, and on the toast's Undo.
initComments();
initRemoved();

/* ---------- links to other boards ---------- */
// New since v1: listeners on its own elements and the card layer, and on the toast's Undo.
initCrosslinks();

/* ---------- change inbox ---------- */
// New since v1: only registers its hooks; it listens once a board is open.
initChanges();

/* ---------- boards ---------- */
initBoards();
// New since v1: its own button and popups, and one more listener on the toast's Undo.
initSheets();

/* ---------- export / import ---------- */
initIo();
// New since v1: one more listener on the toast's Undo, after an imported change file.
initChangeFile();
initCleanImages();

/* ---------- canvas: pan, pinch, wheel, create ---------- */
initCanvas();

/* ---------- scanner ---------- */
// New since v1: its listeners are its row's, and on a running scan's own layer.
initScanner();

/* ---------- toolbar + keys ---------- */
initNewCardButton();
initImages();
initCopyPicture();
initPasteBox();
initDuplicate();
initEmptyNewButton();
initZoomControls();
initGlobal();
initLockUI();

/* ---------- desktop app ---------- */
setupDesktop();

/* ---------- boot ---------- */
store.view = { x: viewport.clientWidth / 2 - CARD_W / 2, y: viewport.clientHeight / 2 - 80, k: 1 };
applyView();
syncAll();
if (window.claude && typeof window.claude.use === 'function') {
  window.claude
    .use('downloads')
    .then((d) => {
      store.downloadsCap = d || null;
    })
    .catch(() => {});
  window.claude
    .use('assets')
    .then((a) => {
      store.assetsCap = a || null;
    })
    .catch(() => {});
  window.claude
    .use('db')
    .then((database) => {
      if (database) startDb(database);
      else startLocal();
    })
    .catch(() => startLocal());
} else {
  startLocal();
}
