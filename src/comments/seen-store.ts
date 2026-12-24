// What this viewer has seen, as kept under `tether-seen-v1-<boardId>`: card id
// to the Contributor comments seen there. Pure: text in, text out.
import { isRecord } from '../util/guards';
import type { Seen } from './comments';

/** Anything unreadable counts as nothing seen. A map, so an id such as `__proto__` is only an id. */
export function parseSeen(text: string | null): Map<string, Seen> {
  const out = new Map<string, Seen>();
  let v: unknown = null;
  try {
    v = JSON.parse(text ?? 'null');
  } catch {
    // Not ours, or cut short.
  }
  if (!isRecord(v)) return out;
  for (const [card, ids] of Object.entries(v)) {
    if (!isRecord(ids)) continue;
    const kept = Object.entries(ids).filter((e): e is [string, string] => typeof e[1] === 'string');
    if (kept.length) out.set(card, Object.fromEntries(kept));
  }
  return out;
}

/** The text to keep: only cards still on the board, so it doesn't grow for ever. */
export function seenText(seen: ReadonlyMap<string, Seen>, cards: ReadonlySet<string>): string {
  return JSON.stringify(Object.fromEntries([...seen].filter(([id]) => cards.has(id))));
}
