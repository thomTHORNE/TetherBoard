import type { Link } from '../schema/types';

/**
 * The ids of every link on a path into or out of `start`: a forward walk
 * (descendants), then a backward walk (ancestors), each breadth-first.
 * `both`/`none` links are walked either way. The Set's insertion order is
 * observable to callers that iterate it.
 */
export function lineageLinks(links: readonly Link[], start: string): Set<string> {
  const found = new Set<string>();
  const walk = (forward: boolean): void => {
    const seen = new Set([start]),
      queue = [start];
    while (queue.length) {
      const cur = queue.shift();
      // v1-quirk: `forEach` (not for...of) skips the holes of a sparse array,
      // and a null or undefined entry throws a TypeError on `l.dir`.
      links.forEach((l) => {
        // v1-quirk: any dir other than 'both' or 'none' (missing, unknown,
        // wrong case) is one-way, like 'forward'.
        const loose = l.dir === 'both' || l.dir === 'none';
        let next: string | null = null;
        if ((forward || loose) && l.a === cur) next = l.b;
        else if ((!forward || loose) && l.b === cur) next = l.a;
        // v1-quirk: only null means "no next card". A missing end gives
        // undefined, so the link is found and the walk goes on from undefined,
        // to links with that end missing too; a null end is never followed.
        if (next === null) return;
        found.add(l.id);
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      });
    }
  };
  walk(true);
  walk(false);
  return found;
}

/** A link as one of its cards sees it: the card at the other end. */
export interface Neighbour {
  link: Link;
  card: string;
}

/**
 * The links touching card `id`, in the board's order: leading out of it, into
 * it, and those without one direction (`both`, `none`). Any other dir is one-way.
 */
export function neighbours(
  links: readonly Link[],
  id: string,
): { out: Neighbour[]; in: Neighbour[]; loose: Neighbour[] } {
  const found = { out: [] as Neighbour[], in: [] as Neighbour[], loose: [] as Neighbour[] };
  links.forEach((link) => {
    if (link.a !== id && link.b !== id) return;
    const out = link.a === id;
    const to =
      link.dir === 'both' || link.dir === 'none' ? found.loose : out ? found.out : found.in;
    to.push({ link, card: out ? link.b : link.a });
  });
  return found;
}

/** Whether `l` joins the same two ends (cards and pins) in either direction. */
export function sameEnds(
  l: Link,
  a: string,
  b: string,
  am?: string | null,
  bm?: string | null,
): boolean {
  // v1-quirk: `(x || null)` folds every falsy pin id ('', undefined, 0, false,
  // NaN) into "no pin"; truthy ones compare strictly.
  return (
    (l.a === a &&
      l.b === b &&
      (l.am || null) === (am || null) &&
      (l.bm || null) === (bm || null)) ||
    (l.a === b && l.b === a && (l.am || null) === (bm || null) && (l.bm || null) === (am || null))
  );
}
