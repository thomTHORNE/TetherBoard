// Reading and writing links between boards (docs/proposals/links-between-sheets.md
// section 6). A link belongs to neither board: nothing here writes one.
import type { DB } from '../../types/claude';
import type { Card, CrosslinkDoc } from '../../schema/types';
import { crosslinksFrom, orphans, withCurrentCards } from '../../crosslinks/crosslinks';
import { clean } from '../../schema/clean';
import { cleanCrosslink } from '../../schema/crosslink';
import { CROSSLINKS_COLLECTION } from '../../schema/keys';
import { canCrosslink, store } from '../../store/store';
import { localDocs, putLocal, watchDocs } from './beside';

/** Takes the links between boards from the local store (called when the app runs on localStorage). */
export function loadLocalCrosslinks(): void {
  store.crosslinks = crosslinksFrom(localDocs('crosslinks'));
  store.crosslinksReady = true;
}

/** Follows the links between boards in the db. If they can't be read, none can be changed. */
export function watchCrosslinks(db: DB): void {
  watchDocs(
    () => db.collection(CROSSLINKS_COLLECTION),
    (docs, confirmed) => {
      store.crosslinks = crosslinksFrom(docs);
      if (confirmed) store.crosslinksReady = true;
    },
    () => {
      store.crosslinksReady = false;
    },
  );
}

/**
 * Changes one link: `change` gets the newest version (undefined if there is
 * none) and returns the new one, or null to remove it. Links left without
 * either card are cleaned up after it. Changes run one at a time. Rejects,
 * with nothing changed, when links can't be written now, the new one isn't a
 * link between two boards, or the write fails.
 */
export function changeCrosslink(
  id: string,
  change: (l: CrosslinkDoc | undefined) => CrosslinkDoc | null,
): Promise<void> {
  const done = store.crosslinkQueue.then(() => write(id, change));
  store.crosslinkQueue = done.catch(() => {});
  return done;
}

async function write(
  id: string,
  change: (l: CrosslinkDoc | undefined) => CrosslinkDoc | null,
): Promise<void> {
  // Without the whole board list, a board still to arrive would count as gone.
  if (!canCrosslink()) throw new Error('Links between boards can\u2019t be changed now');
  const old = store.crosslinks.get(id);
  const next = change(old);
  if (!next && !old) return;
  const doc = next && cleanCrosslink(withCurrentCards(next, currentCard));
  if (next && !doc) throw new Error('Not a link between two boards');
  await put(id, doc);
  try {
    for (const gone of orphans(store.crosslinks, cardKeeper())) await put(gone, null);
  } catch {
    // The user's change is saved. The clean-up isn't what they asked for, and
    // nobody sees it: the next change tries again.
  }
}

async function put(id: string, doc: CrosslinkDoc | null): Promise<void> {
  if (store.sync.mode === 'db') {
    // The subscription shows the page's own write at once and takes a failed
    // one back, so the list is not set here.
    const ref = store.sync.db.collection(CROSSLINKS_COLLECTION).doc(id);
    await (doc ? ref.set({ ...doc }) : ref.delete());
    return;
  }
  putLocal('crosslinks', id, doc);
  loadLocalCrosslinks();
}

function currentCard(board: string, card: string): Card | undefined {
  const cards =
    board === store.currentId ? store.state.cards : clean(store.boards.get(board)?.data).cards;
  return cards.find((c) => c.id === card);
}

/**
 * Tells whether a card exists or can still come back: on the open board that
 * includes what isn't saved yet and what undo or redo holds.
 */
function cardKeeper(): (board: string, card: string) => boolean {
  const stored = new Map<string, Set<string>>();
  const { undo, redo, snap } = store.history;
  const past = [...undo, ...redo, snap ?? ''];
  return (board, card) => {
    let ids = stored.get(board);
    if (!ids) {
      ids = new Set(clean(store.boards.get(board)?.data).cards.map((c) => c.id));
      stored.set(board, ids);
    }
    if (ids.has(card)) return true;
    if (board !== store.currentId) return false;
    if (store.state.cards.some((c) => c.id === card)) return true;
    // Snapshots are JSON: finding the id anywhere in one is enough to keep the link.
    const id = JSON.stringify(card);
    return past.some((s) => s.includes(id));
  };
}
