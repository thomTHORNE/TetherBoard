// The tag popover: edit a card's tag (type or custom, label, colour), remove
// it, and place the popover next to its chip (docs/architecture/modules.md
// section 5.10). The chips on the cards are drawn by the cards feature.
import type { Card, Tag, TagProp } from '../../schema/types';
import { PALETTE, TYPES } from '../../schema/constants';
import { typeOf } from '../../schema/tags';
import { cardById, store } from '../../store/store';
import { renderFilter } from '../filter/filter-ui';
import { renderLinks } from '../links/links';
import { updateCardEl } from '../cards/cards';
import { maybeApplyPending, scheduleSave } from '../persistence/persistence';
import { query } from '../../util/dom';

interface TagPopEls {
  pop: HTMLDivElement;
  label: HTMLInputElement;
  swatches: HTMLDivElement;
  customInput: HTMLInputElement;
  propSeg: HTMLDivElement;
  typeList: HTMLDivElement;
  customFields: HTMLDivElement;
}

interface CurrentTag {
  card: Card;
  /** Undefined when the card no longer has the tag being edited. */
  tag: Tag | undefined;
}

// Private feature state (section 4): the popover's elements, set up by
// initTags, and which half of the popover is showing.
let els: TagPopEls | null = null;
let popMode: TagProp = 'custom';

// v1 held these in consts set at load; every caller runs after initTags (they
// need a tag being edited, or are listeners initTags registers).
function ui(): TagPopEls {
  if (!els) throw new Error('initTags() has not run');
  return els;
}

// v1 named this parameter `mode`, shadowing the sync mode; it is the popover's mode.
function syncPopMode(nextMode: TagProp): void {
  const { propSeg, typeList, customFields } = ui();
  popMode = nextMode;
  propSeg
    .querySelectorAll('button')
    .forEach((b) => b.setAttribute('aria-checked', String(b.dataset.prop === nextMode)));
  typeList.hidden = nextMode !== 'type';
  customFields.hidden = nextMode !== 'custom';
  const ct = currentTag();
  typeList
    .querySelectorAll('button')
    .forEach((b) =>
      b.setAttribute(
        'aria-checked',
        String(!!ct && !!ct.tag && ct.tag.prop === 'type' && ct.tag.label === b.dataset.type),
      ),
    );
}

// Read at call time: the card or the tag can be gone (remote update, undo).
function currentTag(): CurrentTag | null {
  const editing = store.editingTag;
  if (!editing) return null;
  const c = cardById(editing.cardId);
  return c ? { card: c, tag: c.tags.find((t) => t.id === editing.tagId) } : null;
}

/** Positions the tag popover below the chip being edited (above it if there is no room). */
export function placePop(): void {
  const ct = currentTag();
  if (!ct || !ct.tag) return;
  const el = store.cardEls.get(ct.card.id);
  if (!el) return;
  const { pop } = ui();
  // v1-quirk: the tag id goes into the selector unescaped (renderTags draws the
  // chip with data-tag = id). An id from a stored or Claude-written board that
  // contains `"` or `\` makes querySelector throw, so the popover opens unplaced
  // and, when opened, its label is not focused.
  const chip = el.querySelector(`.tag[data-tag="${ct.tag.id}"]`);
  const r = (chip || el).getBoundingClientRect();
  const pw = 236,
    ph = pop.offsetHeight || 190;
  const left = Math.min(Math.max(8, r.left), window.innerWidth - pw - 8);
  let top = r.bottom + 8;
  if (top + ph > window.innerHeight - 8) top = Math.max(8, r.top - ph - 8);
  pop.style.left = left + 'px';
  pop.style.top = top + 'px';
}

function syncPopSwatches(color: string): void {
  const { swatches, customInput } = ui();
  swatches
    .querySelectorAll<HTMLElement>('.swatch[data-color]')
    .forEach((s) =>
      s.setAttribute(
        'aria-checked',
        String((s.dataset.color ?? '').toLowerCase() === color.toLowerCase()),
      ),
    );
  customInput.value = color;
}

function focusLabel(): void {
  const { label } = ui();
  requestAnimationFrame(() => {
    label.focus();
    label.select();
  });
}

/** Opens the popover for the card's tag; does nothing in view-only mode or if the tag is gone. */
export function openTagPop(cardId: string, tagId: string): void {
  if (store.readOnly) return;
  // v1-quirk: replaces a tag being edited without closing it, so a blank new
  // tag is not removed when another chip is clicked (section 8, bug 6).
  store.editingTag = { cardId, tagId };
  const ct = currentTag();
  if (!ct || !ct.tag) {
    store.editingTag = null;
    return;
  }
  const { pop, label } = ui();
  label.value = ct.tag.label;
  syncPopSwatches(ct.tag.color);
  syncPopMode(ct.tag.prop === 'type' ? 'type' : 'custom');
  pop.hidden = false;
  placePop();
  if (popMode === 'custom') focusLabel();
}

/**
 * Closes the popover. A tag whose label is blank is removed here, and only
 * here. `skipSave` is for callers that save (or must not save) themselves.
 */
export function closeTagPop(skipSave?: boolean): void {
  if (!store.editingTag) return;
  const ct = currentTag();
  if (ct && ct.tag && !ct.tag.label.trim()) {
    const id = ct.tag.id;
    ct.card.tags = ct.card.tags.filter((t) => t.id !== id);
    updateCardEl(ct.card);
    renderLinks();
  }
  store.editingTag = null;
  ui().pop.hidden = true;
  renderFilter();
  if (!skipSave) scheduleSave();
  maybeApplyPending();
}

/** Applies `patch` to the tag being edited, redraws its card and saves. */
export function updateTag(patch: Partial<Pick<Tag, 'prop' | 'label' | 'color'>>): void {
  const ct = currentTag();
  if (!ct || !ct.tag) return;
  // In place: the tag keeps its key order in the saved board.
  Object.assign(ct.tag, patch);
  updateCardEl(ct.card);
  renderLinks();
  placePop();
  scheduleSave();
}

/**
 * The tag half of the document's capture-phase pointerdown: a press outside
 * the popover and outside every tag chip closes it. `initOutsidePress` (features/global)
 * calls this from the listener it shares with the board panel.
 */
export function closeTagPopOnOutsidePress(target: EventTarget | null): void {
  if (!store.editingTag) return;
  // Pointer events from the browser always target an element. Only a script
  // dispatching on `document` gets here; v1 threw on `closest` and so skipped
  // the board-panel half of the shared listener, which now runs.
  if (!(target instanceof Element)) return;
  if (!ui().pop.contains(target) && !target.closest('.tag')) closeTagPop();
}

/**
 * Builds the colour swatches, the custom colour input and the type buttons, in
 * that order, and registers the popover's listeners, in v1's order.
 */
export function initTags(): void {
  const pop = query('#tag-pop', HTMLDivElement);
  const label = query('#tag-label', HTMLInputElement);
  const swatches = query('#tag-swatches', HTMLDivElement);
  PALETTE.forEach((c) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'swatch';
    b.style.setProperty('--sw', c);
    b.dataset.color = c;
    b.setAttribute('role', 'radio');
    b.setAttribute('aria-label', 'Color ' + c);
    swatches.appendChild(b);
  });
  const customWrap = document.createElement('label');
  customWrap.className = 'swatch custom';
  customWrap.title = 'Custom color';
  customWrap.innerHTML = '<input type="color" id="tag-color-custom" aria-label="Custom color">';
  swatches.appendChild(customWrap);
  const customInput = customWrap.querySelector('input');
  if (!customInput) throw new Error('Missing custom colour input');
  const propSeg = query('#tag-prop', HTMLDivElement);
  const typeList = query('#type-list', HTMLDivElement);
  const customFields = query('#custom-fields', HTMLDivElement);
  TYPES.forEach(([name, color]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'tag';
    b.dataset.type = name;
    b.setAttribute('role', 'radio');
    b.style.setProperty('--tc', color);
    b.textContent = name;
    typeList.appendChild(b);
  });
  els = { pop, label, swatches, customInput, propSeg, typeList, customFields };

  // Click targets here are always elements; v1 would have thrown on anything
  // else, which did nothing, as returning does.
  propSeg.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const b = e.target.closest('button[data-prop]');
    if (!(b instanceof HTMLElement)) return;
    // The only such buttons are the markup's two, data-prop "type" and "custom".
    const prop = b.dataset.prop;
    if (prop !== 'type' && prop !== 'custom') return;
    const ct = currentTag();
    if (!ct || !ct.tag) return;
    if (prop === 'custom' && ct.tag.prop === 'type') updateTag({ prop: 'custom' });
    syncPopMode(prop);
    placePop();
    if (prop === 'custom') focusLabel();
  });
  typeList.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const b = e.target.closest('button[data-type]');
    if (!(b instanceof HTMLElement)) return;
    const ct = currentTag();
    if (!ct || !ct.tag) return;
    const tag = ct.tag;
    // Every button was made from TYPES above, so typeOf always finds one.
    const t = typeOf(b.dataset.type);
    if (!t) return;
    // A card has one type: the edited tag becomes it and other type tags go.
    ct.card.tags = ct.card.tags.filter((x) => x.id === tag.id || x.prop !== 'type');
    Object.assign(tag, { prop: 'type', label: t.name, color: t.color });
    updateCardEl(ct.card);
    renderLinks();
    renderFilter();
    closeTagPop();
  });
  label.addEventListener('input', () => updateTag({ label: label.value }));
  label.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      closeTagPop();
    }
  });
  swatches.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const s = e.target.closest('.swatch[data-color]');
    // The selector guarantees data-color, so color is a string.
    const color = s instanceof HTMLElement ? s.dataset.color : undefined;
    if (color !== undefined) {
      updateTag({ color });
      syncPopSwatches(color);
    }
  });
  customInput.addEventListener('input', () => {
    updateTag({ color: customInput.value });
    syncPopSwatches(customInput.value);
  });
  query('#tag-done', HTMLButtonElement).addEventListener('click', () => closeTagPop());
  query('#tag-remove', HTMLButtonElement).addEventListener('click', () => {
    const ct = currentTag();
    if (!ct) return;
    // Non-null whenever currentTag() is; read after it, as in v1.
    const editing = store.editingTag;
    if (!editing) return;
    // Unlike closeTagPop this needs no ct.tag: if the tag is already gone, the
    // filter keeps every tag and the card is still redrawn and saved.
    ct.card.tags = ct.card.tags.filter((t) => t.id !== editing.tagId);
    updateCardEl(ct.card);
    renderLinks();
    store.editingTag = null;
    pop.hidden = true;
    // v1-quirk: no renderFilter here, unlike closeTagPop, so the filter bar's
    // count and the cards' match highlight stay stale until the next render.
    scheduleSave();
    // v1-quirk: dead call: scheduleSave() has just set `dirty`, so a parked remote
    // body is not applied and loses to this Remove write (modules.md §8, bug 37).
    maybeApplyPending();
  });
  // Presses inside the popover don't reach the board's pointerdown handlers.
  pop.addEventListener('pointerdown', (e) => e.stopPropagation());
}
