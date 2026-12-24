// lostComments and restoreComments (docs/specs/comments.md section 2): what a
// whole-board write took off cards that stayed, and how it is put back.
import { describe, expect, it } from 'vitest';
import { lostComments, restoreComments } from '../../../src/comments/comments';
import type { Card, Comment } from '../../../src/schema/types';
import { deepFreeze, makeRng } from '../shared/common';
import { card, comment, hasNoCommentKeys, idsOf, mine } from './fixtures';

const on = (id: string, comments: Comment[], over: Partial<Card> = {}): Card =>
  card(id, { ...(comments.length ? { comments } : {}), ...over });

const lost = (before: Card[], after: Card[]) =>
  lostComments(deepFreeze(before), deepFreeze(after)).sort((a, b) => (a.card < b.card ? -1 : 1));

describe('lostComments', () => {
  it('lists, per card, the comments that are gone, in their order', () => {
    const before = [
      on('c1', [comment('a', 1), mine('b', 2), comment('c', 3)]),
      on('c2', [mine('a', 4)], { commentsResolved: true }),
      on('c3', [mine('x', 5)]),
    ];
    const after = [on('c1', [mine('b', 2)]), on('c2', []), on('c3', [mine('x', 5)])];
    expect(lost(before, after)).toEqual([
      { card: 'c1', comments: [comment('a', 1), comment('c', 3)], resolved: false },
      { card: 'c2', comments: [mine('a', 4)], resolved: true },
    ]);
  });

  it('does not report a card that is gone, or a new one', () => {
    expect(lost([on('c1', [comment('a', 1)])], [on('c2', [])])).toEqual([]);
  });

  it('does not report an edited, added or reordered comment', () => {
    const before = [on('c1', [comment('a', 1), comment('b', 2)])];
    const after = [
      on('c1', [comment('b', 9), comment('a', 1, { text: 'edited', by: 'author' }), mine('n', 3)]),
    ];
    expect(lost(before, after)).toEqual([]);
  });

  it('does not report a change of resolved alone', () => {
    const before = [on('c1', [comment('a', 1)], { commentsResolved: true })];
    expect(lost(before, [on('c1', [comment('a', 1)])])).toEqual([]);
  });

  it('looks at each card on its own: the same id elsewhere does not stand in', () => {
    const before = [on('c1', [comment('a', 1)]), on('c2', [])];
    const after = [on('c1', []), on('c2', [comment('a', 1)])];
    expect(lost(before, after)).toEqual([
      { card: 'c1', comments: [comment('a', 1)], resolved: false },
    ]);
  });

  it('is empty for empty boards', () => {
    expect(lost([], [])).toEqual([]);
  });
});

describe('restoreComments', () => {
  const entry = (id: string, comments: Comment[], resolved = false) =>
    deepFreeze({ card: id, comments, resolved });

  it('puts them back in order of at', () => {
    const c = on('c1', [comment('a', 100), comment('c', 300)]);
    expect(restoreComments([c], [entry('c1', [comment('b', 200), comment('d', 400)])])).toBe(true);
    expect(idsOf(c)).toEqual(['a', 'b', 'c', 'd']);
    expect(c.comments?.[1]).toEqual(comment('b', 200));
  });

  it('puts the ones present first on a tie', () => {
    const c = on('c1', [comment('x', 100), comment('z', 100)]);
    restoreComments([c], [entry('c1', [comment('a', 100), comment('b', 50)])]);
    expect(idsOf(c)).toEqual(['b', 'x', 'z', 'a']);
  });

  it('skips ids already there and keeps their present text', () => {
    const c = on('c1', [comment('a', 1, { text: 'new text' })]);
    expect(restoreComments([c], [entry('c1', [comment('a', 1), comment('b', 2)])])).toBe(true);
    expect(c.comments).toEqual([comment('a', 1, { text: 'new text' }), comment('b', 2)]);
  });

  it('says false when there is nothing to put back', () => {
    const c = on('c1', [comment('a', 1), comment('b', 2)]);
    const before = JSON.stringify(c);
    expect(restoreComments([c], [entry('c1', [comment('a', 1)])])).toBe(false);
    expect(restoreComments([c], [])).toBe(false);
    expect(JSON.stringify(c)).toBe(before);
  });

  it('skips a card that no longer exists', () => {
    const c = on('c1', []);
    expect(restoreComments([c], [entry('gone', [comment('a', 1)], true)])).toBe(false);
    expect(hasNoCommentKeys(c)).toBe(true);
  });

  it('restores the other cards when one is gone', () => {
    const c = on('c2', []);
    const both = [entry('gone', [comment('a', 1)]), entry('c2', [comment('b', 2)])];
    expect(restoreComments([c], both)).toBe(true);
    expect(idsOf(c)).toEqual(['b']);
  });

  it('brings resolved back when the card had no comments left', () => {
    const c = on('c1', []);
    restoreComments([c], [entry('c1', [comment('a', 1)], true)]);
    expect(c.commentsResolved).toBe(true);
  });

  it('does not resolve a card that was not resolved', () => {
    const c = on('c1', []);
    restoreComments([c], [entry('c1', [comment('a', 1)], false)]);
    expect('commentsResolved' in c).toBe(false);
  });

  it('does not resolve a card that still had comments', () => {
    const c = on('c1', [mine('new', 9)]);
    restoreComments([c], [entry('c1', [comment('a', 1)], true)]);
    expect('commentsResolved' in c).toBe(false);
    expect(idsOf(c)).toEqual(['a', 'new']);
  });

  it('leaves a card that is resolved now resolved', () => {
    const c = on('c1', [mine('n', 9)], { commentsResolved: true });
    restoreComments([c], [entry('c1', [comment('a', 1)], false)]);
    expect(c.commentsResolved).toBe(true);
  });

  it('gives back what lostComments reported, and a second run changes nothing', () => {
    const rng = makeRng(0x24a2);
    for (let i = 0; i < 200; i++) {
      const before = Array.from({ length: rng.range(1, 3) }, (_, n) => {
        const list = Array.from({ length: rng.int(5) }, (_, k) => comment(`k${k}`, 10 * (k + 1)));
        return on('c' + n, list, list.length && rng.chance(0.4) ? { commentsResolved: true } : {});
      });
      // A whole-board write that drops some comments (and resolved with the last one).
      const after = before.map((c) => {
        const rest = (c.comments ?? []).filter(() => rng.chance(0.5));
        return on(c.id, rest, rest.length && c.commentsResolved ? { commentsResolved: true } : {});
      });
      const taken = lostComments(deepFreeze(before), after);
      const changed = restoreComments(after, deepFreeze(taken));
      expect(changed, `case ${i}`).toBe(taken.length > 0);
      expect(after, `case ${i}`).toEqual(before);
      expect(restoreComments(after, taken), `case ${i}`).toBe(false);
      expect(after, `case ${i}`).toEqual(before);
    }
  });
});
