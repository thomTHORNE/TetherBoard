// Helpers for the image, pin, export/import and desktop specs: test files,
// the ways a user hands files to the page (file chooser, paste, drop), image
// box geometry for pins, and the board panel's I/O row. Plain functions that
// take `tb` first (fixtures.ts header, "Extending").

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';
import type { Locator } from '@playwright/test';
import { expect, KEYS, type Tether } from '../fixtures';

// ---------------------------------------------------------------- test files

/** A file as the page receives it. */
export type TestFile = { name: string; mimeType: string; buffer: Buffer };

const ASSET_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '../assets');

const asset = (name: string, mimeType: string): TestFile => ({
  name,
  mimeType,
  buffer: readFileSync(resolve(ASSET_DIR, name)),
});

/** 160 x 90 PNG, 4 coloured quadrants and a dark disc (429 bytes). */
export const WIDE_PNG = asset('wide.png', 'image/png');
/** 90 x 160 JPEG. */
export const TALL_JPG = asset('tall.jpg', 'image/jpeg');
/** An SVG image (createImageBitmap can't decode SVG blobs). */
export const NOTE_SVG = asset('note.svg', 'image/svg+xml');
/** A text file: not an image. */
export const NOTES_TXT = asset('notes.txt', 'text/plain');

/** The file's bytes as a data URL, as v1's blobToDataUrl writes it. */
export const dataUrl = (f: TestFile): string =>
  'data:' + f.mimeType + ';base64,' + f.buffer.toString('base64');

/** A seed for the fake's asset store (`claude.assets.items`). */
export const assetSeed = (
  id: string,
  f: TestFile,
): { id: string; contentType: string; base64: string } => ({
  id,
  contentType: f.mimeType,
  base64: f.buffer.toString('base64'),
});

/** Encodes an RGB PNG (filter 0, no interlace). `pixel` returns [r, g, b]. */
export function makePng(
  name: string,
  w: number,
  h: number,
  pixel: (x: number, y: number) => [number, number, number],
): TestFile {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  let o = 0;
  for (let y = 0; y < h; y++) {
    raw[o++] = 0;
    for (let x = 0; x < w; x++) {
      const [r, g, b] = pixel(x, y);
      raw[o++] = r;
      raw[o++] = g;
      raw[o++] = b;
    }
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const buffer = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  return { name, mimeType: 'image/png', buffer };
}

/** Deterministic noise, so a PNG barely compresses (for the size limits). */
export function noisePng(name: string, w: number, h: number): TestFile {
  let a = 7;
  const next = (): number => {
    a = (Math.imul(a, 1103515245) + 12345) >>> 0;
    return (a >>> 16) & 0xff;
  };
  return makePng(name, w, h, () => [next(), next(), next()]);
}

/** A looping two-frame GIF (blue, then red), padded with comment blocks to `size` bytes. */
export function animatedGif(name: string, w: number, h: number, size = 0): TestFile {
  const u16 = (n: number): number[] => [n & 255, n >> 8];
  const frame = (colour: number): Buffer => {
    // 3-bit codes, with a clear code before the table would need a fourth bit.
    const codes: number[] = [];
    for (let i = 0; i < w * h; i++) {
      if (i % 2 === 0) codes.push(4);
      codes.push(colour);
    }
    codes.push(5);
    const bits = Buffer.alloc(Math.ceil((codes.length * 3) / 8));
    codes.forEach((c, i) => {
      for (let b = 0; b < 3; b++)
        if (c & (1 << b)) bits[(i * 3 + b) >> 3]! |= 1 << ((i * 3 + b) & 7);
    });
    const blocks: Buffer[] = [];
    for (let i = 0; i < bits.length; i += 255) {
      const part = bits.subarray(i, i + 255);
      blocks.push(Buffer.from([part.length]), part);
    }
    return Buffer.concat([
      Buffer.from([0x21, 0xf9, 4, 0, ...u16(10), 0, 0]),
      Buffer.from([0x2c, 0, 0, 0, 0, ...u16(w), ...u16(h), 0, 2]),
      ...blocks,
      Buffer.from([0]),
    ]);
  };
  const head = Buffer.concat([
    Buffer.from('GIF89a', 'latin1'),
    Buffer.from([...u16(w), ...u16(h), 0x91, 0, 0]),
    Buffer.from([0, 0, 255, 255, 0, 0, 0, 255, 0, 255, 255, 255]),
    Buffer.from([0x21, 0xff, 11]),
    Buffer.from('NETSCAPE2.0', 'latin1'),
    Buffer.from([3, 1, 0, 0, 0]),
  ]);
  const body = Buffer.concat([frame(0), frame(1)]);
  // One comment extension: 0x21 0xfe, blocks of up to 255 bytes, 0.
  let pad = Math.max(0, size - head.length - body.length - 1 - 3);
  const comment: Buffer[] = [];
  while (pad > 0) {
    let n = Math.min(pad - 1, 255);
    // Never leave a single byte: a block needs its length and some data.
    if (pad - n - 1 === 1) n--;
    comment.push(Buffer.from([n]), Buffer.alloc(n, 0x61));
    pad -= n + 1;
  }
  const buffer = Buffer.concat([
    head,
    ...(size ? [Buffer.from([0x21, 0xfe]), ...comment, Buffer.from([0])] : []),
    body,
    Buffer.from([0x3b]),
  ]);
  return { name, mimeType: 'image/gif', buffer };
}

// ---------------------------------------------------------------- giving files to the page

/** Adds images with the toolbar's Image button and the file chooser. */
export async function chooseImages(tb: Tether, files: TestFile[]): Promise<void> {
  const chooser = tb.page.waitForEvent('filechooser');
  await tb.act('#add-image');
  await (await chooser).setFiles(files);
}

type WireFile = { name: string; mimeType: string; base64: string };
const wire = (files: TestFile[]): WireFile[] =>
  files.map((f) => ({ name: f.name, mimeType: f.mimeType, base64: f.buffer.toString('base64') }));

/** Pastes files as Ctrl+V would: a `paste` ClipboardEvent carrying them,
 * dispatched at the focused element (the platform's target). Playwright can't
 * put files on the system clipboard, so the event is built in the page. */
export async function pasteFiles(tb: Tether, files: TestFile[]): Promise<void> {
  await tb.page.evaluate((list) => {
    const dt = new DataTransfer();
    for (const f of list) {
      const bin = atob(f.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      dt.items.add(new File([bytes], f.name, { type: f.mimeType }));
    }
    const ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(ev);
  }, wire(files));
}

/** Drags files from outside the browser and drops them at client (x, y):
 * `dragover` then `drop` on the element under the point, with the files in
 * the DataTransfer (Playwright's mouse can't carry OS files). Returns whether
 * the viewport showed its drop highlight during the dragover. */
export async function dropFiles(
  tb: Tether,
  x: number,
  y: number,
  files: TestFile[],
): Promise<boolean> {
  return tb.page.evaluate(
    ({ list, x, y }) => {
      const dt = new DataTransfer();
      for (const f of list) {
        const bin = atob(f.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        dt.items.add(new File([bytes], f.name, { type: f.mimeType }));
      }
      const target = document.elementFromPoint(x, y) ?? document.body;
      const init = { dataTransfer: dt, clientX: x, clientY: y, bubbles: true, cancelable: true };
      target.dispatchEvent(new DragEvent('dragenter', init));
      target.dispatchEvent(new DragEvent('dragover', init));
      const lit = document.getElementById('viewport')?.classList.contains('drop-image') ?? false;
      target.dispatchEvent(new DragEvent('drop', init));
      return lit;
    },
    { list: wire(files), x, y },
  );
}

// ---------------------------------------------------------------- what is shown

export const toastText = (tb: Tether): Locator => tb.page.locator('#toast-text');
export const ioMsg = (tb: Tether): Locator => tb.page.locator('#io-msg');

/** The card's image element. */
export const cardImg = (tb: Tether, id: string): Locator => tb.card(id).locator('.img-box img');

/** Waits until the card's image has loaded and decoded with these natural
 * dimensions, and the box doesn't show "Image unavailable". */
export async function expectImageShown(
  tb: Tether,
  id: string,
  w: number,
  h: number,
): Promise<void> {
  const box = tb.card(id).locator('.img-box');
  await expect(box).toBeVisible();
  await expect(box).not.toHaveClass(/\bbroken\b/);
  await expect
    .poll(() =>
      cardImg(tb, id).evaluate((img) => {
        const i = img as HTMLImageElement;
        return i.complete ? [i.naturalWidth, i.naturalHeight] : null;
      }),
    )
    .toEqual([w, h]);
}

/** The `src` of the card's image. */
export const imgSrc = (tb: Tether, id: string): Promise<string> =>
  cardImg(tb, id).evaluate((img) => (img as HTMLImageElement).getAttribute('src') ?? '');

// ---------------------------------------------------------------- pins

/** The client point at fractions (fx, fy) of the card's image box. */
export async function boxPoint(
  tb: Tether,
  cardId: string,
  fx: number,
  fy: number,
): Promise<{ x: number; y: number }> {
  const b = await tb.card(cardId).locator('.img-box').boundingBox();
  if (!b) throw new Error(`card ${cardId} has no image box`);
  return { x: b.x + fx * b.width, y: b.y + fy * b.height };
}

/** A pin's element on the image. */
export const pin = (tb: Tether, cardId: string, pinId: string): Locator =>
  tb.card(cardId).locator(`.pins .pin[data-pin="${pinId}"]`);

/** A pin's note row under the image. */
export const note = (tb: Tether, cardId: string, pinId: string): Locator =>
  tb.card(cardId).locator(`.pin-notes .pn[data-pin="${pinId}"]`);

/** Pin numbers as shown on the image, in DOM order. */
export const pinNumbers = (tb: Tether, cardId: string): Promise<string[]> =>
  tb.card(cardId).locator('.pins .pin .pin-n').allTextContents();

/** The centre of a pin's number badge (what a user grabs). */
export async function pinBadgePoint(
  tb: Tether,
  cardId: string,
  pinId: string,
): Promise<{ x: number; y: number }> {
  const b = await pin(tb, cardId, pinId).locator('.pin-n').boundingBox();
  if (!b) throw new Error(`pin ${pinId} has no badge`);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Presses at `from`, moves to `to` in steps and releases. */
export async function drag(
  tb: Tether,
  from: { x: number; y: number },
  to: { x: number; y: number },
  steps = 8,
): Promise<void> {
  await tb.page.mouse.move(from.x, from.y);
  await tb.page.mouse.down();
  await tb.page.mouse.move(to.x, to.y, { steps });
  await tb.page.mouse.up();
}

// ---------------------------------------------------------------- links

/** The client point at fraction `at` of a link's hit path (from end a). */
export async function linkPointAt(
  tb: Tether,
  linkId: string,
  at = 0.5,
): Promise<{ x: number; y: number }> {
  return tb.page.locator(`#links-back .link-hit[data-link="${linkId}"]`).evaluate((el, at) => {
    const path = el as SVGPathElement;
    const p = path.getPointAtLength(path.getTotalLength() * at);
    const m = path.getScreenCTM();
    if (!m) throw new Error('link path has no CTM');
    return { x: p.x * m.a + p.y * m.c + m.e, y: p.x * m.b + p.y * m.d + m.f };
  }, at);
}

/** Clicks a connection at fraction `at` of its path (a point not under a
 * card: cards are drawn above connections) to select it; its toolbar appears. */
export async function selectLinkAt(tb: Tether, linkId: string, at = 0.5): Promise<void> {
  const p = await linkPointAt(tb, linkId, at);
  await tb.page.mouse.click(p.x, p.y);
  await expect(tb.page.locator('#link-tools')).toHaveClass(/\bshow\b/);
}

// ---------------------------------------------------------------- board panel I/O

/** Clicks "Export all boards" (opens the board panel first). */
export async function clickExport(tb: Tether): Promise<void> {
  await tb.openBoardPanel();
  await tb.page.locator('#export-boards').click();
}

/** Imports a file through "Import file" and the file chooser. */
export async function importFile(tb: Tether, file: TestFile): Promise<void> {
  await tb.openBoardPanel();
  const chooser = tb.page.waitForEvent('filechooser');
  await tb.page.locator('#import-label').click();
  await (await chooser).setFiles(file);
}

/** A JSON file to import. */
export const jsonFile = (name: string, value: unknown): TestFile => ({
  name,
  mimeType: 'application/json',
  buffer: Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)),
});

/** Clicks "Clean up images" (opens the board panel first). */
export async function clickCleanImages(tb: Tether): Promise<void> {
  await tb.openBoardPanel();
  await tb.page.locator('#clean-images').click();
}

// ---------------------------------------------------------------- view

export type View = { x: number; y: number; k: number };

/** The view v1 fits an empty board to at 1280 x 720 (fitAll, no cards). */
export const EMPTY_VIEW: View = { x: 508, y: 300, k: 1 };

/** localStorage seed that pins board `id`'s view, so v1 restores it at once
 * instead of fitting the view in a later animation frame. */
export const viewSeed = (id: string, view: View = EMPTY_VIEW): Record<string, string> => ({
  [KEYS.viewPrefix + id]: JSON.stringify(view),
});

/** Waits until the canvas shows `view`: v1 fits a board without a stored
 * view in requestAnimationFrame, after the board is already shown. */
export async function expectView(tb: Tether, view: View = EMPTY_VIEW): Promise<void> {
  await expect(tb.page.locator('#world')).toHaveCSS(
    'transform',
    `matrix(${view.k}, 0, 0, ${view.k}, ${view.x}, ${view.y})`,
  );
}

// ---------------------------------------------------------------- local storage

/** Fills this origin's localStorage with a filler item until only about
 * `room` characters are left, so the next larger write fails with a quota
 * error. Returns the filler key. */
export async function fillLocalStorage(tb: Tether, room: number): Promise<string> {
  const key = 'e2e-filler';
  await tb.page.evaluate(
    ({ key, room }) => {
      localStorage.removeItem(key);
      let lo = 0;
      let hi = 16 * 1024 * 1024;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        try {
          localStorage.setItem(key, 'x'.repeat(mid));
          lo = mid;
        } catch {
          hi = mid - 1;
        }
      }
      localStorage.setItem(key, 'x'.repeat(Math.max(0, lo - room)));
    },
    { key, room },
  );
  return key;
}
