// Decisions of the sync engine that need no effects (v1's handleWriteError,
// the snapshot handler in startDb, startLocal, pickInitialBoard and
// sortedBoards). Timers, storage, status text and every write to app state
// stay with the caller, in v1's order.
import { clean } from '../schema/clean';
import { nameOf, remoteBody } from '../schema/body';
import type { BoardEntry, LocalStore } from '../schema/types';

/** A view of any value to read fields from; v1 reads fields off any truthy value. */
type Fields = { readonly [key: string]: unknown };

export type WriteErrorAction = 'read-only' | 'too-large' | 'retry';

/** What a failed write means: permission loss, a store cap, or try again. */
export function classifyWriteError(err: unknown): WriteErrorAction {
  // Read once, as v1 does (a throwing getter throws here too). Only an exact
  // string matches; anything else, including a missing code, is retried.
  const code = err && (err as Fields).code;
  // v1-quirk: an over-size document fails with invalid_argument and so goes
  // view-only instead of "too large" (bug 3).
  if (code === 'invalid_argument' || code === 'revoked' || code === 'not_granted') {
    return 'read-only';
  }
  if (code === 'quota_exceeded') return 'too-large';
  return 'retry';
}

/** The retry wait for a `Math.random()` draw: 1.5 to 3 s. Not clamped, as in v1. */
export function retryDelay(random: number): number {
  return 1500 + random * 1500;
}

/** Oldest first, then by name. */
export function compareBoards(a: BoardEntry, b: BoardEntry): number {
  return a.createdAt - b.createdAt || a.name.localeCompare(b.name);
}

/** The board to open first: the one in `#b-<id>`, else the last one opened, else the oldest. */
export function pickInitialBoard(
  hash: string,
  last: string | null,
  boards: ReadonlyMap<string, BoardEntry>,
): string | null {
  const m = hash.match(/^#b-([A-Za-z0-9_-]+)$/);
  // The group always matches when the pattern does.
  const fromHash = m ? (m[1] as string) : null;
  if (fromHash !== null && boards.has(fromHash)) return fromHash;
  if (last && boards.has(last)) return last;
  const first = [...boards.values()].sort(compareBoards)[0];
  // v1-quirk: the hash and last-board checks test map keys, but the fallback
  // returns the entry's `id`, and an empty-string id reads as "no board" to
  // the caller.
  return first ? first.id : null;
}

/** Before the first load, an empty cached snapshot is ignored: the server may still have boards. */
export function skipSnapshot(loaded: boolean, fromCache: boolean, empty: boolean): boolean {
  return !loaded && fromCache && empty;
}

/** A board-list entry for a stored body (a db document or a local-store value). */
export function entryFromDoc(id: string, data: unknown): BoardEntry {
  // A fresh {} per entry for a falsy body; any truthy value is kept as it is.
  const d = data || {};
  return {
    id,
    name: nameOf(d),
    // `as number` only satisfies the checker: unary plus is v1's coercion and
    // throws on a BigInt or a Symbol.
    createdAt: +((d as Fields).createdAt as number) || 0,
    data: d,
    unsaved: false,
  };
}

/**
 * The new board list for a snapshot: its documents in order, then the
 * previous list's unsaved boards that the snapshot lacks (the same objects).
 */
export function mergeSnapshot(
  prev: ReadonlyMap<string, BoardEntry>,
  docs: readonly { id: string; data: unknown }[],
): Map<string, BoardEntry> {
  const next = new Map<string, BoardEntry>();
  // v1 also stored the previous entry as `_prev` and deleted it again before
  // anyone read it; dropped, as it left no trace.
  docs.forEach((d) => {
    next.set(d.id, entryFromDoc(d.id, d.data));
  });
  // v1-quirk: an unsaved board that a snapshot lists becomes a saved entry
  // here, so a later snapshot without it (a rolled-back first save) reads as
  // a remote deletion (bug 19).
  prev.forEach((b, id) => {
    if (b.unsaved && !next.has(id)) next.set(id, b);
  });
  return next;
}

export type RemoteAction =
  | { kind: 'none' }
  | { kind: 'reopen' }
  | { kind: 'defer'; data: unknown }
  | { kind: 'apply'; data: unknown };

/** What a loaded snapshot means for the open board. `boards` is the merged list. */
export function remoteAction(input: {
  currentId: string | null;
  hadCurrent: boolean;
  boards: ReadonlyMap<string, BoardEntry>;
  hasPendingWrites: boolean;
  lastSavedJson: string | null;
  busy: boolean;
}): RemoteAction {
  const { currentId, hadCurrent, boards, hasPendingWrites, lastSavedJson, busy } = input;
  // v1-quirk: `currentId &&` treats an empty-string id as no board at all.
  // A deletion wins over pending writes, busy and unsaved edits.
  if (currentId && !boards.has(currentId) && hadCurrent) return { kind: 'reopen' };
  const cur = currentId ? boards.get(currentId) : undefined;
  // hasPendingWrites covers the whole collection, not just this board.
  if (cur && !cur.unsaved && !hasPendingWrites) {
    // v1-quirk: compared as text, and remoteBody() is not always equal to the
    // currentBody() stored after applying it, so some bodies apply again on
    // every snapshot (bug 8).
    if (remoteBody(cur.data) !== lastSavedJson) {
      return busy ? { kind: 'defer', data: cur.data } : { kind: 'apply', data: cur.data };
    }
  }
  return { kind: 'none' };
}

/**
 * localStorage 'tether-boards-v2', or, when that is not a usable store, a new
 * one with the old single board ('tether-board-v1', if it has a card) as
 * `main`. The migration is in memory only, written with the next save.
 */
export function parseLocalStore(raw: string | null, legacyRaw: string | null): LocalStore {
  let store: unknown = null;
  try {
    store = JSON.parse(raw || 'null');
  } catch {
    // Unreadable: replaced below.
  }
  // v1-quirk: typeof accepts an array and null as `boards` (bug 9: with null,
  // boot throws in persistence startLocal's Object.keys loop, as v1 did; so does
  // entriesFromLocal). Unknown top-level keys are kept, since the whole object
  // is written back.
  if (!store || typeof (store as Fields).boards !== 'object') {
    const fresh: LocalStore = { boards: {} };
    try {
      const old: unknown = JSON.parse(legacyRaw || 'null');
      const cards = old && (old as Fields).cards;
      if (old && Array.isArray(cards) && cards.length) {
        fresh.boards.main = { name: 'My board', createdAt: 0, ...clean(old) };
      }
    } catch {
      // An unreadable old board is not migrated.
    }
    return fresh;
  }
  return store as LocalStore;
}

/** The board list for a local store, in key order; each entry shares its body with the store. */
export function entriesFromLocal(store: LocalStore): Map<string, BoardEntry> {
  const out = new Map<string, BoardEntry>();
  Object.keys(store.boards).forEach((id) => {
    out.set(id, entryFromDoc(id, store.boards[id]));
  });
  return out;
}
