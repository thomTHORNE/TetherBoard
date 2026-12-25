// Duplicating cards (docs/proposals/duplicate-and-copy-image.md section 1).
// Pure: no DOM, no state, the board is never changed.
import type { Board, Card, Link } from '../schema/types';

/** How far right and down of its original a copy lies. */
const OFFSET = 24;

export interface Duplicates {
  cards: Card[];
  links: Link[];
  /** Frame id to the copies that join it. */
  frames: Map<string, string[]>;
  /** The board's new `seq`. */
  seq: number;
}

/** Copies of the cards `ids`, in board order, and of the links between them. */
export function duplicateCards(
  board: Board,
  ids: Iterable<string>,
  newId: () => string,
): Duplicates {
  const wanted = new Set(ids);
  const copyOf = new Map<string, string>();
  const frames = new Map<string, string[]>();
  const cards: Card[] = [];
  let seq = Math.max(board.seq, ...board.cards.map((c) => c.num));
  for (const card of board.cards) {
    // clean() keeps repeated ids: the first is the card the app shows.
    if (!wanted.has(card.id) || copyOf.has(card.id)) continue;
    const id = newId();
    copyOf.set(card.id, id);
    // Cloned, then set in place, so the saved key order stays.
    const copy = structuredClone(card);
    copy.id = id;
    copy.x += OFFSET;
    copy.y += OFFSET;
    copy.num = ++seq;
    // The conversation is about the original; copied, it would wait for an answer twice.
    delete copy.comments;
    delete copy.commentsResolved;
    cards.push(copy);
    const frame = board.frames.find((f) => f.cards.includes(card.id));
    if (frame) frames.set(frame.id, [...(frames.get(frame.id) ?? []), id]);
  }
  const links: Link[] = [];
  for (const link of board.links) {
    const a = copyOf.get(link.a);
    const b = copyOf.get(link.b);
    // `am` and `bm` still fit: a copy's pins keep their ids, unique within a card.
    if (a && b) links.push({ ...link, id: newId(), a, b });
  }
  return { cards, links, frames, seq };
}
