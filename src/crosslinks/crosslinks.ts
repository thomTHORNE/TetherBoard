// Links between cards of two boards (docs/proposals/links-between-sheets.md
// section 6). Pure: no DOM, no state.
import { cleanCrosslink } from '../schema/crosslink';
import type { Card, CrosslinkDoc, CrosslinkEnd, CrosslinkEntry } from '../schema/types';

/** The stored links that are usable, by id, oldest first. */
export function crosslinksFrom(
  docs: Iterable<readonly [id: string, data: unknown]>,
): Map<string, CrosslinkEntry> {
  const list: CrosslinkEntry[] = [];
  for (const [id, data] of docs) {
    const doc = cleanCrosslink(data);
    if (doc) list.push({ id, ...doc });
  }
  list.sort((x, y) => x.createdAt - y.createdAt || (x.id < y.id ? -1 : 1));
  return new Map(list.map((l) => [l.id, l]));
}

/** The link with the current number and title of each card; a card that is gone keeps its last known ones. */
export function withCurrentCards(
  link: CrosslinkDoc,
  cardOf: (board: string, card: string) => Pick<Card, 'num' | 'title'> | undefined,
): CrosslinkDoc {
  const now = (end: CrosslinkEnd): CrosslinkEnd => {
    const card = cardOf(end.board, end.card);
    return card ? { ...end, num: card.num, title: card.title } : end;
  };
  return { ...link, a: now(link.a), b: now(link.b) };
}

/** Ids of the links whose two cards are both gone: no board shows them. */
export function orphans(
  links: ReadonlyMap<string, CrosslinkEntry>,
  hasCard: (board: string, card: string) => boolean,
): string[] {
  return [...links.values()]
    .filter((l) => !hasCard(l.a.board, l.a.card) && !hasCard(l.b.board, l.b.card))
    .map((l) => l.id);
}

/** Equal for links that say the same: the same cards, direction and label. */
export function linkKey(l: CrosslinkDoc): string {
  return JSON.stringify([l.a.board, l.a.card, l.b.board, l.b.card, l.dir, l.label ?? '']);
}
