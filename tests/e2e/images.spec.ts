// Image cards: adding images (Image button + file chooser, paste, drop), where
// the bytes go (db mode: the assets capability, served at /_blob/<id>; local
// mode: a `tether-img-<key>` data URL), the size limits and storage warnings,
// errors, resizing, a view without `assets`, and reloads (v1-map §2.5,
// modules.md §5.9).
//
// Geometry: boards are opened with a stored view (508, 300, k 1), the view v1
// fits an empty board to, so the viewport centre (640, 360) is world (132, 60).
// (Without a stored view v1 fits it in a later animation frame, after the
// board shows.) v1 centres a new image card (w 480, height 480·h/w) on the
// point, 40 px up.
import { crc32 } from 'node:zlib';
import { boardDoc, cardDoc, expect, FIXED_NOW, KEYS, STATUS, test } from './fixtures';
import { toast } from './helpers/editing';
import {
  animatedGif,
  assetSeed,
  cardImg,
  chooseImages,
  dataUrl,
  dropFiles,
  expectImageShown,
  expectView,
  fillLocalStorage,
  imgSrc,
  makePng,
  NOTE_SVG,
  type TestFile,
  NOTES_TXT,
  noisePng,
  pasteFiles,
  TALL_JPG,
  toastText,
  viewSeed,
  WIDE_PNG,
} from './helpers/media';

/** The PNG padded with one ancillary chunk (before IEND) to exactly `size`
 * bytes; the pixels are untouched. */
function padPng(f: TestFile, size: number): TestFile {
  const iend = f.buffer.length - 12;
  const data = size - f.buffer.length - 12;
  if (data < 0) throw new Error('png already larger than ' + size);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data);
  const body = Buffer.concat([Buffer.from('prVt', 'latin1'), Buffer.alloc(data, 0x61)]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  const buffer = Buffer.concat([
    f.buffer.subarray(0, iend),
    len,
    body,
    crc,
    f.buffer.subarray(iend),
  ]);
  return { ...f, buffer };
}

/** The JPEG padded with COM segments (right after SOI) to exactly `size` bytes. */
function padJpeg(f: TestFile, size: number): TestFile {
  let rem = size - f.buffer.length;
  if (rem < 0) throw new Error('jpeg already larger than ' + size);
  const parts: Buffer[] = [f.buffer.subarray(0, 2)];
  while (rem > 0) {
    let n = Math.min(rem, 65537); // marker 2 + length 2 + up to 65533 data
    if (rem - n > 0 && rem - n < 4) n -= 4;
    const seg = Buffer.alloc(n, 0x61);
    seg[0] = 0xff;
    seg[1] = 0xfe;
    seg.writeUInt16BE(n - 2, 2);
    parts.push(seg);
    rem -= n;
  }
  parts.push(f.buffer.subarray(2));
  return { ...f, buffer: Buffer.concat(parts) };
}

const TOAST = {
  notImage: 'That file isn’t an image.',
  noAssets: 'Adding images needs edit access to this board.',
  full: 'This browser’s image storage is full. The online board has room for more images.',
  rateLimited: 'Too many uploads at once. Try again in a moment.',
  over3mb:
    'Images now use over 3 MB of this browser’s storage. The online board has room for more.',
};

/** An empty board, opened with the empty-board view (header). */
const pics = boardDoc('Pics', 1);
const dbPics = { 'boards/b1': pics };
const VIEW = viewSeed('b1');
const localPics = { [KEYS.boards]: JSON.stringify({ boards: { b1: pics } }), ...VIEW };

/** An image card as addImageCard makes it, in clean()'s key order. */
const imageCard = (
  id: string,
  num: number,
  x: number,
  y: number,
  asset: string,
  w: number,
  h: number,
) => cardDoc(id, num, x, y, '', { w: 480, image: { asset, w, h } });

/** Solid-colour PNG (compresses to almost nothing). */
const solidPng = (name: string, w: number, h: number) => makePng(name, w, h, () => [56, 125, 201]);

test.describe('db mode: images go to the assets capability', () => {
  test('Image button: uploads the file as is, stores the asset id, shows /_blob/<id>', async ({
    tb,
  }) => {
    const fake = await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
    await tb.expectEditable();
    await chooseImages(tb, [WIDE_PNG]);
    const id = tb.ids[0];
    await tb.expectSaved(
      'b1',
      boardDoc('Pics', 1, [imageCard(id, 1, -108, -115, 'asset-1', 160, 90)]),
    );
    // A PNG under 1.5 MB and 2400 px is uploaded unchanged.
    expect(await fake.assets()).toEqual([
      { id: 'asset-1', contentType: 'image/png', sizeBytes: WIDE_PNG.buffer.length },
    ]);
    expect(await fake.assetBase64('asset-1')).toBe(WIDE_PNG.buffer.toString('base64'));
    expect(await imgSrc(tb, id)).toBe('/_blob/asset-1');
    await expectImageShown(tb, id, 160, 90);
    await expect(tb.card(id)).toHaveClass(/\bhas-image\b/);
    await expect(tb.card(id)).toHaveClass(/\bselected\b/);
    await expect(tb.card(id)).toHaveCSS('width', '480px');
    await expect(tb.card(id).locator('.img-box')).toHaveCSS('aspect-ratio', '160 / 90');
    await expect(tb.title(id)).toBeFocused();
    await expect(toast(tb)).toBeHidden();
    await expect(tb.card(id).locator('.annot-btn')).toHaveText('Annotate');
    await tb.waitForSaved();
    expect((await fake.writes()).map((w) => [w.path, w.status])).toEqual([
      ['boards/b1', 'confirmed'],
    ]);
  });

  test('reload: the image card is still there and the image loads again', async ({ tb }) => {
    const fake = await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
    await chooseImages(tb, [TALL_JPG]);
    const id = tb.ids[0];
    // 90 x 160: height 853, so y = 60 - 426.5 - 40 = -406.5, rounded up.
    const saved = boardDoc('Pics', 1, [imageCard(id, 1, -108, -406, 'asset-1', 90, 160)]);
    await tb.expectSaved('b1', saved);
    await tb.waitForSaved();

    await tb.reload();
    await expect(tb.cards).toHaveCount(1);
    await expectImageShown(tb, id, 90, 160);
    expect(await imgSrc(tb, id)).toBe('/_blob/asset-1');
    tb.expectDoc(await fake.serverDocs('boards'), { b1: saved });
    expect(await fake.writes()).toEqual([]);
    expect(await fake.assets()).toEqual([
      { id: 'asset-1', contentType: 'image/jpeg', sizeBytes: TALL_JPG.buffer.length },
    ]);
  });

  test('paste over the canvas: the card is centred on the pointer', async ({ tb, page }) => {
    const fake = await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
    await page.mouse.move(300, 500); // world (-208, 200)
    await pasteFiles(tb, [WIDE_PNG]);
    const id = tb.ids[0];
    await tb.expectSaved(
      'b1',
      boardDoc('Pics', 1, [imageCard(id, 1, -448, 25, 'asset-1', 160, 90)]),
    );
    await expectImageShown(tb, id, 160, 90);
    expect(await fake.assetBase64('asset-1')).toBe(WIDE_PNG.buffer.toString('base64'));
  });

  test('paste before the pointer ever moved over the canvas: centred in the view', async ({
    tb,
  }) => {
    const fake = await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
    await tb.expectEditable();
    await pasteFiles(tb, [WIDE_PNG]);
    const id = tb.ids[0];
    // View centre (640, 360) is world (132, 60): x = 132 - 240, y = 60 - 135 - 40.
    await tb.expectSaved(
      'b1',
      boardDoc('Pics', 1, [imageCard(id, 1, -108, -115, 'asset-1', 160, 90)]),
    );
    expect(await fake.assetBase64('asset-1')).toBe(WIDE_PNG.buffer.toString('base64'));
  });

  test('paste when the pointer was last seen outside the canvas: centred in the view', async ({
    tb,
    page,
  }) => {
    await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
    await tb.expectEditable();
    await page.mouse.move(1000, 600); // over the canvas: remembered
    await page.setViewportSize({ width: 800, height: 600 }); // now outside it
    await pasteFiles(tb, [WIDE_PNG]);
    const id = tb.ids[0];
    // View centre (400, 300) is world (-108, 0): x = -108 - 240, y = 0 - 135 - 40.
    await tb.expectSaved(
      'b1',
      boardDoc('Pics', 1, [imageCard(id, 1, -348, -175, 'asset-1', 160, 90)]),
    );
  });

  test('dragleave clears the drop highlight only when it comes from the canvas itself', async ({
    tb,
    page,
  }) => {
    await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
    await tb.expectEditable();
    const state = await page.evaluate(() => {
      const vp = document.getElementById('viewport') as HTMLElement;
      const dt = new DataTransfer();
      dt.items.add(new File(['x'], 'a.png', { type: 'image/png' }));
      const init = { dataTransfer: dt, bubbles: true, cancelable: true };
      const has = (): boolean => vp.classList.contains('drop-image');
      vp.dispatchEvent(new DragEvent('dragover', init));
      const lit = has();
      (document.getElementById('world') as HTMLElement).dispatchEvent(
        new DragEvent('dragleave', init),
      );
      const afterChild = has();
      vp.dispatchEvent(new DragEvent('dragleave', init));
      return [lit, afterChild, has()];
    });
    expect(state).toEqual([true, true, false]);
  });

  test('paste while typing in a card is left to the text field: nothing is added', async ({
    tb,
  }) => {
    const fake = await tb.boot({
      localStorage: VIEW,
      claude: {
        db: { docs: { 'boards/b1': boardDoc('Pics', 1, [cardDoc('c1', 1, 0, 0, 'Hi')]) } },
      },
    });
    // The card scales in from .97 for 0.2 s: clicked before that ends, the
    // title's middle is up to half a pixel lower and the card lands at y -144.
    await expect(tb.card('c1')).not.toHaveClass(/\benter\b/);
    await tb.title('c1').click();
    await pasteFiles(tb, [WIDE_PNG]);
    // Then paste again with nothing focused: this one is taken.
    await tb.leaveField();
    await pasteFiles(tb, [WIDE_PNG]);
    await expect(tb.cards).toHaveCount(2);
    expect(await fake.assets()).toHaveLength(1);
    // Placed at the last pointer position over the canvas: the middle of the
    // title that was clicked, client (639, 330) = world (131, 30).
    expect(await tb.cardIds()).toEqual(['c1', tb.ids[0]]);
    await tb.expectSaved(
      'b1',
      boardDoc('Pics', 1, [
        cardDoc('c1', 1, 0, 0, 'Hi'),
        imageCard(tb.ids[0], 2, -109, -145, 'asset-1', 160, 90),
      ]),
    );
  });

  test('drop two files: a card per file, the second 36 px further down and right', async ({
    tb,
    page,
  }) => {
    const fake = await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
    expect(await dropFiles(tb, 700, 400, [WIDE_PNG, TALL_JPG])).toBe(true); // world (192, 100)
    const [a, b] = [tb.ids[0], tb.ids[1]];
    await tb.expectSaved(
      'b1',
      boardDoc('Pics', 1, [
        imageCard(a, 1, -48, -75, 'asset-1', 160, 90),
        // (228, 136): y = 136 - 853 / 2 - 40 = -330.5, rounded up.
        imageCard(b, 2, -12, -330, 'asset-2', 90, 160),
      ]),
    );
    await expect(page.locator('#viewport')).not.toHaveClass(/\bdrop-image\b/);
    expect((await fake.assets()).map((x) => [x.id, x.contentType])).toEqual([
      ['asset-1', 'image/png'],
      ['asset-2', 'image/jpeg'],
    ]);
    await expectImageShown(tb, a, 160, 90);
    await expectImageShown(tb, b, 90, 160);
    // The last card added is the selected one.
    await expect(tb.card(b)).toHaveClass(/\bselected\b/);
    await expect(tb.card(a)).not.toHaveClass(/\bselected\b/);
  });

  test('dropping a file that is not an image says so and adds nothing', async ({ tb }) => {
    const fake = await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
    await dropFiles(tb, 700, 400, [NOTES_TXT]);
    await expect(toastText(tb)).toHaveText(TOAST.notImage);
    await expect(toast(tb)).toBeVisible();
    await expect(tb.page.locator('#toast-undo')).toBeHidden();
    await expect(tb.cards).toHaveCount(0);
    expect(await fake.assets()).toEqual([]);
    expect(await fake.writes()).toEqual([]);
  });

  test('an image the browser cannot decode (SVG) fails with the DOMException code', async ({
    tb,
  }) => {
    const fake = await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
    await chooseImages(tb, [NOTE_SVG]);
    // v1-quirk: createImageBitmap rejects an SVG blob with InvalidStateError,
    // whose legacy DOMException `code` is 11; v1 shows that number as the
    // error code in the toast.
    await expect(toastText(tb)).toHaveText('Couldn’t add that image (11).');
    await expect(tb.cards).toHaveCount(0);
    expect(await fake.assets()).toEqual([]);
  });

  for (const [code, text] of [
    ['rate_limited', TOAST.rateLimited],
    ['unavailable', 'Couldn’t add that image (unavailable).'],
  ] as const) {
    test(`an upload rejected with ${code} shows a toast and adds no card`, async ({ tb }) => {
      const fake = await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
      await fake.failNext({ op: 'assets.upload', code });
      // Two files: the failure stops the whole batch.
      await chooseImages(tb, [WIDE_PNG, TALL_JPG]);
      await expect(toastText(tb)).toHaveText(text);
      await expect(tb.cards).toHaveCount(0);
      expect(await fake.assets()).toEqual([]);
      expect(await fake.writes()).toEqual([]);
    });
  }

  test('wider than 2400 px: scaled to 2400 and re-encoded as WebP; 2400 exactly is kept', async ({
    tb,
  }) => {
    const fake = await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
    await chooseImages(tb, [solidPng('edge.png', 2400, 10)]);
    await expect(tb.cards).toHaveCount(1);
    await tb.leaveField();
    await chooseImages(tb, [solidPng('huge.png', 3000, 20)]);
    const [a, b] = [tb.ids[0], tb.ids[1]];
    await tb.expectSaved(
      'b1',
      boardDoc('Pics', 1, [
        // height round(480 * 10 / 2400) = 2: y = 60 - 1 - 40
        imageCard(a, 1, -108, 19, 'asset-1', 2400, 10),
        // 3000 x 20 → 2400 x 16; height 3: y = 60 - 1.5 - 40 = 18.5 → 19
        imageCard(b, 2, -108, 19, 'asset-2', 2400, 16),
      ]),
    );
    expect((await fake.assets()).map((x) => [x.id, x.contentType])).toEqual([
      ['asset-1', 'image/png'],
      ['asset-2', 'image/webp'],
    ]);
    await expectImageShown(tb, a, 2400, 10);
    await expectImageShown(tb, b, 2400, 16);
  });

  test('an image card whose asset is missing shows "Image unavailable"', async ({ tb, errors }) => {
    const card = cardDoc('i1', 1, 0, 0, 'Gone', {
      w: 480,
      image: { asset: 'asset-404', w: 160, h: 90 },
    });
    errors.expect(/Failed to load resource: .*404/);
    const fake = await tb.boot({
      claude: { db: { docs: { 'boards/b1': boardDoc('Pics', 1, [card]) } } },
    });
    const box = tb.card('i1').locator('.img-box');
    await expect(box).toHaveClass(/\bbroken\b/);
    await expect(box.locator('.img-msg')).toBeVisible();
    await expect(box.locator('.img-msg')).toHaveText('Image unavailable');
    expect(await imgSrc(tb, 'i1')).toBe('/_blob/asset-404');
    expect(await fake.writes()).toEqual([]);
  });

  test('asset ids are URL-encoded in the image address', async ({ tb }) => {
    const card = cardDoc('i1', 1, 0, 0, '', {
      w: 480,
      image: { asset: 'a b/c?d', w: 160, h: 90 },
    });
    await tb.boot({
      claude: {
        db: { docs: { 'boards/b1': boardDoc('Pics', 1, [card]) } },
        assets: { items: [assetSeed('a b/c?d', WIDE_PNG)] },
      },
    });
    expect(await imgSrc(tb, 'i1')).toBe('/_blob/a%20b%2Fc%3Fd');
    await expectImageShown(tb, 'i1', 160, 90);
  });
});

test.describe('db mode without the assets capability (not an editor)', () => {
  // v1-quirk: finishLoad enables #add-image whenever the board is editable,
  // without looking at the assets capability; only adding the image fails.
  test('the Image button stays enabled, adding says edit access is needed; existing images show', async ({
    tb,
    page,
  }) => {
    const card = cardDoc('i1', 1, 0, 0, 'Seeded', {
      w: 480,
      image: { asset: 'asset-1', w: 160, h: 90 },
    });
    const fake = await tb.boot({
      claude: {
        capabilities: { assets: null },
        db: { docs: { 'boards/b1': boardDoc('Pics', 1, [card]) } },
        assets: { items: [assetSeed('asset-1', WIDE_PNG)] },
      },
    });
    await tb.expectEditable();
    await expectImageShown(tb, 'i1', 160, 90);
    await chooseImages(tb, [TALL_JPG]);
    await expect(toastText(tb)).toHaveText(TOAST.noAssets);
    await pasteFiles(tb, [TALL_JPG]);
    await dropFiles(tb, 700, 400, [TALL_JPG]);
    await expect(toastText(tb)).toHaveText(TOAST.noAssets);
    await expect(tb.cards).toHaveCount(1);
    expect(await fake.assets()).toEqual([assetSeedRecord()]);
    expect(await fake.writes()).toEqual([]);
    // Annotating is board data, not an asset: it stays available.
    await tb.selectCard('i1');
    await expect(tb.card('i1').locator('.annot-btn')).toBeVisible();
    // Cleaning up images needs the capability too.
    await tb.openBoardPanel();
    await expect(page.locator('#clean-images')).toBeVisible();
    await page.locator('#clean-images').click();
    await expect(page.locator('#io-msg')).toHaveText('Cleaning up images needs edit access.');
    await expect(page.locator('#io-msg')).toHaveAttribute('data-kind', 'error');
  });
});

const assetSeedRecord = () => ({
  id: 'asset-1',
  contentType: 'image/png',
  sizeBytes: WIDE_PNG.buffer.length,
});

test.describe('local mode: images go to localStorage', () => {
  test('Image button: stores the data URL under tether-img-<key>, the card holds local:<key>', async ({
    tb,
  }) => {
    await tb.boot({ claude: { absent: true }, localStorage: localPics });
    await chooseImages(tb, [WIDE_PNG]);
    // storeImage takes the first id for the key, the card the second.
    const [key, id] = [tb.ids[0], tb.ids[1]];
    const saved = boardDoc('Pics', 1, [imageCard(id, 1, -108, -115, 'local:' + key, 160, 90)]);
    await tb.expectSaved('b1', saved);
    expect(await tb.localItem('tether-img-' + key)).toBe(dataUrl(WIDE_PNG));
    expect(await imgSrc(tb, id)).toBe(dataUrl(WIDE_PNG));
    await expectImageShown(tb, id, 160, 90);
    await tb.waitForSaved();
    expect(await tb.localKeys()).toEqual([
      KEYS.boards,
      'tether-img-' + key,
      KEYS.last,
      KEYS.viewPrefix + 'b1',
    ]);

    await tb.reload();
    await expectImageShown(tb, id, 160, 90);
    expect(await imgSrc(tb, id)).toBe(dataUrl(WIDE_PNG));
    expect(await tb.localItem(KEYS.boards)).toBe(JSON.stringify({ boards: { b1: saved } }));
  });

  test('a card whose local image is gone shows "Image unavailable"', async ({ tb }) => {
    const card = cardDoc('i1', 1, 0, 0, '', {
      w: 480,
      image: { asset: 'local:nope', w: 160, h: 90 },
    });
    await tb.boot({
      claude: { absent: true },
      localStorage: { [KEYS.boards]: JSON.stringify({ boards: { b1: boardDoc('P', 1, [card]) } }) },
    });
    await expect(tb.card('i1').locator('.img-box')).toHaveClass(/\bbroken\b/);
    expect(await imgSrc(tb, 'i1')).toBe('');
  });

  test('wider than 1600 px or over 400 KB: re-encoded as WebP (1600 px wide at most)', async ({
    tb,
  }) => {
    await tb.boot({ claude: { absent: true }, localStorage: localPics });
    const noisy = noisePng('noise.png', 380, 380);
    expect(noisy.buffer.length).toBeGreaterThan(400_000);
    await chooseImages(tb, [solidPng('wide.png', 2000, 10)]);
    await expect(tb.cards).toHaveCount(1);
    await tb.leaveField();
    await chooseImages(tb, [noisy]);
    await expect(tb.cards).toHaveCount(2);
    await tb.leaveField();
    await chooseImages(tb, [solidPng('edge.png', 1600, 10)]);
    const ids = tb.ids;
    await tb.expectSaved(
      'b1',
      boardDoc('Pics', 1, [
        // 2000 x 10 → 1600 x 8; height 2: y = 60 - 1 - 40
        imageCard(ids[1], 1, -108, 19, 'local:' + ids[0], 1600, 8),
        // 380 x 380, height 480: y = 60 - 240 - 40
        imageCard(ids[3], 2, -108, -220, 'local:' + ids[2], 380, 380),
        // 1600 exactly, small PNG: kept as is; height 3: y = 18.5 → 19
        imageCard(ids[5], 3, -108, 19, 'local:' + ids[4], 1600, 10),
      ]),
    );
    const types = await Promise.all(
      [0, 2, 4].map(async (i) => ((await tb.localItem('tether-img-' + ids[i])) ?? '').slice(0, 23)),
    );
    expect(types).toEqual([
      'data:image/webp;base64,',
      'data:image/webp;base64,',
      'data:image/png;base64,i',
    ]);
    await expectImageShown(tb, ids[1], 1600, 8);
    await expectImageShown(tb, ids[3], 380, 380);
    await expect(toast(tb)).toBeHidden();
  });

  for (const [seeded, warns] of [
    [3_000_000 - 100, true],
    [3_000_000 - 5_000, false],
  ] as const) {
    test(`with ${seeded} chars of images already stored the 3 MB warning is ${warns ? '' : 'not '}shown`, async ({
      tb,
    }) => {
      await tb.boot({
        claude: { absent: true },
        localStorage: { ...localPics, 'tether-img-old': 'x'.repeat(seeded) },
      });
      await chooseImages(tb, [WIDE_PNG]); // data URL: 594 chars
      await expect(tb.cards).toHaveCount(1);
      await tb.expectSaved(
        'b1',
        boardDoc('Pics', 1, [imageCard(tb.ids[1], 1, -108, -115, 'local:' + tb.ids[0], 160, 90)]),
      );
      if (warns) {
        await expect(toastText(tb)).toHaveText(TOAST.over3mb);
        await expect(toast(tb)).toBeVisible();
      } else {
        await expect(toast(tb)).toBeHidden();
      }
    });
  }

  test('storage full: the image is refused with a toast, nothing is stored', async ({ tb }) => {
    await tb.boot({ claude: { absent: true }, localStorage: localPics });
    const filler = await fillLocalStorage(tb, 200);
    await chooseImages(tb, [WIDE_PNG]);
    await expect(toastText(tb)).toHaveText(TOAST.full);
    await expect(tb.cards).toHaveCount(0);
    const keys = await tb.localKeys();
    expect(keys.filter((k) => k.startsWith('tether-img-'))).toEqual([]);
    expect(keys).toContain(filler);
    expect(await tb.localItem(KEYS.boards)).toBe(JSON.stringify({ boards: { b1: pics } }));
  });

  // bugs.md bug 4: lsSet swallows the quota error, so a board save that
  // didn't happen still reports "Saved in this browser".
  test('storage full: a board edit is not stored but shows as saved (bug 4)', async ({ tb }) => {
    const seeded = boardDoc('Pics', 1, [cardDoc('c1', 1, 0, 0, 'Hi')]);
    const stored = JSON.stringify({ boards: { b1: seeded } });
    await tb.boot({ claude: { absent: true }, localStorage: { [KEYS.boards]: stored } });
    await fillLocalStorage(tb, 200);
    await tb.title('c1').fill('x'.repeat(1_000));
    await expect(tb.status).toHaveText(STATUS.saving);
    await expect(tb.status).toHaveText(STATUS.savedLocal);
    expect(await tb.localItem(KEYS.boards)).toBe(stored);
  });
});

test.describe('resizing image cards', () => {
  // Stored view: world (0, 0) at client (-100, 100), zoom 1.
  const view = (id: string) => viewSeed(id, { x: -100, y: 100, k: 1 });

  test('an image card resizes up to 1400 px wide; the height follows its content', async ({
    tb,
    page,
  }) => {
    // The box's aspect ratio comes from the saved image size (1600 x 90), so
    // the card is wide but low enough for its handle to be on screen.
    const image = { asset: 'asset-1', w: 1600, h: 90 };
    const card = cardDoc('i1', 1, 0, 0, '', { w: 1300, image });
    const fake = await tb.boot({
      localStorage: view('b1'),
      claude: {
        db: { docs: { 'boards/b1': boardDoc('Pics', 1, [card]) } },
        assets: { items: [assetSeed('asset-1', WIDE_PNG)] },
      },
    });
    await expectImageShown(tb, 'i1', 160, 90);
    // Measured while the card still grows in, the handle would be missed.
    await tb
      .card('i1')
      .evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)).then(() => {}));
    const handle = await tb.card('i1').locator('.resize').boundingBox();
    if (!handle) throw new Error('no resize handle');
    const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 150, from.y - 300, { steps: 6 });
    await expect(tb.card('i1')).toHaveClass(/\bresizing\b/);
    await page.mouse.up();
    // Width capped at 1400 (IMG_MAX_W); the requested height was smaller than
    // the content, so on release h becomes the card's rendered height.
    await tb.expectSaved(
      'b1',
      boardDoc('Pics', 1, [cardDoc('i1', 1, 0, 0, '', { w: 1400, h: 192, image })]),
    );
    await expect(tb.card('i1')).toHaveCSS('width', '1400px');
    await expect(tb.card('i1')).not.toHaveClass(/\bresizing\b/);
    expect(await fake.writes()).toHaveLength(1);
  });

  // bugs.md bug 10: clean() caps the width at 1400 when the raw card has
  // an `image` member, even one it then drops. The card shows 1000 px wide;
  // the next save cleans the cleaned state (no image), capping it at 720.
  test('a card whose image was dropped keeps an image-card width until saved (bug 10)', async ({
    tb,
    page,
  }) => {
    const raw = {
      id: 'c1',
      x: 0,
      y: 0,
      title: 'Was an image',
      desc: '',
      done: false,
      tags: [],
      w: 1000,
      num: 1,
      image: { asset: '', w: 160, h: 90 },
    };
    const fake = await tb.boot({
      localStorage: view('b1'),
      claude: { db: { docs: { 'boards/b1': { ...boardDoc('Pics', 1), cards: [raw], seq: 1 } } } },
    });
    await expect(tb.card('c1')).toHaveCSS('width', '1000px');
    await expect(tb.card('c1').locator('.img-box')).toBeHidden();
    await expect(tb.card('c1')).not.toHaveClass(/\bhas-image\b/);
    await tb.typeTitle('c1', '!');
    await tb.expectSaved(
      'b1',
      boardDoc('Pics', 1, [cardDoc('c1', 1, 0, 0, 'Was an image!', { w: 720 })]),
    );
    // In the page the card is still 1000 px wide until it is reloaded.
    await expect(tb.card('c1')).toHaveCSS('width', '1000px');
    await tb.leaveField();

    // Resizing it clamps to the plain-card maximum, 720.
    const handle = await tb.card('c1').locator('.resize').boundingBox();
    if (!handle) throw new Error('no resize handle');
    const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x - 10, from.y + 5, { steps: 4 });
    await page.mouse.up();
    await expect(tb.card('c1')).toHaveCSS('width', '720px');
    await tb.expectSaved(
      'b1',
      boardDoc('Pics', 1, [cardDoc('c1', 1, 0, 0, 'Was an image!', { w: 720, h: 110 })]),
    );
    tb.expectDoc(await fake.serverDocs('boards'), {
      b1: boardDoc('Pics', 1, [cardDoc('c1', 1, 0, 0, 'Was an image!', { w: 720, h: 110 })]),
    });
  });
});

// prepareImage keeps a PNG/JPEG/WebP/GIF as is when it is within the width
// limit and `file.size <= 400000` (local) / `<= 1500000` (db); one byte more
// is redrawn and encoded as WebP. The files are padded to exact sizes.
const BOUNDS = [
  { mode: 'local', limit: 400_000 },
  { mode: 'db', limit: 1_500_000 },
] as const;
const PADDED = [
  {
    kind: 'PNG',
    make: (n: number) => padPng(solidPng('a.png', 160, 90), n),
    w: 160,
    h: 90,
    y: -115,
  },
  { kind: 'JPEG', make: (n: number) => padJpeg(TALL_JPG, n), w: 90, h: 160, y: -406 },
] as const;

for (const { mode, limit } of BOUNDS) {
  test.describe(`${mode} mode: the ${limit}-byte threshold`, () => {
    for (const p of PADDED) {
      for (const over of [false, true]) {
        const size = limit + (over ? 1 : 0);
        test(`${p.kind} of ${size} bytes is ${over ? 're-encoded to WebP' : 'stored as is'}`, async ({
          tb,
        }) => {
          const file = p.make(size);
          expect(file.buffer.length).toBe(size);
          const fake =
            mode === 'db'
              ? await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } })
              : await tb.boot({ claude: { absent: true }, localStorage: localPics });
          await chooseImages(tb, [file]);
          const [key, id] = mode === 'db' ? ['asset-1', tb.ids[0]] : [tb.ids[0], tb.ids[1]];
          await tb.expectSaved(
            'b1',
            boardDoc('Pics', 1, [
              imageCard(id, 1, -108, p.y, (mode === 'db' ? '' : 'local:') + key, p.w, p.h),
            ]),
          );
          // Same dimensions either way. The re-encoded bytes are not pinned
          // (only type), the kept ones are compared whole.
          if (mode === 'db') {
            const [a] = await fake.assets();
            if (over) expect(a.contentType).toBe('image/webp');
            else {
              expect(a).toEqual({ id: key, contentType: file.mimeType, sizeBytes: size });
              expect(await fake.assetBase64(key)).toBe(file.buffer.toString('base64'));
            }
          } else {
            const v = (await tb.localItem('tether-img-' + key)) ?? '';
            if (over) expect(v.slice(0, 23)).toBe('data:image/webp;base64,');
            else expect(v).toBe(dataUrl(file));
          }
          await expectImageShown(tb, id, p.w, p.h);
        });
      }
    }
  });
}

// Redrawn, a GIF loses its animation, so inside Claude it is kept whole up to
// 10 MB, whatever its width (docs/proposals/duplicate-and-copy-image.md, 25C).
test.describe('animated GIFs', () => {
  const MAX = 10 * 1024 * 1024;
  const stillNote =
    'That GIF is too large to stay animated in this browser’s storage, so it was added as a still picture.';

  for (const [what, w, h, size] of [
    ['of exactly 10 MB', 160, 90, MAX],
    ['wider than 2400 px', 2600, 20, 0],
  ] as const) {
    test(`db mode: a GIF ${what} is stored as is`, async ({ tb }) => {
      const gif = animatedGif('a.gif', w, h, size);
      if (size) expect(gif.buffer.length).toBe(size);
      const fake = await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
      await chooseImages(tb, [gif]);
      await expect(tb.cards).toHaveCount(1);
      await expectImageShown(tb, tb.ids[0]!, w, h);
      expect(await fake.assets()).toEqual([
        { id: 'asset-1', contentType: 'image/gif', sizeBytes: gif.buffer.length },
      ]);
      expect((await fake.assetBase64('asset-1')) === gif.buffer.toString('base64')).toBe(true);
      await expect(toast(tb)).toBeHidden();
    });
  }

  test('db mode: a GIF over 10 MB is not added, and the limit is given', async ({ tb }) => {
    const fake = await tb.boot({ localStorage: VIEW, claude: { db: { docs: dbPics } } });
    await chooseImages(tb, [animatedGif('a.gif', 160, 90, MAX + 1)]);
    await expect(toastText(tb)).toHaveText('That GIF is over 10 MB, the largest a board can take.');
    await expect(tb.cards).toHaveCount(0);
    expect(await fake.assets()).toEqual([]);
    expect(await fake.writes()).toEqual([]);
  });

  test('local mode: a small GIF is kept; a larger one becomes a still picture, and says so', async ({
    tb,
  }) => {
    await tb.boot({ claude: { absent: true }, localStorage: localPics });
    const small = animatedGif('a.gif', 160, 90, 400_000);
    await chooseImages(tb, [small]);
    await expect(tb.cards).toHaveCount(1);
    expect((await tb.localItem('tether-img-' + tb.ids[0])) === dataUrl(small)).toBe(true);
    await expect(toast(tb)).toBeHidden();
    await chooseImages(tb, [animatedGif('b.gif', 160, 90, 400_001)]);
    await expect(toastText(tb)).toHaveText(stillNote);
    await expect(tb.cards).toHaveCount(2);
    expect((await tb.localItem('tether-img-' + tb.ids[2]))?.slice(0, 16)).toBe('data:image/webp;');
  });
});

test('a new image card records the time it was added nowhere: createdAt is the board’s', async ({
  tb,
}) => {
  // Guard against a refactor stamping image cards or boards with Date.now().
  const fake = await tb.boot();
  await expectView(tb);
  await chooseImages(tb, [WIDE_PNG]);
  await tb.expectSaved(
    tb.ids[0],
    boardDoc('My first board', FIXED_NOW, [
      imageCard(tb.ids[1], 1, -108, -115, 'asset-1', 160, 90),
    ]),
  );
  expect(Object.keys(await fake.serverDocs('boards'))).toEqual([tb.ids[0]]);
  await expectImageShown(tb, tb.ids[1], 160, 90);
  await expect(cardImg(tb, tb.ids[1])).toHaveAttribute('alt', '');
});
