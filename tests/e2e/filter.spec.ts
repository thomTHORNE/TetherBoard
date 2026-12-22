// The filter bar: the results list and its keyboard navigation, filtering by
// one or several tags, removing chips, search (docs/proposals/toolbar.md
// section 5, row 14A), number search ("#3" jumps to card 3) and clearing (v1-map §2.14; modules.md §5.11). Filtering is a view: nothing is
// saved and nothing enters undo.
import { boardDoc, cardDoc, expect, KEYS, test, type Tether } from './fixtures';
import { customTag, frameDoc, linkDoc, typeTag } from './helpers/docs';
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
  await expect(input(tb)).toHaveAttribute('placeholder', 'Search or filter');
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
  await expect(menu(tb).locator('.filter-opt small')).toHaveText([
    '1 card',
    '1 card',
    '1 card',
    '2 cards',
  ]);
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
  await expect(input(tb)).toHaveAttribute('placeholder', 'Search');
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
  await expect(menu(tb).locator('.filter-empty')).toHaveText('Nothing matches');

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
  await expect(input(tb)).toHaveAttribute('placeholder', 'Search or filter');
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
    await expect(menu(tb).locator('h3')).toHaveText(['Go to']);
    expect(await activeKey(tb)).toBe('goto:f3');
    await expect(menu(tb).locator('.filter-opt.on .tag-label')).toHaveText('#3 Three');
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
    await expect(menu(tb).locator('.filter-opt')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(menu(tb)).toBeVisible();
    await expect(input(tb)).toHaveValue('9');
    await page.keyboard.press('Escape');
    await page.keyboard.type('1');
    expect(await activeKey(tb)).toBe('goto:f1');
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

// One text that every category answers. Card c9 is far away, so going to it moves the view.
test.describe('search', () => {
  const c1 = cardDoc('c1', 1, 100, 200, 'Ship the pricing page', {
    tags: [customTag('t', 'pricing')],
  });
  const c2 = cardDoc('c2', 2, 500, 200, 'Calls', { desc: 'ask what price they show' });
  const c9 = cardDoc('c9', 9, 4000, 3000, 'Price <b>anchors</b>');
  const all = {
    ...boardDoc('Search', 1, [c1, c2, c9], {
      links: [linkDoc('l1', 'c1', 'c2', 'forward', { label: 'sets the price' })],
      frames: [frameDoc('fr', 'Pricing research', 3980, 2960, 304, 170, ['c9'])],
    }),
    laneDir: 'across',
    lanes: [{ id: 'ln', title: 'Price tests', at: 2000 }],
  };
  const type = async (tb: Tether, text: string) => {
    await input(tb).click();
    await tb.page.keyboard.type(text);
  };
  const goDown = async (tb: Tether, key: string) => {
    for (let i = 0; i < 20 && (await activeKey(tb)) !== key; i++)
      await tb.page.keyboard.press('ArrowDown');
    expect(await activeKey(tb)).toBe(key);
  };
  const x = (tb: Tether, sel: string) =>
    tb.page.locator(sel).evaluate((e) => {
      const r = e.getBoundingClientRect();
      return Math.round(r.left + r.width / 2);
    });

  test('one text lists every category, titles as plain text', async ({ tb }) => {
    await bootBoard(tb, all, { others: { b2: boardDoc('Pricing 2025', 2, []) } });
    await type(tb, 'pri');
    await expect(menu(tb).locator('h3')).toHaveText([
      'Cards',
      'Filter',
      'Frames',
      'Lanes',
      'Links',
      'Boards',
    ]);
    expect(await optionKeys(tb)).toEqual([
      'card:c9',
      'card:c1',
      'card:c2',
      'custom:pricing',
      'frame:fr',
      'lane:ln',
      'link:l1',
      'board:b2',
    ]);
    await expect(menu(tb).locator('.filter-opt.on .tag-label')).toHaveText(
      '#9 Price <b>anchors</b>',
    );
    await expect(menu(tb).locator('.filter-opt.on .tag-label b')).toHaveText('Pri');
    await expectNothingSaved(tb);
  });

  test('Enter goes to a card, closes the list and selects the card', async ({ tb, page }) => {
    await bootBoard(tb, all);
    await type(tb, 'anchors');
    await page.keyboard.press('Enter');
    await expect(menu(tb)).toBeHidden();
    await expect(input(tb)).toHaveValue('');
    await expect(tb.card('c9')).toHaveClass(/\bselected\b/);
    expect(await x(tb, '.card[data-id="c9"]')).toBe(640);
    await expectNothingSaved(tb);
  });

  test('a frame, a lane and a link can be gone to', async ({ tb, page }) => {
    await bootBoard(tb, all);
    await type(tb, 'research');
    await page.keyboard.press('Enter');
    await expect(page.locator('.frame[data-id="fr"]')).toHaveClass(/\bselected\b/);
    await expect.poll(() => x(tb, '.frame[data-id="fr"]')).toBe(640);

    await type(tb, 'price tests');
    await page.keyboard.press('Enter');
    const lane = page.locator('.lane.selected');
    await expect(lane.locator('.lane-title')).toHaveText('Price tests');
    await expect
      .poll(async () => Math.round((await lane.locator('.lane-line').boundingBox())?.y ?? 0))
      .toBeGreaterThan(300);

    await type(tb, 'sets the');
    await page.keyboard.press('Enter');
    await expect(page.locator('#link-tools')).toBeVisible();
    await expect(page.locator('.frame[data-id="fr"]')).not.toHaveClass(/\bselected\b/);
    await expectNothingSaved(tb);
  });

  test('a card or link behind a minimized frame opens it; a minimized frame is found as its tile', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, all);
    await type(tb, 'research');
    await page.keyboard.press('Enter');
    await page.keyboard.press('m');
    const fr = page.locator('.frame[data-id="fr"]');
    await expect(fr).toHaveClass(/\bmin\b/);
    await type(tb, 'research');
    await page.keyboard.press('Enter');
    await expect(fr).toHaveClass(/\bmin\b/);
    await expect.poll(() => x(tb, '.frame[data-id="fr"]')).toBe(640);
    await type(tb, 'anchors');
    await page.keyboard.press('Enter');
    await expect(fr).not.toHaveClass(/\bmin\b/);
    await expect(tb.card('c9')).toBeVisible();
  });

  test('a tag result adds a chip and keeps the list open', async ({ tb, page }) => {
    await bootBoard(tb, all);
    await type(tb, 'pri');
    await goDown(tb, 'custom:pricing');
    await page.keyboard.press('Enter');
    await expect(chips(tb)).toHaveText(['pricing']);
    await expect(input(tb)).toBeFocused();
    expect(await matching(tb)).toEqual(['c1']);
  });

  test('a board result opens the board', async ({ tb, page }) => {
    await bootBoard(tb, all, { others: { b2: boardDoc('Pricing 2025', 2, []) } });
    await type(tb, '2025');
    await page.keyboard.press('Enter');
    await expect(page.locator('#board-name')).toHaveText('Pricing 2025');
    await expect(menu(tb)).toBeHidden();
  });

  test('more than five matches fold into a row that shows them all', async ({ tb, page }) => {
    const cards = Array.from({ length: 8 }, (_, i) =>
      cardDoc('k' + i, i + 1, 100, 100 * i, 'Same'),
    );
    await bootBoard(tb, boardDoc('Many', 1, cards));
    await type(tb, 'same');
    await expect(menu(tb).locator('.filter-opt')).toHaveCount(6);
    await goDown(tb, 'more:Cards');
    await expect(menu(tb).locator('.filter-opt.on')).toHaveText('3 more');
    await page.keyboard.press('Enter');
    await expect(menu(tb).locator('.filter-opt')).toHaveCount(8);
    expect(await activeKey(tb)).toBe('card:k5');
    await expect(input(tb)).toHaveValue('same');
  });

  test('a row that appears in an empty list is highlighted, also after ArrowDown (bug 33)', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, all);
    await type(tb, 'zzz');
    await page.keyboard.press('ArrowDown');
    await tb.fake.remoteSet('boards/' + BOARD, {
      ...all,
      cards: [c1, c2, { ...c9, title: 'zzz' }],
    });
    await expect(menu(tb).locator('.filter-opt.on .tag-label')).toHaveText('#9 zzz');
    await page.keyboard.press('Enter');
    await expect(tb.card('c9')).toHaveClass(/\bselected\b/);
  });

  test('the highlighted row is gone after a remote change: Enter does nothing else', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, all);
    await type(tb, 'pri');
    expect(await activeKey(tb)).toBe('card:c9');
    await tb.fake.remoteSet('boards/' + BOARD, {
      ...all,
      cards: [c1, c2],
      frames: [],
    });
    await expect(menu(tb).locator('.filter-opt[data-key="card:c9"]')).toHaveCount(0);
    await expect(menu(tb).locator('.filter-opt.on')).toHaveCount(0);
    await page.keyboard.press('Enter');
    await expect(menu(tb)).toBeVisible();
    await expect(page.locator('.card.selected')).toHaveCount(0);
    await page.keyboard.press('ArrowDown');
    expect(await activeKey(tb)).toBe('card:c1');
  });
});
