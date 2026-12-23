// keepMarks (docs/proposals/contributed-cards.md section 4): a card marked in
// another copy of the board is marked in this one too.
import { describe, expect, it } from 'vitest';
import { keepMarks } from '../../../src/sync/contributed';
import { deepFreeze } from '../shared/common';

describe('keepMarks', () => {
  it('marks the cards that are marked in the other copy, and no others', () => {
    const cards = deepFreeze([{ id: 'a' }, { id: 'b', contributed: true }, { id: 'c' }]);
    const from = deepFreeze([
      { id: 'a', contributed: true },
      { id: 'c' },
      { id: 'gone', contributed: true },
    ]);
    expect(keepMarks(cards, from)).toEqual([
      { id: 'a', contributed: true },
      { id: 'b', contributed: true },
      { id: 'c' },
    ]);
  });

  it('returns the same list when there is nothing to mark', () => {
    const cards = [{ id: 'a', contributed: true }, { id: 'b' }];
    expect(keepMarks(cards, [{ id: 'a', contributed: true }, { id: 'b' }])).toBe(cards);
  });

  it('counts only true as a mark', () => {
    const cards = [{ id: 'a' }];
    expect(keepMarks(cards, [{ id: 'a', contributed: 'yes' }])).toBe(cards);
  });
});
