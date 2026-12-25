// duplicateCards (docs/proposals/duplicate-and-copy-image.md section 1). Inputs
// are deep-frozen, so a mutation throws.
import { describe, expect, it } from 'vitest';
import { duplicateCards } from '../../../src/duplicate/duplicate';
import { clean } from '../../../src/schema/clean';
import type { Board, Card } from '../../../src/schema/types';
import { card, mine } from '../comments/fixtures';
import { deepFreeze } from '../shared/common';

const ids = (): (() => string) => {
  let n = 0;
  return () => 'n' + ++n;
};

const full = (): Card => ({
  id: 'c1',
  x: 10,
  y: 20,
  title: 'One',
  desc: 'text',
  done: false,
  status: 'focus',
  contributed: true,
  tags: [{ id: 't1', prop: 'custom', label: 'copy', color: '#9a6bb4' }],
  comments: [mine('m1', 1)],
  commentsResolved: true,
  w: 300,
  h: 200,
  num: 1,
  image: { asset: 'a1', w: 40, h: 30 },
  marks: [{ id: 'p1', n: 1, x: 0.5, y: 0.5, note: 'here' }],
  mseq: 1,
});

const board = (over: Partial<Board> = {}): Board =>
  deepFreeze({
    cards: [full(), card('c2', { x: 400, y: 20, num: 2 }), card('c3', { num: 7 })],
    seq: 9,
    frames: [],
    links: [],
    ...over,
  });

describe('duplicateCards', () => {
  it('copies everything but the id, number, place and comments, in the saved key order', () => {
    const { cards, seq } = duplicateCards(board(), ['c1'], ids());
    const want: Partial<Card> = { ...full(), id: 'n1', x: 34, y: 44, num: 10 };
    delete want.comments;
    delete want.commentsResolved;
    expect(JSON.stringify(cards)).toBe(JSON.stringify([want]));
    expect(seq).toBe(10);
  });

  it('shares nothing that can change with the original', () => {
    const src = board();
    const copy = duplicateCards(src, ['c1'], ids()).cards[0]!;
    copy.tags[0]!.label = 'changed';
    copy.tags.push({ id: 't2', prop: 'custom', label: 'x', color: '#7d7a75' });
    copy.marks![0]!.note = 'changed';
    copy.image!.asset = 'other';
    expect(src.cards[0]).toEqual(full());
  });

  it('numbers a group in board order and keeps its layout', () => {
    const { cards, seq } = duplicateCards(board(), ['c2', 'c1'], ids());
    expect(cards.map((c) => [c.title, c.num, c.x, c.y])).toEqual([
      ['One', 10, 34, 44],
      ['C2', 11, 424, 44],
    ]);
    expect(seq).toBe(11);
  });

  it('counts on from the highest number when seq is behind it', () => {
    expect(duplicateCards(board({ seq: 0 }), ['c1'], ids()).cards[0]!.num).toBe(8);
  });

  it('copies only the links between the copied cards, with their style, label and pins', () => {
    const src = board({
      links: [
        { id: 'l1', a: 'c1', b: 'c2', dir: 'both', as: 'top', label: 'why', am: 'p1' },
        { id: 'l2', a: 'c2', b: 'c3', dir: 'forward' },
      ],
    });
    expect(duplicateCards(src, ['c1', 'c2'], ids()).links).toEqual([
      { id: 'n3', a: 'n1', b: 'n2', dir: 'both', as: 'top', label: 'why', am: 'p1' },
    ]);
    expect(duplicateCards(src, ['c2'], ids()).links).toEqual([]);
  });

  it('puts each copy in the frame of its original, the first that lists it', () => {
    const frame = (id: string, cards: string[]) => ({
      id,
      title: '',
      x: 0,
      y: 0,
      w: 1,
      h: 1,
      cards,
    });
    const src = board({ frames: [frame('f1', ['c1']), frame('f2', ['c1', 'c3'])] });
    const r = duplicateCards(src, ['c1', 'c2', 'c3'], ids());
    expect([...r.frames]).toEqual([
      ['f1', ['n1']],
      ['f2', ['n3']],
    ]);
  });

  it('ignores unknown ids, and copies one card of a repeated id', () => {
    const src = board({ cards: [card('c1', { title: 'first' }), card('c1', { title: 'second' })] });
    const r = duplicateCards(src, ['c1', 'gone'], ids());
    expect(r.cards.map((c) => c.title)).toEqual(['first']);
    expect(duplicateCards(src, ['gone'], ids())).toEqual({
      cards: [],
      links: [],
      frames: new Map(),
      seq: 9,
    });
  });

  it('gives cards that clean() keeps as they are', () => {
    const { cards, seq } = duplicateCards(board(), ['c1', 'c2'], ids());
    const doc = { cards, seq, frames: [], links: [] };
    expect(JSON.stringify(clean(doc))).toBe(JSON.stringify(doc));
  });
});
