# Proposal: contributed cards

Status: **design approved 2026-12-23**; saving is built (row 15A), the look is not (row 15B). The user approved the saved format (section 3), the toast and rows 15A and 15B in `docs/workflow-map.md` the same day.

A card an AI agent adds to the board looks different from a card the user writes. Mockups: the design canvas "TetherBoard toolbar options" (https://claude.ai/artifact/JyPDvycGgjhTWnFxQv5ctd), row "Contributed cards: letterhead, every state", artboards Letterhead 1–7. They were drawn from the app's own markup and CSS, so their values can be copied.

## 1. Decided by the user (2026-12-23)

- **What is marked:** any card an AI agent adds, whichever AI service it is. The wording never names Claude.
- **Label:** "Contributed".
- **It never becomes the user's.** Only cards the user creates are authored. Editing, moving, tagging or ticking a contributed card keeps its mark, and nothing in the app removes it.
- **An agent editing the user's card** leaves it the user's. This is an accepted gap for now: agent text inside an authored card is not marked.
- **The mark is saved** in the board.
- **Look:** the letterhead, a grey band across the top of the card, at every zoom. The card's body never turns grey.

## 2. What the user sees

- **The band** is 28 px tall and full width, in new tokens for the light and dark theme (Letterhead 1). It holds a spark icon and "Contributed" on the left; the state and number stay top right, now on the band. Its tooltip is "Added by an AI agent". It is not a button.
- **Every state keeps it** (Letterhead 2–5): rings, dashes, fades and the type stripe go around or over the whole card as today. Focus text gets its own blue on the band, for contrast.
- **The drag grip** moves into the band.
- **Height:** 16 px more than the same authored card. `h` stays the minimum height and nothing saved changes.
- **Rows** (Letterhead 7): the peek list of a minimized frame and the card rows in search show a small "Contributed" label.

## 3. Saved format (approved 2026-12-23: a format change)

One optional key on a card, after `status`:

```json
{ "id": "k3f9qa01", "x": 0, "y": 0, "title": "Free trial length", "desc": "", "done": false,
  "contributed": true, "tags": [], "num": 14 }
```

- Only exactly `true` counts. Anything else is dropped, and `false` is never written.
- A card without the key is the user's, and cleans byte-identical to today.
- **Existing cards** an agent added look authored: nothing recorded who made them, and the app does not guess.
- **Older builds** drop the key on their next save, as they drop any unknown key.

## 4. Where the mark comes from

| Way in | Result |
|---|---|
| New card, image paste or drop, any gesture in the app | Not marked |
| `addCard` in the change inbox | Always marked by the app, whatever the op says. Only agents write change documents. |
| `patchCard` | Can't set or unset it: `contributed` is not an allowed key, so the change is rejected as today |
| An agent writing a whole board document | The agent must write `"contributed": true` on each card it adds. The app can't tell this write from the user's other tab, so it can't mark these itself. |
| Import | Kept as the file has it; importing marks nothing, since a file is often the user's own backup |
| Undo and redo | Undoing a change removes its cards; redo brings them back marked |

**The mark doesn't get lost.** When a remote body arrives, a card that is marked on either side stays marked, both when the body replaces the state (`applyRemote`) and when it is merged (`src/sync/merge.ts`). An agent that rebuilds a board and forgets the key then can't turn its cards into the user's in a tab that has the board open.

Two limits. Putting a mark back never writes a locked board by itself, so the mark stays in memory until the user unlocks it; reloading or switching boards before that loses it. And undoing a whole-document write that itself marked an existing card takes that mark away again.

## 5. Implementation

### Row 15A: format and saving

1. `src/schema/types.ts`, `clean.ts`: `contributed?: true`, written after `status`.
2. `src/changes/changes.ts`, `addCard`: set the mark after spreading `op.card`.
3. `src/sync/merge.ts` and `applyRemote` (`features/persistence/persistence.ts`): the either-side rule, as one pure function in `src/sync/`.
4. `scripts/schema/generate.mjs` and the generated schema; `docs/board-format.md` (card table, key order, `addCard`, whole-board writes); `docs/specs/changes.md`; `docs/specs/merge.md`; `docs/claude-guide.md` (shared state, agent recipe).

Tests: old boards clean to the same text; only `true` is kept; `addCard` marks even with `"contributed": false`; `patchCard` rejects the key; merge and remote replace keep the mark from either side; undo and redo; export and import round trip; user-made cards are never marked.

### Row 15B: the letterhead

1. `features/cards/cards.ts`: the band in the card's markup, shown by a class set in `updateCardEl`. The label is static text.
2. `src/styles/app.css`: the band's tokens (dark is written twice) and rules, copied from the mockups.
3. The row label in `features/minimize/minimize-ui.ts` (peek) and `features/field/results.ts` (search).
4. The change toast "Claude: <note>" becomes "Contributed: <note>" (decision D2).
5. `docs/claude-guide.md`: the feature map row and glossary.

Tests: the band shows for marked cards only, and stays after editing, status changes and reload; link ends, frame boxes and Tidy use the taller card; the two row labels; the lock and view-only modes.

**Design pass** (`CLAUDE.md`): every state on Letterhead 1–7 rendered in the built app, light and dark, beside its mockup, with the comparison attached to the PR. Screenshot baselines should not change, since no existing fixture has a marked card.

## 6. Decisions (agreed by the user, 2026-12-23)

- **D1, format:** `"contributed": true` on the card, as in section 3.
- **D2, toast:** when an agent's change lands, the toast says "Contributed: <note>" instead of "Claude: <note>", to match the label and fit any AI service.
- **D3, workflow:** row 15A is Medium and row 15B is Light.

## 7. Not included

- A filter for contributed cards (the feature map's `by:claude`). It needs only the saved key, so it can follow at any time.
- Naming which AI service added a card.
- Marking agent edits inside authored cards, and marking frames, links, lanes or image notes an agent adds.
