// The same checks as the stub-driven tests, but with the snapshots made by the
// fake Claude runtime (tests/support/fake-claude): the page boots against the
// fake, and another viewer's writes, the cache and the confirmed answer arrive
// as the platform's contract says. This shows the snapshots the tests build by
// hand are the ones the fake (and so the platform) delivers. The clock is
// manual, so the fake's own timers move only when the test advances it.
import { describe, expect, it } from 'vitest';
import { useSnapshot } from '../shared/snapshot';
import { body, card, expectShape } from './helpers';
import type { JsonObject } from '../../support/fake-claude/types';
import { type DbSession, useSessions } from './rig';

const snap = useSnapshot();
const sessions = useSessions(snap);

/** A board body the fake accepts (JSON). */
const json = (name: string, createdAt: number, extra: Record<string, unknown> = {}): JsonObject =>
  body(name, createdAt, extra) as JsonObject;

const A = json('Alpha', 100, { cards: [card('a1', 10, 20)] });
const B = json('Beta', 200, { cards: [card('b1', 5, 5)] });

const open = (db: Record<string, unknown>, extra: object = {}): DbSession =>
  sessions.withFake({
    useDelayMs: { db: 100 },
    db: { confirm: 'manual', docs: db as never, ...extra },
  });
const start = (s: DbSession) => s.startDb(100);

describe('a returning viewer', () => {
  it('loads from the cached snapshot, then the confirmed one changes nothing', async () => {
    const s = open({ 'boards/a': A, 'boards/b': B });
    const loaded = await start(s);
    expect(loaded.loadedNow).toBe(true);
    expect(loaded.opened).toBe('a');
    const confirmed = await s.confirm();
    expectShape(confirmed.action, { kind: 'none' });
    expect(confirmed.reason).toBe('same-body');
  });

  it('a stale cache is replaced by the confirmed snapshot', async () => {
    const s = open(
      { 'boards/a': A, 'boards/b': B },
      { cache: { 'boards/a': A, 'boards/gone': json('Gone', 50) } },
    );
    const loaded = await start(s);
    // The cache lists a board that no longer exists; the oldest of its two is opened.
    expect(loaded.opened).toBe('gone');
    const confirmed = await s.confirm();
    expectShape(confirmed.action, { kind: 'reopen' });
    expect(confirmed.opened).toBe('a');
  });
});

describe('a first visit', () => {
  it('ignores the empty cached snapshot and creates a board after the confirmed one', async () => {
    const s = open({}, { cache: 'empty' });
    const cached = await start(s);
    expect(cached.skipped).toBe(true);
    const confirmed = await s.confirm();
    expect(confirmed.created).toBe('My first board');
    expect(s.boardList()).toHaveLength(1);
  });
});

describe('other viewers', () => {
  const loadedWith = async (): Promise<DbSession> => {
    const s = open({ 'boards/a': A, 'boards/b': B });
    await start(s);
    await s.confirm();
    return s;
  };

  it('an edit to the open board is applied', async () => {
    const s = await loadedWith();
    const edited = json('Alpha', 100, { cards: [card('a1', 10, 20, { title: 'Remote edit' })] });
    const info = await s.remoteSet('boards/a', edited);
    expect(info.action?.kind).toBe('apply');
    expect(JSON.stringify(s.get('state'))).toContain('Remote edit');
  });

  it('an edit to another board only refreshes the list', async () => {
    const s = await loadedWith();
    const info = await s.remoteSet('boards/b', json('Beta 2', 200));
    expectShape(info.action, { kind: 'none' });
    expect(s.boardList().find(([k]) => k === 'b')?.[1].name).toBe('Beta 2');
  });

  it('a new board appears in the list', async () => {
    const s = await loadedWith();
    await s.remoteSet('boards/c', json('Gamma', 300));
    expect(s.boardList().map(([k]) => k)).toEqual(['a', 'b', 'c']);
  });

  it('deleting the open board opens the oldest remaining one', async () => {
    const s = await loadedWith();
    const info = await s.remoteDelete('boards/a');
    expectShape(info.action, { kind: 'reopen' });
    expect(info.opened).toBe('b');
  });

  it('deleting every board creates an "Untitled board"', async () => {
    const s = await loadedWith();
    await s.remoteDelete('boards/b');
    const info = await s.remoteDelete('boards/a');
    expectShape(info.action, { kind: 'reopen' });
    expect(info.created).toBe('Untitled board');
  });

  it('an edit while the page has unsaved work is parked, not applied', async () => {
    const s = await loadedWith();
    s.busy('dirty');
    const edited = json('Alpha', 100, { cards: [card('a1', 10, 20, { title: 'While busy' })] });
    const info = await s.remoteSet('boards/a', edited);
    expect(info.action?.kind).toBe('defer');
    expect(JSON.stringify(s.get('pendingRemote'))).toContain('While busy');
    expect(JSON.stringify(s.get('state'))).not.toContain('While busy');
  });
});
