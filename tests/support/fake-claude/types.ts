// Types for the fake Claude runtime: its configuration (JSON-serializable, so
// the same object configures the in-page fake through Playwright) and the
// control surface tests drive it with.

import type {
  Claude,
  DbErrorCode,
  DocumentSnapshot,
  QuerySnapshot,
} from '../../../src/types/claude';

/** One transition in a query snapshot, as in docs/runtime/claude-db.d.ts. */
export type DocumentChange = {
  type: 'added' | 'modified' | 'removed';
  doc: DocumentSnapshot;
  oldIndex: number;
  newIndex: number;
};

/** The query snapshot the fake delivers: the platform's full shape
 * (claude-db.d.ts). src/types/claude.d.ts declares only the members the app
 * reads, so tests that check the rest cast to this. */
export type PlatformQuerySnapshot = QuerySnapshot & {
  size: number;
  docChanges(): DocumentChange[];
};

export type JsonValue = null | boolean | number | string | JsonValue[] | JsonObject;
export type JsonObject = { [key: string]: JsonValue };

export type CapabilityName = 'db' | 'assets' | 'downloads' | 'desktop';

/**
 * How `use(name)` answers:
 * - `'available'`: resolves the namespace;
 * - `null`: resolves `null` (this view can't run it);
 * - `'unanswered'`: no viewer answers, so it resolves `null` after 10 s.
 * Every answer arrives in a later task, never synchronously.
 */
export type CapabilityAvailability = 'available' | null | 'unanswered';

export type FakeDbConfig = {
  /** The store's contents when the page opens, by full document path
   * (`'boards/b1'`). */
  docs?: Record<string, JsonObject>;
  /**
   * What the first, unconfirmed (`fromCache: true`) snapshot shows:
   * - `'server'` (default): a copy matching `docs`, as for a returning viewer;
   * - `'empty'`: an empty cached snapshot, as for a first visit;
   * - `'none'`: no cached snapshot; the first one is the confirmed one;
   * - an object: these documents, by full path (a stale copy from an earlier
   *   visit).
   */
  cache?: 'server' | 'empty' | 'none' | Record<string, JsonObject>;
  /**
   * When the store answers (the first `fromCache: false` snapshot):
   * - `'auto'` (default): `confirmDelayMs` after the first subscription;
   * - `'manual'`: when the test calls `confirm()`;
   * - `'never'`: the store can't be reached. The page's own writes show as
   *   pending but don't commit or resolve until `confirm()` makes the store
   *   reachable.
   */
  confirm?: 'auto' | 'manual' | 'never';
  confirmDelayMs?: number;
  /** `'auto'` (default): writes commit `writeDelayMs` after the call.
   * `'hold'`: writes wait for `releaseWrites()`. */
  writes?: 'auto' | 'hold';
  writeDelayMs?: number;
  /**
   * When the page's own write commits, which the page sees first:
   * - `'resolve-first'` (default): the `set`/`delete` promise resolves, and the
   *   confirmed snapshot (`hasPendingWrites: false`) follows in a later task;
   * - `'snapshot-first'`: the confirmed snapshot is delivered, then the promise
   *   resolves.
   */
  confirmOrder?: 'resolve-first' | 'snapshot-first';
};

export type FakeAssetSeed = { id: string; contentType: string; base64: string };

export type FakeAssetsConfig = {
  /** Assets already stored when the page opens. */
  items?: FakeAssetSeed[];
};

export type FakeDesktopConfig =
  | {
      /** A browser where the app can be installed: only `install` exists. */
      kind: 'browser';
      /** What `install.state()` resolves at first. Default `'available'`. */
      installState?: string;
      /** What `install.request()` resolves. Default `'installed'`. */
      requestResult?: string;
      /** What `install.open()` resolves. Default `'opened'`. */
      openResult?: string;
      /** Whether `install.open` exists. Default `true`. */
      canOpen?: boolean;
    }
  | {
      /** Inside the desktop app: `window` and `app.dock` exist. */
      kind: 'app';
    };

export type FakeClaudeConfig = {
  /** Local mode: no `window.claude` at all. Everything else is ignored. */
  absent?: boolean;
  /** Per capability. Defaults: `db`, `assets`, `downloads` are
   * `'available'`; `desktop` is `null` unless `desktop` is configured. */
  capabilities?: Partial<Record<CapabilityName, CapabilityAvailability>>;
  /** Delay before `use()` answers: one number for every capability, or per
   * capability (others 0). Default 0, the next task, so answers come in call
   * order. */
  useDelayMs?: number | Partial<Record<CapabilityName, number>>;
  /** Playwright only. Default `true`: the store and the assets survive page
   * loads (reloads, `goto`) within one Playwright page, as the platform's
   * store does. Set `false` to start every load from this config. */
  persistAcrossLoads?: boolean;
  db?: FakeDbConfig;
  assets?: FakeAssetsConfig;
  desktop?: FakeDesktopConfig;
};

/** Every call the fake can be told to fail. */
export type FakeOp =
  | 'db.set'
  | 'db.delete'
  | 'db.onSnapshot'
  | 'assets.upload'
  | 'assets.list'
  | 'assets.delete'
  | 'downloads.save'
  | 'desktop.install.state'
  | 'desktop.install.request'
  | 'desktop.install.open'
  | 'desktop.app.dock.setIcon';

export type DbOp = 'db.set' | 'db.delete' | 'db.onSnapshot';

/** Codes a db call or listener can be failed with: the platform's
 * `DbErrorCode`s, plus `queue_overflow`, which the docs say can reach an
 * error callback. */
export type FakeDbErrorCode = DbErrorCode | 'queue_overflow';

/** Which calls fail, and how. db calls take the platform's codes; the other
 * capabilities' error codes aren't documented, so any string goes (v1
 * branches on `declined`, `rate_limited`, ...). */
export type FailureSpec =
  | (FailureOptions & { op: DbOp; code: FakeDbErrorCode })
  | (FailureOptions & { op: Exclude<FakeOp, DbOp>; code: string });

export type FailureOptions = {
  message?: string;
  /** How many matching calls fail. Default 1. */
  times?: number | 'always';
  /** db only: only calls on this document path (`'boards/b1'`), or for
   * `db.onSnapshot` this collection path (`'boards'`). */
  path?: string;
  /**
   * db writes only. `'call'` (default): the call rejects at once and nothing
   * reaches the store or the page's snapshots. `'commit'`: the write is shown
   * as pending like any other, then rejected when it would have committed,
   * and the page's view reverts. A commit failure is matched when the write
   * commits, so it also applies to writes already held.
   */
  at?: 'call' | 'commit';
};

export type WriteStatus = 'held' | 'pending' | 'confirmed' | 'failed';

/** One write the page made (`set` or `delete`), in call order. */
export type WriteRecord = {
  seq: number;
  op: 'set' | 'delete';
  path: string;
  /** The body as written (`null` for a delete or a call rejected before it
   * was read). */
  body: JsonObject | null;
  status: WriteStatus;
  /** The rejection code, when `status` is `'failed'`. */
  error?: string;
  /** True when another write to the same document was still unconfirmed:
   * the platform asks pages to await each write before the next. */
  overlapped: boolean;
};

/** One delivery to a page listener, in order. */
export type DeliveryRecord =
  | {
      listener: number;
      kind: 'snapshot';
      collection: string;
      fromCache: boolean;
      hasPendingWrites: boolean;
      ids: string[];
    }
  | { listener: number; kind: 'error'; collection: string; code: string };

export type AssetRecord = { id: string; contentType: string; sizeBytes: number };

export type SaveRecord = {
  filename: string;
  data: string;
  /** `'saved'`, or the code the save was rejected with. */
  outcome: string;
};

export type DesktopCallRecord = { method: string; args: JsonValue[] };

/** The test side of the fake. Every method is synchronous unless it returns a
 * promise; changes it makes reach page listeners before it returns. */
export type FakeClaudeControl = {
  // ---- db: the store, as the platform holds it
  /** Committed documents of one collection, by id (clones). */
  serverDocs(collection: string): Record<string, JsonObject>;
  /** One committed document (a clone), or `undefined`. */
  serverDoc(path: string): JsonObject | undefined;
  /** Another viewer writes a whole document. Live page listeners hear it. */
  remoteSet(path: string, body: JsonObject): void;
  /** Another viewer deletes a document. */
  remoteDelete(path: string): void;
  /** The store answers: every listener still on the cache gets its first
   * confirmed snapshot, and later listeners start confirmed. Idempotent.
   * With `collection`, only that collection's listeners hear it: the rest wait
   * for a `confirm()` without one. */
  confirm(collection?: string): void;
  /** Switch holding of new writes on or off. Already-held writes stay held
   * until `releaseWrites`. */
  holdWrites(on: boolean): void;
  /** Commit the oldest `count` held writes (default all). Returns how many. */
  releaseWrites(count?: number): number;
  /** The page's writes, in call order (clones). */
  writes(): WriteRecord[];
  /** Every snapshot and error delivered to page listeners, in order. */
  deliveries(): DeliveryRecord[];
  /** How many page listeners are subscribed and alive. */
  activeListeners(): number;
  /** Make upcoming calls fail. Failures are matched in the order queued. */
  failNext(spec: FailureSpec): void;
  /** Drop every queued failure. */
  clearFailures(): void;
  /** Deliver a terminal error to the error callback of every live listener, or
   * of one collection's.
   * Returns how many listeners it ended. */
  failListeners(code: FakeDbErrorCode, message?: string, collection?: string): number;
  /** The view loses the store: every listener gets a terminal `revoked`,
   * unconfirmed writes fail with `revoked`, and every later db call fails
   * with `revoked`. */
  revoke(): void;

  // ---- other capabilities
  /** Capability names the page asked for, in order. */
  useCalls(): string[];
  /** Stored assets. */
  assets(): AssetRecord[];
  /** A stored asset's bytes, base64-encoded, or `null`. */
  assetBase64(id: string): Promise<string | null>;
  /** An asset's content type, or `null` when it isn't stored. */
  assetContentType(id: string): string | null;
  /** Every `downloads.save` call, in order. */
  saves(): SaveRecord[];
  /** Every `desktop` call, in order. */
  desktopCalls(): DesktopCallRecord[];
  /** What `desktop.install.state()` resolves from now on. */
  setDesktopInstallState(state: string): void;

  // ---- time
  /** Resolves once everything the fake has scheduled has run (except the
   * 10 s `'unanswered'` timers), plus one more task for the page to react.
   * It never resolves under a fake clock (Playwright's `page.clock`, or the
   * v1 oracle, where it throws): advance that clock instead. */
  settle(): Promise<void>;

  // ---- page loads
  /** What survives a page load: the store, what the page last saw of it
   * (its cache), and the assets. */
  persistedState(): PersistedState;
};

/** The state the fake carries from one page load to the next. */
export type PersistedState = {
  docs: Record<string, JsonObject>;
  cache: Record<string, JsonObject>;
  assets: FakeAssetSeed[];
};

/** The timer functions the fake schedules with: the page's own window in a
 * browser, or `globalThis` / a happy-dom window in Vitest. */
export type FakeClaudeEnv = {
  setTimeout(handler: () => void, ms?: number): unknown;
  /** Where exceptions thrown by page callbacks are reported, as the platform
   * does (`reportError`). Without it they are rethrown in a new task. */
  reportError?: (error: unknown) => void;
  /** Where the fake keeps `PersistedState` between page loads (the in-page
   * fake uses sessionStorage). Without it every runtime starts from its
   * config. */
  storage?: { load(): string | null; save(state: string): void };
};

export type FakeClaudeRuntime = {
  /** The `window.claude` the page sees; `undefined` in local mode. */
  claude: Claude | undefined;
  control: FakeClaudeControl;
};
