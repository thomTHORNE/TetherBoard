// Copying an image card's picture (docs/proposals/duplicate-and-copy-image.md
// section 2): the Copy button, Ctrl/Cmd+C and the number's menu; where the
// clipboard refuses, Save picture. The clipboard is a stand-in in the page:
// it records what is written, or refuses, or never answers.
import type { Page } from '@playwright/test';
import { boardDoc, cardDoc, expect, KEYS, test, type Tether } from './fixtures';
import { linkDoc } from './helpers/docs';
import { ORIGIN_VIEW } from './helpers/editing';
import { assetSeed, dataUrl, TALL_JPG, toastText, WIDE_PNG } from './helpers/media';

type Copied = { type: string; w: number; h: number };
type Answer = 'ok' | 'refuse' | 'silent' | 'missing';

/** Replaces the page's clipboard; `copied` reads what reached it. */
async function fakeClipboard(page: Page, answer: Answer = 'ok'): Promise<void> {
  await page.addInitScript((how) => {
    const log: unknown[] = [];
    Object.assign(window, { copied: log });
    const write = async (items: ClipboardItem[]): Promise<void> => {
      if (how === 'refuse') throw new DOMException('no', 'NotAllowedError');
      if (how === 'silent') return new Promise(() => {});
      const type = items[0]!.types[0]!;
      const bmp = await createImageBitmap(await items[0]!.getType(type));
      log.push({ type, w: bmp.width, h: bmp.height });
    };
    const clipboard = how === 'missing' ? undefined : { write };
    Object.defineProperty(navigator, 'clipboard', { value: clipboard, configurable: true });
  }, answer);
}
const copied = (page: Page) =>
  page.evaluate(() => (window as unknown as { copied: Copied[] }).copied);

const wide = cardDoc('i1', 1, 100, 200, 'Photo', {
  w: 480,
  image: { asset: 'a1', w: 160, h: 90 },
  marks: [{ id: 'p1', n: 1, x: 0.5, y: 0.5, note: 'here' }],
});
const tall = cardDoc('i2', 2, 700, 200, 'Tall', { w: 200, image: { asset: 'a2', w: 90, h: 160 } });
const text = cardDoc('c3', 3, 1000, 200, 'Text', { desc: 'some words' });
const board = boardDoc('Pics', 1, [wide, tall, text], { links: [linkDoc('l1', 'i1', 'c3')] });
const VIEW = { [KEYS.viewPrefix + 'b1']: ORIGIN_VIEW, [KEYS.last]: 'b1' };
const items = [assetSeed('a1', WIDE_PNG), assetSeed('a2', TALL_JPG)];

const boot = (tb: Tether, doc = board, more: object = {}) =>
  tb.boot({
    localStorage: VIEW,
    claude: { db: { docs: { 'boards/b1': doc } }, assets: { items }, ...more },
  });
const copyBtn = (tb: Tether, id: string) => tb.card(id).locator('.img-copy');
const saveBtn = (tb: Tether) => tb.page.locator('#toast-save');

test('the Copy button puts the picture on the clipboard as a PNG in its own size', async ({
  tb,
  page,
}) => {
  await fakeClipboard(page);
  const fake = await boot(tb);
  await tb.card('i1').hover();
  await expect(copyBtn(tb, 'i1')).toHaveText('Copy');
  await copyBtn(tb, 'i1').click();
  await expect(toastText(tb)).toHaveText('Picture copied');
  await expect(saveBtn(tb)).toBeHidden();
  // A stored JPEG becomes a PNG too.
  await copyBtn(tb, 'i2').click();
  await expect
    .poll(() => copied(page))
    .toEqual([
      { type: 'image/png', w: 160, h: 90 },
      { type: 'image/png', w: 90, h: 160 },
    ]);
  expect(await fake.writes()).toEqual([]);
});

test('Ctrl+C copies the selected image card, and only that', async ({ tb, page }) => {
  await fakeClipboard(page);
  await boot(tb);
  await tb.selectCard('c3');
  await page.keyboard.press('ControlOrMeta+c');
  await tb.selectCard('i1');
  // Selected text stays the browser's to copy.
  await tb
    .card('c3')
    .locator('.desc-view')
    .evaluate((el) => getSelection()!.selectAllChildren(el));
  await page.keyboard.press('ControlOrMeta+c');
  await page.evaluate(() => getSelection()!.removeAllRanges());
  await tb.title('i1').click();
  await page.keyboard.press('ControlOrMeta+c');
  // Esc leaves the title and the selection.
  await page.keyboard.press('Escape');
  expect(await copied(page)).toEqual([]);
  await expect(page.locator('#toast')).toBeHidden();
  await tb.selectCard('i1');
  await page.keyboard.press('ControlOrMeta+c');
  await expect(toastText(tb)).toHaveText('Picture copied');
  expect(await copied(page)).toEqual([{ type: 'image/png', w: 160, h: 90 }]);
  // With Ctrl, C doesn't open the comments.
  await expect(page.locator('#comments')).toBeHidden();
});

test('the number menu has Copy picture on image cards only', async ({ tb, page }) => {
  await fakeClipboard(page);
  await boot(tb);
  const menu = page.locator('#status-menu');
  await tb.card('c3').locator('.card-num').click();
  await expect(menu.getByRole('menuitem')).toHaveText([/^Copy reference/, /^Duplicate/]);
  await page.keyboard.press('Escape');
  await tb.card('i2').locator('.card-num').click();
  await menu.getByRole('menuitem', { name: 'Copy picture' }).click();
  await expect(toastText(tb)).toHaveText('Picture copied');
  expect(await copied(page)).toEqual([{ type: 'image/png', w: 90, h: 160 }]);
});

test('it works on a locked and on a view-only board', async ({ tb, page }) => {
  await fakeClipboard(page);
  const fake = await boot(tb, { ...board, lock: true });
  await tb.card('i1').hover();
  await expect(tb.card('i1').locator('.annot-btn')).toBeHidden();
  await copyBtn(tb, 'i1').click();
  await expect.poll(() => copied(page)).toHaveLength(1);
  await expect(page.locator('#lock-note')).toBeHidden();
  await fake.revoke();
  await tb.expectViewOnly();
  await tb.selectCard('i1');
  await page.keyboard.press('ControlOrMeta+c');
  await expect.poll(() => copied(page)).toHaveLength(2);
  await copyBtn(tb, 'i1').click();
  await expect.poll(() => copied(page)).toHaveLength(3);
});

for (const how of ['refuse', 'silent', 'missing'] as const) {
  test(`a clipboard that is "${how}" offers Save picture, which saves the stored file`, async ({
    tb,
    page,
  }) => {
    await fakeClipboard(page, how);
    const fake = await boot(tb);
    await tb.card('i2').hover();
    await copyBtn(tb, 'i2').click();
    await expect(toastText(tb)).toHaveText('Copying pictures is blocked here.');
    await saveBtn(tb).click();
    await expect(page.locator('#toast')).toBeHidden();
    await expect
      .poll(async () => (await fake.saves()).map((f) => [f.filename, f.outcome]))
      .toEqual([['card-2.jpg', 'saved']]);
  });
}

test('a save the user declines says nothing; one that fails says so', async ({ tb, page }) => {
  await fakeClipboard(page, 'refuse');
  const fake = await boot(tb);
  await tb.card('i1').hover();
  await copyBtn(tb, 'i1').click();
  await fake.failNext({ op: 'downloads.save', code: 'declined' });
  await saveBtn(tb).click();
  await expect(page.locator('#toast')).toBeHidden();
  await copyBtn(tb, 'i1').click();
  await fake.failNext({ op: 'downloads.save', code: 'unavailable' });
  await saveBtn(tb).click();
  await expect(toastText(tb)).toHaveText('Saving isn’t available in this view.');
  await expect(saveBtn(tb)).toBeHidden();
});

test('inside Claude without downloads, no save is offered', async ({ tb, page }) => {
  await fakeClipboard(page, 'refuse');
  await boot(tb, board, { capabilities: { downloads: null } });
  await tb.card('i1').hover();
  await copyBtn(tb, 'i1').click();
  await expect(toastText(tb)).toHaveText('Copying pictures is blocked here.');
  await expect(saveBtn(tb)).toBeHidden();
});

test('outside Claude: a local picture is copied, or saved as a download', async ({ tb, page }) => {
  await fakeClipboard(page, 'refuse');
  const local = boardDoc('Pics', 1, [
    cardDoc('i1', 1, 100, 200, 'Photo', { w: 480, image: { asset: 'local:k1', w: 160, h: 90 } }),
  ]);
  await tb.boot({
    claude: { absent: true },
    localStorage: {
      ...VIEW,
      [KEYS.boards]: JSON.stringify({ boards: { b1: local } }),
      'tether-img-k1': dataUrl(WIDE_PNG),
    },
  });
  await tb.card('i1').hover();
  await copyBtn(tb, 'i1').click();
  const download = page.waitForEvent('download');
  await saveBtn(tb).click();
  expect((await download).suggestedFilename()).toBe('card-1.png');
});

test('a picture that is gone has no Copy button, and Ctrl+C says so', async ({
  tb,
  page,
  errors,
}) => {
  errors.expect(/Failed to load resource: .*404/);
  await fakeClipboard(page);
  await boot(tb, board, { assets: { items: [] } });
  await expect(tb.card('i1').locator('.img-box')).toHaveClass(/\bbroken\b/);
  await expect(copyBtn(tb, 'i1')).toBeHidden();
  await tb.selectCard('i1');
  await page.keyboard.press('ControlOrMeta+c');
  await expect(toastText(tb)).toHaveText('That picture couldn’t be read.');
  await expect(saveBtn(tb)).toBeHidden();
});
