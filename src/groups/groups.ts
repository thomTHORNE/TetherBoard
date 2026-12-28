// Groupings: which boards are sheets of which board
// (docs/proposals/board-sheets.md section 3). Pure: no DOM, no state.
import { cleanGroup } from '../schema/group';
import type { GroupDoc, GroupEntry, Sheet } from '../schema/types';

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

/** A row of the boards list: a grouping with its sheets, or a board that is in none. */
export type ListEntry<B> = { group: GroupEntry } | { board: B };

/** The boards list: a grouping stands once, where the first of its sheets in `boards` stood. */
export function listEntries<B extends { id: string }>(
  boards: readonly B[],
  groups: readonly GroupEntry[],
): ListEntry<B>[] {
  const of = new Map(groups.flatMap((g) => g.sheets.map((s) => [s.id, g] as const)));
  const done = new Set<GroupEntry>();
  return boards.flatMap((board): ListEntry<B>[] => {
    const group = of.get(board.id);
    if (!group) return [{ board }];
    if (done.has(group)) return [];
    done.add(group);
    return [{ group }];
  });
}

/** The sheet to open when `gone` is deleted: the one after it in its grouping, else the one before. */
export function sheetAfter(
  groups: ReadonlyMap<string, GroupEntry>,
  hasBoard: (id: string) => boolean,
  gone: string,
): string | undefined {
  const ids = visibleGroups(groups, (id) => id === gone || hasBoard(id))
    .map((g) => g.sheets.map((s) => s.id))
    .find((sheets) => sheets.includes(gone));
  if (!ids) return undefined;
  const at = ids.indexOf(gone);
  return ids[at + 1] ?? ids[at - 1];
}

/** The grouping without a sheet. */
export function withoutSheet(g: GroupDoc, id: string): GroupDoc {
  return { ...g, sheets: g.sheets.filter((s) => s.id !== id) };
}

/** The grouping with a sheet renamed. */
export function renameSheet(g: GroupDoc, id: string, name: string): GroupDoc {
  return { ...g, sheets: g.sheets.map((s) => (s.id === id ? { ...s, name } : s)) };
}

/** The grouping with sheet `id` just before sheet `before`, or last when that is null or gone. */
export function moveSheet(g: GroupDoc, id: string, before: string | null): GroupDoc {
  const sheet = g.sheets.find((s) => s.id === id);
  if (!sheet || before === id) return g;
  const sheets = g.sheets.filter((s) => s.id !== id);
  const at = sheets.findIndex((s) => s.id === before);
  sheets.splice(at < 0 ? sheets.length : at, 0, sheet);
  return { ...g, sheets };
}

/**
 * The grouping as a form left it. `shown`: the sheets the form was opened
 * with. A sheet it never showed (added meanwhile elsewhere, or hidden) stays, last.
 */
export function applyForm(
  g: GroupDoc,
  name: string,
  sheets: readonly Sheet[],
  shown: readonly string[],
): GroupDoc {
  const known = new Set([...shown, ...sheets.map((s) => s.id)]);
  return { ...g, name, sheets: [...sheets, ...g.sheets.filter((s) => !known.has(s.id))] };
}

// "Auburn [visual]" as its two parts.
const BRACKETS = /^(.*\S)\s*\[\s*([^[\]]*\S)\s*\]\s*$/;

/** The board name to suggest when grouping starts from the board `name`. */
export function suggestBoardName(name: string): string {
  return BRACKETS.exec(name)?.[1] ?? name;
}

/** The sheet name to suggest for the board `name` under the board `group`. */
export function suggestSheetName(name: string, group: string): string {
  const m = BRACKETS.exec(name);
  if (!m || m[1]?.toLowerCase() !== group.trim().toLowerCase()) return name;
  const part = m[2] ?? name;
  return part.charAt(0).toUpperCase() + part.slice(1);
}
