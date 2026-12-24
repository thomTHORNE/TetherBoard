// The "Open comments" filter (docs/proposals/card-comments.md section 2, workflow-map row 24C).
import { describe, expect, it } from 'vitest';
import { commentsOption, matchesFilter } from '../../../src/filter/filter';
import { search } from '../../../src/search/search';
import { card, mine } from '../comments/fixtures';

const KEY = 'is:comments';
const open = card('open', { comments: [mine('a', 1)] });
const done = card('done', { comments: [mine('b', 1)], commentsResolved: true });
const none = card('none');
const keys = (text: string, active: string[] = [], cards = [open, done, none]) =>
  commentsOption(cards, new Set(active), text).map((o) => [o.key, o.label, o.count]);

describe('the Open comments filter', () => {
  it('matches cards with a conversation that is not resolved', () => {
    const on = (c: typeof open) => matchesFilter(c, new Set([KEY]));
    expect([on(open), on(done), on(none)]).toEqual([true, false, false]);
    expect(matchesFilter(none, new Set([KEY, 'is:active']))).toBe(true);
  });

  it.each(['comments', 'Comm', ' is:comments ', 'is:', 'open', 'open comments'])(
    'is offered for "%s"',
    (text) => {
      expect(keys(text)).toEqual([[KEY, 'Open comments', 1]]);
    },
  );

  it.each(['', 'omments', 'commentsx', 'is:d'])('is not offered for "%s"', (text) => {
    expect(keys(text)).toEqual([]);
  });

  it('is not offered when it is on, or with nothing open', () => {
    expect(keys('comments', [KEY])).toEqual([]);
    expect(keys('comments', [], [done, none])).toEqual([]);
  });

  it('is a row in the search', () => {
    const board = { cards: [open, done], links: [], frames: [], seq: 2 };
    const groups = search({
      board: board as unknown as Parameters<typeof search>[0]['board'],
      boards: [],
      currentId: 'b1',
      keys: new Set(),
      actions: [],
      text: 'comments',
      all: new Set(),
    });
    expect(groups.flatMap((g) => g.hits.map((h) => [h.label, h.target]))).toContainEqual([
      'Open comments',
      KEY,
    ]);
  });
});
