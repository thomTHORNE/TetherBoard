// Links to cards on other boards, as the user meets them
// (docs/proposals/links-between-sheets.md, row 28B): the pin, its preview, the
// panel, going there and back, making, changing and deleting one, and a
// deleted card. No change to a link may write a board.
import { boardDoc, cardDoc, expect, STATUS, test, type Tether } from './fixtures';

const type = { id: 't', prop: 'type', label: 'Action', color: '#50946e' };
const menu = boardDoc('Menu', 1, [
  cardDoc('rolls', 7, 100, 200, 'Bake the rolls', { desc: 'Two trays.', tags: [type] }),
  cardDoc('jam', 8, 100, 420, 'Jam'),
]);
const opening = boardDoc('Opening', 2, [
  cardDoc('breakfast', 3, 0, 0, 'Breakfast', { desc: 'From **seven**.', tags: [type] }),
  cardDoc('chairs', 4, 400, 0, 'Chairs out'),
]);
const kitchen = boardDoc('Kitchen', 3, [cardDoc('oven', 1, 0, 0, 'Oven breakfast plan')]);
const boards = { 'boards/menu': menu, 'boards/opening': opening, 'boards/kitchen': kitchen };
const groups = {
  'groups/g': {
    name: 'Bakery',
    createdAt: 1,
    sheets: [
      { id: 'menu', name: 'Menu' },
      { id: 'opening', name: 'Opening day' },
    ],
  },
};
const end = (board: string, card: string, num: number, title: string) => ({
  board,
  card,
  num,
  title,
});
const link = {
  a: end('menu', 'rolls', 7, 'Bake the rolls'),
  b: end('opening', 'breakfast', 3, 'Breakfast'),
  dir: 'forward',
  label: 'needed for',
  createdAt: 9,
};

const boot = (tb: Tether, docs: object = {}, hash = 'b-menu') =>
  tb.boot({ hash, claude: { db: { docs: { ...boards, ...groups, ...docs } } } });
const pin = (tb: Tether, id = 'rolls') => tb.card(id).locator('.xl-pin');
const panel = (tb: Tether) => tb.page.locator('#xlinks');
const act = (tb: Tether, name: string) => panel(tb).locator(`[data-act="${name}"]`);
const input = (tb: Tether) => tb.page.locator('#xlinks-input');
const undo = (tb: Tether) => tb.page.locator('#toast-undo');
const stored = async (tb: Tether) => Object.values(await tb.fake.serverDocs('crosslinks'));
const written = async (tb: Tether) => [
  ...new Set((await tb.fake.writes()).map((w) => w.path.split('/')[0])),
];

test('the pin names the linked card on both boards, and points the right way', async ({ tb }) => {
  await boot(tb, { 'crosslinks/l': link });
  await expect(pin(tb)).toHaveText('Breakfast');
  await expect(pin(tb)).toHaveAttribute(
    'aria-label',
    'Links to 3 Breakfast on Bakery / Opening day. Show it.',
  );
  await tb.navigateHash('b-opening');
  await expect(pin(tb, 'breakfast')).toHaveAttribute(
    'aria-label',
    'Linked from 7 Bake the rolls on Bakery / Menu. Show it.',
  );
  // Current names, not the ones saved in the link.
  await tb.fake.remoteSet('boards/menu', {
    ...menu,
    cards: [cardDoc('rolls', 7, 100, 200, 'Bake the buns')],
  });
  await expect(pin(tb, 'breakfast')).toHaveText('Bake the buns');
});

test('several links show the first and a count, and open one at a time', async ({ tb }) => {
  await boot(tb, {
    'crosslinks/l': link,
    'crosslinks/m': { ...link, a: end('kitchen', 'oven', 1, 'x'), b: link.a, createdAt: 10 },
  });
  await expect(pin(tb)).toHaveText('Breakfast +1');
  await pin(tb).click();
  await expect(panel(tb).locator('.xl-link')).toHaveCount(2);
  await expect(panel(tb).locator('.xl-desc')).toHaveText('From seven.');
  await act(tb, 'open').click();
  await expect(panel(tb).locator('.xl-link.in .xl-tools')).toHaveCount(1);
  await expect(panel(tb).locator('.xl-tools')).toHaveCount(1);
});

test('pointing at the pin previews the link; not while the panel is open', async ({ tb }) => {
  await boot(tb, { 'crosslinks/l': link });
  const tip = tb.page.locator('#xlinks-tip');
  await pin(tb).hover();
  await expect(tip).toHaveText('needed for · Bakery / Opening day#3 Breakfast');
  await pin(tb).click();
  await expect(tip).toBeHidden();
  await pin(tb).hover();
  await expect(tip).toBeHidden();
});

test('go to the card, Back to, and the link’s own way back', async ({ tb, page }) => {
  await boot(tb, { 'crosslinks/l': link });
  const back = page.locator('#xlinks-back');
  await pin(tb).click();
  await act(tb, 'go').click();
  await expect(tb.card('breakfast')).toHaveClass(/selected/);
  await expect(panel(tb)).toBeHidden();
  await expect(back).toHaveText('Back to #7 Bake the rolls Bakery / Menu');
  await back.click();
  await expect(tb.card('rolls')).toHaveClass(/selected/);
  await expect(back).toBeHidden();

  await pin(tb).click();
  await act(tb, 'go').click();
  await expect(back).toBeVisible();
  await pin(tb, 'breakfast').click();
  await act(tb, 'go').click();
  await expect(tb.card('rolls')).toHaveClass(/selected/);
  await expect(back).toBeHidden();
  expect(await written(tb)).toEqual([]);
});

test('make one from the field: search, Enter, label; Undo takes it back; no board is written', async ({
  tb,
  page,
}) => {
  await boot(tb);
  await tb.card('rolls').hover();
  await expect(pin(tb)).toHaveText('Link');
  await pin(tb).click();
  await expect(input(tb)).toBeFocused();
  await page.keyboard.type('breakf');
  await expect(panel(tb).locator('h4')).toHaveText(['Bakery / Opening day', 'Kitchen']);
  await page.keyboard.press('Enter');
  await expect(panel(tb).locator('.xl-label')).toBeFocused();
  await page.keyboard.type('needed for');
  await page.keyboard.press('Enter');
  await expect(panel(tb).locator('.xl-meta')).toHaveText('needed for· Bakery / Opening day');
  await expect
    .poll(() => stored(tb))
    .toMatchObject([{ a: link.a, b: link.b, label: 'needed for' }]);
  await expect(tb.page.locator('#toast-text')).toHaveText('Linked to #3 Breakfast');
  await undo(tb).click();
  await expect.poll(() => stored(tb)).toEqual([]);
  expect(await written(tb)).toEqual(['crosslinks']);
  expect(await tb.fake.serverDocs('boards')).toEqual({ menu, opening, kitchen });
});

test('a label that is left by a click is saved, and Esc keeps the old one', async ({
  tb,
  page,
}) => {
  await boot(tb, { 'crosslinks/l': link });
  await pin(tb).click();
  await act(tb, 'label').click();
  await page.keyboard.type('feeds');
  await panel(tb).locator('.xl-type').click();
  await expect.poll(() => stored(tb)).toMatchObject([{ label: 'feeds' }]);
  await act(tb, 'label').click();
  await page.keyboard.type('nothing');
  await page.keyboard.press('Escape');
  await expect(panel(tb).locator('.xl-meta b')).toHaveText('feeds');
  await expect(panel(tb)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel(tb)).toBeHidden();
  expect(await stored(tb)).toMatchObject([{ label: 'feeds' }]);
});

test('someone else’s change does not take away a label being written', async ({ tb, page }) => {
  await boot(tb, { 'crosslinks/l': link });
  await pin(tb).click();
  await act(tb, 'label').click();
  await page.keyboard.type('mine');
  await tb.fake.remoteSet('crosslinks/l', { ...link, dir: 'both' });
  await expect(panel(tb).locator('.xl-meta path')).toHaveAttribute('d', /9\.5 4\.5/);
  await expect(panel(tb).locator('.xl-label')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect.poll(() => stored(tb)).toMatchObject([{ dir: 'both', label: 'mine' }]);
});

test('reverse, arrow style, delete and Undo write only the link', async ({ tb }) => {
  await boot(tb, { 'crosslinks/l': link });
  await pin(tb).click();
  await act(tb, 'reverse').click();
  await expect(panel(tb).locator('.xl-link')).toHaveClass(/\bin\b/);
  await expect.poll(() => stored(tb)).toEqual([{ ...link, a: link.b, b: link.a }]);
  await act(tb, 'reverse').click();
  await act(tb, 'style').click();
  await expect.poll(() => stored(tb)).toEqual([{ ...link, dir: 'both' }]);
  await act(tb, 'delete').click();
  await expect(panel(tb)).toBeHidden();
  await expect.poll(() => stored(tb)).toEqual([]);
  await expect(pin(tb)).toHaveAttribute('data-kind', 'none');
  await undo(tb).click();
  await expect.poll(() => stored(tb)).toEqual([{ ...link, dir: 'both' }]);
  expect(await written(tb)).toEqual(['crosslinks']);
});

test('a card of this board gets a normal link, and one already linked is not linked twice', async ({
  tb,
  page,
}) => {
  await boot(tb, { 'crosslinks/l': link });
  await pin(tb).click();
  await input(tb).fill('breakfast');
  await page.keyboard.press('Enter');
  await expect(panel(tb).locator('.xl-tools')).toBeVisible();
  expect(await stored(tb)).toEqual([link]);
  await input(tb).fill('#8');
  await expect(panel(tb).locator('h4')).toHaveText('Bakery / Menu · this board');
  await page.keyboard.press('Enter');
  await expect(panel(tb)).toBeHidden();
  await expect
    .poll(async () => (await tb.fake.serverDoc('boards/menu'))?.links)
    .toMatchObject([{ a: 'rolls', b: 'jam', dir: 'forward' }]);
  expect(await stored(tb)).toEqual([link]);
});

test('delete the linked card: struck through with Delete link; undo brings it back', async ({
  tb,
  page,
}) => {
  await boot(tb, { 'crosslinks/l': link }, 'b-opening');
  await tb.card('breakfast').hover();
  await tb.card('breakfast').locator('.card-del').click();
  await tb.leaveField();
  await expect(tb.status).toHaveText(STATUS.saved);
  await tb.navigateHash('b-menu');
  await expect(pin(tb)).toHaveAttribute('data-kind', 'gone');
  await expect(pin(tb)).toHaveText('Breakfast');
  await tb.fake.remoteSet('boards/opening', opening);
  await expect(pin(tb)).toHaveAttribute('data-kind', 'link');

  // On the card's own board, with Ctrl+Z.
  await tb.card('rolls').hover();
  await tb.card('rolls').locator('.card-del').click();
  await expect(tb.card('rolls')).toHaveCount(0);
  await page.keyboard.press('Control+z');
  await expect(pin(tb)).toHaveText('Breakfast');

  await tb.fake.remoteDelete('boards/opening');
  await expect(pin(tb)).toHaveAttribute('data-kind', 'gone');
  await pin(tb).click();
  await expect(panel(tb).locator('.xl-bubble')).toHaveText('#3 BreakfastThis card was deleted.');
  await expect(act(tb, 'go')).toHaveCount(0);
  await act(tb, 'delete').click();
  await expect.poll(() => stored(tb)).toEqual([]);
});

test('a locked board: links can be read and followed, not changed', async ({ tb }) => {
  await boot(tb, { 'boards/menu': { ...menu, lock: true }, 'crosslinks/l': link });
  await tb.card('jam').hover();
  await expect(pin(tb, 'jam')).toBeHidden();
  await pin(tb).click();
  await expect(act(tb, 'go')).toBeVisible();
  await expect(panel(tb).locator('[data-act]')).toHaveCount(1);
  await expect(input(tb)).toBeHidden();
});

test('links that can’t be read show no pins', async ({ tb }) => {
  await boot(tb, { 'crosslinks/l': link });
  await expect(pin(tb)).toBeVisible();
  expect(await tb.fake.failListeners('unavailable', undefined, 'crosslinks')).toBe(1);
  await expect(pin(tb)).toBeHidden();
  await expect(tb.status).toHaveText(STATUS.saved);
});

test('a write that fails says so and leaves nothing behind', async ({ tb, page }) => {
  await boot(tb);
  await pin(tb).focus();
  await page.keyboard.press('Enter');
  await input(tb).fill('chairs');
  await tb.fake.failNext({ op: 'db.set', code: 'unavailable' });
  await page.keyboard.press('Enter');
  await expect(page.locator('#toast-text')).toHaveText(/couldn’t be saved/);
  await expect(undo(tb)).toBeHidden();
  await expect(panel(tb).locator('.xl-link')).toHaveCount(0);
  await expect(tb.status).toHaveText(STATUS.saved);
});

test('the panel and the comments take turns; the board’s keys stay out of the panel', async ({
  tb,
  page,
}) => {
  await boot(tb, { 'crosslinks/l': link });
  const comments = page.locator('#comments');
  await pin(tb).click();
  await page.keyboard.press('Delete');
  await expect(tb.card('rolls')).toHaveCount(1);
  await tb.card('rolls').locator('.cmt-tab').click();
  await expect(comments).toBeVisible();
  await expect(panel(tb)).toBeHidden();
  await pin(tb).click();
  await expect(panel(tb)).toBeVisible();
  await expect(comments).toBeHidden();
  await tb.card('jam').locator('.card-num').click();
  await expect(panel(tb)).toBeHidden();
});

test('text from other boards is never markup', async ({ tb }) => {
  const evil = '<img src=x onerror=alert(1)>';
  await boot(tb, {
    'boards/opening': {
      ...opening,
      name: evil,
      cards: [cardDoc('breakfast', 3, 0, 0, evil, { desc: evil })],
    },
    'groups/g': { name: 'G', createdAt: 1, sheets: [{ id: 'kitchen', name: 'K' }] },
    'crosslinks/l': { ...link, label: evil },
  });
  await expect(pin(tb)).toHaveText(evil);
  await pin(tb).hover();
  await expect(tb.page.locator('#xlinks-tip')).toContainText(evil);
  await pin(tb).click();
  await expect(panel(tb).locator('.xl-meta')).toContainText(evil);
  await expect(panel(tb).locator('img')).toHaveCount(0);
});
