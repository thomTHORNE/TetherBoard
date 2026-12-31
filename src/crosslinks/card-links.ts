// A card's links to cards on other boards, seen from that card
// (docs/proposals/links-between-sheets.md, round 5). Pure: no DOM, no state.
import type { CrosslinkDoc, CrosslinkEnd, CrosslinkEntry } from '../schema/types';

/** Which way a link points, seen from one of its cards. */
export type Way = 'out' | 'in' | 'both' | 'none';

export interface CardLink {
  id: string;
  way: Way;
  /** The card at the other end. */
  far: CrosslinkEnd;
  label?: string;
}

/** The key of a card in `linksByCard`. */
export const cardKey = (board: string, card: string): string => JSON.stringify([board, card]);

/** Every linked card's links, in the order of `links` (oldest first). */
export function linksByCard(links: Iterable<CrosslinkEntry>): Map<string, CardLink[]> {
  const out = new Map<string, CardLink[]>();
  const add = (near: CrosslinkEnd, far: CrosslinkEnd, l: CrosslinkEntry, way: Way): void => {
    const key = cardKey(near.board, near.card);
    const list = out.get(key) ?? [];
    list.push({ id: l.id, way, far, ...(l.label ? { label: l.label } : {}) });
    out.set(key, list);
  };
  for (const l of links) {
    const oneWay = l.dir === 'forward';
    add(l.a, l.b, l, oneWay ? 'out' : l.dir === 'both' ? 'both' : 'none');
    add(l.b, l.a, l, oneWay ? 'in' : l.dir === 'both' ? 'both' : 'none');
  }
  return out;
}

/** The way several links point together: their common one, else both. */
export function commonWay(links: readonly CardLink[]): Way {
  const ways = new Set(links.map((l) => l.way));
  const [first] = ways;
  return ways.size === 1 && first ? first : 'both';
}

/** The link pointing the other way; one without an arrow gets one, as for links inside a board. */
export const reversed = (l: CrosslinkDoc): CrosslinkDoc => ({
  ...l,
  a: l.b,
  b: l.a,
  dir: l.dir === 'none' ? 'forward' : l.dir,
});

/** The next arrow style: one-way, two-way, none. */
export const restyled = (l: CrosslinkDoc): CrosslinkDoc => ({
  ...l,
  dir: l.dir === 'forward' ? 'both' : l.dir === 'both' ? 'none' : 'forward',
});

/** The link with this label; a blank one takes it away. */
export function labelled(l: CrosslinkDoc, text: string): CrosslinkDoc {
  const label = text.trim().slice(0, 60);
  return label ? { ...l, label } : { a: l.a, b: l.b, dir: l.dir, createdAt: l.createdAt };
}
