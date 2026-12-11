// Selection: the single selected card, frame or link, the multi-selection of
// cards, and the shift-drag marquee that builds it (docs/architecture/modules.md
// section 5.5). Annotate mode is in src/features/pins.
import type { Selection } from '../../schema/types';
import { minFrameOf, store } from '../../store/store';
import { rectOf, toWorld } from '../canvas/canvas';
import { refreshHighlights } from '../links/links';
import { setAnnotating } from '../pins/pins';
import { selectLane } from '../lanes/lanes-ui';
import { query } from '../../util/dom';

interface SelectionEls {
  viewport: HTMLElement;
  marquee: HTMLElement;
}

// Private feature state (section 4). v1 looked these elements up once at load;
// the markup is static, so looking them up once on first use finds the same ones.
let cached: SelectionEls | null = null;

function els(): SelectionEls {
  cached ??= {
    viewport: query('#viewport', HTMLElement),
    marquee: query('#marquee', HTMLElement),
  };
  return cached;
}

/** Sets `.multi` on each rendered card from `store.multi`. */
export function paintMulti(): void {
  store.cardEls.forEach((el, id) => el.classList.toggle('multi', store.multi.has(id)));
}

/** Selects these cards together; a single card becomes a plain card selection instead. */
export function setMulti(ids: Iterable<string>): void {
  store.multi = new Set(ids);
  if (store.multi.size === 1) {
    const only = [...store.multi][0];
    store.multi.clear();
    paintMulti();
    setSelected({ type: 'card', id: only });
    return;
  }
  store.selected = null;
  store.cardEls.forEach((el) => el.classList.remove('selected'));
  paintMulti();
  refreshHighlights();
}

/** Selects one card, frame or link (null: nothing); clears a multi-selection and leaves annotate mode for any other card. */
export function setSelected(sel: Selection): void {
  if (store.selectedLane) selectLane(null);
  if (store.multi.size) {
    store.multi.clear();
    paintMulti();
  }
  if (store.annotating && !(sel && sel.type === 'card' && sel.id === store.annotating))
    setAnnotating(null);
  store.selected = sel;
  store.cardEls.forEach((el, id) =>
    el.classList.toggle('selected', !!sel && sel.type === 'card' && sel.id === id),
  );
  store.frameEls.forEach((el, id) =>
    el.classList.toggle('selected', !!sel && sel.type === 'frame' && sel.id === id),
  );
  refreshHighlights();
}

/** Starts a shift-drag marquee selection from this pointerdown. */
export function startMarquee(e: PointerEvent): void {
  e.preventDefault();
  const { viewport, marquee } = els();
  // Captured once: the marquee adds to what was selected when it started, so
  // shrinking it drops cards it covered but keeps these.
  const base = new Set(
    store.multi.size
      ? store.multi
      : store.selected && store.selected.type === 'card'
        ? [store.selected.id]
        : [],
  );
  const sx = e.clientX,
    sy = e.clientY,
    vr = viewport.getBoundingClientRect();
  viewport.setPointerCapture(e.pointerId);
  const move = (ev: PointerEvent): void => {
    const x1 = Math.min(sx, ev.clientX),
      y1 = Math.min(sy, ev.clientY),
      x2 = Math.max(sx, ev.clientX),
      y2 = Math.max(sy, ev.clientY);
    marquee.style.left = x1 - vr.left + 'px';
    marquee.style.top = y1 - vr.top + 'px';
    marquee.style.width = x2 - x1 + 'px';
    marquee.style.height = y2 - y1 + 'px';
    marquee.hidden = false;
    const a = toWorld(x1, y1),
      b = toWorld(x2, y2);
    const hits = store.state.cards
      .filter((c) => {
        // Cards behind a tile can't be seen, so the marquee leaves them.
        if (minFrameOf(c.id)) return false;
        const r = rectOf(c.id);
        return r.x < b.x && r.x + r.w > a.x && r.y < b.y && r.y + r.h > a.y;
      })
      .map((c) => c.id);
    store.multi = new Set([...base, ...hits]);
    store.selected = null;
    store.cardEls.forEach((ce) => ce.classList.remove('selected'));
    paintMulti();
    refreshHighlights();
  };
  // v1-quirk: unlike the card, frame and pin drags, the marquee's up does not
  // call maybeApplyPending, so a remote update parked before it started stays
  // parked until some later interaction ends (section 5.5).
  const up = (): void => {
    viewport.removeEventListener('pointermove', move);
    viewport.removeEventListener('pointerup', up);
    viewport.removeEventListener('pointercancel', up);
    marquee.hidden = true;
    if (store.multi.size === 1) setMulti(store.multi);
    else refreshHighlights();
  };
  viewport.addEventListener('pointermove', move);
  viewport.addEventListener('pointerup', up);
  viewport.addEventListener('pointercancel', up);
}
