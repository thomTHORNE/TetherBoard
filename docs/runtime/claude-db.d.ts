// Claude artifact runtime contract 0.2.103: type definitions for the `db` capability,
// copied from the platform's capability description on 2026-12-07. Types are verbatim;
// prose sections TetherBoard doesn't use (access rules, per-viewer paths, lease idioms)
// are shortened and marked.
// Reference only: not compiled. src/types/claude.d.ts declares the subset the app uses.

/**
 * The `db` capability — a persistent, realtime document store for this
 * artifact, shared by its viewers.
 *
 * One store per artifact: JSON documents at slash-separated paths
 * (`collection/doc`, nesting deeper as `collection/doc/subcollection/doc`),
 * surviving reloads, republishes, and sessions. The store is created on
 * the first write and erased when the artifact is deleted. Reads and
 * subscriptions see other viewers' writes live. Declare
 * `capabilities: {db: {}}`. Only the owner can write, plus anyone invited
 * by email as an editor (where the share menu offers that level), plus,
 * on a plan with other members (such as Team or Enterprise), the members
 * who can open the artifact, unless their sharing level is view-only
 * (`view`). A view-only member can only read shared data, never write it.
 * Anyone else is an outside viewer: they never write, and read shared data
 * only when signed in, through a public link or an email invitation.
 *
 * (The platform's long ACCESS RULES section is omitted here: TetherBoard
 * declares no custom rules. Ask the orchestrator to refresh it if rules
 * are ever needed.)
 *
 * AVAILABILITY is a per-view fact: obtain the namespace with
 * `await claude.use("db")` — it resolves `null` when this view cannot run
 * db (not served, not granted at initialization, or failed to load) — and
 * handle the lifecycle rejection codes on calls and the `onSnapshot` error
 * callback.
 */

/** Rejection shape for every method and the `onSnapshot` error
 * callback. `message` is human-readable but not localized. */
type DbError = {
  code: DbErrorCode;
  message: string;
};

/**
 * Stable error codes. Branch on `code`, never on message text; treat
 * unknown codes as `"unavailable"`.
 *
 * Store codes — the complete set for store operations:
 * - `invalid_argument` — the path, body, or query breaks a rule in
 *   the docs below (bad path grammar, non-object body, a document
 *   over 256 KiB or 32 levels deep, too many filters, an
 *   over-limit page size, ...). Surfaces at call time for verbs
 *   and on the error callback at subscribe time. Fix the call;
 *   retrying cannot succeed.
 * - `resource_exhausted` — a budget: the per-viewer call rate, the
 *   subscription cap (64 per view), too many concurrent writes or
 *   active leases, or a query that scans too many documents. Slow
 *   down, subscribe to less, or narrow the query; tightening a loop
 *   on it cannot succeed.
 * - `quota_exceeded` — a cap is full: documents in the collection,
 *   documents in this artifact's database, the organization's
 *   databases, or the total size of this artifact's database (the
 *   message names which). Not transient: at a count cap creating
 *   documents fails until some are deleted, while writes to existing
 *   documents still succeed; at the size cap creating documents can
 *   fail, and so can a write that makes an existing document larger,
 *   until documents are deleted or made smaller. Surface it to the
 *   viewer; retrying cannot succeed.
 * - `unavailable` — a transient platform condition. Verbs: retry
 *   once after a short randomized delay. Subscriptions handle this
 *   INTERNALLY and in silence (see `onSnapshot`): an error callback
 *   never receives it, EXCEPT while a listener is being set up, or set
 *   up again, and the page's host does not answer or refuses it: that
 *   listener is terminated with `unavailable` and a fresh `onSnapshot`
 *   is the only recovery.
 * - `revoked` — this view lost the store while the page was running:
 *   its grant was withdrawn (access, sharing, or availability changed),
 *   or an update or a connector change failed and left the page on
 *   screen with no connection to the store. Treat it as terminal for the page load: at most one
 *   delivery per listener, and no listener resumes. Calls fail from then
 *   on, with `revoked`, `not_granted` or `unavailable`; `unavailable`
 *   can take about two minutes to arrive. In rare cases the store comes
 *   back, and calls and new listeners work again. Render the degraded
 *   experience; don't editorialize about why — the surrounding app owns
 *   access messaging.
 *
 * There is deliberately NO `permission-denied` and NO not-found code
 * on reads: a document this viewer cannot see behaves exactly like
 * one that does not exist (`exists: false`, omitted from queries).
 *
 * Lifecycle codes (from the runtime itself, not the store):
 * - `not_granted` — this view did not grant db to the frame.
 * - `capability_disabled` — granted but not usable in this view
 *   (the serving runtime predates it or its module failed to load).
 * - `capability_removed` — the called method is not part of the
 *   runtime serving this view; treat like `capability_disabled`.
 * - `transform_error` — the call's arguments could not be prepared;
 *   treat like `invalid_argument`.
 * (`queue_overflow`, from runtimes that queue calls made before they
 * are ready, can also reach an error callback; it is terminal for that
 * listener and falls under the unknown-code rule above.)
 */
type DbErrorCode =
  | "invalid_argument"
  | "resource_exhausted"
  | "quota_exceeded"
  | "unavailable"
  | "revoked"
  | "not_granted"
  | "capability_disabled"
  | "capability_removed"
  | "transform_error";

/**
 * PATH GRAMMAR (shared by every ref). A document path has an EVEN
 * number of slash-separated segments — the last is the document id,
 * the joined rest is its collection (`tasks/t1`, or nested:
 * `boards/b1/columns/c2`). A collection path is the odd-length
 * prefix form (`tasks`, `boards/b1/columns`). Segments use letters,
 * digits, and `_ - . ~ : @ +` only (never `.` or `..` alone); at most
 * 200 bytes per segment, 1000 bytes and 16 segments per path.
 * `doc()`, `collection()` and the builders on refs THROW a
 * `TypeError` synchronously for a path that breaks this grammar —
 * a programming error to fix where the path is written, not a store
 * condition to handle; building a ref never touches the network.
 * Deleting a document does NOT delete documents nested under its path.
 * (The `data/users/` per-viewer section is omitted: TetherBoard does not
 * use per-viewer paths.)
 */

/** Snapshot provenance. `fromCache: true` marks a view the store has
 * not confirmed, such as a copy saved on an earlier visit, your own
 * writes before the first read lands, a collection too large to read
 * whole, or delivery during a connectivity gap. A definitive snapshot
 * follows by itself once the store answers in full.
 * `hasPendingWrites` is true while the view includes this page's own
 * unconfirmed write (latency compensation). */
type SnapshotMetadata = {
  fromCache: boolean;
  hasPendingWrites: boolean;
};

/** One document, as reads and snapshots deliver it. Delivered
 *  snapshots and their `data()` are frozen; a document that didn't
 *  change is the same object across deliveries — compare with
 *  `===`, don't mutate or accumulate them (clone a body before
 *  editing it for a write). */
type DocumentSnapshot = {
  /** The last segment of the document's path. */
  id: string;
  /** False covers both a missing document and one this viewer cannot
   * see — deliberately indistinguishable. */
  exists: boolean;
  /** The document body; `undefined` when `exists` is false. */
  data(): Record<string, unknown> | undefined;
  metadata: SnapshotMetadata;
};

/** One ordered-view transition inside a query snapshot. Indexes are
 * positions in the snapshot's `docs` order: `oldIndex` is -1 for
 * `added`, `newIndex` is -1 for `removed`. `removed` covers
 * deletion, leaving the query, and losing visibility, identically; its
 * `doc` is the last snapshot the listener saw (`exists: true`,
 * carrying the final body), so a removal handler still has the data. */
type DocumentChange = {
  type: "added" | "modified" | "removed";
  doc: DocumentSnapshot;
  oldIndex: number;
  newIndex: number;
};

/** A query's matched set, in query order. */
type QuerySnapshot = {
  docs: DocumentSnapshot[];
  size: number;
  empty: boolean;
  /** The changes since the previous snapshot of this listener (the
   * first snapshot is all-`added`). */
  docChanges(): DocumentChange[];
  metadata: SnapshotMetadata;
};

/** Stop receiving snapshots. Idempotent; after it returns, the
 * callbacks never fire again. */
type Unsubscribe = () => void;

type AcquireOptions = {
  /** Who holds the lease — any stable string (a viewer id, a tab
   * id). Renewal requires the same holder. */
  holder: string;
  /** Requested lease length in milliseconds. Absent/0 means 30000;
   * values are clamped to [1000, 600000], never rejected. */
  ttlMs?: number;
  /** Merged into the document body when the lease is granted. */
  data?: Record<string, unknown>;
};

type AcquireResult = {
  acquired: boolean;
  /** The document's version after a granted acquire. */
  version?: number;
  /** RFC 3339 expiry of the lease now in force (granted or not). */
  expiresAt?: string;
  /** Your own holder string, echoed on a granted acquire; absent when
   * busy — the platform reveals `expiresAt`, never who holds it. */
  holder?: string;
};

/**
 * A reference to one document. Pure and synchronous to create — a
 * malformed path throws here; nothing reaches the store until a
 * terminal call.
 */
type DocumentReference = {
  /** The last path segment. */
  id: string;
  path: string;

  /** Read once. Absence is NOT an error — branch on `exists`. */
  get(): Promise<DocumentSnapshot>;

  /** Write the WHOLE document, creating it (and the store) if
   * absent — a full replace, Firestore-style. Use `update` to merge
   * into existing fields. Writes are last-writer-wins; there are no
   * transactions.
   *
   * ONE WRITE AT A TIME per document, only when its data changed:
   * await each `set`/`update` before the next to the same document;
   * write on a user action or a real state change, never from render
   * code, a snapshot callback, or a timer that rewrites unchanged or
   * clock-derived values; coalesce a burst of input events into one
   * write per pause. The page open in other tabs or devices writes the
   * same documents; overlapping writes to one document make each write
   * slower. */
  set(data: Record<string, unknown>): Promise<void>;

  /** Merge-write that REQUIRES the document to exist — rejects
   * `invalid_argument` otherwise (creating-on-miss would be a bug
   * for its use cases). Nested objects merge recursively; anything
   * else (arrays included) replaces that field wholesale. Same
   * one-write-at-a-time rule as `set`. Do NOT build monotonic
   * counters from read-modify-update — writes are last-writer-wins
   * and a retried write can apply twice. */
  update(data: Record<string, unknown>): Promise<void>;

  /** Delete this document. Idempotent; nested documents survive. */
  delete(): Promise<void>;

  /**
   * Cooperative short lease on this document — set-if-not-busy, the
   * single-writer primitive (one editor at a time, a migration that
   * should run once, a turn lock). NOT a security boundary: other
   * viewers can still write directly; leases only coordinate
   * callers that all use `acquire`. Busy resolves
   * `{acquired: false}` — a normal outcome, never an error. Leases
   * expire on their own (no release verb): prefer short `ttlMs`
   * and renew while working.
   */
  acquire(options: AcquireOptions): Promise<AcquireResult>;

  /**
   * Subscribe to this document. `next` fires with the current state
   * once the store answers, then on every change — including other
   * viewers' writes, live. Your own writes appear immediately
   * (`hasPendingWrites: true` until confirmed), and a returning viewer
   * may first get a copy saved on an earlier visit (`fromCache: true`).
   * Delivery rides a realtime stream when available and falls back to
   * periodic refresh (about 30 s foreground) — same callbacks either way.
   * While the store cannot be reached (offline, or a network that
   * holds, drops or blocks its requests) the listener may hear nothing
   * from it, not even an error, and keeps retrying until it answers.
   * So time-limit loading: start a timer of about 10 s when you
   * subscribe. If it fires, say the data can't be reached yet or, over
   * anything already delivered, that it may be out of date. The first
   * snapshot with `fromCache: false` clears the timer and that note; so
   * does `error`, which ends the loading state too. Until `error` fires,
   * keep the listener: never reload the page or subscribe again to
   * recover.
   * `error` receives at most one terminal {@link DbError}
   * (`invalid_argument`, `resource_exhausted`, `revoked`, or the
   * `unavailable` above), after which the subscription
   * is dead. Pass it: without one a terminal error is reported via
   * `reportError` (your `error` event and console see it) and the
   * listener still dies.
   *
   * SUBSCRIBE ONCE per document or query (when the view starts, or
   * when the path or filter really changes), keep the returned
   * `Unsubscribe`, and call it when done.
   */
  onSnapshot(
    next: (snap: DocumentSnapshot) => void,
    error?: (e: DbError) => void,
  ): Unsubscribe;

  /** A subcollection under this document. */
  collection(path: string): CollectionReference;
};

/**
 * A filtered, ordered, limited view of one collection. Builders are
 * pure — each returns a NEW query; terminal calls do the work.
 * Filters and `orderBy` evaluate against top-level fields without
 * indexes (the store scans the collection), so keep queried
 * collections modest — hundreds to low thousands of documents.
 */
type Query = {
  /** Add a filter (up to 10). Operators: `==`, `!=`, `<`, `<=`,
   * `>`, `>=`, `in`, `not-in` (value arrays of at most 30), and
   * `array-contains`. */
  where(field: string, op: string, value: unknown): Query;

  /** Order by one top-level field (at most one `orderBy`);
   * `dir` defaults to `"asc"`. Documents missing the field sort
   * last. Without `orderBy`, results are ordered by document id
   * (ascending) — the same on every delivery path. */
  orderBy(field: string, dir?: "asc" | "desc"): Query;

  /** At most `n` documents (1-1000). An ordered, limited query is a
   * window: documents beyond the window are not delivered until
   * they enter it. */
  limit(n: number): Query;

  /** Read the matched set once, in query order. */
  get(): Promise<QuerySnapshot>;

  /** Subscribe to the matched set — same delivery contract and same
   * subscribe-once rule as {@link DocumentReference.onSnapshot}, with
   * `docChanges()` describing each transition. At most 64 active
   * subscriptions per view (the 65th rejects `resource_exhausted` on
   * the error callback). */
  onSnapshot(
    next: (snap: QuerySnapshot) => void,
    error?: (e: DbError) => void,
  ): Unsubscribe;
};

/** A collection: a {@link Query} over everything in it, plus
 * document access and creation. */
type CollectionReference = Query & {
  path: string;

  /** A document in this collection. Omit `id` to mint a fresh
   * client-generated id — the retriable-create idiom (the store has
   * no idempotency key; a retried create with a fresh ref leaves at
   * most one document per id). */
  doc(id?: string): DocumentReference;

  /** Create a document under a client-generated id and resolve its
   * ref. Sugar for `.doc().set(data)`. */
  add(data: Record<string, unknown>): Promise<DocumentReference>;
};

/**
 * The store surface. Refs are pure path holders — building them never
 * touches the network; only the calls on them do.
 *
 * DOCUMENT BODIES are plain-JSON OBJECTS (not arrays or scalars at
 * the top level): at most 256 KiB serialized and 32 levels deep.
 * CAPACITY: an artifact's database holds at most 25,000 documents in
 * total. Numbers are JSON numbers (double precision). Writes are
 * last-writer-wins — compare document STATE to reason about
 * concurrency, never row counts or call counts.
 */
type DB = {
  /** A document reference. The path must have an even number of
   * segments (`tasks/t1`); throws `TypeError` for a path that breaks
   * the grammar above. */
  doc(path: string): DocumentReference;

  /** A collection reference. The path must have an odd number of
   * segments (`tasks`, `boards/b1/columns`); throws `TypeError` for a
   * path that breaks the grammar above. */
  collection(path: string): CollectionReference;
};

interface ClaudeCapabilityMap {
  db: DB;
}
