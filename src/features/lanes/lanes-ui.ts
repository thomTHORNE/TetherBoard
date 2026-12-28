// Board lanes (docs/specs/lanes.md sections 4 and 5): drawing, placing,
// selecting, moving, renaming and deleting, and drawing sub-lanes (row 6B). Lanes are drawn in screen
// coordinates in #lanes, behind #world, so lines stay 2 px at any zoom and
// endless lines run to the screen's edges. Lane titles come from the board:
// they are only ever set with textContent.
import { laneSegments, laneStop, laneSubtree } from '../../lanes/lanes';
import type { LaneSegment } from '../../lanes/lanes';
import type { Lane, LaneDir } from '../../schema/types';
import { canEdit, store } from '../../store/store';
import { query } from '../../util/dom';
import { uid } from '../../util/id';
import { flyTo, syncAll, toWorld } from '../canvas/canvas';
import { scheduleSave } from '../persistence/persistence';
import { setSelected } from '../selection/selection';
import { hideToast, showToast } from '../shell/shell';

/** Below the toolbar: where a lane running down shows its title. */
const TITLE_TOP = 60;
/** How far the placing hint sits from its guide. */
const HINT_GAP = 18;
/** How far past the screen's edge an endless line is drawn. */
const BLEED = 12;
/** The title field's least width (`.lane-title-input` in app.css), and its gap to the window's edge. */
const FIELD_MIN = 190;
const FIELD_EDGE = 8;
/** Pointer travel before a press on a lane becomes a drag. */
const DRAG_START = 3;
/** Pointer travel off a lane before a press on its + draws a sub-lane. */
const SIDE_START = 12;
/** The id a sub-lane being drawn has until it is saved. */
const DRAFT_ID = '\u0000draft';

interface LaneEls {
  root: HTMLElement;
  line: HTMLElement;
  hit: HTMLElement;
  title: HTMLButtonElement;
}

const laneEls = new Map<string, LaneEls>();
/** Placing a new lane: the direction it will run. */
let placing: { dir: LaneDir } | null = null;
/** Where a new lane goes: a top lane at `at`, or a sub-lane of `parent` on `side`. */
type Draft = Omit<Lane, 'id' | 'title'>;
/** The title field: a new lane, or renaming lane `id`. */
let editing: { id: null; draft: Draft; dir: LaneDir } | { id: string } | null = null;
/** A sub-lane being drawn off its parent's + (pointer still down). */
let drawing: Draft | null = null;
/** What the delete toast's Undo puts back. */
let deleted: { before: Lane[]; dir: LaneDir; text: string } | null = null;

const ui = () => ({
  viewport: query('#viewport', HTMLElement),
  layer: query('#lanes', HTMLElement),
  guide: query('#lane-guide', HTMLElement),
  hint: query('#lane-hint', HTMLElement),
  input: query('#lane-title-input', HTMLInputElement),
  note: query('#lane-input-hint', HTMLElement),
  tools: query('#lane-tools', HTMLElement),
  plus: query('#lane-plus', HTMLElement),
  preview: query('#lane-preview', HTMLElement),
  run: query('#lane-run', HTMLElement),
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

/**
 * Where a lane's title goes on screen, as left/top and an optional shift. `a` is the line's
 * first point on screen, `span` the viewport's size along the line.
 */
function titleSpot(seg: LaneSegment, a: number, side: number, span: number): string {
  const c = toScreen(seg.c, seg.o === 'h' ? 'y' : 'x');
  if (seg.depth === 0) {
    // Pinned to the visible start of the line.
    return seg.o === 'h'
      ? `left: ${Math.max(a, 0) + 16}px; top: ${c - 12}px`
      : `left: ${c + 8}px; top: ${Math.max(a, 0) + TITLE_TOP}px`;
  }
  // Just past the start of the sub-lane. Once that is off screen the title keeps to
  // the visible part of the line, like a top lane's, but never runs past its end.
  const start = toScreen(seg.from, seg.o === 'h' ? 'x' : 'y');
  const end = toScreen(seg.to, seg.o === 'h' ? 'x' : 'y');
  if (seg.o === 'v') {
    const rest = side > 0 ? start + 10 : start - 32;
    const top =
      side > 0
        ? Math.max(rest, Math.min(TITLE_TOP, end - 32))
        : Math.min(rest, Math.max(span - 32, end + 10));
    return `left: ${c + 8}px; top: ${top}px`;
  }
  // The end depends on the title's width: CSS works it out (100% is that width), so a pan
  // step never measures.
  const rest = start + side * 12;
  const x = side > 0 ? Math.max(rest, 16) : Math.min(rest, span - 16);
  const room = Number.isFinite(end) ? (end - x) * side - 12 : null;
  const back = Math.abs(x - rest);
  // How far the title gives way at the end: at most back to where it rests.
  const give = room === null || !back ? '0px' : `min(${back}px, max(0px, 100% - ${room}px))`;
  return side > 0
    ? `left: ${x}px; top: ${c + 8}px; transform: translateX(calc(-1 * ${give}))`
    : `left: ${x}px; top: ${c + 8}px; transform: translateX(calc(${give} - 100%))`;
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
    els.root.classList.toggle('renaming', editing?.id === lane.id);
    if (els.title.textContent !== lane.title) els.title.textContent = lane.title;
    if (off) return;
    const thick = seg.depth > 0 ? 1.5 : 2;
    els.line.style.cssText = h
      ? `left: ${a}px; top: ${c - thick / 2}px; width: ${b - a}px; height: ${thick}px`
      : `left: ${c - thick / 2}px; top: ${a}px; width: ${thick}px; height: ${b - a}px`;
    els.hit.style.cssText = h
      ? `left: ${a}px; top: ${c - 6}px; width: ${b - a}px; height: 12px`
      : `left: ${c - 6}px; top: ${a}px; width: 12px; height: ${b - a}px`;
    els.title.style.cssText = titleSpot(seg, a, lane.side ?? 1, span);
  });
  placeTools();
  placeInput();
  paintPreview();
  // A pan or an edit moves lanes under a resting pointer: the + comes back on its next move.
  showPlus(null);
}

/** The sub-lane being drawn or titled, if any. */
function draftSub(): Draft | null {
  if (drawing?.side) return drawing;
  if (editing && editing.id === null && editing.draft.parent !== undefined) return editing.draft;
  return null;
}

/** The segments with the draft sub-lane among them, and the draft's own. */
function draftSegs(d: Draft): { segs: Map<string, LaneSegment>; seg: LaneSegment | undefined } {
  const segs = laneSegments(dirOf(), [...lanesOf(), { id: DRAFT_ID, title: '', ...d }]);
  return { segs, seg: segs.get(DRAFT_ID) };
}

/** Draws the dashed sub-lane being drawn or titled, clipped to the screen. */
function paintPreview(): void {
  const { preview, viewport } = ui();
  const d = draftSub();
  const seg = d ? draftSegs(d).seg : undefined;
  preview.hidden = !seg;
  if (!seg) return;
  const h = seg.o === 'h';
  const span = h ? viewport.clientWidth : viewport.clientHeight;
  const c = toScreen(seg.c, h ? 'y' : 'x');
  const p = toScreen(seg.from, h ? 'x' : 'y'),
    q = toScreen(seg.to, h ? 'x' : 'y');
  const a = Math.max(Math.min(p, q), -BLEED),
    b = Math.min(Math.max(p, q), span + BLEED);
  preview.className = seg.o;
  preview.style.cssText = h
    ? `left: ${a}px; top: ${c - 0.75}px; width: ${Math.max(b - a, 0)}px`
    : `left: ${c - 0.75}px; top: ${a}px; height: ${Math.max(b - a, 0)}px`;
}

/** Selects lane `id`, or none. Selecting a lane clears any other selection. */
export function selectLane(id: string | null): void {
  if (id && (store.selected || store.multi.size)) setSelected(null);
  store.selectedLane = id;
  laneEls.forEach((els, lid) => els.root.classList.toggle('selected', lid === id));
  placeTools();
}

/**
 * Flies the view to the lane, at the zoom shown, and selects it. A top lane
 * has no start, so the view only moves across it; a sub-lane's start is centred.
 */
export function goToLane(id: string): void {
  const seg = laneSegments(dirOf(), lanesOf()).get(id);
  if (!seg) return;
  const { viewport } = ui();
  const r = viewport.getBoundingClientRect();
  const { k } = store.view;
  const at = toWorld(r.left + r.width / 2, r.top + r.height / 2);
  const along = seg.o === 'h' ? 'x' : 'y';
  at[along === 'x' ? 'y' : 'x'] = seg.c;
  if (Number.isFinite(seg.from)) at[along] = seg.from;
  flyTo({ k, x: r.width / 2 - at.x * k, y: r.height / 2 - at.y * k });
  selectLane(id);
}

function placeTools(): void {
  const { tools } = ui();
  const els = store.selectedLane ? laneEls.get(store.selectedLane) : undefined;
  const show = !!els && !els.root.hidden && !editing && canEdit();
  if (tools.hidden === show) tools.hidden = !show;
  if (!show || !els) return;
  const t = els.title.getBoundingClientRect();
  tools.style.left = `${t.left}px`;
  // 16 px above the title, as on the mockup.
  tools.style.top = `${Math.max(t.top - tools.offsetHeight - 16, 4)}px`;
  // The move handle points the way the lane moves.
  const seg = laneSegments(dirOf(), lanesOf()).get(store.selectedLane ?? '');
  tools.classList.toggle('v', seg?.o === 'v');
}

// ---------------------------------------------------------------- placing

/** Starts placing a lane (the Lane button, or L). */
export function startPlacing(): void {
  if (!canEdit() || !store.loaded) return;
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
  hint.replaceChildren('Lanes run', group, kbd);
}

function moveGuide(cx: number, cy: number): void {
  if (!placing) return;
  const { guide, hint } = ui();
  guide.classList.toggle('down', placing.dir === 'down');
  guide.style.cssText = placing.dir === 'across' ? `top: ${cy - 1}px` : `left: ${cx - 1}px`;
  guide.hidden = false;
  // The hint sits beside the guide, as on the mockup: below it (above near the
  // window's bottom), at the left edge for a lane across, right of it for one down.
  const below = cy + HINT_GAP + hint.offsetHeight + 8 <= window.innerHeight;
  hint.style.top = `${below ? cy + HINT_GAP : cy - HINT_GAP - hint.offsetHeight}px`;
  hint.style.left = `${placing.dir === 'across' ? 16 : Math.min(cx + 16, window.innerWidth - hint.offsetWidth - 8)}px`;
}

function place(cx: number, cy: number): void {
  if (!placing) return;
  const dir = placing.dir;
  const at = Math.round(dir === 'across' ? toBoard(cy, 'y') : toBoard(cx, 'x'));
  stopPlacing();
  // The guide stays where the lane will be while its title is typed.
  moveGuideTo(dir, at);
  openInput({ id: null, draft: { at }, dir }, '');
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
  markRenaming();
  const { input } = ui();
  input.value = value;
  input.hidden = false;
  placeInput();
  placeTools();
  input.focus();
  input.select();
}

/** Hides the title being renamed: the field stands in its place. */
function markRenaming(): void {
  laneEls.forEach((els, id) => els.root.classList.toggle('renaming', editing?.id === id));
}

function placeInput(): void {
  if (!editing) return;
  placeField();
  // A new lane's field says what Enter and Esc do, under it (row 11D).
  ui().note.hidden = editing.id !== null;
  placeNote();
}

function placeField(): void {
  if (!editing) return;
  const { input, viewport } = ui();
  if (editing.id === null && editing.draft.parent !== undefined) {
    // Where the new sub-lane's title will sit.
    const seg = draftSegs(editing.draft).seg;
    if (!seg) return;
    const a = toScreen(Math.min(seg.from, seg.to), seg.o === 'h' ? 'x' : 'y');
    const span = seg.o === 'h' ? viewport.clientWidth : viewport.clientHeight;
    input.style.cssText = titleSpot(seg, a, editing.draft.side ?? 1, span);
    fitField(runsLeft(seg, editing.draft.side));
    return;
  }
  if (editing.id === null) {
    const c = toScreen(editing.draft.at, editing.dir === 'across' ? 'y' : 'x');
    input.style.cssText =
      editing.dir === 'across'
        ? `left: 16px; top: ${c - 15}px`
        : `left: ${c + 8}px; top: ${TITLE_TOP}px`;
    fitField(false);
    return;
  }
  const els = laneEls.get(editing.id);
  if (!els) return;
  const r = els.title.getBoundingClientRect();
  const left = runsLeft(
    laneSegments(dirOf(), lanesOf()).get(editing.id),
    laneById(editing.id)?.side,
  );
  // The field is wider than the title: it keeps the edge the title keeps.
  const x = left ? `left: ${r.right}px; transform: translateX(-100%)` : `left: ${r.left}px`;
  input.style.cssText = `${x}; top: ${r.top + r.height / 2 - 15}px`;
  fitField(left);
}

/** Whether a lane is a sub-lane running left, whose title keeps its right edge. */
function runsLeft(seg: LaneSegment | undefined, side: number | undefined): boolean {
  return seg?.o === 'h' && seg.depth > 0 && side === -1;
}

/** Stops the field, which grows with its text, at the window's edge; `left`: it grows leftwards. */
function fitField(left: boolean): void {
  const { input } = ui();
  const r = input.getBoundingClientRect();
  const room = left ? r.right - FIELD_EDGE : window.innerWidth - FIELD_EDGE - r.left;
  input.style.maxWidth = `${Math.max(room, FIELD_MIN)}px`;
  // Too close to the edge for even its least width: it moves inwards.
  const short = Math.max(FIELD_MIN - room, 0);
  if (short) input.style.marginLeft = `${left ? short : -short}px`;
}

/** Closes the title field, saving a non-blank title. */
function commitEdit(): void {
  const e = editing;
  if (!e) return;
  const title = ui().input.value.trim().slice(0, 80);
  closeInput();
  if (!title || !canEdit()) return;
  if (e.id === null) {
    if (!store.state.lanes?.length) store.state.laneDir = e.dir;
    // Key order id, title, at, then parent and side for a sub-lane, as clean() writes it.
    const lane: Lane = { id: uid(), title, ...e.draft };
    // The parent may have gone (undo, another viewer) while the title was typed.
    if (lane.parent !== undefined && !laneById(lane.parent)) return;
    store.state.lanes = [...lanesOf(), lane];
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

/** The note sits 11 px under the title field, at its left. */
function placeNote(): void {
  const { input, note } = ui();
  if (note.hidden || input.hidden) return;
  const r = input.getBoundingClientRect();
  note.style.left = `${r.left}px`;
  note.style.top = `${r.bottom + 11}px`;
}

function closeInput(): void {
  editing = null;
  markRenaming();
  const { input, guide, note } = ui();
  input.hidden = true;
  note.hidden = true;
  if (document.activeElement === input) input.blur();
  guide.hidden = true;
  guide.classList.remove('placed');
  placeTools();
  paintPreview();
}

/** Opens the title field on lane `id` to rename it. */
export function renameLane(id: string): void {
  const lane = laneById(id);
  if (!lane || !canEdit()) return;
  selectLane(id);
  openInput({ id }, lane.title);
}

// ---------------------------------------------------------------- moving and deleting

/** Deletes lane `id` and its sub-lanes; the toast's Undo puts them back. */
export function deleteLane(id: string): void {
  const lane = laneById(id);
  if (!lane || !canEdit()) return;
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
  if (!d || !canEdit() || query('#toast-text', HTMLElement).textContent !== d.text) return;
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

/**
 * A press on the selected lane's line: a drag moves it. A top lane moves
 * across its own direction with its sub-lanes; a sub-lane slides along its
 * parent, within the parent's length.
 */
function pressLine(id: string, e: PointerEvent): void {
  if (!canEdit()) return;
  e.preventDefault();
  const lane = laneById(id);
  const segs = laneSegments(dirOf(), lanesOf());
  const seg = segs.get(id);
  if (!lane || !seg) return;
  const axis = seg.o === 'h' ? 'y' : 'x';
  const parent = lane.parent === undefined ? undefined : segs.get(lane.parent);
  const lo = parent ? Math.min(parent.from, parent.to) : -Infinity,
    hi = parent ? Math.max(parent.from, parent.to) : Infinity;
  const start = axis === 'y' ? e.clientY : e.clientX;
  const from = lane.at;
  let moved = false;
  const move = (ev: PointerEvent): void => {
    const d = (axis === 'y' ? ev.clientY : ev.clientX) - start;
    if (!moved && Math.abs(d) < DRAG_START) return;
    moved = true;
    lane.at = Math.round(Math.min(hi, Math.max(lo, from + d / store.view.k)));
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

/** Where the pointer falls along lane `seg`, on screen, kept within its length. */
function alongOnScreen(seg: LaneSegment, cx: number, cy: number): number {
  const h = seg.o === 'h';
  const p = toScreen(seg.from, h ? 'x' : 'y'),
    q = toScreen(seg.to, h ? 'x' : 'y');
  return Math.min(Math.max(p, q), Math.max(Math.min(p, q), h ? cx : cy));
}

/** Shows the + on lane `id` at the pointer, or hides it (id null). */
function showPlus(id: string | null, cx = 0, cy = 0): void {
  const { plus } = ui();
  const seg = id ? laneSegments(dirOf(), lanesOf()).get(id) : undefined;
  if (!id || !seg) {
    if (!plus.hidden) plus.hidden = true;
    return;
  }
  const along = alongOnScreen(seg, cx, cy);
  const c = toScreen(seg.c, seg.o === 'h' ? 'y' : 'x');
  plus.dataset.lane = id;
  plus.style.left = `${seg.o === 'h' ? along : c}px`;
  plus.style.top = `${seg.o === 'h' ? c : along}px`;
  plus.hidden = false;
}

/** The lane whose + belongs under the pointer at `t`, if any. */
function plusLane(t: EventTarget | null): string | null {
  if (!canEdit() || !store.loaded || placing || editing || drawing) return null;
  if (!(t instanceof Element)) return null;
  const id = t.closest('#lane-plus')
    ? (ui().plus.dataset.lane ?? null)
    : t.classList.contains('lane-hit')
      ? (t.closest<HTMLElement>('.lane')?.dataset.lane ?? null)
      : null;
  return id && id !== store.selectedLane ? id : null;
}

/** A label for where a sub-lane being drawn runs: "Runs down to Build". */
function runText(segs: Map<string, LaneSegment>, seg: LaneSegment, side: number): string {
  const way = seg.o === 'v' ? (side > 0 ? 'down' : 'up') : side > 0 ? 'right' : 'left';
  const stop = laneStop(segs, seg.id);
  const title = stop ? laneById(stop)?.title : undefined;
  return 'Runs ' + way + (title ? ' to ' + title : '');
}

/**
 * A press on an unselected lane (its +): dragging off one side draws a
 * sub-lane there and opens its title field; a press that stays on the lane
 * selects it.
 */
function pressNew(id: string, e: PointerEvent): void {
  const seg = laneSegments(dirOf(), lanesOf()).get(id);
  if (!seg || !canEdit()) return;
  e.preventDefault();
  const h = seg.o === 'h';
  const at = Math.round(toBoard(alongOnScreen(seg, e.clientX, e.clientY), h ? 'x' : 'y'));
  const start = h ? e.clientY : e.clientX;
  drawing = { at, parent: id };
  const { run } = ui();
  const move = (ev: PointerEvent): void => {
    if (!drawing) return;
    const d = (h ? ev.clientY : ev.clientX) - start;
    if (Math.abs(d) < SIDE_START) delete drawing.side;
    else drawing.side = d > 0 ? 1 : -1;
    paintPreview();
    const side = drawing.side;
    const ds = side ? draftSegs(drawing) : null;
    run.hidden = !ds?.seg;
    if (ds?.seg && side) {
      run.textContent = runText(ds.segs, ds.seg, side);
      run.style.left = `${ev.clientX + 14}px`;
      run.style.top = `${ev.clientY + 12}px`;
    }
  };
  const up = (): void => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    const d = drawing;
    drawing = null;
    run.hidden = true;
    showPlus(null);
    if (d?.side && canEdit()) {
      selectLane(null);
      openInput({ id: null, draft: { at: d.at, parent: id, side: d.side }, dir: dirOf() }, '');
    } else selectLane(id);
    paintPreview();
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
}

/** Ends placing, the title field and the lane selection: a viewer can't edit. */
export function stopLaneEditing(): void {
  showPlus(null);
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
    if (!t || !id || !canEdit() || placing) return;
    if (t.classList.contains('lane-title')) {
      e.preventDefault();
      renameLane(id);
    } else if (t.classList.contains('lane-hit') && id === store.selectedLane) pressLine(id, e);
    else if (t.classList.contains('lane-hit')) pressNew(id, e);
  });
  // A shortened title shows in full on hover. Measured here, so drawing never measures.
  layer.addEventListener('pointerover', (e) => {
    const t = e.target;
    if (!(t instanceof HTMLElement) || !t.classList.contains('lane-title')) return;
    if (t.scrollWidth > t.clientWidth) t.title = t.textContent;
    else t.removeAttribute('title');
  });
  // Where lanes can't be edited a title is part of the canvas: a press doesn't focus it.
  layer.addEventListener('mousedown', (e) => {
    if (!canEdit()) e.preventDefault();
  });
  // The + sits in the layer, not in a lane: a press on it draws from the lane it is on.
  ui().plus.addEventListener('pointerdown', (e) => {
    const id = ui().plus.dataset.lane;
    if (!id || !canEdit() || placing) return;
    e.stopPropagation();
    pressNew(id, e);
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
  document.addEventListener('pointermove', (e) => {
    moveGuide(e.clientX, e.clientY);
    // Hover only: not while a button is held (a drag of a card, the canvas or a lane).
    if (!drawing) showPlus(e.buttons ? null : plusLane(e.target), e.clientX, e.clientY);
  });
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
  // The move handle drags the lane as its line does (row 11D).
  tools.addEventListener('pointerdown', (e) => {
    const id = store.selectedLane;
    if (id && e.target instanceof Element && e.target.closest('[data-act="move"]'))
      pressLine(id, e);
  });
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
