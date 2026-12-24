// addComment, editComment, deleteComment, resolveComments, reopenComments
// (docs/specs/comments.md section 2). Each mutates the card it is given and
// says whether it changed it.
import { describe, expect, it } from 'vitest';
import {
  addComment,
  deleteComment,
  editComment,
  reopenComments,
  resolveComments,
} from '../../../src/comments/comments';
import type { Card } from '../../../src/schema/types';
import { card, comment, hasNoCommentKeys, idsOf, mine } from './fixtures';

const two = (over: Partial<Card> = {}): Card =>
  card('c1', { comments: [mine('a', 100), comment('b', 200)], ...over });

/** Runs `change` and expects it to refuse: false, and the card exactly as before. */
function refused(c: Card, change: (c: Card) => boolean): void {
  const before = JSON.stringify(c);
  expect(change(c)).toBe(false);
  expect(JSON.stringify(c)).toBe(before);
}

describe('addComment', () => {
  it('starts the list on a card without comments', () => {
    const c = card('c1');
    expect(addComment(c, { id: 'a', by: 'author', text: 'Is 14 days enough?' }, 500)).toBe(true);
    expect(c.comments).toEqual([{ id: 'a', by: 'author', at: 500, text: 'Is 14 days enough?' }]);
    expect('commentsResolved' in c).toBe(false);
  });

  it('appends at the end and leaves the rest of the card alone', () => {
    const c = two();
    expect(addComment(c, { id: 'c', by: 'contributor', text: 'No.' }, 300)).toBe(true);
    expect(idsOf(c)).toEqual(['a', 'b', 'c']);
    expect(c.comments?.[2]).toEqual({ id: 'c', by: 'contributor', at: 300, text: 'No.' });
    expect({ ...c, comments: undefined }).toEqual({ ...two(), comments: undefined });
  });

  it.each(['', '   ', '\n\t '])('refuses the blank text %j and creates no key', (text) => {
    const c = card('c1');
    refused(c, (x) => addComment(x, { id: 'a', by: 'author', text }, 1));
    expect(hasNoCommentKeys(c)).toBe(true);
  });

  it('refuses an id already on the card, and does not reopen', () => {
    refused(two({ commentsResolved: true }), (c) =>
      addComment(c, { id: 'a', by: 'contributor', text: 'other' }, 900),
    );
  });

  it('keeps the text untrimmed and cuts it to 4000', () => {
    const c = card('c1');
    addComment(c, { id: 'a', by: 'author', text: '  spaced  \n' }, 1);
    addComment(c, { id: 'b', by: 'author', text: 'x'.repeat(4001) }, 2);
    expect(c.comments?.[0]?.text).toBe('  spaced  \n');
    expect(c.comments?.[1]?.text).toBe('x'.repeat(4000));
  });

  it.each([
    ['now is later', 250, 250],
    ['now is the same', 200, 200],
    ['now is earlier', 150, 200],
  ])('at is never before the last comment: %s', (_name, now, want) => {
    const c = two();
    addComment(c, { id: 'c', by: 'author', text: 't' }, now);
    expect(c.comments?.[2]?.at).toBe(want);
    expect(idsOf(c)).toEqual(['a', 'b', 'c']);
  });

  it('looks at the last comment in the list, not the latest one', () => {
    const c = card('c1', { comments: [comment('a', 500), comment('b', 100)] });
    addComment(c, { id: 'c', by: 'author', text: 't' }, 200);
    expect(c.comments?.[2]?.at).toBe(200);
  });

  it('reopens a resolved conversation by removing the key', () => {
    const c = two({ commentsResolved: true });
    expect(addComment(c, { id: 'c', by: 'author', text: 'but' }, 300)).toBe(true);
    expect('commentsResolved' in c).toBe(false);
  });
});

describe('editComment', () => {
  it('changes only the text: not at, order or resolved', () => {
    const c = two({ commentsResolved: true });
    expect(editComment(c, 'a', 'Is 30 days enough?')).toBe(true);
    expect(c.comments).toEqual([mine('a', 100, { text: 'Is 30 days enough?' }), comment('b', 200)]);
    expect(c.commentsResolved).toBe(true);
  });

  it('edits a Contributor comment too (who may edit what is the caller’s rule)', () => {
    const c = two();
    expect(editComment(c, 'b', 'new')).toBe(true);
    expect(c.comments?.[1]).toEqual(comment('b', 200, { text: 'new' }));
  });

  it('cuts the text to 4000', () => {
    const c = two();
    editComment(c, 'a', 'y'.repeat(5000));
    expect(c.comments?.[0]?.text).toBe('y'.repeat(4000));
  });

  it.each(['', '  ', '\n'])('refuses the blank text %j', (text) => {
    refused(two(), (c) => editComment(c, 'a', text));
  });

  it('refuses an unknown id, and a card without comments', () => {
    refused(two(), (c) => editComment(c, 'zz', 'new'));
    refused(card('c1'), (c) => editComment(c, 'a', 'new'));
  });

  it('refuses the same text, also when it is the same only after the cut', () => {
    refused(two(), (c) => editComment(c, 'a', 'text of a'));
    const long = card('c1', { comments: [mine('a', 1, { text: 'z'.repeat(4000) })] });
    refused(long, (c) => editComment(c, 'a', 'z'.repeat(4000) + 'more'));
  });

  it('takes a change of spacing only as a change', () => {
    const c = two();
    expect(editComment(c, 'a', 'text of a ')).toBe(true);
    expect(c.comments?.[0]?.text).toBe('text of a ');
  });
});

describe('deleteComment', () => {
  it('removes one and keeps the others in order', () => {
    const c = card('c1', { comments: [comment('a', 1), comment('b', 2), comment('c', 3)] });
    expect(deleteComment(c, 'b')).toBe(true);
    expect(idsOf(c)).toEqual(['a', 'c']);
  });

  it('leaves resolved while comments remain', () => {
    const c = two({ commentsResolved: true });
    expect(deleteComment(c, 'b')).toBe(true);
    expect(c.commentsResolved).toBe(true);
  });

  it.each([false, true])('removes both keys with the last comment (resolved %s)', (resolved) => {
    const c = card('c1', {
      comments: [comment('a', 1)],
      ...(resolved ? { commentsResolved: true as const } : {}),
    });
    expect(deleteComment(c, 'a')).toBe(true);
    expect(hasNoCommentKeys(c)).toBe(true);
  });

  it('refuses an unknown id, and a card without comments', () => {
    refused(two(), (c) => deleteComment(c, 'zz'));
    refused(card('c1'), (c) => deleteComment(c, 'a'));
  });
});

describe('resolveComments and reopenComments', () => {
  it('resolves once', () => {
    const c = two();
    expect(resolveComments(c)).toBe(true);
    expect(c.commentsResolved).toBe(true);
    expect(c.comments).toEqual(two().comments);
    refused(c, resolveComments);
  });

  it('does not resolve a card without comments', () => {
    const c = card('c1');
    refused(c, resolveComments);
    expect(hasNoCommentKeys(c)).toBe(true);
  });

  it('reopens once, by removing the key', () => {
    const c = two({ commentsResolved: true });
    expect(reopenComments(c)).toBe(true);
    expect('commentsResolved' in c).toBe(false);
    expect(c.comments).toEqual(two().comments);
    refused(c, reopenComments);
  });

  it('does not reopen a card without comments', () => {
    refused(card('c1'), reopenComments);
  });
});
