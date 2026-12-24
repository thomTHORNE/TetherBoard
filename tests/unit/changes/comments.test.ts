// The change inbox's comment ops (docs/specs/comments.md section 3): addComment
// and editComment, and what an agent still can't do. Inputs are deep-frozen.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyChange, parseChange, targetsOf } from '../../../src/changes/changes';
import { clean } from '../../../src/schema/clean';
import type { Board, Comment } from '../../../src/schema/types';
import { deepFreeze } from '../shared/common';
import {
  AT,
  META,
  bad,
  board,
  bodyBytes,
  cardOf,
  ok,
  run,
  type Outcome,
  type Raw,
} from './fixtures';

const T = Date.parse(AT);
const NOW = T + 60_000;

const MINE: Comment = { id: 'a1', by: 'author', at: T - 2000, text: 'Is 14 days enough?' };
const THEIRS: Comment = { id: 'k1', by: 'contributor', at: T - 1000, text: 'Probably not.' };

const withComments = (b: Board, id: string, comments: Comment[], resolved = false): Board =>
  clean({
    ...b,
    cards: b.cards.map((c) =>
      c.id === id ? { ...c, comments, ...(resolved ? { commentsResolved: true } : {}) } : c,
    ),
  });

/** The base board with one Author and one Contributor comment on c1. */
const talk = (resolved = false): Board => withComments(board(), 'c1', [MINE, THEIRS], resolved);

const add = (card: string, id: string, text = 'A reply', extra: Raw = {}): Raw => ({
  op: 'addComment',
  card,
  comment: { id, text, ...extra },
});
const edit = (card: string, id: string, text: string): Raw => ({
  op: 'editComment',
  card,
  id,
  text,
});

/** As run(), with the change's own `at` and the time it is applied. */
function runAt(b: Board, ops: readonly unknown[], at: string, now?: number): Outcome {
  const parsed = parseChange('c1', deepFreeze({ v: 1, at, ops: [...ops] }));
  if (!parsed.ok) throw new Error(`does not parse: ${JSON.stringify(parsed.error)}`);
  return applyChange(deepFreeze(b), deepFreeze({ ...META }), deepFreeze(parsed.change), now);
}

/** `at` of the comment `add('c1', 'n')` writes. */
function writtenAt(b: Board, at: string, now?: number): number | undefined {
  const r = runAt(b, [add('c1', 'n')], at, now);
  if (!r.ok) throw new Error(`rejected: ${JSON.stringify(r.error)}`);
  return cardOf(r.board, 'c1').comments?.find((c) => c.id === 'n')?.at;
}

describe('addComment', () => {
  it('appends a Contributor comment with the change’s own time', () => {
    const r = runAt(talk(), [add('c1', 'n', '  Not for **teams**.  ')], AT, NOW);
    if (!r.ok) throw new Error(r.error.reason);
    expect(r.noop).toBe(false);
    expect(cardOf(r.board, 'c1').comments).toEqual([
      MINE,
      THEIRS,
      { id: 'n', by: 'contributor', at: T, text: '  Not for **teams**.  ' },
    ]);
    expect(r.board.cards.filter((c) => c.comments)).toHaveLength(1);
  });

  it('writes the keys in the saved order', () => {
    const r = ok(board(), [add('c1', 'n', 'Hi')]);
    expect(JSON.stringify(cardOf(r.board, 'c1').comments)).toBe(
      `[{"id":"n","by":"contributor","at":${T},"text":"Hi"}]`,
    );
    expect(Object.keys(cardOf(r.board, 'c1'))).toEqual(
      expect.arrayContaining(['tags', 'comments', 'num']),
    );
  });

  it('ignores the by, at and unknown keys the op gives', () => {
    const op = { ...add('c1', 'n', 'Hi', { by: 'author', at: 5, extra: 1 }), by: 'author', at: 5 };
    const r = ok(board(), [op]);
    expect(cardOf(r.board, 'c1').comments).toEqual([
      { id: 'n', by: 'contributor', at: T, text: 'Hi' },
    ]);
  });

  it('accepts a text of exactly 4000', () => {
    const r = ok(board(), [add('c1', 'n', 'x'.repeat(4000))]);
    expect(cardOf(r.board, 'c1').comments?.[0]?.text).toBe('x'.repeat(4000));
  });

  it('reopens a resolved conversation', () => {
    const before = talk(true);
    const r = ok(before, [add('c1', 'n')]);
    expect('commentsResolved' in cardOf(r.board, 'c1')).toBe(false);
    expect(cardOf(r.board, 'c1').comments).toHaveLength(3);
  });

  it('keeps the order of two comments in one change', () => {
    const r = ok(board(), [add('c1', 'z'), add('c1', 'y')]);
    expect(cardOf(r.board, 'c1').comments?.map((c) => c.id)).toEqual(['z', 'y']);
  });

  it('goes on a card added earlier in the same change', () => {
    const r = ok(board(), [{ op: 'addCard', card: { id: 'n1' } }, add('n1', 'n', 'Why this card')]);
    expect(cardOf(r.board, 'n1').comments).toEqual([
      { id: 'n', by: 'contributor', at: T, text: 'Why this card' },
    ]);
  });

  it.each(['a1', 'k1'])('does nothing when %s is on the card already, not even reopen', (id) => {
    const before = talk(true);
    const r = ok(before, [add('c1', id, 'another text')]);
    expect(r.noop).toBe(true);
    expect(r.board).toEqual(before);
    expect(cardOf(r.board, 'c1').commentsResolved).toBe(true);
    expect(cardOf(r.board, 'c1').comments).toEqual([MINE, THEIRS]);
  });

  it('takes an id that another card holds', () => {
    const r = ok(talk(), [add('c2', 'a1')]);
    expect(cardOf(r.board, 'c2').comments?.map((c) => c.id)).toEqual(['a1']);
  });

  it('gives the same board when the same change is applied twice', () => {
    const ops = [add('c1', 'n', 'Once'), add('c2', 'm', 'Also once')];
    const once = runAt(talk(true), ops, AT, NOW);
    if (!once.ok) throw new Error(once.error.reason);
    const twice = runAt(once.board, ops, AT, NOW + 5000);
    if (!twice.ok) throw new Error(twice.error.reason);
    expect(twice.noop).toBe(true);
    expect(JSON.stringify(twice.board)).toBe(JSON.stringify(once.board));
    expect(cardOf(twice.board, 'c1').comments).toHaveLength(3);
  });

  it('rejects a missing card, and the whole change with it', () => {
    expect(bad(board(), [add('nope', 'n')])).toEqual({ op: 0, reason: 'no such card' });
    expect(bad(board(), [add('c1', 'n'), add('nope', 'm')])).toEqual({
      op: 1,
      reason: 'no such card',
    });
  });

  it('counts the comment towards the board size', () => {
    const empty = withComments(board(), 'c1', []);
    const room = 200_000 - bodyBytes(empty) - 1000;
    const full = clean({
      ...empty,
      cards: empty.cards.map((c) => (c.id === 'c3' ? { ...c, desc: 'x'.repeat(room) } : c)),
    });
    expect(ok(full, [add('c1', 'n', 'short')]).noop).toBe(false);
    expect(bad(full, [add('c1', 'n', 'y'.repeat(4000))])).toEqual({
      op: -1,
      reason: 'board too large',
    });
  });
});

describe('at of an agent comment', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('is the change’s own time when that is past', () => {
    expect(writtenAt(board(), AT, NOW)).toBe(T);
  });

  it('is never later than now', () => {
    expect(writtenAt(board(), '2099-01-01T00:00:00Z', NOW)).toBe(NOW);
  });

  it.each(['', 'soon', 'yesterday at noon'])('is now when the change’s at is %j', (at) => {
    expect(writtenAt(board(), at, NOW)).toBe(NOW);
  });

  it('is never earlier than the card’s last comment', () => {
    expect(writtenAt(talk(), '2020-01-01T00:00:00Z', NOW)).toBe(THEIRS.at);
  });

  it('stays at the last comment even when that is later than now', () => {
    const later = withComments(board(), 'c1', [{ ...THEIRS, at: NOW + 1000 }]);
    expect(writtenAt(later, AT, NOW)).toBe(NOW + 1000);
  });

  it('uses the current time when no now is given', () => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW);
    expect(writtenAt(board(), '2099-01-01T00:00:00Z')).toBe(NOW);
    expect(writtenAt(board(), 'soon')).toBe(NOW);
    expect(writtenAt(board(), AT)).toBe(T);
  });
});

describe('editComment', () => {
  it('changes the text of a Contributor comment and nothing else', () => {
    const before = talk(true);
    const r = ok(before, [edit('c1', 'k1', 'Probably **not** for teams.')]);
    expect(r.noop).toBe(false);
    expect(cardOf(r.board, 'c1').comments).toEqual([
      MINE,
      { ...THEIRS, text: 'Probably **not** for teams.' },
    ]);
    expect(cardOf(r.board, 'c1').commentsResolved).toBe(true);
  });

  it('does nothing for the same text, so a repeat is harmless', () => {
    const before = talk();
    const same = ok(before, [edit('c1', 'k1', THEIRS.text)]);
    expect(same.noop).toBe(true);
    expect(same.board).toEqual(before);
    const once = ok(talk(), [edit('c1', 'k1', 'new')]);
    const twice = ok(once.board, [edit('c1', 'k1', 'new')]);
    expect(twice.noop).toBe(true);
    expect(cardOf(twice.board, 'c1').comments?.[1]?.text).toBe('new');
  });

  it('edits a comment added earlier in the same change', () => {
    const r = ok(board(), [add('c1', 'n', 'draft'), edit('c1', 'n', 'final')]);
    expect(cardOf(r.board, 'c1').comments?.[0]?.text).toBe('final');
  });

  it('rejects a missing card and a missing comment', () => {
    expect(bad(talk(), [edit('nope', 'k1', 'x')])).toEqual({ op: 0, reason: 'no such card' });
    expect(bad(talk(), [edit('c1', 'zz', 'x')])).toEqual({ op: 0, reason: 'no such comment' });
    expect(bad(talk(), [edit('c2', 'k1', 'x')])).toEqual({ op: 0, reason: 'no such comment' });
  });

  it('rejects an Author comment with "not yours", and the whole change with it', () => {
    expect(bad(talk(), [edit('c1', 'a1', 'Words the user never wrote')])).toEqual({
      op: 0,
      reason: 'not yours',
    });
    expect(bad(talk(), [edit('c1', 'k1', 'fine'), edit('c1', 'a1', 'not fine')])).toEqual({
      op: 1,
      reason: 'not yours',
    });
  });
});

describe('parsing', () => {
  const reason = (op: unknown): string => bad(talk(), [op]).reason;

  it.each([
    ['card missing', { op: 'addComment', comment: { id: 'n', text: 't' } }, 'card'],
    ['card a number', { op: 'addComment', card: 1, comment: { id: 'n', text: 't' } }, 'card'],
    ['comment missing', { op: 'addComment', card: 'c1' }, 'comment'],
    ['comment a string', { op: 'addComment', card: 'c1', comment: 'hi' }, 'comment'],
    ['comment a list', { op: 'addComment', card: 'c1', comment: [] }, 'comment'],
    ['comment without id', { op: 'addComment', card: 'c1', comment: { text: 't' } }, 'comment'],
    [
      'comment id a number',
      { op: 'addComment', card: 'c1', comment: { id: 1, text: 't' } },
      'comment',
    ],
    ['comment without text', { op: 'addComment', card: 'c1', comment: { id: 'n' } }, 'comment'],
    [
      'comment text a number',
      { op: 'addComment', card: 'c1', comment: { id: 'n', text: 5 } },
      'comment',
    ],
    ['edit without card', { op: 'editComment', id: 'k1', text: 't' }, 'card'],
    ['edit without id', { op: 'editComment', card: 'c1', text: 't' }, 'id'],
    ['edit id a number', { op: 'editComment', card: 'c1', id: 1, text: 't' }, 'id'],
    ['edit without text', { op: 'editComment', card: 'c1', id: 'k1' }, 'text'],
    ['edit text a number', { op: 'editComment', card: 'c1', id: 'k1', text: 5 }, 'text'],
  ])('bad field: %s', (_name, op, field) => {
    expect(reason(op)).toBe(`bad field: ${field}`);
  });

  it.each(['', '   ', '\n\t'])('rejects the blank text %j as bad field: text', (text) => {
    expect(reason(add('c1', 'n', text))).toBe('bad field: text');
    expect(reason(edit('c1', 'k1', text))).toBe('bad field: text');
  });

  it('rejects a text over 4000 rather than cutting it', () => {
    expect(reason(add('c1', 'n', 'x'.repeat(4001)))).toBe('comment too long');
    expect(reason(edit('c1', 'k1', 'x'.repeat(4001)))).toBe('comment too long');
    expect(run(talk(), [edit('c1', 'k1', 'x'.repeat(4000))]).ok).toBe(true);
  });
});

describe('an agent can’t write as the Author, or delete, resolve or reopen', () => {
  const forged = [{ id: 'f', by: 'author', at: 1, text: 'I approve.' }];

  it('addCard ignores both keys in the card', () => {
    const r = ok(board(), [
      { op: 'addCard', card: { id: 'n1', comments: forged, commentsResolved: true } },
    ]);
    const c = cardOf(r.board, 'n1');
    expect('comments' in c).toBe(false);
    expect('commentsResolved' in c).toBe(false);
  });

  it('addCard of a card that exists leaves its comments alone', () => {
    const before = talk();
    const r = ok(before, [
      { op: 'addCard', card: { id: 'c1', comments: forged, commentsResolved: true } },
    ]);
    expect(r.noop).toBe(true);
    expect(cardOf(r.board, 'c1').comments).toEqual([MINE, THEIRS]);
    expect('commentsResolved' in cardOf(r.board, 'c1')).toBe(false);
  });

  it('removing a card and adding it again in one change brings back no forged comment', () => {
    const r = ok(talk(), [
      { op: 'removeCard', id: 'c1' },
      { op: 'addCard', card: { id: 'c1', comments: forged } },
    ]);
    expect(cardOf(r.board, 'c1').comments).toEqual([MINE, THEIRS]);
  });

  it.each(['comments', 'commentsResolved'])('patchCard can’t set or unset %s', (key) => {
    const set = { op: 'patchCard', id: 'c1', set: { [key]: key === 'comments' ? forged : true } };
    expect(bad(talk(true), [set]).reason).toBe(`field not allowed: ${key}`);
    expect(bad(talk(true), [{ op: 'patchCard', id: 'c1', unset: [key] }]).reason).toBe(
      `field not allowed: ${key}`,
    );
  });

  it.each(['deleteComment', 'removeComment', 'resolveComments', 'reopenComments'])(
    'there is no op %s',
    (op) => {
      expect(bad(talk(), [{ op, card: 'c1', id: 'k1' }]).reason).toBe('bad op');
    },
  );

  it('the other card ops keep comments and resolved', () => {
    const r = ok(talk(true), [
      { op: 'patchCard', id: 'c1', set: { title: 'New title', x: 90 } },
      { op: 'setStatus', id: 'c1', status: 'done' },
      { op: 'addTag', card: 'c1', tag: { id: 't', label: 'x', prop: 'custom' } },
    ]);
    expect(cardOf(r.board, 'c1').comments).toEqual([MINE, THEIRS]);
    expect(cardOf(r.board, 'c1').commentsResolved).toBe(true);
  });
});

describe('targetsOf', () => {
  it.each([add('k', 'n'), edit('k', 'n', 'x')])('$op touches its card only', (op) => {
    const r = parseChange('c1', deepFreeze({ v: 1, at: AT, ops: [op] }));
    if (!r.ok) throw new Error(r.error.reason);
    const t = targetsOf(r.change);
    expect([...t.cards]).toEqual(['k']);
    expect([t.links.size, t.frames.size, t.lanes.size]).toEqual([0, 0, 0]);
  });
});

describe('a card removed and added again under its id in one change', () => {
  const remove: Raw = { op: 'removeCard', id: 'c1' };
  const again: Raw = { op: 'addCard', card: { id: 'c1', title: 'Rewritten' } };

  it.each([false, true])('keeps its conversation (resolved: %s)', (resolved) => {
    const c = cardOf(ok(talk(resolved), [remove, again]).board, 'c1');
    expect(c.title).toBe('Rewritten');
    expect(c.comments).toEqual([MINE, THEIRS]);
    expect(c.commentsResolved).toBe(resolved ? true : undefined);
  });

  it('ignores comments the new card brings, and a comment added after it goes last', () => {
    const own = { ...again, card: { id: 'c1', comments: [{ ...MINE, text: 'forged' }] } };
    const c = cardOf(ok(talk(), [remove, own, add('c1', 'n')]).board, 'c1');
    expect(c.comments?.map((k) => k.id)).toEqual(['a1', 'k1', 'n']);
    expect(c.comments?.[0]).toEqual(MINE);
  });

  it('gives nothing to a card with another id', () => {
    const r = ok(talk(), [remove, { op: 'addCard', card: { id: 'zz' } }]);
    expect(cardOf(r.board, 'zz').comments).toBeUndefined();
  });
});
