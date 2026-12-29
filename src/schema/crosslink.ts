// Cleaning a stored link between boards (docs/board-format.md section 12).
// Never throws and never changes its source, whatever another writer stored.
import type { CrosslinkDoc, CrosslinkEnd, Fields, LinkDir } from './types';

const TITLE_MAX = 80;
const LABEL_MAX = 60;

// Only strings count: String() of a stored object can throw.
const text = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

const isDir = (v: unknown): v is LinkDir => v === 'forward' || v === 'both' || v === 'none';

function cleanEnd(v: unknown): CrosslinkEnd | null {
  const { board, card, num, title } = (v || {}) as Fields;
  if (typeof board !== 'string' || !board || typeof card !== 'string' || !card) return null;
  const n = typeof num === 'number' && Number.isInteger(num) && num > 0 ? num : 0;
  return { board, card, num: n, title: text(title, TITLE_MAX) };
}

/**
 * A stored link as the app uses and writes it, or null when it can't be one:
 * an end is missing, or both are on one board. Whether the cards exist is not
 * checked here (crosslinks/crosslinks.ts).
 */
export function cleanCrosslink(d: unknown): CrosslinkDoc | null {
  const src = (d || {}) as Fields;
  const a = cleanEnd(src.a);
  const b = cleanEnd(src.b);
  if (!a || !b || a.board === b.board) return null;
  const label = text(src.label, LABEL_MAX);
  const at = src.createdAt;
  return {
    a,
    b,
    dir: isDir(src.dir) ? src.dir : 'none',
    ...(label ? { label } : {}),
    createdAt: typeof at === 'number' && Number.isFinite(at) ? at : 0,
  };
}
