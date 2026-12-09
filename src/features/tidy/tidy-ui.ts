// The tidy button, its undo, and the card animation around the pure layout in
// src/tidy/tidy.ts (docs/architecture/modules.md section 5.13). The frame
// take-out code also animates cards through animateCards.
import type { Point, Size } from '../../schema/types';
import { easeOutCubic, layoutLinks, restoreTidy, tidySnapshot } from '../../tidy/tidy';
import { cardById, store } from '../../store/store';
import { fitAll, rectOf } from '../canvas/canvas';
import { hideToast, showToast } from '../shell/shell';
import { closeTagPop } from '../tags/tags';
import { renderLinks } from '../links/links';
import { legacy } from '../../legacy/bridge';
import { plural } from '../../util/text';
import { query } from '../../util/dom';

/** Arranges the board's cards (sides of linked cards included) and offers an undo in the toast. */
export function tidyBoard(): void {
  if (store.readOnly || !store.loaded || store.state.cards.length < 2) return;
  closeTagPop(true);
  const before = tidySnapshot(store.state.cards, store.state.links);
  const ids = store.state.cards.map((c) => c.id);
  const dims = new Map(
    ids.map((id): [string, Size] => {
      const r = rectOf(id);
      return [id, { w: r.w, h: r.h }];
    }),
  );
  // Throws on a link to a missing card, before anything below changes the board.
  const { target, linkSides } = layoutLinks(store.state.cards, store.state.links, dims);
  // Per link object, not by id: v1 re-sided each link on its own ends, even when two links share an id.
  // The sides are in place before the first frame, so every frame draws them.
  store.state.links.forEach((l, i) => {
    const s = linkSides[i];
    if (s) {
      l.as = s.as;
      l.bs = s.bs;
    }
  });

  store.tidyUndo = before;
  animateCards(target, () => {
    legacy.scheduleSave();
    fitAll(1);
    showToast('Arranged ' + plural(store.state.cards.length, 'card', 'cards') + '.', true);
  });
}

/**
 * Moves the cards to `target` over 380 ms (one frame with reduced motion),
 * redrawing the links every frame, then calls `done`. Cards missing from the
 * board at the start or from `target` stay where they are.
 */
export function animateCards(target: ReadonlyMap<string, Point>, done: () => void): void {
  // v1 set animateCards.running here and cleared it before done(), but nothing
  // ever read it (and it was private to v1's script), so it is not carried over.
  const from = new Map(store.state.cards.map((c): [string, Point] => [c.id, { x: c.x, y: c.y }]));
  // v1 checked window.matchMedia for truthiness; it is a function whenever it exists.
  const reduce =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const dur = reduce ? 0 : 380,
    t0 = performance.now();
  const step = (now: number): void => {
    const t = dur ? Math.min(1, (now - t0) / dur) : 1;
    const e = easeOutCubic(t);
    store.state.cards.forEach((c) => {
      const a = from.get(c.id),
        b = target.get(c.id);
      if (!a || !b) return;
      c.x = Math.round(a.x + (b.x - a.x) * e);
      c.y = Math.round(a.y + (b.y - a.y) * e);
      const el = store.cardEls.get(c.id);
      if (!el) return;
      const pos = `translate(${c.x}px, ${c.y}px)`;
      el.style.transform = pos;
      el.style.setProperty('--pos', pos);
    });
    renderLinks();
    if (t < 1) requestAnimationFrame(step);
    else done();
  };
  requestAnimationFrame(step);
}

/** Animates the cards back to where they were before the last tidy and restores its links. */
export function undoTidy(): void {
  if (!store.tidyUndo || store.readOnly) return;
  const snap = store.tidyUndo;
  store.tidyUndo = null;
  const restored = restoreTidy(snap, store.state.links, (id) => !!cardById(id));
  const target = restored.target;
  store.state.links = restored.links;
  hideToast();
  animateCards(target, () => {
    renderLinks();
    legacy.scheduleSave();
  });
}

/** Registers the toast's Undo then the tidy button listener (v1's order). */
export function initTidy(): void {
  query('#toast-undo', HTMLButtonElement).addEventListener('click', undoTidy);
  query('#tidy', HTMLButtonElement).addEventListener('click', tidyBoard);
}
