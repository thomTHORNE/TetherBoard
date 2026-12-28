// Groupings: which boards are sheets of which board
// (docs/proposals/board-sheets.md section 3). Pure: no DOM, no state.
import { cleanGroup } from '../schema/group';
import type { GroupDoc, GroupEntry } from '../schema/types';

/** Stored groupings by id, each cleaned. */
export function groupsFrom(
  docs: Iterable<readonly [id: string, data: unknown]>,
): Map<string, GroupEntry> {
  const out = new Map<string, GroupEntry>();
  for (const [id, data] of docs) out.set(id, { id, ...cleanGroup(data) });
  return out;
}

/**
 * The groupings as they hold: oldest first, each with the sheets whose board
 * exists and that no older grouping has. One can end up with no sheets.
 */
export function visibleGroups(
  groups: ReadonlyMap<string, GroupEntry>,
  hasBoard: (id: string) => boolean,
): GroupEntry[] {
  const taken = new Set<string>();
  return [...groups.values()]
    .sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1))
    .map((g) => {
      const sheets = g.sheets.filter((s) => hasBoard(s.id) && !taken.has(s.id));
      sheets.forEach((s) => taken.add(s.id));
      return { ...g, sheets };
    });
}

/** What to store for a changed grouping: cleaned, without boards that are gone; null when no sheet is left. */
export function groupToStore(g: GroupDoc, hasBoard: (id: string) => boolean): GroupDoc | null {
  const doc = cleanGroup(g);
  const sheets = doc.sheets.filter((s) => hasBoard(s.id));
  return sheets.length ? { ...doc, sheets } : null;
}
