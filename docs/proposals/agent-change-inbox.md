# Proposal: an agent change inbox

**Status:** Design approved by the user on 2026-12-12: the db path `boards/<id>/changes/<changeId>` and the change-document format (sections 4.1–4.2), and a size budget of about 255,000 bytes. Scope: one person and Claude edit a board; co-editing by several people is not a goal, so phase 4 is dropped. Nothing is built yet; the workflow rows in `docs/workflow-map.md` still wait for agreement.
**Responds to:** "RFC: Small, safe board writes for agents" (an agent's RFC, uploaded 2026-12-11).
**Checked against:** `main` at `170432d`, runtime contract 0.2.103 (`docs/runtime/claude-db.d.ts`), and the agent-side `db_write` / `db_str_replace` tool contracts.

## 1. Verdict

- **The diagnosis is right.** Board writes are slow and get lost because each board is one document, saved whole and last-writer-wins (LWW).
- **Proposal A (an op inbox) is the right core,** but it needs changes before it is safe. Ops should be grouped into one atomic *change* document per agent intent. The app should acknowledge a change only after its board save is confirmed. Ops must be idempotent so several open viewers can apply the same change. The op list needs a text-edit op and a status op.
- **Proposal B can't be built as written.** The page's `db` has no `ifVersion` and never sees a document version, so the app can't get a 409. A narrower merge is still worth doing later (section 6).
- **The rollout order should be reversed:** the inbox first, then the merge. The inbox alone meets G1–G3 for the common case (one user, one tab, one agent) and changes nothing in the board format.
- **Proposal C (split storage) should wait,** as the RFC says.

## 2. The RFC checked against the code

| RFC claim or step | Verdict | Evidence |
|---|---|---|
| Array fields are replaced wholesale | Correct | `db_write` `update`/`merge`: nested objects merge, arrays are replaced. The app itself always writes `set(body)` (`persistence.ts` `writeBoard`). |
| `db_str_replace` can't reach cards | Correct | It edits only top-level string fields. |
| `ifVersion` guards the whole document | Correct, and more than that: `db_write` *requires* `ifVersion` on every op on an existing document | Any user save (a drag end, a tick) bumps the version, so an agent write to a board that is open and in use often gets a 409. |
| The app's 450 ms save overwrites agent writes | Correct but incomplete | The app saves only when its body differs from `lastSavedJson` (`flush`). An agent write is lost when (a) the app is dirty or writing when it arrives, or (b) the user edits anything before the app has *received* it. Delivery can take about 30 s when the platform falls back to polling, which makes (b) a 30-second window. There is also loss in the other direction: bug 50, where a parked remote body replaces newer typing. |
| B: keep the version, save with `ifVersion`, merge on 409 | **Can't be built** | The page-side `set`/`update` take no options and `DocumentSnapshot` has no `version` (`claude-db.d.ts`). Only `acquire` returns a version. |
| B is "small" | No | A three-way merge has to handle cards, links, frame membership ("a card belongs to the first frame that lists it"), the lane tree (an orphaned sub-lane is dropped), and `seq`/`num`. If both sides add a card numbered 61, `clean()` renumbers one of them, and someone may already have cited it as `#61`. |
| A: one op per document | Works, but costly | Each document is one `db_write` op, which uses one unit of the rate limit and produces one snapshot event. Ops in separate documents can't be applied atomically (for example `addCard` plus an `addLink` to the new card). It also uses up the 25,000-document cap faster. |
| A: delete the op once it is applied | Unsafe order | If the tab closes after applying and before its save lands, the op is gone and the change is lost. With two viewers, the second may never see the op. |
| A: an `opLog` document | Contention point | A single shared document is LWW again when two viewers write rejections. Record the outcome on the change document itself. |
| `patchCard` to tick a box | Breaks G1 | It must resend the whole `desc`, which can be several KB with tables, and it overwrites typing in the same field. A `str_replace`-style op is about 100 bytes and leaves the rest of the text alone. |
| `addCard` gets `num = seq + 1` | Slightly off | The app uses `max(seq, highest num) + 1` (format §5). |
| `removeCard` must remove links and frame membership | Already free | `clean()` drops links to missing cards and frame ids that aren't cards. |
| `moveCards` | Not needed | Several `patchCard` ops in one change do the same, atomically. |
| G5: describe it in the embedded guide blocks | Exists now | `#claude-board-format` embeds `docs/board-format.md` whole (PR #15). But the page is 238,942 of 245,000 bytes (section 9). |

**What the RFC leaves out:**

- View-only viewers, who can neither save the board nor delete a change.
- Local mode, where there is no inbox.
- The listener's lifecycle when the user switches boards.
- Changes left behind when a board is deleted: deleting a document does not delete documents nested under it.
- How undo should treat an agent change.
- A card field with focus. `updateCardEl` keeps the textarea's text, so the next keystroke would overwrite an op applied to that field.
- The main advantage of ops: they apply **on top of** unsaved local edits. A remote whole body has to be parked or it erases them.

## 3. Constraints that shape the design

1. **Agent side (`db_write`):** creating a *new* document needs no `ifVersion`, so it can never return 409. Up to 50 ops per call commit together. Each op uses one unit of the rate limit. `idempotencyKey` makes a retry safe.
2. **Page side (`claude.use('db')`):** `set`, `update`, `delete`, `get`, `acquire` and `onSnapshot`. There are no versions and no preconditions. `acquire` is a cooperative lease. A view can hold at most 64 listeners.
3. **Nested paths** such as `boards/<id>/changes/<cid>` are valid. A listener on `boards` sees only its direct children; the fake runtime matches `parentOf(path) === collection`. This must be confirmed on the real platform (section 8, step 0).
4. **The app's apply path** (`applyRemote`) replaces the whole state; that is the right model for a whole body and the wrong one for an op. `syncAll()` keeps a focused textarea's text, and `histCheckpoint()` / `histRemote()` already bracket one remote change as a single undo step.
5. **Size:** the 256 KiB document cap. An over-size save currently makes the app view-only (bug 3).

## 4. The change inbox

### 4.1 Where and what

An agent never writes `boards/<id>`. It creates **one change document per intent** at:

```
boards/<boardId>/changes/<changeId>      changeId: 20261211T174000Z-k3f9qa  (time first, so ids sort by time)
```

```json
{
  "v": 1,
  "at": "2026-12-11T17:40:00Z",
  "by": "claude",
  "note": "Tick 'Ship it' on #12; link #12 to #14",
  "ops": [
    { "op": "editText", "card": "wk9b3d1e03", "field": "desc", "old": "- [ ] Ship it", "new": "- [x] Ship it" },
    { "op": "addLink", "link": { "id": "lk7f2a01", "a": "wk9b3d1e03", "b": "q1x8m20c4d", "dir": "forward" } }
  ]
}
```

A change can hold at most 50 ops and 64 KiB. It applies **all or nothing**. The app adds `state` later (section 4.4); agents never write it.

### 4.2 Operations (closed list)

Every op is idempotent: applying it a second time changes nothing. Section 4.5 depends on that.

| op | Fields | Effect | When it is already applied |
|---|---|---|---|
| `addCard` | `card` (with `id`; `num` optional) | Appends the card. A `num` is kept if it is positive and unused; otherwise the card gets `max(seq, highest num) + 1`, and `seq` is raised to match. | The id exists: no-op. |
| `patchCard` | `id`, `set` (`x y title desc w h`), `unset` (`w h`) | Shallow-merges into the card. Tags, status, image and `num` are excluded: they have their own ops or can't be changed. | Same values: no-op. |
| `setStatus` | `id`, `status` (`active` `focus` `done` `dropped`) | `setCardStatus` from `src/status/`, which keeps `done` and `status` exclusive. | — |
| `editText` | `card`, `field` (`title` or `desc`), `old`, `new`, `all?` | `str_replace` on one field. `old` must occur exactly once, or at least once with `all`. | `old` is absent but `new` is present, or `new` is `""`: no-op. Otherwise the change is rejected. |
| `addTag` | `card`, `tag` | Appends the tag. A type tag **replaces** the card's existing type tag; otherwise `clean()` would drop the new one (bug 7). | The tag id is on the card: no-op. |
| `removeTag` | `card`, `tag` (id) or `label` | Removes the matching tags. | — |
| `removeCard` | `id` | Removes the card. `clean()` then drops its links and frame membership. | — |
| `addLink` / `patchLink` / `removeLink` | `link` / `id, set, unset` / `id` | As for cards. `set` covers `dir as bs label am bm`. | The id exists: no-op. |
| `addFrame` / `patchFrame` / `removeFrame` | `frame` / `id, set (title x y w h status), unset (status)` / `id` | Removing a frame keeps its cards. | — |
| `frameCards` | `frame`, `add[]`, `remove[]` | Changes membership. `add` first takes each card out of any other frame. | — |
| `addLane` / `patchLane` / `removeLane` | `lane` / `id, set (title at)` / `id` | Removing a lane also removes its sub-lanes, through `clean()`'s rule that a sub-lane needs its parent. | — |
| `renameBoard` | `name` | Sets `meta.name`. | — |

**Validation:** the change is rejected whole, with nothing applied, when:

- an op is unknown, is missing a field, or has a field of the wrong type;
- an op refers to an id that doesn't exist (except the "already applied" cases in the table);
- `editText` can't find its text;
- the board after `clean()` is over 200,000 bytes.

After the ops run, the board goes through `clean()`, like any body. Text from a change is data: `note` is shown with `textContent` only.

### 4.3 Where the code goes

- **`src/changes/`** (pure, no DOM, Vitest snapshots): `parseChange(raw: unknown)` and `applyChange(board, meta, change) → { board, meta } | { rejected: { op: number, reason: string } }`, plus `targetsOf(change)` (the card, frame, link and lane ids a change touches).
- **`features/persistence/`** (or a new `features/changes/`): the listener, gating, acknowledgement and undo described below. In `store/`: `changeQueue`, `appliedChangeIds`, and the change ids still waiting for a confirmed save.
- **`src/types/claude.d.ts`** needs no new methods. The fake runtime already handles nested collections, `set` and `delete`.

### 4.4 When the app applies a change

- **Who:** an app in db mode, not view-only, with that board open. View-only viewers and local mode never apply changes.
- **Listener:** `collection('boards/<id>/changes').onSnapshot` starts in `openBoard` and stops when the user switches boards. A board that loads with pending changes applies them right away. This takes one listener per view.
- **Order:** by `at`, then by id.
- **Gating, per target:** a change waits while the user is working on something it touches:
  - a card being dragged or resized, or a card with a focused field, an open tag popover or a pin drag;
  - a link whose label is being edited;
  - a frame being dragged or whose title has focus.
  Any later change that shares a target with a waiting change also waits; other changes go ahead. `maybeApplyPending`'s existing triggers (focusout, drag end) re-run the queue.
- **Apply:**
  1. `histCheckpoint()`, then `store.state = applyChange(...)`.
  2. Prune `selected`, `multi`, `hoverCard` and `hoverLink` (bug 13 must not reach this path).
  3. `syncAll()`, then `histRemote()`: the change is one undo step.
  4. Mark the board dirty and schedule a save.

  **Unsaved local edits are kept**, because the change applies on top of the current state. A toast shows `Contributed: <note>` for a few seconds (`Claude: <note>` until row 15B).
- **Acknowledge:**
  1. When a `flush` that *started after* the apply resolves, the app `set`s the change document to `{...change, state: "applied", appliedAt}`.
  2. 60 s later it deletes the document. The delay gives other viewers time to see the change (section 4.5) and lets the agent see the outcome.
  3. If the save fails, the change stays pending. If the tab closes before the save, the next open applies it again.
- **Reject:** the app `set`s `{...change, state: "rejected", error: {op, reason}, rejectedAt}` and never deletes it; the agent reads the reason. On open, the app prunes rejected changes older than 7 days.
- **Board deletion:** `deleteBoard` also deletes the board's change documents (best effort), so nested documents aren't orphaned.

### 4.5 Several viewers

Every editor with the board open applies each change id **at most once per open board** (`appliedChangeIds`), on top of its own state. Ops are idempotent, so two tabs applying the same change converge. Whole-board LWW between the tabs is harmless: both copies contain the change.

**On open, documents already marked `applied` are skipped,** because the saved board already holds them. Accepted edge: if the user undoes a change in one tab while another tab has unsaved edits and hasn't yet applied it, the second tab can apply it again. Undoing again fixes it.

With one person per board (the agreed scope), "several viewers" means the same person with the board open in two tabs or on two devices.

**Remaining risk, accepted:** a viewer that receives neither the change document nor the board snapshot that contains it within the 60 s window, and saves an unsaved edit in that time. It needs the same person editing in a second tab at that moment. It is the same kind of loss as two tabs today, and phase 4, which would close it, is out of scope.

### 4.6 What the agent does

This is the text for `docs/board-format.md` §7. That file is embedded as `#claude-board-format`.

1. Read the board once, for ids and the current text.
2. For each intent, `db_write` one `set` of a new `boards/<id>/changes/<changeId>`, with no `ifVersion` and with `idempotencyKey` set to the change id.
3. To check the outcome, `db_list` `boards/<id>/changes`:
   - `state: "applied"` or the document is gone: applied and saved;
   - `state: "rejected"`: the reason is in `error`;
   - no `state`: no editor has the board open; it applies when the user opens it.
   Don't re-read the board to check.
4. Pending changes are not in the board yet. When you plan more changes, build on your own pending changes rather than folding them yourself.
5. Whole-document writes still work, but they are discouraged on a board that may be open. Creating a new board is still a `set` of `boards/<id>`.

## 5. Cost compared

| Task | Today | Inbox |
|---|---|---|
| Tick one checklist item, 60-card board | Read ~100 KB, write ~100 KB (about 30k output tokens), 409 retries, read again to verify | One `db_write` of ~400 B; no read if the agent already has the line; verify with a `db_list` of a few hundred bytes |
| Remove 23 tags, add 20 links | ~100 KB read and ~100 KB write, repeated on conflict | One change with 43 ops, ~5 KB, one rate unit (the RFC's one-document-per-op design: 43 documents and 43 rate units) |
| User drags a card while the agent writes | 409, then read and write everything again | No conflict: the change document is new |
| User has an unsaved edit when the agent writes | The agent's write is lost | Applied on top; both kept |

## 6. Merge on save, rescoped

**Phase 3: merge instead of replace for parked remote bodies.** When a remote *whole* body arrives while the app is dirty, writing or interacting, `remoteAction` returns `defer` today, and the parked body later replaces local state (bug 50), or the user's save erases it.

- Instead, merge per element by `id`, three ways: base is the body behind `lastSavedJson`, local is `store.state`, remote is the incoming body.
- A field changed on one side wins; when both sides change the same field, local wins.
- Membership, the lane tree and `num` are resolved after the merge, then `clean()` runs, and a card numbered on both sides keeps the remote number.

This protects people editing in two tabs, and agents that still write whole documents. It **cannot** recover a write the app never sees: the app ignores snapshots while it has pending writes, and polling delivers only the latest state. That limit is why it doesn't replace the inbox.

**Phase 4: lease-guarded saves. Dropped (2026-12-12):** one person and Claude edit a board, so co-editing by several people is not a goal. Kept here for reference only. Before each save:

1. `acquire` a short lease on `locks/<boardId>` (holder = tab id, ttl 5 s).
2. `get()` the board, and merge as in phase 3 if it differs from base.
3. `set` the result.

Every app instance using this closes the remaining LWW loss between viewers. The costs are two extra round trips and one extra write per save, and pages from before this release still use plain LWW. It needs `get` and `acquire` in `src/types/claude.d.ts` and in the fake runtime, plus a spike on whether `acquire` itself fires snapshots.

## 7. Split storage and platform requests

- **C (a document per card):** agreed: defer it. The inbox removes the write cost, so only the 256 KiB cap remains as a reason. Fix bug 3 first: say "too large" instead of going view-only. Revisit when real boards pass ~150 KB.
- **Platform requests:**
  1. A version on page-side snapshots, and `set(data, { ifVersion })` (this would make phase 4 a one-line precondition).
  2. Updates into arrays keyed by element id (the RFC's D).

## 8. Rollout

| Step | What | Workflow | Why |
|---|---|---|---|
| 0 | **Done 2026-12-12, passed** (see `docs/specs/changes.md`). Spike on the real platform, no merged code. Check that (a) the `boards` listener and `db_list boards` don't include nested `changes` documents; (b) a `db_write` `set` of a new nested document needs no `ifVersion`; (c) the page can `set` and `delete` there. Fallback if (a) fails: a top-level `changes` collection with a `board` field and `where('board', '==', id)`, which needs `where` in the types and in the fake runtime. | — | Every design choice above rests on (a). |
| 1 | Inbox: `src/changes/`, the listener, gating, acknowledgement, undo, board-format §7, schema for the change document | Full | Saving and sync (`features/persistence`), and a new saved path. A mistake loses user or agent edits. |
| 2 | Phase 3 merge, which fixes bug 50 | Full | Changes how remote bodies replace local state. Bug 50 is on CLAUDE.md's list. |

**Size budget:** the page is 238,942 of 245,000 bytes, with `board-format.md` embedded whole. Step 1 adds roughly 4–6 KB of minified code and about 3 KB of format text. Approved: step 1 raises `SIZE_BUDGET` in `tests/build/check-dist.mjs` (and the figure in CLAUDE.md, Checks) to 255,000.

## 9. Acceptance criteria (revised)

- [ ] Ticking one checklist item from an agent is one `db_write` op under 1 KB, on a board of 60+ cards, with no read of the board.
- [ ] A change written while the user drags a card is applied after the drop, and the drag's position is kept.
- [ ] A change written while the user has an unsaved edit on another card keeps both.
- [ ] A change touching the card whose description has focus waits until blur, then applies on top of what was typed.
- [ ] A change written while no editor has the board open applies the next time it is opened.
- [ ] A change with one invalid op is rejected whole, the board is unchanged, and `error` names the op.
- [ ] Applying the same change twice (two tabs, or a reload before acknowledgement) gives the same board as applying it once.
- [ ] The change document is marked `applied` only after a confirmed save that contains it.
- [ ] One Ctrl+Z reverts one agent change, and the undo is saved.
- [ ] `addCard` without `num` gets `max(seq, highest num) + 1`. `removeCard` also removes the card's links and frame membership.
- [ ] View-only viewers and local mode never apply changes and never write to `changes`.
- [ ] Switching boards stops the old listener. Deleting a board deletes its change documents.
- [ ] Every existing board document loads unchanged; the board format itself does not change.
- [ ] `#claude-board-format` explains the inbox well enough that an agent can use it with no other instructions.

## 10. Decisions (2026-12-12)

1. **Storage:** approved. New db path `boards/<id>/changes/<changeId>` and the change-document format in sections 4.1–4.2.
2. **Size budget:** approved. Raise it to about 255,000 bytes; the inbox section of `board-format.md` is embedded in full.
3. **Scope:** a single person and Claude edit the same board. Phase 4 (lease-guarded saves) is dropped. Two tabs of the same person are still covered by section 4.5.
