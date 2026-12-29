// What is saved beside the boards, in a collection of its own: groupings and
// links between boards. Nothing here writes a board, and a failure here never
// touches the boards' saving, status or view-only mode.
import type { CollectionReference } from '../../types/claude';
import { LOCAL_KEY } from '../../schema/keys';
import type { LocalStore } from '../../schema/types';
import { store } from '../../store/store';
import { lsSet } from '../../util/storage';

type Key = Exclude<keyof LocalStore, 'boards'>;
type Docs = Iterable<readonly [id: string, data: unknown]>;

// `key` in the local store as an object; anything else counts as none.
function localMap(key: Key): Record<string, unknown> {
  const v: unknown = store.localStore[key];
  return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

/** The documents under `key` in the local store. */
export function localDocs(key: Key): Docs {
  return Object.entries(localMap(key));
}

/** Writes one document under `key` in the local store, or removes it (null). The key goes with its last document. */
export function putLocal(key: Key, id: string, doc: object | null): void {
  const docs = { ...localMap(key) };
  if (doc) docs[id] = doc;
  else delete docs[id];
  if (Object.keys(docs).length) store.localStore[key] = docs;
  else delete store.localStore[key];
  lsSet(LOCAL_KEY, JSON.stringify(store.localStore));
}

/**
 * Follows a collection. `take` gets its documents, and whether the store has
 * confirmed them: a cached copy may be old, enough to show, not to change.
 * `lost` is called when they are no longer followed.
 */
export function watchDocs(
  open: () => CollectionReference,
  take: (docs: Docs, confirmed: boolean) => void,
  lost: () => void,
): void {
  // The boards' subscription can fall back to localStorage, at once or later;
  // the db's documents then don't belong to the boards shown.
  const inDb = (): boolean => store.sync.mode === 'db';
  if (!inDb()) return;
  try {
    open().onSnapshot(
      (snap) => {
        if (!inDb()) return;
        take(
          snap.docs.map((d) => [d.id, d.data()] as const),
          !snap.metadata.fromCache,
        );
      },
      () => {
        if (inDb()) lost();
      },
    );
  } catch {
    // Not followed: nothing was taken, as before the first snapshot.
  }
}
