// textHash, newComments and seenOf (docs/specs/comments.md section 2).
import { describe, expect, it } from 'vitest';
import { newComments, seenOf, textHash } from '../../../src/comments/comments';
import { deepFreeze } from '../shared/common';
import { card, comment, mine } from './fixtures';

/** Ids that name members of Object.prototype. */
const ODD = ['__proto__', 'constructor', 'toString', 'hasOwnProperty', 'valueOf'];

describe('textHash', () => {
  const TEXTS = [
    '',
    'a',
    'b',
    'ab',
    'ba',
    'yes',
    'yes.',
    'yes ',
    'Probably not',
    'probably not',
    'é',
    '\u{1F600}',
    'x'.repeat(3999) + 'a',
    'x'.repeat(3999) + 'b',
  ];

  it('is a short string, the same for the same text', () => {
    for (const t of TEXTS) {
      const h = textHash(t);
      expect(typeof h).toBe('string');
      expect(h.length).toBeGreaterThan(0);
      expect(h.length).toBeLessThanOrEqual(8);
      expect(textHash(String(t))).toBe(h);
    }
  });

  it('tells these texts apart', () => {
    expect(new Set(TEXTS.map(textHash)).size).toBe(TEXTS.length);
  });
});

describe('newComments', () => {
  const c = deepFreeze(card('c1', { comments: [comment('a', 1), mine('b', 2), comment('c', 3)] }));

  it('is every Contributor comment when nothing was seen, in order', () => {
    expect(newComments(c, {})).toEqual([comment('a', 1), comment('c', 3)]);
  });

  it('leaves out a comment seen with the same text', () => {
    expect(newComments(c, { a: textHash('text of a') })).toEqual([comment('c', 3)]);
  });

  it('counts a comment as new again once its text changed', () => {
    const seen = { a: textHash('before the edit'), c: textHash('text of c') };
    expect(newComments(c, seen)).toEqual([comment('a', 1)]);
  });

  it('never counts an Author comment, whatever was seen', () => {
    expect(newComments(c, { b: 'wrong' }).map((k) => k.id)).toEqual(['a', 'c']);
  });

  it('is empty for a card without comments', () => {
    expect(newComments(card('c1'), { a: 'x' })).toEqual([]);
  });

  it('still lists new comments on a resolved conversation', () => {
    const r = card('c1', { comments: [comment('a', 1)], commentsResolved: true });
    expect(newComments(r, {})).toEqual([comment('a', 1)]);
  });
});

describe('seenOf', () => {
  it('records every Contributor comment as id to the hash of its text', () => {
    const c = card('c1', {
      comments: [comment('a', 1, { text: 'one' }), mine('b', 2), comment('c', 3, { text: 'two' })],
    });
    expect(seenOf(c)).toEqual({ a: textHash('one'), c: textHash('two') });
  });

  it('is empty without comments', () => {
    expect(seenOf(card('c1'))).toEqual({});
  });

  it('leaves nothing new, also after a round through storage', () => {
    const c = card('c1', { comments: [comment('a', 1), comment('c', 3)] });
    expect(newComments(c, seenOf(c))).toEqual([]);
    expect(newComments(c, JSON.parse(JSON.stringify(seenOf(c))))).toEqual([]);
  });
});

describe('ids such as __proto__ and constructor', () => {
  const c = card('c1', { comments: ODD.map((id, i) => comment(id, i + 1)) });

  it('are not seen in an empty record', () => {
    expect(newComments(c, {}).map((k) => k.id)).toEqual(ODD);
  });

  it('are held by seenOf as own keys', () => {
    const seen = seenOf(c);
    for (const id of ODD) {
      expect(Object.hasOwn(seen, id), id).toBe(true);
      expect(seen[id], id).toBe(textHash('text of ' + id));
    }
    expect(Object.keys(seen)).toEqual(ODD);
  });

  it('count as seen after a round through storage', () => {
    const stored = JSON.parse(JSON.stringify(seenOf(c))) as Record<string, string>;
    expect(newComments(c, stored)).toEqual([]);
  });

  it('count as new when the stored hash differs', () => {
    const stored = JSON.parse('{"__proto__":"nope","constructor":"nope"}') as Record<
      string,
      string
    >;
    expect(newComments(c, stored).map((k) => k.id)).toEqual(ODD);
  });
});
