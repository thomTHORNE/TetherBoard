/**
 * A new 10-character id for a card, pin, frame, link, tag, board or stored
 * image. Uses crypto.randomUUID where the browser has it (secure contexts
 * only) and Math.random otherwise, as v1 did.
 */
export function uid(): string {
  return crypto.randomUUID
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
    : Math.random().toString(36).slice(2, 12);
}
