/**
 * The element matching `selector`, checked against the expected type. v1's `$`
 * returned null for a missing element and failed later on first use; the
 * markup is static, so this throws only where v1 would also have broken.
 */
export function query<T extends Element>(selector: string, type: new () => T): T {
  const el = document.querySelector(selector);
  if (!(el instanceof type)) throw new Error('Missing element ' + selector);
  return el;
}
