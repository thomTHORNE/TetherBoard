// A card's conversation (docs/proposals/card-comments.md section 2; mockups F1,
// G1, S1, States, Format, Phone and K6). It shows in one place: under Comments
// in the sidebar while that is open, else in the popover beside the card, which
// is a sheet from the bottom below 760 px. The popover follows the selection: it
// closes when another card is selected. The sidebar keeps its last card. What was typed stays, per
// card, until it is sent. It lies outside #cards, so writing in it doesn't hold
// back remote changes to the card.
import {
  addComment,
  agentMessage,
  deleteComment,
  editComment,
  isWaiting,
  reopenComments,
  resolveComments,
} from '../../comments/comments';
import { linkCards } from '../../comments/refs';
import { turnsOf } from '../../comments/turns';
import { MAX_BOARD_BYTES } from '../../changes/changes';
import { parseMarkdown } from '../../markdown/markdown';
import { COMMENT_MAX } from '../../schema/constants';
import type { Card, Comment } from '../../schema/types';
import { canEdit, cardById, currentBody, minFrameOf, openSheet, store } from '../../store/store';
import { lockWords } from '../../lock/words';
import { copyText } from '../../util/clipboard';
import { query } from '../../util/dom';
import { uid } from '../../util/id';
import { flyTo, freeWidth } from '../canvas/canvas';
import { updateCardEl } from '../cards/cards';
import { renderMarkdown } from '../cards/markdown-view';
import { histCheckpoint } from '../history/history-ui';
import { renderFilter } from '../filter/filter-ui';
import { jumpTo } from '../links/links';
import { flushNow, scheduleSave } from '../persistence/persistence';
import { setSelected } from '../selection/selection';
import { showToast } from '../shell/shell';
import { openSideComments, renderSidebar, sideComments } from '../sidebar/sidebar';
import { noticeDeleted } from './removed';
import { markSeen, unseen } from './seen';

interface Els {
  box: HTMLElement;
  talk: HTMLElement;
  num: HTMLElement;
  resolve: HTMLButtonElement;
  resolveText: HTMLElement;
  sideResolve: HTMLButtonElement;
  sideBody: HTMLElement;
  list: HTMLElement;
  state: HTMLElement;
  warn: HTMLElement;
  field: HTMLElement;
  text: HTMLTextAreaElement;
}

/** What the user has typed on a card and not sent or saved. */
interface Draft {
  text: string;
  edit: { id: string; text: string } | null;
}

const SPARK =
  '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M7 1.8c.5 3 2.2 4.7 5.2 5.2-3 .5-4.7 2.2-5.2 5.2-.5-3-2.2-4.7-5.2-5.2 3-.5 4.7-2.2 5.2-5.2z"/></svg>';
const COPY =
  '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M5 4.5V3a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H9.5M3 5h5a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/></svg>';

const FULL = 'The board is nearly full, so this can’t be saved.';
const LONG = `A comment can be at most ${COMMENT_MAX.toLocaleString('en-US')} characters.`;

// Private feature state: the card whose comments show, its board and whether
// they show in the sidebar; the
// comment whose buttons show; the ones that were new when it opened; what was
// last drawn; and what is typed, by board and card.
let cached: Els | null = null;
let shown: string | null = null;
let board: string | null = null;
let inSide = false;
let active: string | null = null;
let drawn = '';
const fresh = new Set<string>();
const drafts = new Map<string, Draft>();
/** The field of the comment being edited: one element, so a reply arriving meanwhile doesn't replace it. */
let editor: HTMLTextAreaElement | null = null;

function els(): Els {
  cached ??= {
    box: query('#comments', HTMLElement),
    talk: query('#comments-talk', HTMLElement),
    num: query('#comments-num', HTMLElement),
    resolve: query('#comments-resolve', HTMLButtonElement),
    resolveText: query('#comments-resolve span', HTMLElement),
    sideResolve: query('#side-resolve', HTMLButtonElement),
    sideBody: query('#side-comments-body', HTMLElement),
    list: query('#comments-list', HTMLElement),
    state: query('#comments-state', HTMLElement),
    warn: query('#comments-warn', HTMLElement),
    field: query('#comments-field', HTMLElement),
    text: query('#comments-text', HTMLTextAreaElement),
  };
  return cached;
}

const narrow = (): boolean => window.matchMedia('(max-width: 759px)').matches;
const byFinger = (): boolean => window.matchMedia('(pointer: coarse)').matches;

function draft(): Draft {
  const key = board + '/' + shown;
  let d = drafts.get(key);
  if (!d) drafts.set(key, (d = { text: '', edit: null }));
  return d;
}

// ---------------------------------------------------------------- open, close

/** Shows a card's conversation in the sidebar or the popover. */
function show(id: string, side: boolean): void {
  close();
  shown = id;
  board = store.currentId;
  inSide = side;
  const { box, talk, text, list, sideBody } = els();
  (side ? sideBody : box).appendChild(talk);
  box.hidden = side;
  text.value = draft().text;
  update();
  size(text);
  list.scrollTop = list.scrollHeight;
}

/** On a phone the keyboard would cover what is there to read. */
function focusField(): void {
  if (canEdit() && !narrow() && !byFinger()) (editor ?? els().text).focus({ preventScroll: true });
}

/** Opens the card's comments, or closes them if the popover shows them. */
export function toggleComments(id: string): void {
  // A focused tab is inside #cards, which would hold back changes to the board.
  const a = document.activeElement;
  if (a instanceof HTMLElement && a.closest('#cards')) a.blur();
  if (shown === id && !inSide) {
    close();
    return;
  }
  const card = cardById(id);
  if (!card || (!card.comments && !canEdit())) return;
  if (!inSide) close();
  if (!(store.selected?.type === 'card' && store.selected.id === id))
    setSelected({ type: 'card', id });
  // Selecting it brought it into the sidebar, if that shows comments.
  if (!sideComments()) {
    show(id, false);
    if (narrow()) keepCardInView();
  }
  focusField();
}

/** Opens the card's comments, if they aren't already, at this one. */
export function goToComment(cardId: string, id: string): void {
  if (shown === cardId && !inSide) focusField();
  else toggleComments(cardId);
  if (shown === cardId) bubble(id)?.scrollIntoView({ block: 'nearest' });
}

/** Moves the popover's conversation into the sidebar. */
function expand(): void {
  openSideComments();
  focusField();
}

function close(): void {
  if (!shown) return;
  const key = board + '/' + shown;
  const d = drafts.get(key);
  if (d && !d.text.trim() && !d.edit) drafts.delete(key);
  shown = active = editor = null;
  drawn = '';
  fresh.clear();
  const { box, talk, list, warn, sideResolve } = els();
  if (talk.contains(document.activeElement) || box.contains(document.activeElement))
    (document.activeElement as HTMLElement).blur();
  box.hidden = warn.hidden = sideResolve.hidden = true;
  list.replaceChildren();
}

/** Esc: leaves the edit, or hides the comment's buttons, or closes the popover. False if there was none of these. */
export function escapeComments(): boolean {
  if (!shown) return false;
  const d = draft();
  if (d.edit) endEdit();
  else if (active) {
    active = null;
    renderComments();
  } else if (inSide) return false;
  else close();
  return true;
}

// ---------------------------------------------------------------- changes

/**
 * Changes the card's comments and saves at once, so closing the page right
 * after loses nothing. False if nothing changed or, for a change that adds
 * text, if the board would get too big; then it is taken back.
 */
function change(card: Card, act: (c: Card) => boolean, adds = false): boolean {
  if (!canEdit()) return false;
  const { comments, commentsResolved } = card;
  if (!act(card)) return false;
  if (adds && new TextEncoder().encode(currentBody()).length > MAX_BOARD_BYTES) {
    // The helpers replace the list, never change it, so the old one is whole.
    if (comments) card.comments = comments;
    else delete card.comments;
    if (commentsResolved) card.commentsResolved = true;
    warn(FULL);
    return false;
  }
  scheduleSave();
  histCheckpoint();
  void flushNow();
  updateCardEl(card);
  renderSidebar();
  if (store.filterKeys.has('is:comments')) renderFilter();
  return true;
}

function warn(text: string): void {
  const { warn: el } = els();
  el.textContent = text;
  el.hidden = !text;
  placeComments();
}

/** The text to save, or null when it is blank or too long. */
function checked(raw: string): string | null {
  const text = raw.trim();
  if (text.length > COMMENT_MAX) {
    warn(LONG);
    return null;
  }
  return text || null;
}

function send(): void {
  const card = shown && cardById(shown);
  const { text: field, list } = els();
  const text = checked(field.value);
  if (!card || !text) return;
  if (!change(card, (c) => addComment(c, { id: uid(), by: 'author', text }, Date.now()), true))
    return;
  draft().text = field.value = '';
  size(field);
  active = null;
  warn('');
  renderComments();
  list.scrollTop = list.scrollHeight;
}

function saveEdit(): void {
  const card = shown && cardById(shown);
  const e = draft().edit;
  if (!card || !e) return;
  const text = checked(e.text);
  if (!text) return;
  // Its first text may have been longer than what is typed now, so only a longer one is measured.
  const old = card.comments?.find((c) => c.id === e.id)?.text ?? '';
  if (text !== old) {
    if (!change(card, (c) => editComment(c, e.id, text), text.length > old.length)) return;
  }
  endEdit();
}

/** Leaves the edit; the keyboard goes on in the reply field. */
function endEdit(): void {
  const typing = document.activeElement === editor;
  draft().edit = active = editor = null;
  warn('');
  renderComments();
  if (typing && !narrow()) els().text.focus({ preventScroll: true });
}

function remove(id: string): void {
  const card = shown && cardById(shown);
  if (!card) return;
  const before = { ...card };
  if (!change(card, (c) => deleteComment(c, id))) return;
  active = null;
  renderComments();
  noticeDeleted(before);
}

// ---------------------------------------------------------------- drawing

function make(tag: string, cls: string, text = ''): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.textContent = text;
  return e;
}

function act(name: string, label: string): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'cmt-btn';
  b.dataset.act = name;
  b.textContent = label;
  return b;
}

/** Sizes a field to its text; past its largest height (the stylesheet's) it scrolls. */
function size(t: HTMLTextAreaElement): void {
  t.style.height = 'auto';
  t.style.height = t.scrollHeight + 'px';
}

function editorFor(e: { id: string; text: string }): HTMLTextAreaElement {
  if (editor?.dataset.id === e.id) return editor;
  const t = document.createElement('textarea');
  t.className = 'cmt-editor';
  t.rows = 1;
  t.dataset.id = e.id;
  t.setAttribute('aria-label', 'Edit comment');
  t.value = e.text;
  t.addEventListener('input', () => {
    e.text = t.value;
    size(t);
    warn('');
    const save = els().list.querySelector<HTMLButtonElement>('[data-act="save"]');
    if (save) save.disabled = !t.value.trim();
  });
  return (editor = t);
}

function commentEls(c: Comment, time: string, nums: ReadonlySet<number>): HTMLElement[] {
  const edit = canEdit() ? draft().edit : null;
  const box = make('div', 'cmt-bubble');
  box.dataset.id = c.id;
  if (edit?.id === c.id) {
    box.classList.add('editing');
    box.appendChild(editorFor(edit));
    const row = make('div', 'cmt-acts');
    const save = act('save', 'Save');
    save.disabled = !edit.text.trim();
    row.append(act('cancel', 'Cancel'), save);
    return [box, row];
  }
  const text = make('div', 'cmt-text');
  renderMarkdown(text, linkCards(parseMarkdown(c.text), nums), true);
  box.appendChild(text);
  if (!canEdit()) return [box];
  box.tabIndex = 0;
  box.setAttribute('role', 'group');
  const who = c.by === 'author' ? 'Author' : 'Contributor';
  box.setAttribute('aria-label', 'Comment by the ' + who + (time ? ', ' + time : ''));
  if (active !== c.id) return [box];
  const row = make('div', 'cmt-acts');
  if (c.by === 'author') row.append(act('edit', 'Edit'));
  row.append(act('delete', 'Delete'));
  return [box, row];
}

function conversation(card: Card): HTMLElement[] {
  const nums = new Set(store.state.cards.map((c) => c.num));
  const out: HTMLElement[] = [];
  for (const turn of turnsOf(card.comments ?? [], Date.now())) {
    if (turn.day) out.push(make('div', 'cmt-day', turn.day));
    const el = make('div', 'cmt-turn ' + turn.by);
    const who = make('div', 'cmt-who');
    if (turn.by === 'contributor') who.innerHTML = SPARK;
    const name = turn.by === 'author' ? 'Author' : 'Contributor';
    who.append(turn.time ? name + ' · ' + turn.time : name);
    if (turn.comments.some((c) => fresh.has(c.id))) who.append(make('b', 'cmt-new', 'New'));
    el.append(who, ...turn.comments.flatMap((c) => commentEls(c, turn.time, nums)));
    out.push(el);
  }
  if (!out.length)
    out.push(
      make(
        'p',
        'cmt-empty',
        'No comments yet. An agent sees yours the next time it reads this board.',
      ),
    );
  else if (canEdit() && isWaiting(card)) {
    const p = make(
      'div',
      'cmt-wait',
      'No answer yet. Your agent sees this when it next reads the board.',
    );
    const copy = document.createElement('button');
    copy.type = 'button';
    copy.dataset.act = 'copy';
    copy.innerHTML = COPY;
    copy.append(make('span', '', 'Copy message for your agent'));
    p.append(copy);
    out.push(p);
  }
  return out;
}

/** Whether the popover's card is still the selected one, and there to stand beside. */
const besideCard = (): boolean =>
  !!shown &&
  board === store.currentId &&
  !!cardById(shown) &&
  store.selected?.type === 'card' &&
  store.selected.id === shown &&
  !minFrameOf(shown);

/**
 * Brings the conversation in line with the board, the selection and the
 * sidebar: moves it, or closes it. Every redraw of the highlights calls it,
 * after the sidebar's own.
 */
export function renderComments(): void {
  const side = sideComments();
  if (side) {
    if (inSide && shown === side && board === store.currentId) update();
    else show(side, true);
  } else if (inSide || !besideCard()) close();
  else update();
}

/** Rebuilds the conversation when what it shows has changed. */
function update(): void {
  const card = shown && cardById(shown);
  if (!card) return;
  // Read as they arrive, unless the page itself is out of sight.
  if (document.visibilityState === 'visible') {
    const found = unseen(card);
    if (found.length) {
      found.forEach((c) => fresh.add(c.id));
      markSeen(card);
      updateCardEl(card);
      // Its row there counts the new ones.
      renderSidebar();
    }
  }
  const d = draft();
  // Deleted in another tab meanwhile.
  if (d.edit && !card.comments?.some((c) => c.id === d.edit?.id)) d.edit = editor = null;
  const sig = JSON.stringify([
    card.num,
    card.comments,
    card.commentsResolved,
    canEdit(),
    store.readOnly,
    active,
    d.edit?.id,
    [...fresh],
    store.state.cards.map((c) => c.num),
    new Date().toDateString(),
  ]);
  if (sig !== drawn) {
    drawn = sig;
    draw(card);
  }
  placeComments();
}

function draw(card: Card): void {
  const { box, talk, num, resolve, resolveText, sideResolve, list, state, field, text } = els();
  const has = !!card.comments,
    done = !!card.commentsResolved,
    edits = canEdit();
  box.setAttribute('aria-label', 'Comments on card #' + card.num);
  box.classList.toggle('resolved', done);
  talk.classList.toggle('resolved', done);
  sideResolve.classList.toggle('resolved', done);
  num.textContent = '#' + card.num;
  resolve.hidden = !has || !edits;
  sideResolve.hidden = !inSide || resolve.hidden;
  // Beside the card's own title there, it has to say what it resolves.
  sideResolve.querySelector('span')?.replaceChildren(done ? 'Reopen' : 'Resolve comments');
  sideResolve.setAttribute('aria-label', done ? 'Reopen comments' : 'Resolve comments');
  resolveText.textContent = done ? 'Reopen' : 'Resolve';
  resolve.title = done ? 'Reopen comments' : 'Resolve comments';
  resolve.setAttribute('aria-label', resolve.title);

  // Rebuilding drops the focus and the scroll position.
  const a = document.activeElement;
  const inEditor = a !== null && a === editor;
  const focused = a instanceof HTMLElement && list.contains(a) ? a.dataset.id : undefined;
  const caret: [number, number] | null = editor && [editor.selectionStart, editor.selectionEnd];
  const atEnd = list.scrollHeight - list.scrollTop - list.clientHeight < 24;
  const top = list.scrollTop;
  list.replaceChildren(...conversation(card));
  if (editor) size(editor);
  list.scrollTop = atEnd && !active ? list.scrollHeight : top;
  if (inEditor && editor) {
    editor.focus({ preventScroll: true });
    if (caret) editor.setSelectionRange(...caret);
  } else if (focused) bubble(focused)?.focus({ preventScroll: true });

  state.hidden = edits && !done;
  state.className = 'cmt-state' + (edits ? '' : ' locked');
  state.textContent = store.readOnly
    ? 'View only. You can read the comments here, not write.'
    : !edits
      ? lockWords(true, openSheet()).comments
      : 'Resolved by the Author. A new comment reopens it.';
  field.hidden = !edits;
  text.placeholder = !has
    ? 'Write a comment'
    : done
      ? 'Comment and reopen'
      : isWaiting(card)
        ? 'Add to your comment'
        : 'Reply';
}

const bubble = (id: string): HTMLElement | undefined =>
  [...els().list.querySelectorAll<HTMLElement>('.cmt-bubble')].find((b) => b.dataset.id === id);

/** Shows a comment's buttons, or hides them, and scrolls them into sight. */
function setActive(id: string | null): void {
  active = active === id ? null : id;
  renderComments();
  if (active) bubble(active)?.nextElementSibling?.scrollIntoView({ block: 'nearest' });
}

// ---------------------------------------------------------------- place

/** Beside the card, to the right if there is room; as a sheet, above the on-screen keyboard. */
export function placeComments(): void {
  if (!shown) return;
  const { box } = els();
  if (narrow()) {
    box.style.left = box.style.top = '';
    const vv = window.visualViewport;
    const hidden = vv ? Math.max(0, window.innerHeight - vv.height - vv.offsetTop) : 0;
    // Browsers also shrink the view a little for their own bars; a keyboard is taller.
    const writing = hidden > 100;
    if (inSide) {
      query('#side', HTMLElement).style.bottom = (writing ? hidden : 0) + 'px';
      return;
    }
    box.style.bottom = (writing ? hidden : 0) + 'px';
    box.style.maxHeight =
      writing && vv ? vv.height - 56 + 'px' : Math.round(window.innerHeight * 0.57) + 'px';
    return;
  }
  box.style.bottom = box.style.maxHeight = '';
  const el = !inSide && store.cardEls.get(shown);
  if (!el) return;
  const card = el.getBoundingClientRect();
  const tab = el.querySelector('.cmt-tab')?.getBoundingClientRect() ?? card;
  const w = box.offsetWidth,
    h = box.offsetHeight;
  const right = Math.max(card.right, tab.right) + 12;
  const room = freeWidth() - w - 12;
  const left = card.left - w - 22;
  const x = right <= room ? right : left >= 12 ? left : room;
  const y = Math.min(card.top - 38, window.innerHeight - h - 12);
  box.style.left = Math.round(Math.max(12, x)) + 'px';
  box.style.top = Math.round(Math.max(58, y)) + 'px';
}

/** Moves the board so the card stands between the top edge and the sheet. */
function keepCardInView(): void {
  const el = shown && store.cardEls.get(shown);
  if (!el) return;
  const r = el.getBoundingClientRect();
  const TOP = 108;
  const { k, x, y } = store.view;
  const dy = r.top < TOP - 12 || r.bottom > els().box.offsetTop - 12 ? TOP - r.top : 0;
  const dx =
    r.left < 8 || r.right > window.innerWidth - 8 ? (window.innerWidth - r.width) / 2 - r.left : 0;
  if (dx || dy) flyTo({ k, x: x + dx, y: y + dy });
}

// ---------------------------------------------------------------- listeners

function onClick(e: MouseEvent): void {
  if (!(e.target instanceof Element) || !shown) return;
  const t = e.target;
  const card = cardById(shown);
  if (!card) return;
  if (t.closest('#comments-close')) return close();
  if (t.closest('#comments-send')) return send();
  if (t.closest('#comments-expand')) return expand();
  if (t.closest('#comments-resolve, #side-resolve')) {
    active = null;
    if (!change(card, card.commentsResolved ? reopenComments : resolveComments)) return;
    renderComments();
    return;
  }
  const ref = t.closest<HTMLElement>('.card-ref');
  if (ref) {
    const to = store.state.cards.find((c) => c.num === Number(ref.dataset.num));
    // The card itself: it is right there.
    if (to && to.id !== shown) jumpTo(to.id);
    return;
  }
  if (t.closest('a')) return;
  const name = t.closest<HTMLElement>('[data-act]')?.dataset.act;
  if (name === 'copy') {
    const text = agentMessage({ id: store.currentId ?? '', name: store.meta.name }, card);
    copyText(text, (ok) => showToast(ok ? 'Message copied' : 'Copying is blocked here', false));
    return;
  }
  if (name === 'save') return saveEdit();
  if (name === 'cancel') return endEdit();
  if (name === 'edit' && active) {
    const c = card.comments?.find((k) => k.id === active);
    if (!c) return;
    draft().edit = { id: c.id, text: c.text };
    editor = active = null;
    renderComments();
    const ed = editor as HTMLTextAreaElement | null;
    ed?.focus({ preventScroll: true });
    ed?.setSelectionRange(ed.value.length, ed.value.length);
    ed?.closest('.cmt-turn')?.querySelector('.cmt-acts')?.scrollIntoView({ block: 'nearest' });
    return;
  }
  if (name === 'delete' && active) return remove(active);
  // Editing keeps its place until Cancel or Save.
  if (!canEdit() || draft().edit) return;
  const hit = t.closest<HTMLElement>('.cmt-bubble');
  // Selecting text in a comment ends in a click too.
  if (hit && !(window.getSelection()?.isCollapsed ?? true)) return;
  if (hit?.dataset.id) setActive(hit.dataset.id);
  else if (active) setActive(null);
}

function onKeyDown(e: KeyboardEvent): void {
  const { text } = els();
  const t = e.target;
  if (e.key === 'Escape') {
    e.preventDefault();
    e.stopPropagation();
    // In the sidebar there is nothing to close: Esc goes back to the board.
    if (!escapeComments() && t instanceof HTMLElement) t.blur();
    return;
  }
  const typing = t === text || (t !== null && t === editor);
  if (typing) {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing || narrow()) return;
    e.preventDefault();
    if (t === text) send();
    else saveEdit();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey || !(t instanceof Element)) return;
  // The sidebar's own keys, on its headings and on S, are the board's as before.
  if (inSide && (!t.closest('#comments-talk') || e.key.toLowerCase() === 's')) return;
  // The board's keys are for the board: Delete here must not delete the card.
  e.stopPropagation();
  if ((e.key === 'Enter' || e.key === ' ') && t instanceof HTMLElement) {
    if (!t.classList.contains('cmt-bubble') || !t.dataset.id) return;
    e.preventDefault();
    if (!draft().edit) setActive(t.dataset.id);
  }
}

export function initComments(): void {
  const { box, text } = els();
  // Its two homes, neither inside the other.
  [box, query('#side-comments', HTMLElement)].forEach((home) => {
    home.addEventListener('click', onClick);
    home.addEventListener('keydown', onKeyDown);
  });
  text.addEventListener('input', () => {
    if (!shown) return;
    draft().text = text.value;
    size(text);
    warn('');
  });
  document.addEventListener('visibilitychange', renderComments);
  window.visualViewport?.addEventListener('resize', placeComments);
  window.visualViewport?.addEventListener('scroll', placeComments);
}
