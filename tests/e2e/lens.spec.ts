// The lens (docs/workflow-map.md row 5): All, Current or Focus. Per viewer,
// remembered in localStorage `tether-lens`, never written into the board.
// Current fades Done and Dropped cards and frames (with their cards); Focus
// keeps Focus cards, Focus frames and their direct neighbours bright. Faded
// things get `.ghost` and can still be clicked.
import { boardDoc, cardDoc, expect, test, type CardDoc, type JsonObject } from './fixtures';
import { frameDoc, linkDoc } from './helpers/docs';
import { bootBoard, frameEl } from './helpers/editing';

type Tb = Parameters<typeof frameEl>[0];

function withStatus(c: CardDoc, status: 'focus' | 'dropped'): JsonObject {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(c)) {
    out[k] = v as never;
    if (k === 'done') out.status = status;
  }
  return out;
}

const c1 = cardDoc('c1', 1, 100, 100, 'Goal');
const c2 = { ...cardDoc('c2', 2, 450, 100, 'Done one'), done: true };
const c3 = withStatus(cardDoc('c3', 3, 450, 300, 'Focus one'), 'focus');
const c4 = withStatus(cardDoc('c4', 4, 800, 100, 'Dropped one'), 'dropped');
const c5 = cardDoc('c5', 5, 800, 300, 'Next to focus');
const c6 = cardDoc('c6', 6, 100, 500, 'Far away');
const links = [
  linkDoc('l1', 'c1', 'c2'),
  linkDoc('l2', 'c1', 'c3'),
  linkDoc('l3', 'c3', 'c5'),
  linkDoc('l4', 'c4', 'c5'),
];
const board = boardDoc('Lens', 6, [c1, c2, c3 as never, c4 as never, c5, c6], { links });

const lensBtn = (tb: Tb, name: string) =>
  tb.page.locator('#lens').getByRole('radio', { name, exact: true, includeHidden: true });
const back = (tb: Tb, id: string) =>
  tb.page.locator(`#links-back g.lb:has(> .link-hit[data-link="${id}"])`);

async function expectGhosts(tb: Tb, ghosts: string[]): Promise<void> {
  for (const id of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6']) {
    if (ghosts.includes(id)) await expect(tb.card(id), id).toHaveClass(/\bghost\b/);
    else await expect(tb.card(id), id).not.toHaveClass(/\bghost\b/);
  }
}

test('the lens starts on All and fades nothing', async ({ tb }) => {
  await bootBoard(tb, board);
  await expect(tb.page.locator('#lens')).toHaveAttribute('role', 'radiogroup');
  await expect(lensBtn(tb, 'All')).toHaveAttribute('aria-checked', 'true');
  await expect(lensBtn(tb, 'Current')).toHaveAttribute('aria-checked', 'false');
  await expectGhosts(tb, []);
  await expect(tb.page.locator('.ghost')).toHaveCount(0);
});

test('Current fades done and dropped cards and their links', async ({ tb }) => {
  await bootBoard(tb, board);
  await tb.act(lensBtn(tb, 'Current'));
  await expect(lensBtn(tb, 'Current')).toHaveAttribute('aria-checked', 'true');
  await expectGhosts(tb, ['c2', 'c4']);
  await expect(back(tb, 'l1')).toHaveClass(/\bghost\b/);
  await expect(back(tb, 'l4')).toHaveClass(/\bghost\b/);
  await expect(back(tb, 'l2')).not.toHaveClass(/\bghost\b/);
  await expect(back(tb, 'l3')).not.toHaveClass(/\bghost\b/);
});

test('Current fades a Done frame with all its cards', async ({ tb }) => {
  const fr = { ...frameDoc('f1', 'Shipped', 80, 480, 304, 145, ['c6']), status: 'done' };
  await bootBoard(
    tb,
    boardDoc('Lens', 6, [c1, c2, c3 as never, c4 as never, c5, c6], {
      frames: [fr],
      links,
    }),
  );
  await tb.act(lensBtn(tb, 'Current'));
  await expect(frameEl(tb, 'f1')).toHaveClass(/\bghost\b/);
  await expectGhosts(tb, ['c2', 'c4', 'c6']);
});

test('Focus keeps Focus cards and their direct neighbours bright', async ({ tb }) => {
  await bootBoard(tb, board);
  await tb.act(lensBtn(tb, 'Focus'));
  await expectGhosts(tb, ['c2', 'c4', 'c6']);
  await expect(back(tb, 'l2')).not.toHaveClass(/\bghost\b/);
  await expect(back(tb, 'l1')).toHaveClass(/\bghost\b/);
  await expect(tb.page.locator('#lens-hint')).toBeHidden();
});

test('Focus with no Focus card fades nothing and shows a hint', async ({ tb }) => {
  await bootBoard(tb, boardDoc('Plain', 2, [c1, cardDoc('c2', 2, 450, 100, 'Two')]));
  await tb.act(lensBtn(tb, 'Focus'));
  await expect(tb.page.locator('#lens-hint')).toBeVisible();
  await expect(tb.page.locator('#lens-hint')).toContainText('Focus');
  await expect(tb.page.locator('.ghost')).toHaveCount(0);
  // Setting a card to Focus takes the hint away and fades the rest.
  await tb.selectCard('c1');
  await tb.page.keyboard.press('1');
  await expect(tb.page.locator('#lens-hint')).toBeHidden();
  await expect(tb.card('c2')).toHaveClass(/\bghost\b/);
});

test('a status change updates the lens at once', async ({ tb }) => {
  await bootBoard(tb, board);
  await tb.act(lensBtn(tb, 'Current'));
  await tb.selectCard('c1');
  await tb.page.keyboard.press('3');
  await expect(tb.card('c1')).toHaveClass(/\bghost\b/);
  await expect(back(tb, 'l2')).toHaveClass(/\bghost\b/);
});

test('a faded card can still be selected and edited', async ({ tb }) => {
  await bootBoard(tb, board);
  await tb.act(lensBtn(tb, 'Current'));
  await tb.selectCard('c2');
  await expect(tb.card('c2')).toHaveClass(/\bselected\b/);
  await tb.typeTitle('c2', '!');
  await expect(tb.title('c2')).toHaveValue('Done one!');
});

test('the lens is remembered across a reload and writes nothing to the board', async ({ tb }) => {
  await bootBoard(tb, board);
  await tb.act(lensBtn(tb, 'Focus'));
  await expect(tb.card('c6')).toHaveClass(/\bghost\b/);
  expect(await tb.fake.writes()).toEqual([]);
  expect(await tb.page.evaluate(() => localStorage.getItem('tether-lens'))).toBe('focus');
  await tb.reload();
  await expect(lensBtn(tb, 'Focus')).toHaveAttribute('aria-checked', 'true');
  await expect(tb.card('c6')).toHaveClass(/\bghost\b/);
  await tb.act(lensBtn(tb, 'All'));
  expect(await tb.page.evaluate(() => localStorage.getItem('tether-lens'))).toBeNull();
});

test('the lens works on a view-only board', async ({ tb }) => {
  await bootBoard(tb, board);
  await tb.fake.revoke();
  await tb.expectViewOnly();
  await tb.act(lensBtn(tb, 'Current'));
  await expectGhosts(tb, ['c2', 'c4']);
});

test('the lens is one setting for every board', async ({ tb }) => {
  await bootBoard(tb, board, { others: { other: boardDoc('Other', 1, [c2]) } });
  await tb.act(lensBtn(tb, 'Current'));
  await expect(tb.card('c2')).toHaveClass(/\bghost\b/);
  await tb.page.evaluate(() => localStorage.setItem('tether-last-board', 'other'));
  await tb.reload();
  await expect(lensBtn(tb, 'Current')).toHaveAttribute('aria-checked', 'true');
  await expect(tb.card('c2')).toHaveClass(/\bghost\b/);
});
