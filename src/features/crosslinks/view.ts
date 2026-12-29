// What the pin, the preview, the panel and "Back to" say about a link to
// another board: the card at its other end as it is now, and its board's name.
import { cardKey, linksByCard } from '../../crosslinks/card-links';
import type { CardLink, Way } from '../../crosslinks/card-links';
import type { Card, CrosslinkEnd, CrosslinkEntry } from '../../schema/types';
import { canCrosslink, canEdit, groupOf, store } from '../../store/store';
import { storedCards } from '../../store/stored-cards';

export const WAY_ICON: Readonly<Record<Way, string>> = {
  out: 'M2 7h10M9 4l3 3-3 3',
  in: 'M12 7H2M5.5 3.5L2 7l3.5 3.5',
  both: 'M2 7h10M9.5 4.5L12 7 9.5 9.5M4.5 4.5L2 7l2.5 2.5',
  none: 'M2 7h10',
};

/** A link's other end as it shows. */
export interface FarCard {
  num: number;
  title: string;
  board: string;
  card: Card | undefined;
  /** Deleted for sure: not only missing from a board list that is still loading. */
  gone: boolean;
}

// The links by card, made once for each list the store holds.
let index = new Map<string, CardLink[]>();
let from: ReadonlyMap<string, CrosslinkEntry> | null = null;

/** The links of a card on the open board to other boards, oldest first; none while they can't be read. */
export function linksOf(cardId: string): readonly CardLink[] {
  if (!store.crosslinksReady || !store.currentId) return [];
  if (from !== store.crosslinks) index = linksByCard((from = store.crosslinks).values());
  return index.get(cardKey(store.currentId, cardId)) ?? [];
}

/** A board's name; a sheet's after the name of its board. */
export function boardLabel(id: string): string {
  const g = groupOf(id);
  const sheet = g?.sheets.find((s) => s.id === id);
  if (g && sheet) return g.name + ' / ' + sheet.name;
  if (id === store.currentId) return store.meta.name;
  return store.boards.get(id)?.name ?? 'Deleted board';
}

export const titleOf = (title: string): string => title.trim() || 'Untitled card';

export function farCard({ board, card: id, num, title }: CrosslinkEnd): FarCard {
  const card = storedCards(board).find((c) => c.id === id);
  return {
    num: card?.num ?? num,
    title: titleOf(card?.title ?? title),
    // A board that hasn't arrived isn't a deleted one.
    board: store.boards.has(board) || store.boardsConfirmed ? boardLabel(board) : 'Another board',
    card,
    gone: !card && store.boardsConfirmed,
  };
}

/** Whether links can be made or changed from the open board. */
export const canLink = (): boolean => canEdit() && canCrosslink();
