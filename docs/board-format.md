# TetherBoard board format

How to read and write a TetherBoard board document so that it loads correctly the first time. Written for Claude editing a board directly in the artifact `db` while the user may have the board open.

Length limits below count UTF-16 code units (JavaScript `string.length`), not characters: an emoji counts as 2.

Everything here comes from `src/schema/` (`types.ts`, `clean.ts`, `body.ts`, `constants.ts`) and the sync code in `src/sync/` and `src/features/persistence/`. A machine-readable form of the canonical shape is [`docs/schema/board.schema.json`](schema/board.schema.json), generated from `types.ts`.

## 1. The short version

- One board is one document at `boards/<id>` in the artifact `db`. Collection `boards`, document id `<id>`.
- To change an existing board that may be open, write a change document (section 7a, the change inbox). Whole-document `set` or `update` on such a board is discouraged: the app may merge it with the user's work, but a write the app never sees can be overwritten by the user's next save. To create a new board, `set` the whole body with `db.collection('boards').doc(id).set(body)`.
- The app never rejects a document. It repairs it on load (`clean()`) and silently drops what it can't use. Check section 8 for what gets dropped.
- A board with `"lock": true` is locked by the user (section 4). Change nothing on it: tell the user and wait until they switch it to Edit. Never add or remove `lock` yourself.
- Cards can carry a conversation between the user and you (section 5, Comment). Read `comments`, and answer with the op `addComment` (section 7a). When you write a whole board, keep every comment exactly as it is.
- Boards can be grouped as the sheets of one board, by a separate document at `groups/<id>` (section 11). The boards themselves don't change.
- A link inside a board is in its `links`. A link between cards of **two** boards is a separate document at `crosslinks/<id>` (section 12): never put one in a board's `links`, where it is dropped.
- Put `"contributed": true` on every card you add when you write a whole board (section 5, Card). The change inbox does it for you.
- Keep every card's `num` unique and `seq` at least as large as the biggest `num`.
- Keep the document well under 256 KiB.
- Text fields are data, never markup. HTML in a title or description shows as literal text.
- A card's `desc` is shown as a small markdown dialect (section 5, Markdown in descriptions). Write it as plain text with markdown marks; it is still stored as a plain string.

## 2. Where boards live

| Thing | Value |
|---|---|
| Collection | `boards` (constant `BOARDS_COLLECTION`) |
| Document path | `boards/<id>` |
| Document body | a JSON object: the board (section 4) |
| Board list | every document in the collection is one board, sorted by `createdAt` ascending, then by `name` |
| Local fallback | outside Claude the same bodies are stored in `localStorage` key `tether-boards-v2` as `{"boards": {"<id>": <body>}}`, with groupings beside them under `groups` and links between boards under `crosslinks` |

### Ids

- The app makes ids with `uid()`: the first 10 characters of a UUID without dashes (for example `3f9a1c07be`). Where `crypto.randomUUID` is missing it uses a `Math.random` base-36 string, which can be shorter than 10 characters.
- Use the same style for a new board id: 8 to 12 characters from `a-z0-9`.
- The db accepts letters, digits and `_ - . ~ : @ +` in an id (at most 200 bytes). The app is only safe with `A-Z a-z 0-9 _ -`. A board is opened from the URL hash `#b-<id>` only when the id matches `[A-Za-z0-9_-]+`, and an import keeps an id only if it matches `[A-Za-z0-9_-]{1,64}`.
- Ids of cards, pins, tags, frames and links are free-form strings, but use the same short alphanumeric style. A `"` or `\` in a tag id breaks the tag popover. Ids that run together when joined (for example pin `a` on card `bc` and pin `ab` on card `c`) confuse the pin highlight.
- Ids must be unique inside a board (cards among cards, pins within one card, and so on). `clean()` does not remove duplicates, and duplicates misbehave: two cards with one id share one element on the canvas.
- A board created by the migration from the old single-board format has the id `main`.

### Creating, renaming, deleting

- Create: `set` a new document. It appears in the user's board list at the next snapshot. The app does not switch to it by itself.
- Rename: on a board that may be open, write a change with a `renameBoard` op (section 7a). Otherwise change `name` and `set` the document.
- Delete: `doc(id).delete()`. If the user has that board open, the app opens another board (or creates a new empty one). A delete can be undone by the user's next save if their app has not received it yet.
- The app never writes a board document until the user edits that board. Opening a board does not rewrite it.

## 3. What the app does with what you write

On load, on every remote change and on every save, the body goes through `clean(src)`. It builds a new object and never changes the source. The result is what the user sees and what the app writes back on its next save.

- Wrong types are coerced, out-of-range numbers are clamped, and items that cannot be used are dropped. Nothing is reported to you.
- Numbers are coerced like JavaScript's unary plus: `"12"` is 12, `""`, `null`, `NaN` and non-numeric text are 0. Strings are coerced with `String(v || '')`, so `null` and `0` become `''` and `5` becomes `"5"`.
- Unknown keys are dropped. That includes your own notes or metadata on the board, a card or a link. They disappear at the user's next save.
- `clean()` is not idempotent as text for some inputs (section 8). Write documents that are already clean and `clean()` returns them unchanged.
- Key order is not important for loading. The examples use the app's order so that a document you write is close to what the app writes.

## 4. Board (the document)

| Field | Type | Meaning | Default and bad values |
|---|---|---|---|
| `name` | string | Board name shown in the board list. | Trimmed. Blank or missing becomes `Untitled board`. Cut to 80 characters. Non-strings go through `String()`. |
| `createdAt` | number | Creation time in milliseconds since the epoch. Orders the board list (oldest first). | `+createdAt \|\| 0`. Missing or invalid is 0 (sorts first). Use `Date.now()` for a new board. |
| `cards` | Card[] | The cards. | Not an array becomes `[]`. Items that are not objects with a string `id` are dropped. |
| `seq` | integer | Counter for card numbers: the highest `num` ever handed out. | `max(0, floor(+seq \|\| 0))`, then raised to the highest card `num`. See section 7. |
| `frames` | Frame[] | The frames (labelled groups). | Not an array becomes `[]`. Items without a string `id` are dropped. |
| `links` | Link[] | The arrows between cards. | Not an array becomes `[]`. See Link for what is dropped. |
| `laneDir` | `"across"` or `"down"`, optional | Which way the board's top lanes run: across (horizontal lines at a `y`) or down (vertical lines at an `x`). One direction per board. | Written only together with `lanes`. Anything but `"down"` is `"across"`. Dropped when there are no lanes. |
| `lanes` | Lane[], optional | Titled divider lines (section 6, Lane). | Not an array, or no valid lanes, removes both `lanes` and `laneDir`. |
| `lock` | `true`, optional | The board is locked: only the user locks and unlocks it, with the Edit/Read switch. While locked, the app changes nothing saved in the board, writes it only to unlock, and rejects change documents with `locked` (section 7a). Export keeps it, and an imported locked board arrives locked. | Only exactly `true` locks. Anything else (`false`, a string, a list) counts as unlocked and is dropped. Unlocking removes the key. |

Key order: `name, createdAt, cards, seq, frames, links, laneDir, lanes, lock`. A board without lanes has neither lane key, and an unlocked board has no `lock`, exactly as before these existed.

## 5. Card, tag, image, pin

### Card

| Field | Type | Meaning | Default and bad values |
|---|---|---|---|
| `id` | string | Card id. | Required. A card without a string `id` is dropped. Duplicates are kept (do not write them). |
| `x`, `y` | integer | Top-left corner in canvas units (pixels at zoom 1). May be negative. | `Math.round(+v \|\| 0)`. |
| `title` | string | One-line heading. | `String(v \|\| '')`. No length limit of its own. |
| `desc` | string | Body text, shown as markdown (below). Newlines are kept. | `String(v \|\| '')`. No length limit of its own. |
| `done` | boolean | The card's checkbox. | `!!v`. |
| `status` | `"focus"` or `"dropped"`, optional | The card's status besides done (below). Absent means neither. | Kept only if exactly `"focus"` or `"dropped"`. Any other value (`"active"`, `"done"`, other text, non-strings) is dropped silently. |
| `contributed` | `true`, optional | An AI agent added this card. Absent means the user made it. The app marks every card a change adds (section 7a); on a board you write whole, set it yourself on each card you add. Never remove it, and never set it on a card the user made. | Kept only if exactly `true`. Anything else is dropped. The app puts back a mark that an open board had and your write lost. |
| `tags` | Tag[] | Tags (section 5, Tag). | Not an array becomes `[]`. Items without a string `id` are dropped. |
| `comments` | Comment[], optional | The conversation about the card (section 5, Comment), in the order shown. Absent when there is none. | Not an array, or no valid comment left, removes the key. |
| `commentsResolved` | `true`, optional | The user settled the conversation. It says nothing about the card's status. Only the user sets or removes it; a new comment removes it. | Kept only if exactly `true` and the card has comments. |
| `w` | integer, optional | Card width. Absent means 264. | Only kept if `+w > 0`. Then `round(min(cap, max(200, w)))` with cap 720, or 1400 when the card's raw `image` value is truthy (tested before the image is checked, so it applies even if the image is later dropped; `image: null` with `w: 1000` gives 720). |
| `h` | integer, optional | Minimum height. Absent means the height follows the content. | Only kept if `+h > 0`, then `round(h)`. No minimum or maximum. A value below 0.5 is kept as 0 and dropped on the next pass. |
| `num` | integer | The card's number, shown as `#N`. Users and Claude refer to cards by it. | Kept if `floor(+num) > 0` and no earlier card has it. Otherwise it is removed and the card gets `++seq`. Always present after cleaning. |
| `image` | object, optional | A picture on the card. | Kept only if `image.asset` is a non-empty string. Otherwise `image`, `marks` and `mseq` are all dropped. |
| `marks` | Pin[], with `image` | Pins on the picture. | Only exists with a valid `image`. Not an array becomes `[]`. Items without a string `id` are dropped. |
| `mseq` | integer, with `image` | Counter for pin numbers. | `max(0, floor(+mseq \|\| 0))`, raised to the highest pin `n`. |

Key order the app writes: `id, x, y, title, desc, done, status, contributed, tags, comments, commentsResolved, w, h, num, image, marks, mseq`. `status`, `contributed`, `comments`, `commentsResolved`, `w`, `h`, and the image keys are absent when unused.

New cards the app creates get `num = max(seq, highest num) + 1` and `seq = num`.

### Card status

A card is Focus, Active, Done or Dropped. Done is still the `done` boolean; only Focus and Dropped use `status`.

| State | Write |
|---|---|
| Active | `done: false`, no `status` key |
| Focus | `done: false`, `status: "focus"` |
| Done | `done: true`, no `status` key |
| Dropped | `status: "dropped"`, `done: false` |

- If a card holds both, the app shows the first match of: Dropped, Done, Focus, Active. The app never writes both: any status change in the UI keeps `done` and `status` exclusive.
- To set a status, write the row above: to mark a card Done set `done: true` and remove `status`; to mark it Dropped set `status: "dropped"` and remove `done` (write `done: false`, as `done` is always present); Active removes both (`done: false`, no `status`). Remove the key rather than writing `null` or `"active"`: those are dropped on load, which also gives Active.
- Old documents without `status` load unchanged.
- A filter on status (`is:focus`, `is:active`, `is:done`, `is:dropped`) or on open comments (`is:comments`) is a view setting and is not saved in the board.

### Markdown in descriptions

A card's `desc` is stored as plain text and shown formatted. Only this dialect is drawn; anything else shows as typed.

| Write | Shows |
|---|---|
| `**bold**`, `*italic*` or `_italic_`, `~~strike~~` | Emphasis. A mark only counts when it is closed, starts a word and is followed by text: `2*3*4` and `snake_case` stay as typed. |
| `` `code` `` | Code, literal inside. |
| `[text](https://…)`, or a bare `https://…` | A link that opens in a new tab. Only `http` and `https` addresses link. |
| `[text](Foundation.md#terms)`, `[text](../a/b.md)`, `[text](#heading)` | The text, dotted underline, with the path on hover. Not clickable: the board has no file to open. The path needs a `.`, `/` or `#` in it, and no spaces. |
| `# Heading` to `#### Heading` | Compact card headings in four sizes. A `#` with no space after it (`#3`, `#tag`) and `#####` stay as typed. |
| A line with only ` ``` `, the code, a line with only ` ``` ` | A code block: spacing kept, everything literal, long lines scroll sideways. A language name after the first fence is allowed and not shown. A fence that is never closed stays as typed. |
| `---` on its own line | A divider line. |
| `- item` (or `*`, `+`), `1. item` (or `1)`) | Bullet and numbered lists. A numbered list starts at its first number. |
| An item indented 2+ spaces (or a tab) under another | A nested list, any depth; levels can mix bullets, numbers and checklists. |
| `\| A \| B \|` then `\|---\|:---:\|` then rows | A table: header row, a rule line (`:---` left, `:---:` centre, `---:` right), then one row per line with a pipe. Outer pipes are optional; a backslash before a pipe makes it a literal pipe. A table wider than the card scrolls sideways. |
| `- [ ] item`, `- [x] item` | A checklist. The viewer can tick a box, which rewrites that line's `[ ]` / `[x]`. |
| `> text` | A quote. |
| A newline / a blank line | A line break / a new paragraph. |
| `\*` | A literal `*` (any mark can be escaped). |

Images and HTML are not drawn: HTML still shows as literal text.

### Card types and colours

A card's type is a tag with `prop: "type"`. There are eight fixed types. Names match case-insensitively after trimming, and the app rewrites them to the canonical name and colour.

| Type (canonical label) | Colour |
|---|---|
| Goal | `#387dc9` |
| Action | `#50946e` |
| Open question | `#cf5148` |
| Decision | `#9a6bb4` |
| Assumption | `#cb9434` |
| Risk | `#d27b2d` |
| Context | `#7d7a75` |
| Branch | `#c14c8a` |

### Tag

| Field | Type | Meaning | Default and bad values |
|---|---|---|---|
| `id` | string | Tag id. | Required. An item without a string `id` is dropped. |
| `prop` | `"type"` or `"custom"` | Kind of tag. | See the rules below. Any other value is treated as missing. |
| `label` | string | Tag text. | `String(v \|\| '')`. Blank labels are kept (the app shows an empty label as "Untitled"; spaces show as they are). No length limit. |
| `color` | string | Chip colour as `#rrggbb`. | Must match `/^#[0-9a-f]{6}$/i` (case kept). Anything else becomes `#7d7a75`. |

Rules, in order, for each tag:

1. If the label names a card type (case-insensitive, trimmed) and the tag says `prop: "type"` or has no `prop` or an unknown `prop` (anything but `"custom"`), it wants to be a type tag.
2. The first such tag on a card becomes `{id, prop: "type", label: <canonical name>, color: <type colour>}`. Your stored colour is ignored.
3. Every further tag that wants to be a type tag is dropped, not kept as a custom tag. A card has at most one type. (Known v1 bug, not fixed: a board written with tags `Risk` and `Goal` on one card loses one of them.)
4. Everything else becomes `{id, prop: "custom", label, color}`. That includes `prop: "type"` with a label that is not one of the eight, and a tag with `prop: "custom"` whose label is a type name.

Custom tag colours the app offers, in order: `#7d7a75 #9f765a #d27b2d #cb9434 #50946e #387dc9 #9a6bb4 #c14c8a #cf5148`. Any `#rrggbb` is accepted.

### Comment (`card.comments[]`)

The user is the Author; you are the Contributor, whichever AI service you are.

| Field | Type | Meaning | Default and bad values |
|---|---|---|---|
| `id` | string | Comment id, unique on the card. | Required. Without a string `id` it is dropped; of two with the same id on a card, the first stays. |
| `by` | `"author"` or `"contributor"` | Who wrote it. Never write as the author. | Anything but `"author"` becomes `"contributor"`. |
| `at` | integer | When, in milliseconds since the epoch. | Not a number above 0 becomes 0. |
| `text` | string | Markdown, as in descriptions. Checklist boxes can't be ticked. | Not a string or blank: the comment is dropped. Cut to 4,000 characters. |

- **To answer:** a card waits for you when it has comments, no `commentsResolved`, and the last comment is by the author. Send `addComment`. A comment changes nothing else: change the card itself only if the user asks for it.
- **To correct yourself:** `editComment`, only on your own comments. If the user may have read it already, add a new comment instead.
- You can't delete comments, or resolve or reopen a conversation; the user does.

### Image (`card.image`)

| Field | Type | Meaning | Default and bad values |
|---|---|---|---|
| `asset` | string | Id of the stored picture. | Required for the image to exist. Cut to 200 characters. |
| `w`, `h` | integer | The picture's natural size in pixels. | `max(0, round(+v \|\| 0))`. |

In the artifact `asset` is an id from the platform's asset store (`assets.upload`), shown from `/_blob/<id>`. In the localStorage fallback it is `local:<key>`, and the data URL sits in `localStorage` key `tether-img-<key>`. Claude cannot create assets through the `db`, so only reuse an `asset` id that already appears on a card. An id that doesn't exist shows a missing picture; the board still loads.

### Pin (`card.marks[]`)

A pin is a numbered marker on a card's picture. The UI calls them pins, the document calls them `marks`.

| Field | Type | Meaning | Default and bad values |
|---|---|---|---|
| `id` | string | Pin id, unique on the card. | Required. Items without a string `id` are dropped. |
| `n` | integer | The pin's number shown on the picture. | `floor(+n \|\| 0)`. The first pin with each positive `n` keeps it. Zero, negative and duplicate numbers get the next free number (`++mseq`) in array order. |
| `x`, `y` | number | Position as a fraction of the picture, 0 to 1. | `+v \|\| 0`, clamped to [0, 1]. |
| `note` | string | The pin's note. | `String(v \|\| '')`, cut to 500 characters. |
| `w`, `h` | number, optional | Makes the pin a box of that size, as fractions. | Kept only if both are greater than 0. Then `max(0.01, min(clamp01(v), 1 - x))` (for `h`, `1 - y`). When `x` or `y` is above 0.99 the box can extend past the edge. |

Key order: `id, n, x, y, note, w, h`.

## 6. Link and frame

### Link

An arrow between two cards.

| Field | Type | Meaning | Default and bad values |
|---|---|---|---|
| `id` | string | Link id. | Required. |
| `a`, `b` | string | Ids of the start card and the end card. | Both must be the `id` of a card in this board and `a !== b`. Otherwise the link is dropped. |
| `dir` | `"forward"`, `"both"` or `"none"` | Arrowheads: at `b`, at both ends, or none. | Anything else becomes `"none"`. The app creates links as `"forward"`. |
| `as`, `bs` | `"top"`, `"right"`, `"bottom"`, `"left"`, optional | Side of card `a` / `b` where the line attaches. | Kept only if one of the four values. If absent, the app picks sides on the first render and saves them with the user's next edit. Sides are never re-picked. |
| `label` | string, optional | Text on the line. | Kept only if it is a string with non-blank content. Trimmed and cut to 60 characters. |
| `am`, `bm` | string, optional | Id of a pin on card `a` / `b` to attach to. | Kept only if a pin with that id exists on that card. Otherwise dropped. |

Key order: `id, a, b, dir, as, bs, label, am, bm`. Duplicate links (same id or same ends) are kept.

### Frame

A labelled rectangle that groups cards.

| Field | Type | Meaning | Default and bad values |
|---|---|---|---|
| `id` | string | Frame id. | Required. |
| `title` | string | Frame title. | `String(v \|\| '')`, cut to 80 characters. |
| `x`, `y` | integer | Top-left corner. | `Math.round(+v \|\| 0)`. |
| `w`, `h` | integer | Size. | `max(160, round(+w \|\| 320))` and `max(100, round(+h \|\| 180))`. |
| `cards` | string[] | Ids of the member cards. | Not an array becomes `[]`. Ids that are not cards of this board are dropped. A card in several frames stays only in the first frame that lists it. |
| `status` | `"focus"`, `"done"` or `"dropped"`, optional | The frame's status. Absent means Active. It changes only how the frame and its cards look (a Dropped frame fades its cards and their links); it never changes a card's own `status` or `done`. | Kept only if exactly one of the three values. Any other value (`"active"`, other text, non-strings) is dropped silently. To make a frame Active, remove the key. |

While a frame has at least one member card, the app ignores the stored `x, y, w, h` and draws the frame around its cards (with padding). The stored geometry only matters for an empty frame. To put cards in a frame, list their ids in `cards`; do not try to place the frame by hand.

Key order: `id, title, x, y, w, h, cards, status`. `status` is absent for an Active frame.

### Lane

A titled straight line that divides the board. Lanes are dividers only: they hold no cards and moving a lane moves no card. Spec: `docs/specs/lanes.md`.

| Field | Type | Meaning | Default and bad values |
|---|---|---|---|
| `id` | string | Lane id, unique among the board's lanes. | Required. A lane whose id was already used is dropped. |
| `title` | string | The lane's title. Every lane has one. | Trimmed and cut to 80 characters. Not a string, or blank, drops the lane. |
| `at` | integer | A top lane: its `y` (lanes across) or `x` (lanes down). A sub-lane: where along its parent it starts. | Rounded. Not a finite number drops the lane. |
| `parent` | string, optional | Only for a sub-lane: the id of the lane it starts from. | A missing parent, a non-string or a loop drops the sub-lane and every lane under it. |
| `side` | `1` or `-1`, optional | Only for a sub-lane: which side of its parent it runs to (`1`: towards larger `x` or `y`). | Required with `parent`; without it the sub-lane is dropped. Without `parent` it is ignored (a top lane). |

A top lane runs across the whole board. A sub-lane runs at right angles to its parent, from the parent onwards on `side`, until the nearest lane of a smaller depth (a top lane, or a sub-lane nearer the top) that crosses its path, or endlessly. Sub-lanes can have sub-lanes.

Key order: `id, title, at, parent, side`. A top lane has only `id, title, at`. To remove every lane, remove both `lanes` and `laneDir`.

## 7. Writing safely while the app is open

Prefer the change inbox (section 7a) for any board that may be open. The rest of this section is for whole-document writes (a new board, or a board nobody has open). Never write a locked board (`"lock": true`, section 4).

### Whole-document writes, last writer wins

- `set(body)` replaces the whole document. The db has no transactions and no merge for arrays. The last write wins, whoever made it.
- `update(fields)` merges top-level fields, rejects with `invalid_argument` when the document doesn't exist (it works only on an existing document), and replaces `cards`, `frames` and `links` as whole arrays. If you use it, always send `cards` and `seq` together. Prefer `set` with a full body.
- Set `"contributed": true` on every card you add, on a new board too, and keep it on the cards that have it.
- Keep every card's `comments` and `commentsResolved` as they are: dropping them loses the conversation, and the user's Ctrl+Z doesn't bring it back. You may only append comments with `"by": "contributor"`; then also remove that card's `commentsResolved`.
- Read the current document right before you change it, keep every field you don't touch, and write once. Do not build a board from an older copy of it.
- Write one document at a time and wait for each write to finish before the next write to the same document.
- The user's app saves 450 ms after each edit, and it writes the whole board from its own memory. Until the user's app has received your write, every edit the user makes on that board is saved over it; if the app then never receives your version (polling delivers only the latest), your change is lost. Delivery is usually immediate but can take about 30 seconds when the platform falls back to polling.

**Avoiding lost writes.** The app has no write lock (the board `lock` stops changes, it doesn't reserve the board for you), and you can't tell whether the user is editing. Before writing a board the user may have open, ask them to stop editing it or switch to another board, or put your changes on a new board. To confirm a write survived, wait a few seconds, read again and compare. If your change is missing, re-apply it to the fresh document and write again. Never write back your older copy: that erases the user's edit. Reading the document right after writing proves nothing, because your own write is what you read back.

### What the app does when your write arrives

- It compares your document (after `clean()`) with the last body it saved. If they match, nothing happens.
- If a card marked `contributed` on the open board arrives without the mark, the app puts the mark back and saves it.
- If your write lost comments of a card that is still there, the app tells the user and offers to put them back.
- If the user is idle, the app replaces the open board with your version. The user can undo this with Ctrl+Z, and the undo is then saved over your write.
- If the user is busy (an unsaved edit, a save in flight, a drag, resize, connect, an open tag editor, the cursor in a card field or the link label), the app parks your version and applies it when that ends. It merges field by field: your body, the user's board and what was last saved. Where you both changed the same field, the user wins. Something you deleted that the user edited stays; something the user deleted that you edited stays gone. Later parked bodies are folded in. The merge is one undo step.
- A frame title being typed is not protected: your update can replace it.
- If you delete the open board's document, the app opens another board and any unsaved edit on the deleted board is lost.
- Before the app's first load, an empty snapshot served from cache is ignored (the server may still have boards).
- If the user's own write fails with `invalid_argument` (this includes a document over the size limit), `revoked` or `not_granted`, the app turns read-only ("View only"). `quota_exceeded` shows "Board is too large to save". Other errors are retried every 1.5 to 3 seconds.

### The 256 KiB limit

- A document is at most 256 KiB serialized (262,144 bytes) and 32 levels deep. The platform enforces it. The app does not check the size before it writes.
- A `set` over the limit fails with `invalid_argument`. If the user's save fails like that, the app goes view-only (known v1 bug: it should say "too large"). So don't push a board close to the limit. Stay under about 200,000 bytes.
- Measure the real size: `new TextEncoder().encode(JSON.stringify(body)).length`.
- Pictures are not inside the document (only the `asset` id is), so they don't count. Long `desc` texts and many cards do.

### Keeping `num` and `seq` consistent

- Every card needs its own positive integer `num`. Users and Claude cite cards as `#<num>`, so never renumber existing cards.
- `seq` must be at least the largest `num` on the board. When you add a card: `seq = max(seq, largest num) + 1`, give the card `num = seq`, and write both in the same `set`.
- Never reuse a number of a deleted card on purpose. `seq` only goes up.
- Missing or duplicate `num` is repaired on load, but the repair is not stable for image cards: the app rewrites them in a different key order than it reads, so the same remote body can be re-applied on every snapshot (known v1 bug). Always write a unique `num` on every card, above all on image cards.
- The same applies to pins: each pin has a unique positive `n` on its card, and `mseq` is at least the largest `n`.

## 7a. Changing a board that may be open: the change inbox

The recommended way to change an existing board: write a small change document; the open app applies it on top of what the user is doing. Nothing is overwritten. If you can't write to the db, put the same ops in a change file for the user to import (section 10a).

| Field | Meaning |
|---|---|
| path | `boards/<boardId>/changes/<changeId>`. Id: time first, then `-` and a random suffix, letters, digits and `-`: `20261211T174000Z-k3f9qa` |
| `v` | `1` |
| `at` | string, ISO time. Changes apply in order of `at`, then id |
| `ops` | 1 to 50 ops, run in order; each sees the ones before |
| `note`, `by` | optional. `note` is shown to the user (cut to 120); `by` is ignored |
| `state`, `appliedAt`, `rejectedAt`, `error` | the app's. Never write them |

Ops. Objects hold the fields of sections 5 and 6, cleaned like any body. "No-op": counts as applied, so a retry is safe.

| op | Fields | Effect; no-op when |
|---|---|---|
| `addCard` | `card` (needs `id`) | Appends. `num` kept if free, else `max(seq, highest num)+1`; `seq` follows. The app marks the card `contributed` and ignores `comments` in it: use `addComment`. No-op: id exists |
| `patchCard` | `id`, `set`, `unset` | `set`: `x y title desc w h`. `unset`: `w h`. Missing card rejects |
| `setStatus` | `id`, `status` | `active focus done dropped`. Missing card rejects |
| `editText` | `card`, `field` (`title`/`desc`), `old`, `new`, `all`? | Literal replace. `old` must occur once (`all: true`: every time), else rejected. No-op: `old` absent and `new` is `""` or already there |
| `addTag` | `card`, `tag` (needs `id`) | Appends; a type tag replaces the card's type tag. No-op: tag id on card |
| `removeTag` | `card`, one of `tag` (id) or `label` | No-op: nothing matches |
| `addComment` | `card`, `comment` (`id`, `text`) | Appends a comment by the Contributor and reopens a resolved conversation. The app sets `by` and `at`. Blank text, or over 4,000 characters, rejects. Missing card rejects. No-op: id on card |
| `editComment` | `card`, `id`, `text` | Your own comments only: another's rejects (`not yours`), and so do a missing comment, blank text and over 4,000 characters. No-op: same text |
| `removeCard` | `id` | Its links and frame membership go. No-op: missing |
| `addLink` | `link` (`id`, `a`, `b`) | `dir` defaults to `forward`. `a`, `b` must be different cards, else rejected. No-op: id exists |
| `patchLink` | `id`, `set`, `unset` | `set`: `dir as bs label am bm`. `unset`: `as bs label am bm`. Missing rejects |
| `removeLink` | `id` | No-op: missing |
| `addFrame` | `frame` (needs `id`) | Its `cards` keep existing ids, each leaving other frames. No-op: id exists |
| `patchFrame` | `id`, `set`, `unset` | `set`: `title x y w h status`. `unset`: `status`. Missing rejects |
| `removeFrame` | `id` | Cards stay. No-op: missing |
| `frameCards` | `frame`, `add`?, `remove`? | `add` ids must be cards, else rejected. Missing frame rejects |
| `addLane` | `lane` (needs `id`), `dir`? | `dir` counts only for the first lane. Rejected if the lane would be dropped. No-op: id exists |
| `patchLane` | `id`, `set` (`title at`) | Rejected if the lane would be dropped. Missing rejects |
| `removeLane` | `id` | Sub-lanes go. No-op: missing |
| `renameBoard` | `name` | |

- All or nothing: one bad op (unknown op, wrong field, key not allowed, "rejects" above) rejects the whole change. A board over 200,000 bytes after the change is rejected too.
- Write it with `db_write`: one `set` of a new document at the path, no `ifVersion`, `idempotencyKey` = the change id. Several changes (each its own path) may go in one call.
- Check the outcome with `db_list` of `boards/<boardId>/changes`. `state: "applied"`: done; the app deletes it about 60 s later. `state: "rejected"` with `error: {op, reason}` (`op` is the 0-based index, `-1` the change itself): nothing changed; kept 7 days; fix and send a new change. No `state`: pending, because no editor has the board open (or it is view-only); it applies when the board is opened (a board saved for the first time listens only after it is reopened).
- A locked board (`"lock": true`) rejects every change with `error: {op: -1, reason: "locked"}`, including one that was pending when the user locked it. Check `lock` before sending; if the board is locked, ask the user to switch it to Edit, then send the change again.
- Pending changes are not in `boards/<boardId>` yet.
- The app applies a change on top of the user's unsaved edits, waits while the user holds something it touches (typing in the card, dragging, resizing, tag popover), applies nothing while the user drags anything, and makes it one undo step for the user.

Example: tick a checklist item and add a link.

```json
{ "v": 1, "at": "2026-12-11T17:40:00Z", "note": "Tick Ship it",
  "ops": [
    { "op": "editText", "card": "wk9b3d1e03", "field": "desc", "old": "- [ ] Ship it", "new": "- [x] Ship it" },
    { "op": "addLink", "link": { "id": "lk4m8x2q01", "a": "wk9b3d1e03", "b": "kd02p7c1a4" } }
  ] }
```

## 8. What is dropped or changed silently

| You write | The app does |
|---|---|
| A card, tag, pin, frame or link without a string `id` | Drops it. |
| A link with a missing card (`a` or `b` not a card id) or with `a === b` | Drops it (this also happens when the user deletes a card). |
| Pin ids `am`/`bm` that don't exist on the linked card | Drops `am`/`bm`; the link stays and attaches by side. |
| A second type tag on one card | Drops the second one. |
| A card or frame `status` that is not one of the allowed values | Drops the key (the card or frame is Active). |
| A comment without a string `id`, with blank or non-string `text`, or with an id already on the card | Drops it. |
| `commentsResolved` without comments, or not exactly `true` | Drops it. |
| A card id listed by two frames | Keeps it in the first frame only. |
| A lane with a duplicate id, a blank title or a non-number `at` | Drops it. |
| A sub-lane whose `parent` is missing or forms a loop, or without `side` | Drops it and its own sub-lanes. |
| `laneDir` without lanes, or any value but `"down"` | Drops it, or makes it `"across"`. |
| `lock` that is not exactly `true` | Drops it: the board is unlocked. |
| Unknown keys anywhere | Drops them at the next save. |
| `image` without a non-empty string `asset` | Drops `image`, `marks` and `mseq`. |
| `marks` or `mseq` on a card without a valid `image` | Drops them. |
| A tag colour that isn't `#rrggbb` | Replaces it with `#7d7a75`. |
| A type tag's own colour or label spelling | Replaces them with the canonical ones. |
| Text longer than a limit, in UTF-16 code units (name 80, frame title 80, lane title 80, link label 60, pin note 500, comment 4,000, asset 200) | Cuts it. |
| Numbers out of range (`w`, frame size, pin `x`/`y`, ...) | Clamps them. |
| Non-integers where an integer is expected | Rounds (or floors for `num`, `n`, `seq`, `mseq`). |

Known v1 behaviours that matter for hand-written boards. They are recorded in `docs/bugs.md` and stay as described until one is fixed.

- Duplicate ids are not removed (bug 12). Don't write them.
- Only the first type tag survives (bug 7).
- A card `h` between 0 and 0.5 changes on the second save, and like bug 8 it makes the app re-apply your document on every snapshot (bug 27).
- An image card with a missing or duplicate `num` can make the app re-apply your document on every snapshot (bug 8).
- A board over 256 KiB makes the user's app go view-only (bug 3).
- A frame title being typed can be overwritten by a remote update (bug 5).
- In the localStorage fallback, `{"boards": null}` in `tether-boards-v2` crashes startup (bug 9). Inside Claude this does not apply to `db` documents.
- A tag id containing `"` or `\` breaks the tag popover (bug 36). Pin ids that run together when joined confuse pin highlighting (bug 44).

## 9. Examples

Both examples pass `clean()` unchanged, and loading does not rewrite them. The app's next save can still differ: rendering fits each frame that has cards to those cards and fills in missing link sides. They are formatted here for reading.

### Minimal board

An empty board is valid. This one has two cards and one link, as an agent writes it: every card you add has `"contributed": true`.

```json
{
  "name": "Minimal",
  "createdAt": 1765000000000,
  "cards": [
    {
      "id": "c1",
      "x": 0,
      "y": 0,
      "title": "Launch the site",
      "desc": "",
      "done": false,
      "contributed": true,
      "tags": [],
      "num": 1
    },
    {
      "id": "c2",
      "x": 320,
      "y": 0,
      "title": "Write the copy",
      "desc": "",
      "done": false,
      "contributed": true,
      "tags": [],
      "num": 2
    }
  ],
  "seq": 2,
  "frames": [],
  "links": [{ "id": "l1", "a": "c1", "b": "c2", "dir": "forward" }]
}
```

The smallest possible board is `{"name":"Empty","createdAt":1765000000000,"cards":[],"seq":0,"frames":[],"links":[]}`. The same board locked is `{"name":"Empty","createdAt":1765000000000,"cards":[],"seq":0,"frames":[],"links":[],"lock":true}`.

### Richer board

Type and custom tags, a done card, a Focus card and a Dropped card, a Done frame, sized cards, an image card with a point pin and a box pin, a labelled link attached to a pin, a frame with two members, and `seq` at the highest `num`. The user made `g1` and `i1`; an agent added `a1` and `r1`.

```json
{
  "name": "Pricing page review",
  "createdAt": 1765000100000,
  "cards": [
    {
      "id": "g1",
      "x": 0,
      "y": 0,
      "title": "Ship the new pricing page",
      "desc": "Target: end of the quarter.\nOwner: web team.",
      "done": false,
      "status": "focus",
      "tags": [{ "id": "t1", "prop": "type", "label": "Goal", "color": "#387dc9" }],
      "w": 320,
      "num": 1
    },
    {
      "id": "a1",
      "x": 400,
      "y": -60,
      "title": "Draft three plan names",
      "desc": "Use <b>plain</b> words. (Shown as literal text.)",
      "done": true,
      "contributed": true,
      "tags": [
        { "id": "t2", "prop": "type", "label": "Action", "color": "#50946e" },
        { "id": "t3", "prop": "custom", "label": "copy", "color": "#9a6bb4" }
      ],
      "h": 140,
      "num": 2
    },
    {
      "id": "r1",
      "x": 400,
      "y": 160,
      "title": "Annual toggle confuses people",
      "desc": "See the screenshot.",
      "done": false,
      "status": "dropped",
      "contributed": true,
      "tags": [{ "id": "t4", "prop": "type", "label": "Risk", "color": "#d27b2d" }],
      "num": 3
    },
    {
      "id": "i1",
      "x": 800,
      "y": 0,
      "title": "Current page",
      "desc": "",
      "done": false,
      "tags": [],
      "w": 480,
      "num": 4,
      "image": { "asset": "a1b2c3d4e5", "w": 1200, "h": 800 },
      "marks": [
        { "id": "p1", "n": 1, "x": 0.25, "y": 0.4, "note": "Toggle is hidden here" },
        {
          "id": "p2",
          "n": 2,
          "x": 0.5,
          "y": 0.1,
          "note": "Headline too long",
          "w": 0.4,
          "h": 0.15
        }
      ],
      "mseq": 2
    }
  ],
  "seq": 4,
  "frames": [
    {
      "id": "f1",
      "title": "Copy",
      "x": 380,
      "y": -100,
      "w": 340,
      "h": 360,
      "cards": ["a1", "r1"],
      "status": "done"
    }
  ],
  "links": [
    { "id": "l1", "a": "g1", "b": "a1", "dir": "forward", "as": "right", "bs": "left" },
    {
      "id": "l2",
      "a": "r1",
      "b": "i1",
      "dir": "both",
      "as": "right",
      "bs": "left",
      "label": "see pin 1",
      "bm": "p1"
    }
  ]
}
```

To add a card to this board: `seq` becomes 5, and the new card gets `"num": 5` and `"contributed": true`.

## 10. Export file

**Export all boards** writes one JSON file with every board, and Import reads it. **Export with pictures** writes the same file with only the open board and no `groups` or `crosslinks`, so importing it adds a board of its own under the board's own name. It is not the db format, but each entry in `boards` is the document body plus an `id`.

| Field | Meaning |
|---|---|
| `app` | `"tether-board"`. Import rejects files without it. |
| `format` | `1`. |
| `exportedAt` | ISO 8601 time. |
| `boards` | Array of `{id, name, createdAt, cards, seq, frames, links}`. Import gives each board a new id unless the exported id is free and matches `[A-Za-z0-9_-]{1,64}`, and always sets a new `createdAt`. A name that is already taken gets ` (imported)` added. |
| `groups` | Optional, left out when no board is grouped. The groupings (section 11), oldest first, each with its `id`, and only with sheets that are in `boards`. Import makes a new grouping of each from the boards it imported, under a new id, leaves out sheets that aren't in the file, and never changes an existing grouping. A board an existing grouping already lists stays with that one. A name another grouping has gets ` (imported)` added. An import that stops partway groups nothing. |
| `crosslinks` | Optional, left out when there are none. The links between boards (section 12), oldest first, each with its `id`, and only with both boards in `boards`. Import makes a new link of each under a new id, joined to the boards it imported, and leaves out one whose boards weren't both imported. A link that already joins the same cards with the same direction and label isn't added again. An import that stops partway adds none. |
| `images` | Optional map of asset id to data URL. |

Import refuses files over 96 MiB and files with no boards.

## 10a. Change file

For an agent that can't write to the db: a JSON file the user imports with the same Import button. It changes one existing board after the user has seen a preview.

```json
{ "app": "tether-board", "kind": "changes", "v": 1, "board": "<board id>", "base": "<stamp>",
  "at": "2026-12-29T10:00:00Z", "note": "Close the login work",
  "ops": [{ "op": "setStatus", "id": "wk9b3d1e03", "status": "done" }] }
```

- `ops`: section 7a's, with the same rules, all or nothing; up to 500. `v` and `note` as there; `at` may be left out.
- `board`: the id of the board's document. A sheet is a board of its own. Grouping a board or renaming a sheet doesn't change its id; `renameBoard` changes the board's own name, never a sheet's.
- `base`: optional, copied unchanged from the export the agent worked from. If the board has changed since, the preview says so. Leave it out rather than make one up.
- When it doesn't fit, nothing changes and the user can copy a report for the agent. Fix the op it names and send the whole file again.
- An agent that can write to the db uses the change inbox (7a) instead.

## 10b. Export for an agent

**Export for an agent** writes the open board for an agent that can't write to the db. The agent answers with a change file (10a). Import refuses this file and says to import the answer.

| Field | Meaning |
|---|---|
| `app`, `kind`, `v` | `"tether-board"`, `"for-agent"`, `1`. |
| `exportedAt` | ISO 8601 time. |
| `instructions` | `task`, `rules`, `board` (what the fields mean), `operations` (each of section 7a's ops with an example), and `answer`: the change file to send back, with `board` and `base` filled in and `ops` empty. |
| `board` | `{id, name}`, then `sheet` and `sheetOf` (the sheet's name and its board's) when it is a sheet, then the document body. Image cards keep `image` without the picture. |

The words are in `src/changes/agent-file.ts`. A new or changed op also needs its example there.

## 11. Groupings: boards as sheets

A document at `groups/<id>` (constant `GROUPS_COLLECTION`) groups boards under one name: they are the **sheets** of that board. It holds no cards. Each sheet stays a board of its own at `boards/<id>`, with its own name, lock, card numbers and size limit, so everything above applies to it unchanged. The app shows a grouping as one board with its sheets.

```json
{
  "name": "Auburn",
  "createdAt": 1798460000000,
  "sheets": [
    { "id": "3f9a1c07be", "name": "Visual" },
    { "id": "77b0e2d41a", "name": "Architecture" }
  ]
}
```

| Field | Type | Meaning |
|---|---|---|
| `name` | string, 1–80 | The name of the grouped board. Blank becomes `Untitled board` |
| `createdAt` | number (ms) | When it was grouped. Anything but a finite number counts as 0 |
| `sheets` | array | The sheets, in order |
| `sheets[].id` | string | The id of a document in `boards` |
| `sheets[].name` | string, 1–80 | The sheet's name. The board's own `name` is separate and stays as it is. Blank becomes `Untitled sheet` |

- Reading repairs and never writes: entries without a string id are dropped, and a repeated board keeps its first place. Unknown keys are dropped at the next change.
- A sheet whose board doesn't exist is not shown, but stays stored until the grouping is next changed.
- A board belongs to one grouping. If two list it, the older one (`createdAt`, then id) has it.
- A grouping without sheets is deleted, not stored empty.
- Writes are whole documents and the last writer wins. There is no change inbox for groupings: read the document just before you change it.
- **Change groupings only when the user asks.** To find the sheets that belong with a board, look for its id in `groups`.
- Never delete a board to ungroup it. Delete the `groups` document, or take the entry out.

Schema: `docs/schema/group.schema.json`.

## 12. Links between boards

A document at `crosslinks/<id>` (constant `CROSSLINKS_COLLECTION`) links a card on one board to a card on another. The two boards can be sheets of one board or not related at all. Neither board holds the link or changes with it, so a card on a locked board can be linked to. The app shows such a link as a pin on both cards, and stores, exports and imports it.

```json
{
  "a": { "board": "3f9a1c07be", "card": "c1a2b3", "num": 7, "title": "Bake the rolls" },
  "b": { "board": "77b0e2d41a", "card": "d4e5f6", "num": 3, "title": "Breakfast" },
  "dir": "forward",
  "label": "needed for",
  "createdAt": 1798550000000
}
```

| Field | Type | Meaning |
|---|---|---|
| `a`, `b` | object | The two cards, on two different boards. `a` is the card the link was made from, until someone reverses it |
| `a.board`, `a.card` | string | The id of a document in `boards`, and the id of a card on it. Required |
| `a.num` | integer | The card's number when the link was last changed. Anything but a positive integer counts as 0, unknown |
| `a.title` | string, 0–80 | The card's title when the link was last changed. Cut to 80 |
| `dir` | `"forward"`, `"both"` or `"none"` | `forward` points from `a` to `b`. Anything else counts as `none` |
| `label` | string, 1–60 | Optional. Trimmed and cut; left out when blank |
| `createdAt` | number (ms) | When it was made. Anything but a finite number counts as 0 |

- `num` and `title` are only a memory for when the card is gone. For a card that exists, read them from its board. The app refreshes them each time it writes the link.
- Reading repairs and never writes. A document without two usable ends, or with both on one board, is ignored and stays stored. Unknown keys are dropped at the next change.
- A link whose card, or whole board, was deleted stays. Undoing the deletion makes it whole again. Once both cards are gone, the app deletes the link the next time the user changes any link between boards, but not while undo or redo can still bring a card back.
- Writes are whole documents and the last writer wins. The change inbox and change files don't cover these links: read the document just before you change it.
- **Add, change or delete these links only when the user asks.** To find a card's links to other boards, look for its board and card id in `a` and in `b`.

Schema: `docs/schema/crosslink.schema.json`.
