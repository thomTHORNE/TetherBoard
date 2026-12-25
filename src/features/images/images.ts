// Image cards: reading and shrinking image files, storing them (artifact
// assets in db mode, localStorage data URLs otherwise), adding image cards
// from the file picker, paste and drop, the image half of export/import, and
// "Clean up images" (docs/architecture/modules.md section 5.9). Pins and the
// rendering of an image card stay with pins.
import type { Card, Point } from '../../schema/types';
import { IMG_W } from '../../schema/constants';
import { IMG_KEY } from '../../schema/keys';
import { canEdit, currentBody, store } from '../../store/store';
import { syncAll, toWorld } from '../canvas/canvas';
import { hideToast, showToast } from '../shell/shell';
import { ioNote } from '../io/io';
import { scheduleSave } from '../persistence/persistence';
import { query } from '../../util/dom';
import { uid } from '../../util/id';
import { isRecord } from '../../util/guards';
import { lsGet } from '../../util/storage';
import { plural } from '../../util/text';

/** Inside Claude a GIF is kept whole up to this size: redrawn, it would lose its animation. */
const MAX_GIF_BYTES = 10 * 1024 * 1024;

// Private feature state (section 4): the armed "Click again" timer of
// "Clean up images" (v1's `cleanArm`). Null when not armed.
let cleanArm: ReturnType<typeof setTimeout> | null = null;
// v1 looked #viewport up once at load; the markup is static, so looking it up
// once on first use finds the same element.
let viewportEl: HTMLElement | null = null;

function viewport(): HTMLElement {
  viewportEl ??= query('#viewport', HTMLElement);
  return viewportEl;
}

/** An Error carrying the `code` the add-image toast branches on. */
function codedError(message: string, code: string): Error {
  return Object.assign(new Error(message), { code });
}

/** The image's URL: the stored data URL for a `local:` asset ('' if gone), the blob path otherwise. */
export function assetUrl(asset: string): string {
  if (!asset) return '';
  if (asset.indexOf('local:') === 0) return lsGet(IMG_KEY + asset.slice(6)) || '';
  return '/_blob/' + encodeURIComponent(asset);
}

/** The blob as a base64 data URL; an untyped blob is labelled image/png. */
export async function blobToDataUrl(b: Blob): Promise<string> {
  const u = new Uint8Array(await b.arrayBuffer());
  let bin = '';
  // In chunks, to stay under the engine's argument-count limit. v1 used
  // fromCharCode.apply; the spread passes the same arguments.
  for (let i = 0; i < u.length; i += 0x8000)
    bin += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return 'data:' + (b.type || 'image/png') + ';base64,' + btoa(bin);
}

/** The blob a base64 data URL holds; without a media type it is image/png. */
export function dataUrlToBlob(d: string): Blob {
  const i = d.indexOf(','),
    head = d.slice(5, i),
    bin = atob(d.slice(i + 1));
  const u = new Uint8Array(bin.length);
  for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
  return new Blob([u], { type: head.split(';')[0] || 'image/png' });
}

/**
 * The file as it will be stored, with its pixel size. A small enough PNG,
 * JPEG, WebP or GIF is kept as it is; anything else is scaled down to the
 * mode's maximum width and re-encoded as WebP (the original if that fails).
 * In db mode a GIF is kept whatever its width, and over MAX_GIF_BYTES it throws
 * an error with code `gif_large`.
 */
export async function prepareImage(file: Blob): Promise<{ blob: Blob; w: number; h: number }> {
  // Local mode stores images in localStorage, so it keeps them smaller.
  const local = store.sync.mode !== 'db',
    maxW = local ? 1600 : 2400;
  const wholeGif = !local && file.type === 'image/gif';
  if (wholeGif && file.size > MAX_GIF_BYTES) throw codedError('gif too large', 'gif_large');
  const bmp = await createImageBitmap(file);
  let w = bmp.width,
    h = bmp.height;
  const scale = Math.min(1, maxW / w);
  if (
    wholeGif ||
    (scale === 1 &&
      file.size <= (local ? 400000 : 1500000) &&
      /^image\/(png|jpeg|webp|gif)$/.test(file.type))
  ) {
    if (bmp.close) bmp.close();
    return { blob: file, w, h };
  }
  w = Math.max(1, Math.round(w * scale));
  h = Math.max(1, Math.round(h * scale));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  // v1 called drawImage on the result directly and threw a TypeError here.
  if (!ctx) throw new TypeError('No 2d context');
  ctx.drawImage(bmp, 0, 0, w, h);
  if (bmp.close) bmp.close();
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', local ? 0.8 : 0.88));
  return { blob: blob || file, w, h };
}

/**
 * Stores the image and returns its asset id: the uploaded asset's id in db
 * mode, `local:<key>` for a data URL under `tether-img-<key>` otherwise.
 * Throws an error with code `no_assets` (db mode without asset access) or
 * `local_full` (localStorage refused it).
 */
export async function storeImage(blob: Blob): Promise<string> {
  if (store.sync.mode === 'db') {
    if (!store.assetsCap) throw codedError('no assets', 'no_assets');
    const r = await store.assetsCap.upload(blob);
    return r.id;
  }
  const key = uid(),
    data = await blobToDataUrl(blob);
  // Direct, not lsSet: a refused write must reach the caller as local_full.
  try {
    localStorage.setItem(IMG_KEY + key, data);
  } catch {
    throw codedError('full', 'local_full');
  }
  return 'local:' + key;
}

/** Characters of image data URLs in localStorage (0 if storage can't be read). */
function localImageBytes(): number {
  let n = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.indexOf(IMG_KEY) === 0) n += (localStorage.getItem(k) || '').length;
    }
  } catch {
    // Storage unavailable: count what was read so far, as v1 did.
  }
  return n;
}

/** Adds an image card with its top-left corner at world (x, y), selects it, focuses its title and saves. */
export function addImageCard(asset: string, w: number, h: number, x: number, y: number): Card {
  store.state.seq =
    Math.max(+store.state.seq || 0, ...store.state.cards.map((c) => c.num || 0)) + 1;
  // Key order is v1's and is persisted.
  const card: Card = {
    id: uid(),
    num: store.state.seq,
    x: Math.round(x),
    y: Math.round(y),
    w: IMG_W,
    title: '',
    desc: '',
    done: false,
    tags: [],
    image: { asset, w, h },
    marks: [],
    mseq: 0,
  };
  store.state.cards.push(card);
  store.selected = { type: 'card', id: card.id };
  syncAll();
  const el = store.cardEls.get(card.id);
  // syncAll has just created it; v1 read `.style` of it unchecked and would throw here.
  if (!el) throw new TypeError('Image card has no element');
  el.style.zIndex = String(++store.zTop);
  requestAnimationFrame(() => {
    // Every card element has a .title; v1 would throw here without one.
    const title = el.querySelector<HTMLElement>('.title');
    if (!title) throw new TypeError('Card element has no title');
    title.focus();
  });
  scheduleSave();
  return card;
}

/**
 * Adds an image card for each image file, centred on `at` (world) or on the
 * middle of the view, each next one 36 px further down and right. Files are
 * stored one after another; the first failure shows its toast and stops.
 */
export async function addImageFiles(files: Iterable<File>, at?: Point | null): Promise<void> {
  if (!canEdit() || !store.loaded) return;
  const list = [...files].filter((f) => f && /^image\//.test(f.type));
  if (!list.length) {
    showToast('That file isn\u2019t an image.', false);
    return;
  }
  if (store.sync.mode === 'db' && !store.assetsCap) {
    showToast('Adding images needs edit access to this board.', false);
    return;
  }
  let p = at;
  if (!p) {
    const r = viewport().getBoundingClientRect();
    p = toWorld(r.left + r.width / 2, r.top + r.height / 2);
  }
  let stilled = false;
  for (const file of list) {
    showToast('Adding image\u2026', false);
    try {
      const { blob, w, h } = await prepareImage(file);
      if (file.type === 'image/gif' && blob !== file) stilled = true;
      const asset = await storeImage(blob);
      const ch = Math.round((IMG_W * h) / w);
      addImageCard(asset, w, h, p.x - IMG_W / 2, p.y - ch / 2 - 40);
      p = { x: p.x + 36, y: p.y + 36 };
      hideToast();
    } catch (err) {
      // Read once, as v1 does; anything can be thrown here.
      // v1-quirk: a DOMException (createImageBitmap on an SVG) has a numeric
      // legacy `code`, and the toast shows that number in brackets.
      const code: unknown = err && (err as { code?: unknown }).code;
      showToast(
        code === 'gif_large'
          ? 'That GIF is over 10 MB, the largest a board can take.'
          : code === 'local_full'
            ? 'This browser\u2019s image storage is full. The online board has room for more images.'
            : code === 'rate_limited'
              ? 'Too many uploads at once. Try again in a moment.'
              : 'Couldn\u2019t add that image' + (code ? ' (' + code + ')' : '') + '.',
        false,
      );
      return;
    }
  }
  const notes: string[] = [];
  if (stilled)
    notes.push(
      'That GIF is too large to stay animated in this browser\u2019s storage, so it was added as a still picture.',
    );
  if (store.sync.mode !== 'db' && localImageBytes() > 3e6)
    notes.push(
      'Images now use over 3 MB of this browser\u2019s storage. The online board has room for more.',
    );
  if (notes.length) showToast(notes.join(' '), false);
}

/**
 * The images the boards' cards use, as data URLs keyed by asset id, for an
 * export. `missing` counts images that couldn't be read.
 */
export async function collectImages(
  list: readonly { cards?: readonly Card[] }[],
): Promise<{ images: Record<string, string>; missing: number }> {
  const ids = new Set<string>();
  list.forEach((b) =>
    (b.cards || []).forEach((c) => {
      if (c.image && c.image.asset) ids.add(c.image.asset);
    }),
  );
  const out: Record<string, string> = {};
  let missing = 0;
  for (const id of ids) {
    try {
      if (id.indexOf('local:') === 0) {
        const d = lsGet(IMG_KEY + id.slice(6));
        if (d) out[id] = d;
        else missing++;
      } else {
        const r = await fetch(assetUrl(id));
        if (r.ok) out[id] = await blobToDataUrl(await r.blob());
        else missing++;
      }
    } catch {
      missing++;
    }
  }
  return { images: out, missing };
}

/**
 * Stores an export's images and maps each old asset id to its new one. Skips
 * entries that aren't image data URLs, images this store already has (a db
 * asset that answers HEAD, a local key that exists) and images that fail.
 */
export async function importImages(images: unknown): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!isRecord(images)) return map;
  for (const id of Object.keys(images)) {
    const data = images[id];
    if (typeof data !== 'string' || data.indexOf('data:image/') !== 0) continue;
    try {
      if (store.sync.mode === 'db' && id.indexOf('local:') !== 0) {
        const r = await fetch(assetUrl(id), { method: 'HEAD' });
        if (r.ok) continue;
      }
      if (store.sync.mode !== 'db' && id.indexOf('local:') === 0 && lsGet(IMG_KEY + id.slice(6)))
        continue;
      map.set(id, await storeImage(dataUrlToBlob(data)));
    } catch {
      // A failed image is left out; its cards keep the old id.
    }
  }
  return map;
}

/**
 * "Clean up images": finds stored images no board, the open board or the
 * undo/redo history mentions. The first click arms the button for 5 s; a
 * second click while armed deletes them.
 */
export async function cleanImages(btn: HTMLElement): Promise<void> {
  if (store.readOnly) return;
  const used = new Set<string>();
  const scan = (str: unknown): void => {
    // `"asset":"` is 9 characters; slice(9, -1) leaves the id.
    (String(str).match(/"asset":"([^"]+)"/g) || []).forEach((x) => used.add(x.slice(9, -1)));
  };
  store.boards.forEach((b) => scan(JSON.stringify(b.data || {})));
  scan(currentBody());
  // v1-quirk: history.snap (the last checkpoint) isn't scanned. Until the
  // deletion of an image card is checkpointed (500 ms later) the board that
  // still has it exists only there, so a clean-up in that window (once the
  // save has also dropped it) deletes an asset Undo still needs.
  store.history.undo.concat(store.history.redo).forEach(scan);
  // Asset ids in db mode, localStorage keys otherwise.
  let unused: string[] = [];
  if (store.sync.mode === 'db') {
    if (!store.assetsCap) {
      ioNote('Cleaning up images needs edit access.', 'error');
      return;
    }
    let res;
    try {
      res = await store.assetsCap.list();
    } catch {
      ioNote('Couldn\u2019t list the stored images.', 'error');
      return;
    }
    unused = ((res && res.assets) || []).map((a) => a.id).filter((id) => !used.has(id));
  } else {
    // Direct, not through util/storage: a throw midway keeps the keys found so far.
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf(IMG_KEY) === 0 && !used.has('local:' + k.slice(IMG_KEY.length)))
          unused.push(k);
      }
    } catch {
      // Storage unavailable: clean what was found so far.
    }
  }
  if (!unused.length) {
    ioNote('No unused images.');
    return;
  }
  if (!cleanArm) {
    btn.textContent =
      'Delete ' + plural(unused.length, 'unused image', 'unused images') + '? Click again';
    cleanArm = setTimeout(() => {
      cleanArm = null;
      btn.textContent = 'Clean up images';
    }, 5000);
    return;
  }
  clearTimeout(cleanArm);
  cleanArm = null;
  btn.textContent = 'Clean up images';
  let n = 0;
  for (const id of unused) {
    try {
      if (store.sync.mode === 'db') {
        // v1 called delete on store.assetsCap unchecked: without it the TypeError
        // was caught here and the image not counted.
        if (!store.assetsCap) throw new TypeError('No asset access');
        await store.assetsCap.delete(id);
      } else localStorage.removeItem(id);
      n++;
    } catch {
      // Not deleted, not counted.
    }
  }
  ioNote('Deleted ' + plural(n, 'unused image', 'unused images') + '.');
}

/** Registers the "Clean up images" button (v1 registered it in the export/import section). */
export function initCleanImages(): void {
  const btn = query('#clean-images', HTMLElement);
  btn.addEventListener('click', () => void cleanImages(btn));
}

function hasFiles(e: DragEvent): e is DragEvent & { dataTransfer: DataTransfer } {
  return !!e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
}

/**
 * Registers the Image button and file picker, the pointer tracking that paste
 * uses, paste, and drag-and-drop onto the canvas. Call it after initCanvas,
 * so this viewport pointermove runs after the canvas one, as in v1.
 */
export function initImages(): void {
  const vp = viewport();
  const fileInput = query('#image-file', HTMLInputElement);
  query('#add-image', HTMLElement).addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => {
    const files = [...(fileInput.files || [])];
    fileInput.value = '';
    if (files.length) void addImageFiles(files);
  });
  // The last pointer position over the canvas: a pasted image goes there.
  // v1-quirk: the viewport covers the whole window, so moving onto the toolbar
  // keeps the last canvas position and a later paste lands there (bugs.md bug 41).
  vp.addEventListener('pointermove', (e) => {
    store.lastClient = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener('paste', (e) => {
    const a = document.activeElement;
    if (a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT')) return;
    const items = [...((e.clipboardData && e.clipboardData.items) || [])];
    const files = items
      .filter((i) => i.kind === 'file' && /^image\//.test(i.type))
      .map((i) => i.getAsFile())
      .filter((f): f is File => !!f);
    if (!files.length || !canEdit() || !store.loaded) return;
    e.preventDefault();
    const r = vp.getBoundingClientRect();
    const last = store.lastClient;
    const inside =
      last && last.x >= r.left && last.x <= r.right && last.y >= r.top && last.y <= r.bottom;
    void addImageFiles(files, inside && last ? toWorld(last.x, last.y) : null);
  });
  vp.addEventListener('dragover', (e) => {
    if (!hasFiles(e) || !canEdit()) return;
    e.preventDefault();
    vp.classList.add('drop-image');
  });
  vp.addEventListener('dragleave', (e) => {
    if (e.target === vp) vp.classList.remove('drop-image');
  });
  vp.addEventListener('drop', (e) => {
    vp.classList.remove('drop-image');
    if (!hasFiles(e) || !canEdit()) return;
    e.preventDefault();
    void addImageFiles(e.dataTransfer.files, toWorld(e.clientX, e.clientY));
  });
}
