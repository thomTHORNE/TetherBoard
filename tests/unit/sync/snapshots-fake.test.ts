// The same checks as the stub-driven tests, but with the snapshots made by the
// fake Claude runtime (tests/support/fake-claude): v1 boots against the fake,
// and another viewer's writes, the cache and the confirmed answer arrive as the
// platform's contract says. This shows the stub's snapshots are the ones the
// fake (and so the platform) delivers. The oracle's clock is manual, so the
// fake's own timers move with v1.advance().
import { afterEach, describe, expect, it } from 'vitest';
import { body, card, expectShape } from './helpers';
import type { JsonObject } from '../../support/fake-claude/types';
import { DbSession } from './rig';

const openSessions: DbSession[] = [];
afterEach(async () => {
  for (const s of openSessions.splice(0)) await s.close();
});

/** A board body the fake accepts (JSON). */
const json = (name: string, createdAt: number, extra: Record<string, unknown> = {}): JsonObject =>
  body(name, createdAt, extra) as JsonObject;

const A = json('Alpha', 100, { cards: [card('a1', 10, 20)] });
const B = json('Beta', 200, { cards: [card('b1', 5, 5)] });

const open = async (db: Record<string, unknown>, extra: object = {}): Promise<DbSession> => {
  const s = await DbSession.withFake({
    useDelayMs: { db: 100 },
    db: { confirm: 'manual', docs: db as never, ...extra },
  });
  openSessions.push(s);
  return s;
};
const start = (s: DbSession) => s.viaFake(() => s.v1.advance(100), { startsDb: true });
const fakeOf = (s: DbSession) => s.v1.fake as NonNullable<typeof s.v1.fake>;

describe('a returning viewer', () => {
  it('loads from the cached snapshot, then the confirmed one changes nothing', async () => {
    const s = await open({ 'boards/a': A, 'boards/b': B });
    const loaded = await start(s);
    expect(loaded.loadedNow).toBe(true);
    expect(loaded.opened).toBe('a');
    const confirmed = await s.viaFake(() => fakeOf(s).confirm());
    expectShape(confirmed.action, { kind: 'none' });
    expect(confirmed.reason).toBe('same-body');
    expect(s.v1.errors).toEqual([]);
  });

  it('a stale cache is replaced by the confirmed snapshot', async () => {
    const s = await open(
      { 'boards/a': A, 'boards/b': B },
      { cache: { 'boards/a': A, 'boards/gone': json('Gone', 50) } },
    );
    const loaded = await start(s);
    // The cache lists a board that no longer exists; the oldest of its two is opened.
    expect(loaded.opened).toBe('gone');
    const confirmed = await s.viaFake(() => fakeOf(s).confirm());
    expectShape(confirmed.action, { kind: 'reopen' });
    expect(confirmed.opened).toBe('a');
  });
});

describe('a first visit', () => {
  it('ignores the empty cached snapshot and creates a board after the confirmed one', async () => {
    const s = await open({}, { cache: 'empty' });
    const cached = await start(s);
    expect(cached.skipped).toBe(true);
    const confirmed = await s.viaFake(() => fakeOf(s).confirm());
    expect(confirmed.created).toBe('My first board');
    expect(s.boards()).toHaveLength(1);
  });
});

describe('other viewers', () => {
  const loadedWith = async (): Promise<DbSession> => {
    const s = await open({ 'boards/a': A, 'boards/b': B });
    await start(s);
    await s.viaFake(() => fakeOf(s).confirm());
    return s;
  };

  it('an edit to the open board is applied', async () => {
    const s = await loadedWith();
    const edited = json('Alpha', 100, { cards: [card('a1', 10, 20, { title: 'Remote edit' })] });
    const info = await s.viaFake(() => fakeOf(s).remoteSet('boards/a', edited));
    expect(info.action?.kind).toBe('apply');
    expect(JSON.stringify(s.v1.get('state'))).toContain('Remote edit');
  });

  it('an edit to another board only refreshes the list', async () => {
    const s = await loadedWith();
    const info = await s.viaFake(() => fakeOf(s).remoteSet('boards/b', json('Beta 2', 200)));
    expectShape(info.action, { kind: 'none' });
    expect(s.boards().find(([k]) => k === 'b')?.[1].name).toBe('Beta 2');
  });

  it('a new board appears in the list', async () => {
    const s = await loadedWith();
    await s.viaFake(() => fakeOf(s).remoteSet('boards/c', json('Gamma', 300)));
    expect(s.boards().map(([k]) => k)).toEqual(['a', 'b', 'c']);
  });

  it('deleting the open board opens the oldest remaining one', async () => {
    const s = await loadedWith();
    const info = await s.viaFake(() => fakeOf(s).remoteDelete('boards/a'));
    expectShape(info.action, { kind: 'reopen' });
    expect(info.opened).toBe('b');
  });

  it('deleting every board creates an "Untitled board"', async () => {
    const s = await loadedWith();
    await s.viaFake(() => fakeOf(s).remoteDelete('boards/b'));
    const info = await s.viaFake(() => fakeOf(s).remoteDelete('boards/a'));
    expectShape(info.action, { kind: 'reopen' });
    expect(info.created).toBe('Untitled board');
  });

  it('an edit while the page has unsaved work is parked, not applied', async () => {
    const s = await loadedWith();
    s.busy('dirty');
    const edited = json('Alpha', 100, { cards: [card('a1', 10, 20, { title: 'While busy' })] });
    const info = await s.viaFake(() => fakeOf(s).remoteSet('boards/a', edited));
    expect(info.action?.kind).toBe('defer');
    expect(JSON.stringify(s.v1.get('pendingRemote'))).toContain('While busy');
    expect(JSON.stringify(s.v1.get('state'))).not.toContain('While busy');
  });
});

describe("the page's own writes", () => {
  it('arrive as a pending snapshot and a confirmed one, and neither is applied', async () => {
    const s = await open({ 'boards/a': A }, { confirm: 'auto' });
    await s.v1.advance(100);
    await s.v1.advance(100);
    expect(s.v1.get('currentId')).toBe('a');
    const stateBefore = s.v1.get('state') as { cards: { title: string }[] };
    (stateBefore.cards[0] as { title: string }).title = 'My edit';
    s.v1.fn.scheduleSave();
    await s.v1.advance(1000);
    const fake = fakeOf(s);
    const writes = fake.writes();
    expect(writes).toHaveLength(1);
    expect(writes[0]?.status).toBe('confirmed');
    const own = fake
      .deliveries()
      .filter((d) => d.kind === 'snapshot')
      .slice(-2);
    // A pending snapshot, then the confirmed one.
    expect(own.map((d) => d.kind === 'snapshot' && d.hasPendingWrites)).toEqual([true, false]);
    expect(s.v1.get('state')).toBe(stateBefore);
    expect(s.v1.get('pendingRemote')).toBeNull();
    expect(s.v1.get('lastSavedJson')).toBe(JSON.stringify(fake.serverDoc('boards/a')));
    expect(s.v1.errors).toEqual([]);
  });
});
