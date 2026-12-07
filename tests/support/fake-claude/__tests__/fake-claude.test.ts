// Self-tests: the fake follows the runtime contract in docs/runtime/.
import { Window } from 'happy-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DB, DbError, QuerySnapshot } from '../../../../src/types/claude';
import {
  CONTROL_GLOBAL,
  createFakeClaude,
  fakeClaudeInitScript,
  type FakeClaudeConfig,
  type FakeClaudeControl,
  type FakeClaudeEnv,
  type PlatformQuerySnapshot,
} from '../index';

const BOARD_A = { name: 'A', createdAt: 1, cards: [{ id: 'c1', title: 'one' }], links: [] };
const BOARD_B = { name: 'B', createdAt: 2, cards: [], links: [] };

async function openDb(config: FakeClaudeConfig = {}, env?: FakeClaudeEnv) {
  const fake = createFakeClaude(config, env);
  const db = (await fake.claude?.use('db')) as DB;
  return { ...fake, db };
}

/** Subscribes to a collection and records everything delivered. */
function listen(db: DB, path = 'boards') {
  const snaps: PlatformQuerySnapshot[] = [];
  const errors: DbError[] = [];
  const unsubscribe = db.collection(path).onSnapshot(
    (s) => snaps.push(s as PlatformQuerySnapshot),
    (e) => errors.push(e),
  );
  const last = () => snaps[snaps.length - 1] as PlatformQuerySnapshot;
  const ids = (s: QuerySnapshot = last()) => s.docs.map((d) => d.id);
  return { snaps, errors, unsubscribe, last, ids };
}

const meta = (s: QuerySnapshot) => ({ ...s.metadata });

afterEach(() => {
  vi.useRealTimers();
});

describe('use()', () => {
  it('never resolves synchronously, nor within the same microtask burst', async () => {
    const { claude } = createFakeClaude();
    let resolved = false;
    void claude?.use('db').then(() => (resolved = true));
    await Promise.resolve();
    await Promise.resolve();
    expect(resolved).toBe(false);
    await new Promise((r) => setTimeout(r, 0));
    expect(resolved).toBe(true);
  });

  it('resolves db, assets and downloads by default; desktop is absent', async () => {
    const { claude, control } = createFakeClaude();
    expect(await claude?.use('db')).toBeTruthy();
    expect(await claude?.use('assets')).toBeTruthy();
    expect(await claude?.use('downloads')).toBeTruthy();
    expect(await claude?.use('desktop')).toBeNull();
    expect(control.useCalls()).toEqual(['db', 'assets', 'downloads', 'desktop']);
  });

  it('resolves null for any capability configured null, and for unknown names', async () => {
    const { claude } = createFakeClaude({
      capabilities: { db: null, assets: null, downloads: null },
    });
    expect(await claude?.use('db')).toBeNull();
    expect(await claude?.use('assets')).toBeNull();
    expect(await claude?.use('downloads')).toBeNull();
    const use = claude?.use as unknown as (name: string) => Promise<unknown>;
    expect(await use('nonexistent')).toBeNull();
  });

  it("resolves null after 10 s when the capability is 'unanswered'", async () => {
    vi.useFakeTimers();
    const { claude } = createFakeClaude({ capabilities: { db: 'unanswered' } });
    let value: unknown = 'pending';
    void claude?.use('db').then((v) => (value = v));
    await vi.advanceTimersByTimeAsync(9999);
    expect(value).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(value).toBeNull();
  });

  it('returns the same frozen namespace every time', async () => {
    const { claude } = createFakeClaude();
    const a = await claude?.use('db');
    expect(await claude?.use('db')).toBe(a);
    expect(Object.isFrozen(claude)).toBe(true);
    expect(Object.isFrozen(a)).toBe(true);
  });

  it('local mode: no claude at all', () => {
    expect(createFakeClaude({ absent: true }).claude).toBeUndefined();
  });
});

describe('db: first snapshots', () => {
  const docs = { 'boards/b': BOARD_B, 'boards/a': BOARD_A, 'other/x': { v: 1 } };

  it('delivers a cached snapshot, then a confirmed one, with the same frozen bodies', async () => {
    const { db, control } = await openDb({ db: { docs } });
    const l = listen(db);
    expect(l.snaps).toHaveLength(0); // never synchronously
    await control.settle();
    expect(l.snaps.map(meta)).toEqual([
      { fromCache: true, hasPendingWrites: false },
      { fromCache: false, hasPendingWrites: false },
    ]);
    const cached = l.snaps[0] as QuerySnapshot;
    const confirmed = l.snaps[1] as QuerySnapshot;
    expect(l.ids(cached)).toEqual(['a', 'b']); // by id, only this collection
    expect(l.ids(confirmed)).toEqual(['a', 'b']);
    expect(confirmed.empty).toBe(false);
    expect(confirmed.docs[0]?.data()).toEqual(BOARD_A);
    expect(confirmed.docs[0]?.data()).toBe(cached.docs[0]?.data());
  });

  it("'empty' cache: an empty cached snapshot first (a first visit)", async () => {
    const { db, control } = await openDb({ db: { docs, cache: 'empty' } });
    const l = listen(db);
    await control.settle();
    expect(l.snaps.map((s) => [s.metadata.fromCache, s.empty])).toEqual([
      [true, true],
      [false, false],
    ]);
  });

  it("'none' cache: the confirmed snapshot is the first", async () => {
    const { db, control } = await openDb({ db: { docs, cache: 'none' } });
    const l = listen(db);
    await control.settle();
    expect(l.snaps.map(meta)).toEqual([{ fromCache: false, hasPendingWrites: false }]);
  });

  it('a stale cache from an earlier visit is replaced by the store', async () => {
    const { db, control } = await openDb({
      db: { docs, cache: { 'boards/a': { name: 'old' } } },
    });
    const l = listen(db);
    await control.settle();
    expect(l.snaps[0]?.docs.map((d) => d.data())).toEqual([{ name: 'old' }]);
    expect(l.ids()).toEqual(['a', 'b']);
  });

  it("'manual' and 'never' confirm: only the cached snapshot until confirm()", async () => {
    for (const confirm of ['manual', 'never'] as const) {
      const { db, control } = await openDb({ db: { docs, confirm } });
      const l = listen(db);
      await control.settle();
      expect(l.snaps.map((s) => s.metadata.fromCache)).toEqual([true]);
      control.remoteSet('boards/c', { name: 'C' });
      expect(l.snaps).toHaveLength(1); // the store hasn't answered: nothing heard
      control.confirm();
      expect(l.snaps.map((s) => s.metadata.fromCache)).toEqual([true, false]);
      expect(l.ids()).toEqual(['a', 'b', 'c']);
    }
  });

  it('confirmDelayMs delays the confirmed snapshot', async () => {
    vi.useFakeTimers();
    const { db } = await (async () => {
      const fake = createFakeClaude({ db: { docs, confirmDelayMs: 5000 } });
      const p = fake.claude?.use('db');
      await vi.advanceTimersByTimeAsync(0);
      return { db: (await p) as DB };
    })();
    const l = listen(db);
    await vi.advanceTimersByTimeAsync(4999);
    expect(l.snaps.map((s) => s.metadata.fromCache)).toEqual([true]);
    await vi.advanceTimersByTimeAsync(1);
    expect(l.snaps.map((s) => s.metadata.fromCache)).toEqual([true, false]);
  });

  it('a listener subscribing after the store answered starts confirmed', async () => {
    const { db, control } = await openDb({ db: { docs } });
    listen(db);
    await control.settle();
    const late = listen(db);
    await control.settle();
    expect(late.snaps.map(meta)).toEqual([{ fromCache: false, hasPendingWrites: false }]);
  });

  it('reports all-added changes first', async () => {
    const { db, control } = await openDb({ db: { docs, cache: 'none' } });
    const l = listen(db);
    await control.settle();
    expect(
      l
        .last()
        .docChanges()
        .map((c) => [c.type, c.doc.id, c.oldIndex, c.newIndex]),
    ).toEqual([
      ['added', 'a', -1, 0],
      ['added', 'b', -1, 1],
    ]);
  });
});

describe('db: frozen data', () => {
  it('snapshots, their docs and data() bodies are deeply frozen', async () => {
    const { db, control } = await openDb({ db: { docs: { 'boards/a': BOARD_A } } });
    const l = listen(db);
    await control.settle();
    const snap = l.last();
    const body = snap.docs[0]?.data() as { cards: { title: string }[] };
    expect(Object.isFrozen(snap)).toBe(true);
    expect(Object.isFrozen(snap.docs)).toBe(true);
    expect(Object.isFrozen(snap.docs[0])).toBe(true);
    expect(Object.isFrozen(snap.metadata)).toBe(true);
    expect(Object.isFrozen(body)).toBe(true);
    expect(Object.isFrozen(body.cards)).toBe(true);
    expect(Object.isFrozen(body.cards[0])).toBe(true);
    // Test modules run in strict mode, like the app: writes throw.
    expect(() => {
      (body.cards[0] as { title: string }).title = 'changed';
    }).toThrow(TypeError);
    expect(() => body.cards.push({ title: 'x' })).toThrow(TypeError);
  });

  it('own writes are frozen copies: later edits to the written object change nothing', async () => {
    const { db, control } = await openDb();
    const l = listen(db);
    await control.settle();
    const body = { name: 'mine', cards: [{ id: 'x' }] };
    const p = db.collection('boards').doc('m').set(body);
    body.name = 'edited after set';
    body.cards.push({ id: 'y' });
    await p;
    await control.settle();
    const data = l.last().docs[0]?.data();
    expect(data).toEqual({ name: 'mine', cards: [{ id: 'x' }] });
    expect(Object.isFrozen(data)).toBe(true);
    expect(control.serverDoc('boards/m')).toEqual({ name: 'mine', cards: [{ id: 'x' }] });
  });

  it('a document that did not change is the same object across deliveries', async () => {
    const { db, control } = await openDb({
      db: { docs: { 'boards/a': BOARD_A, 'boards/b': BOARD_B }, cache: 'none' },
    });
    const l = listen(db);
    await control.settle();
    const first = l.last();
    control.remoteSet('boards/b', { name: 'B2' });
    const second = l.last();
    expect(second).not.toBe(first);
    expect(second.docs[0]).toBe(first.docs[0]);
    expect(second.docs[1]).not.toBe(first.docs[1]);
    expect(second.docChanges().map((c) => [c.type, c.doc.id])).toEqual([['modified', 'b']]);
  });
});

describe('db: own writes', () => {
  it('appear at once with hasPendingWrites, then confirmed; the store gets them', async () => {
    const { db, control } = await openDb();
    const l = listen(db);
    await control.settle();
    const before = l.snaps.length;
    const p = db.collection('boards').doc('a').set(BOARD_A);
    expect(l.snaps).toHaveLength(before); // not synchronously
    await Promise.resolve();
    expect(meta(l.last())).toEqual({ fromCache: false, hasPendingWrites: true });
    expect(l.ids()).toEqual(['a']);
    expect(control.serverDoc('boards/a')).toBeUndefined();
    await p;
    await control.settle();
    expect(meta(l.last())).toEqual({ fromCache: false, hasPendingWrites: false });
    expect(control.serverDocs('boards')).toEqual({ a: BOARD_A });
    expect(control.writes()).toEqual([
      {
        seq: 1,
        op: 'set',
        path: 'boards/a',
        body: BOARD_A,
        status: 'confirmed',
        overlapped: false,
      },
    ]);
  });

  it("'resolve-first' (default): set() resolves before the confirmed snapshot", async () => {
    const { db, control } = await openDb();
    const order: string[] = [];
    db.collection('boards').onSnapshot((s) =>
      order.push('snap pending=' + s.metadata.hasPendingWrites),
    );
    await control.settle();
    order.length = 0;
    await db.collection('boards').doc('a').set(BOARD_A);
    order.push('resolved');
    await control.settle();
    expect(order).toEqual(['snap pending=true', 'resolved', 'snap pending=false']);
  });

  it("'snapshot-first': the confirmed snapshot comes before set() resolves", async () => {
    const { db, control } = await openDb({ db: { confirmOrder: 'snapshot-first' } });
    const order: string[] = [];
    db.collection('boards').onSnapshot((s) =>
      order.push('snap pending=' + s.metadata.hasPendingWrites),
    );
    await control.settle();
    order.length = 0;
    await db.collection('boards').doc('a').set(BOARD_A);
    order.push('resolved');
    expect(order).toEqual(['snap pending=true', 'snap pending=false', 'resolved']);
  });

  it('held writes stay pending until released, in order', async () => {
    const { db, control } = await openDb({ db: { writes: 'hold' } });
    const l = listen(db);
    await control.settle();
    let done = 0;
    const doc = db.collection('boards').doc('a');
    void doc.set({ v: 1 }).then(() => done++);
    void doc.set({ v: 2 }).then(() => done++); // overlapping: v1 must not do this
    await control.settle();
    expect(done).toBe(0);
    expect(l.last().docs[0]?.data()).toEqual({ v: 2 });
    expect(l.last().metadata.hasPendingWrites).toBe(true);
    expect(control.writes().map((w) => [w.status, w.overlapped])).toEqual([
      ['held', false],
      ['held', true],
    ]);
    expect(control.releaseWrites(1)).toBe(1);
    await control.settle();
    expect(done).toBe(1);
    expect(control.serverDoc('boards/a')).toEqual({ v: 1 });
    expect(l.last().metadata.hasPendingWrites).toBe(true); // v2 still pending
    control.holdWrites(false);
    expect(control.releaseWrites()).toBe(1);
    await control.settle();
    expect(done).toBe(2);
    expect(control.serverDoc('boards/a')).toEqual({ v: 2 });
    expect(meta(l.last())).toEqual({ fromCache: false, hasPendingWrites: false });
  });

  it('writeDelayMs delays commits', async () => {
    vi.useFakeTimers();
    const fake = createFakeClaude({ db: { writeDelayMs: 300 } });
    const p = fake.claude?.use('db');
    await vi.advanceTimersByTimeAsync(0);
    const db = (await p) as DB;
    void db.collection('boards').doc('a').set({ v: 1 });
    await vi.advanceTimersByTimeAsync(299);
    expect(fake.control.serverDoc('boards/a')).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(fake.control.serverDoc('boards/a')).toEqual({ v: 1 });
  });

  it('a write before the store answers shows as fromCache, and survives the confirm', async () => {
    const { db, control } = await openDb({ db: { confirm: 'manual', cache: 'none' } });
    const l = listen(db);
    await control.settle();
    expect(l.snaps).toHaveLength(0);
    await db.collection('boards').doc('a').set(BOARD_A);
    await control.settle();
    expect(l.snaps.map(meta)).toEqual([
      { fromCache: true, hasPendingWrites: true },
      { fromCache: true, hasPendingWrites: false },
    ]);
    control.confirm();
    expect(meta(l.last())).toEqual({ fromCache: false, hasPendingWrites: false });
    expect(l.ids()).toEqual(['a']);
  });
});

describe('db: delete', () => {
  it('removes the document: pending at once, then confirmed; other viewers see it gone', async () => {
    const { db, control } = await openDb({
      db: { docs: { 'boards/a': BOARD_A, 'boards/b': BOARD_B } },
    });
    const l = listen(db);
    await control.settle();
    const p = db.collection('boards').doc('a').delete();
    await Promise.resolve();
    expect(l.ids()).toEqual(['b']);
    expect(l.last().metadata.hasPendingWrites).toBe(true);
    expect(
      l
        .last()
        .docChanges()
        .map((c) => [c.type, c.doc.id, c.oldIndex, c.newIndex]),
    ).toEqual([['removed', 'a', 0, -1]]);
    await p;
    await control.settle();
    expect(meta(l.last())).toEqual({ fromCache: false, hasPendingWrites: false });
    expect(control.serverDocs('boards')).toEqual({ b: BOARD_B });
    expect(control.writes().map((w) => [w.op, w.path, w.status])).toEqual([
      ['delete', 'boards/a', 'confirmed'],
    ]);
  });

  it('is idempotent: deleting a missing document resolves', async () => {
    const { db, control } = await openDb();
    await expect(db.collection('boards').doc('nope').delete()).resolves.toBeUndefined();
    await expect(db.collection('boards').doc('nope').delete()).resolves.toBeUndefined();
    expect(control.writes().map((w) => w.status)).toEqual(['confirmed', 'confirmed']);
  });

  it('takes injected errors like set, at call and at commit', async () => {
    const docs = { 'boards/a': BOARD_A };
    const { db, control } = await openDb({ db: { docs } });
    const l = listen(db);
    await control.settle();
    control.failNext({ op: 'db.delete', code: 'unavailable' });
    await expect(db.collection('boards').doc('a').delete()).rejects.toMatchObject({
      code: 'unavailable',
    });
    expect(control.serverDocs('boards')).toEqual({ a: BOARD_A });
    control.failNext({ op: 'db.delete', code: 'quota_exceeded', at: 'commit' });
    const p = db.collection('boards').doc('a').delete();
    await Promise.resolve();
    expect(l.ids()).toEqual([]);
    await expect(p).rejects.toMatchObject({ code: 'quota_exceeded' });
    expect(l.ids()).toEqual(['a']); // rolled back
    expect(meta(l.last())).toEqual({ fromCache: false, hasPendingWrites: false });
    expect(control.serverDocs('boards')).toEqual({ a: BOARD_A });
  });
});

describe('db: another viewer', () => {
  it('remote writes and deletes arrive as confirmed snapshots', async () => {
    const { db, control } = await openDb({ db: { docs: { 'boards/a': BOARD_A } } });
    const l = listen(db);
    await control.settle();
    control.remoteSet('boards/b', BOARD_B);
    expect(meta(l.last())).toEqual({ fromCache: false, hasPendingWrites: false });
    expect(l.ids()).toEqual(['a', 'b']);
    expect(Object.isFrozen(l.last().docs[1]?.data())).toBe(true);
    control.remoteDelete('boards/a');
    expect(l.ids()).toEqual(['b']);
  });

  it('while the page has an unconfirmed write, remote snapshots carry hasPendingWrites', async () => {
    const { db, control } = await openDb({ db: { writes: 'hold' } });
    const l = listen(db);
    await control.settle();
    void db.collection('boards').doc('mine').set({ v: 1 });
    await control.settle();
    control.remoteSet('boards/theirs', { v: 2 });
    expect(l.ids()).toEqual(['mine', 'theirs']);
    expect(l.last().metadata.hasPendingWrites).toBe(true);
  });

  it('a remote write to a document with a pending own write stays hidden until confirmed', async () => {
    const { db, control } = await openDb({ db: { writes: 'hold' } });
    const l = listen(db);
    await control.settle();
    void db.collection('boards').doc('a').set({ v: 'mine' });
    await control.settle();
    control.remoteSet('boards/a', { v: 'theirs' });
    expect(l.last().docs[0]?.data()).toEqual({ v: 'mine' });
    control.releaseWrites();
    await control.settle();
    expect(control.serverDoc('boards/a')).toEqual({ v: 'mine' }); // last writer wins
  });

  it('changes nothing for other collections and delivers nothing when nothing changed', async () => {
    const { db, control } = await openDb();
    const l = listen(db);
    await control.settle();
    const n = l.snaps.length;
    control.remoteSet('other/x', { v: 1 });
    expect(l.snaps).toHaveLength(n);
  });
});

describe('db: errors', () => {
  it('rejects an injected error at call time; nothing reaches the store or snapshots', async () => {
    const { db, control } = await openDb();
    const l = listen(db);
    await control.settle();
    const n = l.snaps.length;
    for (const code of [
      'invalid_argument',
      'revoked',
      'not_granted',
      'quota_exceeded',
      'unavailable',
    ] as const) {
      control.failNext({ op: 'db.set', code });
      const err = await db
        .collection('boards')
        .doc('a')
        .set(BOARD_A)
        .catch((e: unknown) => e);
      expect(err).toEqual({ code, message: expect.any(String) });
    }
    await control.settle();
    expect(l.snaps).toHaveLength(n);
    expect(control.serverDocs('boards')).toEqual({});
    expect(control.writes().map((w) => w.status)).toEqual(Array(5).fill('failed'));
  });

  it("an error injected 'at commit' shows the write as pending, then rolls it back", async () => {
    const { db, control } = await openDb();
    const l = listen(db);
    await control.settle();
    control.failNext({ op: 'db.set', code: 'quota_exceeded', at: 'commit' });
    const p = db.collection('boards').doc('a').set(BOARD_A);
    await Promise.resolve();
    expect(l.ids()).toEqual(['a']);
    await expect(p).rejects.toMatchObject({ code: 'quota_exceeded' });
    expect(l.ids()).toEqual([]);
    expect(l.last().metadata.hasPendingWrites).toBe(false);
  });

  it('honours times, always and path', async () => {
    const { db, control } = await openDb();
    const set = (id: string) =>
      db
        .collection('boards')
        .doc(id)
        .set({})
        .then(
          () => 'ok',
          (e: DbError) => e.code,
        );
    control.failNext({ op: 'db.set', code: 'unavailable', times: 2 });
    expect([await set('a'), await set('a'), await set('a')]).toEqual([
      'unavailable',
      'unavailable',
      'ok',
    ]);
    control.failNext({ op: 'db.set', code: 'revoked', path: 'boards/b', times: 'always' });
    expect([await set('a'), await set('b'), await set('b')]).toEqual(['ok', 'revoked', 'revoked']);
    control.clearFailures();
    expect(await set('b')).toBe('ok');
  });

  it('rejects invalid bodies with invalid_argument, and bad paths with TypeError', async () => {
    const { db, control } = await openDb();
    const col = db.collection('boards');
    const asBody = (v: unknown) => v as Record<string, unknown>;
    await expect(col.doc('a').set(asBody([1]))).rejects.toMatchObject({ code: 'invalid_argument' });
    await expect(col.doc('a').set(asBody(null))).rejects.toMatchObject({
      code: 'invalid_argument',
    });
    await expect(col.doc('a').set({ big: 'x'.repeat(256 * 1024) })).rejects.toMatchObject({
      code: 'invalid_argument',
    });
    let deep: Record<string, unknown> = {};
    for (let i = 0; i < 40; i++) deep = { d: deep };
    await expect(col.doc('a').set(deep)).rejects.toMatchObject({ code: 'invalid_argument' });
    expect(() => col.doc('a/b')).toThrow(TypeError);
    expect(() => col.doc('..')).toThrow(TypeError);
    expect(() => db.collection('boards/x')).toThrow(TypeError);
    expect(() => db.collection('bad path')).toThrow(TypeError);
    expect(control.serverDocs('boards')).toEqual({});
  });

  it('a subscribe-time error reaches the error callback once, asynchronously', async () => {
    const { db, control } = await openDb();
    control.failNext({ op: 'db.onSnapshot', code: 'invalid_argument' });
    const l = listen(db);
    expect(l.errors).toEqual([]);
    await control.settle();
    expect(l.errors.map((e) => e.code)).toEqual(['invalid_argument']);
    expect(l.snaps).toEqual([]);
    expect(control.activeListeners()).toBe(0);
  });

  it('failListeners ends every listener with one terminal error', async () => {
    const { db, control } = await openDb();
    const l = listen(db);
    await control.settle();
    const n = l.snaps.length;
    expect(control.failListeners('unavailable')).toBe(1);
    expect(control.failListeners('unavailable')).toBe(0);
    expect(l.errors.map((e) => e.code)).toEqual(['unavailable']);
    control.remoteSet('boards/a', BOARD_A);
    expect(l.snaps).toHaveLength(n); // dead: never fires again
    expect(control.deliveries().at(-1)).toEqual({
      listener: 1,
      kind: 'error',
      collection: 'boards',
      code: 'unavailable',
    });
  });

  it('revoke is terminal: listeners get revoked once, unconfirmed and later calls fail', async () => {
    const { db, control } = await openDb({ db: { writes: 'hold' } });
    const l = listen(db);
    await control.settle();
    const held = db.collection('boards').doc('a').set(BOARD_A);
    control.revoke();
    await expect(held).rejects.toMatchObject({ code: 'revoked' });
    expect(l.errors.map((e) => e.code)).toEqual(['revoked']);
    await expect(db.collection('boards').doc('a').set(BOARD_A)).rejects.toMatchObject({
      code: 'revoked',
    });
    await expect(db.collection('boards').doc('a').delete()).rejects.toMatchObject({
      code: 'revoked',
    });
    const again = listen(db);
    await control.settle();
    expect(again.errors.map((e) => e.code)).toEqual(['revoked']);
    expect(l.errors).toHaveLength(1);
    expect(control.serverDocs('boards')).toEqual({});
  });

  it('without an error callback, a terminal error goes to reportError', async () => {
    const reportError = vi.fn();
    const env: FakeClaudeEnv = { setTimeout: (fn, ms) => setTimeout(fn, ms), reportError };
    const { db, control } = await openDb({}, env);
    db.collection('boards').onSnapshot(() => undefined);
    await control.settle();
    control.failListeners('resource_exhausted');
    expect(reportError).toHaveBeenCalledWith({
      code: 'resource_exhausted',
      message: expect.any(String),
    });
  });

  it('an exception thrown by a page callback is reported, not swallowed', async () => {
    const reportError = vi.fn();
    const env: FakeClaudeEnv = { setTimeout: (fn, ms) => setTimeout(fn, ms), reportError };
    const { db, control } = await openDb({}, env);
    db.collection('boards').onSnapshot(() => {
      throw new Error('boom');
    });
    await control.settle();
    expect(reportError).toHaveBeenCalledWith(new Error('boom'));
  });

  it('the 65th active listener fails with resource_exhausted', async () => {
    const { db, control } = await openDb();
    for (let i = 0; i < 64; i++) db.collection('boards').onSnapshot(() => undefined);
    const l = listen(db);
    await control.settle();
    expect(l.errors.map((e) => e.code)).toEqual(['resource_exhausted']);
    expect(control.activeListeners()).toBe(64);
  });
});

describe('db: unsubscribe', () => {
  it('is idempotent, and no callback fires afterwards', async () => {
    const { db, control } = await openDb();
    const l = listen(db);
    l.unsubscribe();
    l.unsubscribe();
    await control.settle();
    control.remoteSet('boards/a', BOARD_A);
    control.failListeners('unavailable');
    expect(l.snaps).toEqual([]);
    expect(l.errors).toEqual([]);
    expect(control.activeListeners()).toBe(0);
  });
});

describe('assets', () => {
  it('uploads, lists and deletes; ids serve at /_blob/<id>', async () => {
    const { claude, control } = createFakeClaude({
      assets: { items: [{ id: 'seeded', contentType: 'image/png', base64: btoa('png!') }] },
    });
    const assets = await claude?.use('assets');
    if (!assets) throw new Error('assets missing');
    const a = await assets.upload(new Blob(['hello'], { type: 'image/webp' }));
    expect(a).toEqual({
      id: 'asset-1',
      url: '/_blob/asset-1',
      sizeBytes: 5,
      contentType: 'image/webp',
    });
    expect((await assets.list()).assets.map((x) => x.id)).toEqual(['seeded', 'asset-1']);
    expect(await control.assetBase64('asset-1')).toBe(btoa('hello'));
    expect(await control.assetBase64('seeded')).toBe(btoa('png!'));
    expect(control.assetContentType('seeded')).toBe('image/png');
    await assets.delete('seeded');
    expect(control.assets()).toEqual([{ id: 'asset-1', contentType: 'image/webp', sizeBytes: 5 }]);
    expect(await control.assetBase64('seeded')).toBeNull();
  });

  it('takes injected errors on every call', async () => {
    const { claude, control } = createFakeClaude();
    const assets = await claude?.use('assets');
    if (!assets) throw new Error('assets missing');
    control.failNext({ op: 'assets.upload', code: 'rate_limited' });
    control.failNext({ op: 'assets.list', code: 'unavailable' });
    control.failNext({ op: 'assets.delete', code: 'unavailable' });
    await expect(assets.upload(new Blob(['x']))).rejects.toMatchObject({ code: 'rate_limited' });
    await expect(assets.list()).rejects.toMatchObject({ code: 'unavailable' });
    await expect(assets.delete('x')).rejects.toMatchObject({ code: 'unavailable' });
    expect(control.assets()).toEqual([]);
  });
});

describe('downloads', () => {
  it('records saves, and declines on demand', async () => {
    const { claude, control } = createFakeClaude();
    const downloads = await claude?.use('downloads');
    if (!downloads) throw new Error('downloads missing');
    await downloads.save({ filename: 'a.json', data: '{"x":1}' });
    control.failNext({ op: 'downloads.save', code: 'declined' });
    await expect(downloads.save({ filename: 'b.json', data: '{}' })).rejects.toMatchObject({
      code: 'declined',
    });
    expect(control.saves()).toEqual([
      { filename: 'a.json', data: '{"x":1}', outcome: 'saved' },
      { filename: 'b.json', data: '{}', outcome: 'declined' },
    ]);
  });
});

describe('desktop', () => {
  it('browser: install state, request and open, recorded', async () => {
    const { claude, control } = createFakeClaude({ desktop: { kind: 'browser' } });
    const desktop = await claude?.use('desktop');
    const install = desktop?.install;
    if (!install?.open) throw new Error('install.open missing');
    expect(desktop?.window).toBeUndefined();
    expect(await install.state()).toBe('available');
    expect(await install.request()).toBe('installed');
    expect(await install.state()).toBe('installed');
    expect(await install.open()).toBe('opened');
    control.setDesktopInstallState('cancelled');
    expect(await install.state()).toBe('cancelled');
    expect(control.desktopCalls().map((c) => c.method)).toEqual([
      'install.state',
      'install.request',
      'install.state',
      'install.open',
      'install.state',
    ]);
  });

  it('browser without open', async () => {
    const { claude } = createFakeClaude({ desktop: { kind: 'browser', canOpen: false } });
    expect((await claude?.use('desktop'))?.install?.open).toBeUndefined();
  });

  it('app: window and dock icon', async () => {
    const { claude, control } = createFakeClaude({ desktop: { kind: 'app' } });
    const desktop = await claude?.use('desktop');
    expect(desktop?.window).toBeTruthy();
    await desktop?.app?.dock?.setIcon('data:image/png;base64,AA==');
    expect(control.desktopCalls()).toEqual([
      { method: 'app.dock.setIcon', args: ['data:image/png;base64,AA=='] },
    ]);
  });
});

describe('init script', () => {
  it('installs a working, self-contained fake in a fresh window', async () => {
    const window = new Window({ url: 'http://127.0.0.1/' });
    try {
      window.eval(fakeClaudeInitScript({ db: { docs: { 'boards/a': BOARD_A } } }));
      const page = window as unknown as {
        claude: { use(name: 'db'): Promise<DB | null> };
        [CONTROL_GLOBAL]: FakeClaudeControl;
      } & Record<string, unknown>;
      expect(Object.keys(window)).not.toContain(CONTROL_GLOBAL);
      const control = page[CONTROL_GLOBAL];
      const db = await page.claude.use('db');
      const seen: string[][] = [];
      db?.collection('boards').onSnapshot((s) => seen.push(s.docs.map((d) => d.id)));
      await control.settle();
      expect(seen).toEqual([['a'], ['a']]);
      await db?.collection('boards').doc('b').set(BOARD_B);
      expect(control.serverDocs('boards')).toEqual({ a: BOARD_A, b: BOARD_B });
    } finally {
      await window.happyDOM.close();
    }
  });

  it('absent: installs only the control global, no window.claude', () => {
    const window = new Window({ url: 'http://127.0.0.1/' });
    window.eval(fakeClaudeInitScript({ absent: true }));
    expect((window as unknown as Record<string, unknown>).claude).toBeUndefined();
    void window.happyDOM.close();
  });
});

describe('db: an unreachable store', () => {
  it("'never': own writes show as pending but neither commit nor resolve until reachable", async () => {
    const { db, control } = await openDb({ db: { confirm: 'never', cache: 'none' } });
    const l = listen(db);
    let settled = '';
    void db
      .collection('boards')
      .doc('a')
      .set(BOARD_A)
      .then(() => (settled += 'set '));
    void db
      .collection('boards')
      .doc('gone')
      .delete()
      .then(() => (settled += 'delete '));
    await control.settle();
    expect(settled).toBe('');
    expect(control.serverDocs('boards')).toEqual({});
    expect(control.writes().map((w) => w.status)).toEqual(['pending', 'pending']);
    expect(l.ids()).toEqual(['a']);
    expect(meta(l.last())).toEqual({ fromCache: true, hasPendingWrites: true });
    control.confirm(); // the store becomes reachable
    await control.settle();
    expect(settled).toBe('set delete ');
    expect(control.serverDocs('boards')).toEqual({ a: BOARD_A });
    expect(meta(l.last())).toEqual({ fromCache: false, hasPendingWrites: false });
  });

  it("'never': released held writes also wait for the store", async () => {
    const { db, control } = await openDb({ db: { confirm: 'never', writes: 'hold' } });
    let done = false;
    void db
      .collection('boards')
      .doc('a')
      .set({ v: 1 })
      .then(() => (done = true));
    expect(control.releaseWrites()).toBe(1);
    await control.settle();
    expect(done).toBe(false);
    control.confirm();
    await control.settle();
    expect(done).toBe(true);
  });

  it("'manual': writes commit before the store answers the listener", async () => {
    const { db, control } = await openDb({ db: { confirm: 'manual' } });
    await db.collection('boards').doc('a').set({ v: 1 });
    expect(control.serverDoc('boards/a')).toEqual({ v: 1 });
  });
});

describe('use() order', () => {
  it('answers in call order by default; per-capability delays reorder them', async () => {
    const order = async (config: FakeClaudeConfig) => {
      const { claude } = createFakeClaude(config);
      const seen: string[] = [];
      await Promise.all(
        (['db', 'assets', 'downloads'] as const).map((n) =>
          claude?.use(n).then(() => seen.push(n)),
        ),
      );
      return seen;
    };
    expect(await order({})).toEqual(['db', 'assets', 'downloads']);
    expect(await order({ useDelayMs: { db: 20, assets: 10 } })).toEqual([
      'downloads',
      'assets',
      'db',
    ]);
    expect(await order({ useDelayMs: 5 })).toEqual(['db', 'assets', 'downloads']);
  });
});

describe('db: commit failures', () => {
  it('a commit failure queued after the write was held still applies', async () => {
    const { db, control } = await openDb({ db: { writes: 'hold' } });
    const l = listen(db);
    await control.settle();
    const p = db
      .collection('boards')
      .doc('a')
      .set({ v: 1 })
      .then(
        () => 'ok',
        (e: DbError) => e.code,
      );
    await control.settle();
    control.failNext({ op: 'db.set', code: 'quota_exceeded', at: 'commit' });
    control.releaseWrites();
    expect(await p).toBe('quota_exceeded');
    expect(l.ids()).toEqual([]);
    expect(control.serverDocs('boards')).toEqual({});
  });

  it('a commit failure is not spent on a write rejected at call time', async () => {
    const { db, control } = await openDb();
    control.failNext({ op: 'db.set', code: 'unavailable', at: 'commit' });
    const notAnObject = [] as unknown as Record<string, unknown>;
    await expect(db.collection('boards').doc('a').set(notAnObject)).rejects.toMatchObject({
      code: 'invalid_argument',
    });
    await expect(db.collection('boards').doc('a').set({})).rejects.toMatchObject({
      code: 'unavailable',
    });
  });
});

describe('db: listener edge cases', () => {
  it('unsubscribe before a pending setup error: no callback fires', async () => {
    const reportError = vi.fn();
    const env: FakeClaudeEnv = { setTimeout: (fn, ms) => setTimeout(fn, ms), reportError };
    const { db, control } = await openDb({}, env);
    control.failNext({ op: 'db.onSnapshot', code: 'invalid_argument', times: 2 });
    const l = listen(db);
    l.unsubscribe();
    db.collection('boards').onSnapshot(() => undefined)(); // and without an error callback
    await control.settle();
    expect(l.errors).toEqual([]);
    expect(reportError).not.toHaveBeenCalled();
    expect(control.deliveries()).toEqual([]);
  });

  it('db failures take only platform codes; other capabilities take any string', () => {
    const { control } = createFakeClaude();
    // @ts-expect-error -- 'declined' is not a DbErrorCode, so db ops refuse it
    control.failNext({ op: 'db.set', code: 'declined' });
    // @ts-expect-error -- failListeners takes only db codes
    control.failListeners('rate_limited');
    control.failNext({ op: 'db.onSnapshot', code: 'queue_overflow' });
    control.failNext({ op: 'downloads.save', code: 'declined' });
    control.clearFailures();
  });

  it('a metadata-only change gives a new doc snapshot reported as modified, same body', async () => {
    const { db, control } = await openDb({ db: { docs: { 'boards/a': BOARD_A } } });
    const l = listen(db);
    await control.settle();
    const cached = l.snaps[0] as PlatformQuerySnapshot;
    const confirmed = l.snaps[1] as PlatformQuerySnapshot;
    expect(confirmed.docs[0]).not.toBe(cached.docs[0]);
    expect(confirmed.docs[0]?.data()).toBe(cached.docs[0]?.data());
    expect(confirmed.docChanges().map((c) => c.type)).toEqual(['modified']);
  });

  it('a listener whose callback throws stays alive', async () => {
    const reportError = vi.fn();
    const env: FakeClaudeEnv = { setTimeout: (fn, ms) => setTimeout(fn, ms), reportError };
    const { db, control } = await openDb({}, env);
    let calls = 0;
    db.collection('boards').onSnapshot(() => {
      calls++;
      throw new Error('boom');
    });
    await control.settle();
    const before = calls;
    control.remoteSet('boards/a', BOARD_A);
    expect(calls).toBe(before + 1);
    expect(control.activeListeners()).toBe(1);
    expect(reportError).toHaveBeenCalledTimes(calls);
  });
});

describe('page loads', () => {
  /** A sessionStorage stand-in shared by successive runtimes (page loads). */
  function tab(): FakeClaudeEnv {
    let saved: string | null = null;
    const storage = {
      load: () => saved,
      save: (s: string) => {
        saved = s;
      },
    };
    return { setTimeout: (fn, ms) => setTimeout(fn, ms), storage };
  }

  it('a reload keeps the store: the cached copy first, then the confirmed one', async () => {
    const env = tab();
    const config: FakeClaudeConfig = { db: { docs: { 'boards/a': BOARD_A } } };
    const first = await openDb(config, env);
    listen(first.db);
    await first.control.settle();
    await first.db.collection('boards').doc('b').set(BOARD_B);
    first.control.remoteSet('boards/c', { name: 'C' });
    await first.db.collection('boards').doc('a').delete();
    await first.control.settle();

    const second = await openDb(config, env); // the next load: same config, same tab
    const l = listen(second.db);
    await second.control.settle();
    expect(l.snaps.map((s) => [s.metadata.fromCache, l.ids(s)])).toEqual([
      [true, ['b', 'c']],
      [false, ['b', 'c']],
    ]);
    expect(second.control.serverDocs('boards')).toEqual({ b: BOARD_B, c: { name: 'C' } });
    expect(second.control.writes()).toEqual([]); // logs start afresh
  });

  it('a reload before the store answered keeps the stale cache', async () => {
    const env = tab();
    const config: FakeClaudeConfig = {
      db: { docs: { 'boards/a': BOARD_A }, cache: { 'boards/old': { v: 0 } }, confirm: 'manual' },
    };
    const first = await openDb(config, env);
    first.control.remoteSet('boards/b', BOARD_B); // changes the store, not the page's cache
    const second = await openDb(config, env);
    const l = listen(second.db);
    await second.control.settle();
    expect(l.ids()).toEqual(['old']);
    second.control.confirm();
    expect(l.ids()).toEqual(['a', 'b']);
  });

  it('assets survive a reload, and new ids continue after them', async () => {
    const env = tab();
    const first = createFakeClaude({}, env);
    const a = await (
      await first.claude?.use('assets')
    )?.upload(new Blob(['one'], { type: 'image/png' }));
    expect(a?.id).toBe('asset-1');
    const second = createFakeClaude({ assets: { items: [] } }, env);
    expect(second.control.assets()).toEqual([
      { id: 'asset-1', contentType: 'image/png', sizeBytes: 3 },
    ]);
    expect(await second.control.assetBase64('asset-1')).toBe(btoa('one'));
    const b = await (await second.claude?.use('assets'))?.upload(new Blob(['two']));
    expect(b?.id).toBe('asset-2');
  });

  it('without storage, or with persistAcrossLoads: false, every runtime starts from config', async () => {
    const a = await openDb();
    await a.db.collection('boards').doc('x').set({ v: 1 });
    const b = await openDb();
    expect(b.control.serverDocs('boards')).toEqual({});
    expect(fakeClaudeInitScript({ persistAcrossLoads: false })).toContain('const storage = false');
  });
});
