import { clean } from './clean';

/** A view of any value to read fields from; v1 reads fields off any truthy value. */
type Fields = { readonly [key: string]: unknown };

/** A board's display name: trimmed, 'Untitled board' if blank, cut to 80 characters. */
export function nameOf(d: unknown): string {
  // v1-quirk: the cut comes after the trim, so it can leave a trailing space or
  // split a surrogate pair; a non-string name goes through String().
  return (String((d && (d as Fields).name) || '').trim() || 'Untitled board').slice(0, 80);
}

/**
 * The persisted body: JSON of `{ name, createdAt, ...clean(s) }`. Key order is
 * behaviour: saves and the remote filter compare these strings.
 */
export function bodyOf(name: string, createdAt: unknown, s: unknown): string {
  // `as number` only satisfies the checker: unary plus is v1's coercion
  // ('5' → 5, '' → 0, true → 1, NaN → 0) and throws on a BigInt, Number() would not.
  return JSON.stringify({ name, createdAt: +(createdAt as number) || 0, ...clean(s) });
}

/** bodyOf() for a stored document, as the remote filter compares it with the last saved body. */
export function remoteBody(d: unknown): string {
  return bodyOf(nameOf(d), d && (d as Fields).createdAt, d);
}
