// Writing links between boards against the fake platform: only `crosslinks`
// documents are written, one at a time, a failure rejects without touching the
// boards' saving, and a link is cleaned up only when neither card can come back.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  changeCrosslink,
  loadLocalCrosslinks,
  watchCrosslinks,
} from '../../../src/features/persistence/crosslinks';
import { resetHistory, snapState } from '../../../src/history/history';
import { clean } from '../../../src/schema/clean';
import type { CrosslinkDoc } from '../../../src/schema/types';
import { store } from '../../../src/store/store';
import type { DB } from '../../../src/types/claude';
import { createFakeClaude } from '../../support/fake-claude';
import type { FakeClaudeControl, JsonObject } from '../../support/fake-claude/types';

const cards = (...ids: string[]) => ({
  cards: ids.map((id, i) => ({ id, num: i + 1, x: 0, y: 0, title: id.toUpperCase(), desc: '' })),
});
const board = (id: string, ...ids: string[]) =>
  [id, { id, name: id, createdAt: 1, data: cards(...ids), unsaved: false }] as const;
const end = (b: string, card: string, num = 1, title = card.toUpperCase()) => ({
  board: b,
  card,
  num,
  title,
});
const link = (a: string, b: string, over: object = {}): CrosslinkDoc & JsonObject => ({
  a: end('one', a),
  b: end('two', b),
  dir: 'forward',
  createdAt: 1,
  ...over,
});

let running: FakeClaudeControl | null = null;

beforeEach(() => {
  store.boards = new Map([board('one', 'a'), board('two', 'b')]);
  store.crosslinks = new Map();
  store.crosslinksReady = false;
  store.boardsConfirmed = true;
  store.crosslinkQueue = Promise.resolve();
  store.readOnly = false;
  store.localStore = { boards: {} };
  store.currentId = null;
  store.state = clean({});
  store.history = resetHistory(snapState(store.state));
  return async () => {
    vi.unstubAllGlobals();
    // Late deliveries would reach the next test: the store is one object.
    await running?.settle();
    running?.failListeners('unavailable');
    running = null;
  };
});

async function start(config: object = {}) {
  const { claude, control } = createFakeClaude({ db: config });
  const db = (await claude!.use('db')) as unknown as DB;
  store.sync = { mode: 'db', db };
  running = control;
  watchCrosslinks(db);
  await control.settle();
  return control;
}

describe('in the db', () => {
  it('creates, changes from the newest version, and removes, writing nothing else', async () => {
    const control = await start();
    await changeCrosslink('l', () => link('a', 'b'));
    expect(control.serverDocs('crosslinks')).toEqual({ l: link('a', 'b') });
    control.remoteSet('crosslinks/l', link('a', 'b', { label: 'theirs' }));
    await changeCrosslink('l', (l) => ({ ...l!, dir: 'both' }));
    expect(control.serverDocs('crosslinks')).toEqual({
      l: link('a', 'b', { label: 'theirs', dir: 'both' }),
    });
    await changeCrosslink('l', () => null);
    expect(control.serverDocs('crosslinks')).toEqual({});
    expect(new Set(control.writes().map((w) => w.path))).toEqual(new Set(['crosslinks/l']));
  });

  it('stores the current number and title of the cards, the open board’s from the live state', async () => {
    const control = await start();
    store.currentId = 'one';
    store.state = clean({ cards: [{ id: 'a', num: 4, title: 'Just typed' }] });
    await changeCrosslink('l', () => link('a', 'b', { b: end('two', 'b', 9, 'Old') }));
    expect(control.serverDocs('crosslinks')).toEqual({
      l: link('a', 'b', { a: end('one', 'a', 4, 'Just typed') }),
    });
  });

  it('runs changes one at a time, each on top of the one before', async () => {
    const control = await start({ writeDelayMs: 5 });
    await Promise.all([
      changeCrosslink('l', () => link('a', 'b')),
      changeCrosslink('l', (l) => ({ ...l!, label: 'second' })),
    ]);
    expect(control.serverDocs('crosslinks')).toEqual({ l: link('a', 'b', { label: 'second' }) });
    expect(control.writes().some((w) => w.overlapped)).toBe(false);
  });

  it('a failed write rejects, is taken back, and does not block the next change', async () => {
    const control = await start();
    control.failNext({ op: 'db.set', code: 'unavailable', at: 'commit' });
    await expect(changeCrosslink('l', () => link('a', 'b'))).rejects.toMatchObject({
      code: 'unavailable',
    });
    await control.settle();
    expect(store.crosslinks.size).toBe(0);
    expect(store.readOnly).toBe(false);
    await changeCrosslink('l', () => link('a', 'b'));
    expect(control.serverDocs('crosslinks')).toEqual({ l: link('a', 'b') });
  });

  it('rejects a link without two boards instead of deleting the stored one', async () => {
    const control = await start({ docs: { 'crosslinks/l': link('a', 'b') } });
    await expect(changeCrosslink('l', (l) => ({ ...l!, b: end('one', 'x') }))).rejects.toThrow();
    expect(control.writes()).toEqual([]);
  });

  it('refuses while view-only, before the store confirmed, without the whole board list, and after the listener failed', async () => {
    const control = await start({
      confirm: 'manual',
      cache: { 'crosslinks/l': link('a', 'b') },
    });
    expect(store.crosslinks.size).toBe(1); // shown from the cache
    const refused = () => expect(changeCrosslink('l', () => null)).rejects.toThrow();
    await refused();
    control.confirm();
    expect(store.crosslinksReady).toBe(true);
    store.readOnly = true;
    await refused();
    store.readOnly = false;
    store.boardsConfirmed = false;
    await refused();
    store.boardsConfirmed = true;
    control.failListeners('unavailable');
    await refused();
    expect(control.writes()).toEqual([]);
  });

  it('ignores the db once the boards fell back to localStorage', async () => {
    const control = await start();
    store.sync = { mode: 'local' };
    loadLocalCrosslinks();
    control.remoteSet('crosslinks/l', link('a', 'b'));
    control.failListeners('unavailable');
    expect(store.crosslinks.size).toBe(0);
    expect(store.crosslinksReady).toBe(true);
  });
});

describe('cleaning up', () => {
  const docs = {
    'crosslinks/both': link('gone', 'gone2'),
    'crosslinks/one': link('a', 'gone2'),
    'crosslinks/board': { ...link('gone', 'x'), b: end('no-board', 'x') },
  };

  it('removes links without either card at the next change, and keeps those with one', async () => {
    const control = await start({ docs });
    expect(control.writes()).toEqual([]); // reading never writes
    await changeCrosslink('l', () => link('a', 'b'));
    expect(Object.keys(control.serverDocs('crosslinks')).sort()).toEqual(['l', 'one']);
  });

  it.each(['undo', 'redo', 'snap'] as const)(
    'keeps a link whose card is still in the open board’s history (%s)',
    async (where) => {
      const control = await start({ docs: { 'crosslinks/both': link('gone', 'gone2') } });
      store.currentId = 'one';
      const before = snapState(clean(cards('a', 'gone')));
      store.history = { undo: [], redo: [], snap: null };
      if (where === 'snap') store.history.snap = before;
      else store.history[where] = [before];
      await changeCrosslink('l', () => link('a', 'b'));
      expect(Object.keys(control.serverDocs('crosslinks')).sort()).toEqual(['both', 'l']);
    },
  );

  it('keeps a link whose card is on the open board but not saved yet', async () => {
    const control = await start({ docs: { 'crosslinks/both': link('fresh', 'gone2') } });
    store.currentId = 'one';
    store.state = clean(cards('a', 'fresh'));
    await changeCrosslink('l', () => link('a', 'b'));
    expect(Object.keys(control.serverDocs('crosslinks')).sort()).toEqual(['both', 'l']);
  });

  it('a damaged board that can’t be read does not fail the change', async () => {
    const control = await start({
      docs: { 'crosslinks/x': { ...link('a', 'b'), a: end('damaged', 'gone') } },
    });
    const title = JSON.parse('{"toString":1,"valueOf":1}') as unknown;
    store.boards.set('damaged', {
      ...board('damaged')[1],
      data: { cards: [{ id: 'z', title }] },
    });
    await changeCrosslink('l', () => link('a', 'b'));
    expect(Object.keys(control.serverDocs('crosslinks')).sort()).toEqual(['l', 'x']);
  });

  it('a clean-up that fails does not fail the change', async () => {
    const control = await start({ docs });
    control.failNext({ op: 'db.delete', code: 'unavailable' });
    await changeCrosslink('l', () => link('a', 'b'));
    expect(control.serverDocs('crosslinks')).toHaveProperty('l');
  });
});

describe('in localStorage', () => {
  it('writes beside the boards and groupings, and a store without links is as before', async () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem });
    const kept = { boards: { one: { name: 'One' } }, groups: { g: { name: 'G' } } };
    store.sync = { mode: 'local' };
    store.localStore = { ...kept };
    loadLocalCrosslinks();
    await changeCrosslink('l', () => link('a', 'b'));
    expect(setItem).toHaveBeenLastCalledWith(
      'tether-boards-v2',
      JSON.stringify({ ...kept, crosslinks: { l: link('a', 'b') } }),
    );
    expect(store.crosslinks.get('l')?.a.card).toBe('a');
    await changeCrosslink('l', () => null);
    expect(setItem).toHaveBeenLastCalledWith('tether-boards-v2', JSON.stringify(kept));
  });

  it.each([null, 'x', [1], 5])('takes a stored `crosslinks` of %j as none', (crosslinks) => {
    store.localStore = { boards: {}, crosslinks };
    loadLocalCrosslinks();
    expect(store.crosslinks.size).toBe(0);
  });
});
