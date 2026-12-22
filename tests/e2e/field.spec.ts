// The field at rest (docs/proposals/toolbar.md section 2, row 14B): what shapes
// the view is written in it - lens, Solo, then filters - on one line, and in
// full in the open list.
import { boardDoc, cardDoc, expect, test, type Tether } from './fixtures';
import { customTag, frameDoc } from './helpers/docs';
import { bootBoard, frameEl } from './helpers/editing';

const LONG = 'Waiting for the legal team to confirm the regional price wording';
const board = boardDoc(
  'Field',
  4,
  [
    cardDoc('c1', 1, 100, 200, 'One', { tags: [customTag('a', 'pricing', '#50946e')] }),
    cardDoc('c2', 2, 450, 200, 'Two', {
      tags: [customTag('b', 'pricing', '#50946e'), customTag('c', LONG, '#cb9434')],
    }),
    cardDoc('c3', 3, 800, 200, 'Three', {
      tags: [customTag('d', 'api', '#50946e'), customTag('e', 'research', '#50946e')],
    }),
  ],
  {
    frames: [
      frameDoc('f1', 'Beta', 80, 400, 304, 145, []),
      frameDoc('f2', 'Rest', 500, 400, 304, 145, []),
    ],
  },
);

const field = (tb: Tether) => tb.page.locator('#tag-filter');
const input = (tb: Tether) => tb.page.locator('#filter-input');
const lead = (tb: Tether) => tb.page.locator('#field-lead');
const more = (tb: Tether) => tb.page.locator('#filter-more');
const row = (tb: Tether) => tb.page.locator('#filter-menu .filter-showing');
/** The chips to be seen in the field, in order. */
const parts = (tb: Tether) =>
  field(tb)
    .locator('> .view-chip, #filter-chips > .view-chip')
    .evaluateAll((els) =>
      els.filter((e) => e.getClientRects().length).map((e) => e.textContent?.trim()),
    );
async function ring(tb: Tether, ...labels: string[]) {
  await input(tb).click();
  for (const l of labels) {
    await tb.page.keyboard.type(l.slice(0, 12));
    await tb.page.locator(`.filter-opt[data-key="custom:${l.toLowerCase()}"]`).click();
  }
  await tb.page.keyboard.press('Escape');
}
const lens = async (tb: Tether, name: string) => {
  await tb.act(tb.page.locator('#lens').getByRole('radio', { name, includeHidden: true }));
};
const solo = async (tb: Tether) => {
  await frameEl(tb, 'f1').click({ position: { x: 290, y: 130 } });
  await tb.page.keyboard.press('Shift+M');
};

test('with nothing set it has words and no icon; the magnifier comes with the search', async ({
  tb,
}) => {
  await bootBoard(tb, board);
  await expect(input(tb)).toHaveAttribute('placeholder', 'Do, find or show');
  await expect(lead(tb)).toBeHidden();
  await expect(more(tb)).toBeHidden();
  await expect(field(tb).locator('> svg')).toBeHidden();
  expect(await parts(tb)).toEqual([]);
  await input(tb).click();
  await expect(field(tb).locator('> svg')).toBeVisible();
  await expect(row(tb)).toHaveCount(0);
  await tb.page.keyboard.press('Escape');
  await expect(field(tb).locator('> svg')).toBeHidden();
});

test('lens, Solo and filters show in that order, and each × removes its part', async ({ tb }) => {
  await tb.page.setViewportSize({ width: 1600, height: 720 });
  await bootBoard(tb, board);
  await ring(tb, 'pricing');
  await solo(tb);
  await lens(tb, 'Focus');
  await expect(lead(tb)).toHaveText('Showing');
  await expect(lead(tb)).toBeVisible();
  expect(await parts(tb)).toEqual(['Focus', 'Solo: Beta', 'pricing']);
  await expect(tb.page.locator('#filter-count')).toHaveText('2 cards');

  await tb.page.locator('#lens-end').click();
  expect(await parts(tb)).toEqual(['Solo: Beta', 'pricing']);
  await expect(tb.page.locator('#lens [data-lens="all"]')).toHaveAttribute('aria-checked', 'true');
  await tb.page.locator('#solo-end').click();
  expect(await parts(tb)).toEqual(['pricing']);
  await tb.page.locator('#filter-chips .chip-x').click();
  expect(await parts(tb)).toEqual([]);
  await expect(lead(tb)).toBeHidden();
});

test('a lens kept from last time is written in the field at load', async ({ tb }) => {
  await tb.page.addInitScript(() => localStorage.setItem('tether-lens', 'current'));
  await bootBoard(tb, board);
  expect(await parts(tb)).toEqual(['Current']);
});

test('one line: a long value stops at 140 px, the rest folds into +N, which opens the list', async ({
  tb,
  page,
}) => {
  await page.setViewportSize({ width: 1600, height: 720 });
  await bootBoard(tb, board);
  const size = await field(tb).boundingBox();
  expect(size?.width).toBe(480);
  await ring(tb, LONG, 'pricing', 'api', 'research');
  await lens(tb, 'Focus');
  const long = page.locator('#filter-chips .view-chip').first();
  expect((await long.boundingBox())?.width).toBe(140);
  await expect(long).toHaveAttribute('title', 'Custom: ' + LONG);
  const shown = await parts(tb);
  expect(shown.slice(0, 2)).toEqual(['Focus', LONG]);
  expect(shown.length).toBeLessThan(5);
  await expect(more(tb)).toHaveText('+' + (5 - shown.length));
  expect(await field(tb).boundingBox()).toEqual(size); // it never grows or wraps
  expect(await field(tb).evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);

  // A narrower window folds more, and a wider one shows them again.
  await page.setViewportSize({ width: 900, height: 720 });
  await expect.poll(async () => (await parts(tb)).length).toBeLessThan(shown.length);
  await page.setViewportSize({ width: 1600, height: 720 });
  await expect.poll(() => parts(tb)).toEqual(shown);

  await more(tb).click();
  await expect(input(tb)).toBeFocused();
  expect(await parts(tb)).toEqual([]); // they are in the list now, in full
  await expect(row(tb).locator('.tag-label')).toHaveText([
    'Focus',
    LONG,
    'pricing',
    'api',
    'research',
  ]);
  await expect(row(tb)).toContainText('any of');
  expect(
    await row(tb)
      .locator('.tag-label')
      .evaluateAll((els) => els.every((e) => e.scrollWidth <= e.clientWidth)),
  ).toBe(true);
});

test('at 1280 px a chip is whole, and the list keeps its text inside', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await ring(tb, 'pricing');
  await lens(tb, 'Focus');
  const whole = (e: Element) => e.scrollWidth <= e.clientWidth;
  expect((await parts(tb))[0]).toBe('Focus');
  expect(await page.locator('#lens-name').evaluate(whole)).toBe(true);
  await input(tb).click();
  expect(await page.locator('#filter-menu .filter-foot').evaluate(whole)).toBe(true);
});

test('the list’s Showing row removes any part and stays open', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await ring(tb, 'pricing', 'api');
  await solo(tb);
  await lens(tb, 'Current');
  await input(tb).click();
  const labels = row(tb).locator('.tag-label');
  await expect(labels).toHaveText(['Current', 'Solo: Beta', 'pricing', 'api']);
  await row(tb).getByRole('button', { name: 'Remove api' }).click();
  await expect(labels).toHaveText(['Current', 'Solo: Beta', 'pricing']);
  await expect(row(tb)).not.toContainText('any of'); // one filter needs no "any of"
  await row(tb).getByRole('button', { name: 'Remove Current' }).click();
  await row(tb).getByRole('button', { name: 'Remove Solo: Beta' }).click();
  await expect(labels).toHaveText(['pricing']);
  await expect(input(tb)).toBeFocused();
  await row(tb).getByRole('button', { name: 'Remove pricing' }).click();
  await expect(row(tb)).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await parts(tb)).toEqual([]);
});

test('leaving the search drops its text, so the field says only what the view shows', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board);
  await ring(tb, 'pricing');
  await input(tb).click();
  await page.keyboard.type('zz');
  await page.mouse.click(900, 650);
  await expect(input(tb)).toHaveValue('');
  expect(await parts(tb)).toEqual(['pricing']);
});

test('names from the board are text, never markup', async ({ tb }) => {
  const label = '<img src=x onerror=alert(1)>';
  await bootBoard(
    tb,
    boardDoc(
      'X',
      1,
      [cardDoc('c1', 1, 100, 200, 'One', { tags: [customTag('a', label, '#50946e')] })],
      {
        frames: [frameDoc('f1', label, 80, 400, 304, 145, [])],
      },
    ),
  );
  await input(tb).click();
  await tb.page.locator('.filter-opt').first().click();
  await expect(row(tb).locator('.tag-label')).toHaveText([label]);
  await tb.page.keyboard.press('Escape');
  await solo(tb);
  await input(tb).click();
  await expect(row(tb).locator('.tag-label')).toHaveText(['Solo: ' + label, label]);
  await expect(field(tb).locator('img')).toHaveCount(0);
});
