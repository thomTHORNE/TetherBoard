# Proposal: board lock (first version: Read is the lock)

Status: **proposed 2026-12-13**, waiting for the user's decisions in section 10. Workflow map rows 13A and 13B. Nothing is built until both rows are Agreed and the format (section 3) is approved.

This is the simplest lock that fits the toolbar direction "D3 · C and D together": its Edit/Read switch *is* the lock. Mockups: artboards L1–L4 on the design canvas "TetherBoard toolbar options" (https://claude.ai/artifact/JyPDvycGgjhTWnFxQv5ctd), row "Board lock v1, inside D3". The per-switch lock is deferred to `docs/proposals/board-lock-advanced.md` (row 13C). This version saves the same `lock` key that proposal defines, so it can follow without a second format change.

How the app is used today shapes this version: one person and Claude work on a board, nobody else (user, 2026-12-13). So this version does nothing for other people editing at the same moment. Its sync rules only have to hold for that one person's tabs and Claude's writes.

## 1. What the lock is

A board is either **unlocked (Edit)** or **locked (Read)**. While it is locked, nothing saved in the board changes except the lock itself. That holds for the user's gestures, for undo and redo, and for Claude's change requests, which wait (section 6). The lock is saved in the board, so it holds in every tab and for Claude.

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
| Who turns it on | The app, when it may not or cannot save (`setReadOnly`: a failed write, `revoked`, `not_granted`) | The user (the Read switch) or Claude when asked |
| Scope | The whole app, every board | One board |
| Saved | No, per tab | Yes, in the board |
| Saves | None | The lock itself, and nothing else |
| Change inbox | Not listening | Listening; changes wait (section 6) |
| Shown as | Status "View only", no switch | Chip "Locked for everyone", the switch on Read |
| Way out | None in the app | Switch to Edit |

When both are on, View only wins: no switch is shown, because unlocking would need a save.

## 3. Saved format (needs approval: a format change)

One optional key, last in the board (after `views`, if board views, row 12A, land first):

```json
{ "name": "Launch plan", "createdAt": 1765000000000,
  "cards": [], "seq": 0, "frames": [], "links": [],
  "lock": ["card.create", "card.edit", "card.delete", "card.move", "card.links",
           "frame.create", "frame.edit", "frame.delete", "frame.move", "frame.members",
           "lane.create", "lane.edit", "lane.delete", "lane.move"] }
```

- **Value.** This version writes only one value: every switch name from `board-lock-advanced.md` section 1, in that order (`LOCK_ALL`, about 200 bytes with its key). Unlocking removes the key. That proposal's partial locks would later use the same key with fewer names. That is why this version stores names rather than `true`.
- **Meaning.** Any non-empty `lock` locks the whole board. Should a later build write a partial lock, this version enforces more than it asks for, never less.
- **`lockOf()` cleaning rules.** These are new. A board without `lock` cleans byte-identical to today.
  1. Not an array counts as no lock.
  2. Keep strings of the form `^[a-z]+\.[a-z]+$`, at most 40 characters. Drop everything else and any duplicates.
  3. Known names come first, in `LOCK_KEYS` order. Names this build doesn't know come after, in their own order. Unknown names are **kept**: dropping a later build's switch name could turn that board's lock into an empty list, which unlocks it. The fixed order means two equal locks are equal text, and sync, merge and history all compare text.
  4. If the list is empty after cleaning, the key is not written.
- **Key order:** `name, createdAt, cards, seq, frames, links, laneDir, lanes, lock` (`…, lanes, views, lock` with board views).
- **Older builds** drop `lock` the next time they save, because unknown keys are dropped. With one person that only happens if an older copy of the page is open, and it unlocks the board rather than losing cards.

## 4. Where the lock lives in the code

- **Pure: `src/lock/lock.ts`** (new, no DOM, no state):
  - `LOCK_KEYS`, the 14 names in order, and `LOCK_ALL`, a frozen copy of them.
  - `lockOf(doc: unknown): string[]` applies the rules in section 3 to `doc.lock`.
  - `isLocked(lock: readonly string[] | undefined): boolean` is `!!lock?.length`.
  - This version needs none of the advanced proposal's `needs()` or `violations()`, because every switch is on or off together.
- **In `store.meta`, not in `state`.** `BoardMeta` gains `lock?: string[]`, next to `name` and `createdAt`.
  - History snapshots are `snapState(state)`, which is `JSON.stringify(clean(state))`. They never see `meta`, so undo and redo cannot change the lock, with no special case in `src/history/`. That was the advanced proposal's rule "undo never unlocks".
  - `clean()` stays as it is, so a board without `lock` cleans byte-identical by construction.
- **`bodyOf(name, createdAt, s, lock = lockOf(s))`** writes `lock` last when the list isn't empty.
  - The default argument covers every caller that passes a stored document: `remoteBody()`, import (`features/io/io.ts`), and renaming a board that isn't open (`features/boards/boards.ts`, `bodyOf(name, b.createdAt, b.data)`). Without the default, that rename would silently remove the lock, which is the trap test in section 9.
  - `currentBody()` passes `store.meta.lock`. The size check in `src/changes/changes.ts` passes `meta.lock`, so the 200,000-byte limit counts it.
- **Reading the lock wherever `store.meta` is set from a document.** That means `openBoard` (`features/boards/boards.ts`), `applyRemote` and the parked-body merge (`features/persistence/persistence.ts`), and the merge base that `persistence.ts` builds as `{ name, createdAt, ...clean(d) }`. The change inbox's result spreads `meta`, so it already keeps the lock.
- **Merge (`src/sync/merge.ts`, `docs/specs/merge.md`).** `lock` is picked as one value, like `name` (`pick(b?.lock, l.lock, r.lock, prefer)` on cleaned lists), and written only when it isn't empty.
- **Store helpers (`src/store/store.ts`):**
  - `lockedNow()` is `isLocked(store.meta.lock)`.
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
- **Remote whole-document writes** (Claude's `db_write` of `boards/<id>`, the user's other tab) apply as today. The app sees only the result and can't refuse it. The format doc tells Claude to read `lock` first (section 6).
- **Refused gestures.** One helper, `refuseLocked()`, shows the L3 note at most once every 3 seconds. It is called where a gesture starts on the board:
  - canvas double-click;
  - the global key handler for N, F, L, M on an image card, Delete or Backspace, 1–4, and Ctrl/Cmd+Z/Y;
  - a pointerdown on a card, a frame header, a lane or a link handle;
  - focus moving into a card's field.
  Disabled controls give no note: their tooltip names the lock. The gesture never starts, so nothing snaps back.
- **localStorage mode** works the same, without the inbox.
- **Export and import** carry `lock` through `bodyOf()`. An imported locked board arrives locked.

## 6. Claude and the lock (the user's question 2)

The question was whether Claude's changes to a locked board should wait in the app, or whether it is enough that Claude tells the user. **Recommendation: both, in layers. Neither costs much.**

1. **Claude tells you first.** This is the main path and costs nothing in the app.
   - Before any write, Claude reads `lock` (a new rule in `docs/board-format.md`).
   - If the board is locked, Claude says so and asks what to do: unlock it, or leave the change to apply when you unlock.
   - Claude unlocks only when asked, by a whole-document write of the board without `lock`.
2. **The app holds a change that arrives anyway.** This is the backstop.
   - The inbox keeps listening while the board is locked, and `drain()` returns early while `lockedNow()`. That is one more condition beside the existing `store.readOnly` check. So the change document stays pending, with no `state`.
   - That is the same pending state Claude already knows from "nobody has the board open" (`docs/board-format.md` section 7a). Unlocking calls `inboxHooks.drain()`.
   - Each waiting change then applies with its usual checks against the board as it is then. A change whose cards are gone is rejected, as today.
   - Each one shows the existing "Claude: …" note.

Why wait rather than reject: a rejected change is lost unless Claude sends it again, while a waiting one keeps your choice open. The risk is a change applying long after it was written. Three things limit that:
- the checks at apply time;
- Claude can withdraw a pending change by deleting its document (the inbox already drops a withdrawn change);
- the format doc tells Claude to say so whenever it leaves a change waiting.

No queue interface in the app for this version. With one person, Claude reporting in chat is enough. A count on the chip ("Locked · 2 changes waiting") is cheap to add later (D3).

## 7. Interface (row 13B)

Mockups L1–L3 are the design. L4 shows the later per-switch menu and is not built here.

- **The switch.** "Edit | Read", with a padlock on Read. Its tooltip: "Lock the board for everyone. Nobody can change it until someone switches back to Edit. Anyone who can edit can unlock." It is hidden in View only and before the app has loaded. Turning it on or off saves at once.
- **The chip.** "Locked for everyone", amber with a filled padlock, takes the place of the saved status by the board name while the board is locked.
- **The refusal note** (L3): "The board is locked", with a "Switch to Edit" button that unlocks.
- **Before the toolbar redesign** (D4). Today's toolbar has no dock to hide, so in Read today's making buttons are disabled through `applyEditable()`, as in View only. The switch goes at the toolbar's right end. The redesign moves it into D3's place later.
- **Design pass** (`CLAUDE.md`). Render L1–L3's states in the built app at the mockups' size, light and dark, next to their mockups.
- **Size.** About 2–3 KB minified (the switch, chip, note, `src/lock/` and the guard helper). The build is 263,451 of 270,000 bytes (the limit is 285,000 since 2026-12-22), and the toolbar redesign needs the same headroom, so the PR reports the exact cost.

## 8. Docs and checks

- **`docs/board-format.md`:**
  - the `lock` row in section 4 and the key order;
  - "read `lock` before writing; change it only when asked" in section 7;
  - section 7a: pending also means the board is locked, applies on unlock, tell the user, withdraw by deleting;
  - section 8's silently-dropped rows: not an array, malformed names, duplicates;
  - a locked example in section 9.
  - Then `scripts/schema/generate.mjs` and `npm run schema:check`.
- **`docs/claude-guide.md`:**
  - a feature map row;
  - glossary: "lock", "freeze", "protect" and "read only" mean the lock, and Read is not View only;
  - traps: undo never changes the lock; every `bodyOf()` caller keeps it; the guards ask `canEdit()`, saves ask `store.readOnly`.
- **`docs/specs/changes.md`** section 4: `drain()` waits while locked; unlocking drains.
- **`docs/specs/merge.md`:** `lock` is merged as one value.
- **`docs/architecture/modules.md`:** `src/lock/`, `canEdit()` and `lockedNow()` in the store, and `setLocked()` and `applyEditable()` in persistence.

## 9. Tests

**13A, unit (Vitest):**
- `lockOf` snapshots: not an array, junk entries, duplicates, unknown names kept after known ones, empty gives none. Also `isLocked`.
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
- A change sent while locked stays pending (no `state`), applies after unlocking, and is acknowledged.
- View only and locked at once shows View only and no switch.
- Export, then import, keeps the lock.

**13B, e2e:**
- The switch saves and removes `lock`, and the chip follows it.
- The refusal note shows at most once every 3 seconds, and its button unlocks.
- Disabled controls name the lock in their tooltip.
- A locked board's row in the board list has no Rename or Delete.
- Screenshot baselines (switch, chip, note, light and dark) come from CI only.

## 10. Decisions for the user

- **D1. Format.** The optional `lock` key, written as every switch name, last in the board (section 3). This is required, because it is a format change.
- **D2. Claude's changes while locked.** Recommended: Claude tells you first, and a change that arrives anyway waits (section 6). Alternative: the app rejects it with `locked`.
- **D3. A count of waiting changes on the chip.** Recommended: not in this version, because Claude tells you. Alternative: "Locked · N changes waiting".
- **D4. Where the switch sits before the toolbar redesign.** Recommended: at the right end of today's toolbar, moved later by the redesign. Alternative: 13B waits for the redesign.
- **D5. Renaming and deleting a locked board.** Recommended: both blocked, because both change or remove the saved board. Alternative: renaming allowed.
- **D6. Workflows.**
  - 13A, medium: a format change on the save path, where one missed `bodyOf()` or `store.meta` caller silently drops the lock.
  - 13B, light: interface only, plus the design pass.
