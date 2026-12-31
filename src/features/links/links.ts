// Links: drawing the connections between cards and pins, their highlights,
// the link toolbar, label editing, the end handles and dragging out a new
// connection (docs/architecture/modules.md section 5.6). The geometry is in
// src/geometry/links.ts, the lineage walk in src/graph/graph.ts.
import type { Anchor, Curve, Link, LinkDir, Point, Side } from '../../schema/types';
import { ensureSides, linkGeom } from '../../geometry/links';
import { facing, nearestSide, pinAnchor, SIDES, sidePoint } from '../../geometry/sides';
import { curve } from '../../geometry/curve';
import { lineageLinks, sameEnds } from '../../graph/graph';
import type { Connecting, LinkEls } from '../../store/store';
import { canEdit, cardById, frameById, store } from '../../store/store';
import type { Route } from '../../minimize/minimize';
import { routeLinks } from '../../minimize/minimize';
import { droppedCardIds } from '../../status/status';
import { paintLens } from '../status/lens-ui';
import type { RectOf } from '../../geometry/measure';
import { flyTo, flyToRects, measuredRectOf, rectOf, toWorld, viewOfCard } from '../canvas/canvas';
import { setSelected } from '../selection/selection';
import { measureTiles, paintTiles, renderFrames, tileRect } from '../frames/frames';
import { revealCard } from '../minimize/minimize-ui';
import { measuredPinRect, pinRect } from '../pins/pins';
import { refreshScan } from '../scanner/scanner';
import { maybeApplyPending, scheduleSave } from '../persistence/persistence';
import { renderSidebar } from '../sidebar/sidebar';
import { renderComments } from '../comments/popover';
import { openForDrag, renderCrosslinks } from '../crosslinks/panel';
import { query } from '../../util/dom';
import { uid } from '../../util/id';

interface LinksEls {
  backSvg: SVGSVGElement;
  frontSvg: SVGSVGElement;
  linkTools: HTMLElement;
  endA: HTMLElement;
  endB: HTMLElement;
  labelsLayer: HTMLElement;
  labelInput: HTMLInputElement;
}

const NS = 'http://www.w3.org/2000/svg';
const STYLE_ICON: Record<LinkDir, string> = {
  forward: 'M2 7h10M9 4l3 3-3 3',
  both: 'M2 7h10M9 4l3 3-3 3M5 4L2 7l3 3',
  none: 'M2 7h10',
};
const STYLE_NAME: Record<LinkDir, string> = {
  forward: 'One-way arrow',
  both: 'Two-way arrow',
  none: 'No arrow',
};

// Private feature state (section 4). v1 looked these elements up once at load;
// the markup is static, so looking them up once on first use finds the same ones.
let cached: LinksEls | null = null;
// The pending hover-out of a link (v1's expando `linkTools._t`). One slot is
// shared by every link's hit path and the toolbar, so moving from a link onto
// its toolbar (or back) cancels the hide that leaving started.
let hoverOutTimer: ReturnType<typeof setTimeout> | undefined;

function els(): LinksEls {
  cached ??= {
    backSvg: query('#links-back', SVGSVGElement),
    frontSvg: query('#links-front', SVGSVGElement),
    linkTools: query('#link-tools', HTMLElement),
    endA: query('#end-a', HTMLElement),
    endB: query('#end-b', HTMLElement),
    labelsLayer: query('#link-labels', HTMLElement),
    labelInput: query('#link-label-input', HTMLInputElement),
  };
  return cached;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  cls: string,
  parent: Element,
): SVGElementTagNameMap[K] {
  const e = document.createElementNS(NS, tag);
  e.setAttribute('class', cls);
  parent.appendChild(e);
  return e;
}

function makeMarker(svg: SVGSVGElement, id: string, cls: string): void {
  let defs = svg.querySelector('defs');
  if (!defs) {
    defs = document.createElementNS(NS, 'defs');
    svg.insertBefore(defs, svg.firstChild);
  }
  const m = document.createElementNS(NS, 'marker');
  const attrs: [string, string][] = [
    ['id', id],
    ['viewBox', '0 0 10 10'],
    ['refX', '9'],
    ['refY', '5'],
    ['markerWidth', '15'],
    ['markerHeight', '15'],
    ['markerUnits', 'userSpaceOnUse'],
    ['orient', 'auto-start-reverse'],
  ];
  attrs.forEach(([k, v]) => m.setAttribute(k, v));
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', 'M1 1.5 L9 5 L1 8.5 z');
  p.setAttribute('class', cls);
  m.appendChild(p);
  defs.appendChild(m);
}

function setAttr(el: Element, name: string, val: string): void {
  if (val) el.setAttribute(name, val);
  else el.removeAttribute(name);
}

/** The element of a rendered card. v1 dereferenced the lookup directly, so a missing one throws a TypeError there. */
function cardElOf(id: string): HTMLElement {
  const el = store.cardEls.get(id);
  if (!el) throw new TypeError('No element for card ' + id);
  return el;
}

/** The link being dragged out. v1 read the binding each time, so a drag that ended under it throws a TypeError there. */
function connectingNow(): Connecting {
  const c = store.connecting;
  if (!c) throw new TypeError('No link is being connected');
  return c;
}

/**
 * Creates the arrow markers and registers the link toolbar, label and end
 * handle listeners. Called once at load where v1 made the markers; v1 had
 * only function definitions and element lookups between the markers and
 * these listeners.
 */
export function initLinks(): void {
  const { backSvg, frontSvg, linkTools, endA, endB, labelsLayer, labelInput } = els();
  makeMarker(backSvg, 'tb-arrow-base', 'arrow-base');
  makeMarker(frontSvg, 'tb-arrow-front', 'arrow-front');

  linkTools.addEventListener('pointerenter', () => clearTimeout(hoverOutTimer));
  linkTools.addEventListener('pointerleave', () => {
    hoverOutTimer = setTimeout(() => {
      store.hoverLink = null;
      refreshHighlights();
    }, 260);
  });
  linkTools.addEventListener('pointerdown', (e) => e.stopPropagation());
  // Click targets here are always elements; v1 would have thrown on anything
  // else, which did nothing, as returning does.
  linkTools.addEventListener('click', (e) => {
    if (!(e.target instanceof Element)) return;
    const btn = e.target.closest('button[data-act]');
    if (!(btn instanceof HTMLElement) || !canEdit()) return;
    const l = store.state.links.find((x) => x.id === linkTools.dataset.link);
    if (!l) return;
    if (btn.dataset.act === 'delete') {
      deleteLink(l.id);
      return;
    }
    if (btn.dataset.act === 'label') {
      editLinkLabel(l.id);
      return;
    }
    if (btn.dataset.act === 'reverse') {
      ensureSides(l, rectOf);
      // v1-quirk: swaps the cards and sides but not the pins (am/bm), so a
      // reversed pin-anchored link names a pin on the wrong card: it is drawn
      // from a side, and the next clean() drops the pin ids (bug 1).
      [l.a, l.b] = [l.b, l.a];
      [l.as, l.bs] = [l.bs, l.as];
      if (l.dir === 'none') l.dir = 'forward';
    }
    if (btn.dataset.act === 'style')
      l.dir = l.dir === 'forward' ? 'both' : l.dir === 'both' ? 'none' : 'forward';
    renderLinks();
    scheduleSave();
  });

  labelInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      endLabelEdit(true);
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      endLabelEdit(false);
    }
  });
  labelInput.addEventListener('blur', () => endLabelEdit(true));
  labelInput.addEventListener('pointerdown', (e) => e.stopPropagation());
  // Labels are spans made by renderLinks, each with data-link.
  labelsLayer.addEventListener('pointerdown', (e) => {
    if (!(e.target instanceof Element)) return;
    const lab = e.target.closest('.link-label');
    if (!(lab instanceof HTMLElement)) return;
    e.stopPropagation();
    setSelected({ type: 'link', id: lab.dataset.link ?? '' });
  });
  // v1-quirk: the first press selects the link, which shows the toolbar at
  // the label's midpoint, so the second click of a real double click lands on
  // its "Arrow style" button and changes the arrow instead of reaching here.
  labelsLayer.addEventListener('dblclick', (e) => {
    if (!(e.target instanceof Element)) return;
    const lab = e.target.closest('.link-label');
    if (!(lab instanceof HTMLElement)) return;
    e.stopPropagation();
    editLinkLabel(lab.dataset.link ?? '');
  });

  [endA, endB].forEach((h) =>
    h.addEventListener('pointerdown', (e) => {
      if (!canEdit() || e.button !== 0 || !store.selected || store.selected.type !== 'link') return;
      const selId = store.selected.id;
      const l = store.state.links.find((x) => x.id === selId);
      if (!l) return;
      ensureSides(l, rectOf);
      const moveA = h === endA;
      const fixedId = moveA ? l.b : l.a,
        fixedSide = moveA ? l.bs : l.as,
        fixedPin = moveA ? l.bm : l.am;
      dragLine(
        e,
        h,
        fixedId,
        fixedSide,
        (target, side, tpin) => {
          const otherA = moveA ? target : l.a,
            otherB = moveA ? l.b : target;
          const pinA = moveA ? tpin : l.am,
            pinB = moveA ? l.bm : tpin;
          if (
            store.state.links.some((x) => x.id !== l.id && sameEnds(x, otherA, otherB, pinA, pinB))
          ) {
            refreshHighlights();
            return;
          }
          if (moveA) {
            l.a = target;
            l.as = side;
            if (tpin) l.am = tpin;
            else delete l.am;
          } else {
            l.b = target;
            l.bs = side;
            if (tpin) l.bm = tpin;
            else delete l.bm;
          }
          renderLinks();
          scheduleSave();
        },
        fixedPin,
      );
    }),
  );
}

/** Whether the link is lit: selected, hovered, on the hovered pin, touching a multi-selected card, or touching the card in focus. */
export function linkHighlighted(l: Link): boolean {
  // Alone, or it would not stand out among the selected card's links.
  if (store.sideHover?.link) return store.sideHover.link === l.id;
  if (store.selected && store.selected.type === 'link' && store.selected.id === l.id) return true;
  if (store.hoverLink === l.id) return true;
  if (store.hoverPin && store.hoverCard === store.hoverPin.card)
    return (
      (l.a === store.hoverPin.card && l.am === store.hoverPin.pin) ||
      (l.b === store.hoverPin.card && l.bm === store.hoverPin.pin)
    );
  if (store.multi.size && (store.multi.has(l.a) || store.multi.has(l.b))) return true;
  const focus =
    store.dragCardId ||
    store.resizingId ||
    store.hoverCard ||
    (store.connecting && store.connecting.from) ||
    (store.selected && store.selected.type === 'card' ? store.selected.id : null);
  return !!focus && (l.a === focus || l.b === focus);
}

/**
 * Draws every link (creating and removing elements as needed), then the frames, then the highlights.
 * With `changed`, only links touching those cards are redrawn: the caller moved
 * or resized just them, and added or removed no link. A link's geometry depends
 * on its two cards alone, so the others keep theirs.
 */
export function renderLinks(changed?: ReadonlySet<string>): void {
  const { backSvg, frontSvg, labelsLayer } = els();
  // Tiles get their text first: a tile's size depends on it.
  paintTiles();
  // Measured before the first write below, so the page is laid out once.
  const rect = measuredRectOf(),
    pin = measuredPinRect();
  measureTiles();
  const routes = store.minimized.size ? routeLinks(store.state.links, minimizedFrameOf()) : null;
  // A link to a dropped card (its own status or its frame's) fades. A status
  // change calls the full redraw: the partial one below skips unchanged links.
  const dropped = droppedCardIds(store.state.cards, store.state.frames);
  // The lens fades cards and frames too; a link fades with either end.
  const ghosts = paintLens();
  const ids = new Set(store.state.links.map((l) => l.id));
  store.linkEls.forEach((g, id) => {
    if (!ids.has(id)) {
      g.back.remove();
      g.front.remove();
      g.lab.remove();
      store.linkEls.delete(id);
    }
  });
  store.state.links.forEach((l) => {
    let g = store.linkEls.get(l.id);
    if (!g) {
      // Created in v1's order: both groups, the back group's paths and
      // circles, the front group's, then the label.
      const back = svgEl('g', 'lb', backSvg),
        front = svgEl('g', 'lf', frontSvg);
      const base = svgEl('path', 'link-base', back),
        hit = svgEl('path', 'link-hit', back);
      const ea = svgEl('circle', 'end-base', back),
        eb = svgEl('circle', 'end-base', back);
      const top = svgEl('path', 'link-front', front);
      const fa = svgEl('circle', 'end-front', front),
        fb = svgEl('circle', 'end-front', front);
      const lab = document.createElement('span');
      lab.className = 'link-label';
      lab.dataset.link = l.id;
      labelsLayer.appendChild(lab);
      g = { back, front, base, hit, ea, eb, top, fa, fb, lab };
      g.hit.dataset.link = l.id;
      // The hover-out is delayed so the pointer can reach the toolbar; it
      // clears the hover only if this link still has it when it fires.
      g.hit.addEventListener('pointerenter', () => {
        clearTimeout(hoverOutTimer);
        store.hoverLink = l.id;
        refreshHighlights();
      });
      g.hit.addEventListener('pointerleave', () => {
        hoverOutTimer = setTimeout(() => {
          if (store.hoverLink === l.id) {
            store.hoverLink = null;
            refreshHighlights();
          }
        }, 260);
      });
      store.linkEls.set(l.id, g);
    }
    const route = routes && routes.get(l.id);
    const hide = !!route && route.hidden;
    const routed = !!route && !hide && !!(route.aTile || route.bTile);
    showLink(g, !hide);
    if (hide) return;
    // A line that ends on a tile may stand for several links: it is drawn, not edited.
    g.back.classList.toggle('routed', routed);
    g.lab.classList.toggle('routed', routed);
    const faded = dropped.has(l.a) || dropped.has(l.b);
    [g.back, g.front, g.lab].forEach((x) => x.classList.toggle('faded', faded));
    const ghost = ghosts.has(l.a) || ghosts.has(l.b);
    [g.back, g.front, g.lab].forEach((x) => x.classList.toggle('ghost', ghost));
    // A link's geometry depends on its two cards alone, so this one still stands.
    if (changed && g.geo && !changed.has(l.a) && !changed.has(l.b)) return;
    const geo =
      route && routed ? linkGeom(toTiles(l, route), tileRectOf(rect), pin) : linkGeom(l, rect, pin);
    g.geo = geo;
    [g.base, g.hit, g.top].forEach((p) => p.setAttribute('d', geo.d));
    const label = route && route.count > 1 ? '\u00d7' + route.count : l.label;
    g.lab.hidden = !label;
    if (label) {
      // Text only: a label never becomes markup.
      g.lab.textContent = label;
      g.lab.style.left = geo.mid.x + 'px';
      g.lab.style.top = geo.mid.y + 'px';
    }
    // Merged links that point different ways show no arrowheads.
    const arrows = !(route && route.mixed);
    const arrowEnd = arrows && (l.dir === 'forward' || l.dir === 'both'),
      arrowStart = arrows && l.dir === 'both';
    setAttr(g.base, 'marker-end', arrowEnd ? 'url(#tb-arrow-base)' : '');
    setAttr(g.base, 'marker-start', arrowStart ? 'url(#tb-arrow-base)' : '');
    setAttr(g.top, 'marker-end', arrowEnd ? 'url(#tb-arrow-front)' : '');
    setAttr(g.top, 'marker-start', arrowStart ? 'url(#tb-arrow-front)' : '');
    // An end under an arrowhead gets radius 0, so the dot doesn't show through.
    const ends: [SVGCircleElement, Point, boolean][] = [
      [g.ea, geo.pa, arrowStart],
      [g.fa, geo.pa, arrowStart],
      [g.eb, geo.pb, arrowEnd],
      [g.fb, geo.pb, arrowEnd],
    ];
    ends.forEach(([c, p, hidden]) => {
      c.setAttribute('cx', String(p.x));
      c.setAttribute('cy', String(p.y));
      c.setAttribute('r', hidden ? '0' : '3');
    });
  });
  // Frames size themselves around their cards, so they follow the links;
  // highlights come last, once every link has its geometry.
  renderFrames(rect);
  refreshHighlights();
  refreshScan();
}

// A tile stands in for a card's end under this prefix, which no card id has.
const TILE = '\u0000tile:';

/** The minimized frame each card is behind, by the card's first frame (as frameOfCard). */
function minimizedFrameOf(): (cardId: string) => string | null {
  const first = new Map<string, string>();
  store.state.frames.forEach((fr) =>
    fr.cards.forEach((id) => {
      if (!first.has(id)) first.set(id, fr.id);
    }),
  );
  return (id) => {
    const f = first.get(id);
    return f !== undefined && store.minimized.has(f) ? f : null;
  };
}

/** The link with its ends moved to tiles; a moved end loses its side and pin, so it faces the other end. */
function toTiles(l: Link, route: Route): Link {
  const t: Link = { id: l.id, a: l.a, b: l.b, dir: l.dir };
  if (route.aTile) t.a = TILE + route.aTile;
  else {
    if (l.as) t.as = l.as;
    if (l.am) t.am = l.am;
  }
  if (route.bTile) t.b = TILE + route.bTile;
  else {
    if (l.bs) t.bs = l.bs;
    if (l.bm) t.bm = l.bm;
  }
  return t;
}

/** `rect`, answering for tiles as well. */
function tileRectOf(rect: RectOf): RectOf {
  return (id) => {
    if (!id.startsWith(TILE)) return rect(id);
    const fr = frameById(id.slice(TILE.length));
    return fr ? tileRect(fr) : { x: 0, y: 0, w: 0, h: 0 };
  };
}

/** Shows or hides everything drawn for a link. */
function showLink(g: LinkEls, on: boolean): void {
  g.back.toggleAttribute('hidden', !on);
  g.front.toggleAttribute('hidden', !on);
  if (!on) g.lab.hidden = true;
}

/** The card whose lineage is shown faintly: the hovered or selected card, unless something else has the pointer's attention. */
export function chainFocus(): string | null {
  if (
    store.hoverLink ||
    store.sideHover?.link ||
    store.hoverPin ||
    store.multi.size ||
    store.connecting ||
    store.dragCardId ||
    store.resizingId
  )
    return null;
  return (
    store.hoverCard || (store.selected && store.selected.type === 'card' ? store.selected.id : null)
  );
}

/** Repaints the link highlights, the link toolbar and the end handles for the current hover and selection. */
export function refreshHighlights(): void {
  const { linkTools, endA, endB } = els();
  renderSidebar();
  renderComments();
  renderCrosslinks();
  const focus = chainFocus();
  const lineage = focus ? lineageLinks(store.state.links, focus) : null;
  store.state.links.forEach((l) => {
    const g = store.linkEls.get(l.id);
    if (!g) return;
    const on = linkHighlighted(l);
    const far = !on && !!lineage && lineage.has(l.id);
    g.top.classList.toggle('far', far);
    g.base.classList.toggle('far', far);
    g.top.classList.toggle('on', on);
    // The resting line shows between the ants' dashes: it takes their colour.
    g.base.classList.toggle('on', on);
    g.fa.classList.toggle('on', on);
    g.fb.classList.toggle('on', on);
    g.fa.classList.toggle('far', far);
    g.fb.classList.toggle('far', far);
    g.lab.classList.toggle('on', on);
  });
  const busy = !!(store.connecting || store.dragCardId || store.resizingId);
  const showId =
    canEdit() &&
    !busy &&
    (store.hoverLink ||
      (store.selected && store.selected.type === 'link' ? store.selected.id : null));
  const g = showId && store.linkEls.get(showId);
  const link = showId && store.state.links.find((l) => l.id === showId);
  if (g && g.geo && link) {
    linkTools.style.left = g.geo.mid.x + 'px';
    linkTools.style.top = g.geo.mid.y + 'px';
    linkTools.dataset.link = showId;
    linkTools.classList.add('show');
    // clean() keeps dir to the three names; the fallback is v1's.
    query('#lt-style-icon', SVGPathElement).setAttribute(
      'd',
      STYLE_ICON[link.dir] || STYLE_ICON.none,
    );
    const styleBtn = linkTools.querySelector('[data-act="style"]');
    // The markup's style button; v1 failed on first use without it, as this does.
    if (!(styleBtn instanceof HTMLElement)) throw new TypeError('Missing link style button');
    styleBtn.title = STYLE_NAME[link.dir] + ' (click to change)';
  } else linkTools.classList.remove('show');
  const selLink =
    canEdit() &&
    !busy &&
    store.selected &&
    store.selected.type === 'link' &&
    store.linkEls.get(store.selected.id);
  if (selLink && selLink.geo) {
    endA.style.left = selLink.geo.pa.x + 'px';
    endA.style.top = selLink.geo.pa.y + 'px';
    endB.style.left = selLink.geo.pb.x + 'px';
    endB.style.top = selLink.geo.pb.y + 'px';
    endA.classList.add('show');
    endB.classList.add('show');
  } else {
    endA.classList.remove('show');
    endB.classList.remove('show');
  }
}

/** Flies the view to the card and selects it. */
export function jumpTo(id: string): void {
  const el = store.cardEls.get(id);
  if (!el) return;
  revealCard(id);
  flyTo(viewOfCard(id));
  setSelected({ type: 'card', id });
  el.style.zIndex = String(++store.zTop);
}

/** Flies the view to the link's two cards (opening the frames they are behind) and selects the link. */
export function goToLink(id: string): void {
  const l = store.state.links.find((x) => x.id === id);
  if (!l) return;
  revealCard(l.a);
  revealCard(l.b);
  flyToRects([rectOf(l.a), rectOf(l.b)]);
  setSelected({ type: 'link', id });
}

/** Links card a to card b (optionally at these sides and pins), unless they are the same card or already joined. */
export function addLink(
  a: string,
  b: string,
  as?: Side | null,
  bs?: Side | null,
  am?: string | null,
  bm?: string | null,
): void {
  // v1-quirk: no read-only check here; every caller starts from a gesture
  // that read-only mode already blocks.
  // v1-quirk: no test that a and b still exist. Delete during a connect drag
  // lets this link to a deleted card; every later renderLinks then throws
  // (bugs.md bug 43).
  if (a === b || store.state.links.some((l) => sameEnds(l, a, b, am, bm))) return;
  const link: Link = { id: uid(), a, b, dir: 'forward' };
  if (as) link.as = as;
  if (bs) link.bs = bs;
  if (am) link.am = am;
  if (bm) link.bm = bm;
  store.state.links.push(link);
  renderLinks();
  scheduleSave();
}

/** Removes the link (no-op when view-only) and clears its hover and selection. */
export function deleteLink(id: string): void {
  if (!canEdit()) return;
  store.state.links = store.state.links.filter((l) => l.id !== id);
  if (store.hoverLink === id) store.hoverLink = null;
  // Compares the id only, whatever the selection's type, as v1 did.
  if (store.selected && store.selected.id === id) store.selected = null;
  renderLinks();
  scheduleSave();
}

/** Opens the label input over the link's midpoint, with its label selected. */
export function editLinkLabel(id: string): void {
  const { linkTools, labelInput } = els();
  const l = store.state.links.find((x) => x.id === id),
    g = store.linkEls.get(id);
  if (!l || !g || !canEdit()) return;
  store.labelEdit = id;
  // v1-quirk: sets the selection directly, not through setSelected, so a
  // multi-selection and the cards' .selected classes stay as they were (bug 15).
  store.hoverLink = null;
  store.selected = { type: 'link', id };
  refreshHighlights();
  linkTools.classList.remove('show');
  labelInput.value = l.label || '';
  // A link whose geometry threw while rendering has no geo; v1 failed here, after the steps above.
  if (!g.geo) throw new TypeError('Link ' + id + ' has no geometry');
  labelInput.style.left = g.geo.mid.x + 'px';
  labelInput.style.top = g.geo.mid.y + 'px';
  labelInput.hidden = false;
  labelInput.focus();
  labelInput.select();
}

/** Hides the label input (with `commit`, saves its text as the label and the board), then applies a parked remote update; no-op when no label is being edited. */
export function endLabelEdit(commit: boolean): void {
  if (!store.labelEdit) return;
  const { labelInput } = els();
  const editId = store.labelEdit;
  const l = store.state.links.find((x) => x.id === editId);
  store.labelEdit = null;
  labelInput.hidden = true;
  if (commit && l) {
    const v = labelInput.value.trim().slice(0, 60);
    if (v) l.label = v;
    else delete l.label;
    renderLinks();
    scheduleSave();
  }
  maybeApplyPending();
}

/** A new link's line, left standing where its drag ended in empty space. */
export interface LooseEnd {
  /** Where it ended, in board coordinates. */
  at: Point;
  /** Where on its card it starts, if there. */
  side: Side | null;
  pin: string | null;
  /** Draws the line again: its card may have moved. */
  redraw(): void;
  remove(): void;
}

/**
 * Drags a line out from `fromId` (at `fromSide`, or facing the pointer; or
 * from its pin `fromPin`) with the pointer captured on `capEl`. Dropped on
 * another card it calls `onDrop` with that card, the side nearest the pointer
 * and the pin under it; Escape or pointercancel abandons it. Dropped on empty
 * board space, the line is handed to `onEmpty`, if given, which must remove it.
 */
export function dragLine(
  e: PointerEvent,
  capEl: HTMLElement,
  fromId: string,
  fromSide: Side | null | undefined,
  onDrop: (target: string, side: Side, tpin: string | null) => void,
  fromPin?: string | null,
  onEmpty?: (line: LooseEnd) => void,
): void {
  e.preventDefault();
  e.stopPropagation();
  const { frontSvg } = els();
  const temp = svgEl('path', 'link-temp', frontSvg),
    dot = svgEl('circle', 'temp-dot', frontSvg);
  dot.setAttribute('r', '4');
  store.connecting = { from: fromId, target: null, side: null };
  document.body.classList.add('connecting');
  capEl.setPointerCapture(e.pointerId);
  const clearHot = (): void => {
    const t = connectingNow().target;
    const el = t && store.cardEls.get(t);
    if (el) {
      el.classList.remove('drop-target');
      el.querySelectorAll('.anchor.hot').forEach((a) => a.classList.remove('hot'));
    }
  };
  const startOf = (p: Point): Anchor => {
    const ra = rectOf(fromId),
      fr = fromPin ? pinRect(fromId, fromPin) : null;
    return fr ? pinAnchor(fr, p.x, p.y) : sidePoint(ra, fromSide || facing(ra, p.x, p.y));
  };
  const draw = (geo: Curve & { pb: Point }): void => {
    temp.setAttribute('d', geo.d);
    dot.setAttribute('cx', String(geo.pb.x));
    dot.setAttribute('cy', String(geo.pb.y));
  };
  const drawTo = (p: Point): void => draw({ ...curve(startOf(p), p, null), pb: p });
  let last: Point = { x: e.clientX, y: e.clientY };
  const track = (ev: PointerEvent): void => {
    last = { x: ev.clientX, y: ev.clientY };
    const p = toWorld(ev.clientX, ev.clientY);
    const hit = document.elementFromPoint(ev.clientX, ev.clientY);
    const tCard = hit && hit.closest ? hit.closest('.card') : null;
    // Cards are divs, so a card is always an HTMLElement.
    const tEl = tCard instanceof HTMLElement ? tCard : null;
    const tid = tEl && tEl.dataset.id !== fromId ? (tEl.dataset.id ?? null) : null;
    if (tid !== connectingNow().target) {
      clearHot();
      connectingNow().target = tid;
      if (tid) cardElOf(tid).classList.add('drop-target');
    }
    if (tid && hit && tEl) {
      const rb = rectOf(tid),
        side = nearestSide(rb, p.x, p.y);
      connectingNow().side = side;
      const pinHit = hit.closest('[data-pin]');
      // Pin markers and notes are HTML elements carrying data-pin.
      const tp =
        pinHit instanceof HTMLElement && tEl.contains(pinHit) ? (pinHit.dataset.pin ?? null) : null;
      const tr = tp ? pinRect(tid, tp) : null;
      connectingNow().pin = tr ? tp : null;
      cardElOf(tid)
        .querySelectorAll('.anchor')
        .forEach((a) =>
          a.classList.toggle('hot', !tr && a instanceof HTMLElement && a.dataset.side === side),
        );
      const pa = startOf(p);
      const pb = tr ? pinAnchor(tr, pa.x, pa.y) : sidePoint(rb, side);
      draw({ ...curve(pa, pb, pb), pb });
    } else {
      connectingNow().side = null;
      connectingNow().pin = null;
      drawTo(p);
    }
  };
  track(e);
  refreshHighlights();
  const end = (cancel: boolean, empty: Point | null = null): void => {
    capEl.removeEventListener('pointermove', track);
    capEl.removeEventListener('pointerup', up);
    capEl.removeEventListener('pointercancel', cancelFn);
    window.removeEventListener('keydown', esc, true);
    const c = connectingNow();
    const target = c.target,
      side = c.side,
      tpin = c.pin || null;
    clearHot();
    const remove = (): void => {
      temp.remove();
      dot.remove();
    };
    const loose = !cancel && !target && empty && onEmpty && cardById(fromId);
    if (!loose) remove();
    store.connecting = null;
    document.body.classList.remove('connecting');
    // v1-quirk: target may have been deleted during the drag (bug 43, see addLink).
    if (!cancel && target && side) onDrop(target, side, tpin);
    else refreshHighlights();
    if (loose)
      onEmpty({
        at: empty,
        side: fromSide ?? null,
        pin: fromPin ?? null,
        redraw: () => drawTo(empty),
        remove,
      });
    maybeApplyPending();
  };
  const up = (ev: PointerEvent): void => {
    // The release can come where no move was reported before it (bug 55). With
    // a card deleted mid-drag, track would throw and the drag never end.
    if ((ev.clientX !== last.x || ev.clientY !== last.y) && cardById(fromId)) track(ev);
    // Not over the bar or a panel, and not back on the card it came from.
    const hit = document.elementFromPoint(ev.clientX, ev.clientY);
    const empty = hit?.closest('#viewport') && !hit.closest('.card');
    end(false, empty ? toWorld(ev.clientX, ev.clientY) : null);
  };
  const cancelFn = (): void => end(true);
  const esc = (ev: KeyboardEvent): void => {
    if (ev.key === 'Escape') {
      ev.stopPropagation();
      try {
        capEl.releasePointerCapture(e.pointerId);
      } catch {
        // The capture may already be gone; v1 ignored the error.
      }
      end(true);
    }
  };
  capEl.addEventListener('pointermove', track);
  capEl.addEventListener('pointerup', up);
  capEl.addEventListener('pointercancel', cancelFn);
  window.addEventListener('keydown', esc, true);
}

/** Drags a new link out of a card's side anchor; dropped on another card, links the two; in empty space, searches for the card. */
export function startConnect(e: PointerEvent, fromId: string, anchorEl: HTMLElement): void {
  const raw = anchorEl.dataset.side;
  // Every .anchor carries one of the four sides (createCardEl's markup).
  const side = SIDES.find((s) => s === raw);
  dragLine(
    e,
    anchorEl,
    fromId,
    side,
    (target, targetSide, tpin) => addLink(fromId, target, side, targetSide, null, tpin),
    null,
    (line) => openForDrag(fromId, line),
  );
}
