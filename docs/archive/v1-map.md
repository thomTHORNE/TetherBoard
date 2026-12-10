# v1 map

Source: `reference/v1.html` (3,031 lines, base `5d142f9`). CSS is lines 5–544, body markup 545–663, script 664–3031. The whole script is one IIFE (665–3030); every binding below is a closure binding of that IIFE, so nothing is reachable from `window`.

Line numbers are v1 line numbers. "State" means the IIFE's mutable closure bindings (§1). `state.cards[].x` means a write through an alias (for example `const card = cardById(id); card.x = …`), which mutates `state` without reassigning it.

Contents

1. Closure state and constants
2. Functions: reads, writes, calls, DOM, storage, capabilities
3. Top-level statements that run at load
4. Event listeners
5. Boot sequence
6. Board document shape (`clean()`), storage keys and file formats
7. Ordering and timing v1 relies on

---

## 1. Closure state and constants

### 1.1 Mutable state (`let`, and `const` containers that are mutated)

| Line | Binding | Initial value | Meaning | Reassigned at | Mutated in place at |
|---|---|---|---|---|---|
| 668 | `multi` | `new Set()` | Multi-selection of card ids. Size 1 is collapsed to `selected` by `setMulti` (1346). | 1345, 2060 | `.clear()` 1299, 1346, 1353, 2432, 2876 |
| 682 | `filterTags` | `[]` | Active filter chips, `FilterTag[]` (`{key, prop, label, color}`). | 2545 | `.push` 2541 |
| 682 | `filterKeys` | `new Set()` | `Set` of `tagKey`s derived from `filterTags`; rebuilt only by `renderFilter`. | 2477 | — |
| 685 | `boards` | `new Map()` | Board list, id → `{id, name, createdAt, data, unsaved}`. `data` is the raw document body. | 2994 | `.set` 2674, 2770, 2970; `.delete` 2697, 2772; entry fields 799, 2680, 2682 |
| 686 | `currentId` | `null` | Id of the open board. | 2659, 2700, 2998 | — |
| 687 | `meta` | `{name:'Untitled board', createdAt:0}` | Name and creation time of the open board. | 854, 2660 | `.name` 2680 |
| 688 | `state` | `{cards:[], links:[], frames:[], seq:0}` | The open board's content (shape of `clean()` output, §6). | 853, 2431, 2661 | see per-function Writes (§2) |
| 689 | `view` | `{x:0, y:0, k:1}` | Pan/zoom: screen = world·k + (x, y). | 883, 888, 894, 3020 | `.x/.y/.k` 877–879, 2251–2252, 2812, 2831 |
| 690 | `selected` | `null` | `{type:'card'|'frame'|'link', id}` or `null`. | 856, 1183, 1317, 1336, 1347, 1355, 1571, 1771, 1797, 2061, 2432, 2663 | — |
| 691 | `hoverCard` | `null` | Card id under the pointer. | 940, 941, 1337, 2432, 2663 | — |
| 691 | `hoverLink` | `null` | Link id under the pointer. | 1679, 1680, 1770, 1776, 1797, 2432, 2663 | — |
| 691 | `dragCardId` | `null` | Card being dragged (group drag: the grabbed card). | 2002, 2012, 2027, 2042 | — |
| 691 | `resizingId` | `null` | Card being resized. | 2081, 2093 | — |
| 692 | `connecting` | `null` | `{from, target, side, pin?}` while a link is being dragged. | 2105, 2146 | `.target/.side/.pin` 2117, 2123, 2127, 2132 |
| 693 | `readOnly` | `false` | View-only mode. Only ever set to `true` (830 via 820, 3015). | 830 | — |
| 693 | `loaded` | `false` | First board list received. Only set to `true` (2946). | 2946 | — |
| 693 | `mode` | `'connecting'` | `'connecting'` → `'local'` or `'db'`. | 2957, 2976 | — |
| 694 | `db` | `null` | The `db` capability namespace. Stays set even if `startLocal` runs later. | 2975 | — |
| 694 | `localStore` | `{boards:{}}` | Parsed `tether-boards-v2`, `{boards: {id: body}}`. | 2967 | `.boards[id]=` 797; `delete` 2694 |
| 695 | `lastSavedJson` | `null` | `bodyOf()` string last written or accepted from remote. | 809, 855, 2662 | — |
| 695 | `dirty` | `false` | Local changes not yet written. | 789, 805, 809, 2663, 2690 | — |
| 695 | `writing` | `false` | A `writeBoard` is in flight. | 806, 814 | — |
| 695 | `again` | `false` | A save was requested while writing. | 803, 815 | — |
| 695 | `saveTimer` | `null` | 450 ms save debounce timer. | 791 | `clearTimeout` 790, 825, 2690 |
| 695 | `pendingRemote` | `null` | Remote body deferred until not busy. | 848, 2663, 3007 | — |
| 696 | `editingTag` | `null` | `{cardId, tagId}` while the tag popover is open. | 2345, 2346, 2361, 2381 | — |
| 696 | `boardEdit` | `null` | `{id, kind:'rename'|'delete'}` row being edited in the board panel. | 2593, 2603, 2616, 2619, 2633, 2639, 2679, 2688 | — |
| 697 | `zTop` | `1` | Last z-index handed to a card element. | `++zTop` 1055, 1186, 1320, 1997, 2023, 2077, 2255 | — |
| 698 | `cardEls` | `new Map()` | Card id → `.card` element. | — | `.set` 945; `.delete` 1304, 1339; `.clear` 1295 |
| 698 | `linkEls` | `new Map()` | Link id → `{back, front, base, hit, ea, eb, top, fa, fb, lab, geo}`. | — | `.set` 1681; `.delete` 1664; `.clear` 1296 |
| 699 | `assetsCap` | `null` | `assets` capability or `null`. | 3025 | — |
| 699 | `annotating` | `null` | Card id in annotate mode. | 1052, 1300, 1305 | — |
| 699 | `selPin` | `null` | `{card, pin}` selected pin. | 1052, 1068, 1091, 1100, 1112, 1300, 1305 | — |
| 699 | `pinDrag` | `false` | A pin is being moved/resized/drawn. | 1095, 1111 | — |
| 699 | `hoverPin` | `null` | `{card, pin}` under the pointer. | 1069, 1133, 1300 | — |
| 699 | `lastClient` | `null` | Last pointer position over the viewport (paste target). | 2839 | — |
| 1127 | `hotPinEls` | `[]` | Elements currently marked `.hot`. | 1129, 1131 | — |
| 1243 | `cleanArm` | `null` | "Click again" confirmation timer of Clean up images. | 1262, 1265 | — |
| 1420 | `frameEls` | `new Map()` | Frame id → `.frame` element. | — | `.set` 1450; `.delete` 1456; `.clear` 1297 |
| 1422 | `frameDragId` | `null` | Frame being dragged. | 1583, 1598 | — |
| 1422 | `dropExclude` | `null` | `Set` of card ids being dragged (frame drop in progress ⇔ non-null). | 1473, 1530 | — |
| 1422 | `dropStart` | `null` | `Map` frame id → frame rect at drag start. | 1474, 1530 | — |
| 1422 | `dropTarget` | `null` | Frame id highlighted as drop target. | 1476, 1488, 1530 | — |
| 1422 | `dropPoint` | `null` | Pointer in world coordinates during a drop drag. | 1505, 1530 | — |
| 1423 | `dropHomes` | `null` | `Set` of frame ids that contained a dragged card. | 1475, 1530 | — |
| 1423 | `dropAlt` | `false` | Alt/Option held during a drop drag. | 1476, 1507, 1513, 1530 | — |
| 1423 | `dropClient` | `null` | Pointer in client coordinates (drag tip position). | 1506, 1530 | — |
| 1793 | `labelEdit` | `null` | Link id whose label is being edited. | 1796, 1807 | — |
| 1848 | `tidyUndo` | `null` | `{pos:[{id,x,y}], links:[shallow link copies]}` from the last tidy. | 1944, 1973, 2433 | — |
| 2298 | `popMode` | `'custom'` | Tag popover tab, `'type'` or `'custom'`. | 2300 | — |
| 2392 | `undoStack` | `[]` | Undo snapshots (`snapState()` strings), max `HIST_MAX`. | 2400 | `.push` 2404, 2455; `.shift` 2405; `.pop` 2445 |
| 2392 | `redoStack` | `[]` | Redo snapshots. | 2400, 2406, 2448, 2458 | `.push` 2444; `.pop` 2454 |
| 2392 | `histSnap` | `null` | Snapshot of the last checkpoint. | 2400, 2412, 2424, 2435 | — |
| 2392 | `histTimer` | `null` | 500 ms checkpoint timer. | 2399, 2409, 2418 | — |
| 2392 | `histMuted` | `false` | Suppresses `histTouch` during `histApply`. | 2436 | — |
| 2465 | `filterActive` | `0` | Highlighted row in the filter menu. | 2510, 2537, 2542, 2548, 2551, 2552 | — |
| 2708 | `downloadsCap` | `null` | `downloads` capability or `null`. | 3024 | — |
| 2785 | `pointers` | `new Map()` | Active viewport pointers (pan/pinch). | — | `.set` 2795, 2806; `.delete` 2816 |
| 2786 | `pan` | `null` | `{x, y, vx, vy}` pan origin. | 2797, 2801, 2818 | — |
| 2786 | `pinch` | `null` | `{d, k}` pinch origin. | 2800, 2817 | — |

Expando properties used as hidden state (no binding of their own; listed so nothing is missed):

| Property | Written at | Read at | Meaning |
|---|---|---|---|
| `applyView.t` | 870 | 869 | View-persistence timer (300 ms). |
| `animateCards.running` | 1955, 1967 | never | Dead flag. |
| `linkTools._t` | 1680, 1776 | 1679, 1775 | Hover-out delay (260 ms) of link tools. |
| `toast._t` | 1986 | 1985, 1988 | Toast auto-hide timer (9 s). |
| `el._tagSig` (card element) | 951 | 950 | Tag render cache key: `JSON.stringify(card.tags) + readOnly`. |
| `pins._sig`, `notes._sig` (in card element) | 1017, 1033, 1035 | 1033, 1035 | Pin / note list render cache keys. |
| `g.geo` (link element group) | 1684 | 1740, 1748, 1800 | Last computed link geometry. |
| `img.dataset.asset` | 1020 | 1019 | Asset currently loaded in the card image. |

### 1.2 Constants and DOM handles

| Line | Binding | Value / target |
|---|---|---|
| 667 | `viewport`, `world`, `cardsLayer` | `#viewport`, `#world`, `#cards` |
| 669 | `marquee`, `backSvg`, `frontSvg`, `linkTools`, `endA`, `endB` | `#marquee`, `#links-back`, `#links-front`, `#link-tools`, `#end-a`, `#end-b` |
| 670 | `statusEl`, `emptyEl`, `app` | `#status`, `#empty`, `#app` |
| 671 | `pop`, `popLabel`, `popSwatches` | `#tag-pop`, `#tag-label`, `#tag-swatches` |
| 672 | `boardBtn`, `boardPanel`, `boardList` | `#board-btn`, `#board-panel`, `#board-list` |
| 673 | `NS` | `'http://www.w3.org/2000/svg'` |
| 674 | `LOCAL_KEY`, `OLD_LOCAL_KEY`, `VIEW_KEY`, `LAST_KEY` | `'tether-boards-v2'`, `'tether-board-v1'`, `'tether-view-v2-'`, `'tether-last-board'` |
| 675 | `PALETTE` | `['#7d7a75', '#9f765a', '#d27b2d', '#cb9434', '#50946e', '#387dc9', '#9a6bb4', '#c14c8a', '#cf5148']` |
| 676 | `CARD_W`, `MIN_W`, `MAX_W`, `IMG_MAX_W`, `IMG_W`, `IMG_KEY` | `264`, `200`, `720`, `1400`, `480`, `'tether-img-'` |
| 677 | `ICON_FRAME_DEL` | SVG markup (trash icon) |
| 678 | `TYPES` | `[['Goal','#387dc9'], ['Action','#50946e'], ['Open question','#cf5148'], ['Decision','#9a6bb4'], ['Assumption','#cb9434'], ['Risk','#d27b2d'], ['Context','#7d7a75'], ['Branch','#c14c8a']]` |
| 982 | `PIN_DEL` | SVG markup (×) |
| 1386 | `SIDES` | `['top', 'right', 'bottom', 'left']` |
| 1420 | `framesLayer` | `#frames` |
| 1421 | `FRAME_PAD`, `FRAME_TOP`, `FRAME_W`, `FRAME_H` | `20`, `20`, `320`, `180` |
| 1424 | `ALT_KEY` | `'Option'` if `navigator.platform` matches `/Mac|iPhone|iPad/`, else `'Alt'` (evaluated at load) |
| 1425 | `dragTip` | `#drag-tip` |
| 1700 | `STYLE_ICON` | `{forward, both, none}` → SVG path data |
| 1701 | `STYLE_NAME` | `{forward:'One-way arrow', both:'Two-way arrow', none:'No arrow'}` |
| 1792 | `labelsLayer`, `labelInput` | `#link-labels`, `#link-label-input` |
| 1980 | `toast` | `#toast` |
| 2286 | `customWrap` | `label.swatch.custom` created at load (2286–2289) |
| 2290 | `customInput` | `input#tag-color-custom` inside `customWrap` |
| 2291 | `propSeg`, `typeList`, `customFields` | `#tag-prop`, `#type-list`, `#custom-fields` |
| 2390 | `HIST_MAX` | `100` |
| 2391 | `undoBtn`, `redoBtn` | `#undo`, `#redo` |
| 2464 | `filterBox`, `filterInput`, `filterMenu`, `filterChips`, `filterCount` | `#tag-filter`, `#filter-input`, `#filter-menu`, `#filter-chips`, `#filter-count` |
| 2568 | `ICON_EDIT` | SVG markup (pencil) |
| 2569 | `ICON_DEL` | SVG markup (trash) |
| 2709 | `ioMsg` | `#io-msg` |

---

## 2. Functions

Columns: **Reads** = closure state and constants read (directly or, where marked "via", through a callee that is listed under Calls). **Writes** = closure state written, including alias writes into `state`. **Calls** = closure functions called (callbacks and timers included). **DOM** = ids, selectors, classes and DOM APIs touched. **Storage / cap.** = `localStorage` keys and capability calls.

Every helper that reads only its arguments is marked **pure**.

### 2.1 Helpers and schema (666–777)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 666 | `$(s)` | — | — | — | `document.querySelector(s)` | — |
| 679 | `typeOf(label)` → `{name, color} \| null` | `TYPES` | — | — | — | — (**pure**; case-insensitive, trims) |
| 680 | `cardType(card)` → type tag or `undefined` | — | — | — | — | — (**pure**; first tag with `prop==='type'`) |
| 681 | `tagKey(t)` → `prop + ':' + label.trim().toLowerCase()` | — | — | — | — | — (**pure**; throws if `label` is not a string) |
| 683 | `matchesFilter(card)` | `filterKeys` | — | `tagKey` | — | — (false when `filterKeys` is empty) |
| 701 | `uid()` | — | — | — | — | `crypto.randomUUID` (10 hex chars, dashes removed) or `Math.random` base-36 |
| 702 | `cardById(id)` | `state.cards` | — | — | — | — |
| 703 | `lsGet(k)` | — | — | — | — | `localStorage.getItem`, errors → `null` |
| 704 | `lsSet(k, v)` | — | — | — | — | `localStorage.setItem`, errors swallowed |
| 705 | `sleep(ms)` | — | — | `setTimeout` | — | — |
| 706 | `nameOf(d)` | — | — | — | — | — (**pure**; `String(d.name).trim() \|\| 'Untitled board'`, sliced to 80) |
| 709 | `clean(src)` → board | `PALETTE`, `MIN_W`, `MAX_W`, `IMG_MAX_W` | — (never mutates `src`) | `typeOf` | — | — (**pure**; rules in §6) |
| 774 | `bodyOf(name, createdAt, s)` → JSON string | — | — | `clean` | — | — (**pure**; `{name, createdAt: +createdAt \|\| 0, ...clean(s)}`) |
| 775 | `currentBody()` | `meta.name`, `meta.createdAt`, `state` | — | `bodyOf` | — | — |
| 776 | `remoteBody(d)` | — | — | `nameOf`, `bodyOf` | — | — (**pure**) |
| 777 | `sortedBoards()` | `boards` | — | — | — | — (by `createdAt` asc, then `name.localeCompare`) |

### 2.2 Status, save and remote apply (780–860)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 780 | `setStatus(kind, text)` | — | — | — | `#status` `data-kind`, text | — |
| 781 | `savedStatus()` | `readOnly`, `mode` | — | `setStatus` | via `setStatus` | — (does nothing in `'connecting'` mode) |
| 786 | `scheduleSave()` | `readOnly`, `currentId`, `mode` | `dirty = true`, `saveTimer` | `histTouch`, `flush` (after 450 ms), `setStatus('saving','Saving…')` unless `mode==='connecting'` | via `setStatus` | — |
| 794 | `writeBoard(id, json)` async | `mode`, `db`, `localStore`, `boards` | `localStore.boards[id]` (local), `boards.get(id).data/.name/.unsaved` | `lsSet`, `nameOf` | — | local: `tether-boards-v2` ← whole `localStore`; db: `db.collection('boards').doc(id).set(body)` |
| 801 | `flush()` async | `mode`, `readOnly`, `currentId`, `writing`, `lastSavedJson`, `dirty`, `again` | `again`, `dirty`, `writing`, `lastSavedJson` | `currentBody`, `savedStatus`, `maybeApplyPending`, `writeBoard`, `renderBoardUI`, `handleWriteError` (retry → `flush` if `dirty`), `flush` (when `again`) | via callees | via `writeBoard` |
| 818 | `handleWriteError(err, retry)` | — | — | `setReadOnly(true)` for `invalid_argument`/`revoked`/`not_granted`; `setStatus('error','Board is too large to save')` for `quota_exceeded`; else `setStatus('error','Not saved, retrying')` and `retry` after 1500 + rand·1500 ms | via callees | — |
| 824 | `flushNow()` async | `dirty`, `readOnly`, `writing` | clears `saveTimer` | `flush`, `sleep(40)` loop while `writing` | — | — |
| 829 | `setReadOnly(on)` | `loaded`, `annotating` | `readOnly` | `setAnnotating(null)` (if on and annotating), `syncHistUI`, `closeTagPop(true)`, `setStatus('warn','View only')`, `renderBoardUI` (last three only if on) | `#app.readonly`; `disabled` on `#new-card`, `#tidy`, `#add-frame`, `#add-image`; `hidden` on `#clean-images`, `#empty-new`, `#board-new`; `#cards textarea.readOnly`; `#cards .check.disabled` | — |
| 845 | `interacting()` | `dragCardId`, `frameDragId`, `resizingId`, `pinDrag`, `connecting`, `editingTag` | — | — | `document.activeElement` inside `#cards`, or `id === 'link-label-input'` | — |
| 846 | `maybeApplyPending()` | `pendingRemote`, `dirty`, `writing` | `pendingRemote = null` | `interacting`, `applyRemote` | — | — |
| 851 | `applyRemote(data)` | `selected`, `state.links` | `state = clean(data)`, `meta`, `lastSavedJson = currentBody()`, `selected = null` if its target is gone | `histCheckpoint`, `clean`, `nameOf`, `currentBody`, `cardById`, `frameById`, `syncAll`, `histRemote`, `renderBoardUI` | via callees | — |

### 2.3 View (863–896)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 863 | `applyView()` | `view`, `currentId` | `applyView.t` | `lsSet` (after 300 ms, captured id) | `#world` transform; `#viewport` `backgroundSize` (24·k px) and `backgroundPosition`; `#zoom-level` text (`round(k·100)%`) | `tether-view-v2-<id>` ← `JSON.stringify(view)` |
| 872 | `toWorld(cx, cy)` | `view` | — | — | `#viewport.getBoundingClientRect()` | — |
| 873 | `zoomAt(cx, cy, factor)` | `view` | `view.x`, `view.y`, `view.k` (k clamped to [0.2, 2.5]) | `applyView` | `#viewport` rect | — |
| 882 | `fitAll(maxK = 1.1)` | `state.cards`, `CARD_W` | `view = {k, x, y}` (new object; empty board: `{x: W/2-132, y: H/2-60, k: 1}`) | `rectOf`, `applyView` | `#viewport.clientWidth/Height` | — (pad 90, extra −40 height, +20 y) |
| 891 | `restoreView()` | `currentId` | `view = saved` if valid | `lsGet`, `applyView`, or `requestAnimationFrame(() => fitAll(1))` | — | reads `tether-view-v2-<currentId>` |

### 2.4 Cards: elements and rendering (899–980, 1273–1359)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 899 | `autosize(t)` | — | — | — | textarea `style.height`; `getComputedStyle().lineHeight`; toggles `.card.clamped` when a `.desc` exceeds 3 lines; no-op if `offsetParent === null` | — |
| 907 | `toggleDesc(el, open)` | — | — | `renderLinks` | `.desc-open`; `.desc-more` `aria-expanded`, span text | — |
| 914 | `createCardEl(card)` | `readOnly` | `cardEls.set`; listeners write `hoverCard` | listeners → `refreshHighlights` | creates `div.card.enter` in `#cards` with `#title-<id>`, `#desc-<id>`, `.grip`, `.card-num`, `.type-row`, `.check`, `.title`, `.card-out`, `.card-del`, `.img-box` (`img`, `.img-msg`, `.pins`, `.annot-btn`, `.annot-hint`), `.desc`, `.desc-more`, `.pin-notes`, `.notes-more`, `.tags`, `.resize`, four `.anchor[data-side]` | — |
| 948 | `renderTags(el, card)` | `readOnly`, `el._tagSig` | `el._tagSig` | `cardType` | `.tags`, `.type-row` rebuilt: `button.tag` / `button.tag.type-tag` with `data-tag`, `--tc`, `.tag-dot` (Branch only), `.tag-label`; `.tag-add` unless read-only; card classes `branch`, `typed`, `--type-c` | — |
| 977 | `sizeCardEl(el, card)` | `CARD_W` | — | — | `style.width = (card.w \|\| 264)px`, `style.minHeight = card.h px or ''` | — |
| 1273 | `updateCardEl(card)` | `cardEls`, `selected`, `multi`, `filterKeys` (via `matchesFilter`), `readOnly`, `annotating`, `selPin` (via callees) | creates element if missing | `createCardEl`, `sizeCardEl`, `autosize` ×2, `renderTags`, `renderImage`, `matchesFilter` | `--pos` and `transform: translate(x, y)`; `.title`/`.desc` value unless focused; classes `done`, `selected`, `multi`, `match`; `.card-num` text `#n` + `aria-label`; `.check` `aria-checked` | — |
| 1294 | `clearCanvas()` | — | `cardEls`, `linkEls`, `frameEls` cleared (elements removed); `multi.clear()`; `annotating = selPin = hoverPin = null` | — | removes `.show` from `#link-tools`, `#end-a`, `#end-b` | — |
| 1302 | `syncAll()` | `state.cards`, `loaded`, `meta.name`, `annotating` | `cardEls.delete` for removed cards; `annotating = selPin = null` if the annotated card is gone | `cardById`, `updateCardEl` (each card), `renderLinks`, `renderFilter` | `#empty` hidden unless loaded and empty; `#empty-title` text | — |
| 1312 | `addCard(x, y)` | `readOnly`, `loaded`, `state.seq`, `state.cards` | `state.seq`, `state.cards.push`, `selected = {card}`, `zTop` | `uid`, `syncAll`, `scheduleSave`; rAF focus `.title` | new card `style.zIndex` | — |
| 1324 | `addCardAtCenter()` | `state.cards.length`, `CARD_W` | — | `toWorld`, `addCard` (offset `(n % 6)·18`) | `#viewport` rect | — |
| 1330 | `deleteCard(id)` | `readOnly`, `cardEls`, `selected`, `hoverCard`, `editingTag` | `state.cards`, `state.links`, `state.frames[].cards`, `selected = null`, `hoverCard = null`, `cardEls.delete` | `closeTagPop(true)`, `syncAll`, `scheduleSave` | `.leaving` then removed after 150 ms | — |
| 1343 | `paintMulti()` | `multi`, `cardEls` | — | — | `.multi` on cards | — |
| 1344 | `setMulti(ids)` | — | `multi = new Set(ids)`; size 1 → `multi.clear()`; else `selected = null` | `paintMulti`, `setSelected` (size 1), `refreshHighlights` | removes `.selected` from cards | — |
| 1352 | `setSelected(sel)` | `multi`, `annotating`, `cardEls`, `frameEls` | `multi.clear()`, `selected = sel` | `paintMulti`, `setAnnotating(null)` if annotating another card, `refreshHighlights` | `.selected` on cards and frames | — |

### 2.5 Images and pins (982–1271)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 983 | `clamp(v, a, b)` | — | — | — | — | — (**pure**) |
| 984 | `cssId(v)` | — | — | — | `CSS.escape` or quote/backslash escaping | — |
| 985 | `assetUrl(asset)` | `IMG_KEY` | — | `lsGet` | — | `local:<k>` → `tether-img-<k>` data URL; else `'/_blob/' + encodeURIComponent(asset)` |
| 990 | `pinOf(cardId, pinId)` → pin or `null` | `state.cards` (via `cardById`) | — | `cardById` | — | — |
| 991 | `pinEl(m)` | — | — | `placePinEl` | creates `div.pin.box|.pt[data-pin]`, `.pin-n`, `.pin-rs` (box) | — |
| 999 | `placePinEl(p, m)` | — | — | — | `left/top/width/height` in % | — |
| 1003 | `noteEl(m)` | `readOnly`, `PIN_DEL` | — | — | creates `li.pn[data-pin]` with `.pn-n`, `textarea.pn-text`, `.pn-del` | — |
| 1012 | `renderImage(el, card)` | `annotating`, `readOnly`, `pins._sig`, `notes._sig`, `img.dataset.asset` | the `_sig` caches, `img.dataset.asset` | `assetUrl`, `pinEl`, `noteEl`, `autosize`, `paintPins`; `img.onload` → `renderLinks` | `.img-box` hidden/`aspect-ratio`/`.broken`; classes `has-image`, `annotating`, `many-notes` (>3 marks), reads `notes-open`; `.annot-btn` text; `.pins` and `.pin-notes` rebuilt when signature changes; `.pn.extra` for index ≥ 3; `.notes-more span` text | `img.src` = `assetUrl(...)` (may fetch `/_blob/<id>`) |
| 1047 | `paintPins(el, card)` | `selPin` | — | — | `.pin.sel` | — |
| 1050 | `setAnnotating(id)` | `annotating`, `selected`, `cardEls` | `annotating = id`, `selPin = null`, `zTop` | `cardById`, `renderImage` (previous and new), `setSelected` (if not already selected) | card `style.zIndex` | — |
| 1057 | `newPin(card, x, y)` → pin | `card.marks`, `card.mseq` | `card.mseq = max(mseq, …marks.n) + 1`, `card.marks.push(pin)` (alias write into `state`) | `uid`, `clamp` | — | — |
| 1064 | `deletePin(cardId, pinId)` | `readOnly`, `state.links`, `selPin`, `hoverPin` | `state.cards[].marks`, `delete state.links[].am/.bm` pointing at the pin, `selPin`, `hoverPin` | `cardById`, `updateCardEl`, `renderLinks`, `scheduleSave` | — | — |
| 1072 | `focusNote(el, pinId)` | — | — | `cssId`, `cardById`, `renderImage`; rAF → focus + `renderLinks` | adds `.notes-open` if the note is `.extra` | — |
| 1077 | `flashPin(card, pin)` | `cardEls` | — | `cssId` | `.pin.flash` for 1.5 s | — |
| 1083 | `startAnnotate(e, id, el, pinT)` | `cardEls` (via callees) | `selPin`, `pinDrag`; pin `x/y/w/h` (alias writes into `state.cards[].marks[]`); via `newPin` | `cardById`, `pinOf`, `paintPins`, `clamp`, `newPin`, `renderImage`, `cssId`, `placePinEl`, `renderLinks`, `updateCardEl`, `scheduleSave`, `focusNote`, `maybeApplyPending` | `.img-box` pointer capture; per-gesture `pointermove/up/cancel` | — (4 px threshold; values rounded to 1e-4; box min 0.02) |
| 1123 | `startPinConnect(e, cardId, pinT)` | — | — | `dragLine` → `addLink(cardId, target, null, side, pid, tpin)` | — | — |
| 1128 | `setHotPin(cardEl, pinId)` | `hoverPin`, `hotPinEls` | `hotPinEls`, `hoverPin` | `cssId`, `refreshHighlights` (only if changed) | `.hot` on `[data-pin]` elements | — |
| 1138 | `blobToDataUrl(b)` async | — | — | — | — | — (base64 in 32 KiB chunks; type defaults to `image/png`) |
| 1144 | `dataUrlToBlob(d)` | — | — | — | — | — |
| 1150 | `prepareImage(file)` async → `{blob, w, h}` | `mode` | — | — | `createImageBitmap`, `<canvas>`, `toBlob('image/webp', 0.8 local / 0.88 db)` | — (max width 1600 local / 2400 db; original kept if no scale, size ≤ 400 KB local / 1.5 MB db, and png/jpeg/webp/gif) |
| 1163 | `storeImage(blob)` async → asset id | `mode`, `assetsCap`, `IMG_KEY` | — | `uid`, `blobToDataUrl` | — | db: `assetsCap.upload(blob)` → `r.id` (throws `{code:'no_assets'}` if no cap); local: `localStorage.setItem('tether-img-<uid>')` → `'local:<uid>'`, throws `{code:'local_full'}` |
| 1174 | `localImageBytes()` | `IMG_KEY` | — | — | — | sums lengths of `tether-img-*` values |
| 1179 | `addImageCard(asset, w, h, x, y)` | `state.seq`, `state.cards`, `IMG_W`, `cardEls` | `state.seq`, `state.cards.push` (with `w: 480`, `image`, `marks: []`, `mseq: 0`), `selected`, `zTop` | `uid`, `syncAll`, `scheduleSave`; rAF focus `.title` | — | — |
| 1191 | `addImageFiles(files, at)` async | `readOnly`, `loaded`, `mode`, `assetsCap`, `IMG_W` | via `addImageCard` | `showToast`, `toWorld`, `prepareImage`, `storeImage`, `addImageCard`, `hideToast`, `localImageBytes` | `#viewport` rect | via `storeImage`; warns when local images > 3e6 chars |
| 1217 | `collectImages(list)` async → `{images, missing}` | `IMG_KEY` | — | `lsGet`, `assetUrl`, `blobToDataUrl` | — | reads `tether-img-*`; `fetch('/_blob/<id>')` |
| 1229 | `importImages(images)` async → `Map<oldId, newId>` | `mode`, `IMG_KEY` | — | `assetUrl`, `lsGet`, `storeImage`, `dataUrlToBlob` | — | db: `fetch(url, {method:'HEAD'})` skip if present; local: skip if `tether-img-<k>` exists |
| 1244 | `cleanImages(btn)` async | `readOnly`, `boards[].data`, `undoStack`, `redoStack`, `mode`, `assetsCap`, `cleanArm`, `IMG_KEY` | `cleanArm` | `currentBody`, `ioNote`, `plural` | `btn.textContent` (arming text, reset after 5 s) | db: `assetsCap.list()`, `assetsCap.delete(id)`; local: scans keys, `localStorage.removeItem` |

### 2.6 Geometry (1362–1417)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 1362 | `rectOf(id)` → `{x, y, w, h}` | `state.cards` (via `cardById`), `cardEls`, `CARD_W` | — | `cardById` | `offsetWidth/offsetHeight`; without an element: `w = c.w \|\| 264`, `h = 90` | — (throws if the card is missing) |
| 1366 | `facing(r, tx, ty)` → side | — | — | — | — | — (**pure**; ±40 px bias) |
| 1371 | `sidePoint(r, side)` → `{x, y, nx, ny}` | — | — | — | — | — (**pure**; unknown side → bottom) |
| 1377 | `curve(pa, pb, nb)` → `{d, mid}` | — | — | — | — | — (**pure**; offset `clamp(dist·0.42, 28, 140)`) |
| 1387 | `nearestSide(r, px, py)` | `SIDES` | — | `sidePoint` | — | — (**pure**; ties keep the earlier side, default `'right'`) |
| 1392 | `ensureSides(l)` | `state` (via `rectOf`) | `l.as`, `l.bs` if missing (alias write into `state.links[]`) | `rectOf`, `facing` | via `rectOf` | — |
| 1398 | `pinRect(cardId, pinId)` → rect + `box` or `null` | `state.cards`, `cardEls` | — | `cardById`, `pinOf` | `.img-box` `offsetLeft/Top/Width/Height` | — |
| 1405 | `pinAnchor(r, tx, ty)` | — | — | `facing`, `sidePoint` | — | — (**pure**; point pins: 12 px toward target) |
| 1410 | `linkGeom(l)` → `{pa, pb, d, mid}` | `state`, `cardEls` (via callees) | via `ensureSides` | `ensureSides`, `pinRect`, `sidePoint`, `rectOf`, `pinAnchor`, `curve` | via callees | — |

### 2.7 Frames (1420–1637)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 1426 | `frameById(id)` | `state.frames` | — | — | — | — |
| 1427 | `frameOfCard(cid)` | `state.frames` | — | — | — | — (first frame listing the card) |
| 1428 | `frameRect(fr, exclude)` | `state.cards`, `cardEls` (via `rectOf`), `dropStart` (only when `exclude` is given), `FRAME_PAD`, `FRAME_TOP` | — | `cardById`, `rectOf` | via `rectOf` | — (no member cards → `dropStart.get(fr.id)` or `{fr.x, fr.y, fr.w, fr.h}`) |
| 1435 | `frameAt(px, py, exclude)` | `state.frames` | — | `frameRect` | — | — (smallest frame by area containing the point) |
| 1443 | `createFrameEl(fr)` | `readOnly`, `ICON_FRAME_DEL` | `frameEls.set` | — | creates `div.frame[data-id]` > `.frame-head` > `input.frame-title`, `button.frame-del` in `#frames` | — |
| 1453 | `sizeTitle(input)` | — | — | — | `input.size` = clamp(len+1, 6, 60) | — |
| 1454 | `renderFrames()` | `state.frames`, `dropExclude`, `dropAlt`, `dropHomes`, `frameDragId`, `selected`, `dropTarget`, `frameEls`, `cardEls` | `frameEls.delete`; **`state.frames[].x/.y/.w/.h` = `frameRect(fr)` when no drop and no frame drag** | `createFrameEl`, `frameRect`, `sizeTitle` | `.frame` transform/size; `.frame-title` value unless focused; `.selected`, `.drop`; `.card.in-frame` | — |
| 1472 | `beginFrameDrop(ids)` | `state.frames` | `dropExclude`, `dropStart`, `dropHomes`, `dropTarget = null`, `dropAlt = false` | `frameRect` | — | — |
| 1478 | `dropDestination()` | `dropPoint`, `dropExclude`, `dropHomes` | — | `frameAt` | — | — (a frame that is not a home frame) |
| 1482 | `tipLine(...parts)` | — | — | — | `#drag-tip` children (text and `kbd`) | — |
| 1486 | `paintFrameDrop()` | `dropAlt`, `dropExclude`, `dropHomes`, `dropStart`, `dropPoint`, `dropClient`, `cardEls`, `ALT_KEY` | `dropTarget` | `dropDestination`, `frameOfCard`, `tipLine`, `renderFrames` | `.card.leaving`; `#drag-tip` hidden/transform | — |
| 1503 | `trackFrameDrop(ev)` | `dropExclude` | `dropPoint`, `dropClient`, `dropAlt = ev.altKey` | `toWorld`, `paintFrameDrop` | — | — |
| 1510 | `onDropKey(e)` | `dropExclude`, `dropPoint` | `dropAlt` (keydown → true, keyup → false) | `paintFrameDrop` | `preventDefault` on Alt | — |
| 1518 | `endFrameDrop()` | `dropExclude` (+ via `dropDestination`) | `state.frames[].cards` (move into destination, or remove from home when Alt); resets all seven `drop*` | `dropDestination`, `frameOfCard`, `renderFrames` | removes `.leaving`; `#drag-tip` hidden | — |
| 1534 | `takeOutOfFrame(ids)` | `state.frames`, `state.cards` | `state.frames[].cards`; card `x` via `animateCards` (placed 40 px right of the frame if overlapping) | `frameOfCard`, `frameRect`, `rectOf`, `renderFrames`, `animateCards` → `renderLinks` + `scheduleSave`, `showToast`, `cardById` | — | — |
| 1552 | `addFrame()` | `readOnly`, `loaded`, `multi`, `selected`, `FRAME_W`, `FRAME_H` | `state.frames[].cards` (selected ids removed from other frames), `state.frames.push` | `uid`, `toWorld` (empty frame centred), `renderFrames`, `setSelected`, `scheduleSave`; rAF focus `.frame-title` | `#viewport` rect | — |
| 1568 | `deleteFrame(id)` | `readOnly`, `selected` | `state.frames`, `selected = null` | `renderFrames`, `scheduleSave` | — | — (cards are kept) |
| 1575 | `startFrameDrag(e, fr, el)` | `view.k`, `cardEls` | `frameDragId`, `fr.x/.y` and member cards' `x/y` (alias writes) | `cardById`, `renderLinks`, `renderFrames`, `scheduleSave`, `maybeApplyPending` | `.frame.dragging`; card `transform`/`--pos`; pointer capture | — (3 px threshold) |

### 2.8 Links (1640–1845)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 1640 | `svgEl(tag, cls, parent)` | `NS` | — | — | `createElementNS`, appends | — |
| 1641 | `makeMarker(svg, id, cls)` | `NS` | — | — | creates `<defs><marker id=…><path class=…>` | — |
| 1653 | `setAttr(el, name, val)` | — | — | — | set or remove attribute | — |
| 1654 | `linkHighlighted(l)` | `selected`, `hoverLink`, `hoverPin`, `hoverCard`, `multi`, `dragCardId`, `resizingId`, `connecting` | — | — | — | — |
| 1662 | `renderLinks()` | `state.links`, `linkEls` | `linkEls` (create/delete); `g.geo`; listeners write `hoverLink`, `linkTools._t`; via `linkGeom` → `state.links[].as/.bs`; via `renderFrames` → `state.frames[]` geometry | `svgEl`, `linkGeom`, `setAttr`, `renderFrames`, `refreshHighlights` | `g.lb` in `#links-back` (`.link-base`, `.link-hit[data-link]`, 2× `.end-base`), `g.lf` in `#links-front` (`.link-front`, 2× `.end-front`), `span.link-label[data-link]` in `#link-labels`; `marker-start/end` `url(#tb-arrow-base|front)`; end circles `r` 0 when an arrow is drawn there | — |
| 1702 | `chainFocus()` → card id or `null` | `hoverLink`, `hoverPin`, `multi`, `connecting`, `dragCardId`, `resizingId`, `hoverCard`, `selected` | — | — | — | — |
| 1706 | `lineageLinks(start)` → `Set` of link ids | `state.links` | — | — | — | — (BFS forward and backward; `both`/`none` links walk either way) |
| 1726 | `refreshHighlights()` | `state.links`, `linkEls`, `readOnly`, `connecting`, `dragCardId`, `resizingId`, `hoverLink`, `selected`, `STYLE_ICON`, `STYLE_NAME` | — | `chainFocus`, `lineageLinks`, `linkHighlighted` | `.on`/`.far` on link parts and labels; `#link-tools` position, `data-link`, `.show`; `#lt-style-icon` `d`; `[data-act="style"]` title; `#end-a`/`#end-b` position and `.show` | — |
| 1754 | `sameEnds(l, a, b, am, bm)` | — | — | — | — | — (**pure**; same pair and pins in either direction) |
| 1756 | `addLink(a, b, as, bs, am, bm)` | `state.links` | `state.links.push({id, a, b, dir:'forward', as?, bs?, am?, bm?})` | `sameEnds`, `uid`, `renderLinks`, `scheduleSave` | — | — (no `readOnly` check; refuses self-links and duplicates) |
| 1767 | `deleteLink(id)` | `readOnly`, `hoverLink`, `selected` | `state.links`, `hoverLink = null`, `selected = null` | `renderLinks`, `scheduleSave` | — | — |
| 1794 | `editLinkLabel(id)` | `state.links`, `linkEls`, `readOnly` | `labelEdit = id`, `hoverLink = null`, `selected = {link}` (direct, not via `setSelected`) | `refreshHighlights` | hides `#link-tools`; shows/positions/focuses `#link-label-input` | — |
| 1804 | `endLabelEdit(commit)` | `labelEdit`, `state.links` | `labelEdit = null`; `state.links[].label` set (trimmed, ≤ 60) or deleted | `renderLinks`, `scheduleSave` (commit only), `maybeApplyPending` | hides `#link-label-input` | — |

### 2.9 Tidy and toast (1848–1990)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 1849 | `tidyBoard()` | `readOnly`, `loaded`, `state.cards` (≥ 2), `state.links` | `state.links[].as/.bs` (immediately); `tidyUndo`; card `x/y` via `animateCards` | `closeTagPop(true)`, `rectOf` (dims), `cardById`, `animateCards` → `scheduleSave`, `fitAll(1)`, `showToast('Arranged N cards.', true)`, `plural` | via `rectOf` | — (constants `GX=110`, `GY=40`, `GC=120` local to the function) |
| 1951 | `animateCards(target, done)` | `state.cards`, `cardEls` | `state.cards[].x/.y` (rounded each frame; exact target at t = 1); `animateCards.running` | `renderLinks` each frame, `done` at end | card `transform`/`--pos`; `matchMedia('(prefers-reduced-motion: reduce)')` → 0 ms, else 380 ms cubic ease-out via rAF | — |
| 1971 | `undoTidy()` | `tidyUndo`, `readOnly`, `state.links` | `tidyUndo = null`; `state.links = snapshot links still present`; card `x/y` via `animateCards` | `cardById`, `hideToast`, `animateCards` → `renderLinks`, `scheduleSave` | — | — |
| 1981 | `showToast(text, withUndo)` | — | `toast._t` | `hideToast` after 9 s | `#toast-text`, `#toast-undo` hidden, `#toast` hidden | — |
| 1988 | `hideToast()` | — | clears `toast._t` | — | `#toast` hidden | — |

### 2.10 Card drag, marquee, resize, connect (1993–2160)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 1993 | `startCardDrag(e, id, el)` | `view.k` | `zTop`, `dragCardId` (set on first move, cleared on up), card `x/y` (alias) | `cardById`, `beginFrameDrop`, `trackFrameDrop`, `renderLinks`, `endFrameDrop`, `refreshHighlights`, `scheduleSave`, `maybeApplyPending` | `.dragging`; transform/`--pos`; pointer capture | — (3 px threshold) |
| 2017 | `startGroupDrag(e, ids, el, collapseOnClick)` | `view.k`, `cardEls` | `zTop` (each card), `dragCardId = el.dataset.id`, cards' `x/y` (alias) | `cardById`, `beginFrameDrop`, `trackFrameDrop`, `renderLinks`, `endFrameDrop`, `refreshHighlights`, `scheduleSave`, `setSelected` (click without move and `collapseOnClick`), `maybeApplyPending` | `.dragging`; transforms; pointer capture | — |
| 2048 | `startMarquee(e)` | `multi`, `selected`, `state.cards` | `multi` (base ∪ hits), `selected = null` | `toWorld`, `rectOf`, `paintMulti`, `refreshHighlights`, `setMulti` (on up, if size 1) | `#marquee` position/size/hidden; removes `.selected`; `#viewport` pointer capture | — |
| 2072 | `startResize(e, id, el, handle)` | `view.k`, `MIN_W`, `MAX_W`, `IMG_MAX_W` | `zTop`, `resizingId`, `card.w` (clamped [200, 720] or [200, 1400] for images), `card.h` (≥ 60; on up raised to `offsetHeight` if content grew) | `cardById`, `sizeCardEl`, `autosize`, `renderLinks`, `refreshHighlights`, `scheduleSave`, `maybeApplyPending` | `.card.resizing`, `body.resizing`; pointer capture on handle | — (2 px threshold) |
| 2101 | `dragLine(e, capEl, fromId, fromSide, onDrop, fromPin)` | `cardEls`, `connecting` | `connecting = {from, target, side, pin}` then `null` | `svgEl`, `toWorld`, `rectOf`, `pinRect`, `pinAnchor`, `sidePoint`, `facing`, `nearestSide`, `curve`, `refreshHighlights`, `onDrop(target, side, tpin)`, `maybeApplyPending` | `path.link-temp` + `circle.temp-dot` in `#links-front`; `body.connecting`; `document.elementFromPoint`; `.card.drop-target`; `.anchor.hot`; window `keydown` (capture) for Escape | — |
| 2157 | `startConnect(e, fromId, anchorEl)` | — | — | `dragLine` → `addLink(fromId, target, side, targetSide, null, tpin)` | `anchorEl.dataset.side` | — |

### 2.11 Card helpers used by listeners (2234–2256)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 2234 | `copyRef(card, pin)` | `card.num`, `pin.n` | — | `showToast` | temporary `textarea` + `document.execCommand('copy')`; fallback `navigator.clipboard.writeText` with 800 ms "blocked" timeout | — |
| 2248 | `goToCard(card)` | `cardEls`, `view.k` | `view.x`, `view.y`, `zTop` | `applyView`, `setSelected` | `#viewport` rect | — |

### 2.12 Tag popover (2299–2371)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 2299 | `syncPopMode(mode)` (parameter shadows the `mode` binding) | `editingTag` (via `currentTag`) | `popMode` | `currentTag` | `#tag-prop button` `aria-checked`; `#type-list`, `#custom-fields` hidden; type buttons `aria-checked` | — |
| 2324 | `currentTag()` → `{card, tag} \| null` | `editingTag`, `state.cards` | — | `cardById` | — | — |
| 2329 | `placePop()` | `cardEls` | — | `currentTag` | `#tag-pop` left/top from the chip `.tag[data-tag="<id>"]` (236 px wide, flips above when needed) | — |
| 2339 | `syncPopSwatches(color)` | — | — | — | `.swatch[data-color]` `aria-checked`; `#tag-color-custom` value | — |
| 2343 | `openTagPop(cardId, tagId)` | `readOnly`, `popMode` | `editingTag` (reset to `null` if not found) | `currentTag`, `syncPopSwatches`, `syncPopMode`, `placePop`; rAF focus `#tag-label` (custom mode) | `#tag-label` value; `#tag-pop` shown | — |
| 2354 | `closeTagPop(skipSave)` | `editingTag` | removes the edited tag if its label is blank (`state.cards[].tags`); `editingTag = null` | `currentTag`, `updateCardEl`, `renderLinks`, `renderFilter`, `scheduleSave` (unless `skipSave`), `maybeApplyPending` | `#tag-pop` hidden | — |
| 2366 | `updateTag(patch)` | `editingTag` | `Object.assign(tag, patch)` (alias write into `state.cards[].tags[]`) | `currentTag`, `updateCardEl`, `renderLinks`, `placePop`, `scheduleSave` | — | — |

### 2.13 History (2393–2459)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 2393 | `snapState()` → string | `state` | — | `clean` | — | — (`JSON.stringify(clean(state))`; excludes `meta`) |
| 2394 | `syncHistUI()` | `readOnly`, `loaded`, `undoStack`, `histTimer`, `redoStack` | — | — | `#undo.disabled` (enabled while a checkpoint is pending), `#redo.disabled` | — |
| 2398 | `histReset()` | `state` (via `snapState`) | clears `histTimer`; `undoStack = []`, `redoStack = []`, `histSnap = snapState()` | `snapState`, `syncHistUI` | — | — |
| 2403 | `histPush(prev)` | `undoStack`, `HIST_MAX` | `undoStack.push`, `.shift` beyond 100, `redoStack = []` | — | — | — |
| 2408 | `histCheckpoint()` | `histSnap`, `state` | clears `histTimer`; pushes `histSnap` if changed; `histSnap = cur` | `snapState`, `histPush`, `syncHistUI` | — | — |
| 2415 | `histTouch()` | `histMuted` | `histTimer` (500 ms → `histCheckpoint`) | `syncHistUI` | — | — |
| 2421 | `histRemote()` | `histSnap`, `state` | pushes `histSnap` if changed (clears redo); `histSnap = cur`; does **not** clear `histTimer` | `snapState`, `histPush`, `syncHistUI` | — | — |
| 2427 | `histApply(json)` | `editingTag`, `labelEdit` | `state = clean(JSON.parse(json))`, `selected = null`, `multi.clear()`, `hoverCard = hoverLink = null`, `tidyUndo = null`, `histSnap = snapState()` **after** `syncAll`, `histMuted` (true around `scheduleSave`) | `closeTagPop(true)`, `endLabelEdit(false)`, blur active element, `hideToast`, `syncAll`, `snapState`, `scheduleSave`, `syncHistUI` | — | — |
| 2439 | `histBusy()` | `dragCardId`, `frameDragId`, `resizingId`, `connecting` | — | — | — | — |
| 2440 | `undo()` | `readOnly`, `loaded`, `undoStack`, `histSnap` | `redoStack.push(histSnap)`, `undoStack.pop()`; restores `redoStack` after apply | `histBusy`, `histCheckpoint`, `histApply`, `syncHistUI` | — | — |
| 2450 | `redo()` | `readOnly`, `loaded`, `redoStack`, `histSnap` | `undoStack.push(histSnap)`, `redoStack.pop()`; restores `redoStack` after apply | `histBusy`, `histCheckpoint`, `histApply`, `syncHistUI` | — | — |

### 2.14 Tag filter (2466–2545)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 2466 | `boardTags()` → `{key, prop, label, color, count}[]` | `state.cards` | — | `tagKey` | — | — (skips blank labels; first occurrence's colour wins; types first, then `label.localeCompare`) |
| 2476 | `renderFilter()` | `filterTags`, `cardEls`, `state.cards` (via `cardById`) | `filterKeys` | `matchesFilter`, `cardById`, `plural`, `renderFilterMenu` (if menu open) | `#filter-chips` rebuilt (`span.tag` + `button.chip-x[data-key]`); `.card.match`; `#filter-count`; `#tag-filter.active`; `#filter-input` placeholder | — |
| 2497 | `filterOptions()` | `filterKeys`, `filterInput.value` | — | `boardTags` | `#filter-input` value | — |
| 2501 | `numQuery()` → `{card, pin} \| null` | `filterInput.value`, `state.cards` | — | — | `#filter-input` value | — (`/^#?(\d+)(?:\.(\d+))?$/`) |
| 2508 | `renderFilterMenu()` | `filterActive` | `filterActive` (clamped) | `filterOptions`, `numQuery`, `boardTags` | `#filter-menu` rebuilt (`.filter-goto`, `h3`, `button.filter-opt[data-key]`, `.filter-empty`) | — |
| 2537 | `openFilterMenu()` | — | `filterActive = 0` | `renderFilterMenu` | `#filter-menu` shown | — |
| 2538 | `closeFilterMenu()` | — | — | — | `#filter-menu` hidden | — |
| 2539 | `addFilter(key)` | `filterKeys` | `filterTags.push`, `filterActive = 0` | `boardTags`, `renderFilter` | `#filter-input` cleared | — |
| 2545 | `removeFilter(key)` | `filterTags` | `filterTags` | `renderFilter` | — | — |

### 2.15 Boards (2570–2706)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 2570 | `cardCount(b)` | `currentId`, `state.cards` | — | — | — | — (`b.data.cards.length` for other boards) |
| 2571 | `plural(n, one, many)` | — | — | — | — | — (**pure**) |
| 2573 | `renderBoardUI()` | `currentId`, `meta.name`, `boards` (via `sortedBoards`), `boardEdit`, `readOnly` | row listeners write `boardEdit` | `sortedBoards`, `plural`, `cardCount`; row listeners → `renameBoard`, `renderBoardUI`, `deleteBoard`, `closeBoardPanel`, `openBoard` | `#board-name`, `#board-btn` title; returns early if `#board-panel` hidden or the rename input is focused; `#board-count`; `#board-list` rebuilt (`li.board-row[.current]`, `form.row-edit` with `#rename-<id>`, `.row-confirm`, `button.board-open`, `.row-btn`, `.row-btn.del`) | — |
| 2626 | `placeBoardPanel()` | — | — | — | `#board-panel` left/top from `#board-btn` | — |
| 2631 | `openBoardPanel()` | `loaded` | `boardEdit = null` | `renderBoardUI`, `placeBoardPanel` | `#board-panel` shown; `#board-btn` `aria-expanded` | — |
| 2637 | `closeBoardPanel()` | — | `boardEdit = null` | — | `#board-panel` hidden; `aria-expanded` | — |
| 2652 | `openBoard(id)` async | `boards`, `currentId` | `currentId`, `meta`, `state = clean(b.data)`, `lastSavedJson` (`null` if unsaved), `dirty = false`, `pendingRemote = null`, `selected = hoverCard = hoverLink = null`; via `clearCanvas` and `histReset` | `renderBoardUI` (same id), `closeTagPop(true)`, `flushNow`, `clean`, `currentBody`, `clearCanvas`, `syncAll`, `histReset`, `lsSet`, `restoreView`, `renderBoardUI` | blurs focus inside `#cards`; `location.hash = 'b-<id>'` | `tether-last-board` ← id |
| 2672 | `createBoard(name, quiet)` → Promise | `boards` | `boards.set(id, {…, data:{cards:[],links:[]}, unsaved:true})` | `uid`, `openBoard`, then `scheduleSave` unless `quiet` | — | — |
| 2677 | `renameBoard(id, raw)` async | `currentId`, `boards` | `boardEdit = null`; current: `meta.name`, `boards.get(id).name`; other: `b.name` | current: `scheduleSave`, `renderBoardUI`, `syncAll`; other: `renderBoardUI`, `writeBoard(id, bodyOf(...))`, `savedStatus`, `handleWriteError` (retry → `renameBoard`) | — | via `writeBoard` |
| 2687 | `deleteBoard(id)` async | `boards`, `currentId`, `writing`, `mode`, `db`, `localStore` | `boardEdit = null`; current: clears `saveTimer`, `dirty = false`; `localStore.boards[id]` deleted; `boards.delete(id)`; `currentId = null` | `sleep`, `handleWriteError`, `sortedBoards`, `openBoard` or `createBoard('Untitled board', true)`, `renderBoardUI`, `savedStatus` | — | db: `db.collection('boards').doc(id).delete()` (skipped for unsaved); local: `tether-boards-v2` rewritten; `localStorage.removeItem('tether-view-v2-<id>')` |

### 2.16 Export / import (2710–2715)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 2710 | `ioNote(text, kind)` | — | — | — | `#io-msg` text and `data-kind` | — |
| 2711 | `snapshotAll()` | `boards` (via `sortedBoards`), `currentId`, `meta`, `state` | — | `sortedBoards`, `clean` | — | — (`{id, name, createdAt, ...clean(...)}` per board; current board from live `state`) |

### 2.17 Canvas helpers (2787–2861)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 2787 | `isBackground(t)` | — | — | — | `t` is `#viewport`, `#world`, `#cards`, `#links-back`, or inside `#links-back` but not `.link-hit` | — |
| 2815 | `endPointer(e)` | `pointers` | `pointers.delete`, `pinch = null` (< 2 pointers), `pan = null` (0 pointers) | — | removes `#viewport.panning` | — |
| 2851 | `hasFiles(e)` | — | — | — | `e.dataTransfer.types` includes `'Files'` | — |
| 2861 | `zoomCenter(f)` | — | — | `zoomAt` | `#viewport` rect | — |

### 2.18 Desktop (2889–2933)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 2889 | `drawAppIcon()` → PNG data URL | — | — | — | 256 px `<canvas>` | — |
| 2904 | `setupDesktop()` async | — | — | `drawAppIcon` | `#install-app` (+ `span` label, `title`, `data-mode`, hidden); click listener | `claude.use('desktop')`; `desktop.window` → `desktop.app.dock.setIcon(png)`; else `desktop.install.state()`, `.request()`, `.open()` |

### 2.19 Boot (2937–3018)

| Line | Binding | Reads | Writes | Calls | DOM | Storage / cap. |
|---|---|---|---|---|---|---|
| 2937 | `pickInitialBoard()` | `boards` | — | `lsGet`, `sortedBoards` | `location.hash` (`#b-<id>`, `[A-Za-z0-9_-]+`) | reads `tether-last-board` |
| 2945 | `finishLoad()` async | `readOnly` | `loaded = true` | `syncHistUI`, `pickInitialBoard`, `openBoard` or `createBoard('My first board', true)`, `savedStatus` (unless read-only) | `#new-card`, `#tidy`, `#add-frame`, `#add-image` `disabled = readOnly` | — |
| 2956 | `startLocal()` | — | `mode = 'local'`, `localStore`, `boards.set` (data = raw stored body) | `lsGet`, `clean` (migration), `nameOf`, `finishLoad` | — | reads `tether-boards-v2`; else migrates `tether-board-v1` (only if it has ≥ 1 card) into board id `main`, `name 'My board'`, `createdAt 0` (in memory; written on the next save) |
| 2974 | `startDb(database)` | `loaded`, `currentId`, `boards`, `dirty`, `writing`, `lastSavedJson`, `readOnly`, `#status data-kind` | `db`, `mode = 'db'`, `boards = next`, `currentId = null` (if current board deleted remotely), `pendingRemote` | `setStatus`, `startLocal` (if `collection()` throws or error before load), `nameOf`, `finishLoad`, `savedStatus`, `sortedBoards`, `openBoard`, `createBoard`, `remoteBody`, `interacting`, `applyRemote`, `renderBoardUI`, `setReadOnly` | `#status` | `db.collection('boards').onSnapshot(next, error)`; reads `snap.metadata.fromCache`, `.hasPendingWrites`, `snap.empty`, `snap.docs`, `d.id`, `d.data()` |

---

## 3. Top-level statements that run at load (in source order)

| Line | Statement | Effect |
|---|---|---|
| 1516–1517 | `window` `keydown`/`keyup` (capture) → `onDropKey` | Alt toggles "take out of frame" during card drags. |
| 1603–1637 | `#frames` listeners; `#add-frame` click | See §4. |
| 1651–1652 | `makeMarker(backSvg, 'tb-arrow-base', 'arrow-base')`, `makeMarker(frontSvg, 'tb-arrow-front', 'arrow-front')` | Creates the two arrowhead markers. |
| 1775–1845 | link tools, label input, label layer, end handles listeners | See §4. |
| 1989–1990 | `#toast-undo` → `undoTidy`; `#tidy` → `tidyBoard` | |
| 2163–2277 | `#cards` delegated listeners | See §4. |
| 2280–2285 | `PALETTE.forEach` | Appends 9 `button.swatch[data-color][role=radio]` to `#tag-swatches`. |
| 2286–2289 | `customWrap` | Appends `label.swatch.custom` containing `input#tag-color-custom` to `#tag-swatches`. |
| 2292–2297 | `TYPES.forEach` | Appends 8 `button.tag[data-type][role=radio]` to `#type-list`. |
| 2306–2387 | tag popover listeners, `document` `pointerdown` (capture) | See §4. |
| 2460–2461 | `#undo`, `#redo` click | |
| 2546–2565 | filter listeners | |
| 2641–2643 | board button, panel, new-board form | |
| 2716–2777 | export, clean images, import | |
| 2779 | `window` `hashchange` | |
| 2788–2833 | viewport pan/pinch/dblclick/wheel | |
| 2836–2886 | toolbar, paste, drop, zoom, global keys, resize | |
| 2934 | `setupDesktop()` | Async; never resolves `use()` within this run. |
| 3020 | `view = {x: W/2 − 132, y: H/2 − 80, k: 1}` | Initial view before any board. |
| 3021 | `applyView()` | `currentId` is `null`, so nothing is persisted. |
| 3022 | `syncAll()` | Renders the empty state; `#empty` stays hidden because `loaded` is false. |
| 3023–3029 | capability requests or `startLocal()` | See §5. |

---

## 4. Event listeners

"Module" is the proposed home (see `modules.md`).

### 4.1 Registered once at load

| Line | Element | Event | Handler (what it does) | Module |
|---|---|---|---|---|
| 1516 | `window` | `keydown` (capture) | `onDropKey` | features/frames |
| 1517 | `window` | `keyup` (capture) | `onDropKey` | features/frames |
| 1603 | `#frames` | `pointerdown` | `stopPropagation`; `closeBoardPanel`; `closeTagPop()` if editing; on `input, button`: select frame and stop; Shift (editable, button 0) → `startMarquee`; blur focus; `setSelected(frame)`; `startFrameDrag` | features/frames |
| 1615 | `#frames` | `dblclick` | not on input/button, editable, loaded: `addCard` at pointer (−132, −24) then push it into the frame, `renderFrames`, `scheduleSave` | features/frames |
| 1624 | `#frames` | `input` | `.frame-title` → `fr.title = value`, `sizeTitle`, `scheduleSave` | features/frames |
| 1629 | `#frames` | `keydown` | Enter/Escape in `.frame-title` → blur | features/frames |
| 1632 | `#frames` | `focusout` | `setTimeout(maybeApplyPending, 0)` | features/frames |
| 1633 | `#frames` | `click` | `.frame-del` → `deleteFrame` | features/frames |
| 1637 | `#add-frame` | `click` | `addFrame` | features/frames |
| 1775 | `#link-tools` | `pointerenter` | cancel hover-out timer | features/links |
| 1776 | `#link-tools` | `pointerleave` | after 260 ms `hoverLink = null`, `refreshHighlights` | features/links |
| 1777 | `#link-tools` | `pointerdown` | `stopPropagation` | features/links |
| 1778 | `#link-tools` | `click` | `[data-act]`: `delete` → `deleteLink`; `label` → `editLinkLabel`; `reverse` → `ensureSides`, swap `a/b` and `as/bs` (not `am/bm`), `none` → `forward`; `style` → cycle `forward → both → none → forward`; then `renderLinks`, `scheduleSave` | features/links |
| 1815 | `#link-label-input` | `keydown` | Enter → `endLabelEdit(true)`; Escape → `stopPropagation`, `endLabelEdit(false)` | features/links |
| 1819 | `#link-label-input` | `blur` | `endLabelEdit(true)` | features/links |
| 1820 | `#link-label-input` | `pointerdown` | `stopPropagation` | features/links |
| 1821 | `#link-labels` | `pointerdown` | `.link-label` → `stopPropagation`, `setSelected(link)` | features/links |
| 1826 | `#link-labels` | `dblclick` | `.link-label` → `editLinkLabel` | features/links |
| 1830 | `#end-a`, `#end-b` | `pointerdown` | selected link, editable, button 0: `ensureSides`; `dragLine` from the fixed end; on drop reattach the moved end (`a/as/am` or `b/bs/bm`) unless it duplicates another link; `renderLinks`, `scheduleSave` | features/links |
| 1989 | `#toast-undo` | `click` | `undoTidy` | features/tidy |
| 1990 | `#tidy` | `click` | `tidyBoard` | features/tidy |
| 2163 | `#cards` | `pointerdown` | see §4.3 | features/cards |
| 2200 | `#cards` | `dblclick` | on `.img-box` (not button, editable) → `setAnnotating(card)`; on `.resize` → delete `card.w/.h`, `updateCardEl`, `renderLinks`, `scheduleSave` | features/cards |
| 2209 | `#cards` | `input` | textarea: `.pn-text` → `pin.note = value.slice(0,500)`; `.title` → `card.title = value` with `\n` → space; else `card.desc = value`; `autosize`, `renderLinks`, `scheduleSave` | features/cards |
| 2222 | `#cards` | `keydown` | Enter in `.title` → focus `.desc`; Escape in textarea → blur; Enter (no Shift) in `.pn-text` → blur | features/cards |
| 2227 | `#cards` | `focusout` | `setTimeout(maybeApplyPending, 0)`; `.desc` → rAF `renderLinks` | features/cards |
| 2228 | `#cards` | `focusin` | `.desc` → rAF `renderLinks` | features/cards |
| 2229 | `#cards` | `pointerover` | `[data-pin]` → `setHotPin(card, pin)`; else clear | features/pins |
| 2233 | `#cards` | `pointerleave` | clear hot pin | features/pins |
| 2257 | `#cards` | `click` | `.card-num` → `copyRef`; `.desc-more` → `toggleDesc`; `.pn-n` → `copyRef(card, pin)`; `.notes-more` → toggle `.notes-open`, `renderImage`, `renderLinks`; then (editable only) `.check` → toggle `done`, `updateCardEl`, `scheduleSave`; `.card-del` → `deleteCard`; `.annot-btn` → toggle `setAnnotating`; `.pn-del` → `deletePin`; `.card-out` → `takeOutOfFrame(multi or [card])`; `.tag-add` → push `{id, prop: type tag exists ? 'custom' : 'type', label:'', color: PALETTE[tags.length % 9]}`, `updateCardEl`, `renderLinks`, `openTagPop`; `.tag` → `openTagPop` | features/cards |
| 2306 | `#tag-prop` | `click` | switch to custom on a type tag → `updateTag({prop:'custom'})`; `syncPopMode`, `placePop`; custom → focus label | features/tags |
| 2314 | `#type-list` | `click` | remove other type tags, set this tag to the type (`prop`, canonical `label`, `color`), `updateCardEl`, `renderLinks`, `renderFilter`, `closeTagPop()` | features/tags |
| 2372 | `#tag-label` | `input` | `updateTag({label})` | features/tags |
| 2373 | `#tag-label` | `keydown` | Enter → `closeTagPop()` | features/tags |
| 2374 | `#tag-swatches` | `click` | `.swatch[data-color]` → `updateTag({color})`, `syncPopSwatches` | features/tags |
| 2375 | `#tag-color-custom` | `input` | `updateTag({color})`, `syncPopSwatches` | features/tags |
| 2376 | `#tag-done` | `click` | `closeTagPop()` | features/tags |
| 2377 | `#tag-remove` | `click` | remove the tag, `updateCardEl`, `renderLinks`, `editingTag = null`, hide, `scheduleSave`, `maybeApplyPending` (no `renderFilter`) | features/tags |
| 2383 | `#tag-pop` | `pointerdown` | `stopPropagation` | features/tags |
| 2384 | `document` | `pointerdown` (capture) | close tag popover unless inside it or on any `.tag`; close board panel unless inside it or on `#board-btn` | features/global (one listener, two concerns; see modules.md §5.17) |
| 2460 | `#undo` | `click` | `undo` | features/history |
| 2461 | `#redo` | `click` | `redo` | features/history |
| 2546 | `#tag-filter` | `pointerdown` | not on a button → `preventDefault`, focus `#filter-input` | features/filter |
| 2547 | `#filter-input` | `focus` | `openFilterMenu` | features/filter |
| 2548 | `#filter-input` | `input` | `filterActive = 0`, show and render menu | features/filter |
| 2549 | `#filter-input` | `keydown` | ArrowDown/Up move `filterActive`; Enter → `numQuery` hit: clear, close, blur, `goToCard`, `flashPin`; else `addFilter(active)`; Backspace on empty → remove last chip; Escape → clear text or close + blur (`stopPropagation`) | features/filter |
| 2562 | `#filter-input` | `blur` | `setTimeout(0)` → close menu unless refocused | features/filter |
| 2563 | `#filter-menu` | `pointerdown` | `preventDefault` (keeps focus) | features/filter |
| 2564 | `#filter-menu` | `click` | `.filter-opt` → `addFilter`, refocus input | features/filter |
| 2565 | `#filter-chips` | `click` | `.chip-x` → `removeFilter` | features/filter |
| 2641 | `#board-btn` | `click` | toggle board panel | features/boards |
| 2642 | `#board-panel` | `keydown` | Escape without `boardEdit` → `stopPropagation`, close, focus `#board-btn` | features/boards |
| 2643 | `#board-new` | `submit` | trimmed name (non-empty, editable) → clear input, close panel, `createBoard(name)` | features/boards |
| 2716 | `#export-boards` | `click` (async) | `snapshotAll`, `collectImages`, payload (§6.4); `downloadsCap.save({filename, data})` with `declined`/`rate_limited`/other messages; inside Claude without `downloads` → error note; outside Claude → `<a download>` blob link; missing images → error note after 2.5 s | features/io |
| 2743 | `#clean-images` | `click` | `cleanImages(button)` | features/images |
| 2744 | `#import-file` | `change` (async) | see §6.4 | features/io |
| 2779 | `window` | `hashchange` | `#b-<id>` of a known, non-current board → `openBoard` | features/boards |
| 2788 | `#viewport` | `pointerdown` | `.link-hit` → `setSelected(link)`; non-background → ignore; blur focus; Shift (editable, mouse/pen, button 0) → `startMarquee`; clear selection; track pointer; 1 pointer → pan, 2 → pinch | features/canvas |
| 2804 | `#viewport` | `pointermove` | pinch → `zoomAt` around the midpoint; pan → `view.x/.y`, `applyView` | features/canvas |
| 2820 | `#viewport` | `pointerup` | `endPointer` | features/canvas |
| 2821 | `#viewport` | `pointercancel` | `endPointer` | features/canvas |
| 2822 | `#viewport` | `dblclick` | background, editable, loaded → `addCard(p.x − 132, p.y − 24)` | features/canvas |
| 2827 | `#viewport` | `wheel` (passive: false) | inside a textarea without Ctrl → ignore; else `preventDefault`; Ctrl/Meta → `zoomAt(…, exp(−deltaY·0.0045))`; else pan by `deltaX/deltaY`; `placePop` if editing a tag | features/canvas |
| 2836 | `#new-card` | `click` | `addCardAtCenter` | features/cards |
| 2837 | `#add-image` | `click` | `#image-file.click()` | features/images |
| 2838 | `#image-file` | `change` | files → clear input → `addImageFiles(files)` | features/images |
| 2839 | `#viewport` | `pointermove` | `lastClient = {x, y}` | features/images |
| 2840 | `window` | `paste` | not typing; image files; editable, loaded → `preventDefault`, `addImageFiles(files, pointer if over viewport else centre)` | features/images |
| 2852 | `#viewport` | `dragover` | files, editable → `preventDefault`, `.drop-image` | features/images |
| 2853 | `#viewport` | `dragleave` | target is the viewport → remove `.drop-image` | features/images |
| 2854 | `#viewport` | `drop` | remove `.drop-image`; files, editable → `addImageFiles(files, drop point)` | features/images |
| 2860 | `#empty-new` | `click` | `addCardAtCenter` | features/cards |
| 2862 | `#zoom-in` | `click` | `zoomCenter(1.2)` | features/canvas |
| 2863 | `#zoom-out` | `click` | `zoomCenter(1/1.2)` | features/canvas |
| 2864 | `#zoom-level` | `click` | `zoomCenter(1/view.k)` (back to 100%) | features/canvas |
| 2865 | `#zoom-fit` | `click` | `fitAll()` (maxK 1.1) | features/canvas |
| 2866 | `window` | `keydown` | see §4.4 | features/global |
| 2886 | `window` | `resize` | `placePop` if editing a tag; `placeBoardPanel` if open | features/global |

### 4.2 Registered dynamically

| Line | Element | Event | Handler | Lifetime | Module |
|---|---|---|---|---|---|
| 940–942 | each `.card` | `pointerenter` / `pointerleave` / `animationend` | set/clear `hoverCard` + `refreshHighlights`; remove `.enter` | element lifetime | features/cards |
| 1022–1023 | card `img` | `onload` / `onerror` | remove `.broken` + `renderLinks` / add `.broken` | per asset | features/pins |
| 1121 | `.img-box` | `pointermove/up/cancel` | `startAnnotate` gesture | one gesture | features/pins |
| 1601 | `.frame` | `pointermove/up/cancel` | `startFrameDrag` gesture | one gesture | features/frames |
| 1679–1680 | each `.link-hit` | `pointerenter` / `pointerleave` | `hoverLink = id` / clear after 260 ms | element lifetime | features/links |
| 2015 | `.card` | `pointermove/up/cancel` | `startCardDrag` gesture | one gesture | features/cards |
| 2046 | `.card` | `pointermove/up/cancel` | `startGroupDrag` gesture | one gesture | features/cards |
| 2070 | `#viewport` | `pointermove/up/cancel` | `startMarquee` gesture | one gesture | features/selection |
| 2097 | `.resize` | `pointermove/up/cancel` | `startResize` gesture | one gesture | features/cards |
| 2154–2155 | capture element; `window` | `pointermove/up/cancel`; `keydown` (capture) | `dragLine` gesture; Escape cancels | one gesture | features/links |
| 2592–2619 | board panel rows | `submit`, `keydown`, `click` | rename / cancel / delete / open / start rename / start delete | until next `renderBoardUI` | features/boards |
| 2925 | `#install-app` | `click` | `install.open()` or `.request()`, then re-offer from `state()` | page lifetime | features/desktop |

### 4.3 `#cards` `pointerdown` decision order (2163–2199)

1. Not on a `.card` → ignore. Else `stopPropagation`, `closeBoardPanel()`.
2. Editing a tag and not on a `.tag` → `closeTagPop()`.
3. On `.anchor` → (editable, button 0) `startConnect`; stop.
4. Annotating this card, on `.img-box`, not on a button, no Shift, editable, button 0 → select the card, `startAnnotate`; stop.
5. On `.pin` (not annotating), editable, button 0, no Shift/Ctrl/Meta → select the card, `startPinConnect`; stop.
6. Shift/Ctrl/Meta, editable, button 0, not on `textarea, button, .resize` → toggle the card in the selection set (`setMulti` / `setSelected(null)`); if it is now in a multi-selection, `startGroupDrag(…, false)`; stop.
7. Card is in a multi-selection, editable, button 0, not on content → blur, `startGroupDrag(…, true)`; stop.
8. Select the card if not selected. Read-only or not button 0 → stop.
9. On `.resize` → `startResize`; stop. On `textarea, button` → stop.
10. Blur focus inside this card; `startCardDrag`.

### 4.4 Global `keydown` (2866–2885)

`typing` = focus is a `TEXTAREA` or `INPUT`.

1. Escape: close tag popover, else close board panel, else (not typing) leave annotate mode, else clear selection. Stop.
2. Typing, read-only or not loaded → stop.
3. Ctrl/Meta+Z (no Alt): Shift → `redo`, else `undo`. Ctrl/Meta+Y → `redo`.
4. Delete/Backspace while annotating with a selected pin of that card → `deletePin`. Stop.
5. Delete/Backspace with a selection: multi → clear set, `deleteCard` each; card → `deleteCard`; frame → `deleteFrame`; link → `deleteLink`.
6. Ctrl/Meta+A → `setMulti(all cards)`.
7. `n` (no modifiers) → `addCardAtCenter`. `f` → `addFrame`. `m` on a selected image card → toggle annotate.

Steps 5–7 are not exclusive: one keydown can run several (only one matches in practice).

---

## 5. Boot sequence

1. **Markup** (545–663): buttons `#new-card`, `#tidy`, `#add-frame`, `#add-image`, `#undo`, `#redo` start `disabled`; `#status` shows "Opening boards…" with `data-kind="idle"`; `#empty`, `#board-panel`, `#tag-pop`, `#toast`, `#install-app`, `#filter-menu`, `#drag-tip`, `#marquee`, `#link-label-input` start `hidden`.
2. **Script, synchronous** (665–3029), in source order: DOM handles and state (666–706); function declarations are hoisted; frame state and `ALT_KEY` (1420–1425); load-time statements of §3; `setupDesktop()` starts (2934); initial `view` (3020); `applyView()` (3021); `syncAll()` (3022).
3. **Capabilities** (3023–3029):
   - If `window.claude.use` is a function: `use('downloads')` → `downloadsCap`; `use('assets')` → `assetsCap`; `use('db')` → `startDb(db)` or, if `null`/rejected, `startLocal()`. All three (and `use('desktop')` from step 2) resolve later and in no fixed order; `use()` never resolves during this synchronous run.
   - Otherwise `startLocal()` runs synchronously.
4. **`startLocal`** (2956): `mode = 'local'`; read `tether-boards-v2` (or migrate `tether-board-v1`); fill `boards`; `finishLoad()`.
5. **`startDb`** (2974): `mode = 'db'`; status "Loading boards…"; 10 s timer → warn "Can’t reach saved boards yet" (or "May be out of date" once loaded) until a non-cache snapshot arrives; `onSnapshot`:
   - Before load, an empty cached snapshot is ignored (2984).
   - The first other snapshot sets `boards` and calls `finishLoad()` (2995).
   - Later snapshots: replace `boards` (keeping local unsaved boards), clear a stale warn status, reopen another board if the current one was deleted remotely, otherwise apply or defer a remote change of the current board (3003–3010), then `renderBoardUI`.
   - Snapshot error: before load → `startLocal()`; `revoked`/`not_granted` → `setReadOnly(true)`; else status "Live sync stopped, reload to reconnect".
6. **`finishLoad`** (2945): `loaded = true`; enable toolbar buttons unless read-only; `syncHistUI`; open the board from `#b-<id>`, else `tether-last-board`, else the oldest board; with no boards, `createBoard('My first board', true)` (not saved until the first edit); `savedStatus()`.
7. **`openBoard`** (2652) sets `location.hash`, so a `hashchange` follows; the handler ignores it because the id is already current.

`setupDesktop` (2904) runs in parallel: with a desktop window it sets the dock icon; otherwise it shows `#install-app` when `install.state()` is `'available'` or `'installed'` (with `open`).

---

## 6. Board document shape, storage keys, file formats

### 6.1 `clean(src)` (709–773)

`clean` builds a new object and never mutates `src` (required: db `data()` bodies are frozen). It is **not idempotent as a string**: see the `num` key order note below.

**Top level** — output key order `cards, seq, frames, links`; `bodyOf` (774) prepends `name, createdAt`.

| Field | Rule | Line |
|---|---|---|
| `name` (bodyOf) | passed in; callers use `meta.name`, `nameOf(d)` or a sliced name | 774 |
| `createdAt` (bodyOf) | `+createdAt \|\| 0` | 774 |
| `cards` | `src.cards` if an array, else `[]`; keep items that are objects with a string `id` (duplicates are **not** removed) | 710, 713 |
| `seq` | `max(0, floor(+src.seq \|\| 0))`, then raised to the highest kept `num`, then incremented once per card that needed a new number | 751–754 |
| `frames` | `src.frames` if an array; keep objects with a string `id` | 756 |
| `links` | `src.links` if an array; keep objects with string `id`, `a` and `b` both kept card ids, `a !== b` (duplicates by id or by ends are **not** removed) | 711, 762 |

**Card** — key order `id, x, y, title, desc, done, tags, [w], [h], [num], [image, marks, mseq], [num]` (see `num`).

| Field | Rule | Line |
|---|---|---|
| `id` | kept as is | 715 |
| `x`, `y` | `Math.round(+v \|\| 0)` | 715 |
| `title`, `desc` | `String(v \|\| '')` (no length limit) | 716 |
| `done` | `!!v` | 716 |
| `tags` | see Tag | 717–726 |
| `w` | only if `+c.w > 0`: `round(min(c.image ? 1400 : 720, max(200, +c.w)))`; the cap tests the **raw** `c.image`, even if the image is then dropped | 727 |
| `h` | only if `+c.h > 0`: `round(+c.h)` (no minimum, no maximum) | 728 |
| `num` | if `+c.num > 0`: `floor(+c.num)` is set at this position. Then the first card with each number keeps it; later duplicates and zeros are deleted, and every card without a number gets `++seq` **appended as the last key**. So for an image card whose number was missing or duplicated, `num` comes after `mseq` in the first `clean()` and before `image` in the second. | 729, 752–753 |
| `image` | only if `c.image.asset` is a non-empty string: `{asset: asset.slice(0, 200), w: max(0, round(+w \|\| 0)), h: max(0, round(+h \|\| 0))}` | 730–731 |
| `marks` | only with a valid `image`; else `marks` and `mseq` are dropped. See Pin. | 735–741 |
| `mseq` | only with a valid `image`: `max(0, floor(+c.mseq \|\| 0))`, raised to the highest kept pin `n`, then incremented per renumbered pin | 734, 740–742 |

**Tag** — key order `id, prop, label, color`. Items need a string `id` (720).

| Rule | Line |
|---|---|
| `label = String(t.label \|\| '')`; `known = typeOf(label)` (case-insensitive, trimmed match against `TYPES`) | 721 |
| `color` = `t.color` if it matches `/^#[0-9a-f]{6}$/i` (case kept), else `PALETTE[0]` (`#7d7a75`) | 722 |
| `wantsType = t.prop === 'type' \|\| (t.prop !== 'custom' && known)`. So a tag with no `prop` whose label is a type name becomes a type tag. | 723 |
| The first tag that wants a type and is known becomes `{id, prop:'type', label: canonical name, color: type colour}` (stored colour ignored). | 724 |
| A **second** known type tag is **dropped** (not converted). | 724–725 |
| Everything else (custom tags, and `prop:'type'` tags with unknown labels) becomes `{id, prop:'custom', label, color}`; blank labels are kept. | 725 |

**Pin** (`marks[]`) — key order `id, n, x, y, note, [w, h]`. Items need a string `id` (735).

| Field | Rule | Line |
|---|---|---|
| `n` | `floor(+m.n \|\| 0)`; first pin with each positive `n` keeps it; duplicates and non-positive values get `++mseq` in order | 736, 740–741 |
| `x`, `y` | clamped to [0, 1] (`+v \|\| 0`) | 732, 736 |
| `note` | `String(m.note \|\| '').slice(0, 500)` | 736 |
| `w`, `h` | only if both `+m.w > 0` and `+m.h > 0`: `w = max(0.01, min(clamp01(w), 1 − x))`, same for `h` with `y` (so `x + w` can exceed 1 when `x > 0.99`) | 737 |

**Frame** — key order `id, title, x, y, w, h, cards`.

| Field | Rule | Line |
|---|---|---|
| `title` | `String(v \|\| '').slice(0, 80)` | 757 |
| `x`, `y` | `Math.round(+v \|\| 0)` | 758 |
| `w`, `h` | `max(160, round(+w \|\| 320))`, `max(100, round(+h \|\| 180))` | 759 |
| `cards` | array items that are kept card ids and not already in an earlier frame (first frame wins) | 760 |

At render time `renderFrames` overwrites `x, y, w, h` of every frame that has member cards with their padded bounding box (1460), so stored geometry only matters for empty frames.

**Link** — key order `id, a, b, dir, [as], [bs], [label], [am], [bm]`.

| Field | Rule | Line |
|---|---|---|
| `dir` | `'forward' \| 'both' \| 'none'`, anything else → `'none'` (new links are created `'forward'`, 1758) | 764 |
| `as`, `bs` | kept only if one of `top/right/bottom/left`; missing sides are filled in by the first render (`ensureSides`, 1392) and then saved | 765–766 |
| `label` | strings with non-blank content: `trim().slice(0, 60)` | 767 |
| `am`, `bm` | kept only if the pin id exists on card `a` / card `b` respectively | 749, 768–769 |

### 6.2 `localStorage` keys

| Key | Value | Written | Read |
|---|---|---|---|
| `tether-boards-v2` | `{"boards": {"<id>": <bodyOf JSON object>}}` (whole store rewritten per save; `lsSet` swallows quota errors) | 797, 2694 | 2959 |
| `tether-board-v1` | legacy single board `{cards, links, …}`; never written or deleted by v1 | — | 2963 |
| `tether-view-v2-<boardId>` | `JSON.stringify(view)`; key order `x,y,k` or `k,x,y` (after `fitAll`) | 870 | 893; removed 2698 |
| `tether-last-board` | board id | 2667 | 2940 |
| `tether-img-<key>` | image data URL; asset id `local:<key>` | 1170 | 987, 1176, 1223, 1237, 1257; removed 1268 |

### 6.3 db

Collection `boards`, one document per board, path `boards/<id>`, body = `bodyOf(...)` parsed (`{name, createdAt, cards, seq, frames, links}`). Calls: `doc(id).set(body)` (796), `doc(id).delete()` (2693), `collection('boards').onSnapshot` (2982). Image assets: `assets.upload(blob)` → `id`, served at `/_blob/<encodeURIComponent(id)>`.

### 6.4 Export and import

Export payload (2720): `{app: 'tether-board', format: 1, exportedAt: ISO string, boards: [{id, name, createdAt, cards, seq, frames, links}], images?: {"<assetId>": "data:image/…"}}`, pretty-printed with 2 spaces; file name `tether-boards-YYYY-MM-DD.json`.

Import (2744–2777): reject > 96 MiB, invalid JSON, or no `app === 'tether-board'` with a non-empty `boards` array. If `images` exist, `importImages` re-stores them and asset ids in the parsed boards are rewritten in place. Each board: keep `src.id` if it matches `/^[A-Za-z0-9_-]{1,64}$/` and is unused, else `uid()`; name `nameOf(src)` plus `" (imported)"` if the name is taken (sliced to 80); `createdAt = Date.now() + i`; `writeBoard` one at a time; on error the board is removed, `handleWriteError(err, noop)`, and import stops. Finally the first imported board is opened.

---

## 7. Ordering and timing v1 relies on

| # | Behaviour | Lines |
|---|---|---|
| T1 | **Save debounce.** Every edit calls `scheduleSave`: `histTouch` (500 ms checkpoint), `dirty = true`, `flush` after 450 ms (restarted by each edit), status "Saving…". | 786–793 |
| T2 | **Single writer.** `flush` returns early when `mode === 'connecting'`, read-only or no board. If a write is in flight it sets `again` and returns; after the write, `again` triggers one more `flush`. `dirty = again` after a successful write of the current board. An unchanged body (`=== lastSavedJson`) skips the write. | 801–817 |
| T3 | **Retry.** Unknown write errors retry after 1.5–3 s through `retry`; `flush`'s retry only runs if still `dirty`. On error, `finally` still runs `again` → `flush` immediately. | 812–815, 818–823 |
| T4 | **`flushNow`** (board switch) clears the debounce, flushes if dirty, then polls `writing` every 40 ms. `deleteBoard` of the current board discards pending edits instead (`dirty = false`) and waits the same way. | 824–828, 2690 |
| T5 | **Remote changes are deferred** while `dirty`, `writing` or `interacting()`: the latest body is parked in `pendingRemote` (newer snapshots overwrite it) and applied by `maybeApplyPending`. Callers: end of `flush`, of every drag/resize/annotate/connect gesture, `endLabelEdit`, `closeTagPop`, tag remove, and `focusout` of `#cards`/`#frames` via `setTimeout(0)`. Not called after marquee, pan, filter or board-panel actions. | 846–850, 3007 |
| T6 | **`interacting()`** = any drag/resize/pin drag/connect, an open tag popover, or focus inside `#cards` (any element, including buttons such as `.check` that keep focus after a click in some browsers) or on `#link-label-input`. Focus on a `.frame-title` does not count. | 845 |
| T7 | **Remote filter.** A snapshot is ignored for the current board when the board is `unsaved`, when the snapshot `hasPendingWrites` (any pending write in the collection), or when `remoteBody(cur.data) === lastSavedJson`. | 3003–3006 |
| T8 | **`applyRemote` order:** `histCheckpoint` (commits local edits to undo) → replace `state`/`meta` → `lastSavedJson = currentBody()` → drop a dangling `selected` → `syncAll` (render, which can mutate frames and link sides) → `histRemote` (pushes the pre-remote snapshot, so undo can revert a remote change) → `renderBoardUI`. `multi`, `hoverCard`, `hoverLink`, `tidyUndo` are not reset. | 851–860 |
| T9 | **Rendering mutates `state`.** `linkGeom` → `ensureSides` fills missing `as`/`bs` (1392–1397); `renderFrames` writes frame `x/y/w/h` from the DOM (1460). Both happen inside `renderLinks`, which nearly every action calls. So `currentBody()` after a render can differ from the body just loaded; the difference is saved with the next edit, not immediately. | 1392, 1411, 1460, 1697 |
| T10 | **Pending write snapshots.** Because own writes arrive first with `hasPendingWrites: true` (skipped) and then confirmed, a `pendingRemote` parked before the write can be applied by `flush`'s `finally` and then replaced by the confirmed own write on the next snapshot (a visible flip). | 815, 3004–3008 |
| T11 | **History.** Checkpoints are taken 500 ms after the last edit (`histTouch`), at the start of `undo`/`redo`, and at the start of `applyRemote`. `histApply` runs `scheduleSave` with `histMuted` so applying a snapshot is not itself recorded, and sets `histSnap` from `snapState()` **after** `syncAll`. `undo`/`redo` keep a reference to `redoStack` across `histApply` and restore it. The undo button is enabled while a checkpoint is pending. | 2394–2459 |
| T12 | **View persistence** is debounced 300 ms per board via `applyView.t` with the board id captured at schedule time; the value is serialised at fire time. A board switch that restores a saved view cancels the previous board's pending write. | 869–870, 894 |
| T13 | **Thresholds:** card/group/frame drag 3 px, resize 2 px, pin gesture 4 px; link hover-out 260 ms; toast 9 s; flash pin 1.5 s; clean-images arm 5 s; card delete animation 150 ms; tidy animation 380 ms (0 with reduced motion); copy fallback 800 ms; snapshot warn 10 s. | 1094, 1582, 2001, 2026, 2080, 1680, 1986, 1081, 1262, 1339, 1954, 2245, 2979 |
| T14 | **Load-time order (TDZ).** `renderLinks` uses `labelsLayer` (const at 1792), `syncHistUI` uses `undoBtn` (2391), `renderFilter` uses `filterChips` etc. (2464). The first call of any of them is `syncAll()` at 3022, after all those consts exist. Any extracted module must also initialise DOM handles before the first render. | 1677, 2395, 2478, 3022 |
| T15 | **Capability order is unspecified.** `assetsCap` can still be `null` when `db` mode starts; adding an image then reports "needs edit access" until `use('assets')` resolves. | 1195, 3024–3026 |
| T16 | **`finishLoad` is not awaited** by `startLocal` or the snapshot handler. Snapshots that arrive while `openBoard` awaits `flushNow` see `currentId === null` and only refresh the board list. | 2972, 2995, 2657 |
| T17 | **Global Escape** runs after element handlers in the bubble phase: Escape in a card textarea first blurs it (2224), so the window handler sees `typing === false` and also clears the selection. `dragLine` and the label input stop propagation of their Escape. | 2224, 2869, 1817, 2153 |
| T18 | **Capture-phase `document` `pointerdown`** closes the tag popover and board panel before element handlers run. | 2384–2387 |
| T19 | **`clean()` key order** is part of the persisted string and of every `json === lastSavedJson` comparison (T2, T7). | 729, 752–753 |
