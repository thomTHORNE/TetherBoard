// Small builders for the comment tests (docs/specs/comments.md section 2).
// Plain literals, not clean(): a test states exactly the keys it means.
import type { Card, Comment } from '../../../src/schema/types';

export const comment = (id: string, at: number, over: Partial<Comment> = {}): Comment => ({
  id,
  by: 'contributor',
  at,
  text: 'text of ' + id,
  ...over,
});

/** A comment by the Author. */
export const mine = (id: string, at: number, over: Partial<Comment> = {}): Comment =>
  comment(id, at, { by: 'author', ...over });

export const card = (id: string, over: Partial<Card> = {}): Card => ({
  id,
  x: 0,
  y: 0,
  title: id.toUpperCase(),
  desc: '',
  done: false,
  tags: [],
  num: 1,
  ...over,
});

export const idsOf = (c: Card): string[] => (c.comments ?? []).map((k) => k.id);

/** Neither key is left behind, not even as undefined. */
export const hasNoCommentKeys = (c: Card): boolean =>
  !('comments' in c) && !('commentsResolved' in c);
