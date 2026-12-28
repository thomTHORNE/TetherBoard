// The fake Claude artifact runtime. It reproduces the contract in
// docs/runtime/ (README.md and claude-db.d.ts) for the capabilities v1 uses.
//
// createFakeClaudeRuntime must stay SELF-CONTAINED: it is serialized with
// Function.prototype.toString and run in the page by Playwright's
// addInitScript (see init-script.ts). It may reference nothing outside its own
// body except standard globals present in both browsers and Node (Promise,
// JSON, Map, TextEncoder, Blob, btoa, atob, queueMicrotask). Type-only imports
// are fine; they vanish when the file is compiled. Avoid classes and other
// syntax a test-runner transform might rewrite with an external helper.
//
// Anything the platform docs don't describe is marked `assumption:`.

import type {
  Asset,
  AssetList,
  Assets,
  Claude,
  CollectionReference,
  DB,
  DbError,
  Desktop,
  DocumentReference,
  DocumentSnapshot,
  Downloads,
  QuerySnapshot,
  Unsubscribe,
} from '../../../src/types/claude';
import type {
  AssetRecord,
  CapabilityAvailability,
  DeliveryRecord,
  DesktopCallRecord,
  DocumentChange,
  FailureSpec,
  FakeClaudeConfig,
  FakeClaudeControl,
  FakeClaudeEnv,
  FakeAssetSeed,
  FakeClaudeRuntime,
  FakeOp,
  JsonObject,
  JsonValue,
  PersistedState,
  PlatformQuerySnapshot,
  SaveRecord,
  WriteRecord,
} from './types';

export function createFakeClaudeRuntime(
  config: FakeClaudeConfig,
  env: FakeClaudeEnv,
): FakeClaudeRuntime {
  // ------------------------------------------------------------ scheduling
  // Every timer the fake starts goes through `later`, so settle() can wait
  // for them. Timers come from `env` so a page's (or happy-dom's) clock
  // drives them.
  let outstanding: Promise<void>[] = [];
  const later = (fn: () => void, ms: number, settleable = true): void => {
    let done: () => void = () => undefined;
    const p = new Promise<void>((resolve) => {
      done = resolve;
    });
    if (settleable) outstanding.push(p);
    env.setTimeout(() => {
      try {
        fn();
      } finally {
        done();
        outstanding = outstanding.filter((q) => q !== p);
      }
    }, ms);
  };
  const report = (error: unknown): void => {
    if (env.reportError) env.reportError(error);
    else
      env.setTimeout(() => {
        throw error;
      }, 0);
  };

  // ------------------------------------------------------------ helpers
  const deepFreeze = <T>(value: T): T => {
    if (value && typeof value === 'object' && !Object.isFrozen(value)) {
      Object.freeze(value);
      for (const v of Object.values(value)) deepFreeze(v);
    }
    return value;
  };
  const cloneJson = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
  // Realm-agnostic: in Vitest the page (v1 in a happy-dom VM context) and the
  // fake live in different realms, each with its own Object.prototype.
  const isPlainObject = (value: unknown): value is Record<string, unknown> => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto: unknown = Object.getPrototypeOf(value);
    return proto === null || Object.getPrototypeOf(proto) === null;
  };
  const depthOf = (value: unknown): number => {
    if (!value || typeof value !== 'object') return 0;
    let max = 0;
    for (const v of Object.values(value)) max = Math.max(max, depthOf(v));
    return max + 1;
  };
  const DEFAULT_MESSAGES: Record<string, string> = {
    invalid_argument: 'The call breaks a rule of the store.',
    resource_exhausted: 'A budget of the store is exhausted.',
    quota_exceeded: 'A cap of the store is full.',
    unavailable: 'The store is temporarily unavailable.',
    revoked: 'This view lost the store.',
    not_granted: 'This view did not grant db to the frame.',
  };
  // assumption: rejections are plain frozen `{code, message}` objects, the
  // documented DbError shape, for every capability (the docs only describe
  // db's). v1 reads only `.code`.
  const makeError = (code: string, message?: string): DbError =>
    Object.freeze({
      code,
      message: message ?? DEFAULT_MESSAGES[code] ?? 'Fake error: ' + code,
    }) as DbError;

  // ------------------------------------------------------------ paths
  // The path grammar from claude-db.d.ts. Building a ref with a bad path
  // throws TypeError synchronously.
  const SEGMENT = /^[A-Za-z0-9_\-.~:@+]+$/;
  const utf8Length = (s: string): number => new TextEncoder().encode(s).length;
  const checkPath = (path: string, kind: 'collection' | 'document'): string[] => {
    const segments = typeof path === 'string' ? path.split('/') : [];
    const ok =
      segments.length > 0 &&
      segments.length <= 16 &&
      utf8Length(path) <= 1000 &&
      segments.every((s) => SEGMENT.test(s) && s !== '.' && s !== '..' && utf8Length(s) <= 200) &&
      segments.length % 2 === (kind === 'collection' ? 1 : 0);
    if (!ok) throw new TypeError('Invalid ' + kind + ' path: ' + String(path));
    return segments;
  };
  const parentOf = (path: string): string => path.slice(0, path.lastIndexOf('/'));
  const idOf = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

  // ------------------------------------------------------------ failures
  type QueuedFailure = FailureSpec & { left: number };
  let failures: QueuedFailure[] = [];
  const takeFailure = (op: FakeOp, path?: string, at: 'call' | 'commit' = 'call') => {
    const f = failures.find(
      (q) =>
        q.op === op &&
        (q.path === undefined || q.path === path) &&
        (q.op === 'db.set' || q.op === 'db.delete' ? (q.at ?? 'call') === at : at === 'call'),
    );
    if (!f) return null;
    if (f.times !== 'always' && --f.left <= 0) failures = failures.filter((q) => q !== f);
    return makeError(f.code, f.message);
  };

  // ------------------------------------------------------------ page loads
  // What an earlier load of this page left behind (Playwright: the in-page
  // fake keeps it in sessionStorage). It replaces the config's documents,
  // cache and assets.
  const restored = ((): PersistedState | null => {
    const raw = env.storage ? env.storage.load() : null;
    if (!raw) return null;
    try {
      return JSON.parse(raw) as PersistedState;
    } catch {
      return null;
    }
  })();

  // ------------------------------------------------------------ db state
  const dbConfig = config.db ?? {};
  const MAX_BODY_BYTES = 256 * 1024;
  const MAX_DEPTH = 32;
  const MAX_LISTENERS = 64;
  const toStore = (docs: Record<string, JsonObject> | undefined): Map<string, JsonObject> => {
    const m = new Map<string, JsonObject>();
    for (const [path, body] of Object.entries(docs ?? {})) {
      checkPath(path, 'document');
      m.set(path, deepFreeze(cloneJson(body)));
    }
    return m;
  };
  /** The store as the platform holds it. Bodies are deep-frozen. */
  const server = toStore(restored ? restored.docs : dbConfig.docs);
  const cacheMode = dbConfig.cache ?? 'server';
  /** What the page had from an earlier visit; own confirmed writes land in
   * it too. Bodies are shared with `server` where they are the same.
   * assumption: after a reload the cache holds what the page last saw of the
   * store (all of it, once the store had answered); `cache: 'none'` still
   * means no cached snapshot. */
  const cache: Map<string, JsonObject> = restored
    ? toStore(restored.cache)
    : cacheMode === 'server'
      ? new Map(server)
      : cacheMode === 'empty' || cacheMode === 'none'
        ? new Map()
        : toStore(cacheMode);
  let live = false;
  let confirmScheduled = false;
  let holding = (dbConfig.writes ?? 'auto') === 'hold';
  let revoked = false;
  // assumption: while the store can't be reached (`confirm: 'never'`), the
  // page's writes show locally as pending but neither commit nor resolve
  // until it is reachable again (Firestore-like; the docs don't say).
  let reachable = (dbConfig.confirm ?? 'auto') !== 'never';

  type PendingWrite = {
    record: WriteRecord;
    body: JsonObject | null;
    held: boolean;
    /** Due to commit, waiting for the store to be reachable. */
    waiting: boolean;
    resolve: () => void;
    reject: (e: DbError) => void;
  };
  /** The page's own unconfirmed writes, oldest first. */
  let pending: PendingWrite[] = [];
  const writeLog: WriteRecord[] = [];
  let writeSeq = 0;

  type CachedDoc = {
    snap: DocumentSnapshot;
    body: JsonObject;
    pending: boolean;
    fromCache: boolean;
  };
  type Listener = {
    id: number;
    collection: string;
    next: (snap: QuerySnapshot) => void;
    error: ((e: DbError) => void) | undefined;
    started: boolean;
    confirmed: boolean;
    dead: boolean;
    docs: Map<string, CachedDoc>;
    order: DocumentSnapshot[];
    lastMeta: { fromCache: boolean; hasPendingWrites: boolean } | null;
  };
  let listeners: Listener[] = [];
  let listenerSeq = 0;
  const deliveryLog: DeliveryRecord[] = [];

  /** What one listener should see now: its base (the store once confirmed,
   * the cache before), overlaid with the page's unconfirmed writes. */
  const viewOf = (l: Listener) => {
    const base = l.confirmed ? server : cache;
    const out = new Map<string, { body: JsonObject; pending: boolean }>();
    for (const [path, body] of base) {
      if (parentOf(path) === l.collection) out.set(idOf(path), { body, pending: false });
    }
    for (const w of pending) {
      if (parentOf(w.record.path) !== l.collection) continue;
      if (w.body) out.set(idOf(w.record.path), { body: w.body, pending: true });
      else out.delete(idOf(w.record.path));
    }
    return out;
  };

  /** Builds the listener's next snapshot, or null when nothing it can see
   * changed. Unchanged documents keep their DocumentSnapshot object. */
  const nextSnapshot = (l: Listener): PlatformQuerySnapshot | null => {
    const view = viewOf(l);
    const fromCache = !l.confirmed;
    const hasPendingWrites = pending.some((w) => parentOf(w.record.path) === l.collection);
    const ids = Array.from(view.keys()).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    const nextDocs = new Map<string, CachedDoc>();
    // assumption: a document whose metadata changed (pending to confirmed,
    // cache to store) gets a new DocumentSnapshot, reported as `modified`,
    // even when its body didn't change; the body object stays the same. The
    // docs only say an unchanged document keeps its object.
    const docs = ids.map((id) => {
      const v = view.get(id) as { body: JsonObject; pending: boolean };
      const prev = l.docs.get(id);
      if (
        prev &&
        prev.body === v.body &&
        prev.pending === v.pending &&
        prev.fromCache === fromCache
      ) {
        nextDocs.set(id, prev);
        return prev.snap;
      }
      const body = v.body;
      const snap = Object.freeze({
        id,
        exists: true,
        data: () => body,
        metadata: Object.freeze({ fromCache, hasPendingWrites: v.pending }),
      });
      nextDocs.set(id, { snap, body, pending: v.pending, fromCache });
      return snap;
    });
    const sameMeta =
      l.lastMeta !== null &&
      l.lastMeta.fromCache === fromCache &&
      l.lastMeta.hasPendingWrites === hasPendingWrites;
    const sameDocs = docs.length === l.order.length && docs.every((d, i) => d === l.order[i]);
    if (sameMeta && sameDocs) return null;

    const before = l.order;
    const changes: DocumentChange[] = [];
    before.forEach((d, i) => {
      if (!nextDocs.has(d.id)) changes.push({ type: 'removed', doc: d, oldIndex: i, newIndex: -1 });
    });
    docs.forEach((d, i) => {
      const oldIndex = before.findIndex((b) => b.id === d.id);
      if (oldIndex < 0) changes.push({ type: 'added', doc: d, oldIndex: -1, newIndex: i });
      else if (before[oldIndex] !== d)
        changes.push({ type: 'modified', doc: d, oldIndex, newIndex: i });
    });
    l.docs = nextDocs;
    l.order = docs;
    l.lastMeta = { fromCache, hasPendingWrites };
    const frozenChanges = deepFreeze(changes);
    return Object.freeze({
      docs: Object.freeze(docs) as DocumentSnapshot[],
      size: docs.length,
      empty: docs.length === 0,
      docChanges: () => frozenChanges,
      metadata: Object.freeze({ fromCache, hasPendingWrites }),
    });
  };

  const deliver = (l: Listener, snap: QuerySnapshot): void => {
    deliveryLog.push({
      listener: l.id,
      kind: 'snapshot',
      collection: l.collection,
      fromCache: snap.metadata.fromCache,
      hasPendingWrites: snap.metadata.hasPendingWrites,
      ids: snap.docs.map((d) => d.id),
    });
    try {
      l.next(snap);
    } catch (e) {
      // assumption: an exception thrown by `next` is reported (reportError)
      // and the listener stays alive; the docs don't say.
      report(e);
    }
  };
  const notifyAll = (): void => {
    for (const l of listeners) {
      if (!l.started || l.dead) continue;
      const snap = nextSnapshot(l);
      if (snap) deliver(l, snap);
    }
  };
  /** A terminal error: at most one per listener, after which it is dead.
   * Without an error callback the platform reports it via reportError. */
  const terminate = (l: Listener, err: DbError): void => {
    if (l.dead) return;
    l.dead = true;
    listeners = listeners.filter((x) => x !== l);
    deliveryLog.push({ listener: l.id, kind: 'error', collection: l.collection, code: err.code });
    try {
      if (l.error) l.error(err);
      else report(err);
    } catch (e) {
      report(e);
    }
  };

  const confirm = (collection?: string): void => {
    if (!collection) live = true;
    persist(); // the page has now seen the whole store
    if (!reachable) {
      reachable = true;
      for (const w of pending.filter((p) => p.waiting)) settleWrite(w);
    }
    for (const l of listeners) {
      if (l.dead || l.confirmed || (collection && l.collection !== collection)) continue;
      l.confirmed = true;
      l.started = true;
      const snap = nextSnapshot(l);
      if (snap) deliver(l, snap);
    }
  };

  /** Commits a due write, or parks it until the store is reachable. */
  const commitWhenReachable = (w: PendingWrite): void => {
    if (!pending.includes(w)) return;
    if (reachable || revoked) settleWrite(w);
    else w.waiting = true;
  };
  const settleWrite = (w: PendingWrite): void => {
    if (!pending.includes(w)) return;
    pending = pending.filter((p) => p !== w);
    w.waiting = false;
    // A commit failure is matched now, when the write commits, so one queued
    // after the write was made (a held write, say) still applies.
    const failure = revoked
      ? makeError('revoked')
      : takeFailure(w.record.op === 'set' ? 'db.set' : 'db.delete', w.record.path, 'commit');
    if (failure) {
      // assumption: a write rejected after it was shown as pending is rolled
      // back from the page's view (Firestore-like); the docs don't say.
      w.record.status = 'failed';
      w.record.error = failure.code;
      notifyAll();
      w.reject(failure);
      return;
    }
    const path = w.record.path;
    if (w.body) {
      server.set(path, w.body);
      cache.set(path, w.body);
    } else {
      server.delete(path);
      cache.delete(path);
    }
    persist();
    w.record.status = 'confirmed';
    // assumption: the docs don't order the write's resolution against the
    // confirmed snapshot; see FakeDbConfig.confirmOrder.
    if ((dbConfig.confirmOrder ?? 'resolve-first') === 'snapshot-first') {
      notifyAll();
      w.resolve();
    } else {
      w.resolve();
      later(notifyAll, 0);
    }
  };

  const write = (path: string, op: 'set' | 'delete', raw: unknown): Promise<void> => {
    const record: WriteRecord = {
      seq: ++writeSeq,
      op,
      path,
      body: null,
      status: 'pending',
      overlapped: pending.some((p) => p.record.path === path),
    };
    writeLog.push(record);
    const fail = (e: DbError): Promise<void> => {
      record.status = 'failed';
      record.error = e.code;
      return Promise.reject(e);
    };
    const injected = takeFailure(op === 'set' ? 'db.set' : 'db.delete', path, 'call');
    if (injected) return fail(injected);
    // assumption: after `revoked`, calls fail with `revoked` (the docs allow
    // `revoked`, `not_granted` or `unavailable`).
    if (revoked) return fail(makeError('revoked'));
    let body: JsonObject | null = null;
    if (op === 'set') {
      if (!isPlainObject(raw)) {
        return fail(makeError('invalid_argument', 'The document body must be an object.'));
      }
      // assumption: bodies travel as JSON (undefined members dropped, NaN to
      // null), as "plain-JSON objects" implies.
      const json = JSON.stringify(raw);
      if (utf8Length(json) > MAX_BODY_BYTES) {
        return fail(makeError('invalid_argument', 'The document is larger than 256 KiB.'));
      }
      const parsed = JSON.parse(json) as JsonObject;
      if (depthOf(parsed) > MAX_DEPTH) {
        return fail(makeError('invalid_argument', 'The document is nested over 32 levels deep.'));
      }
      body = deepFreeze(parsed);
      record.body = body;
    }
    return new Promise<void>((resolve, reject) => {
      const w: PendingWrite = { record, body, held: holding, waiting: false, resolve, reject };
      if (w.held) record.status = 'held';
      pending.push(w);
      // Latency compensation: the page's own write shows at once, flagged
      // hasPendingWrites.
      // assumption: "at once" means in a microtask after the call returns.
      queueMicrotask(notifyAll);
      if (!w.held) later(() => commitWhenReachable(w), dbConfig.writeDelayMs ?? 0);
    });
  };

  const docRef = (path: string): DocumentReference =>
    Object.freeze({
      id: idOf(path),
      path,
      set: (data: Record<string, unknown>) => write(path, 'set', data),
      delete: () => write(path, 'delete', null),
    });

  const subscribe = (
    collection: string,
    next: (snap: QuerySnapshot) => void,
    error?: (e: DbError) => void,
  ): Unsubscribe => {
    const l: Listener = {
      id: ++listenerSeq,
      collection,
      next,
      error,
      started: false,
      confirmed: false,
      dead: false,
      docs: new Map(),
      order: [],
      lastMeta: null,
    };
    const unsubscribe: Unsubscribe = () => {
      l.dead = true;
      listeners = listeners.filter((x) => x !== l);
    };
    // assumption: a listener created after `revoked` gets a terminal `revoked`
    // (the docs say no listener resumes, not what a new one receives).
    const setupError =
      takeFailure('db.onSnapshot', collection) ??
      (revoked ? makeError('revoked') : null) ??
      (listeners.length >= MAX_LISTENERS ? makeError('resource_exhausted') : null);
    if (setupError) {
      later(() => terminate(l, setupError), 0);
      return unsubscribe;
    }
    listeners.push(l);
    if (live) {
      later(() => {
        if (l.dead) return;
        l.confirmed = true;
        l.started = true;
        const snap = nextSnapshot(l);
        if (snap) deliver(l, snap);
      }, 0);
      return unsubscribe;
    }
    later(() => {
      if (l.dead || l.started) return;
      l.started = true;
      // No cached copy: nothing to show yet, unless the page's own writes
      // ("your own writes before the first read lands").
      const ownWrites = pending.some((w) => parentOf(w.record.path) === collection);
      if (cacheMode === 'none' && !ownWrites) return;
      const snap = nextSnapshot(l);
      if (snap) deliver(l, snap);
    }, 0);
    if ((dbConfig.confirm ?? 'auto') === 'auto' && !confirmScheduled) {
      confirmScheduled = true;
      later(confirm, dbConfig.confirmDelayMs ?? 0);
    }
    return unsubscribe;
  };

  const db: DB = Object.freeze({
    collection: (path: string): CollectionReference => {
      checkPath(path, 'collection');
      return Object.freeze({
        path,
        doc: (id: string) => {
          const full = path + '/' + id;
          checkPath(full, 'document');
          return docRef(full);
        },
        onSnapshot: (next: (snap: QuerySnapshot) => void, error?: (e: DbError) => void) =>
          subscribe(path, next, error),
      });
    },
  });

  // ------------------------------------------------------------ assets
  // Bytes are kept base64-encoded, so they can be carried across page loads.
  type StoredAsset = { id: string; base64: string; contentType: string; sizeBytes: number };
  const stored = new Map<string, StoredAsset>();
  const bytesToBase64 = (bytes: Uint8Array): string => {
    let bin = '';
    for (let i = 0; i < bytes.length; i += 0x8000) {
      bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + 0x8000)));
    }
    return btoa(bin);
  };
  const seeds: FakeAssetSeed[] = restored ? restored.assets : (config.assets?.items ?? []);
  for (const seed of seeds) {
    stored.set(seed.id, {
      id: seed.id,
      base64: seed.base64,
      contentType: seed.contentType,
      sizeBytes: atob(seed.base64).length,
    });
  }
  // Continue numbering after ids an earlier load handed out.
  let assetSeq = 0;
  stored.forEach((a) => {
    const m = /^asset-(\d+)$/.exec(a.id);
    if (m) assetSeq = Math.max(assetSeq, Number(m[1]));
  });
  // assumption: an asset's `url` is the same-origin path "/_blob/<id>"; the
  // docs only say a stored id serves there.
  const assetInfo = (a: StoredAsset): Asset =>
    Object.freeze({
      id: a.id,
      url: '/_blob/' + encodeURIComponent(a.id),
      sizeBytes: a.sizeBytes,
      contentType: a.contentType,
    });
  const assets: Assets = Object.freeze({
    upload: async (blob: Blob): Promise<Asset> => {
      const err = takeFailure('assets.upload');
      if (err) throw err;
      // assumption: ids are opaque strings; the fake numbers them so v1 and
      // the build get the same ids in the same scenario. The 20 MiB cap isn't
      // enforced: its error code isn't documented.
      const id = 'asset-' + ++assetSeq;
      const base64 = bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
      const a: StoredAsset = {
        id,
        base64,
        contentType: blob.type || 'application/octet-stream',
        sizeBytes: blob.size,
      };
      stored.set(id, a);
      persist();
      return assetInfo(a);
    },
    list: (): Promise<AssetList> => {
      const err = takeFailure('assets.list');
      if (err) return Promise.reject(err);
      const list = Array.from(stored.values()).map(assetInfo);
      // assumption: the shape of `usage` isn't documented (v1 doesn't read it).
      const usage = { bytes: list.reduce((n, a) => n + a.sizeBytes, 0), count: list.length };
      return Promise.resolve(Object.freeze({ assets: list, usage }) as AssetList);
    },
    delete: (id: string): Promise<void> => {
      const err = takeFailure('assets.delete');
      if (err) return Promise.reject(err);
      // assumption: deleting an unknown id resolves.
      stored.delete(id);
      persist();
      return Promise.resolve();
    },
  });

  // ------------------------------------------------------------ downloads
  const saveLog: SaveRecord[] = [];
  const downloads: Downloads = Object.freeze({
    save: async (file: { filename: string; data: string | Blob }): Promise<unknown> => {
      const data = typeof file.data === 'string' ? file.data : await file.data.text();
      const err = takeFailure('downloads.save');
      saveLog.push({ filename: file.filename, data, outcome: err ? err.code : 'saved' });
      if (err) throw err;
      // assumption: what a successful save resolves isn't documented.
      return undefined;
    },
  }) as Downloads;

  // ------------------------------------------------------------ desktop
  const desktopLog: DesktopCallRecord[] = [];
  const desktopConfig = config.desktop;
  let installState =
    desktopConfig && desktopConfig.kind === 'browser'
      ? (desktopConfig.installState ?? 'available')
      : 'available';
  const desktopCall = <T>(op: FakeOp, method: string, args: JsonValue[], value: () => T) => {
    desktopLog.push({ method, args });
    const err = takeFailure(op);
    return err ? Promise.reject(err) : Promise.resolve(value());
  };
  let desktop: Desktop | null = null;
  if (desktopConfig && desktopConfig.kind === 'browser') {
    const c = desktopConfig;
    const install: NonNullable<Desktop['install']> = {
      state: () => desktopCall('desktop.install.state', 'install.state', [], () => installState),
      request: () =>
        desktopCall('desktop.install.request', 'install.request', [], () => {
          // assumption: a request that resolves 'installed' leaves the app
          // installed, so a later state() says so.
          const res = c.requestResult ?? 'installed';
          if (res === 'installed') installState = 'installed';
          return res;
        }),
    };
    if (c.canOpen !== false) {
      install.open = () =>
        desktopCall('desktop.install.open', 'install.open', [], () => c.openResult ?? 'opened');
    }
    desktop = Object.freeze({ install: Object.freeze(install) });
  } else if (desktopConfig && desktopConfig.kind === 'app') {
    desktop = Object.freeze({
      window: Object.freeze({}),
      app: Object.freeze({
        dock: Object.freeze({
          setIcon: (dataUrl: string) =>
            desktopCall('desktop.app.dock.setIcon', 'app.dock.setIcon', [dataUrl], () => undefined),
        }),
      }),
    });
  }

  // ------------------------------------------------------------ use()
  const namespaces: Record<string, unknown> = { db, assets, downloads, desktop };
  const availability = (name: string): CapabilityAvailability => {
    const configured = config.capabilities?.[name as keyof typeof config.capabilities];
    if (configured !== undefined) return configured;
    if (name === 'desktop') return desktop ? 'available' : null;
    return name in namespaces ? 'available' : null;
  };
  const useDelay = (name: string): number => {
    const d = config.useDelayMs;
    if (typeof d === 'number') return d;
    return (d && d[name as keyof typeof d]) ?? 0;
  };
  const useLog: string[] = [];
  const use = (name: string): Promise<unknown> => {
    useLog.push(name);
    const a = availability(name);
    return new Promise((resolve) => {
      // Never synchronously: always a later task.
      // assumption: with equal delays, answers come in call order; the docs
      // only say use() never resolves within the script's first run. Use
      // per-capability `useDelayMs` to reorder them.
      if (a === 'unanswered') later(() => resolve(null), 10000, false);
      else
        later(() => resolve(a === 'available' ? (namespaces[name] ?? null) : null), useDelay(name));
    });
  };
  const claude = Object.freeze({ use }) as unknown as Claude;

  // ------------------------------------------------------------ page loads
  function persistedState(): PersistedState {
    const toRecord = (m: Map<string, JsonObject>): Record<string, JsonObject> => {
      const out: Record<string, JsonObject> = {};
      m.forEach((body, path) => {
        out[path] = cloneJson(body);
      });
      return out;
    };
    return {
      docs: toRecord(server),
      cache: toRecord(live ? server : cache),
      assets: Array.from(stored.values()).map((a) => ({
        id: a.id,
        contentType: a.contentType,
        base64: a.base64,
      })),
    };
  }
  /** Saves what must survive a page load, after every change to the store or
   * the assets. */
  function persist(): void {
    if (env.storage) env.storage.save(JSON.stringify(persistedState()));
  }

  // ------------------------------------------------------------ control
  // assumption: test-side calls (remoteSet, remoteDelete, confirm,
  // releaseWrites, failListeners, revoke) deliver to page listeners
  // synchronously, inside the call, so the page has reacted when the call
  // returns. The platform delivers in a later task; the page is never on the
  // stack when a test calls in, so v1 can't tell the difference.
  const control: FakeClaudeControl = Object.freeze({
    serverDocs: (collection: string) => {
      const out: Record<string, JsonObject> = {};
      for (const [path, body] of server) {
        if (parentOf(path) === collection) out[idOf(path)] = cloneJson(body);
      }
      return out;
    },
    serverDoc: (path: string) => {
      const body = server.get(path);
      return body ? cloneJson(body) : undefined;
    },
    remoteSet: (path: string, body: JsonObject) => {
      checkPath(path, 'document');
      if (!isPlainObject(body)) throw new TypeError('remoteSet needs an object body');
      server.set(path, deepFreeze(cloneJson(body)));
      persist();
      notifyAll();
    },
    remoteDelete: (path: string) => {
      checkPath(path, 'document');
      server.delete(path);
      persist();
      notifyAll();
    },
    confirm,
    holdWrites: (on: boolean) => {
      holding = on;
    },
    releaseWrites: (count?: number) => {
      const held = pending.filter((w) => w.held);
      const batch = held.slice(0, count ?? held.length);
      for (const w of batch) {
        w.held = false;
        w.record.status = 'pending';
        commitWhenReachable(w);
      }
      return batch.length;
    },
    writes: () => writeLog.map((r) => cloneJson(r)),
    deliveries: () => deliveryLog.map((r) => cloneJson(r)),
    activeListeners: () => listeners.length,
    failNext: (spec: FailureSpec) => {
      const left = spec.times === 'always' ? Infinity : (spec.times ?? 1);
      failures.push(Object.assign({}, spec, { left }));
    },
    clearFailures: () => {
      failures = [];
    },
    failListeners: (code: string, message?: string, collection?: string) => {
      const ended = listeners.filter(
        (l) => !l.dead && (!collection || l.collection === collection),
      );
      for (const l of ended) terminate(l, makeError(code, message));
      return ended.length;
    },
    revoke: () => {
      revoked = true;
      for (const l of listeners.filter((x) => !x.dead)) terminate(l, makeError('revoked'));
      // assumption: writes still unconfirmed when the view loses the store
      // fail with `revoked`.
      for (const w of pending.slice()) {
        w.held = false;
        settleWrite(w);
      }
    },
    useCalls: () => useLog.slice(),
    assets: (): AssetRecord[] =>
      Array.from(stored.values()).map((a) => ({
        id: a.id,
        contentType: a.contentType,
        sizeBytes: a.sizeBytes,
      })),
    assetBase64: (id: string) => Promise.resolve(stored.get(id)?.base64 ?? null),
    assetContentType: (id: string) => stored.get(id)?.contentType ?? null,
    saves: () => saveLog.map((s) => Object.assign({}, s)),
    desktopCalls: () => desktopLog.map((c) => cloneJson(c)),
    setDesktopInstallState: (state: string) => {
      installState = state;
    },
    settle: async () => {
      while (outstanding.length) await Promise.all(outstanding);
      await new Promise<void>((resolve) => env.setTimeout(resolve, 0));
    },
    persistedState,
  });

  return { claude: config.absent ? undefined : claude, control };
}
