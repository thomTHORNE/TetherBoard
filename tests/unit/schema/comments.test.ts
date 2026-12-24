// Card comments in clean() (docs/specs/comments.md section 1).
import { describe, expect, it } from 'vitest';
import { clean } from '../../../src/schema/clean';
import { COMMENT_MAX } from '../../../src/schema/constants';
import { SEEN_KEY } from '../../../src/schema/keys';
import type { Card, Comment } from '../../../src/schema/types';
import { deepFreeze, makeRng, shape, type Rng } from './helpers';

type Raw = Record<string, unknown>;

const raw = (id: string, at: number, over: Raw = {}): Raw => ({
  id,
  by: 'contributor',
  at,
  text: 'text of ' + id,
  ...over,
});

const cardRaw = (over: Raw = {}): Raw => ({
  id: 'c1',
  x: 1,
  y: 2,
  title: 'T',
  desc: 'D',
  done: false,
  tags: [],
  num: 4,
  ...over,
});

/** The one card of a cleaned board made of `cardRaw(over)`; the source is frozen. */
const cleaned = (over: Raw = {}): Card =>
  clean(deepFreeze({ cards: [cardRaw(over)] })).cards[0] as Card;

const commentsOf = (items: unknown): Comment[] | undefined => cleaned({ comments: items }).comments;
const idsOf = (items: unknown): string[] => (commentsOf(items) ?? []).map((c) => c.id);
/** The comment keys of every card, as text. */
const commentText = (src: unknown): string =>
  JSON.stringify(clean(src).cards.map((c) => [c.comments, c.commentsResolved]));

describe('constants', () => {
  it('has the comment limit and the storage prefix of the spec', () => {
    expect(COMMENT_MAX).toBe(4000);
    expect(SEEN_KEY).toBe('tether-seen-v1-');
  });
});

describe('a board without comments cleans to the same text as before', () => {
  const OLD =
    '{"cards":[{"id":"c1","x":1,"y":2,"title":"T","desc":"D","done":false,"status":"focus",' +
    '"contributed":true,"tags":[{"id":"t1","prop":"custom","label":"bug","color":"#cf5148"}],' +
    '"w":300,"h":100,"num":4}],"seq":4,"frames":[],"links":[]}';
  const OLD_IMAGE =
    '{"cards":[{"id":"c2","x":0,"y":0,"title":"","desc":"","done":false,"tags":[],' +
    '"num":1,"image":{"asset":"a1","w":10,"h":8},"marks":[],"mseq":0}],' +
    '"seq":1,"frames":[],"links":[]}';

  it.each([
    ['a card with every optional key', OLD],
    ['an image card', OLD_IMAGE],
  ])('%s', (_name, text) => {
    expect(JSON.stringify(clean(deepFreeze(JSON.parse(text))))).toBe(text);
  });

  const NOTHING: [string, Raw][] = [
    ['an empty list', { comments: [] }],
    ['only dropped items', { comments: [null, 5, {}, raw('a', 1, { text: ' ' })] }],
    ['comments that is a string', { comments: 'hello' }],
    ['comments that is a number', { comments: 3 }],
    ['comments that is null', { comments: null }],
    ['comments that is an object', { comments: { 0: raw('a', 1), length: 1 } }],
    ['resolved without the key', { commentsResolved: true }],
    ['resolved with an empty list', { comments: [], commentsResolved: true }],
    ['resolved with only dropped items', { comments: [{ id: 'a' }], commentsResolved: true }],
  ];
  it.each(NOTHING)('writes neither key for %s', (_name, extra) => {
    const out = JSON.stringify(clean(deepFreeze({ cards: [cardRaw(extra)] })));
    expect(out).toBe(JSON.stringify(clean({ cards: [cardRaw()] })));
  });
});

describe('where the keys land', () => {
  const comments = [raw('a', 5)];

  it('right after tags and before w, in the order comments, commentsResolved', () => {
    // Given in another order in the source.
    const c = cleaned({
      commentsResolved: true,
      w: 300,
      comments,
      h: 100,
      status: 'focus',
      contributed: true,
    });
    expect(Object.keys(c)).toEqual([
      'id',
      'x',
      'y',
      'title',
      'desc',
      'done',
      'status',
      'contributed',
      'tags',
      'comments',
      'commentsResolved',
      'w',
      'h',
      'num',
    ]);
  });

  it('gives this exact text', () => {
    const src = { cards: [cardRaw({ w: 300, commentsResolved: true, comments })] };
    expect(JSON.stringify(clean(deepFreeze(src)).cards[0])).toBe(
      '{"id":"c1","x":1,"y":2,"title":"T","desc":"D","done":false,"tags":[],' +
        '"comments":[{"id":"a","by":"contributor","at":5,"text":"text of a"}],' +
        '"commentsResolved":true,"w":300,"num":4}',
    );
  });

  it('stays before the image keys and a late num on an image card', () => {
    const c = cleaned({
      num: undefined,
      image: { asset: 'a1', w: 10, h: 8 },
      comments,
      commentsResolved: true,
    });
    expect(Object.keys(c)).toEqual([
      'id',
      'x',
      'y',
      'title',
      'desc',
      'done',
      'tags',
      'comments',
      'commentsResolved',
      'image',
      'marks',
      'mseq',
      'num',
    ]);
  });

  it('writes a comment with the key order id, by, at, text and drops unknown keys', () => {
    const out = commentsOf([{ text: 'hi', extra: 1, at: 7, html: '<b>', by: 'author', id: 'a' }]);
    expect(JSON.stringify(out)).toBe('[{"id":"a","by":"author","at":7,"text":"hi"}]');
  });
});

describe('which comments are kept', () => {
  it('drops items without a string id', () => {
    const items = [
      null,
      undefined,
      5,
      'a',
      [],
      { text: 'no id' },
      raw('x', 1, { id: 7 }),
      raw('x', 1, { id: null }),
      raw('ok', 1),
    ];
    expect(idsOf(items)).toEqual(['ok']);
  });

  it('keeps an empty string id: it is a string', () => {
    expect(idsOf([raw('', 1)])).toEqual(['']);
  });

  it('drops items whose text is not a string or is blank', () => {
    const texts: unknown[] = [undefined, null, 5, true, ['a'], { a: 1 }, '', '   ', ' \n\t '];
    const items = texts.map((text, i) => raw('k' + i, 1, { text }));
    expect(idsOf([...items, raw('ok', 1)])).toEqual(['ok']);
  });

  it('keeps the text as it is, not trimmed, markup included', () => {
    const text = '  **bold** <img src=x>\n\n- item \n';
    expect(commentsOf([raw('a', 1, { text })])?.[0]?.text).toBe(text);
  });

  it('cuts the text to 4000 UTF-16 units', () => {
    const len = (text: string): string | undefined =>
      commentsOf([raw('a', 1, { text })])?.[0]?.text;
    expect(len('a'.repeat(3999))).toBe('a'.repeat(3999));
    expect(len('a'.repeat(4000))).toBe('a'.repeat(4000));
    expect(len('a'.repeat(3999) + 'bc')).toBe('a'.repeat(3999) + 'b');
    // Two units each.
    expect(len('\u{1F600}'.repeat(2001))).toBe('\u{1F600}'.repeat(2000));
  });

  it('keeps the first valid one of two with the same id', () => {
    const items = [
      raw('a', 1, { text: ' ' }),
      raw('a', 2, { text: 'first valid' }),
      raw('b', 3),
      raw('a', 4, { text: 'later' }),
    ];
    expect(commentsOf(items)?.map((c) => [c.id, c.text])).toEqual([
      ['a', 'first valid'],
      ['b', 'text of b'],
    ]);
  });

  it('keeps the same id on two cards', () => {
    const b = clean({
      cards: [
        cardRaw({ comments: [raw('a', 1)] }),
        cardRaw({ id: 'c2', num: 5, comments: [raw('a', 2)] }),
      ],
    });
    expect(b.cards.map((c) => c.comments?.map((k) => k.id))).toEqual([['a'], ['a']]);
  });

  it('does not take the ids __proto__ and constructor for ids already kept', () => {
    expect(idsOf([raw('__proto__', 1), raw('constructor', 2), raw('toString', 3)])).toEqual([
      '__proto__',
      'constructor',
      'toString',
    ]);
  });

  it('keeps the order given, not sorted by at', () => {
    expect(idsOf([raw('c', 30), raw('a', 10), raw('b', 20)])).toEqual(['c', 'a', 'b']);
  });
});

describe('by and at', () => {
  // Each value in its own row: it.each would spread a bare array into arguments.
  const OTHER: unknown[] = [undefined, null, '', 'Author', 'AUTHOR', ' author', 'user', true, 1];
  it.each([...OTHER, ['author']].map((by) => [by]))('by %j becomes contributor', (by) => {
    expect(commentsOf([raw('a', 1, { by })])?.[0]?.by).toBe('contributor');
  });

  it.each(['author', 'contributor'])('by %s stays', (by) => {
    expect(commentsOf([raw('a', 1, { by })])?.[0]?.by).toBe(by);
  });

  it.each([
    [1798106520000, 1798106520000],
    [1.4, 1],
    [1.5, 2],
    [0, 0],
    [-5, 0],
    [NaN, 0],
    [Infinity, 0],
    [-Infinity, 0],
    ['5', 0],
    [null, 0],
    [true, 0],
    [undefined, 0],
    [{}, 0],
  ])('at %s becomes %s', (at, want) => {
    expect(commentsOf([raw('a', 1, { at })])?.[0]?.at).toBe(want);
  });
});

describe('commentsResolved', () => {
  it('is kept when exactly true and there are comments', () => {
    expect(cleaned({ comments: [raw('a', 1)], commentsResolved: true }).commentsResolved).toBe(
      true,
    );
  });

  it.each([false, 1, 'true', {}, null])('%j is left out', (commentsResolved) => {
    const c = cleaned({ comments: [raw('a', 1)], commentsResolved });
    expect('commentsResolved' in c).toBe(false);
    expect(c.comments).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------

const TEXTS: unknown[] = [
  'a',
  '  b  ',
  '',
  '   ',
  5,
  null,
  'x'.repeat(4005),
  ' '.repeat(3999) + 'yz',
];

function genComment(rng: Rng): unknown {
  if (rng.chance(0.08)) return rng.pick([null, 5, 'x', []]);
  return {
    id: rng.chance(0.1) ? rng.pick([undefined, 7]) : rng.pick(['a', 'b', 'c', 'd', '__proto__']),
    by: rng.pick(['author', 'contributor', 'bot', undefined]),
    at: rng.pick([1, 2.5, 0, -1, NaN, '3', 1798106520000]),
    text: rng.pick(TEXTS),
    ...(rng.chance(0.2) ? { extra: 1 } : {}),
  };
}

describe('idempotence and frozen input', () => {
  it('clean(clean(x)) has the same comments text as clean(x); the source is untouched', () => {
    const rng = makeRng(0x24a1);
    let kept = 0;
    let resolved = 0;
    for (let i = 0; i < 300; i++) {
      const src = deepFreeze({
        cards: Array.from({ length: rng.range(1, 3) }, (_, n) =>
          cardRaw({
            id: 'c' + n,
            num: n + 1,
            comments: Array.from({ length: rng.int(5) }, () => genComment(rng)),
            commentsResolved: rng.pick([true, false, undefined, 1]),
          }),
        ),
      });
      const before = shape(src);
      const once = clean(src);
      expect(commentText(once), `case ${i}`).toBe(commentText(src));
      expect(shape(src), `case ${i}`).toBe(before);
      for (const c of once.cards) {
        kept += c.comments?.length ?? 0;
        resolved += c.commentsResolved ? 1 : 0;
        expect('comments' in c && !c.comments?.length, `case ${i}`).toBe(false);
        expect('commentsResolved' in c && !c.comments, `case ${i}`).toBe(false);
      }
    }
    expect(kept).toBeGreaterThan(100);
    expect(resolved).toBeGreaterThan(10);
  });

  it('a text that is blank once cut does not change on the second clean', () => {
    const src = { cards: [cardRaw({ comments: [raw('a', 1, { text: ' '.repeat(4000) + 'x' })] })] };
    expect(commentText(clean(src))).toBe(commentText(src));
  });
});
