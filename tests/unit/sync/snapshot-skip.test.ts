// skipSnapshot(loaded, fromCache, empty), v1's snapshot handler (line 2979):
// `if (!loaded && snap.metadata.fromCache && snap.empty) return;`. A skipped
// snapshot leaves everything as it was; any other replaces the board list.
// DbSession.push records, for every snapshot it delivers, whether it is skipped.
import { describe, expect, it } from 'vitest';
import { useSnapshot } from '../shared/snapshot';
import { entry, card, body } from './helpers';
import { snapOf, useSessions } from './rig';
import { skipSnapshot } from './subject';

const snap = useSnapshot();
const sessions = useSessions(snap);
const doc = (id: string, name = 'Alpha') => ({ id, data: body(name, 1, { cards: [card('c1')] }) });

describe('skipSnapshot truth table', () => {
  const combos: [boolean, boolean, boolean][] = [];
  for (const loaded of [false, true])
    for (const fromCache of [false, true])
      for (const empty of [false, true]) combos.push([loaded, fromCache, empty]);

  it.each(combos)('loaded=%s fromCache=%s empty=%s', (loaded, fromCache, empty) => {
    const expected = !loaded && fromCache && empty;
    snap.add(skipSnapshot(loaded, fromCache, empty));
    expect(skipSnapshot(loaded, fromCache, empty)).toBe(expected);

    const s = loaded ? sessions.primed({ boards: [entry('old', 'Old', 1)] }) : sessions.open();
    // The docs agree with `empty`; the flag is what v1 reads.
    const info = s.push(snapOf(empty ? [] : [doc('a')], { fromCache }));
    expect(info.skipped).toBe(expected);
    if (expected) expect(s.get('loaded')).toBe(false);
    else if (!loaded) expect(s.get('loaded')).toBe(true);
  });

  it('the `empty` flag is read, not the document list', () => {
    // Not reachable on the platform, but it pins what v1 reads.
    const unloaded = sessions.open();
    const a = unloaded.push(snapOf([doc('a')], { fromCache: true, empty: true }));
    expect(a.skipped).toBe(true);
    expect(unloaded.get('loaded')).toBe(false);
    expect(unloaded.boardList()).toEqual([]);
    expect(skipSnapshot(false, true, true)).toBe(true);

    const other = sessions.open();
    const b = other.push(snapOf([], { fromCache: true, empty: false }));
    expect(b.skipped).toBe(false);
    expect(other.get('loaded')).toBe(true);
  });

  it('hasPendingWrites plays no part in skipping', () => {
    const s = sessions.open();
    const a = s.push(snapOf([], { fromCache: true, hasPendingWrites: true }));
    expect(a.skipped).toBe(true);
  });
});

describe('the cache before the first server answer', () => {
  it('ignores an empty cached snapshot, loads a non-empty cached one, then takes the confirmed one', () => {
    const s = sessions.open();
    // First visit: the cache is empty. v1 waits instead of creating a board.
    const cachedEmpty = s.push(snapOf([], { fromCache: true }));
    expect(cachedEmpty.skipped).toBe(true);
    expect(s.get('loaded')).toBe(false);
    expect(s.status.text).toBe('Loading boards…');

    // A returning viewer's cache has boards: v1 loads from it at once.
    const cached = s.push(snapOf([doc('a'), doc('b', 'Beta')], { fromCache: true }));
    expect(cached.skipped).toBe(false);
    expect(cached.loadedNow).toBe(true);
    expect(cached.opened).toBe('a');
    expect(s.status.text).toBe('Saved');

    // The confirmed snapshot is then an ordinary one.
    const confirmed = s.push(snapOf([doc('a'), doc('b', 'Beta')]));
    expect(confirmed.skipped).toBe(false);
    expect(confirmed.loadedNow).toBe(false);
    expect(confirmed.action).toEqual({ kind: 'none' });
  });

  it('after load, an empty cached snapshot is not skipped: it empties the list and reopens', () => {
    const s = sessions.primed({
      boards: [entry('a', 'Alpha', 1, body('Alpha', 1))],
      currentId: 'a',
    });
    const info = s.push(snapOf([], { fromCache: true }));
    expect(info.skipped).toBe(false);
    expect(info.action).toEqual({ kind: 'reopen' });
    expect(info.created).toBe('Untitled board');
  });

  it('a confirmed empty snapshot on a first visit creates "My first board"', () => {
    const s = sessions.open();
    const info = s.push(snapOf([]));
    expect(info.skipped).toBe(false);
    expect(info.created).toBe('My first board');
    expect(s.boardList()).toHaveLength(1);
  });
});
