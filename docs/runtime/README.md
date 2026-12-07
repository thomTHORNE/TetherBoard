# Claude artifact runtime: what TetherBoard uses

Source: the artifact platform's own capability descriptions, **runtime contract 0.2.103**, captured 2026-12-07. `claude-db.d.ts` beside this file is the platform's type definition for `db`: types verbatim, with prose sections TetherBoard doesn't use shortened. Treat these as authoritative over memory or guesses. If the platform's contract changes, the orchestrator refreshes these files.

## General rules

- `window.claude` carries only `use(name)`. `await claude.use(name)` resolves the capability's namespace, or `null` when this view can't run it. `null` after 10 s when no viewer answers.
- `use()` never resolves within the script's first run, and is unordered with `DOMContentLoaded`. The page renders without capabilities and lights features up when they arrive.
- Namespaces are frozen and platform-owned: never assign to them or replace members.
- Permission problems arrive on the first *call*, never from `use()`.
- Values from the db, other viewers or files are never markup.

## Capabilities v1 calls

| Capability | Calls in v1 | Notes |
|---|---|---|
| `db` | `db.collection('boards')`, `.doc(id).set(body)`, `.doc(id).delete()` (deleting a board), `.onSnapshot(next, error)` with `snap.docs`, `d.id`, `d.data()`, `snap.metadata.fromCache`, `snap.metadata.hasPendingWrites` | Full types in `claude-db.d.ts`. Documents ≤ 256 KiB. Writes are whole-document, last-writer-wins, one at a time per document. Error codes v1 branches on: `invalid_argument`, `revoked`, `not_granted` (go read-only), `quota_exceeded` (board too large); anything else is retried. |
| `assets` | `upload(blob)` → `{id, url, sizeBytes, contentType}`, `list()` → `{assets, usage}`, `delete(id)` | Only Editors and up get it; others get `null`. A stored id serves at `"/_blob/" + id`. 20 MiB cap per file. |
| `downloads` | `save({filename, data})` | The viewer may decline; a save is never guaranteed. |
| `desktop` | `install.state()`, `install.request()`, `install.open()`, `app.dock.setIcon(...)` | Outside the desktop app at most `install` exists. |

## What the fake runtime in `tests/support/` must reproduce

- `use()` resolves asynchronously (never synchronously), and can resolve `null` per capability.
- `db` snapshots: a cached first snapshot (`fromCache: true`), then a confirmed one; own writes appear immediately with `hasPendingWrites: true`, then confirmed; other viewers' writes arrive as new snapshots; frozen `data()` bodies.
- Errors on calls and on the snapshot error callback, using the codes above, including a terminal `revoked`.
- A way for tests to act as "another viewer" (a remote write) and to read what the page wrote.
