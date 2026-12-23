// Card and frame status (docs/specs/status.md): pure helpers, no DOM.
import type { Card, Frame, Link } from '../schema/types';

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

/** The cards whose own status is Focus (the set `is:focus` matches), by number. */
export function focusCards(cards: readonly Card[]): Card[] {
  return cards.filter((c) => cardStatus(c) === 'focus').sort((a, b) => a.num - b.num);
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

/** What the viewer looks through: everything, what is still current, or what is in focus. */
export type Lens = 'all' | 'current' | 'focus';

export const LENSES: readonly Lens[] = ['all', 'current', 'focus'];

/** A stored lens; anything unknown is All. */
export function parseLens(raw: string | null): Lens {
  return LENSES.find((l) => l === raw) ?? 'all';
}

export interface LensFaded {
  cards: Set<string>;
  frames: Set<string>;
  /** Focus lens, but nothing is in focus: nothing fades, and the viewer is told why. */
  noFocus: boolean;
}

/**
 * The cards and frames a lens fades. Current: Done and Dropped cards, and
 * Done and Dropped frames with their cards. Focus: everything except Focus
 * cards, the cards of Focus frames, their direct neighbours, and the frames
 * holding any of those. A card belongs to the first frame that lists it.
 */
export function lensFaded(
  lens: Lens,
  cards: readonly Card[],
  frames: readonly Frame[],
  links: readonly Link[],
): LensFaded {
  const out: LensFaded = { cards: new Set(), frames: new Set(), noFocus: false };
  if (lens === 'all') return out;
  const frameOf = new Map<string, Frame>();
  frames.forEach((fr) => fr.cards.forEach((id) => frameOf.has(id) || frameOf.set(id, fr)));
  const past = (s: Status): boolean => s === 'done' || s === 'dropped';
  if (lens === 'current') {
    frames.forEach((fr) => past(frameStatus(fr)) && out.frames.add(fr.id));
    cards.forEach((c) => {
      const fr = frameOf.get(c.id);
      if (past(cardStatus(c)) || (fr && past(frameStatus(fr)))) out.cards.add(c.id);
    });
    return out;
  }
  const seed = new Set<string>();
  cards.forEach((c) => {
    const fr = frameOf.get(c.id);
    if (cardStatus(c) === 'focus' || (fr && frameStatus(fr) === 'focus')) seed.add(c.id);
  });
  if (!seed.size && !frames.some((fr) => frameStatus(fr) === 'focus')) {
    out.noFocus = true;
    return out;
  }
  const bright = new Set(seed);
  links.forEach((l) => {
    if (seed.has(l.a)) bright.add(l.b);
    if (seed.has(l.b)) bright.add(l.a);
  });
  cards.forEach((c) => bright.has(c.id) || out.cards.add(c.id));
  frames.forEach((fr) => {
    if (frameStatus(fr) !== 'focus' && !fr.cards.some((id) => bright.has(id)))
      out.frames.add(fr.id);
  });
  return out;
}
