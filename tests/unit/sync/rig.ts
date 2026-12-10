// The rig: a model of the page around the sync functions, so a test can feed
// the module a sequence of snapshots and read the state the page would be in.
// v1's sync logic lives in anonymous closures (the snapshot handler inside
// startDb, the storage read inside startLocal); `DbSession.push` and
// `checkLocal` run the module's functions in the order that code does and apply
// what they answer to the model's own state: `boards`, `loaded`, `currentId`,
// `pendingRemote`, `lastSavedJson`, the board and its meta, the status text.
//
// Each step records, in the snapshot, what the module's functions answered:
//   skipSnapshot           -> whether the snapshot is ignored
//   mergeSnapshot          -> the board list (insertion order, entry shape)
//   pickInitialBoard       -> the board finishLoad opens (first snapshot)
//   remoteAction           -> reopen / park in pendingRemote / applyRemote / nothing
//   compareBoards          -> the oldest board a reopen opens
// A body is written once, by the entry or action that holds the very object
// the snapshot's document had (`doc#2`), or `kept` for an unsaved entry the
// list keeps; anything else is written out.
//
// Db mode (DbSession): the session takes snapshots as the tests build them
// (any combination of fromCache, hasPendingWrites, empty, docs and bodies),
// or from the fake Claude runtime (`withFake`), whose clock the test moves.
// Local mode (checkLocal): the page boots from a seeded localStorage.
import { expect } from 'vitest';
import { createFakeClaude } from '../../support/fake-claude/index';
import type { FakeClaudeConfig, FakeClaudeControl } from '../../support/fake-claude/types';
import type { Claude } from '../../../src/types/claude';
import { bodyOf, nameOf } from '../../../src/schema/body';
import { clean } from '../../../src/schema/clean';
import { outcome, show, type Snapshotter } from '../shared/snapshot';
import { createManualClock, type ManualClock } from './clock';
import { numOr0, type Entry } from './helpers';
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
/** What Date.now() returned at the start of the page the entries' createdAt come from. */
const EPOCH = Date.UTC(2026, 0, 1);

/** The hash a browser reads back after `location.hash = hash` (it may percent-encode). */
export function hashAfterSet(hash: string): string {
  const url = new URL(URL_BASE);
  url.hash = hash;
  return url.hash;
}

// ---------------------------------------------------------------------------
// Snapshots.

export type SnapDoc = { id: string; data: unknown };
export type Snap = {
  fromCache: boolean;
  hasPendingWrites: boolean;
  empty: boolean;
  docs: SnapDoc[];
};

/** A snapshot; `empty` follows the docs unless given. */
export function snapOf(docs: SnapDoc[], o: Partial<Omit<Snap, 'docs'>> = {}): Snap {
  return {
    fromCache: o.fromCache ?? false,
    hasPendingWrites: o.hasPendingWrites ?? false,
    empty: o.empty ?? docs.length === 0,
    docs,
  };
}

export type Busy = 'none' | 'dirty' | 'writing' | 'interacting';

// ---------------------------------------------------------------------------
// Which branches a corpus reached.

export const tally = new Map<string, number>();
const count = (key: string): void => {
  tally.set(key, (tally.get(key) ?? 0) + 1);
};

// ---------------------------------------------------------------------------
// How the snapshot writes what the module answered.

type Ref = [label: string, value: unknown];

/** A body as the snapshot writes it: the label of the object it is, else the value. */
const token = (value: unknown, refs: readonly Ref[]): string => {
  if (value !== null && typeof value === 'object') {
    const found = refs.find(([, v]) => v === value);
    if (found) return found[0];
  }
  return show(value);
};

function listText(
  merged: ReadonlyMap<string, Entry>,
  docs: readonly SnapDoc[],
  prev: ReadonlyMap<string, Entry>,
): string {
  const refs: Ref[] = docs.map((d, i): Ref => [`doc#${i}`, d.data]);
  const lines = [...merged].map(([key, e]) => {
    if (prev.get(key) === e) return `  ${show(key)}: kept`;
    return `  ${show(key)}: id=${show(e.id)} name=${show(e.name)} createdAt=${show(e.createdAt)} unsaved=${e.unsaved} data=${token(e.data, refs)}`;
  });
  return lines.length ? `merged (${lines.length}):\n${lines.join('\n')}` : 'merged: none';
}

function actionText(action: RemoteAction, refs: readonly Ref[]): string {
  return 'data' in action
    ? `action: ${action.kind} data=${token(action.data, refs)}`
    : `action: ${action.kind}`;
}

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
  /** The board opened (initial or reopen), or null. */
  opened: string | null;
  /** The name of the board created, or null. */
  created: string | null;
  /** Why 'none' was chosen, for coverage. */
  reason: string | null;
};

export type PrimeOptions = {
  boards?: readonly Entry[];
  currentId?: string | null;
  /** The page's lastSavedJson. Default: null. */
  lastSavedJson?: string | null;
};

type Names =
  | 'boards'
  | 'loaded'
  | 'currentId'
  | 'pendingRemote'
  | 'lastSavedJson'
  | 'state'
  | 'meta'
  | 'readOnly';

export class DbSession {
  boards = new Map<string, Entry>();
  loaded = false;
  currentId: string | null = null;
  pendingRemote: unknown = null;
  lastSavedJson: string | null = null;
  state: unknown = clean({});
  meta: { name: string; createdAt: number } = { name: 'Untitled board', createdAt: 0 };
  readOnly = false;
  status = { kind: 'saving', text: 'Loading boards…' };
  /** The localStorage last-board key. */
  lastBoard: string | null = null;
  /** location.hash. */
  hash = '';
  private dirty = false;
  private writing = false;
  private dragging = false;
  private ids = 0;
  /** Time the page spent waiting for a write to finish (settle). */
  private skew = 0;
  private readonly clock: ManualClock;
  private fake: { claude: Claude | undefined; control: FakeClaudeControl } | null = null;
  private fakeSteps: StepInfo[] = [];

  private constructor(private readonly rec: Snapshotter) {
    this.clock = createManualClock((e) => {
      throw e;
    });
  }

  /** A page booted and subscribed to a db, not loaded yet. */
  static open(rec: Snapshotter): DbSession {
    return new DbSession(rec);
  }

  /** A page that is already loaded: `boards` is its board list, `currentId` the open board (its state is loaded from its entry). */
  static primed(rec: Snapshotter, p: PrimeOptions = {}): DbSession {
    const s = new DbSession(rec);
    const list = p.boards ?? [];
    s.boards = new Map(list.map((e) => [e.id, { ...e }]));
    s.loaded = true;
    if (p.currentId != null) {
      const e = list.find((x) => x.id === p.currentId);
      s.currentId = p.currentId;
      if (e) {
        s.meta = { name: e.name, createdAt: e.createdAt };
        s.state = clean(e.data || {});
      }
    }
    s.lastSavedJson = p.lastSavedJson ?? null;
    return s;
  }

  /** A page booted against the fake Claude runtime, which delivers its own
   * snapshots: drive it with `startDb`, `confirm`, `remoteSet`, `remoteDelete`. */
  static withFake(rec: Snapshotter, config: FakeClaudeConfig): DbSession {
    const s = new DbSession(rec);
    const runtime = createFakeClaude(config, {
      setTimeout: (fn, ms) => s.clock.setTimeout(fn, ms ?? 0),
      reportError: (e) => {
        throw e;
      },
    });
    s.fake = runtime;
    // The page asks for the db on boot; the answer comes after the configured delay.
    void (runtime.claude as Claude).use('db').then((database) => {
      if (!database) return;
      s.status = { kind: 'saving', text: 'Loading boards…' };
      database.collection('boards').onSnapshot(
        (platformSnap) => {
          s.fakeSteps.push(
            s.step(
              snapOf(
                platformSnap.docs.map((d) => ({ id: d.id, data: d.data() })),
                {
                  fromCache: platformSnap.metadata.fromCache,
                  hasPendingWrites: platformSnap.metadata.hasPendingWrites,
                  empty: platformSnap.empty,
                },
              ),
            ),
          );
        },
        () => {},
      );
    });
    return s;
  }

  private now(): number {
    return EPOCH + this.clock.now() + this.skew;
  }

  /** The page's `uid()` as the sandbox makes it: the counter in hex, then 00. */
  private uid(): string {
    this.ids += 1;
    return `${this.ids.toString(16).padStart(8, '0')}00`;
  }

  get(name: Names): unknown {
    return this[name];
  }

  set(name: 'currentId' | 'lastSavedJson', value: unknown): void {
    if (name === 'currentId') this.currentId = value as string | null;
    else this.lastSavedJson = value as string | null;
  }

  /** Sets what finishLoad's pickInitialBoard reads: the page hash and the last-board key. */
  seedLoad(o: { hash?: string; last?: string | null }): void {
    if (o.hash !== undefined) this.hash = hashAfterSet(o.hash);
    if (o.last !== undefined) this.lastBoard = o.last;
  }

  /** Makes the page busy in exactly one way: dirty, writing, or a card drag in progress. */
  busy(kind: Busy): void {
    this.dirty = kind === 'dirty';
    this.writing = kind === 'writing';
    this.dragging = kind === 'interacting';
  }

  isBusy(): boolean {
    return this.dirty || this.writing || this.dragging;
  }

  /** Adds a board to the list without a snapshot (an unsaved one, say). */
  addBoard(e: Entry): void {
    this.boards.set(e.id, { ...e });
  }

  /** The board list as [key, entry] pairs. */
  boardList(): [string, Entry][] {
    return [...this.boards];
  }

  /** openBoard(id), when nothing is being written. */
  openBoard(id: string): void {
    if (this.boards.has(id) && id !== this.currentId) this.open(id);
  }

  /** createBoard(name, quiet): an unsaved entry, opened. Returns the entry. */
  createBoard(name: string): Entry {
    const created = this.create(name);
    return created;
  }

  private create(name: string): Entry {
    const id = this.uid();
    const created: Entry = {
      id,
      name: (name || 'Untitled board').slice(0, 80),
      createdAt: this.now(),
      data: { cards: [], links: [] },
      unsaved: true,
    };
    this.boards.set(id, created);
    this.open(id);
    return created;
  }

  /** What openBoard leaves behind once its flush has finished. */
  private open(id: string): void {
    const b = this.boards.get(id) as Entry;
    this.currentId = id;
    this.meta = { name: b.name, createdAt: b.createdAt };
    this.state = clean(b.data || {});
    this.lastSavedJson = b.unsaved ? null : bodyOf(this.meta.name, this.meta.createdAt, this.state);
    this.dirty = false;
    this.pendingRemote = null;
    this.lastBoard = id;
    if (this.hash !== '#b-' + id) this.hash = '#b-' + id;
  }

  /** Lets the page's async continuations finish. A `writing` flag left on would hold a reopen in flushNow's sleep loop. */
  settle(): void {
    if (this.writing) {
      this.writing = false;
      // The page's flushNow sleeps in 40 ms steps until the write is over.
      this.skew += 60;
    }
  }

  // ---- the fake runtime

  private async viaFake(op: () => void | Promise<void>): Promise<StepInfo> {
    const seen = this.fakeSteps.length;
    await op();
    const fresh = this.fakeSteps.slice(seen);
    expect(fresh, 'the operation delivers one snapshot').toHaveLength(1);
    return fresh[0] as StepInfo;
  }

  /** The db answers (after its configured delay): the page starts listening and the first snapshot arrives. */
  startDb(ms: number): Promise<StepInfo> {
    return this.viaFake(() => this.clock.advance(ms));
  }

  /** The platform confirms: the first cached snapshot is followed by the server's. */
  confirm(): Promise<StepInfo> {
    return this.viaFake(() => (this.fake as { control: FakeClaudeControl }).control.confirm());
  }

  /** Another viewer writes a document. */
  remoteSet(
    path: string,
    bodyJson: Parameters<FakeClaudeControl['remoteSet']>[1],
  ): Promise<StepInfo> {
    return this.viaFake(() =>
      (this.fake as { control: FakeClaudeControl }).control.remoteSet(path, bodyJson),
    );
  }

  /** Another viewer deletes a document. */
  remoteDelete(path: string): Promise<StepInfo> {
    return this.viaFake(() =>
      (this.fake as { control: FakeClaudeControl }).control.remoteDelete(path),
    );
  }

  // ---- the snapshot handler

  /** Delivers a snapshot and returns what happened, without letting a throw out. */
  deliverUnchecked(s: Snap): ReturnType<typeof outcome> {
    const out = outcome(() => this.step(s));
    this.rec.add({ threw: 'threw' in out ? out.threw : null }, 'deliverUnchecked');
    return out;
  }

  /** Delivers `s`: the module's functions decide, the model applies their answer. */
  push(s: Snap): StepInfo {
    const info = this.step(s);
    return info;
  }

  private step(s: Snap): StepInfo {
    const wasLoaded = this.loaded;
    const prev = new Map(this.boards);
    const busy = this.isBusy();
    const nowAtDeliver = this.now();
    const refs: Ref[] = s.docs.map((d, i): Ref => [`doc#${i}`, d.data]);

    const skipped = skipSnapshot(wasLoaded, s.fromCache, s.empty);
    if (skipped) {
      count('skip');
      this.rec.add('skipped');
      this.settle();
      return {
        skipped: true,
        loadedNow: false,
        action: null,
        merged: null,
        opened: null,
        created: null,
        reason: null,
      };
    }
    const merged = mergeSnapshot(prev, s.docs);
    const lines: string[] = [listText(merged, s.docs, prev)];

    // What the module says should happen.
    let openId: string | null = null;
    let createName: string | null = null;
    let action: RemoteAction | null = null;
    let reason: string | null = null;
    const hadCurrent = Boolean(this.currentId && prev.has(this.currentId));
    const currentId = this.currentId;
    if (!wasLoaded) {
      const id = pickInitialBoard(this.hash, this.lastBoard, merged);
      lines.push(`pick: ${show(id)}`);
      if (id) openId = id;
      else createName = 'My first board';
    } else {
      action = remoteAction({
        currentId,
        hadCurrent,
        boards: merged,
        hasPendingWrites: s.hasPendingWrites,
        lastSavedJson: this.lastSavedJson,
        busy,
      });
      lines.push(actionText(action, refs));
      if (action.kind === 'reopen') {
        const first = [...merged.values()].sort(compareBoards)[0];
        lines.push(`oldest: ${show(first ? first.id : null)}`);
        if (first) openId = first.id;
        else createName = 'Untitled board';
      } else if (action.kind === 'none') {
        const cur = currentId ? merged.get(currentId) : undefined;
        reason = !cur
          ? 'no-current'
          : cur.unsaved
            ? 'unsaved'
            : s.hasPendingWrites
              ? 'pending-writes'
              : 'same-body';
      }
    }
    this.rec.addJson(lines.join('\n'));

    // The model applies it.
    this.boards = merged;
    if (!wasLoaded) this.loaded = true;
    let createdEntry: Entry | null = null;
    if (action?.kind === 'reopen') this.currentId = null;
    if (createName) createdEntry = this.createWithoutCount(createName, nowAtDeliver);
    const opened = openId ?? createdEntry?.id ?? null;
    if (openId) this.open(openId);
    if (opened) {
      count(
        wasLoaded
          ? createdEntry
            ? 'reopen-create'
            : 'reopen-open'
          : createdEntry
            ? 'load-create'
            : 'load-open',
      );
    } else if (action) {
      const cur = currentId ? merged.get(currentId) : undefined;
      if (action.kind === 'apply') {
        const data = (cur as Entry).data;
        this.state = clean(data);
        this.meta = {
          name: nameOf(data),
          createdAt: numOr0((data as { createdAt?: unknown }).createdAt),
        };
        this.lastSavedJson = bodyOf(this.meta.name, this.meta.createdAt, this.state);
        count('apply');
      } else if (action.kind === 'defer') {
        this.pendingRemote = (cur as Entry).data;
        count('defer');
      } else {
        count('none:' + reason);
      }
    }
    if (!wasLoaded && !this.readOnly) this.status = { kind: 'saved', text: 'Saved' };
    this.settle();
    return {
      skipped: false,
      loadedNow: !wasLoaded,
      action,
      merged,
      opened,
      created: createName,
      reason,
    };
  }

  /** createBoard inside the handler: the entry is made at the time the snapshot arrived. */
  private createWithoutCount(name: string, createdAt: number): Entry {
    const id = this.uid();
    const created: Entry = {
      id,
      name,
      createdAt,
      data: { cards: [], links: [] },
      unsaved: true,
    };
    this.boards.set(id, created);
    this.open(id);
    return created;
  }
}

/** Sessions that close themselves after each test. */
export function useSessions(rec: Snapshotter) {
  const open: DbSession[] = [];
  const track = (s: DbSession): DbSession => {
    open.push(s);
    return s;
  };
  return {
    open: () => track(DbSession.open(rec)),
    primed: (p?: PrimeOptions) => track(DbSession.primed(rec, p)),
    withFake: (config: FakeClaudeConfig) => track(DbSession.withFake(rec, config)),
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

export type LocalCheck = { threw: string } | { currentId: string; created: boolean };

/** The module's reading of the two storage keys: the store and its board list. */
export function localModel(raw: string | null, legacy: string | null) {
  const store = parseLocalStore(raw, legacy);
  return { store, entries: entriesFromLocal(store) };
}

/**
 * Boots the page in local mode on `seed`: the module reads the store, lists
 * the boards and picks the one to open; the snapshot gets what they answered.
 * Returns what the page ends up with.
 */
export function checkLocal(rec: Snapshotter, seed: LocalSeed): LocalCheck {
  const raw = seed.boards ?? null;
  const legacy = seed.legacy ?? null;
  const last = seed.last ?? null;
  const hash = hashAfterSet(seed.hash ?? '');
  const result = ((): LocalCheck => {
    const expected = outcome(() => localModel(raw, legacy));
    if ('threw' in expected) {
      // v1 throws while booting, out of the storage read.
      rec.add({ threw: expected.threw });
      count('local-throws');
      return { threw: expected.threw };
    }
    const { store, entries } = expected.ok as ReturnType<typeof localModel>;
    const id = pickInitialBoard(hash, last, entries);
    const refs: Ref[] = Object.keys(store.boards).map((k): Ref => [
      `store[${k}]`,
      (store.boards as Record<string, unknown>)[k],
    ]);
    const lines = [...entries].map(
      ([key, e]) =>
        `  ${show(key)}: id=${show(e.id)} name=${show(e.name)} createdAt=${show(e.createdAt)} unsaved=${e.unsaved} data=${token(e.data, refs)}`,
    );
    rec.addJson(
      [
        `store: ${show(store)}`,
        lines.length ? `entries (${lines.length}):\n${lines.join('\n')}` : 'entries: none',
        `pick: ${show(id)}`,
      ].join('\n'),
    );
    // A board created when none is picked is the page's first uid.
    const currentId = id ?? '0000000100';
    count(id ? 'local-open' : 'local-create');
    if (id) {
      if (hash === '#b-' + id) count('local-by-hash');
      else if (last === id) count('local-by-last');
      else count('local-by-first');
    }
    const migratedFrom = parseLocalStore(raw, null).boards as Record<string, unknown>;
    if ('main' in (store.boards as object) && !('main' in migratedFrom)) count('local-migrated');
    return { currentId, created: !id };
  })();
  return result;
}
