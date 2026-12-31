// "Paste picture" on touch screens (docs/proposals/duplicate-and-copy-image.md,
// 25D): a phone offers Paste only inside a text field, so a row opens one.
import { boardDoc, cardDoc, expect, test, type Tether } from './fixtures';
import { expectImageShown, pasteFiles, toastText, WIDE_PNG } from './helpers/media';

const VIEW = { 'tether-view-v2-b1': JSON.stringify({ x: 0, y: 0, k: 1 }) };
const board = boardDoc('Pics', 1, [cardDoc('c1', 1, 20, 500, 'One')]);
const boot = (tb: Tether) =>
  tb.boot({ localStorage: VIEW, claude: { db: { docs: { 'boards/b1': board } } } });

const row = (tb: Tether) => tb.page.locator('#paste-image');
const pop = (tb: Tether) => tb.page.locator('#paste-pop');
const box = (tb: Tether) => tb.page.locator('#paste-box');

async function openBox(tb: Tether): Promise<void> {
  await tb.expectEditable();
  await tb.page.locator('#filter-input').tap();
  await row(tb).tap();
  await expect(pop(tb)).toBeVisible();
}

test('with a mouse there is no such row, in the list or in search', async ({ tb }) => {
  await boot(tb);
  await tb.expectEditable();
  await tb.page.keyboard.press('Space');
  await expect(tb.page.locator('#add-image')).toBeVisible();
  await expect(row(tb)).toHaveCount(1);
  await expect(row(tb)).toBeHidden();
  await tb.page.keyboard.press('Space');
  await tb.page.keyboard.type('paste pic');
  await expect(tb.page.locator('#filter-menu')).toContainText('Nothing matches');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('the row opens the box; a pasted picture lands in the middle and closes it', async ({
    tb,
    page,
  }) => {
    const fake = await boot(tb);
    await tb.expectEditable();
    // Where a paste over the board would go: the box's must not.
    await page.mouse.move(60, 300);
    await openBox(tb);
    await expect(page.locator('#field-actions')).toBeHidden();
    const at = (await pop(tb).boundingBox())!;
    expect(at.x).toBeGreaterThanOrEqual(8);
    expect(at.x + at.width).toBeLessThanOrEqual(382);
    // Above the touch keyboard, which takes about the lower half.
    expect(at.y + at.height).toBeLessThan(422);

    await box(tb).tap();
    await expect(box(tb)).toBeFocused();
    await pasteFiles(tb, [WIDE_PNG]);
    await expect(pop(tb)).toBeHidden();
    await expect(tb.cards).toHaveCount(2);
    const id = tb.ids[0]!;
    await expectImageShown(tb, id, 160, 90);
    // The view's middle (195, 422), less half of 480 x (270 + 80).
    const image = { asset: 'asset-1', w: 160, h: 90 };
    await tb.expectSaved(
      'b1',
      boardDoc('Pics', 1, [
        cardDoc('c1', 1, 20, 500, 'One'),
        cardDoc(id, 2, -45, 247, '', { w: 480, image }),
      ]),
    );
    expect(await fake.assets()).toHaveLength(1);
  });

  test('a paste without a picture says so and keeps the box; typing changes nothing', async ({
    tb,
    page,
  }) => {
    const fake = await boot(tb);
    await openBox(tb);
    const text = await box(tb).textContent();
    await box(tb).tap();
    await page.keyboard.type('nd1');
    await expect(box(tb)).toHaveText(text!);
    await box(tb).evaluate((el) => {
      const clipboardData = new DataTransfer();
      clipboardData.setData('text/plain', 'words');
      el.dispatchEvent(
        new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }),
      );
    });
    await expect(toastText(tb)).toHaveText('There’s no picture to paste.');
    await expect(pop(tb)).toBeVisible();
    await expect(box(tb)).toHaveText(text!);
    await expect(tb.cards).toHaveCount(1);
    expect(await fake.writes()).toEqual([]);
  });

  test('Cancel, Esc and a press outside close it', async ({ tb, page }) => {
    await boot(tb);
    await openBox(tb);
    await page.locator('#paste-cancel').tap();
    await expect(pop(tb)).toBeHidden();
    await openBox(tb);
    await page.keyboard.press('Escape');
    await expect(pop(tb)).toBeHidden();
    await openBox(tb);
    await page.touchscreen.tap(195, 780);
    await expect(pop(tb)).toBeHidden();
    await expect(tb.cards).toHaveCount(1);
    await expect(page.locator('#toast')).toBeHidden();
  });

  test('a board that becomes view-only closes it and greys the row', async ({ tb }) => {
    const fake = await boot(tb);
    await openBox(tb);
    await fake.revoke();
    await tb.expectViewOnly();
    await expect(pop(tb)).toBeHidden();
    await expect(row(tb)).toBeDisabled();
  });
});
