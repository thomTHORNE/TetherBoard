// The subset of the Claude artifact runtime (`window.claude`) that TetherBoard
// uses: only the members v1 calls. Source: docs/runtime/ (runtime contract
// 0.2.103). Names follow the platform's own type definitions in
// docs/runtime/claude-db.d.ts; add a member here only when the app starts to
// use it, copying the platform's type rather than guessing.

// ---------------------------------------------------------------- db

/** Rejection shape for every db method and the `onSnapshot` error callback.
 * Branch on `code`, never on `message`. */
export type DbError = {
  code: DbErrorCode;
  message: string;
};

/** Stable error codes. Treat unknown codes as `"unavailable"`. */
export type DbErrorCode =
  | 'invalid_argument'
  | 'resource_exhausted'
  | 'quota_exceeded'
  | 'unavailable'
  | 'revoked'
  | 'not_granted'
  | 'capability_disabled'
  | 'capability_removed'
  | 'transform_error';

/** Snapshot provenance. `fromCache: true` marks a view the store has not
 * confirmed; `hasPendingWrites` is true while the view includes this page's
 * own unconfirmed write. */
export type SnapshotMetadata = {
  fromCache: boolean;
  hasPendingWrites: boolean;
};

/** One document as a snapshot delivers it. Delivered snapshots and their
 * `data()` are frozen: clone a body before editing it. */
export type DocumentSnapshot = {
  /** The last segment of the document's path. */
  id: string;
  /** The document body; `undefined` when the document does not exist. */
  data(): Record<string, unknown> | undefined;
};

/** A query's matched set, in query order (document id, ascending, without
 * `orderBy`). */
export type QuerySnapshot = {
  docs: DocumentSnapshot[];
  empty: boolean;
  metadata: SnapshotMetadata;
};

/** Stop receiving snapshots. Idempotent. */
export type Unsubscribe = () => void;

/** A reference to one document. Creating it never touches the network. */
export type DocumentReference = {
  /** Write the whole document (full replace), creating it if absent. One
   * write at a time per document: await each before the next. */
  set(data: Record<string, unknown>): Promise<void>;
  /** Delete this document. Idempotent. */
  delete(): Promise<void>;
};

/** A collection: document access plus a subscription to everything in it. */
export type CollectionReference = {
  /** A document in this collection. Throws `TypeError` for an id that breaks
   * the path grammar. */
  doc(id: string): DocumentReference;
  /** Subscribe to the collection. `error` receives at most one terminal
   * {@link DbError}, after which the subscription is dead. */
  onSnapshot(next: (snap: QuerySnapshot) => void, error?: (e: DbError) => void): Unsubscribe;
};

/** The store surface. */
export type DB = {
  /** A collection reference. Throws `TypeError` for a path that breaks the
   * path grammar. */
  collection(path: string): CollectionReference;
};

// ---------------------------------------------------------------- assets

/** A stored file. It serves at `"/_blob/" + id`. */
export type Asset = {
  id: string;
  url: string;
  sizeBytes: number;
  contentType: string;
};

/** What `assets.list()` resolves (the platform's `usage` field is omitted:
 * the app doesn't read it). */
export type AssetList = {
  assets: Asset[];
};

/** Files stored for this artifact. Only Editors and up get it; others get
 * `null` from `use('assets')`. 20 MiB cap per file. */
export type Assets = {
  upload(blob: Blob): Promise<Asset>;
  list(): Promise<AssetList>;
  delete(id: string): Promise<void>;
};

// ---------------------------------------------------------------- downloads

/** Saves a file through the viewer. The viewer may decline; a save is never
 * guaranteed. */
export type Downloads = {
  save(file: { filename: string; data: string }): Promise<unknown>;
};

// ---------------------------------------------------------------- desktop

/** Install states v1 branches on. The platform docs name the methods but not
 * their values; these come from v1 (reference/v1.html, setupDesktop), and any
 * other value is possible. */
export type DesktopInstallState =
  'available' | 'installed' | 'opened' | 'cancelled' | (string & Record<never, never>);

/** Present outside the desktop app, where the app can be installed. */
export type DesktopInstall = {
  state(): Promise<DesktopInstallState>;
  request(): Promise<DesktopInstallState>;
  /** Only on runtimes that can open an installed app. */
  open?: () => Promise<DesktopInstallState>;
};

/** Desktop integration. Outside the desktop app at most `install` exists;
 * inside it, `window` and `app` do. */
export type Desktop = {
  install?: DesktopInstall;
  /** Present only inside the desktop app; v1 only tests that it exists. */
  window?: object;
  app?: {
    dock?: {
      /** Sets the dock icon from an image data URL. */
      setIcon(dataUrl: string): Promise<unknown>;
    };
  };
};

// ---------------------------------------------------------------- runtime

/** Capability name → namespace, for the capabilities the app uses. */
export interface ClaudeCapabilityMap {
  db: DB;
  assets: Assets;
  downloads: Downloads;
  desktop: Desktop;
}

/** `window.claude`: carries only `use(name)`. It resolves the capability's
 * namespace, or `null` when this view can't run it (and `null` after 10 s
 * when no viewer answers). It never resolves synchronously. */
export type Claude = {
  use<K extends keyof ClaudeCapabilityMap>(name: K): Promise<ClaudeCapabilityMap[K] | null>;
};

declare global {
  interface Window {
    /** Absent outside Claude: the app then runs on localStorage. */
    claude?: Claude;
  }
}
