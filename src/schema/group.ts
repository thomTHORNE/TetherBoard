// Cleaning a stored grouping (docs/board-format.md section 11). Never throws
// and never changes its source, whatever another writer stored.
import type { Fields, GroupDoc, Sheet } from './types';

const NAME_MAX = 80;

// Only strings count: String() of a stored object can throw.
function text(v: unknown, fallback: string): string {
  return ((typeof v === 'string' && v.trim()) || fallback).slice(0, NAME_MAX);
}

/**
 * A stored grouping as the app uses and writes it: entries without a usable
 * board id are dropped, and a repeated board keeps its first place. Whether
 * the boards exist is not checked here (groups/groups.ts).
 */
export function cleanGroup(d: unknown): GroupDoc {
  const src = (d || {}) as Fields;
  const seen = new Set<string>();
  const sheets: Sheet[] = [];
  (Array.isArray(src.sheets) ? (src.sheets as unknown[]) : []).forEach((s) => {
    const { id, name } = (s || {}) as Fields;
    if (typeof id !== 'string' || !id || seen.has(id)) return;
    seen.add(id);
    sheets.push({ id, name: text(name, 'Untitled sheet') });
  });
  const at = src.createdAt;
  return {
    name: text(src.name, 'Untitled board'),
    createdAt: typeof at === 'number' && Number.isFinite(at) ? at : 0,
    sheets,
  };
}
