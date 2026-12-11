// Card and frame status (docs/specs/status.md): pure helpers, no DOM.
import type { Card, Frame } from '../schema/types';

export type Status = 'focus' | 'active' | 'done' | 'dropped';

/** Menu order, which is also the order of the 1-4 keys. */
export const STATUSES: readonly Status[] = ['focus', 'active', 'done', 'dropped'];

const LABELS: Readonly<Record<Status, string>> = {
  focus: 'Focus',
  active: 'Active',
  done: 'Done',
  dropped: 'Dropped',
};

/**
 * A card's own status. A document written by someone else can hold done and a
 * status together; dropped beats done beats focus.
 */
export function cardStatus(card: { done: boolean; status?: unknown }): Status {
  if (card.status === 'dropped') return 'dropped';
  if (card.done) return 'done';
  return card.status === 'focus' ? 'focus' : 'active';
}

/** Makes the card have exactly this status; removes the key rather than storing undefined. */
export function setCardStatus(card: Card, s: Status): void {
  card.done = s === 'done';
  if (s === 'focus' || s === 'dropped') card.status = s;
  else delete card.status;
}

/** A frame is active unless a valid status is stored. */
export function frameStatus(fr: { status?: unknown }): Status {
  const s = fr.status;
  return s === 'focus' || s === 'done' || s === 'dropped' ? s : 'active';
}

export function setFrameStatus(fr: Frame, s: Status): void {
  if (s === 'active') delete fr.status;
  else fr.status = s;
}

export function statusLabel(s: Status): string {
  return LABELS[s];
}

/**
 * Ids of the cards that look dropped: dropped themselves, or in a dropped
 * frame (the first frame that lists them, as frameOfCard). Their own status is
 * not changed by the frame.
 */
export function droppedCardIds(cards: readonly Card[], frames: readonly Frame[]): Set<string> {
  const out = new Set<string>();
  cards.forEach((c) => {
    if (cardStatus(c) === 'dropped') out.add(c.id);
  });
  const seen = new Set<string>();
  frames.forEach((fr) =>
    fr.cards.forEach((id) => {
      if (seen.has(id)) return;
      seen.add(id);
      if (frameStatus(fr) === 'dropped') out.add(id);
    }),
  );
  return out;
}
