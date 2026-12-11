// clean() and the status fields (docs/specs/status.md section 1): a valid
// status is kept at a fixed key position, anything else is dropped silently,
// and a document without status cleans exactly as before.
import { describe, expect, it } from 'vitest';
import { clean as cleanImpl } from '../../../src/schema/clean';

const clean: (src: unknown) => {
  cards: Record<string, unknown>[];
  frames: Record<string, unknown>[];
} = cleanImpl as never;

const keys = (o: unknown): string[] => Object.keys(o as object);
const deepFreeze = <T>(v: T): T => {
  if (v && typeof v === 'object') {
    Object.values(v).forEach(deepFreeze);
    Object.freeze(v);
  }
  return v;
};

const cardDoc = (extra: Record<string, unknown>): unknown => ({
  cards: [{ id: 'a', x: 1, y: 2, title: 'T', desc: 'D', done: false, tags: [], num: 1, ...extra }],
});
const frameDoc = (extra: Record<string, unknown>): unknown => ({
  cards: [{ id: 'a' }],
  frames: [{ id: 'f', title: 'F', x: 0, y: 0, w: 320, h: 180, cards: ['a'], ...extra }],
});

const BAD_CARD: unknown[] = [
  'active',
  'done',
  5,
  null,
  'FOCUS',
  'Dropped',
  '',
  true,
  {},
  ['focus'],
  undefined,
];
const BAD_FRAME: unknown[] = [
  'active',
  5,
  null,
  'FOCUS',
  'Done ',
  '',
  false,
  {},
  ['done'],
  undefined,
];

describe('clean: card status', () => {
  it('keeps focus and dropped', () => {
    for (const status of ['focus', 'dropped'])
      expect(clean(cardDoc({ status })).cards[0].status).toBe(status);
  });

  it('puts status right after done, before tags', () => {
    const k = keys(clean(cardDoc({ status: 'focus' })).cards[0]);
    expect(k).toEqual(['id', 'x', 'y', 'title', 'desc', 'done', 'status', 'tags', 'num']);
  });

  it('keeps that position when the card has size, an image and pins', () => {
    const out = clean(
      cardDoc({
        status: 'dropped',
        w: 300,
        h: 90,
        image: { asset: 'asset-1', w: 10, h: 10 },
        marks: [{ id: 'm', n: 1, x: 0.5, y: 0.5, note: '' }],
        mseq: 1,
      }),
    ).cards[0];
    expect(keys(out).indexOf('status')).toBe(keys(out).indexOf('done') + 1);
  });

  it('keeps a status next to done: true (the app never writes both, but others may)', () => {
    const c = clean(cardDoc({ done: true, status: 'focus' })).cards[0];
    expect(c.done).toBe(true);
    expect(c.status).toBe('focus');
  });

  it('drops every other value, silently, with no status key left', () => {
    for (const status of BAD_CARD) {
      const c = clean(cardDoc({ status })).cards[0];
      expect('status' in c, String(status)).toBe(false);
      expect(JSON.stringify(c), String(status)).not.toContain('status');
    }
  });

  it('does not touch the other card fields when it drops a status', () => {
    expect(JSON.stringify(clean(cardDoc({ status: 'active' })))).toBe(
      JSON.stringify(clean(cardDoc({}))),
    );
  });

  it('works on a frozen input and does not change it', () => {
    const src = deepFreeze(cardDoc({ status: 'focus' }));
    const before = JSON.stringify(src);
    expect(clean(src).cards[0].status).toBe('focus');
    expect(JSON.stringify(src)).toBe(before);
  });

  it('is stable: cleaning a clean board gives the same text', () => {
    const once = clean(cardDoc({ done: true, status: 'dropped' }));
    expect(JSON.stringify(clean(once))).toBe(JSON.stringify(once));
  });
});

describe('clean: frame status', () => {
  it('keeps focus, done and dropped', () => {
    for (const status of ['focus', 'done', 'dropped'])
      expect(clean(frameDoc({ status })).frames[0].status).toBe(status);
  });

  it('puts status last, after cards', () => {
    expect(keys(clean(frameDoc({ status: 'done' })).frames[0])).toEqual([
      'id',
      'title',
      'x',
      'y',
      'w',
      'h',
      'cards',
      'status',
    ]);
  });

  it('drops every other value, "active" included', () => {
    for (const status of BAD_FRAME) {
      const fr = clean(frameDoc({ status })).frames[0];
      expect('status' in fr, String(status)).toBe(false);
      expect(keys(fr).at(-1), String(status)).toBe('cards');
    }
  });

  it('works on a frozen input', () => {
    expect(clean(deepFreeze(frameDoc({ status: 'focus' }))).frames[0].status).toBe('focus');
  });
});

describe('clean: documents without status', () => {
  it('clean to exactly the text they cleaned to before', () => {
    const doc = {
      cards: [
        { id: 'a', x: 1, y: 2, title: 'T', desc: 'D', done: true, tags: [], num: 1 },
        {
          id: 'b',
          x: 3,
          y: 4,
          title: 'U',
          desc: '',
          done: false,
          tags: [{ id: 't', prop: 'custom', label: 'x', color: '#aabbcc' }],
          num: 2,
        },
      ],
      seq: 2,
      frames: [{ id: 'f', title: 'F', x: 0, y: 0, w: 320, h: 180, cards: ['a'] }],
      links: [{ id: 'l', a: 'a', b: 'b', dir: 'forward' }],
    };
    expect(JSON.stringify(clean(doc))).toBe(
      '{"cards":[{"id":"a","x":1,"y":2,"title":"T","desc":"D","done":true,"tags":[],"num":1},' +
        '{"id":"b","x":3,"y":4,"title":"U","desc":"","done":false,"tags":[{"id":"t","prop":"custom","label":"x","color":"#aabbcc"}],"num":2}],' +
        '"seq":2,"frames":[{"id":"f","title":"F","x":0,"y":0,"w":320,"h":180,"cards":["a"]}],' +
        '"links":[{"id":"l","a":"a","b":"b","dir":"forward"}]}',
    );
  });
});
