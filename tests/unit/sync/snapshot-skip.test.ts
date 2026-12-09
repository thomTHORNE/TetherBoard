// skipSnapshot(loaded, fromCache, empty) against v1's snapshot handler (line
// 2979): `if (!loaded && snap.metadata.fromCache && snap.empty) return;`. A
// skipped snapshot leaves everything as it was; any other replaces v1's board
// list. DbSession.push checks that for every snapshot it delivers.
import { describe, expect, it } from 'vitest';
import { entry, card, body } from './helpers';
import { snap, useSessions } from './rig';
import { skipSnapshot } from './subject';

const sessions = useSessions();
const doc = (id: string, name = 'Alpha') => ({ id, data: body(name, 1, { cards: [card('c1')] }) });

describe('skipSnapshot truth table', () => {
  const combos: [boolean, boolean, boolean][] = [];
  for (const loaded of [false, true])
    for (const fromCache of [false, true])
      for (const empty of [false, true]) combos.push([loaded, fromCache, empty]);

  it.each(combos)('loaded=%s fromCache=%s empty=%s', async (loaded, fromCache, empty) => {
    const expected = !loaded && fromCache && empty;
    expect(skipSnapshot(loaded, fromCache, empty)).toBe(expected);

    const s = loaded
      ? await sessions.primed({ boards: [entry('old', 'Old', 1)] })
      : await sessions.open();
    // The docs agree with `empty`; the flag is what v1 reads.
    const info = await s.push(snap(empty ? [] : [doc('a')], { fromCache }));
    expect(info.skipped).toBe(expected);
    if (expected) expect(s.v1.get('loaded')).toBe(false);
    else if (!loaded) expect(s.v1.get('loaded')).toBe(true);
  });

  it('v1 reads the `empty` flag, not the document list', async () => {
    // Not reachable on the platform, but it pins what v1 reads.
    const unloaded = await sessions.open();
    const a = await unloaded.push(snap([doc('a')], { fromCache: true, empty: true }));
    expect(a.skipped).toBe(true);
    expect(unloaded.v1.get('loaded')).toBe(false);
    expect(unloaded.boards()).toEqual([]);
    expect(skipSnapshot(false, true, true)).toBe(true);

    const other = await sessions.open();
    const b = await other.push(snap([], { fromCache: true, empty: false }));
    expect(b.skipped).toBe(false);
    expect(other.v1.get('loaded')).toBe(true);
  });

  it('hasPendingWrites plays no part in skipping', async () => {
    const s = await sessions.open();
    const a = await s.push(snap([], { fromCache: true, hasPendingWrites: true }));
    expect(a.skipped).toBe(true);
  });
});

describe('the cache before the first server answer', () => {
  it('ignores an empty cached snapshot, loads a non-empty cached one, then takes the confirmed one', async () => {
    const s = await sessions.open();
    // First visit: the cache is empty. v1 waits instead of creating a board.
    const cachedEmpty = await s.push(snap([], { fromCache: true }));
    expect(cachedEmpty.skipped).toBe(true);
    expect(s.v1.get('loaded')).toBe(false);
    expect(s.v1.window.document.querySelector('#status')?.textContent).toBe('Loading boards…');

    // A returning viewer's cache has boards: v1 loads from it at once.
    const cached = await s.push(snap([doc('a'), doc('b', 'Beta')], { fromCache: true }));
    expect(cached.skipped).toBe(false);
    expect(cached.loadedNow).toBe(true);
    expect(cached.opened).toBe('a');
    expect(s.v1.window.document.querySelector('#status')?.textContent).toBe('Saved');

    // The confirmed snapshot is then an ordinary one.
    const confirmed = await s.push(snap([doc('a'), doc('b', 'Beta')]));
    expect(confirmed.skipped).toBe(false);
    expect(confirmed.loadedNow).toBe(false);
    expect(confirmed.action).toEqual({ kind: 'none' });
  });

  it('after load, an empty cached snapshot is not skipped: it empties the list and reopens', async () => {
    const s = await sessions.primed({
      boards: [entry('a', 'Alpha', 1, body('Alpha', 1))],
      currentId: 'a',
    });
    const info = await s.push(snap([], { fromCache: true }));
    expect(info.skipped).toBe(false);
    expect(info.action).toEqual({ kind: 'reopen' });
    expect(info.created).toBe('Untitled board');
  });

  it('a confirmed empty snapshot on a first visit creates "My first board"', async () => {
    const s = await sessions.open();
    const info = await s.push(snap([]));
    expect(info.skipped).toBe(false);
    expect(info.created).toBe('My first board');
    expect(s.boards()).toHaveLength(1);
  });
});
