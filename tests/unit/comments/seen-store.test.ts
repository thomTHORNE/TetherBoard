// The comments a viewer has seen, as stored (docs/proposals/card-comments.md section 4).
import { describe, expect, it } from 'vitest';
import type { Seen } from '../../../src/comments/comments';
import { parseSeen, seenText } from '../../../src/comments/seen-store';

describe('parseSeen and seenText', () => {
  it('reads back what it wrote, without cards that are gone', () => {
    const seen = new Map<string, Seen>([
      ['c1', { a: 'x1' }],
      ['__proto__', { b: 'x2' }],
      ['gone', { c: 'x3' }],
    ]);
    const text = seenText(seen, new Set(['c1', '__proto__']));
    expect([...parseSeen(text)]).toEqual([
      ['c1', { a: 'x1' }],
      ['__proto__', { b: 'x2' }],
    ]);
  });

  it.each([null, '', '{', '[]', '7', 'null', '{"c1":7}', '{"c1":{"a":1}}'])(
    'reads %s as nothing seen',
    (text) => {
      expect(parseSeen(text).size).toBe(0);
    },
  );
});
