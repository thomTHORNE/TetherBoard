// Reading and writing groupings (docs/proposals/board-sheets.md section 3).
// Apart from the boards on purpose: nothing here writes a board, and a
// failure here never touches the boards' saving, status or view-only mode.
import type { DB } from '../../types/claude';
import type { GroupDoc } from '../../schema/types';
import { GROUPS_COLLECTION, LOCAL_KEY } from '../../schema/keys';
import { groupsFrom, groupToStore } from '../../groups/groups';
import { canGroup, groupHooks, store } from '../../store/store';
import { lsSet } from '../../util/storage';

// `groups` in the local store as an object; anything else counts as none.
function localGroups(): Record<string, unknown> {
  const g: unknown = store.localStore.groups;
  return g && typeof g === 'object' && !Array.isArray(g) ? (g as Record<string, unknown>) : {};
}

/** Takes the groupings from the local store (called when the app runs on localStorage). */
export function loadLocalGroups(): void {
  store.groups = groupsFrom(Object.entries(localGroups()));
  store.groupsReady = true;
  groupHooks.changed();
}

/** Follows the groupings in the db. If they can't be read, boards show as separate and `groupsReady` stays false. */
export function watchGroups(db: DB): void {
  // The boards' subscription can fall back to localStorage, at once or later;
  // the db's groupings then don't belong to the boards shown.
  const inDb = (): boolean => store.sync.mode === 'db';
  if (!inDb()) return;
  try {
    db.collection(GROUPS_COLLECTION).onSnapshot(
      (snap) => {
        if (!inDb()) return;
        store.groups = groupsFrom(snap.docs.map((d) => [d.id, d.data()] as const));
        // A cached copy may be old: enough to show, not to change.
        if (!snap.metadata.fromCache) store.groupsReady = true;
        groupHooks.changed();
      },
      () => {
        if (!inDb()) return;
        store.groupsReady = false;
        groupHooks.changed();
      },
    );
  } catch {
    // Not ready, as after an error.
  }
}

/**
 * Changes one grouping: `change` gets the newest version (undefined if there
 * is none) and returns the new one, or null to remove it. Boards that are gone
 * are left out, and a grouping without sheets is removed. Changes run one at a
 * time. Rejects, with nothing changed, when groupings can't be written now or
 * the write fails.
 */
export function changeGroup(
  id: string,
  change: (g: GroupDoc | undefined) => GroupDoc | null,
): Promise<void> {
  const done = store.groupQueue.then(() => writeGroup(id, change));
  store.groupQueue = done.catch(() => {});
  return done;
}

async function writeGroup(
  id: string,
  change: (g: GroupDoc | undefined) => GroupDoc | null,
): Promise<void> {
  // Without the whole board list, a board still to arrive would count as gone.
  if (!canGroup()) throw new Error('Groupings can\u2019t be changed now');
  const old = store.groups.get(id);
  const next = change(old);
  const doc = next && groupToStore(next, (b) => store.boards.has(b));
  if (!doc && !old) return;
  if (store.sync.mode === 'db') {
    // The subscription shows the page's own write at once and takes a failed
    // one back, so the list is not set here.
    const ref = store.sync.db.collection(GROUPS_COLLECTION).doc(id);
    await (doc ? ref.set({ ...doc }) : ref.delete());
    return;
  }
  const groups = { ...localGroups() };
  if (doc) groups[id] = doc;
  else delete groups[id];
  if (Object.keys(groups).length) store.localStore.groups = groups;
  else delete store.localStore.groups;
  lsSet(LOCAL_KEY, JSON.stringify(store.localStore));
  loadLocalGroups();
}
