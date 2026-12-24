# Proposal: board lock (first version: Read is the lock)

Status: **built 2026-12-23.** Decided 2026-12-23 (section 10); row 13A merged in #30, row 13B in #31. The design differences kept in 13B are at the end of section 7.

This is the simplest lock that fits the toolbar direction "D3 · C and D together": its Edit/Read switch *is* the lock. Mockups: artboards L1–L4 on the design canvas "TetherBoard toolbar options" (https://claude.ai/artifact/JyPDvycGgjhTWnFxQv5ctd), row "Board lock v1, inside D3". The per-switch lock is deferred to `docs/proposals/board-lock-advanced.md` (row 13C). This version saves the same `lock` key that proposal defines, so it can follow without a second format change.

How the app is used today shapes this version: one person and Claude work on a board, nobody else (user, 2026-12-13). So this version does nothing for other people editing at the same moment. Its sync rules only have to hold for that one person's tabs and Claude's writes.

## 1. What the lock is

A board is either **unlocked (Edit)** or **locked (Read)**. While it is locked, nothing saved in the board changes except the lock itself. That holds for the user's gestures, for undo and redo, and for Claude's change requests, which are rejected (section 6). The lock is saved in the board, so it holds in every tab and for Claude.

Locking guards against accidental changes. It is not access control: anyone who can edit the board can unlock it. The artifact `db` has no per-person permissions to build anything stronger on.

| While locked | |
|---|---|
| **Stops** | Cards: new (N, double-click, the Image button, paste or drop an image), title and description, checkbox toggles, status (1–4), tags, resize, image pins and annotating, drag, nudge, delete. Links: connect, reverse, style, label, delete. Frames: new (F), title, status, drag, membership, delete. Lanes: new (L), rename, direction, move, delete. Tidy. Undo and redo. Renaming and deleting the board (D5). |
| **Still works** | Pan, zoom, selection (click, Shift-click, marquee, Ctrl/Cmd+A), Show (lens), filter, minimize and Solo, theme, peek, Copy reference, following links, switching boards, new boards, import, export. None of these changes the locked board's document. |

The "still works" list is the one view-only mode keeps today (`docs/claude-guide.md`: "View-only still allows minimize, Solo, lens, filter, theme"), plus navigation.

## 2. Locked is not View only

The app already has a read-only mode, `store.readOnly`, shown as "View only". The lock reuses the same guards (section 5), but it is a different state:

| | View only (`store.readOnly`) | Locked (`lock` in the board) |
|---|---|---|
| Who turns it on | The app, when it may not or cannot save (`setReadOnly`: a failed write, `revoked`, `not_granted`) | The user only (the Read switch) |
| Scope | The whole app, every board | One board |
| Saved | No, per tab | Yes, in the board |
| Saves | None | The lock itself, and nothing else |
| Change inbox | Not listening | Listening; changes are rejected with `locked` (section 6) |
| Shown as | Status "View only", no switch | Chip "Locked for everyone", the switch on Read |
| Way out | None in the app | Switch to Edit |

When both are on, View only wins: no switch is shown, because unlocking would need a save.

## 3. Saved format (approved 2026-12-23: a format change)

One optional key, last in the board (after `views`, if board views, row 12A, land first):

```json
{ "name": "Launch plan", "createdAt": 1765000000000,
  "cards": [], "seq": 0, "frames": [], "links": [],
  "lock": true }
```

- **Value.** `"lock": true` locks the whole board. Unlocking removes the key; `false` is never written.
- **`lockOf()` rule.** The board is locked only when `lock` is exactly `true`. Anything else (missing, `false`, a string, a number, a list) counts as unlocked and is not written back. A board without `lock` cleans byte-identical to today.
- **Later per-switch locks** (`board-lock-advanced.md`, row 13C, deferred) would need their own format change, approved then. That change can keep `true` meaning "everything locked", so boards locked now stay locked.
- **Key order:** `name, createdAt, cards, seq, frames, links, laneDir, lanes, lock` (`…, lanes, views, lock` with board views).
- **Older builds** drop `lock` the next time they save, because unknown keys are dropped. With one person that only happens if an older copy of the page is open, and it unlocks the board rather than losing cards.

## 4. Where the lock lives in the code

- **Pure: `src/lock/lock.ts`** (new, no DOM, no state):
  - `lockOf(doc: unknown): boolean` is `doc.lock === true` (section 3).
  - This version needs none of the advanced proposal's switch names, `needs()` or `violations()`.
- **In `store.meta`, not in `state`.** `BoardMeta` gains `lock?: true`, next to `name` and `createdAt`.
  - History snapshots are `snapState(state)`, which is `JSON.stringify(clean(state))`. They never see `meta`, so undo and redo cannot change the lock, with no special case in `src/history/`. That was the advanced proposal's rule "undo never unlocks".
  - `clean()` stays as it is, so a board without `lock` cleans byte-identical by construction.
- **`bodyOf(name, createdAt, s, lock = lockOf(s))`** writes `"lock": true` last when `lock` is true.
  - The default argument covers every caller that passes a stored document: `remoteBody()`, import (`features/io/io.ts`), and renaming a board that isn't open (`features/boards/boards.ts`, `bodyOf(name, b.createdAt, b.data)`). Without the default, that rename would silently remove the lock, which is the trap test in section 9.
  - `currentBody()` passes `store.meta.lock`. The size check in `src/changes/changes.ts` passes `meta.lock`, so the 200,000-byte limit counts it.
- **Reading the lock wherever `store.meta` is set from a document.** That means `openBoard` (`features/boards/boards.ts`), `applyRemote` and the parked-body merge (`features/persistence/persistence.ts`), and the merge base that `persistence.ts` builds as `{ name, createdAt, ...clean(d) }`. The change inbox's result spreads `meta`, so it already keeps the lock.
- **Merge (`src/sync/merge.ts`, `docs/specs/merge.md`).** `lock` is picked as one value, like `name` (`pick(b?.lock, l.lock, r.lock, prefer)` on cleaned values), and written only when it is true.
- **Store helpers (`src/store/store.ts`):**
  - `lockedNow()` is `store.meta.lock === true`.
  - `canEdit()` is `!store.readOnly && !lockedNow()`.

## 5. Where the lock applies

- **The guards.** There are about 80 `store.readOnly` checks, in 18 files. Each one asks one of three questions:
  1. *May this change the open board?* This becomes `!canEdit()`. Most of them are like this: cards, links, frames, lanes, pins, tags, status, the frame menu, Tidy, history, the canvas, the global key handler.
  2. *May this tab write at all?* `scheduleSave`, `flush`, `flushNow` and the inbox's `open()` keep `store.readOnly`, so the lock change itself can still save.
  3. *An app-level action that doesn't change the open board.* New board, the new-board form, import, "Clean up images" keep `store.readOnly`.
  The PR lists every site and which question it answers.
- **Board list.** A locked board's row (its lock read from the entry's stored data) shows a padlock and no Rename or Delete (D5). Opening it still works.
- **`setLocked(on)`** sits in `persistence.ts`, beside `setReadOnly(on)`. The two share one `applyEditable()`, the part of `setReadOnly` that disables the toolbar's making buttons, makes card fields read-only, disables checkboxes, stops lane editing, closes the tag popover and leaves annotating. `setLocked` doesn't set "View only". It shows the lock chip instead (section 7) and calls `syncHistUI()`.
  - `setLocked` runs whenever `store.meta.lock` changes: after opening a board, after a remote body, after a merge, and from the switch.
- **Text being typed when a lock arrives.** The field turns read-only, but what was typed is already in `state`, and the save timer still runs, because `scheduleSave` checks only `store.readOnly`. So nothing typed is lost. With one person, a lock can arrive mid-typing only from Claude or from the user's other tab.
- **Undo and redo** are off while locked. The steps stay on the stack and work again after unlocking. Locking and unlocking add no undo step: the save that writes the lock calls `histTouch()`, but the snapshot it compares (`state`) hasn't changed, so `commit()` pushes nothing.
- **Remote whole-document writes** (the user's other tab, or a whole-document write by Claude) apply as today. The app sees only the result and can't refuse it. The format doc tells Claude never to add or remove `lock` (section 6).
- **Refused gestures.** One helper, `refuseLocked()`, shows the L3 note at most once every 3 seconds. It is called where a gesture starts on the board:
  - canvas double-click;
  - the global key handler for N, F, L, M on an image card, Delete or Backspace, 1–4, and Ctrl/Cmd+Z/Y;
  - a pointerdown on a card, a frame header, a lane or a link handle;
  - focus moving into a card's field.
  Disabled controls give no note: their tooltip names the lock. The gesture never starts, so nothing snaps back.
- **localStorage mode** works the same, without the inbox.
- **Export and import** carry `lock` through `bodyOf()`. An imported locked board arrives locked.

## 6. Claude and the lock (decided 2026-12-23)

**Only the user locks and unlocks**, with the switch. Claude never adds or removes `lock`, by any kind of write.

1. **Claude asks first.** Before sending changes to a board, Claude checks whether it is locked (a new rule in `docs/board-format.md`). If it is, Claude tells the user and waits for them to switch to Edit, then sends the change.
2. **The app rejects a change that arrives anyway.** The inbox keeps listening while the board is locked. `drain()` marks each pending change `rejected` with reason `locked`, through the existing rejection path, and applies nothing. That includes a change that was already pending when the user locked.
   - Claude sees the reason on the change document, without reading the board, and tells the user.
   - After the user unlocks, Claude sends the change again. Nothing applies late.
3. No count of waiting changes, and no queue interface: nothing waits.

## 7. Interface (row 13B)

Mockups L1–L3 and Desktop 8 are the design (see Mockups below). L4 shows the later per-switch menu and is not built here.

- **The switch.** "Edit | Read", with a padlock on Read. Its tooltip: "Lock the board for everyone. Nobody can change it until someone switches back to Edit. Anyone who can edit can unlock." It is hidden in View only and before the app has loaded. Turning it on or off saves at once.
- **The chip.** "Locked for everyone", amber with a filled padlock, takes the place of the saved status by the board name while the board is locked.
- **The refusal note** (L3): "The board is locked", with a "Switch to Edit" button that unlocks.
- **Dragging** (user, 2026-12-24): while locked, a drag moves the board wherever it starts, on a card, a frame, a link or text as on the background. The note still shows. A click still selects.
- **Where it sits.** The toolbar redesign (rows 14A–14C) already placed the switch, `#mode`, at the top right, with Read marked Planned. 13B makes Read work. In Read, the making buttons are disabled through `applyEditable()`, so the action list shows its Make and Arrange rows faded and inert, as on Desktop 8.
- **The action list row.** The planned row "Read (lock the board)" becomes live and reads "Edit (unlock the board)" while locked. It has **no key**, unlike Desktop 8's R (user decision, 2026-12-23): the switch is always at hand. Desktop 8's footer "Locked for everyone: Make and Arrange are off until Edit" is kept.
- **Mockups.** L1–L3 were drawn on the D3 layout (icon dock, Show menu, zoom box), which the redesign replaced. From them, only the switch, its tooltip, the chip and the refusal note are the design. Desktop 8 is the design for the action list while locked.
- **Design pass** (`CLAUDE.md`). Render the switch, chip and note (L1–L3) and the locked action list (Desktop 8) in the built app at the mockups' size, light and dark, next to their mockups.
- **Size.** The size limit is removed before 13A (user decision, 2026-12-23): `check:dist` stops failing on size, and every PR reports the build's size and its change. The lock was expected to cost 2–3 KB minified; it cost about 9 KB (13A about 3 KB, 13B about 6 KB, mostly the markup and CSS of the switch, chip, tooltip and note).
- **As built: differences from the mockups, kept by the user (2026-12-23).** The comparison is the private page "Board lock 13B design pass" (https://claude.ai/artifact/RqzmVoXADeNdp7cvZy8Hqe).
  - The chip is 28 px high, as on Desktop 8 and as the status it replaces; L2 draws it 24 px.
  - The action list row shows "click", as the other rows without a key, where Desktop 8 shows R.
  - Dark has no mockup: its amber is `#e0b25a` on `#3d311d` (`--lock-ink`, `--lock-soft`).
  - L3's caption also names a note "Another viewer locked the board"; it is not in this section and is not built. A lock from another tab shows through the switch and the chip.

## 8. Docs and checks

- **`docs/board-format.md`:**
  - the `lock` row in section 4 and the key order;
  - "check `lock` before sending changes; never add or remove it" in section 7;
  - section 7a: a change to a locked board is rejected with `locked`; ask the user to unlock, then send it again; never add or remove `lock`;
  - section 8's silently-dropped row: `lock` that is not exactly `true`;
  - a locked example in section 9.
  - Then `scripts/schema/generate.mjs` and `npm run schema:check`.
- **`docs/claude-guide.md`:**
  - a feature map row;
  - glossary: "lock", "freeze", "protect" and "read only" mean the lock, and Read is not View only;
  - traps: undo never changes the lock; every `bodyOf()` caller keeps it; the guards ask `canEdit()`, saves ask `store.readOnly`.
- **`docs/specs/changes.md`** section 4: `drain()` rejects with `locked` while locked.
- **`docs/specs/merge.md`:** `lock` is merged as one value.
- **`docs/architecture/modules.md`:** `src/lock/`, `canEdit()` and `lockedNow()` in the store, and `setLocked()` and `applyEditable()` in persistence.

## 9. Tests

**13A, unit (Vitest):**
- `lockOf`: only `true` locks; `false`, strings, numbers, lists and a missing key do not.
- `bodyOf`:
  - every existing fixture without `lock` gives byte-identical output;
  - with a lock, `lock` is last;
  - a stored document's lock survives every caller that passes the document: `remoteBody`, import, renaming a board that isn't open.
- `mergeBoards`: the lock changed on the local side only, on the remote side only, and on both.
- History: locking and unlocking add no undo step, and undo after locking never removes the lock.
- Change inbox size check: the size counts `lock`.

**13A, e2e (Playwright, fake runtime):**
- A lock written into the db, as Claude would write it, locks the open board live. The making buttons are disabled; N, F, L, Delete and 1–4 do nothing; dragging a card moves nothing; double-click makes no card. Pan, zoom, Show, filter, minimize and Solo still work.
- While locked, the board is not written at all until the lock is removed.
- A change sent while locked, and one already pending when the board is locked, is rejected with `locked` and changes nothing; after unlocking, a new change applies.
- View only and locked at once shows View only and no switch.
- Export, then import, keeps the lock.

**13B, e2e:**
- The switch saves and removes `lock`, and the chip follows it.
- The refusal note shows at most once every 3 seconds, and its button unlocks.
- Disabled controls name the lock in their tooltip.
- A locked board's row in the board list has no Rename or Delete.
- Screenshot baselines (switch, chip, note, light and dark) come from CI only.

## 10. Decisions (user, 2026-12-23)

- **D1. Format.** Approved: `"lock": true`, last in the board (section 3).
- **D2. Claude's changes while locked.** Rejected with `locked`. Claude asks the user to unlock first. Only the user locks and unlocks (section 6).
- **D3. A count of waiting changes.** Not needed: nothing waits.
- **D4. Where the switch sits.** Settled by the toolbar redesign: `#mode`, top right. The action list row has no key (section 7).
- **D5. Renaming and deleting a locked board.** Both blocked.
- **D6. Workflows.** Agreed as recommended: 13A medium, 13B light.
- **Size limit.** Removed before 13A; PRs report the size.
- **Whole-document writes by Claude.** No ban for now; to be decided later.
