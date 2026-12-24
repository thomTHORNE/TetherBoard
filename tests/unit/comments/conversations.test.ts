// isWaiting, openConversations and agentMessage (docs/specs/comments.md section 2).
import { describe, expect, it } from 'vitest';
import { agentMessage, isWaiting, openConversations } from '../../../src/comments/comments';
import { deepFreeze } from '../shared/common';
import { card, comment, mine } from './fixtures';

describe('isWaiting', () => {
  it('is true when the last comment is by the Author', () => {
    expect(isWaiting(card('c1', { comments: [mine('a', 1)] }))).toBe(true);
    expect(isWaiting(card('c1', { comments: [comment('a', 1), mine('b', 2)] }))).toBe(true);
  });

  it('is false without comments', () => {
    expect(isWaiting(card('c1'))).toBe(false);
  });

  it('is false when the Contributor spoke last', () => {
    expect(isWaiting(card('c1', { comments: [mine('a', 1), comment('b', 2)] }))).toBe(false);
  });

  it('is false when resolved', () => {
    expect(isWaiting(card('c1', { comments: [mine('a', 1)], commentsResolved: true }))).toBe(false);
  });

  it('goes by the order of the list, not by at', () => {
    expect(isWaiting(card('c1', { comments: [comment('a', 9), mine('b', 1)] }))).toBe(true);
  });
});

describe('openConversations', () => {
  const ids = (cards: Parameters<typeof openConversations>[0]): string[] =>
    openConversations(cards).map((c) => c.id);

  it('takes the cards with comments that are not resolved, latest last comment first', () => {
    const cards = deepFreeze([
      card('old', { comments: [mine('a', 100)] }),
      card('none'),
      card('new', { comments: [comment('a', 50), comment('b', 300)] }),
      card('done', { comments: [mine('a', 900)], commentsResolved: true }),
      card('mid', { comments: [mine('a', 200)] }),
    ]);
    expect(ids(cards)).toEqual(['new', 'mid', 'old']);
  });

  it('goes by the last comment in the list, not the latest one', () => {
    const cards = deepFreeze([
      card('a', { comments: [comment('x', 900), comment('y', 100)] }),
      card('b', { comments: [comment('x', 500)] }),
    ]);
    expect(ids(cards)).toEqual(['b', 'a']);
  });

  it('keeps the order given on ties', () => {
    const cards = deepFreeze(
      ['q', 'b', 'z'].map((id) => card(id, { comments: [comment('k', 7)] })),
    );
    expect(ids(cards)).toEqual(['q', 'b', 'z']);
  });

  it('is empty when there is nothing open', () => {
    expect(openConversations([])).toEqual([]);
    expect(openConversations([card('a')])).toEqual([]);
  });
});

describe('agentMessage', () => {
  const board = { id: 'wk9b3d1e03', name: 'Pricing' };

  it('names the board, its path, the card number and title', () => {
    expect(agentMessage(board, { num: 14, title: 'Free trial length' })).toBe(
      'On my TetherBoard board "Pricing" (boards/wk9b3d1e03), read the comments on card #14 ' +
        '"Free trial length" and reply there as a comment. Don\'t change the card itself.',
    );
  });

  it.each(['', '   '])('leaves the title and its quotes out when it is %j', (title) => {
    expect(agentMessage(board, { num: 4, title })).toBe(
      'On my TetherBoard board "Pricing" (boards/wk9b3d1e03), read the comments on card #4 ' +
        "and reply there as a comment. Don't change the card itself.",
    );
  });

  it('puts the name and title in literally', () => {
    const name = 'A "B" $& {title}';
    const title = '<b>$1</b> {name} "x"';
    expect(agentMessage({ id: 'b1', name }, { num: 2, title })).toBe(
      `On my TetherBoard board "${name}" (boards/b1), read the comments on card #2 "${title}" ` +
        "and reply there as a comment. Don't change the card itself.",
    );
  });
});
