// Writing groupings against the fake platform: only `groups` documents are
// written, one at a time, and a failure rejects without touching the boards'
// saving.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  changeGroup,
  loadLocalGroups,
  watchGroups,
} from '../../../src/features/persistence/groups';
import type { GroupDoc } from '../../../src/schema/types';
import { store } from '../../../src/store/store';
import type { DB } from '../../../src/types/claude';
import { createFakeClaude } from '../../support/fake-claude';
import type { FakeClaudeControl, JsonObject } from '../../support/fake-claude/types';

const board = (id: string) => ({ id, name: id, createdAt: 1, data: {}, unsaved: false });
const doc = (name: string, ...ids: string[]): GroupDoc & JsonObject => ({
  name,
  createdAt: 1,
  sheets: ids.map((id) => ({ id, name: id })),
});

let running: FakeClaudeControl | null = null;

beforeEach(() => {
  store.boards = new Map(['a', 'b', 'c'].map((id) => [id, board(id)]));
  store.groups = new Map();
  store.groupsReady = false;
  store.boardsConfirmed = true;
  store.groupQueue = Promise.resolve();
  store.readOnly = false;
  store.localStore = { boards: {} };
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
  watchGroups(db);
  await control.settle();
  return control;
}

describe('in the db', () => {
  it('creates, changes from the newest version, and removes', async () => {
    const control = await start();
    await changeGroup('g', () => doc('Auburn', 'a', 'b'));
    expect(control.serverDocs('groups')).toEqual({ g: doc('Auburn', 'a', 'b') });
    control.remoteSet('groups/g', doc('Auburn', 'a', 'b', 'c'));
    await changeGroup('g', (g) => ({ ...g!, name: 'Renamed' }));
    expect(control.serverDocs('groups')).toEqual({ g: doc('Renamed', 'a', 'b', 'c') });
    await changeGroup('g', () => null);
    expect(control.serverDocs('groups')).toEqual({});
    expect(control.writes().map((w) => w.path)).toEqual(['groups/g', 'groups/g', 'groups/g']);
  });

  it('runs changes one at a time, each on top of the one before', async () => {
    const control = await start({ writeDelayMs: 5 });
    await Promise.all([
      changeGroup('g', () => doc('Auburn', 'a')),
      changeGroup('g', (g) => ({ ...g!, sheets: [...g!.sheets, { id: 'b', name: 'b' }] })),
    ]);
    expect(control.serverDocs('groups')).toEqual({ g: doc('Auburn', 'a', 'b') });
    expect(control.writes().some((w) => w.overlapped)).toBe(false);
  });

  it('removes a grouping whose last board is gone', async () => {
    const control = await start({ docs: { 'groups/g': doc('Auburn', 'gone') } });
    await changeGroup('g', (g) => g ?? null);
    expect(control.serverDocs('groups')).toEqual({});
  });

  it('a failed write rejects, is taken back, and does not block the next change', async () => {
    const control = await start();
    control.failNext({ op: 'db.set', code: 'unavailable', at: 'commit' });
    await expect(changeGroup('g', () => doc('Auburn', 'a'))).rejects.toMatchObject({
      code: 'unavailable',
    });
    await control.settle();
    expect(store.groups.size).toBe(0);
    expect(store.readOnly).toBe(false);
    await changeGroup('g', () => doc('Auburn', 'b'));
    expect(control.serverDocs('groups')).toEqual({ g: doc('Auburn', 'b') });
  });

  it('refuses while view-only, before the store confirmed, and after the listener failed', async () => {
    const control = await start({
      confirm: 'manual',
      cache: { 'groups/g': doc('Auburn', 'a') },
    });
    expect(store.groups.get('g')?.name).toBe('Auburn'); // shown from the cache
    await expect(changeGroup('g', () => null)).rejects.toThrow();
    control.confirm();
    expect(store.groupsReady).toBe(true);
    store.readOnly = true;
    await expect(changeGroup('h', () => doc('X', 'a'))).rejects.toThrow();
    store.readOnly = false;
    control.failListeners('unavailable');
    await expect(changeGroup('h', () => doc('X', 'a'))).rejects.toThrow();
    expect(control.writes()).toEqual([]);
  });

  it('refuses while the board list is not confirmed, so no sheet is lost', async () => {
    const control = await start({ docs: { 'groups/g': doc('Auburn', 'a', 'late') } });
    store.boardsConfirmed = false;
    store.boards = new Map();
    await expect(changeGroup('g', (g) => ({ ...g!, name: 'New' }))).rejects.toThrow();
    expect(control.writes()).toEqual([]);
    expect(control.serverDocs('groups')).toEqual({ g: doc('Auburn', 'a', 'late') });
  });

  it('ignores the db once the boards fell back to localStorage', async () => {
    const control = await start();
    store.sync = { mode: 'local' };
    loadLocalGroups();
    control.remoteSet('groups/g', doc('Auburn', 'a'));
    control.failListeners('unavailable');
    expect(store.groups.size).toBe(0);
    expect(store.groupsReady).toBe(true);
  });
});

describe('in localStorage', () => {
  it('writes beside the boards, and a store without groupings is as before', async () => {
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem });
    const boards = { a: { name: 'A' } };
    store.sync = { mode: 'local' };
    store.localStore = { boards };
    loadLocalGroups();
    await changeGroup('g', () => doc('Auburn', 'a'));
    expect(setItem).toHaveBeenLastCalledWith(
      'tether-boards-v2',
      JSON.stringify({ boards, groups: { g: doc('Auburn', 'a') } }),
    );
    expect(store.groups.get('g')?.name).toBe('Auburn');
    await changeGroup('g', () => null);
    expect(setItem).toHaveBeenLastCalledWith('tether-boards-v2', JSON.stringify({ boards }));
  });

  it.each([null, 'x', [1], 5])('takes a stored `groups` of %j as none', (groups) => {
    store.localStore = { boards: {}, groups };
    loadLocalGroups();
    expect(store.groups.size).toBe(0);
  });
});
