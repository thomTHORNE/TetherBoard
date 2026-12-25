# Proposal: duplicate cards and copy pictures

Status: **approved by the user 2026-12-25**, with decisions D1–D6 (section 4) as recommended and rows 25A–25D in `docs/workflow-map.md` (25C and 25D were added and agreed the same day). 25A, 25B and 25C are built.

Four small features, one pull request each:

- **25A, duplicate:** make a copy of the selected card or cards on the same board.
- **25B, copy picture:** put an image card's picture on the system clipboard, to paste into another app.
- **25C, animated GIFs:** keep larger ones animated.
- **25D, paste on touch screens:** a place to paste a picture on a phone.

None changes the saved format, storage keys or db paths.

## 1. Duplicate (25A)

**Ways in:** the D key, a "Duplicate" row in the menu a card's number opens (that card only), and a "Duplicate" row in the action list (Space, D). Alt+drag is not used: Alt at the drop already takes a card out of its frame.

**Result:** the copies appear 24 px right and down, on top and selected, so D again makes the next one. A group keeps its layout. It is one undo step. No text field takes the focus.

| Part of the card | In the copy |
|---|---|
| Title, description, tags, size, status | Same |
| Picture, pins and notes | Same; the stored image is shared, not uploaded again. "Clean up images" already keeps an image while any card uses it |
| Id, number | New: the next free number |
| Frame | The same frame as the original |
| Links between the copied cards | Copied, with style, label and pins (D2) |
| Links to other cards | Not copied (D2) |
| Comments | Not copied: the conversation belongs to the original, and an agent would see it waiting twice |
| Contributed mark | Kept (D3) |

Locked board: D shows the lock note. View-only: nothing happens. Frames, lanes and links can't be duplicated on their own.

**Build:** a pure function in a new `src/duplicate/` takes the board, the card ids and an id maker, and returns the new cards, links and frame memberships without touching its inputs. A thin `src/features/duplicate/` adds them to the state, selects them and saves once. The key goes in `features/global`, the menu row in `features/status/status-ui.ts`, the action in `index.html` and `features/field/actions.ts`.

**Tests:** unit: every row of the table, numbers, group layout, and that changing a copy's tags or pins leaves the original alone. e2e: each way in, repeated D, a group with links, one undo and redo, reload, locked and view-only.

## 2. Copy picture (25B)

**Ways in:** a "Copy" button beside "Annotate" on the picture, Ctrl/Cmd+C with one image card selected, and a "Copy picture" row in the number's menu. If text is selected or a field is being typed in, Ctrl/Cmd+C stays the browser's own.

**Result:** the picture alone, without pins (D5), as a PNG, the image type browsers reliably accept on the clipboard. The toast says "Picture copied". It has the stored size: large pictures were already scaled down when added (2400 px wide, 1600 px outside Claude). An animated GIF gives its first frame.

It only reads the board, so the button and the key also work on a locked or view-only board.

**The risk:** the page runs inside Claude's frame, which may refuse image writes to the clipboard. The platform's capability list (contract 0.2.112) names no clipboard capability, and the docs in `docs/runtime/` don't mention one. So **step 0** is a private test page with one button, which the user clicks in each place they use the board (browser, desktop app, phone). If it is refused, "Copy" can't work there and D6 applies.

**Build:** `copyImage()` beside `copyText()` in `src/util/clipboard.ts`; loading the picture and converting it to PNG in `features/images`. The clipboard write starts inside the click, with the PNG as a promise, because Safari refuses a later one.

**Tests:** e2e with a stand-in clipboard: a PNG of the right size from a db image and a local one, the refused case, a missing picture, selected text left alone, locked and view-only.

**Step 0, results (user, 2026-12-25):** copying a picture works in the Claude desktop app on a Mac. It doesn't work in the Claude mobile app, so D6 applies there; `downloads` opens the share sheet in the Claude iOS app, according to its type definitions (contract 0.2.112), and some Android versions can't save. Save picture gives the stored file, so an animated GIF stays animated.

## 2a. Larger animated GIFs (25C)

Before 25C `prepareImage()` kept a GIF as it is up to 1.5 MB and 2400 px wide; a larger one silently became a still picture. Inside Claude, a GIF up to 10 MB is kept as it is, whatever its width. A larger one isn't added, and a message gives the limit. Outside Claude pictures share the browser's small storage, so today's limits stay, and a message says when a GIF was added as a still picture.

## 2b. Paste a picture on touch screens (25D)

Phones offer Paste only inside a text field, and the board has none for pictures. On touch screens the action list gets a "Paste picture" row, which opens a small box; long-press, Paste adds the picture as a card in the middle of the view and closes the box. The user confirmed on 2026-12-25 that a photo pasted into such a box arrives in the Claude mobile app.

## 3. Order

1. The user answers D1–D6 and agrees the rows.
2. 25A, its pull request.
3. 25B, after 25A merges (both change the number's menu), then 25C, then 25D.

The buttons and rows reuse existing styles, so no mockup is planned (D4). Every row updates `docs/claude-guide.md` (feature map, keys).

## 4. Decisions (agreed by the user, 2026-12-25)

| # | Question | Agreed | Alternative |
|---|---|---|---|
| D1 | Key for duplicate | D, like N, F and L | Ctrl/Cmd+D as well; it overrides the browser's bookmark key |
| D2 | Links | Only those between the copied cards | Also copy links to other cards |
| D3 | Copy of a Contributed card | Stays Contributed: the text is still the agent's, and a contributed card never becomes the user's | The copy counts as the user's |
| D4 | Mockup | None, reuse existing styles | Mockups first, then the design pass |
| D5 | Pins on the copied picture | Left out | Draw the numbered pins into it |
| D6 | If Claude's frame refuses the copy | Offer "Save picture" as a file instead | Only say that copying is blocked here |
