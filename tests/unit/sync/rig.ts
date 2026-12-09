// The rigs. v1's sync logic lives in anonymous closures (the snapshot handler
// inside startDb, the storage read inside startLocal), so these drive v1's real
// code through the oracle and compare what v1 ended up with against what the
// new module's functions say should happen for the same input.
//
// Db mode (DbSession): the oracle boots against the fake runtime with the db
// answer delayed for ever, so v1 stays in its "connecting" state. The session
// then calls v1's own startDb with a stub database whose onSnapshot we hold, so
// a test pushes any snapshot it likes (fromCache, hasPendingWrites, empty,
// docs, any body): the fake can't produce every combination (it only sets
// hasPendingWrites for the page's own writes, and its bodies are JSON).
// Some tests still go through the real fake; see snapshots-fake.test.ts.
//
// Local mode (bootLocal): v1 boots with no window.claude and a seeded
// localStorage, so startLocal runs for real.
//
// What each push checks, step by step (the "model"):
//   skipSnapshot           -> v1 touched nothing
//   mergeSnapshot          -> v1's `boards` (insertion order, entry shape)
//   pickInitialBoard       -> the board finishLoad opened
//   remoteAction           -> reopen / park in pendingRemote / applyRemote / nothing
//   v1.fn.clean, bodyOf    -> the state and lastSavedJson those effects leave
import vm from 'node:vm';
import { afterEach, expect } from 'vitest';
import { loadV1Oracle, type V1Oracle, type V1OracleOptions } from '../../support/v1-oracle';
import type { FakeClaudeConfig, FakeClaudeControl } from '../../support/fake-claude/types';
import { shape, outcome, numOr0, type Entry, errorName } from './helpers';
import {
  compareBoards,
  entriesFromLocal,
  mergeSnapshot,
  parseLocalStore,
  pickInitialBoard,
  remoteAction,
  skipSnapshot,
} from './subject';
import type { RemoteAction } from './subject';

export const LAST_KEY = 'tether-last-board';
export const LOCAL_KEY = 'tether-boards-v2';
export const OLD_LOCAL_KEY = 'tether-board-v1';
export const URL_BASE = 'http://127.0.0.1:4174/v1.html';

type Ctx = vm.Context;
const ctxOf = (v1: V1Oracle): Ctx => v1.window as unknown as Ctx;

/** v1's Date.now(), read inside its own realm. */
export const v1Now = (v1: V1Oracle): number => vm.runInContext('Date.now()', ctxOf(v1)) as number;

/** Replaces Math.random in v1's realm. */
export function setV1Random(v1: V1Oracle, fn: () => number): void {
  (vm.runInContext('(f) => { Math.random = f; }', ctxOf(v1)) as (f: () => number) => void)(fn);
}

// ---------------------------------------------------------------------------
// The stub database.

export type SnapDoc = { id: string; data: unknown };
export type Snap = {
  fromCache: boolean;
  hasPendingWrites: boolean;
  empty: boolean;
  docs: SnapDoc[];
};

/** A snapshot; `empty` follows the docs unless given. */
export function snap(docs: SnapDoc[], o: Partial<Omit<Snap, 'docs'>> = {}): Snap {
  return {
    fromCache: o.fromCache ?? false,
    hasPendingWrites: o.hasPendingWrites ?? false,
    empty: o.empty ?? docs.length === 0,
    docs,
  };
}

export type StubDb = {
  db: unknown;
  deliver(s: Snap): void;
  deliverError(err: unknown): void;
  /** What v1 asked the stub to write. */
  writes: { id: string; body: unknown }[];
  listening(): boolean;
};

export function makeStubDb(): StubDb {
  let next: ((s: unknown) => void) | null = null;
  let fail: ((e: unknown) => void) | null = null;
  const writes: { id: string; body: unknown }[] = [];
  const db = {
    collection: (path: string) => {
      if (path !== 'boards') throw new Error(`unexpected collection ${path}`);
      return {
        onSnapshot: (n: (s: unknown) => void, e: (err: unknown) => void) => {
          next = n;
          fail = e;
          return () => {};
        },
        doc: (id: string) => ({
          set: (b: unknown) => {
            writes.push({ id, body: b });
            return Promise.resolve();
          },
          delete: () => Promise.resolve(),
        }),
      };
    },
  };
  return {
    db,
    writes,
    listening: () => next !== null,
    deliver: (s) => {
      if (!next) throw new Error('v1 has not subscribed');
      next({
        metadata: { fromCache: s.fromCache, hasPendingWrites: s.hasPendingWrites },
        empty: s.empty,
        size: s.docs.length,
        docs: s.docs.map((d) => ({ id: d.id, data: () => d.data })),
      });
    },
    deliverError: (err) => {
      if (!fail) throw new Error('v1 has not subscribed');
      fail(err);
    },
  };
}

// ---------------------------------------------------------------------------
// What a test can see of v1.

export type Observed = {
  loaded: boolean;
  currentId: string | null;
  boardsRef: Map<string, Entry>;
  pendingRemote: unknown;
  lastSavedJson: string | null;
  stateRef: unknown;
  stateShape: string;
  metaShape: string;
  status: { kind: string; text: string };
  readOnly: boolean;
  lastBoard: string | null;
  hash: string;
};

export function observe(v1: V1Oracle): Observed {
  const el = v1.window.document.querySelector('#status') as unknown as HTMLElement;
  return {
    loaded: v1.get('loaded') as boolean,
    currentId: v1.get('currentId') as string | null,
    boardsRef: v1.get('boards') as Map<string, Entry>,
    pendingRemote: v1.get('pendingRemote'),
    lastSavedJson: v1.get('lastSavedJson') as string | null,
    stateRef: v1.get('state'),
    stateShape: shape(v1.get('state')),
    metaShape: shape(v1.get('meta')),
    status: { kind: el.dataset.kind ?? '', text: el.textContent ?? '' },
    readOnly: v1.get('readOnly') as boolean,
    lastBoard: v1.window.localStorage.getItem(LAST_KEY),
    hash: v1.window.location.hash,
  };
}

export type Busy = 'none' | 'dirty' | 'writing' | 'interacting';

/** Makes v1 busy in exactly one way: its `dirty` or `writing` flag, or a card
 * drag in progress (what interacting() reads). */
export function setBusy(v1: V1Oracle, kind: Busy): void {
  v1.set('dirty', kind === 'dirty');
  v1.set('writing', kind === 'writing');
  v1.set('dragCardId', kind === 'interacting' ? 'dragged' : null);
}

export const isBusy = (v1: V1Oracle): boolean =>
  Boolean(v1.get('dirty') || v1.get('writing') || v1.fn.interacting());

// ---------------------------------------------------------------------------
// Which branches a corpus reached.

export const tally = new Map<string, number>();
const count = (key: string): void => {
  tally.set(key, (tally.get(key) ?? 0) + 1);
};

// ---------------------------------------------------------------------------
// The db session.

export type StepInfo = {
  /** skipSnapshot said the snapshot is ignored. */
  skipped: boolean;
  /** The snapshot loaded the app (finishLoad ran). */
  loadedNow: boolean;
  /** remoteAction's answer; null when skipped or loading. */
  action: RemoteAction | null;
  merged: Map<string, Entry> | null;
  /** The board v1 opened (initial or reopen), or null. */
  opened: string | null;
  /** The name of the board v1 created, or null. */
  created: string | null;
  /** Why 'none' was chosen, for coverage. */
  reason: string | null;
  after: Observed;
};

export type PrimeOptions = {
  boards?: readonly Entry[];
  currentId?: string | null;
  /** v1's lastSavedJson. Default: null. */
  lastSavedJson?: string | null;
};

export class DbSession {
  readonly stub = makeStubDb();
  private constructor(readonly v1: V1Oracle) {}

  /** v1 booted, subscribed to the stub, not loaded yet. */
  static async open(options: V1OracleOptions = {}): Promise<DbSession> {
    const v1 = await loadV1Oracle({
      fake: { capabilities: { db: 'available' }, useDelayMs: { db: 1e9 } },
      ...options,
    });
    const s = new DbSession(v1);
    v1.fn.startDb(s.stub.db);
    return s;
  }

  /** v1 booted against the real fake runtime, which delivers its own
   * snapshots; drive it with `viaFake`. The stub is not used. */
  static async withFake(fake: FakeClaudeConfig, options: V1OracleOptions = {}): Promise<DbSession> {
    return new DbSession(await loadV1Oracle({ fake, ...options }));
  }

  /** A session that is already loaded: `boards` is v1's board list,
   * `currentId` the open board (its state is loaded from its entry). */
  static async primed(p: PrimeOptions = {}, options: V1OracleOptions = {}): Promise<DbSession> {
    const s = await DbSession.open(options);
    const { v1 } = s;
    const list = p.boards ?? [];
    v1.set('boards', v1.toV1Realm(new Map(list.map((e) => [e.id, { ...e }]))));
    v1.set('loaded', true);
    if (p.currentId != null) {
      const e = list.find((x) => x.id === p.currentId);
      v1.set('currentId', p.currentId);
      if (e) {
        v1.set('meta', { name: e.name, createdAt: e.createdAt });
        v1.set('state', v1.fn.clean(e.data || {}));
      }
    }
    v1.set('lastSavedJson', p.lastSavedJson ?? null);
    return s;
  }

  /** Sets what finishLoad's pickInitialBoard reads: the page hash and the
   * last-board key. */
  seedLoad(o: { hash?: string; last?: string | null }): void {
    if (o.hash !== undefined) this.v1.window.location.hash = o.hash;
    if (o.last !== undefined) {
      if (o.last === null) this.v1.window.localStorage.removeItem(LAST_KEY);
      else this.v1.window.localStorage.setItem(LAST_KEY, o.last);
    }
  }

  busy(kind: Busy): void {
    setBusy(this.v1, kind);
  }

  /** Adds a board to v1's list without a snapshot (an unsaved one, say). */
  addBoard(e: Entry): void {
    (this.v1.get('boards') as Map<string, Entry>).set(e.id, this.v1.toV1Realm({ ...e }));
  }

  /** v1's board list as [key, entry] pairs. */
  boards(): [string, Entry][] {
    return [...(this.v1.get('boards') as Map<string, Entry>)];
  }

  /**
   * Runs `op`, which must make the fake deliver exactly one snapshot to v1
   * (a control call such as `remoteSet` or `confirm`, or a clock advance that
   * starts the db), and checks v1's reaction as `push` does.
   */
  async viaFake(
    op: () => void | Promise<void>,
    opts: { startsDb?: boolean } = {},
  ): Promise<StepInfo> {
    const fake = this.v1.fake as FakeClaudeControl;
    const seen = fake.deliveries().length;
    return this.step(
      op,
      () => {
        const fresh = fake
          .deliveries()
          .slice(seen)
          .filter((d) => d.kind === 'snapshot');
        expect(fresh, 'the operation delivers one snapshot').toHaveLength(1);
        const d = fresh[0] as Extract<(typeof fresh)[number], { kind: 'snapshot' }>;
        const view = d.fromCache ? fake.persistedState().cache : fake.persistedState().docs;
        return {
          fromCache: d.fromCache,
          hasPendingWrites: d.hasPendingWrites,
          empty: d.ids.length === 0,
          docs: d.ids.map((id) => ({ id, data: view['boards/' + id] })),
        };
      },
      false,
      opts.startsDb,
    );
  }

  /** Delivers a snapshot and returns what happened, without checking it. */
  async deliverUnchecked(s: Snap): Promise<ReturnType<typeof outcome>> {
    const out = outcome(() => this.stub.deliver(s));
    await this.settle();
    return out;
  }

  /** Lets v1's async continuations (openBoard after flushNow) finish. A
   * `writing` flag left on would hold a reopen in flushNow's sleep loop. */
  async settle(): Promise<void> {
    if (this.v1.get('writing')) {
      this.v1.set('writing', false);
      await this.v1.advance(60);
    } else await this.v1.advance(0);
  }

  /**
   * Delivers `s` and checks every effect against the module's functions.
   * Throws (a failed expect) at the first difference.
   */
  async push(s: Snap): Promise<StepInfo> {
    return this.step(
      () => this.stub.deliver(s),
      () => s,
      true,
    );
  }

  /**
   * `push` for any way of getting a snapshot to v1. `deliver` makes v1 see
   * it (it may move the clock); `snapshot` says what was delivered, and is
   * called afterwards. `direct`: the snapshot's bodies are the very objects
   * v1 received and `deliver` returned right after v1's handler ran, so
   * identities and the state right after delivery can be checked.
   * `startsDb`: `deliver` also makes v1 start listening, which sets its
   * status to "Loading boards…".
   */
  async step(
    deliver: () => void | Promise<void>,
    snapshot: () => Snap,
    direct: boolean,
    startsDb = false,
  ): Promise<StepInfo> {
    const { v1 } = this;
    const errorsBefore = v1.errors.length;
    const before = observe(v1);
    const prev = new Map(before.boardsRef);
    const prevShape = shape(prev);
    const busy = isBusy(v1);
    const nowAtDeliver = v1Now(v1);
    const statusBefore = startsDb ? { kind: 'saving', text: 'Loading boards…' } : before.status;

    // ---- v1 runs the snapshot
    const delivered = deliver();
    // Right after the synchronous part of v1's handler, before any await in it resumes.
    const mid = observe(v1);
    await delivered;
    const s = snapshot();

    // ---- skipSnapshot
    const skipped = skipSnapshot(before.loaded, s.fromCache, s.empty);
    if (skipped) {
      count('skip');
      await this.settle();
      const after = observe(v1);
      expect(after.boardsRef, 'a skipped snapshot leaves the board list alone').toBe(
        before.boardsRef,
      );
      expect(shape(after.boardsRef)).toBe(prevShape);
      expect(after.loaded).toBe(before.loaded);
      expect(after.currentId).toBe(before.currentId);
      expect(after.lastSavedJson).toBe(before.lastSavedJson);
      expect(after.stateRef).toBe(before.stateRef);
      expect(after.pendingRemote).toBe(before.pendingRemote);
      expect(after.status).toEqual(statusBefore);
      expect(v1.errors.length).toBe(errorsBefore);
      return {
        skipped: true,
        loadedNow: false,
        action: null,
        merged: null,
        opened: null,
        created: null,
        reason: null,
        after,
      };
    }
    // Not skipped means v1 will replace its board list.
    // ---- mergeSnapshot
    const merged = mergeSnapshot(prev, s.docs);
    expect(shape(prev), 'mergeSnapshot must not change its input').toBe(prevShape);
    expect(merged).not.toBe(prev);
    for (const [id, e] of merged) {
      if (e.unsaved) {
        expect(e, 'a kept unsaved board is the same object').toBe(prev.get(id));
        expect(s.docs.some((d) => d.id === id)).toBe(false);
      }
    }

    // ---- what the module says should happen
    let openId: string | null = null;
    let createName: string | null = null;
    let action: RemoteAction | null = null;
    let reason: string | null = null;
    if (!before.loaded) {
      const id = pickInitialBoard(before.hash, before.lastBoard, merged);
      if (id) openId = id;
      else createName = 'My first board';
    } else {
      const hadCurrent = Boolean(before.currentId && prev.has(before.currentId));
      action = remoteAction({
        currentId: before.currentId,
        hadCurrent,
        boards: merged,
        hasPendingWrites: s.hasPendingWrites,
        lastSavedJson: before.lastSavedJson,
        busy,
      });
      if (action.kind === 'reopen') {
        const first = [...merged.values()].sort(compareBoards)[0];
        if (first) openId = first.id;
        else createName = 'Untitled board';
      } else if (action.kind === 'none') {
        const cur = before.currentId ? merged.get(before.currentId) : undefined;
        reason = !cur
          ? 'no-current'
          : cur.unsaved
            ? 'unsaved'
            : s.hasPendingWrites
              ? 'pending-writes'
              : 'same-body';
      }
    }

    if (direct) {
      if (!before.loaded) expect(mid.loaded, 'finishLoad starts at once').toBe(true);
      if (action?.kind === 'reopen') {
        expect(mid.currentId, 'the reopen clears currentId before opening').toBeNull();
      }
    }
    await this.settle();
    const after = observe(v1);
    expect(v1.errors.length).toBe(errorsBefore);

    // ---- the board list
    const afterEntries = [...after.boardsRef];
    const expectedEntries = [...merged];
    expect(afterEntries.length - expectedEntries.length).toBe(createName ? 1 : 0);
    expect(shape(afterEntries.slice(0, expectedEntries.length))).toBe(shape(expectedEntries));
    let createdEntry: Entry | null = null;
    if (createName) {
      const [key, e] = afterEntries[afterEntries.length - 1] as [string, Entry];
      expect(key).toBe(e.id);
      createdEntry = e;
      expect(shape(e)).toBe(
        shape({
          id: key,
          name: createName,
          createdAt: nowAtDeliver,
          data: { cards: [], links: [] },
          unsaved: true,
        }),
      );
      expect(merged.has(key)).toBe(false);
    }

    // ---- the open board
    const opened = openId ?? createdEntry?.id ?? null;
    if (opened) {
      const e = createdEntry ?? (merged.get(opened) as Entry);
      const st = v1.fn.clean(e.data || {});
      expect(after.currentId).toBe(opened);
      expect(after.pendingRemote).toBeNull();
      expect(after.lastSavedJson).toBe(e.unsaved ? null : v1.fn.bodyOf(e.name, e.createdAt, st));
      expect(after.stateShape).toBe(shape(st));
      expect(after.metaShape).toBe(shape({ name: e.name, createdAt: e.createdAt }));
      expect(after.lastBoard).toBe(opened);
      expect(after.hash).toBe('#b-' + opened);
      count(
        before.loaded
          ? createdEntry
            ? 'reopen-create'
            : 'reopen-open'
          : createdEntry
            ? 'load-create'
            : 'load-open',
      );
    } else if (action) {
      expect(after.currentId).toBe(before.currentId);
      expect(after.lastBoard).toBe(before.lastBoard);
      const cur = before.currentId ? merged.get(before.currentId) : undefined;
      if (action.kind === 'apply') {
        const data = (cur as Entry).data;
        expect(action.data, 'apply carries the current board body').toBe(data);
        const st = v1.fn.clean(data);
        const name = v1.fn.nameOf(data);
        const createdAt = numOr0((data as { createdAt?: unknown }).createdAt);
        expect(after.stateShape).toBe(shape(st));
        expect(after.stateRef).not.toBe(before.stateRef);
        expect(after.metaShape).toBe(shape({ name, createdAt }));
        expect(after.lastSavedJson).toBe(v1.fn.bodyOf(name, createdAt, st));
        expect(after.pendingRemote).toBe(before.pendingRemote);
        count('apply');
      } else if (action.kind === 'defer') {
        const data = (cur as Entry).data;
        expect(action.data).toBe(data);
        expect(shape(after.pendingRemote)).toBe(shape(data));
        // A falsy data() is replaced by a fresh {} in each list; a real body is shared.
        const source = [...s.docs].reverse().find((d) => d.id === before.currentId);
        if (direct && source?.data) {
          expect(after.pendingRemote, 'the parked body is the document body').toBe(source.data);
        }
        expect(after.stateRef).toBe(before.stateRef);
        expect(after.lastSavedJson).toBe(before.lastSavedJson);
        count('defer');
      } else {
        expect(action.kind).toBe('none');
        expect(after.stateRef).toBe(before.stateRef);
        expect(after.metaShape).toBe(before.metaShape);
        expect(after.lastSavedJson).toBe(before.lastSavedJson);
        expect(after.pendingRemote).toBe(before.pendingRemote);
        count('none:' + reason);
      }
    }

    // ---- status and the rest
    const expectedStatus =
      !before.loaded && !before.readOnly ? { kind: 'saved', text: 'Saved' } : statusBefore;
    expect(after.status).toEqual(expectedStatus);
    expect(after.readOnly).toBe(before.readOnly);
    return {
      skipped: false,
      loadedNow: !before.loaded,
      action,
      merged,
      opened,
      created: createName,
      reason,
      after,
    };
  }

  close(): Promise<void> {
    return this.v1.close();
  }
}

/** Sessions that close themselves after each test. */
export function useSessions() {
  const open: DbSession[] = [];
  afterEach(async () => {
    for (const s of open.splice(0)) await s.close();
  });
  const track = (s: DbSession): DbSession => {
    open.push(s);
    return s;
  };
  return {
    open: async (o?: V1OracleOptions) => track(await DbSession.open(o)),
    primed: async (p?: PrimeOptions, o?: V1OracleOptions) => track(await DbSession.primed(p, o)),
  };
}

// ---------------------------------------------------------------------------
// Local mode.

export type LocalSeed = {
  /** localStorage 'tether-boards-v2' (a raw string), or absent. */
  boards?: string | null;
  /** localStorage 'tether-board-v1', or absent. */
  legacy?: string | null;
  /** localStorage 'tether-last-board', or absent. */
  last?: string | null;
  /** The page hash, with its '#'. */
  hash?: string;
  /** Other keys to seed. */
  extra?: Record<string, string>;
};

export type LocalBoot =
  | { threw: string }
  | { threw?: undefined; v1: V1Oracle; hash: string; seeded: Record<string, string> };

export async function bootLocal(seed: LocalSeed): Promise<LocalBoot> {
  const localStorage: Record<string, string> = { ...seed.extra };
  if (seed.boards != null) localStorage[LOCAL_KEY] = seed.boards;
  if (seed.legacy != null) localStorage[OLD_LOCAL_KEY] = seed.legacy;
  if (seed.last != null) localStorage[LAST_KEY] = seed.last;
  const url = URL_BASE + (seed.hash ?? '');
  try {
    const v1 = await loadV1Oracle({ localStorage, url });
    return { v1, hash: new URL(url).hash, seeded: localStorage };
  } catch (e) {
    // The oracle reports what v1 threw while booting as an AggregateError.
    const inner = (e as { errors?: unknown[] }).errors?.[0] ?? e;
    return { threw: errorName(inner) };
  }
}

export type LocalCheck = { threw: string } | { currentId: string; created: boolean };

/**
 * Boots v1 in local mode on `seed` and checks it against parseLocalStore,
 * entriesFromLocal and pickInitialBoard. Closes v1. Returns what happened.
 */
export async function checkLocal(seed: LocalSeed): Promise<LocalCheck> {
  const raw = seed.boards ?? null;
  const legacy = seed.legacy ?? null;
  const last = seed.last ?? null;
  const booted = await bootLocal(seed);
  const expected = outcome(() => localModel(raw, legacy));
  if (booted.threw !== undefined) {
    expect('threw' in expected ? expected.threw : 'did not throw', 'v1 threw while booting').toBe(
      booted.threw,
    );
    count('local-throws');
    return { threw: booted.threw };
  }
  const { v1 } = booted;
  try {
    expect('threw' in expected ? `module threw ${expected.threw}` : 'ok').toBe('ok');
    const { store, entries } = (expected as { ok: ReturnType<typeof localModel> }).ok;
    // The parsed store, with the migrated board when there is one.
    expect(shape(v1.get('localStore'))).toBe(shape(store));
    // The board list v1 built from it.
    const afterEntries = [...(v1.get('boards') as Map<string, Entry>)];
    const wanted = [...entries];
    const id = pickInitialBoard(booted.hash, last, entries);
    expect(afterEntries.length - wanted.length).toBe(id ? 0 : 1);
    expect(shape(afterEntries.slice(0, wanted.length))).toBe(shape(wanted));
    // Entries share the stored body (data) with the store, as in v1.
    for (const [key, e] of entries) {
      const raw = (store.boards as Record<string, unknown>)[key];
      if (raw) expect(e.data).toBe(raw);
    }
    // The open board.
    const currentId = v1.get('currentId') as string;
    if (id) expect(currentId).toBe(id);
    else {
      const [k, e] = afterEntries[afterEntries.length - 1] as [string, Entry];
      expect(currentId).toBe(k);
      expect(e.name).toBe('My first board');
      expect(e.unsaved).toBe(true);
    }
    // What v1 wrote to storage: only the last-board key.
    const ls = v1.window.localStorage;
    expect(ls.getItem(LOCAL_KEY)).toBe(seed.boards ?? null);
    expect(ls.getItem(OLD_LOCAL_KEY)).toBe(seed.legacy ?? null);
    expect(ls.getItem(LAST_KEY)).toBe(currentId);
    expect(v1.get('loaded')).toBe(true);
    expect(v1.errors).toEqual([]);
    count(id ? 'local-open' : 'local-create');
    if (id) {
      if (booted.hash === '#b-' + id) count('local-by-hash');
      else if (last === id) count('local-by-last');
      else count('local-by-first');
    }
    const migratedFrom = parseLocalStore(raw, null).boards as Record<string, unknown>;
    if ('main' in (store.boards as object) && !('main' in migratedFrom)) count('local-migrated');
    return { currentId, created: !id };
  } finally {
    await v1.close();
  }
}

/** The module's reading of the two storage keys: the store and its board list. */
export function localModel(raw: string | null, legacy: string | null) {
  const store = parseLocalStore(raw, legacy);
  return { store, entries: entriesFromLocal(store) };
}
