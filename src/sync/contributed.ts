// The `contributed` mark across copies of a board (docs/proposals/contributed-cards.md
// section 4). Pure: no DOM, no state, inputs are never mutated.

type Markable = { readonly id?: unknown; readonly contributed?: unknown };

/**
 * `cards` with the mark on every card that is marked in `from`; the same list
 * when there is nothing to add. A contributed card never becomes the user's,
 * so a copy that lost the mark (an agent rebuilt the board without it, or an
 * older build saved it) must not take it away.
 */
export function keepMarks<T extends Markable>(cards: T[], from: readonly Markable[]): T[] {
  const marked = new Set(from.filter((c) => c.contributed === true).map((c) => c.id));
  const lost = (c: T): boolean => c.contributed !== true && marked.has(c.id);
  return cards.some(lost) ? cards.map((c) => (lost(c) ? { ...c, contributed: true } : c)) : cards;
}
