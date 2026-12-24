// The links and Focus sidebar (docs/proposals/links-focus-sidebar.md, row
// 17A): the selected card's links and the board's Focus cards, for this viewer
// only. Boards are seeded with the view at the origin; the window is 1280 × 720
// and the sidebar 340 px wide, so the free part's centre is x = 470.
import { boardDoc, cardDoc, expect, test, type Tether } from './fixtures';
import { customTag, frameDoc, linkDoc, typeTag } from './helpers/docs';
import { bootBoard } from './helpers/editing';

const withStatus = <T extends object>(c: T, status: string): T => ({ ...c, status });
const focus = <T extends object>(c: T): T => withStatus(c, 'focus');
const board = boardDoc(
  'Links',
  1,
  [
    cardDoc('A', 1, 80, 150, 'Alpha'),
    cardDoc('B', 2, 480, 150, 'Beta'),
    focus(cardDoc('C', 3, 80, 420, 'Gamma')),
    cardDoc('F', 4, 6000, 4200, '<b>Far</b>'),
    focus(cardDoc('G', 5, 480, 420, '')),
  ],
  {
    links: [
      linkDoc('l1', 'A', 'B', 'forward', { label: 'leads to' }),
      linkDoc('l2', 'B', 'F'),
      linkDoc('l3', 'C', 'B', 'both'),
    ],
  },
);
const side = (tb: Tether) => tb.page.locator('#side');
const links = (tb: Tether) => tb.page.locator('#side-links .side-row');
const focusRows = (tb: Tether) => tb.page.locator('#side-focus .side-row');
const row = (tb: Tether, id: string) => tb.page.locator(`#side-links .side-row[data-card="${id}"]`);
const shown = (tb: Tether) => tb.page.locator('#side-card');
const select = (tb: Tether, id: string) => tb.card(id).click({ position: { x: 5, y: 5 } });
const press = (tb: Tether, key: string) => tb.page.keyboard.press(key);
const centreX = async (tb: Tether, id: string) => {
  const b = await tb.card(id).boundingBox();
  if (!b) throw new Error('no box');
  return b.x + b.width / 2;
};

test('S and Space S open and close it, a text types an s, and Esc only deselects', async ({
  tb,
}) => {
  await bootBoard(tb, board);
  await expect(side(tb)).toBeHidden();
  await expect(tb.page.locator('#side-toggle')).toHaveAttribute(
    'title',
    "The selected card's links and the Focus cards (S)",
  );
  await select(tb, 'A');
  await press(tb, 's');
  await expect(side(tb)).toBeVisible();
  await press(tb, 'Escape');
  await expect(side(tb)).toBeVisible();
  await expect(tb.card('A')).not.toHaveClass(/\bselected\b/);
  await press(tb, 'Space');
  await press(tb, 's');
  await expect(side(tb)).toBeHidden();
  await tb.title('A').click();
  await press(tb, 'End');
  await press(tb, 's');
  await expect(tb.title('A')).toHaveValue('Alphas');
  await expect(side(tb)).toBeHidden();
});

test('it lists the links of the selected card by direction, as text', async ({ tb }) => {
  await bootBoard(tb, board);
  await press(tb, 's');
  await expect(tb.page.locator('#side-none')).toBeVisible();
  await expect(tb.page.locator('#side-links')).toBeHidden();
  await select(tb, 'B');
  await expect(shown(tb)).toHaveText('#2 · ActiveBeta');
  await expect(tb.page.locator('#side-links .side-count')).toHaveText('3');
  await expect(tb.page.locator('#side-links h4')).toHaveText([
    'Out 1',
    'In 1',
    'Both ways or no arrow 1',
  ]);
  await expect(links(tb)).toHaveText([
    /^#4<b>Far<\/b>off screen$/,
    /^#1Alphaleads to$/,
    /^#3Gamma$/,
  ]);
  // Alone, with links both ways.
  await select(tb, 'G');
  await expect(links(tb)).toHaveCount(0);
  await expect(tb.page.locator('#side-links')).toContainText('No links yet');
});

test('it keeps the last card while nothing or something else is selected, until it is deleted', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board);
  await press(tb, 's');
  await select(tb, 'A');
  await page.mouse.click(400, 650);
  await expect(tb.card('A')).not.toHaveClass(/\bselected\b/);
  await expect(shown(tb)).toContainText('Alpha');
  await tb.title('A').click();
  await press(tb, 'End');
  await page.keyboard.type('bet');
  await expect(shown(tb)).toContainText('Alphabet');
  await page.mouse.click(400, 650);
  await select(tb, 'A');
  await press(tb, 'Delete');
  await expect(tb.page.locator('#side-none')).toBeVisible();
});

test('hovering a row lights its link alone and rings the card', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await press(tb, 's');
  await select(tb, 'B');
  const lit = () =>
    page
      .locator('#links-front .link-front')
      .evaluateAll((els) => els.map((e) => e.classList.contains('on')));
  await row(tb, 'A').hover();
  await expect.poll(lit).toEqual([true, false, false]);
  await expect(tb.card('A')).toHaveClass(/\bside-hit\b/);
  // The link toolbar belongs to a link under the pointer.
  await expect(page.locator('#link-tools')).not.toHaveClass(/\bshow\b/);
  await focusRows(tb).first().hover();
  await expect(tb.card('A')).not.toHaveClass(/\bside-hit\b/);
  await expect(tb.card('C')).toHaveClass(/\bside-hit\b/);
  await page.mouse.move(400, 650);
  await expect(page.locator('.side-hit')).toHaveCount(0);
});

test('a click flies there beside the sidebar and selects it, and the way back is in the list', async ({
  tb,
}) => {
  await bootBoard(tb, board);
  await press(tb, 's');
  await select(tb, 'B');
  await row(tb, 'F').click();
  await expect.poll(() => centreX(tb, 'F')).toBeCloseTo(470, 0);
  await expect(tb.card('F')).toHaveClass(/\bselected\b/);
  await expect(shown(tb)).toContainText('<b>Far</b>');
  await expect(links(tb)).toHaveCount(1);
  // Now it is Beta that is off screen.
  await expect(row(tb, 'B')).toContainText('off screen');
  await row(tb, 'B').click();
  await expect.poll(() => centreX(tb, 'B')).toBeCloseTo(470, 0);
  expect(await tb.fake.writes()).toEqual([]);
});

test('Enter on a row works too, and keeps the focus in the sidebar', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await press(tb, 's');
  await select(tb, 'A');
  await row(tb, 'B').focus();
  await expect(tb.card('B')).toHaveClass(/\bside-hit\b/);
  await press(tb, 'Enter');
  await expect(shown(tb)).toContainText('Beta');
  expect(await page.evaluate(() => !!document.activeElement?.closest('#side'))).toBe(true);
});

test('the Focus list has the Focus cards by number and follows a status change', async ({ tb }) => {
  await bootBoard(tb, board);
  await press(tb, 's');
  await expect(focusRows(tb)).toHaveText([/^#3Gamma$/, /^#5Untitled card$/]);
  await select(tb, 'A');
  await press(tb, '1');
  await expect(focusRows(tb)).toHaveText([/^#1Alpha$/, /^#3Gamma$/, /^#5Untitled card$/]);
  await expect(shown(tb)).toHaveText('#1 · FocusAlpha');
  await focusRows(tb).nth(1).click();
  await expect(shown(tb)).toContainText('Gamma');
  await expect(links(tb)).toHaveCount(1);
});

/** What a row's dot looks like: its fill, its hollow line, its ring and how faded it is. */
const dot = (tb: Tether, id: string, list = '#side-links') =>
  tb.page.locator(`${list} .side-row[data-card="${id}"] .side-dot`).evaluate((e) => {
    const s = getComputedStyle(e);
    return {
      fill: s.backgroundColor,
      hollow: s.boxShadow !== 'none',
      ring: s.outlineStyle === 'solid' ? s.outlineColor : '',
      opacity: s.opacity,
    };
  });
const CLEAR = 'rgba(0, 0, 0, 0)';
const GOAL = 'rgb(56, 125, 201)';
const RISK = 'rgb(210, 123, 45)';
const ACCENT = 'rgb(39, 131, 222)';

test('a dot has the colour of the card type, and a ring when the card is in Focus', async ({
  tb,
}) => {
  await bootBoard(
    tb,
    boardDoc(
      'Dots',
      1,
      [
        cardDoc('A', 1, 80, 150, 'Alpha'),
        cardDoc('T', 2, 480, 60, 'Typed', { tags: [typeTag('t1', 'Goal')] }),
        focus(cardDoc('F', 3, 480, 160, 'Typed, Focus', { tags: [typeTag('t2', 'Risk')] })),
        focus(cardDoc('N', 4, 480, 260, 'No type, Focus')),
        // A tag that isn't a type has a colour too, and it says nothing here.
        cardDoc('C', 5, 480, 360, 'Custom', { tags: [customTag('t3', 'later', '#cf5148')] }),
        cardDoc('D', 6, 480, 460, 'Done', { done: true, tags: [typeTag('t4', 'Goal')] }),
        withStatus(
          cardDoc('X', 7, 480, 560, 'Dropped', { tags: [typeTag('t5', 'Goal')] }),
          'dropped',
        ),
      ],
      { links: ['T', 'F', 'N', 'C', 'D', 'X'].map((id) => linkDoc('l' + id, 'A', id)) },
    ),
  );
  await press(tb, 's');
  await select(tb, 'A');
  const plain = { hollow: false, ring: '', opacity: '1' };
  expect(await dot(tb, 'T')).toEqual({ ...plain, fill: GOAL });
  expect(await dot(tb, 'F')).toEqual({ ...plain, fill: RISK, ring: ACCENT });
  expect(await dot(tb, 'F', '#side-focus')).toEqual({ ...plain, fill: RISK, ring: ACCENT });
  expect(await dot(tb, 'N')).toEqual({ ...plain, fill: CLEAR, hollow: true, ring: ACCENT });
  expect(await dot(tb, 'C')).toEqual({ ...plain, fill: CLEAR, hollow: true });
  expect(await dot(tb, 'D')).toEqual({ ...plain, fill: GOAL });
  expect(await dot(tb, 'X')).toEqual({ ...plain, fill: GOAL, opacity: '0.5' });
  // Only a done card has the tick.
  await expect(row(tb, 'D').getByRole('img', { name: 'Done' })).toBeVisible();
  await expect(side(tb).getByRole('img', { name: 'Done' })).toHaveCount(1);
});

test('a dot follows a change of the card type', async ({ tb, page }) => {
  await bootBoard(
    tb,
    boardDoc('Dots', 1, [
      focus(cardDoc('A', 1, 80, 150, 'Alpha', { tags: [typeTag('t1', 'Goal')] })),
    ]),
  );
  await press(tb, 's');
  const fill = async () => (await dot(tb, 'A', '#side-focus')).fill;
  expect(await fill()).toBe(GOAL);
  await tb.card('A').locator('.tag').click();
  await page.locator('#tag-pop').locator('[data-type="Risk"]').click();
  await expect.poll(fill).toBe(RISK);
  await tb.card('A').locator('.tag').click();
  await page.locator('#tag-remove').click();
  await expect.poll(fill).toBe(CLEAR);
});

test('a card behind a minimized frame is reached: its frame opens', async ({ tb, page }) => {
  await bootBoard(
    tb,
    boardDoc('Framed', 1, [cardDoc('A', 1, 80, 150, 'Alpha'), cardDoc('B', 2, 480, 420, 'Beta')], {
      frames: [frameDoc('f1', 'Group', 460, 370, 320, 200, ['B'])],
      links: [linkDoc('l1', 'A', 'B')],
    }),
  );
  await page.locator('.frame[data-id="f1"] .frame-min').click();
  await expect(tb.card('B')).toBeHidden();
  await press(tb, 's');
  await select(tb, 'A');
  await row(tb, 'B').hover();
  await expect(page.locator('.frame[data-id="f1"]')).toHaveClass(/\bside-hit\b/);
  await row(tb, 'B').click();
  await expect(tb.card('B')).toBeVisible();
  await expect(tb.card('B')).toHaveClass(/\bselected\b/);
});

test('open and folded are remembered in this browser, never in the board', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await press(tb, 's');
  const head = page.locator('#side-focus .side-head');
  await head.click();
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await expect(focusRows(tb).first()).toBeHidden();
  await expect(head).toHaveText(/Focus\s*2/);
  await tb.reload();
  await expect(side(tb)).toBeVisible();
  await expect(head).toHaveAttribute('aria-expanded', 'false');
  await head.click();
  await expect(focusRows(tb).first()).toBeVisible();
  expect(await tb.fake.writes()).toEqual([]);
});

test('it works on a view-only board and does not offer to make links', async ({ tb }) => {
  await bootBoard(tb, board);
  await tb.fake.revoke();
  await tb.expectViewOnly();
  await press(tb, 's');
  await select(tb, 'G');
  await expect(tb.page.locator('#side-links')).toContainText('No links yet');
  await expect(tb.page.locator('#side-links .side-how')).toBeHidden();
  await focusRows(tb).first().click();
  await expect(shown(tb)).toContainText('Gamma');
});

test('fitting the board and a new card use the part the sidebar leaves free', async ({ tb }) => {
  await bootBoard(tb, boardDoc('One', 1, [cardDoc('A', 1, 80, 150, 'Alpha')]));
  await press(tb, 's');
  await press(tb, 'Space');
  await press(tb, '0');
  await expect.poll(() => centreX(tb, 'A')).toBeCloseTo(470, 0);
  await press(tb, 'n');
  await expect(tb.cards).toHaveCount(2);
  const box = await tb.cards.last().boundingBox();
  // The second card is offset one step (18 px) from the middle.
  expect(box && box.x + box.width / 2).toBeLessThan(500);
});

test('dragging a card with it open still lays the page out about once per move', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board);
  await press(tb, 's');
  await select(tb, 'B');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const count = async () =>
    (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'LayoutCount')
      ?.value ?? 0;
  const g = await tb.startCardDrag('B');
  const before = await count();
  for (let i = 0; i < 20; i++) await g.moveBy(2, 2, 1);
  const n = (await count()) - before;
  await g.drop();
  expect(n).toBeLessThanOrEqual(60);
});

test.describe('on a narrow window', () => {
  test.use({ viewport: { width: 390, height: 780 } });

  test('it opens from the action list, covers the width and closes after a row', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, board);
    // A plain press: Playwright's click() scrolls #viewport itself first, which no user can.
    await page.mouse.click(85, 155);
    // A tap on the field opens search with the list under it.
    const open = async () => {
      await page.locator('#filter-input').click();
      await page.locator('#side-toggle').click();
    };
    await open();
    await expect(side(tb)).toBeVisible();
    expect((await side(tb).boundingBox())?.width).toBe(390);
    await page.locator('#side-close').click();
    await expect(side(tb)).toBeHidden();
    await open();
    await row(tb, 'B').click();
    await expect(side(tb)).toBeHidden();
    await expect.poll(() => centreX(tb, 'B')).toBeCloseTo(195, 0);
  });
});

test('a row reaches a card far off screen and zooms back in to it', async ({ tb, page }) => {
  const far = boardDoc('Far', 1, [cardDoc('A', 1, 80, 150, 'Alpha'), cardDoc('F', 2, 6000, 4200)], {
    links: [linkDoc('l1', 'A', 'F')],
  });
  await bootBoard(tb, far);
  await page.mouse.click(85, 155);
  await press(tb, 's');
  await tb.act('#zoom-out');
  await tb.act('#zoom-out');
  await expect(page.locator('#zoom-level')).not.toHaveText('100%');
  await row(tb, 'F').click();
  await expect.poll(() => centreX(tb, 'F')).toBeCloseTo(470, 0);
  await expect(page.locator('#zoom-level')).toHaveText('100%');
  await expect(tb.card('F')).toHaveClass(/\bselected\b/);
});

// The arrows that used to sit on the line ends are gone (row 17B): the line is free there.
test('a click on a line right beside its selected card selects the link', async ({ tb, page }) => {
  const two = boardDoc(
    'Two',
    1,
    [cardDoc('A', 1, 80, 150, 'Alpha'), cardDoc('B', 2, 520, 150, 'Beta')],
    { links: [linkDoc('l1', 'A', 'B', 'forward', { as: 'right', bs: 'left' })] },
  );
  await bootBoard(tb, two);
  await page.mouse.click(85, 155);
  await expect(tb.card('A')).toHaveClass(/\bselected\b/);
  const a = await tb.card('A').boundingBox();
  if (!a) throw new Error('no card');
  const x = a.x + a.width + 27,
    y = a.y + a.height / 2;
  // Out of the card along the line, as a hand does.
  await page.mouse.move(a.x + a.width - 4, y);
  await page.mouse.move(x, y, { steps: 10 });
  await page.mouse.down();
  await page.mouse.up();
  await expect(tb.card('A')).not.toHaveClass(/\bselected\b/);
  await expect(tb.card('B')).not.toHaveClass(/\bselected\b/);
  await expect(page.locator('#link-tools')).toHaveAttribute('data-link', 'l1');
  await expect(page.locator('#end-a')).toHaveClass(/\bshow\b/);
});
