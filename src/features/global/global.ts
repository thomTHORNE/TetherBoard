// Global: the listeners that belong to no single feature, the document's
// capture-phase outside press, the two "new card" buttons, the window keyboard
// shortcuts and the window resize (docs/architecture/modules.md section 5.17).
// Each is its own init so main.ts can register them at v1's positions: the
// outside press right after the tag popover (v1 2384), the buttons around the
// image and zoom inits (v1 2836-2865), keydown and resize last (v1 2866-2886).
import { cardById, lockedNow, minFrameOf, store } from '../../store/store';
import { showLockNote } from '../lock/lock-ui';
import { closeTagPop, closeTagPopOnOutsidePress, placePop } from '../tags/tags';
import { closeBoardPanel, placeBoardPanel } from '../boards/boards';
import { paintMulti, setMulti, setSelected } from '../selection/selection';
import { redo, undo } from '../history/history-ui';
import { duplicateSelected } from '../duplicate/duplicate-ui';
import { deleteLink } from '../links/links';
import { addFrame, deleteFrame } from '../frames/frames';
import { toggleMinimized } from '../minimize/minimize-ui';
import { endSolo, toggleSolo } from '../minimize/solo';
import { closeFrameMenu } from '../minimize/frame-menu';
import { copyPicture } from '../images/copy-picture';
import { deletePin, setAnnotating } from '../pins/pins';
import { addCardAtCenter, deleteCard } from '../cards/cards';
import { STATUSES } from '../../status/status';
import { closeStatusMenu, setCardsStatus } from '../status/status-ui';
import { toggleSidebar } from '../sidebar/sidebar';
import { escapeCrosslinks, placeCrosslinks } from '../crosslinks/panel';
import { escapeComments, placeComments, toggleComments } from '../comments/popover';
import { openActions } from '../field/action-list';
import { deleteLane, laneEscape, startPlacing } from '../lanes/lanes-ui';
import { closeInnerPopup } from '../sheets/popup';
import { query } from '../../util/dom';

/**
 * One capture listener on `document`, tags first, then the board panel: a
 * press outside either closes it before any element handler runs (v1-map T18).
 */
export function initOutsidePress(): void {
  const boardBtn = query('#board-btn', HTMLButtonElement);
  const boardPanel = query('#board-panel', HTMLElement);
  document.addEventListener(
    'pointerdown',
    (e) => {
      closeTagPopOnOutsidePress(e.target);
      const target = e.target as Node | null; // a document listener only sees Node targets; v1 passed it unchecked, so no narrowing
      // A menu opened from the panel lies outside it.
      const inPopup = target instanceof Element && !!target.closest('.sheet-pop');
      if (
        !boardPanel.hidden &&
        !boardPanel.contains(target) &&
        !boardBtn.contains(target) &&
        !inPopup
      )
        closeBoardPanel();
    },
    true,
  );
}

/** The field's "New card" button. */
export function initNewCardButton(): void {
  query('#new-card', HTMLButtonElement).addEventListener('click', addCardAtCenter);
}

/** The empty board's "Add first card" button. */
export function initEmptyNewButton(): void {
  query('#empty-new', HTMLButtonElement).addEventListener('click', addCardAtCenter);
}

/** A menu, popover or panel is open: Space is its own. */
const popupOpen = (): boolean =>
  !!store.editingTag ||
  !query('#board-panel', HTMLElement).hidden ||
  !!document.querySelector('[role="menu"]:not([hidden])');

/** The window keyboard shortcuts (v1-map section 4.4), then the window resize. */
export function initGlobal(): void {
  const boardPanel = query('#board-panel', HTMLElement);
  // What the keyboard gave the focus to. `:focus-visible` can't be asked at
  // keydown, when it is true of a clicked button too.
  let tabbed: EventTarget | null = null;
  window.addEventListener('focusin', (e) => {
    tabbed = e.target instanceof Element && e.target.matches(':focus-visible') ? e.target : null;
  });
  window.addEventListener('keydown', (e) => {
    const a = document.activeElement;
    const typing = a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT');
    if (e.key === 'Escape') {
      if (store.editingTag) closeTagPop();
      else if (closeInnerPopup()) return;
      else if (!boardPanel.hidden) closeBoardPanel();
      else if (closeFrameMenu() || closeStatusMenu() || escapeComments() || escapeCrosslinks())
        return;
      else if (store.annotating && !typing) setAnnotating(null);
      else if (store.solo && !typing) endSolo();
      else if (store.selected || store.multi.size) setSelected(null);
      else if (!typing) laneEscape();
      return;
    }
    // Space opens the action list (docs/proposals/toolbar.md section 4). A button
    // reached with Tab is pressed by it, as everywhere; one that was clicked isn't.
    if (e.key === ' ' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      if (typing || a === tabbed || popupOpen()) return;
      e.preventDefault();
      if (!e.repeat && !store.inbox.down) openActions();
      return;
    }
    // M minimizes or opens the selected frame; it changes nothing in the board, so viewers can too.
    if (
      (e.key === 'm' || e.key === 'M') &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !typing &&
      store.loaded &&
      store.selected &&
      store.selected.type === 'frame'
    ) {
      e.preventDefault();
      // Shift+M is Solo; M alone minimizes or opens.
      if (e.shiftKey) toggleSolo(store.selected.id);
      else toggleMinimized(store.selected.id);
      return;
    }
    // S opens or closes the sidebar; it only reads the board, so viewers can too.
    if (
      (e.key === 's' || e.key === 'S') &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !typing &&
      store.loaded
    ) {
      e.preventDefault();
      if (!e.repeat) toggleSidebar();
      return;
    }
    // C opens the selected card's comments; reading them is for viewers too.
    if (
      (e.key === 'c' || e.key === 'C') &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      !typing &&
      store.loaded &&
      store.selected &&
      store.selected.type === 'card'
    ) {
      e.preventDefault();
      if (!e.repeat) toggleComments(store.selected.id);
      return;
    }
    // Ctrl/Cmd+C copies the selected card's picture, unless there is text to copy.
    if (
      (e.key === 'c' || e.key === 'C') &&
      (e.ctrlKey || e.metaKey) &&
      !e.altKey &&
      !e.shiftKey &&
      !typing &&
      store.loaded &&
      store.selected &&
      store.selected.type === 'card' &&
      !String(getSelection())
    ) {
      const c = cardById(store.selected.id);
      if (c && c.image) {
        e.preventDefault();
        if (!e.repeat) void copyPicture(c);
        return;
      }
    }
    if (typing || store.readOnly || !store.loaded) return;
    // v1-quirk: unlike undo/redo, select-all does not test `!altKey`, so
    // Ctrl+Alt+A also selects every card.
    if ((e.ctrlKey || e.metaKey) && (e.key === 'a' || e.key === 'A')) {
      e.preventDefault();
      // Cards behind a tile are left out: they can't be seen.
      const ids = store.state.cards.filter((c) => !minFrameOf(c.id)).map((c) => c.id);
      if (ids.length) setMulti(ids);
      return;
    }
    // Selecting works on a locked board; nothing below does. The browser's own
    // undo is stopped too: it would still reach the last card field typed in.
    if (lockedNow()) {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && !e.altKey && 'zZyY'.includes(e.key)) {
        e.preventDefault();
        showLockNote();
      } else if (!mod && !e.altKey && 'nNdDfFlLiI'.includes(e.key)) showLockNote();
      else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        (store.selected || store.multi.size || store.selectedLane)
      )
        showLockNote();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'z' || e.key === 'Z')) {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === 'y' || e.key === 'Y')) {
      e.preventDefault();
      redo();
      return;
    }
    if (
      (e.key === 'Delete' || e.key === 'Backspace') &&
      store.annotating &&
      store.selPin &&
      store.selPin.card === store.annotating
    ) {
      e.preventDefault();
      deletePin(store.selPin.card, store.selPin.pin);
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && store.selectedLane) {
      e.preventDefault();
      deleteLane(store.selectedLane);
      return;
    }
    // The branches from here on are not exclusive: v1 has no `return` after
    // Delete, so one keydown can run several of them (none overlap in practice).
    // v1-quirk: no test for a connect drag in progress, so Delete removes the
    // card being connected from or to (bugs.md bug 43; see addLink).
    if ((e.key === 'Delete' || e.key === 'Backspace') && (store.selected || store.multi.size)) {
      e.preventDefault();
      if (store.multi.size) {
        const ids = [...store.multi];
        store.multi.clear();
        paintMulti();
        ids.forEach(deleteCard);
      }
      // With `multi` empty the outer test guarantees a selection.
      else if (store.selected!.type === 'card') deleteCard(store.selected!.id);
      else if (store.selected!.type === 'frame') deleteFrame(store.selected!.id);
      else deleteLink(store.selected!.id);
    }
    // 1-4 set Focus, Active, Done, Dropped on the selected card or cards, as one edit.
    const slot = ['1', '2', '3', '4'].indexOf(e.key);
    if (slot >= 0 && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) {
      const ids = store.multi.size
        ? [...store.multi]
        : store.selected && store.selected.type === 'card'
          ? [store.selected.id]
          : [];
      if (ids.length) {
        e.preventDefault();
        // The menu holds focus, so the typing guard lets the key through; close it so it can't show a stale choice.
        closeStatusMenu();
        setCardsStatus(ids, STATUSES[slot]);
      }
    }
    if ((e.key === 'n' || e.key === 'N') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      addCardAtCenter();
    }
    if ((e.key === 'd' || e.key === 'D') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      // Held down, it would pile up copies.
      if (!e.repeat) duplicateSelected();
    }
    if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      addFrame();
    }
    if ((e.key === 'l' || e.key === 'L') && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      startPlacing();
    }
    if (
      (e.key === 'm' || e.key === 'M') &&
      !e.ctrlKey &&
      !e.metaKey &&
      !e.altKey &&
      store.selected &&
      store.selected.type === 'card'
    ) {
      const c = cardById(store.selected.id);
      if (c && c.image) {
        e.preventDefault();
        setAnnotating(store.annotating === c.id ? null : c.id);
      }
    }
  });
  window.addEventListener('resize', () => {
    if (store.editingTag) placePop();
    if (!boardPanel.hidden) placeBoardPanel();
    placeComments();
    placeCrosslinks();
  });
}
