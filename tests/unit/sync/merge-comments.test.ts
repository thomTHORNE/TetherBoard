// mergeBoards and card comments (docs/specs/comments.md section 4). The general
// merge rules are in merge-boards.test.ts. Every input is deep-frozen.
import { describe, expect, it } from 'vitest';
import { clean } from '../../../src/schema/clean';
import type { BoardDoc, Card, Comment } from '../../../src/schema/types';
import { mergeBoards } from '../../../src/sync/merge';
import type { Prefer } from '../../../src/sync/merge';
import { deepFreeze, makeRng, type Rng } from '../shared/common';

const PREFERS: readonly Prefer[] = ['local', 'remote'];

const said = (id: string, at: number, over: Partial<Comment> = {}): Comment => ({
  id,
  by: 'contributor',
  at,
  text: 'text of ' + id,
  ...over,
});

const card = (comments: Comment[] = [], resolved = false, over: Partial<Card> = {}): Card => ({
  id: 'c1',
  x: 0,
  y: 0,
  title: 'C1',
  desc: '',
  done: false,
  tags: [],
  ...(comments.length ? { comments } : {}),
  ...(resolved ? { commentsResolved: true as const } : {}),
  num: 1,
  ...over,
});

const doc = (...cards: Card[]): BoardDoc => ({
  name: 'Plan',
  createdAt: 1000,
  cards,
  seq: cards.length,
  frames: [],
  links: [],
});

/** The merged card c1, after clean() as the caller does. */
function merged(base: Card | null, local: Card, remote: Card, prefer: Prefer): Card {
  const result = mergeBoards(
    base && deepFreeze(doc(base)),
    deepFreeze(doc(local)),
    deepFreeze(doc(remote)),
    prefer,
  );
  const raw = result.cards[0] as Card;
  // The merge itself leaves no empty list and no lone resolved behind.
  expect('comments' in raw && !raw.comments?.length).toBe(false);
  return clean(result).cards[0] as Card;
}

const ids = (c: Card): string[] => (c.comments ?? []).map((k) => k.id);

/** Both ways round: each side plays `one` once, under both preferences. */
function bothWays(
  base: Card | null,
  one: Card,
  two: Card,
  check: (c: Card, label: string) => void,
): void {
  for (const p of PREFERS) {
    check(merged(base, one, two, p), `one is local, prefer ${p}`);
    check(merged(base, two, one, p), `one is remote, prefer ${p}`);
  }
}

const A = said('a', 100, { by: 'author' });
const B = said('b', 150);

describe('the list', () => {
  it('keeps a comment from each side, in order of at', () => {
    const base = card([A]);
    bothWays(base, card([A, said('l', 300)]), card([A, said('r', 200)]), (c, label) => {
      expect(ids(c), label).toEqual(['a', 'r', 'l']);
      expect(c.comments?.[1], label).toEqual(said('r', 200));
    });
  });

  it('keeps a first comment from each side on a card that had none', () => {
    bothWays(card(), card([said('l', 20)]), card([said('r', 10)]), (c, label) => {
      expect(ids(c), label).toEqual(['r', 'l']);
    });
  });

  it('unions and sorts with no base', () => {
    bothWays(null, card([A, said('l', 300)]), card([B, said('r', 200)]), (c, label) => {
      expect(ids(c), label).toEqual(['a', 'b', 'r', 'l']);
    });
  });

  it.each(PREFERS)('puts the preferred side first on a tie (prefer %s)', (p) => {
    const c = merged(card([A]), card([A, said('l', 200)]), card([A, said('r', 200)]), p);
    expect(ids(c)).toEqual(p === 'local' ? ['a', 'l', 'r'] : ['a', 'r', 'l']);
  });

  it('drops a comment one side deleted and the other left alone', () => {
    bothWays(card([A, B]), card([B]), card([A, B, said('n', 200)]), (c, label) => {
      expect(ids(c), label).toEqual(['b', 'n']);
    });
  });

  it.each(PREFERS)('deleted here, edited there: the preferred side decides (%s)', (p) => {
    const c = merged(card([A, B]), card([A]), card([A, { ...B, text: 'edited' }]), p);
    expect(ids(c)).toEqual(p === 'local' ? ['a'] : ['a', 'b']);
  });

  it('takes the text edited on one side', () => {
    bothWays(card([A, B]), card([A, { ...B, text: 'edited' }]), card([A, B]), (c, label) => {
      expect(c.comments?.[1]?.text, label).toBe('edited');
    });
  });

  it.each(PREFERS)('a text edited on both sides goes to the preferred one (%s)', (p) => {
    const c = merged(card([B]), card([{ ...B, text: 'L' }]), card([{ ...B, text: 'R' }]), p);
    expect(c.comments).toEqual([{ ...B, text: p === 'local' ? 'L' : 'R' }]);
  });

  it('leaves both keys out when every comment is deleted', () => {
    bothWays(card([A]), card(), card([A]), (c, label) => {
      expect('comments' in c, label).toBe(false);
    });
    bothWays(card([A, B]), card([A]), card([B]), (c, label) => {
      expect('comments' in c, label).toBe(false);
    });
  });

  it('leaves the other changes of each side to the card merge', () => {
    const local = card([A, B], false, { title: 'Mine' });
    const remote = card([A], false, { desc: 'Theirs' });
    bothWays(card([A]), local, remote, (c, label) => {
      expect([c.title, c.desc, ids(c)], label).toEqual(['Mine', 'Theirs', ['a', 'b']]);
    });
  });
});

describe('commentsResolved', () => {
  const open = card([A, B]);
  const done = card([A, B], true);
  const N = said('n', 500);
  const M = said('m', 600);

  const expectResolved =
    (want: boolean, list: string[]) =>
    (c: Card, label: string): void => {
      expect(c.commentsResolved ?? false, label).toBe(want);
      expect('commentsResolved' in c, label).toBe(want);
      expect(ids(c), label).toEqual(list);
    };

  it('is taken from the side that resolved', () => {
    bothWays(open, done, open, expectResolved(true, ['a', 'b']));
  });

  it('is dropped when the other side commented meanwhile', () => {
    bothWays(open, done, card([A, B, N]), expectResolved(false, ['a', 'b', 'n']));
  });

  it('stays when both resolve', () => {
    bothWays(open, done, done, expectResolved(true, ['a', 'b']));
  });

  it('stays when both resolve and one of them holds every comment', () => {
    bothWays(open, card([A, B, N], true), done, expectResolved(true, ['a', 'b', 'n']));
  });

  it('is dropped when both resolve but neither saw the other’s comment', () => {
    bothWays(
      open,
      card([A, B, N], true),
      card([A, B, M], true),
      expectResolved(false, ['a', 'b', 'n', 'm']),
    );
  });

  it('is dropped when a side reopens by commenting', () => {
    bothWays(done, card([A, B, N]), done, expectResolved(false, ['a', 'b', 'n']));
  });

  it('is dropped when a side reopens without commenting', () => {
    bothWays(done, open, done, expectResolved(false, ['a', 'b']));
  });

  it('stays when a side deletes a comment of a resolved conversation', () => {
    bothWays(done, card([A], true), done, expectResolved(true, ['a']));
  });

  it('stays when one side resolves and the other deletes a comment', () => {
    bothWays(open, done, card([A]), expectResolved(true, ['a']));
  });

  it('stays when the other side only edited a comment: nothing new was said', () => {
    const edited = card([A, { ...B, text: 'edited' }]);
    bothWays(open, done, edited, expectResolved(true, ['a', 'b']));
  });

  it('goes with the comments when one side deletes them all and the other resolves', () => {
    bothWays(open, done, card(), (c, label) => {
      expect('comments' in c || 'commentsResolved' in c, label).toBe(false);
    });
  });

  it('with no base, stays only if the resolved side holds everything', () => {
    bothWays(null, done, open, expectResolved(true, ['a', 'b']));
    bothWays(null, done, card([A, B, N]), expectResolved(false, ['a', 'b', 'n']));
    bothWays(null, card([A, B, N], true), open, expectResolved(true, ['a', 'b', 'n']));
  });
});

describe('cards without comments merge as before', () => {
  it.each(PREFERS)('no comment key appears (prefer %s)', (p) => {
    const base = card([], false);
    const c = merged(base, card([], false, { title: 'L' }), card([], false, { desc: 'R' }), p);
    expect(JSON.stringify(c)).toBe(
      '{"id":"c1","x":0,"y":0,"title":"L","desc":"R","done":false,"tags":[],"num":1}',
    );
  });
});

// ---------------------------------------------------------------------------

/** What one side does to the base card: adds comments of its own, and may resolve. */
function side(rng: Rng, base: readonly Comment[], name: string, resolved: boolean): Card {
  let at = base.at(-1)?.at ?? 0;
  const added = Array.from({ length: rng.int(4) }, (_, i) => said(name + i, (at += rng.int(3))));
  // A new comment reopens; resolving comes after it.
  const res = rng.chance(0.4) || (resolved && !added.length);
  return card([...base, ...added], res);
}

describe('property: nothing said is lost', () => {
  it('every comment of either side is in the result once, in order of at', () => {
    const rng = makeRng(0x24a4);
    let dropped = 0;
    let kept = 0;
    for (let i = 0; i < 300; i++) {
      let at = 0;
      const list = Array.from({ length: rng.int(4) }, (_, k) => said('b' + k, (at += rng.int(4))));
      const resolved = list.length > 0 && rng.chance(0.4);
      const base = card(list, resolved);
      const local = side(rng, list, 'l', resolved);
      const remote = side(rng, list, 'r', resolved);
      const all = [...new Set([...ids(local), ...ids(remote)])].sort();
      for (const p of PREFERS) {
        const c = merged(rng.chance(0.2) ? null : base, local, remote, p);
        expect(ids(c).sort(), `case ${i} ${p}`).toEqual(all);
        const times = (c.comments ?? []).map((k) => k.at);
        expect(times, `case ${i} ${p}`).toEqual([...times].sort((a, b) => a - b));
        if (c.commentsResolved) {
          kept++;
          expect(
            [local, remote].some(
              (s) => s.commentsResolved && all.every((id) => ids(s).includes(id)),
            ),
            `case ${i} ${p}`,
          ).toBe(true);
        } else if (local.commentsResolved || remote.commentsResolved) dropped++;
      }
    }
    expect(kept).toBeGreaterThan(20);
    expect(dropped).toBeGreaterThan(20);
  });
});
