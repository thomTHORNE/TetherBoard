// Reading and writing groupings (docs/proposals/board-sheets.md section 3).
// Nothing here writes a board.
import type { DB } from '../../types/claude';
import type { GroupDoc } from '../../schema/types';
import { GROUPS_COLLECTION } from '../../schema/keys';
import { groupsFrom, groupToStore } from '../../groups/groups';
import { canGroup, groupHooks, store } from '../../store/store';
import { localDocs, putLocal, watchDocs } from './beside';

/** Takes the groupings from the local store (called when the app runs on localStorage). */
export function loadLocalGroups(): void {
  store.groups = groupsFrom(localDocs('groups'));
  store.groupsReady = true;
  groupHooks.changed();
}

/** Follows the groupings in the db. If they can't be read, boards show as separate and `groupsReady` stays false. */
export function watchGroups(db: DB): void {
  watchDocs(
    () => db.collection(GROUPS_COLLECTION),
    (docs, confirmed) => {
      store.groups = groupsFrom(docs);
      if (confirmed) store.groupsReady = true;
      groupHooks.changed();
    },
    () => {
      store.groupsReady = false;
      groupHooks.changed();
    },
  );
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
  putLocal('groups', id, doc);
  loadLocalGroups();
}
