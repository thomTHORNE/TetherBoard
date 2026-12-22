// The field's action list and the Space key (docs/proposals/toolbar.md
// sections 3 and 4, row 14C): Space opens the list, the next key runs a row,
// a second Space searches; planned rows do nothing.
import { boardDoc, cardDoc, expect, test, type Tether } from './fixtures';
import { bootBoard } from './helpers/editing';

const board = boardDoc('Pricing page review', 3, [
  cardDoc('c1', 1, 100, 200, 'One'),
  cardDoc('c2', 2, 450, 200, 'Two'),
]);
const list = (tb: Tether) => tb.page.locator('#field-actions');
const menu = (tb: Tether) => tb.page.locator('#filter-menu');
const input = (tb: Tether) => tb.page.locator('#filter-input');
const press = async (tb: Tether, ...keys: string[]) => {
  for (const k of keys) await tb.page.keyboard.press(k);
};
/** Presses the empty board, so nothing has the focus. */
const board0 = (tb: Tether) => tb.page.mouse.click(700, 600);

test('Space opens the list, a second Space searches however late, Esc closes each', async ({
  tb,
}) => {
  await bootBoard(tb, board);
  await expect(input(tb)).toHaveAttribute('placeholder', 'Do, find or show');
  await press(tb, 'Space');
  await expect(list(tb)).toBeVisible();
  await expect(menu(tb)).toBeHidden();
  await expect(input(tb)).toHaveAttribute('placeholder', 'Press a key, or Space to search');
  await expect(input(tb)).not.toBeFocused();
  await press(tb, 'Space');
  await expect(list(tb)).toBeHidden();
  await expect(menu(tb)).toBeVisible();
  await expect(input(tb)).toBeFocused();
  await expect(input(tb)).toHaveValue('');
  await press(tb, 'Escape');
  await expect(menu(tb)).toBeHidden();
  await press(tb, 'Space', 'Escape');
  await expect(list(tb)).toBeHidden();
  await expect(input(tb)).toHaveAttribute('placeholder', 'Do, find or show');
});

test('Esc in the list or the search leaves the board and its selection alone', async ({ tb }) => {
  await bootBoard(tb, board);
  await tb.card('c1').click({ position: { x: 5, y: 5 } });
  await press(tb, 'Space', 'Escape', 'Space', 'Space', 'Escape');
  await expect(tb.card('c1')).toHaveClass(/\bselected\b/);
});

test('the keys N, F and L make a card, a frame round the selection and a lane', async ({ tb }) => {
  await bootBoard(tb, board);
  await press(tb, 'Space', 'n');
  await expect(tb.cards).toHaveCount(3);
  await expect(list(tb)).toBeHidden();
  await expect(tb.page.locator('#cards .title:focus')).toHaveValue('');
  await tb.card('c1').click({ position: { x: 5, y: 5 } });
  await press(tb, 'Space', 'f');
  await expect(tb.page.locator('#frames .frame-title')).toBeFocused();
  await board0(tb);
  await press(tb, 'Space', 'l');
  await expect(tb.page.locator('#lane-hint')).toBeVisible();
});

test('I asks for an image, 0 fits the board, B opens the boards', async ({ tb }) => {
  await bootBoard(tb, board);
  const chooser = tb.page.waitForEvent('filechooser');
  await press(tb, 'Space', 'i');
  await chooser;
  const world = tb.page.locator('#world');
  const before = await world.getAttribute('style');
  await tb.page.mouse.wheel(300, 200);
  await press(tb, 'Space', '0');
  await expect.poll(() => world.getAttribute('style')).not.toBe(before);
  await expect(list(tb)).toBeHidden();
  await press(tb, 'Space', 'b');
  await expect(tb.page.locator('#board-panel')).toBeVisible();
  await expect(list(tb)).toBeHidden();
  // The panel is open: Space is its own.
  await press(tb, 'Space');
  await expect(list(tb)).toBeHidden();
});

test('V steps the lens and keeps the list open', async ({ tb }) => {
  await bootBoard(tb, board);
  await press(tb, 'Space');
  for (const lens of ['current', 'focus', 'all']) {
    await press(tb, 'v');
    await expect(tb.page.locator(`#lens [data-lens="${lens}"]`)).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(list(tb)).toBeVisible();
  }
});

test('planned rows and other keys do nothing, and the board does not see them', async ({ tb }) => {
  await bootBoard(tb, board);
  await tb.card('c1').click({ position: { x: 5, y: 5 } });
  await press(tb, 'Space');
  const planned = list(tb).locator('[aria-disabled="true"]');
  await expect(planned).toHaveText([
    /^Link selected cards\s*Planned$/,
    /^Siblings and Focus list\s*Planned$/,
    /^Scanner\s*Planned$/,
    /^Read \(lock the board\)\s*Planned$/,
    /^Changes from outside\s*Planned$/,
  ]);
  await expect(planned.locator('kbd, button')).toHaveCount(0);
  await planned.first().click({ force: true });
  await press(tb, 'c', 's', 'r', 'Delete', '3');
  await expect(list(tb)).toBeVisible();
  await expect(tb.cards).toHaveCount(2);
  await expect(tb.card('c1')).toHaveClass(/\bselected\b/);
  expect(await tb.fake.writes()).toEqual([]);
});

test('arrows walk the rows that can run, and Enter runs one', async ({ tb }) => {
  await bootBoard(tb, board);
  await press(tb, 'Space', 'ArrowDown');
  const at = () => tb.page.evaluate(() => document.activeElement?.id);
  const seen = [await at()];
  for (let i = 0; i < 11; i++) {
    await press(tb, 'ArrowDown');
    seen.push(await at());
  }
  // Undo and Redo have nothing to do yet, so they are passed over.
  expect(seen).toEqual([
    'new-card',
    'add-frame',
    'add-lane',
    'add-image',
    'tidy',
    'field-search',
    'lens-step',
    'zoom-fit',
    'zoom-out',
    'field-boards',
    'theme-btn',
    'theme-btn',
  ]);
  await press(tb, 'ArrowUp', 'ArrowUp', 'ArrowRight', 'ArrowRight');
  expect(await at()).toBe('zoom-in');
  await press(tb, 'Enter');
  await expect(tb.page.locator('#zoom-level')).toHaveText('120%');
  await expect(list(tb)).toBeVisible();
});

test('a view-only board greys what it cannot do, and keeps the key', async ({ tb }) => {
  await bootBoard(tb, board);
  await tb.fake.revoke();
  await tb.expectViewOnly();
  await press(tb, 'Space');
  await expect(tb.page.locator('#new-card')).toBeDisabled();
  await expect(tb.page.locator('#new-card kbd')).toHaveText('N');
  await press(tb, 'n');
  await expect(tb.cards).toHaveCount(2);
  await expect(tb.page.locator('#zoom-fit')).toBeEnabled();
});

test.describe('what Space does elsewhere', () => {
  test('in a text it types a space', async ({ tb }) => {
    await bootBoard(tb, board);
    await tb.title('c1').click();
    await press(tb, 'End', 'Space', 'x');
    await expect(tb.title('c1')).toHaveValue('One x');
    await expect(list(tb)).toBeHidden();
  });

  test('after a click on a button it opens the list and does not press the button', async ({
    tb,
  }) => {
    await bootBoard(tb, board);
    const btn = tb.page.locator('#board-btn');
    await btn.click();
    await btn.click();
    await expect(tb.page.locator('#board-panel')).toBeHidden();
    await expect(btn).toBeFocused();
    await press(tb, 'Space');
    await expect(list(tb)).toBeVisible();
    await expect(tb.page.locator('#board-panel')).toBeHidden();
  });

  test('on a button reached with Tab it presses it', async ({ tb }) => {
    await bootBoard(tb, board);
    const btn = tb.page.locator('#board-btn');
    for (let i = 0; i < 40; i++) {
      await press(tb, 'Tab');
      if (await btn.evaluate((e) => e === document.activeElement)) break;
    }
    await expect(btn).toBeFocused();
    await press(tb, 'Space');
    await expect(tb.page.locator('#board-panel')).toBeVisible();
    await expect(list(tb)).toBeHidden();
  });

  test('in an open menu it belongs to the menu', async ({ tb }) => {
    await bootBoard(tb, board);
    await tb.card('c2').locator('.card-num').click();
    await expect(tb.page.locator('#status-menu')).toBeVisible();
    await press(tb, 'Space');
    await expect(list(tb)).toBeHidden();
  });

  test('during a drag it does nothing', async ({ tb }) => {
    await bootBoard(tb, board);
    await tb.page.mouse.move(700, 600);
    await tb.page.mouse.down();
    await tb.page.mouse.move(720, 610);
    await press(tb, 'Space');
    await expect(list(tb)).toBeHidden();
    await tb.page.mouse.up();
    await press(tb, 'Space');
    await expect(list(tb)).toBeVisible();
  });

  test('held down it counts once', async ({ tb }) => {
    await bootBoard(tb, board);
    for (let i = 0; i < 4; i++) await tb.page.keyboard.down('Space');
    await tb.page.keyboard.up('Space');
    await expect(list(tb)).toBeVisible();
    await expect(menu(tb)).toBeHidden();
  });
});

test('search finds actions last, and Enter runs one', async ({ tb }) => {
  await bootBoard(tb, board);
  await press(tb, 'Space', 'Space');
  await tb.page.keyboard.type('new c');
  await expect(menu(tb).locator('h3')).toHaveText(['Actions']);
  await press(tb, 'Enter');
  await expect(tb.cards).toHaveCount(3);
  // The new title takes the focus a frame later.
  await expect(tb.page.locator('#cards .title:focus')).toHaveValue('');
  await press(tb, 'Escape', 'Escape');
  await board0(tb);
  await press(tb, 'Space', 'Space');
  await tb.page.keyboard.type('scan');
  await expect(menu(tb)).toContainText('Nothing matches');
});

test('the Space key in the field opens the list with the mouse, and a press outside closes it', async ({
  tb,
}) => {
  await bootBoard(tb, board);
  await tb.page.locator('#field-space').click();
  await expect(list(tb)).toBeVisible();
  await board0(tb);
  await expect(list(tb)).toBeHidden();
  await expect(tb.cards).toHaveCount(2);
});

test('the edge holds the board, the field and the mode; tips only on an empty board', async ({
  tb,
}) => {
  const long = 'A board with a very long name that goes on and on for quite a while';
  await bootBoard(tb, { ...board, name: long });
  await expect(tb.page.locator('.hint')).toBeHidden();
  for (const width of [1280, 1000, 800]) {
    await tb.page.setViewportSize({ width, height: 700 });
    const box = async (s: string) => (await tb.page.locator(s).boundingBox())!;
    const [name, status, field, mode] = [
      await box('#board-btn'),
      await box('#status'),
      await box('#tag-filter'),
      await box('#mode'),
    ];
    expect(name.x + name.width).toBeLessThanOrEqual(status.x);
    expect(status.x + status.width).toBeLessThanOrEqual(field.x);
    expect(field.x + field.width).toBeLessThanOrEqual(mode.x);
    expect(Math.abs(field.x + field.width / 2 - width / 2)).toBeLessThan(1);
    expect(Math.abs(status.y - name.y)).toBeLessThan(8);
  }
  // The name gives way before the status does.
  const status = tb.page.locator('#status');
  await expect(status).toHaveText('Saved');
  expect(await status.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await tb.page.setViewportSize({ width: 1280, height: 720 });
  await expect(tb.page.locator('#tag-filter')).toHaveJSProperty('offsetWidth', 480);
});

test('an empty board shows the tips', async ({ tb }) => {
  await bootBoard(tb, boardDoc('Empty', 1, []));
  await expect(tb.page.locator('.hint')).toBeVisible();
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 400, height: 800 }, hasTouch: true });
  test('a tap opens search with the actions under it, until there is a text', async ({ tb }) => {
    await bootBoard(tb, board);
    const [name, field] = [
      (await tb.page.locator('#board-btn').boundingBox())!,
      (await tb.page.locator('#tag-filter').boundingBox())!,
    ];
    expect(field.y).toBeGreaterThanOrEqual(name.y + name.height);
    expect(field.width).toBeGreaterThan(370);
    await input(tb).tap();
    await expect(menu(tb)).toBeVisible();
    await expect(list(tb)).toBeVisible();
    await tb.page.keyboard.type('two');
    await expect(list(tb)).toBeHidden();
    await press(tb, 'Escape');
    await expect(list(tb)).toBeVisible();
    // Every row can be reached and tapped.
    await tb.page.locator('#theme-btn').tap();
    await expect(tb.page.locator('#theme-btn')).toHaveAttribute('data-mode', 'light');
    await tb.page.locator('#new-card').tap();
    await expect(tb.cards).toHaveCount(3);
    await expect(list(tb)).toBeHidden();
  });
});
