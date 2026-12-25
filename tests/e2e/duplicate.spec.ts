// Duplicating cards (docs/proposals/duplicate-and-copy-image.md section 1):
// D, the number's menu and the action list. What a copy keeps is pinned in
// tests/unit/duplicate/; here, that the board shows and saves it.
import { boardDoc, cardDoc, expect, test, type Tether } from './fixtures';
import { frameDoc, linkDoc } from './helpers/docs';
import { BOARD, bootBoard, shiftClickCard } from './helpers/editing';
import { toastText } from './helpers/media';

const c1 = cardDoc('c1', 1, 100, 200, 'One', { desc: 'text' });
const c2 = cardDoc('c2', 2, 500, 200, 'Two');
const plain = boardDoc('Plan', 1, [c1, c2]);
const copyOf1 = (tb: Tether) => cardDoc(tb.ids[0]!, 3, 124, 224, 'One', { desc: 'text' });
const withCopy = (tb: Tether) => boardDoc('Plan', 1, [c1, c2, copyOf1(tb)]);
const undo = (tb: Tether) => tb.page.locator('#undo');

test('D copies the selected card, selects the copy and types nowhere; one undo removes it', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, plain);
  await tb.selectCard('c1');
  await page.keyboard.press('d');
  await expect(tb.cards).toHaveCount(3);
  await expect(tb.card(tb.ids[0]!)).toHaveClass(/\bselected\b/);
  await expect(tb.card('c1')).not.toHaveClass(/\bselected\b/);
  await expect(page.locator('#cards textarea:focus')).toHaveCount(0);
  await tb.expectSaved(BOARD, withCopy(tb));
  await page.keyboard.press('ControlOrMeta+z');
  await expect(tb.cards).toHaveCount(2);
  await expect(undo(tb)).toBeDisabled();
  await tb.expectSaved(BOARD, plain);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await tb.expectSaved(BOARD, withCopy(tb));
});

test('D again copies the copy, and the copies are there after a reload', async ({ tb, page }) => {
  await bootBoard(tb, plain);
  await tb.selectCard('c1');
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  await tb.expectSaved(
    BOARD,
    boardDoc('Plan', 1, [
      c1,
      c2,
      copyOf1(tb),
      cardDoc(tb.ids[1]!, 4, 148, 248, 'One', { desc: 'text' }),
    ]),
  );
  await tb.waitForSaved();
  await tb.reload();
  await expect(tb.cards).toHaveCount(4);
});

test('a group keeps its links and joins the frame, and is one undo step', async ({ tb, page }) => {
  const frame = frameDoc('f1', 'Group', 80, 150, 304, 200, ['c1']);
  await bootBoard(
    tb,
    boardDoc('Plan', 1, [c1, c2, cardDoc('c3', 3, 500, 500, 'Three')], {
      frames: [frame],
      links: [linkDoc('l1', 'c1', 'c2', 'both', { label: 'why' }), linkDoc('l2', 'c2', 'c3')],
    }),
  );
  await tb.selectCard('c1');
  await shiftClickCard(tb, 'c2');
  await page.keyboard.press('d');
  await expect(tb.cards).toHaveCount(5);
  await expect(page.locator('#cards .card.multi')).toHaveCount(2);
  await expect(page.locator('#links-back .link-hit')).toHaveCount(3);
  await tb.waitForSaved();
  const doc = await tb.fake.serverDoc('boards/' + BOARD);
  expect(doc).toMatchObject({
    frames: [{ id: 'f1', cards: ['c1', tb.ids[0]] }],
    links: [{ id: 'l1' }, { id: 'l2' }, { a: tb.ids[0], b: tb.ids[1], dir: 'both', label: 'why' }],
  });
  await page.keyboard.press('ControlOrMeta+z');
  await expect(tb.cards).toHaveCount(3);
  await expect(undo(tb)).toBeDisabled();
});

test("the number's menu copies its own card, by click and by D, whatever is selected", async ({
  tb,
  page,
}) => {
  await bootBoard(tb, plain);
  await tb.selectCard('c2');
  const menu = page.locator('#status-menu');
  await tb.card('c1').locator('.card-num').click();
  await menu.getByRole('menuitem', { name: 'Duplicate' }).click();
  await expect(menu).toBeHidden();
  await tb.expectSaved(BOARD, withCopy(tb));
  await tb.selectCard('c2');
  await tb.card('c1').locator('.card-num').click();
  await page.keyboard.press('d');
  await expect(menu).toBeHidden();
  await expect(tb.cards).toHaveCount(4);
  await expect(tb.title(tb.ids[1]!)).toHaveValue('One');
});

test('Space, D runs the row; with no card selected it asks for one', async ({ tb, page }) => {
  await bootBoard(tb, plain);
  await page.keyboard.press('Space');
  await page.keyboard.press('d');
  await expect(toastText(tb)).toHaveText('Select a card to duplicate.');
  expect(await tb.fake.writes()).toEqual([]);
  await tb.selectCard('c1');
  await page.keyboard.press('Space');
  await page.keyboard.press('d');
  await tb.expectSaved(BOARD, withCopy(tb));
});

test('D typed in a title is a letter, and Ctrl+D is left to the browser', async ({ tb, page }) => {
  await bootBoard(tb, plain);
  await tb.typeTitle('c1', 'd');
  await expect(tb.title('c1')).toHaveValue('Oned');
  await page.keyboard.press('Escape');
  await tb.selectCard('c1');
  await page.keyboard.press('ControlOrMeta+d');
  await expect(tb.cards).toHaveCount(2);
});

test('a locked board shows the lock note, a view-only board does nothing', async ({ tb, page }) => {
  await bootBoard(tb, { ...plain, lock: true });
  await tb.selectCard('c1');
  await page.keyboard.press('d');
  await expect(page.locator('#lock-note')).toBeVisible();
  await expect(page.locator('#duplicate')).toBeDisabled();
  await expect(tb.cards).toHaveCount(2);
  await tb.fake.revoke();
  await tb.expectViewOnly();
  await page.keyboard.press('d');
  await expect(tb.cards).toHaveCount(2);
  expect(await tb.fake.writes()).toEqual([]);
});
