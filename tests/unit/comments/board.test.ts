// withoutComments and keepComments (docs/specs/comments.md section 2): copies
// of a board for undo. Inputs are deep-frozen, so a mutation throws.
import { describe, expect, it } from 'vitest';
import { keepComments, withoutComments } from '../../../src/comments/comments';
import type { Board, Card } from '../../../src/schema/types';
import { deepFreeze } from '../shared/common';
import { card, comment, hasNoCommentKeys, idsOf, mine } from './fixtures';

const board = (cards: Card[]): Board => ({
  cards,
  seq: 9,
  frames: [{ id: 'f1', title: 'F', x: 0, y: 0, w: 320, h: 180, cards: ['c1'] }],
  links: [{ id: 'l1', a: 'c1', b: 'c2', dir: 'forward' }],
  laneDir: 'down',
  lanes: [{ id: 'L', title: 'Now', at: 10 }],
});

const cardOf = (b: Board, id: string): Card => b.cards.find((c) => c.id === id) as Card;

describe('withoutComments', () => {
  it('copies the board with both keys gone from every card, the rest kept', () => {
    const src = deepFreeze(
      board([
        card('c1', { comments: [mine('a', 1)], commentsResolved: true, w: 300 }),
        card('c2', { comments: [comment('b', 2)] }),
        card('c3'),
      ]),
    );
    const out = withoutComments(src);
    expect(out.cards.every(hasNoCommentKeys)).toBe(true);
    expect(out).toEqual(board([card('c1', { w: 300 }), card('c2'), card('c3')]));
    expect(cardOf(src, 'c1').comments).toEqual([mine('a', 1)]);
  });
});

describe('keepComments', () => {
  const snapshot = (): Board =>
    deepFreeze(
      board([
        card('c1', { title: 'old', comments: [mine('a', 1)] }),
        card('c2', { comments: [comment('b', 2)], commentsResolved: true }),
        card('c3', { comments: [comment('c', 3)], commentsResolved: true }),
      ]),
    );

  it('gives a card that exists now exactly the two keys it has now', () => {
    const now = deepFreeze([
      card('c1', {
        title: 'new',
        comments: [mine('a', 1), comment('n', 5)],
        commentsResolved: true,
      }),
      card('c2'),
    ]);
    const src = snapshot();
    const out = keepComments(src, now);
    // Only the two keys come from `now`: the title is the snapshot's.
    expect(cardOf(out, 'c1')).toEqual(
      card('c1', {
        title: 'old',
        comments: [mine('a', 1), comment('n', 5)],
        commentsResolved: true,
      }),
    );
    expect(hasNoCommentKeys(cardOf(out, 'c2'))).toBe(true);
    expect(src).toEqual(snapshot());
  });

  it('removes resolved when the card is open now', () => {
    const out = keepComments(snapshot(), deepFreeze([card('c2', { comments: [comment('b', 2)] })]));
    expect(cardOf(out, 'c2').comments).toEqual([comment('b', 2)]);
    expect('commentsResolved' in cardOf(out, 'c2')).toBe(false);
  });

  it('leaves a card that does not exist now as the snapshot has it', () => {
    const out = keepComments(snapshot(), deepFreeze([card('c1')]));
    expect(cardOf(out, 'c3')).toEqual(cardOf(snapshot(), 'c3'));
  });

  it('adds no card and keeps the rest of the board', () => {
    const out = keepComments(snapshot(), deepFreeze([card('zz', { comments: [mine('z', 1)] })]));
    expect(out).toEqual(snapshot());
  });

  it('matches cards that share an id in turn, so neither takes the other’s comments', () => {
    const old = board([card('d'), card('d', { comments: [comment('old', 1)] }), card('d')]);
    const now = deepFreeze([
      card('d', { comments: [comment('first', 1)] }),
      card('d', { comments: [comment('second', 2)] }),
    ]);
    const out = keepComments(deepFreeze(old), now);
    expect(out.cards.map(idsOf)).toEqual([['first'], ['second'], []]);
  });

  it('matches ids such as __proto__ and constructor only when they are really there', () => {
    const src = deepFreeze(
      board([
        card('__proto__', { comments: [mine('a', 1)] }),
        card('constructor', { comments: [mine('b', 2)] }),
      ]),
    );
    expect(keepComments(src, [])).toEqual(src);
    const out = keepComments(src, deepFreeze([card('constructor')]));
    expect(hasNoCommentKeys(cardOf(out, 'constructor'))).toBe(true);
    expect(cardOf(out, '__proto__').comments).toEqual([mine('a', 1)]);
  });
});
