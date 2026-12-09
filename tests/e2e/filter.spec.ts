// The tag filter: the menu and its keyboard navigation, filtering by one or
// several tags, removing chips, number search ("#3" jumps to card 3) and
// clearing (v1-map §2.14; modules.md §5.11). Filtering is a view: nothing is
// saved and nothing enters undo.
import { boardDoc, cardDoc, expect, KEYS, test, type Tether } from './fixtures';
import { customTag, typeTag } from './helpers/docs';
import { addTag, BOARD, bootBoard } from './helpers/editing';

// ux appears twice ('ux' and 'UX '): one filter key, the first label wins.
const board = boardDoc('Filter', 1, [
  cardDoc('f1', 1, 100, 200, 'One', {
    tags: [typeTag('a', 'Risk'), customTag('b', 'ux', '#387dc9')],
  }),
  cardDoc('f2', 2, 450, 200, 'Two', {
    tags: [typeTag('c', 'Goal'), customTag('d', 'UX ', '#cf5148')],
  }),
  cardDoc('f3', 3, 800, 200, 'Three', { tags: [customTag('e', 'api', '#50946e')] }),
  cardDoc('f4', 4, 100, 420, 'Four'),
]);

const input = (tb: Tether) => tb.page.locator('#filter-input');
const menu = (tb: Tether) => tb.page.locator('#filter-menu');
const optionKeys = (tb: Tether) =>
  menu(tb)
    .locator('.filter-opt')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.key));
const activeKey = (tb: Tether) => menu(tb).locator('.filter-opt.on').getAttribute('data-key');
const chips = (tb: Tether) => tb.page.locator('#filter-chips .tag-label');
const matching = (tb: Tether) =>
  tb.page
    .locator('#cards .card.match')
    .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id));

async function expectNothingSaved(tb: Tether) {
  await expect(tb.status).toHaveText(tb.savedText);
  expect(await tb.fake.writes()).toEqual([]);
  await expect(tb.page.locator('#undo')).toBeDisabled();
}

test('the menu lists the board tags; arrows move, Enter adds, Backspace removes', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board);
  await expect(input(tb)).toHaveAttribute('placeholder', 'Filter by tag or #number');
  await input(tb).click();
  await expect(menu(tb)).toBeVisible();
  await expect(menu(tb).locator('h3')).toHaveText(['Type', 'Custom']);
  expect(await optionKeys(tb)).toEqual(['type:goal', 'type:risk', 'custom:api', 'custom:ux']);
  await expect(menu(tb).locator('.filter-opt .tag-label')).toHaveText([
    'Goal',
    'Risk',
    'api',
    'ux',
  ]);
  await expect(menu(tb).locator('.filter-opt small')).toHaveText(['1', '1', '1', '2']);
  expect(await activeKey(tb)).toBe('type:goal');

  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  expect(await activeKey(tb)).toBe('custom:api');
  await page.keyboard.press('ArrowUp');
  expect(await activeKey(tb)).toBe('type:risk');
  for (let i = 0; i < 5; i++) await page.keyboard.press('ArrowDown');
  expect(await activeKey(tb)).toBe('custom:ux'); // stops at the last
  await page.keyboard.press('Enter');

  await expect(chips(tb)).toHaveText(['ux']);
  expect(await matching(tb)).toEqual(['f1', 'f2']);
  await expect(page.locator('#filter-count')).toHaveText('2 cards');
  await expect(page.locator('#tag-filter')).toHaveClass(/\bactive\b/);
  await expect(input(tb)).toHaveAttribute('placeholder', 'Add tag');
  await expect(input(tb)).toBeFocused();
  expect(await optionKeys(tb)).toEqual(['type:goal', 'type:risk', 'custom:api']);
  expect(await activeKey(tb)).toBe('type:goal');

  // Typing narrows the options; several tags match any of them.
  await page.keyboard.type('ri');
  expect(await optionKeys(tb)).toEqual(['type:risk']);
  await page.keyboard.press('Enter');
  await expect(chips(tb)).toHaveText(['ux', 'Risk']);
  expect(await matching(tb)).toEqual(['f1', 'f2']);
  await page.keyboard.type('api');
  await page.keyboard.press('Enter');
  expect(await matching(tb)).toEqual(['f1', 'f2', 'f3']);
  await expect(page.locator('#filter-count')).toHaveText('3 cards');
  await page.keyboard.type('zzz');
  await expect(menu(tb).locator('.filter-empty')).toHaveText('No other tags match');

  // Escape clears the text first, then closes the menu and leaves the input.
  await page.keyboard.press('Escape');
  await expect(input(tb)).toHaveValue('');
  await expect(menu(tb)).toBeVisible();
  await page.keyboard.press('Backspace'); // empty input: removes the last chip
  await expect(chips(tb)).toHaveText(['ux', 'Risk']);
  expect(await matching(tb)).toEqual(['f1', 'f2']);
  await page.keyboard.press('Escape');
  await expect(menu(tb)).toBeHidden();
  await expect(input(tb)).not.toBeFocused();
  await expectNothingSaved(tb);
});

// The filter input handles Escape itself and stops it, so the global handler
// (which clears the card selection) never sees it.
for (const typed of [false, true]) {
  test(`Escape in the filter input${typed ? ' clears the text and' : ''} leaves the card selection alone`, async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, board);
    await tb.selectCard('f1');
    await expect(tb.card('f1')).toHaveClass(/\bselected\b/);
    await input(tb).click();
    await expect(menu(tb)).toBeVisible();
    if (typed) {
      await page.keyboard.type('zz');
      await expect(input(tb)).toHaveValue('zz');
    }
    await page.keyboard.press('Escape');
    if (typed) {
      await expect(input(tb)).toHaveValue('');
      await expect(menu(tb)).toBeVisible(); // first Escape clears the text only
    } else {
      await expect(menu(tb)).toBeHidden();
    }
    await expect(tb.card('f1')).toHaveClass(/\bselected\b/);
    await expectNothingSaved(tb);
  });
}

test('click options to filter; the chips’ × buttons clear', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await input(tb).click();
  await menu(tb).locator('.filter-opt[data-key="type:goal"]').click();
  await expect(input(tb)).toBeFocused();
  await expect(menu(tb)).toBeVisible();
  await menu(tb).locator('.filter-opt[data-key="custom:api"]').click();
  await expect(chips(tb)).toHaveText(['Goal', 'api']);
  expect(await matching(tb)).toEqual(['f2', 'f3']);
  await expect(page.locator('#filter-chips .tag').first()).toHaveAttribute('title', 'Type: Goal');

  // Clicking the canvas closes the menu; the filter stays.
  await page.mouse.click(900, 600);
  await expect(menu(tb)).toBeHidden();
  expect(await matching(tb)).toEqual(['f2', 'f3']);

  await page.locator('#filter-chips .chip-x[data-key="type:goal"]').click();
  await expect(chips(tb)).toHaveText(['api']);
  await expect(page.locator('#filter-count')).toHaveText('1 card');
  await page.locator('#filter-chips .chip-x[data-key="custom:api"]').click();
  await expect(chips(tb)).toHaveCount(0);
  expect(await matching(tb)).toEqual([]);
  await expect(page.locator('#filter-count')).toHaveText('');
  await expect(page.locator('#tag-filter')).not.toHaveClass(/\bactive\b/);
  await expect(input(tb)).toHaveAttribute('placeholder', 'Filter by tag or #number');
  await expectNothingSaved(tb);
});

test('a tag added while filtering joins the matches', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await input(tb).click();
  await menu(tb).locator('.filter-opt[data-key="custom:ux"]').click();
  await page.keyboard.press('Escape'); // close the menu, leave the input
  await addTag(tb, 'f4');
  await page.locator('#type-list button[data-type="Goal"]').click(); // f4 had no type
  expect(await matching(tb)).toEqual(['f1', 'f2']);
  await addTag(tb, 'f4');
  // v1 focuses the label in the next animation frame: wait for it.
  await expect(page.locator('#tag-label')).toBeFocused();
  await page.keyboard.type('UX');
  await page.keyboard.press('Enter');
  expect(await matching(tb)).toEqual(['f1', 'f2', 'f4']);
  await expect(page.locator('#filter-count')).toHaveText('3 cards');
});

test.describe('number search', () => {
  test('#3 then Enter goes to card 3 and selects it', async ({ tb, page }) => {
    await bootBoard(tb, board);
    await input(tb).click();
    await page.keyboard.type('#3');
    await expect(menu(tb).locator('.filter-goto')).toHaveText('Enter: go to #3 Three');
    await expect(menu(tb).locator('.filter-empty')).toHaveText('No other tags match');
    await page.keyboard.press('Enter');
    await expect(menu(tb)).toBeHidden();
    await expect(input(tb)).toHaveValue('');
    await expect(input(tb)).not.toBeFocused();
    await expect(tb.card('f3')).toHaveClass(/\bselected\b/);
    // Card 3 (800, 200), 264 × 105, centred in the 1280 × 720 viewport.
    await expect(page.locator('#world')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, -292, 107.5)');
    await expect
      .poll(() => tb.localItem(KEYS.viewPrefix + BOARD))
      .toBe(JSON.stringify({ x: -292, y: 107.5, k: 1 }));
    await expectNothingSaved(tb);
  });

  test('a plain number works too; an unknown number offers nothing', async ({ tb, page }) => {
    await bootBoard(tb, board);
    await input(tb).click();
    await page.keyboard.type('9');
    await expect(menu(tb).locator('.filter-goto')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(menu(tb)).toBeVisible();
    await expect(input(tb)).toHaveValue('9');
    await page.keyboard.press('Escape');
    await page.keyboard.type('1');
    await expect(menu(tb).locator('.filter-goto')).toHaveText('Enter: go to #1 One');
    await page.keyboard.press('Enter');
    await expect(tb.card('f1')).toHaveClass(/\bselected\b/);
    await expect(page.locator('#world')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 408, 96.5)');
  });
});

test('a board without tags says so', async ({ tb, page }) => {
  await bootBoard(tb, boardDoc('Filter', 1, [cardDoc('f4', 4, 100, 420, 'Four')]));
  await input(tb).click();
  await expect(menu(tb).locator('.filter-empty')).toHaveText('No tags on this board yet');
  await expect(menu(tb).locator('.filter-opt')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(menu(tb)).toBeHidden();
});
