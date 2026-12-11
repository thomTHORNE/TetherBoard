// Board lanes (docs/specs/lanes.md sections 4 and 5): drawing, placing,
// selecting, moving, renaming and deleting. Lanes are drawn in screen
// coordinates in #lanes, behind #world, so lines stay 2 px at any zoom and
// endless lines run to the screen's edges. Lane titles come from the board:
// they are only ever set with textContent.
import { laneSegments, laneSubtree } from '../../lanes/lanes';
import type { LaneSegment } from '../../lanes/lanes';
import type { Lane, LaneDir } from '../../schema/types';
import { store } from '../../store/store';
import { query } from '../../util/dom';
import { uid } from '../../util/id';
import { syncAll } from '../canvas/canvas';
import { scheduleSave } from '../persistence/persistence';
import { setSelected } from '../selection/selection';
import { hideToast, showToast } from '../shell/shell';

/** Below the toolbar: where a lane running down shows its title. */
const TITLE_TOP = 60;
/** How far past the screen's edge an endless line is drawn. */
const BLEED = 12;
/** Pointer travel before a press on a lane becomes a drag. */
const DRAG_START = 3;

interface LaneEls {
  root: HTMLElement;
  line: HTMLElement;
  hit: HTMLElement;
  title: HTMLButtonElement;
}

const laneEls = new Map<string, LaneEls>();
/** Placing a new lane: the direction it will run. */
let placing: { dir: LaneDir } | null = null;
/** The title field: a new lane at `at`, or renaming lane `id`. */
let editing: { id: null; at: number; dir: LaneDir } | { id: string } | null = null;
/** What the delete toast's Undo puts back. */
let deleted: { before: Lane[]; dir: LaneDir; text: string } | null = null;

const ui = () => ({
  viewport: query('#viewport', HTMLElement),
  layer: query('#lanes', HTMLElement),
  guide: query('#lane-guide', HTMLElement),
  hint: query('#lane-hint', HTMLElement),
  input: query('#lane-title-input', HTMLInputElement),
  tools: query('#lane-tools', HTMLElement),
});

const lanesOf = (): Lane[] => store.state.lanes ?? [];
const dirOf = (): LaneDir => store.state.laneDir ?? 'across';
const laneById = (id: string): Lane | undefined => lanesOf().find((l) => l.id === id);

/** Board coordinate → screen coordinate, on the x or the y axis. */
const toScreen = (v: number, axis: 'x' | 'y'): number =>
  v * store.view.k + (axis === 'x' ? store.view.x : store.view.y);
/** Screen coordinate → board coordinate. */
const toBoard = (v: number, axis: 'x' | 'y'): number =>
  (v - (axis === 'x' ? store.view.x : store.view.y)) / store.view.k;

function makeEls(id: string): LaneEls {
  const root = document.createElement('div');
  root.className = 'lane';
  root.dataset.lane = id;
  const line = document.createElement('div');
  line.className = 'lane-line';
  const hit = document.createElement('div');
  hit.className = 'lane-hit';
  const title = document.createElement('button');
  title.type = 'button';
  title.className = 'lane-title';
  root.append(line, hit, title);
  return { root, line, hit, title };
}

/** Where a lane's title goes on screen, as left/top and an optional shift left. */
function titleSpot(seg: LaneSegment, a: number, side: number): string {
  const c = toScreen(seg.c, seg.o === 'h' ? 'y' : 'x');
  if (seg.depth === 0) {
    // Pinned to the visible start of the line.
    return seg.o === 'h'
      ? `left: ${Math.max(a, 0) + 16}px; top: ${c - 12}px`
      : `left: ${c + 8}px; top: ${Math.max(a, 0) + TITLE_TOP}px`;
  }
  const start = toScreen(seg.from, seg.o === 'h' ? 'x' : 'y');
  if (seg.o === 'v')
    return side > 0
      ? `left: ${c + 8}px; top: ${start + 10}px`
      : `left: ${c + 8}px; top: ${start - 32}px`;
  return side > 0
    ? `left: ${start + 12}px; top: ${c + 8}px`
    : `left: ${start - 12}px; top: ${c + 8}px; transform: translateX(-100%)`;
}

/** Draws every lane for the current view; cheap enough for every pan step. */
export function renderLanes(): void {
  const { viewport, layer } = ui();
  const lanes = lanesOf();
  const segs = laneSegments(dirOf(), lanes);
  if (store.selectedLane && !segs.has(store.selectedLane)) store.selectedLane = null;
  laneEls.forEach((els, id) => {
    if (!segs.has(id)) {
      els.root.remove();
      laneEls.delete(id);
    }
  });
  const W = viewport.clientWidth,
    H = viewport.clientHeight;
  lanes.forEach((lane) => {
    const seg = segs.get(lane.id);
    if (!seg) return;
    let els = laneEls.get(lane.id);
    if (!els) {
      els = makeEls(lane.id);
      laneEls.set(lane.id, els);
    }
    // Kept in the board's order, so later lanes draw on top.
    layer.appendChild(els.root);
    const h = seg.o === 'h';
    const span = h ? W : H;
    const c = toScreen(seg.c, h ? 'y' : 'x');
    const p = toScreen(seg.from, h ? 'x' : 'y'),
      q = toScreen(seg.to, h ? 'x' : 'y');
    const a = Math.max(Math.min(p, q), -BLEED),
      b = Math.min(Math.max(p, q), span + BLEED);
    const off = b < a || c < -40 || c > (h ? H : W) + 40;
    els.root.hidden = off;
    els.root.classList.toggle('sub', seg.depth > 0);
    els.root.classList.toggle('selected', store.selectedLane === lane.id);
    if (els.title.textContent !== lane.title) els.title.textContent = lane.title;
    if (off) return;
    const thick = seg.depth > 0 ? 1.5 : 2;
    els.line.style.cssText = h
      ? `left: ${a}px; top: ${c - thick / 2}px; width: ${b - a}px; height: ${thick}px`
      : `left: ${c - thick / 2}px; top: ${a}px; width: ${thick}px; height: ${b - a}px`;
    els.hit.style.cssText = h
      ? `left: ${a}px; top: ${c - 6}px; width: ${b - a}px; height: 12px`
      : `left: ${c - 6}px; top: ${a}px; width: 12px; height: ${b - a}px`;
    els.title.style.cssText = titleSpot(seg, a, lane.side ?? 1);
  });
  placeTools();
  placeInput();
}

/** Selects lane `id`, or none. Selecting a lane clears any other selection. */
export function selectLane(id: string | null): void {
  if (id && (store.selected || store.multi.size)) setSelected(null);
  store.selectedLane = id;
  laneEls.forEach((els, lid) => els.root.classList.toggle('selected', lid === id));
  placeTools();
}

function placeTools(): void {
  const { tools } = ui();
  const els = store.selectedLane ? laneEls.get(store.selectedLane) : undefined;
  const show = !!els && !els.root.hidden && !editing && !store.readOnly;
  if (tools.hidden === show) tools.hidden = !show;
  if (!show || !els) return;
  const t = els.title.getBoundingClientRect();
  tools.style.left = `${t.left}px`;
  tools.style.top = `${Math.max(t.top - 40, 4)}px`;
}

// ---------------------------------------------------------------- placing

/** Starts placing a lane (the Lane button, or L). */
export function startPlacing(): void {
  if (store.readOnly || !store.loaded) return;
  if (placing) return stopPlacing();
  cancelEdit();
  selectLane(null);
  placing = { dir: dirOf() };
  paintHint();
  ui().hint.hidden = false;
}

function stopPlacing(): void {
  placing = null;
  const { hint, guide } = ui();
  hint.hidden = true;
  guide.hidden = true;
}

/** True while placing; the global Esc chain uses it. */
export function isPlacing(): boolean {
  return !!placing;
}

/** The hint: a choice of direction for the first lane, else the board's direction. */
function paintHint(): void {
  const { hint } = ui();
  if (lanesOf().length) {
    hint.textContent = 'Lanes on this board run ' + dirOf();
    return;
  }
  const group = document.createElement('span');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', 'Direction');
  (['across', 'down'] as const).forEach((dir) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.dataset.dir = dir;
    b.setAttribute('aria-checked', String(placing?.dir === dir));
    b.textContent = dir === 'across' ? 'Across' : 'Down';
    group.append(b);
  });
  const kbd = document.createElement('kbd');
  kbd.textContent = 'Tab';
  hint.replaceChildren('Click to place a lane', group, kbd);
}

function moveGuide(cx: number, cy: number): void {
  if (!placing) return;
  const { guide } = ui();
  guide.classList.toggle('down', placing.dir === 'down');
  guide.style.cssText = placing.dir === 'across' ? `top: ${cy - 1}px` : `left: ${cx - 1}px`;
  guide.hidden = false;
}

function place(cx: number, cy: number): void {
  if (!placing) return;
  const dir = placing.dir;
  const at = Math.round(dir === 'across' ? toBoard(cy, 'y') : toBoard(cx, 'x'));
  stopPlacing();
  // The guide stays where the lane will be while its title is typed.
  moveGuideTo(dir, at);
  openInput({ id: null, at, dir }, '');
}

function moveGuideTo(dir: LaneDir, at: number): void {
  const { guide } = ui();
  guide.classList.toggle('down', dir === 'down');
  guide.classList.add('placed');
  guide.style.cssText =
    dir === 'across' ? `top: ${toScreen(at, 'y') - 1}px` : `left: ${toScreen(at, 'x') - 1}px`;
  guide.hidden = false;
}

// ---------------------------------------------------------------- the title field

function openInput(what: NonNullable<typeof editing>, value: string): void {
  editing = what;
  const { input } = ui();
  input.value = value;
  input.hidden = false;
  placeInput();
  placeTools();
  input.focus();
  input.select();
}

function placeInput(): void {
  if (!editing) return;
  const { input } = ui();
  if (editing.id === null) {
    const c = toScreen(editing.at, editing.dir === 'across' ? 'y' : 'x');
    input.style.cssText =
      editing.dir === 'across'
        ? `left: 16px; top: ${c - 15}px`
        : `left: ${c + 8}px; top: ${TITLE_TOP}px`;
    return;
  }
  const els = laneEls.get(editing.id);
  if (!els) return;
  const r = els.title.getBoundingClientRect();
  input.style.cssText = `left: ${r.left}px; top: ${r.top + r.height / 2 - 15}px`;
}

/** Closes the title field, saving a non-blank title. */
function commitEdit(): void {
  const e = editing;
  if (!e) return;
  const title = ui().input.value.trim().slice(0, 80);
  closeInput();
  if (!title || store.readOnly) return;
  if (e.id === null) {
    if (!store.state.lanes?.length) store.state.laneDir = e.dir;
    store.state.lanes = [...lanesOf(), { id: uid(), title, at: e.at }];
  } else {
    const lane = laneById(e.id);
    if (!lane || lane.title === title) return;
    lane.title = title;
  }
  syncAll();
  scheduleSave();
}

function cancelEdit(): void {
  if (editing) closeInput();
}

function closeInput(): void {
  editing = null;
  const { input, guide } = ui();
  input.hidden = true;
  if (document.activeElement === input) input.blur();
  guide.hidden = true;
  guide.classList.remove('placed');
  placeTools();
}

/** Opens the title field on lane `id` to rename it. */
export function renameLane(id: string): void {
  const lane = laneById(id);
  if (!lane || store.readOnly) return;
  selectLane(id);
  openInput({ id }, lane.title);
}

// ---------------------------------------------------------------- moving and deleting

/** Deletes lane `id` and its sub-lanes; the toast's Undo puts them back. */
export function deleteLane(id: string): void {
  const lane = laneById(id);
  if (!lane || store.readOnly) return;
  const gone = new Set(laneSubtree(lanesOf(), id));
  const before = lanesOf();
  const left = before.filter((l) => !gone.has(l.id));
  const dir = dirOf();
  if (left.length) store.state.lanes = left;
  else {
    delete store.state.lanes;
    delete store.state.laneDir;
  }
  store.selectedLane = null;
  // The toast's Undo is now this delete's, not an earlier tidy's.
  store.tidyUndo = null;
  syncAll();
  scheduleSave();
  const n = gone.size - 1;
  const text =
    'Deleted lane “' +
    lane.title +
    '”' +
    (n ? ' and ' + n + (n === 1 ? ' sub-lane' : ' sub-lanes') : '');
  deleted = { before, dir, text };
  showToast(text, true);
}

/** The toast's Undo after a delete: puts the deleted lanes back where they were. */
function restoreDeleted(): void {
  const d = deleted;
  deleted = null;
  if (!d || store.readOnly || query('#toast-text', HTMLElement).textContent !== d.text) return;
  const now = new Map(lanesOf().map((l) => [l.id, l]));
  const back = d.before.map((l) => now.get(l.id) ?? l);
  const known = new Set(back.map((l) => l.id));
  const lanes = [...back, ...lanesOf().filter((l) => !known.has(l.id))];
  if (!store.state.lanes?.length) store.state.laneDir = d.dir;
  store.state.lanes = lanes;
  hideToast();
  syncAll();
  scheduleSave();
}

/** A press on a lane's line: selects it, and a drag moves a top lane. */
function pressLine(id: string, e: PointerEvent): void {
  if (store.readOnly) return;
  e.preventDefault();
  selectLane(id);
  const lane = laneById(id);
  if (!lane || lane.parent !== undefined) return;
  const axis = dirOf() === 'across' ? 'y' : 'x';
  const start = axis === 'y' ? e.clientY : e.clientX;
  const from = lane.at;
  let moved = false;
  const move = (ev: PointerEvent): void => {
    const d = (axis === 'y' ? ev.clientY : ev.clientX) - start;
    if (!moved && Math.abs(d) < DRAG_START) return;
    moved = true;
    lane.at = Math.round(from + d / store.view.k);
    renderLanes();
  };
  const up = (): void => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (moved && lane.at !== from) scheduleSave();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

/** Ends placing, the title field and the lane selection: a viewer can't edit. */
export function stopLaneEditing(): void {
  stopPlacing();
  cancelEdit();
  selectLane(null);
}

/** Handles Esc for lanes; true when it did something. */
export function laneEscape(): boolean {
  if (placing) {
    stopPlacing();
    return true;
  }
  if (store.selectedLane) {
    selectLane(null);
    return true;
  }
  return false;
}

export function initLanes(): void {
  const { layer, input, hint, tools } = ui();
  query('#add-lane', HTMLButtonElement).addEventListener('click', startPlacing);
  layer.addEventListener('pointerdown', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    const root = t?.closest<HTMLElement>('.lane');
    const id = root?.dataset.lane;
    if (!t || !id || store.readOnly || placing) return;
    if (t.classList.contains('lane-title')) {
      e.preventDefault();
      renameLane(id);
    } else if (t.classList.contains('lane-hit')) pressLine(id, e);
  });
  // Placing takes the next press anywhere on the board, before cards or the canvas see it.
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!placing) return;
      const t = e.target instanceof Element ? e.target : null;
      if (!t || !t.closest('#viewport') || t.closest('#lane-hint')) return;
      e.preventDefault();
      e.stopPropagation();
      place(e.clientX, e.clientY);
    },
    true,
  );
  document.addEventListener('pointermove', (e) => moveGuide(e.clientX, e.clientY));
  // Tab and Esc while placing belong to placing, ahead of the window shortcuts.
  document.addEventListener(
    'keydown',
    (e) => {
      if (!placing) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        if (!lanesOf().length) {
          placing.dir = placing.dir === 'across' ? 'down' : 'across';
          paintHint();
          ui().guide.hidden = true;
        }
      } else if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        stopPlacing();
      }
    },
    true,
  );
  hint.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('button[data-dir]') : null;
    if (!(b instanceof HTMLButtonElement) || !placing || lanesOf().length) return;
    placing.dir = b.dataset.dir === 'down' ? 'down' : 'across';
    paintHint();
  });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      commitEdit();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      cancelEdit();
    }
  });
  input.addEventListener('blur', () => commitEdit());
  tools.addEventListener('click', (e) => {
    const b = e.target instanceof Element ? e.target.closest('button[data-act]') : null;
    const id = store.selectedLane;
    if (!(b instanceof HTMLButtonElement) || !id) return;
    if (b.dataset.act === 'rename') renameLane(id);
    else if (b.dataset.act === 'delete') deleteLane(id);
  });
  query('#toast-undo', HTMLButtonElement).addEventListener('click', restoreDeleted);
  window.addEventListener('resize', renderLanes);
}
