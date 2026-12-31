# Proposal: card comments

Status: **approved by the user 2026-12-24.** The user settled the look and the behaviour in section 1, and every mockup is approved. So are the saved format (section 3) and rows 24A–24C in `docs/workflow-map.md`. Nothing is built yet.

The user and an AI agent can talk about a card on the card itself. The user is shown as **Author**, the agent as **Contributor**, whichever AI service it is.

Mockups: the design canvas "TetherBoard card comments" (https://claude.ai/artifact/Xt4LJVByvEa32t5XXLKnJV).

| Artboard | Shows |
|---|---|
| Quiet, QuietDark, column Q2 | The tab on the card, in every state |
| F1 | The popover with the expand button |
| Sides, SidesDark, column S1 | How the two voices look |
| States, StatesDark | First comment, waiting, resolved, locked |
| G1, Both (left sidebar) | The sidebar |
| Format, FormatDark, W1 and N2 | Comment width, formatting, card numbers as links |
| Phone, PhoneDark | The tab, the sheet, writing and the sidebar on a phone |
| Plain, PlainDark (K6) | Edit, delete, cancel and save, on a computer and a phone |

Edit, Below and Pill are earlier versions of K6 and aren't built.

## 1. Settled by the user (2026-12-24)

| Topic | Decision |
|---|---|
| Purpose | A two-way discussion between Author and Contributor |
| Mark on the card | Q2: a small grey tab on the right edge |
| Voices | S1: Author right and outlined, Contributor left and grey, blue only for links and "New" |
| Where it opens | F1: a popover beside the card, with a button that moves it into the sidebar |
| Sidebar | G1: the selected card with Links and Comments, then Open comments and Focus |
| Threads | One conversation per card, which can be resolved and reopened |
| Resolving | Only the user. The button says "Resolve comments" and sits with the comments, never with the card |
| Editing | Each side edits its own comments, however old. The user can delete any; the agent deletes none |
| Edit and delete buttons | K6: plain words below the comment, no icons, the same size on a computer and a phone. Blue border only while editing |
| After an edit | Nothing marks the comment as edited |
| Locked board | Comments can be read, not written |
| New | The agent's comments are new until opened, remembered per browser |
| Finding them | The sidebar list, and a filter |
| Content | The same formatting as card descriptions, plus card numbers as links (N2) |
| Comment width | W1: the same maximum for every comment |
| Phone | A sheet from the bottom that stays above the keyboard; the sidebar fills the screen |
| Undo | Ctrl+Z never touches comments. Deleting one has its own Undo |
| Scope | Cards only, not image pins |
| Storage | Inside the board |
| Telling the agent | A quiet link, "Copy message for your agent" |

## 2. What the user sees

- **The tab.** Grey with the number of comments; soft blue with the number of new ones; a tick when resolved. A card without comments shows "+" on hover or when selected, not on a locked or view-only board.
- **The popover.** A click on the tab, or C with a card selected, opens it. Enter sends, Shift+Enter makes a new line, Esc closes. It closes when another card is selected. One conversation shows in one place: while the sidebar shows Comments, the tab updates the sidebar instead.
- **Conversation.** Name and time once per turn, day separators, newest at the bottom.
- **Formatting** follows `docs/board-format.md`, "Markdown in descriptions". Checklist boxes in comments are shown but can't be ticked, since ticking would edit the comment. A wide table scrolls sideways inside its comment. Unlike in descriptions, `#14` is a link when a card on the board has that number: a click flies to the card and selects it. In code and inside another link it stays text.
- **Edit and delete.** A click or tap on a comment shows Edit and Delete below it (Delete only on the Contributor's), and the comments below move down. Pointing alone shows nothing, so the conversation doesn't jump. Another click, a click elsewhere or Esc hides them. A click on a link opens the link instead. With the keyboard, Tab reaches a comment and Enter shows its buttons. Neither shows on a locked or view-only board.
- **Editing** happens in place, as typed. Cancel and Save replace the two buttons; Enter saves and Esc cancels, but on a phone Enter makes a new line. A blank text can't be saved. Editing doesn't reopen a resolved conversation. Deleting asks nothing first: "Comment deleted", with Undo.
- **Waiting.** While the last comment is the Author's: "No answer yet. Your agent sees this when it next reads the board." and the copy link. The text it copies is fixed:

  > On my TetherBoard board "{board name}" (boards/{board id}), read the comments on card #{number} "{card title}" and reply there as a comment. Don't change the card itself.

- **Resolving** turns the tab into a tick and takes the card off the Open comments list. The conversation stays readable. A new comment from either side reopens it.
- **Commenting changes nothing else** about the card: not its text, status or Contributed mark.
- **The sidebar (S)** gains two headings: Comments, under Links, and Open comments, above Focus, latest first. A click on a row flies to the card and selects it, as Focus rows do. Every heading folds on its own.
- **The filter.** Typing "comments" or `is:comments` offers "Open comments", which rings the cards as status filters do.
- **Search (row 24D, added 2026-12-27)** finds the text of comments, resolved conversations included: a row per comment, latest first, with the card's number, the text around the match, who wrote it, and "Resolved". Enter goes to the card and opens its conversation at that comment.
- **Below 760 px** the comments open as a sheet from the bottom, with no expand button, and the board moves so the card stays in view. While writing, the sheet sits above the keyboard, Enter makes a new line and the button sends. The tab takes taps in a 44 px area. In the sidebar, which fills the screen, a tap on a row closes it and flies to the card.

## 3. Saved format (a format change, approved)

Two optional keys on a card, after `tags`:

```json
{ "id": "k3f9qa01", "x": 0, "y": 0, "title": "Free trial length", "desc": "", "done": false, "tags": [],
  "comments": [
    { "id": "cm4x81qz02", "by": "author", "at": 1798106520000, "text": "Is 14 days enough?" },
    { "id": "cm9d02wk77", "by": "contributor", "at": 1798106700000, "text": "Probably **not** for teams." }
  ],
  "commentsResolved": true, "num": 14 }
```

| Key | Rule |
|---|---|
| `comments` | In the order shown. Written only when there is at least one. |
| `id` | Required string. A comment without one is dropped; of two with the same id on a card, the first stays. |
| `by` | `"author"` or `"contributor"`. Anything else becomes `"contributor"`: a mistake must never put words in the user's mouth. |
| `at` | Milliseconds, like `createdAt`. A bad value becomes 0 and shows no time. |
| `text` | Markdown as plain text, at most 4,000 characters. A blank comment is dropped. |
| `commentsResolved` | Only `true`, and only with comments. Not `resolved`, which would read as the card's state. |

- A card without comments cleans to the same text as today, so every old board loads and saves unchanged.
- **Older builds drop the comments** at their next save, as they drop any unknown key. Reload every open TetherBoard tab after the update.
- **Size.** Comments count towards the board's 256 KiB. Going over it makes the app view-only (bug 3), so above 200,000 bytes, the limit agents already have, the app refuses a new comment and says the board is nearly full. The text stays in the field.

## 4. How comments get in, and stay

| Way in | Result |
|---|---|
| Written in the app | `by: "author"`. Sending saves at once instead of after 450 ms, so closing the tab right after doesn't lose it (bugs 58 and 59 in #45) |
| New op `addComment`: `card`, `comment` (`id`, `text`) | The app sets `by: "contributor"` and `at`, whatever the op says. `at` is the change's own time, but never later than now or earlier than the card's last comment. No-op: id exists. Missing card or blank text rejects. |
| New op `editComment`: `card`, `id`, `text` | Only a Contributor comment, else rejected with `not yours`. `at` stays. The comment counts as new again. |
| `addCard` with `comments` in it | The two keys are ignored. The agent sends `addComment` in the same change, so it can't write as the Author. |
| `patchCard` | Rejects both keys, as it does any key that isn't allowed |
| Resolve, reopen or delete by an agent | No op exists, so the change is rejected |
| A whole board written by an agent | It must keep every comment as it is and may add only `by: "contributor"` ones. The app can't check this; the format doc says so. |
| Import and export | Kept as in the file |

**Remote changes.** `src/sync/merge.ts` treats `comments` as a keyed list, like tags, then puts them in order of `at`, so a comment from each side survives. An agent's comment waits while the user holds that card, as every change does. Writing in the comment field doesn't count as holding it, and a draft survives an incoming reply.

**Undo.** Undo restores a snapshot of the whole board, so comments need their own rule:

1. A change to comments alone adds no undo step, but updates the latest snapshot.
2. Applying a snapshot keeps the current comments of every card that exists now.
3. A card that undo brings back comes with the comments it had when it was deleted.

**Comments lost to a whole-board write.** An agent that rebuilds an open board, or an older tab, can drop comments, and Ctrl+Z won't bring them back. The app can't tell this from a deletion in another tab. So when a remote body removes comments from a card that stays, the app shows the same notice as for a deletion: "3 comments removed", with Undo. On a board nobody has open, nothing can catch it.

**The Undo in the notice** remembers its board and does nothing on another one (bugs 2 and 63 are that mistake elsewhere).

**Per viewer.** New key `tether-seen-v1-<boardId>`: per card, the ids of the Contributor comments seen, each with a short hash of its text, so a comment the agent edits counts as new again. The `tether-side` key's `fold` list gains `comments` and `open`.

## 5. Rows

### Row 24A: format, saving, inbox, undo

No visible change.

1. `src/schema/types.ts`, `clean.ts`, `keys.ts`, `scripts/schema/generate.mjs`.
2. New pure `src/comments/`: add, edit, delete, resolve, reopen, counts, open cards latest first, new since, the copied message.
3. `src/changes/changes.ts`: `addComment`, `editComment`, `addCard` ignoring the keys.
4. `src/sync/merge.ts`; `src/history/history.ts` and `features/history`; the removed-comments check in `features/persistence`.
5. `docs/board-format.md`, `docs/specs/changes.md`, `docs/specs/merge.md`, `docs/claude-guide.md` (how an agent reads and answers), the key list in `CLAUDE.md`.

Tests: old boards clean to the same text; every rule in section 3; an agent can't write, edit, resolve or delete as the Author by any op; merge keeps a comment from each side; the three undo rules, with redo; a remote body that drops comments; locked boards; export and import.

### Row 24B: the tab and the popover

1. New `src/features/comments/`; the tab in `features/cards`.
2. Everything in section 2 except the sidebar, the expand button and the filter.
3. Description rendering (`features/cards/markdown-view.ts`) reused with its boxes disabled and card numbers as links; descriptions stay as they are.

Check at build: the tab must not cover the right link handle or the resize corner on a title-only card, nor the text under it.

Tests: write, edit (an older comment too), cancel, delete and its Undo; the agent editing a comment already seen; resolve and reopen; new until opened, after a reload too; a reply arriving while writing; markup in a comment shows as text; card-number links, with a missing number, in code and in a link; locked and view-only; board switch with a notice open; keyboard only; 390 px.

### Row 24C: the sidebar and the filter

1. `features/sidebar`: Comments and Open comments; the popover's expand button.
2. `src/filter/filter.ts`, `features/filter`: the "Open comments" filter.

Tests: following the selection, clicking a row, folding after a reload, one conversation in one place, 11 open conversations, a minimized frame, the filter.

Rows 24B and 24C each get the design pass (`CLAUDE.md`) against their artboards, light and dark. Each row starts after the one before it merges.

## 6. Not included

- Comments on image pins, frames or links.
- A tooltip on the tab with the latest comment, and one button that copies a message for all waiting comments.
- Notifying the agent. It sees a comment when it next reads the board.

## 7. Decisions by the user (2026-12-24)

- **D1, format:** the two keys in section 3. Approved.
- **D2, workflow:** 24A Full, 24B Light, 24C Light. Agreed.
