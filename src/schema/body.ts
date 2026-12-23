import { clean } from './clean';
import { lockOf } from '../lock/lock';
import type { BoardMeta, Fields } from './types';

/** A board's display name: trimmed, 'Untitled board' if blank, cut to 80 characters. */
export function nameOf(d: unknown): string {
  // v1-quirk: the cut comes after the trim, so it can leave a trailing space or
  // split a surrogate pair; a non-string name goes through String().
  return (String((d && (d as Fields).name) || '').trim() || 'Untitled board').slice(0, 80);
}

/**
 * The persisted body: JSON of `{ name, createdAt, ...clean(s) }`, with
 * `"lock": true` last when locked. Key order is behaviour: saves and the
 * remote filter compare these strings. `lock` defaults to the stored body's
 * own, so a caller that passes a stored document keeps it; the open board
 * passes its meta's, as `state` never holds it.
 */
export function bodyOf(name: string, createdAt: unknown, s: unknown, lock = lockOf(s)): string {
  // `as number` only satisfies the checker: unary plus is v1's coercion
  // ('5' → 5, '' → 0, true → 1, NaN → 0) and throws on a BigInt, Number() would not.
  const body = { name, createdAt: +(createdAt as number) || 0, ...clean(s) };
  return JSON.stringify(lock ? { ...body, lock: true } : body);
}

/** The meta of a stored document: its name, createdAt and lock, as the open board holds them. */
export function metaOf(d: unknown): BoardMeta {
  // `as number` only satisfies the checker: unary plus is v1's coercion and
  // throws on a BigInt or a Symbol.
  const meta: BoardMeta = { name: nameOf(d), createdAt: +((d as Fields).createdAt as number) || 0 };
  if (lockOf(d)) meta.lock = true;
  return meta;
}

/** bodyOf() for a stored document, as the remote filter compares it with the last saved body. */
export function remoteBody(d: unknown): string {
  return bodyOf(nameOf(d), d && (d as Fields).createdAt, d);
}
