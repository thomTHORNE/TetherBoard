// The auto-arrange layout (v1's tidyBoard body) and its undo data. Measuring,
// the guards, writing into the board, the animation and the toast stay with
// the caller. The code follows v1 statement by statement: Map insertion order,
// sort comparators, iteration counts and rounding are all behaviour.
import type { Card, Link, Point, Side, Size } from '../schema/types';

export const GX = 110,
  GY = 40,
  GC = 120;

type TidyCard = Pick<Card, 'id' | 'x' | 'y'>;
type TidyLink = Pick<Link, 'id' | 'a' | 'b'>;
type LinkSides = { as: Side; bs: Side };

export interface TidyResult {
  target: Map<string, Point>;
  sides: Map<string, { as: Side; bs: Side }>;
}

/** layoutBoard's result with the sides per link (aligned with `links`; null = not touched). */
export interface TidyLayout {
  target: Map<string, Point>;
  linkSides: (LinkSides | null)[];
}

export interface TidySnapshot {
  pos: { id: string; x: number; y: number }[];
  links: Link[];
}

/**
 * The layout, with the sides per link. The caller (tidyBoard in
 * src/features/tidy/tidy-ui.ts) writes the sides into each link object, as v1
 * did: `sides` in layoutBoard is keyed by link id, which cannot tell apart two
 * links sharing one id.
 */
export function layoutLinks(
  cards: readonly TidyCard[],
  links: readonly TidyLink[],
  dims: ReadonlyMap<string, Size>,
): TidyLayout {
  // v1-quirk: v1's cardById finds the first card with an id; with duplicate
  // ids (clean() keeps them) the later cards' positions are never read.
  const cardById = (id: string): TidyCard => cards.find((c) => c.id === id) as TidyCard;
  // v1-quirk: a missing size throws (v1 measured every card first, so it never is).
  const dim = (id: string): Size => dims.get(id) as Size;

  const ids = cards.map((c) => c.id);
  const out = new Map(ids.map((i): [string, string[]] => [i, []])),
    inn = new Map(ids.map((i): [string, string[]] => [i, []]));
  // v1-quirk: a link to a missing card throws a TypeError here, before the
  // caller changes anything, so the board is not arranged.
  links.forEach((l) => {
    (out.get(l.a) as string[]).push(l.b);
    (inn.get(l.b) as string[]).push(l.a);
  });

  // Ties (equal x and y) keep card order; NaN differences fall through to y.
  const byPos = [...ids].sort(
    (p, q) => cardById(p).x - cardById(q).x || cardById(p).y - cardById(q).y,
  );
  const mark = new Map<string, number>(),
    dagOut = new Map(ids.map((i): [string, string[]] => [i, []])),
    dagIn = new Map(ids.map((i): [string, string[]] => [i, []])),
    post: string[] = [];
  // Depth-first from the sources (in position order), then from every card;
  // an edge back into the current path (a cycle) is left out of the DAG.
  const dfs = (n: string): void => {
    mark.set(n, 1);
    (out.get(n) as string[]).forEach((m) => {
      if (mark.get(m) === 1) return;
      (dagOut.get(n) as string[]).push(m);
      (dagIn.get(m) as string[]).push(n);
      if (!mark.get(m)) dfs(m);
    });
    mark.set(n, 2);
    post.push(n);
  };
  byPos
    .filter((id) => !(inn.get(id) as string[]).length)
    .concat(byPos)
    .forEach((n) => {
      if (!mark.get(n)) dfs(n);
    });
  const layer = new Map<string, number>();
  // A card without DAG parents gets Math.max(0) = 0.
  post
    .slice()
    .reverse()
    .forEach((n) =>
      layer.set(n, Math.max(0, ...(dagIn.get(n) as string[]).map((p) => (layer.get(p) || 0) + 1))),
    );

  const comp = new Map<string, number>(),
    comps: string[][] = [];
  byPos.forEach((id) => {
    if (comp.has(id)) return;
    const list: string[] = [],
      st = [id];
    comp.set(id, comps.length);
    while (st.length) {
      const n = st.pop() as string;
      list.push(n);
      (out.get(n) as string[]).concat(inn.get(n) as string[]).forEach((m) => {
        if (!comp.has(m)) {
          comp.set(m, comps.length);
          st.push(m);
        }
      });
    }
    comps.push(list);
  });
  const target = new Map<string, Point>(),
    colOf = new Map<string, number>(),
    centerY = new Map<string, number>();
  // The origin is over every card, duplicates included (not via cardById).
  const originX = Math.min(...cards.map((c) => c.x)),
    originY = Math.min(...cards.map((c) => c.y));
  let cursorY = originY;
  const mean = (a: number[]): number => a.reduce((s, x) => s + x, 0) / a.length;

  comps
    .filter((c) => c.length > 1)
    .forEach((list) => {
      const minL = Math.min(...list.map((id) => layer.get(id) as number));
      const maxL = Math.max(...list.map((id) => layer.get(id) as number));
      const cols = Array.from({ length: maxL - minL + 1 }, (): string[] => []);
      list.forEach((id) => (cols[(layer.get(id) as number) - minL] as string[]).push(id));
      cols.forEach((col) => col.sort((p, q) => cardById(p).y - cardById(q).y));
      const idx = new Map<string, number>();
      cols.forEach((col) => col.forEach((id, i) => idx.set(id, i)));
      const bary = (id: string, nbrs: string[]): number => {
        const v = nbrs.map((n) => idx.get(n)).filter((x): x is number => x !== undefined);
        return v.length ? mean(v) : (idx.get(id) as number);
      };
      for (let it = 0; it < 4; it++) {
        for (let c = 1; c < cols.length; c++) {
          const col = cols[c] as string[];
          col.sort((p, q) => bary(p, dagIn.get(p) as string[]) - bary(q, dagIn.get(q) as string[]));
          col.forEach((id, i) => idx.set(id, i));
        }
        for (let c = cols.length - 2; c >= 0; c--) {
          const col = cols[c] as string[];
          col.sort(
            (p, q) => bary(p, dagOut.get(p) as string[]) - bary(q, dagOut.get(q) as string[]),
          );
          col.forEach((id, i) => idx.set(id, i));
        }
      }
      const cy = new Map<string, number>();
      cols.forEach((col) => {
        let y = 0;
        col.forEach((id) => {
          const h = dim(id).h;
          cy.set(id, y + h / 2);
          y += h + GY;
        });
      });
      const place = (col: string[], desired: Map<string, number>): void => {
        let bottom = -Infinity;
        col.forEach((id) => {
          const h = dim(id).h;
          let c = desired.has(id) ? (desired.get(id) as number) : (cy.get(id) as number);
          if (c - h / 2 < bottom + GY) c = bottom + GY + h / 2;
          cy.set(id, c);
          bottom = c + h / 2;
        });
      };
      const down = (): void => {
        for (let c = 1; c < cols.length; c++) {
          const d = new Map<string, number>();
          (cols[c] as string[]).forEach((id) => {
            const ps = (dagIn.get(id) as string[]).filter((p) => cy.has(p));
            if (ps.length) d.set(id, mean(ps.map((p) => cy.get(p) as number)));
          });
          place(cols[c] as string[], d);
        }
      };
      const up = (): void => {
        for (let c = cols.length - 2; c >= 0; c--) {
          const d = new Map<string, number>();
          (cols[c] as string[]).forEach((id) => {
            const ss = (dagOut.get(id) as string[]).filter((s) => cy.has(s));
            if (ss.length) d.set(id, mean(ss.map((s) => cy.get(s) as number)));
          });
          place(cols[c] as string[], d);
        }
      };
      for (let it = 0; it < 6; it++) {
        down();
        up();
      }
      down();
      let top = Infinity,
        bottom = -Infinity;
      list.forEach((id) => {
        top = Math.min(top, (cy.get(id) as number) - dim(id).h / 2);
        bottom = Math.max(bottom, (cy.get(id) as number) + dim(id).h / 2);
      });
      let x = originX;
      cols.forEach((col, ci) => {
        const w = Math.max(...col.map((id) => dim(id).w));
        col.forEach((id) => {
          // v1-quirk: Math.round keeps -0 (e.g. Math.round(-0.4)) in the target.
          target.set(id, {
            x: Math.round(x),
            y: Math.round(cursorY + (cy.get(id) as number) - dim(id).h / 2 - top),
          });
          colOf.set(id, ci);
          centerY.set(id, cy.get(id) as number);
        });
        x += w + GX;
      });
      cursorY += bottom - top + GC;
    });

  const loose = comps.filter((c) => c.length === 1).map((c) => c[0] as string);
  if (loose.length) {
    const perRow = Math.max(1, Math.min(5, Math.ceil(Math.sqrt(loose.length))));
    for (let r = 0; r * perRow < loose.length; r++) {
      const row = loose.slice(r * perRow, r * perRow + perRow);
      let x = originX;
      row.forEach((id) => {
        target.set(id, { x: Math.round(x), y: Math.round(cursorY) });
        x += dim(id).w + GX;
      });
      cursorY += Math.max(...row.map((id) => dim(id).h)) + GY;
    }
  }

  // Only links inside an arranged group get sides: column order first, then
  // centre y within a column (`<=`, so a self-link goes bottom to top).
  const linkSides = links.map((l): LinkSides | null => {
    if (!colOf.has(l.a) || !colOf.has(l.b) || comp.get(l.a) !== comp.get(l.b)) return null;
    const ca = colOf.get(l.a) as number,
      cb = colOf.get(l.b) as number;
    if (ca < cb) return { as: 'right', bs: 'left' };
    else if (ca > cb) return { as: 'left', bs: 'right' };
    else if ((centerY.get(l.a) as number) <= (centerY.get(l.b) as number))
      return { as: 'bottom', bs: 'top' };
    else return { as: 'top', bs: 'bottom' };
  });
  return { target, linkSides };
}

/** The layout v1's tidyBoard computes: card targets and the sides of the links it re-sides. */
export function layoutBoard(
  cards: readonly TidyCard[],
  links: readonly TidyLink[],
  dims: ReadonlyMap<string, Size>,
): TidyResult {
  const { target, linkSides } = layoutLinks(cards, links, dims);
  const sides = new Map<string, LinkSides>();
  // Links sharing an id: the first one's place, the last one's sides.
  links.forEach((l, i) => {
    const s = linkSides[i];
    if (s) sides.set(l.id, s);
  });
  return { target, sides };
}

/** v1's `tidyUndo`: positions in card order and shallow link copies. */
export function tidySnapshot(cards: readonly Card[], links: readonly Link[]): TidySnapshot {
  return {
    pos: cards.map((c) => ({ id: c.id, x: c.x, y: c.y })),
    links: links.map((l) => ({ ...l })),
  };
}

/**
 * v1's undoTidy core: the positions to animate back to and the snapshot's
 * links to keep. `links` are the current links, read only for their ids.
 */
export function restoreTidy(
  snap: TidySnapshot,
  links: readonly Link[],
  hasCard: (id: string) => boolean,
): { target: Map<string, Point>; links: Link[] } {
  const target = new Map(snap.pos.map((p): [string, Point] => [p.id, { x: p.x, y: p.y }]));
  const keep = new Set(links.map((l) => l.id));
  // v1-quirk (modules.md section 8, bug 2): only snapshot links whose id still
  // exists come back, so links made after the tidy are dropped, edits to kept
  // links are reverted, and after switching boards every link goes.
  return {
    target,
    links: snap.links.filter((l) => keep.has(l.id) && hasCard(l.a) && hasCard(l.b)),
  };
}

/** The animation's ease, written as v1 writes it (Math.pow, not t * t * t: the results differ). */
export function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}
