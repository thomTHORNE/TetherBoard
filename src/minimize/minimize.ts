// Minimized frames: the rules, without the DOM (docs/architecture/modules.md
// section 3.9). Which frames are minimized is the viewer's own choice, kept in
// this browser and never in the board: these functions read the board and
// that choice, and change neither.
import type { Card, Frame, Link } from '../schema/types';
import { frameStatus } from '../status/status';

/** How a minimized frame is drawn: a summary tile, or a one-line chip. */
export type TileStyle = 'summary' | 'chip';

/** What this browser remembers for one board. */
export interface MinimizedRecord {
  /** Minimized frames, in the order they were minimized. */
  min: string[];
  /** Frames whose style is the chip, minimized or not; the rest use the summary. */
  chip: string[];
  /** Frames this viewer chose the summary for, so a Done or Dropped frame can still show one. */
  sum: string[];
}

/** What is stored: `sum` is left out when empty. */
export type StoredMinimized = Omit<MinimizedRecord, 'sum'> & { sum?: string[] };

/** Reads a stored record; anything unreadable counts as nothing minimized. */
export function parseMinimized(raw: string | null): MinimizedRecord {
  let v: unknown = null;
  try {
    v = JSON.parse(raw || 'null');
  } catch {
    // An unreadable record counts as none.
  }
  const ids = (x: unknown): string[] =>
    Array.isArray(x) ? [...new Set(x.filter((s): s is string => typeof s === 'string'))] : [];
  if (typeof v !== 'object' || v === null) return { min: [], chip: [], sum: [] };
  return {
    min: ids((v as Record<string, unknown>).min),
    chip: ids((v as Record<string, unknown>).chip),
    sum: ids((v as Record<string, unknown>).sum),
  };
}

/** The record to store, keeping only frames the board still has; null when there is nothing to remember. */
export function minimizedRecord(
  min: Iterable<string>,
  chip: Iterable<string>,
  frames: readonly Frame[],
  sum: Iterable<string> = [],
): StoredMinimized | null {
  const has = new Set(frames.map((f) => f.id));
  const kept = [...sum].filter((id) => has.has(id));
  const rec: StoredMinimized = {
    min: [...min].filter((id) => has.has(id)),
    chip: [...chip].filter((id) => has.has(id)),
    // Left out when empty, so records without it keep their shape.
    ...(kept.length ? { sum: kept } : {}),
  };
  return rec.min.length || rec.chip.length || kept.length ? rec : null;
}

/**
 * The style a minimized frame is drawn in: this viewer's explicit choice, else
 * a chip for a Done or Dropped frame and a summary for the rest.
 */
export function tileStyleOf(
  fr: Frame,
  chip: ReadonlySet<string>,
  sum: ReadonlySet<string>,
): TileStyle {
  if (chip.has(fr.id)) return 'chip';
  if (sum.has(fr.id)) return 'summary';
  const s = frameStatus(fr);
  return s === 'done' || s === 'dropped' ? 'chip' : 'summary';
}

/** One colour of a tile's type bar: cards with this first type tag. */
export interface TypeShare {
  label: string;
  color: string;
  n: number;
}

/** What a summary tile says about its frame's cards. */
export interface TileSummary {
  count: number;
  done: number;
  /** By first type tag, most cards first; cards without a type are left out. */
  types: TypeShare[];
}

/** Counts a frame's cards (ids with no card are skipped). */
export function tileSummary(fr: Frame, cardOf: (id: string) => Card | undefined): TileSummary {
  const cards = fr.cards.map(cardOf).filter((c): c is Card => !!c);
  const types = new Map<string, TypeShare>();
  cards.forEach((c) => {
    const t = c.tags.find((x) => x.prop === 'type');
    if (!t) return;
    const key = t.label.trim().toLowerCase();
    const share = types.get(key);
    if (share) share.n++;
    else types.set(key, { label: t.label.trim(), color: t.color, n: 1 });
  });
  return {
    count: cards.length,
    done: cards.filter((c) => c.done).length,
    // Stable: equal counts keep the order the types first appear in.
    types: [...types.values()].sort((p, q) => q.n - p.n),
  };
}

/**
 * The line a tile shows for its filter matches: as many names as `fits`
 * accepts, then "+N more". The first name stays even when it doesn't fit, so
 * the line is cut short rather than left saying only a number.
 */
export function fitNames(names: readonly string[], fits: (text: string) => boolean): string {
  const line = (k: number) =>
    names.slice(0, k).join(' · ') + (k < names.length ? ' · +' + (names.length - k) + ' more' : '');
  for (let k = names.length; k > 1; k--) if (fits(line(k))) return line(k);
  return names.length ? line(1) : '';
}

/** How a link is drawn while frames are minimized. */
export interface Route {
  /** Both ends are in the same minimized frame: the link is not drawn. */
  hidden: boolean;
  /** The frame whose tile stands in for end a (or b), or null when the end's card shows. */
  aTile: string | null;
  bTile: string | null;
  /** Links merged into one line: the first of them is drawn with this count, the others are hidden. */
  count: number;
  /** The link drawn for this one's merged line (its own id when it is drawn). */
  drawnAs: string;
  /** Merged links point different ways: the drawn line shows no arrowheads. */
  mixed: boolean;
}

/**
 * Routes every link: an end in a minimized frame moves to that frame's tile;
 * links whose ends then join the same two things merge into one line, drawn
 * as the first of them. `tileOf` gives the minimized frame holding a card.
 */
export function routeLinks(
  links: readonly Link[],
  tileOf: (cardId: string) => string | null,
): Map<string, Route> {
  const routes = new Map<string, Route>();
  const first = new Map<string, Route>();
  const ways = new Map<Route, string>();
  links.forEach((l) => {
    const aTile = tileOf(l.a),
      bTile = tileOf(l.b);
    const route: Route = { hidden: false, aTile, bTile, count: 1, drawnAs: l.id, mixed: false };
    routes.set(l.id, route);
    if (!aTile && !bTile) return;
    if (aTile && aTile === bTile) {
      route.hidden = true;
      return;
    }
    const ea = aTile ? 'f:' + aTile : 'c:' + l.a,
      eb = bTile ? 'f:' + bTile : 'c:' + l.b;
    // Either direction joins the same two things.
    const key = ea < eb ? ea + '\n' + eb : eb + '\n' + ea;
    // Which way the link points, read from the key's first end.
    const way = l.dir === 'forward' ? (ea < eb ? 'out' : 'in') : l.dir;
    const lead = first.get(key);
    if (!lead) {
      first.set(key, route);
      ways.set(route, way);
      return;
    }
    lead.count++;
    if (ways.get(lead) !== way) lead.mixed = true;
    route.hidden = true;
    route.drawnAs = lead.drawnAs;
  });
  return routes;
}
