// Which Contributor comments this viewer has seen, per browser
// (docs/proposals/card-comments.md section 4). The text kept is
// src/comments/seen-store.ts's; this reads and writes it.
import { newComments, seenOf } from '../../comments/comments';
import type { Seen } from '../../comments/comments';
import { parseSeen, seenText } from '../../comments/seen-store';
import { SEEN_KEY } from '../../schema/keys';
import type { Card, Comment } from '../../schema/types';
import { store } from '../../store/store';
import { lsGet, lsRemove, lsSet } from '../../util/storage';

// Private feature state: the open board's, read once per board.
let board: string | null = null;
let seen = new Map<string, Seen>();

function load(): Map<string, Seen> {
  if (board !== store.currentId) {
    board = store.currentId;
    seen = board ? parseSeen(lsGet(SEEN_KEY + board)) : new Map();
  }
  return seen;
}

/** The card's comments this viewer hasn't seen. */
export function unseen(card: Card): Comment[] {
  return card.comments ? newComments(card, load().get(card.id) ?? {}) : [];
}

/** Remembers the card's comments as seen. */
export function markSeen(card: Card): void {
  if (!unseen(card).length || !board) return;
  // Read again: another tab of this browser may have written since.
  seen = parseSeen(lsGet(SEEN_KEY + board));
  // Also kept here, so a browser that stores nothing still shows them as seen.
  seen.set(card.id, seenOf(card));
  lsSet(SEEN_KEY + board, seenText(seen, new Set(store.state.cards.map((c) => c.id))));
}

/** Forgets a deleted board's. */
export function forgetSeen(boardId: string): void {
  lsRemove(SEEN_KEY + boardId);
}
