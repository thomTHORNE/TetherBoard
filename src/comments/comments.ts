// Card comments (docs/specs/comments.md section 2): pure helpers, no DOM, no
// state. Those that change a card mutate it, but never a comment or its list in
// place: a copy of the cards taken earlier keeps what it had.
import { COMMENT_MAX } from '../schema/constants';
import { BOARDS_COLLECTION } from '../schema/keys';
import type { Board, Card, Comment } from '../schema/types';

const lastOf = (card: Card): Comment | undefined => card.comments?.[card.comments.length - 1];

export function addComment(
  card: Card,
  c: { id: string; by: Comment['by']; text: string },
  now: number,
): boolean {
  const text = c.text.slice(0, COMMENT_MAX);
  if (!text.trim() || card.comments?.some((k) => k.id === c.id)) return false;
  // Never before the last one, so the list stays in the order of `at`.
  const last = lastOf(card);
  const at = last ? Math.max(now, last.at) : now;
  card.comments = [...(card.comments ?? []), { id: c.id, by: c.by, at, text }];
  delete card.commentsResolved;
  return true;
}

export function editComment(card: Card, id: string, text: string): boolean {
  const next = text.slice(0, COMMENT_MAX);
  const old = card.comments?.find((k) => k.id === id);
  if (!next.trim() || !old || old.text === next) return false;
  card.comments = card.comments?.map((k) => (k === old ? { ...k, text: next } : k));
  return true;
}

export function deleteComment(card: Card, id: string): boolean {
  if (!card.comments?.some((k) => k.id === id)) return false;
  const rest = card.comments.filter((k) => k.id !== id);
  if (rest.length) card.comments = rest;
  else {
    delete card.comments;
    delete card.commentsResolved;
  }
  return true;
}

export function resolveComments(card: Card): boolean {
  if (!card.comments?.length || card.commentsResolved) return false;
  card.commentsResolved = true;
  return true;
}

export function reopenComments(card: Card): boolean {
  if (!card.commentsResolved) return false;
  delete card.commentsResolved;
  return true;
}

/** Whether the Author spoke last in a conversation that is still open. */
export function isWaiting(card: Card): boolean {
  return !card.commentsResolved && lastOf(card)?.by === 'author';
}

/** Cards with an unresolved conversation, the latest one first. */
export function openConversations(cards: readonly Card[]): Card[] {
  return cards
    .filter((c) => c.comments?.length && !c.commentsResolved)
    .sort((a, b) => (lastOf(b)?.at ?? 0) - (lastOf(a)?.at ?? 0));
}

/** Comment id to textHash of the text seen. */
export type Seen = Record<string, string>;

/** FNV-1a: only has to notice that a text changed. */
export function textHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(36);
}

const theirs = (card: Card): Comment[] =>
  (card.comments ?? []).filter((c) => c.by === 'contributor');

export function newComments(card: Card, seen: Seen): Comment[] {
  // hasOwn: an id such as `constructor` must not read an inherited member.
  return theirs(card).filter((c) => !Object.hasOwn(seen, c.id) || seen[c.id] !== textHash(c.text));
}

export function seenOf(card: Card): Seen {
  // fromEntries defines own keys, `__proto__` included.
  return Object.fromEntries(theirs(card).map((c) => [c.id, textHash(c.text)]));
}

export function agentMessage(
  board: { id: string; name: string },
  card: Pick<Card, 'num' | 'title'>,
): string {
  const title = card.title.trim() ? ` "${card.title}"` : '';
  return (
    `On my TetherBoard board "${board.name}" (${BOARDS_COLLECTION}/${board.id}), ` +
    `read the comments on card #${card.num}${title} and reply there as a comment. ` +
    "Don't change the card itself."
  );
}

export interface LostComments {
  card: string;
  comments: Comment[];
  resolved: boolean;
}

// The first card of each id: clean() keeps duplicates.
const firstById = (cards: readonly Card[]): Map<string, Card> => {
  const out = new Map<string, Card>();
  cards.forEach((c) => out.has(c.id) || out.set(c.id, c));
  return out;
};

/** The comments gone from cards that are still there; a deleted card is left to undo. */
export function lostComments(before: readonly Card[], after: readonly Card[]): LostComments[] {
  const now = firstById(after);
  const out: LostComments[] = [];
  firstById(before).forEach((old, id) => {
    const card = now.get(id);
    if (!card) return;
    const kept = new Set(card.comments?.map((c) => c.id));
    const comments = (old.comments ?? []).filter((c) => !kept.has(c.id));
    if (comments.length) out.push({ card: id, comments, resolved: old.commentsResolved === true });
  });
  return out;
}

export function restoreComments(cards: readonly Card[], lost: readonly LostComments[]): boolean {
  const byId = firstById(cards);
  let changed = false;
  lost.forEach((l) => {
    const card = byId.get(l.card);
    if (!card) return;
    const present = card.comments ?? [];
    const ids = new Set(present.map((c) => c.id));
    const back = l.comments.filter((c) => !ids.has(c.id));
    if (!back.length) return;
    card.comments = [...present, ...back].sort((a, b) => a.at - b.at);
    // A card that kept comments has its own say on whether it is resolved.
    if (!present.length && l.resolved) card.commentsResolved = true;
    changed = true;
  });
  return changed;
}

function bare(card: Card): Card {
  const copy = { ...card };
  delete copy.comments;
  delete copy.commentsResolved;
  return copy;
}

export function withoutComments(board: Board): Board {
  return { ...board, cards: board.cards.map(bare) };
}

/** `board` with the comments `current` has for every card that is in both. */
export function keepComments(board: Board, current: readonly Card[]): Board {
  // clean() keeps duplicate ids: the first goes with the first, the second with the second.
  const now = new Map<string, Card[]>();
  current.forEach((c) => now.set(c.id, [...(now.get(c.id) ?? []), c]));
  return {
    ...board,
    cards: board.cards.map((c) => {
      const card = now.get(c.id)?.shift();
      if (!card) return c;
      const out = bare(c);
      if (card.comments) out.comments = card.comments;
      if (card.commentsResolved) out.commentsResolved = true;
      return out;
    }),
  };
}
