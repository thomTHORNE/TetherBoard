// Minimized frames (docs/workflow-map.md row 2; modules.md §3.9, §5.21): a
// frame becomes a tile at its top-left corner, its cards hide behind it,
// links into it end on the tile (merged, with a count), links inside it
// hide. The choice is this viewer's: it lives in localStorage
// (`tether-min-v1-<board>`) and never in the board, so minimizing writes
// nothing and a minimized frame never saves its tile's size.
//
// Boards are seeded with the view at the origin: card coordinates are client
// coordinates. Cards are 264 × 105 px.
import { boardDoc, cardDoc, expect, test } from './fixtures';
import { TYPE_COLORS, frameDoc, linkDoc, typeTag } from './helpers/docs';
import { BOARD, bootBoard, frameEl } from './helpers/editing';

const MIN_KEY = 'tether-min-v1-' + BOARD;

const c1 = cardDoc('c1', 1, 100, 200, 'One', { tags: [typeTag('t1', 'Risk')] });
const c2 = cardDoc('c2', 2, 450, 260, 'Two', { done: true, tags: [typeTag('t2', 'Risk')] });
const c3 = cardDoc('c3', 3, 900, 500, 'Three');
const c4 = cardDoc('c4', 4, 100, 520, 'Four', { tags: [typeTag('t4', 'Goal')] });
// c1 and c2: x 100-714, y 200-365, padded by 20.
const group = frameDoc('f1', 'Group', 80, 180, 654, 205, ['c1', 'c2']);
const links = [
  linkDoc('l1', 'c3', 'c1'),
  linkDoc('l2', 'c3', 'c2'),
  linkDoc('l3', 'c1', 'c2', 'forward', { label: 'inside' }),
  linkDoc('l4', 'c4', 'c3'),
];
const board = boardDoc('Min', 1, [c1, c2, c3, c4], { frames: [group], links });

const tile = (tb: Parameters<typeof frameEl>[0]) => frameEl(tb, 'f1');
const linkShown = (tb: Parameters<typeof frameEl>[0], id: string) =>
  tb.page.locator(`#links-back g.lb:has(> .link-hit[data-link="${id}"])`);

async function minimize(tb: Parameters<typeof frameEl>[0]): Promise<void> {
  // The frame's middle is under its cards: its head is not.
  await tile(tb).locator('.frame-title').hover();
  await tile(tb).locator('.frame-min').click();
  await expect(tile(tb)).toHaveClass(/\bmin\b/);
}

test('the frame button minimizes it to a tile at its corner; nothing is written to the board', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board);
  await minimize(tb);
  await expect(tile(tb)).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 80, 180)');
  await expect(tile(tb)).toHaveCSS('width', '264px');
  await expect(tile(tb).locator('.tile-count')).toHaveText('2 cards');
  await expect(tile(tb).locator('.tile-line')).toHaveText('1 done · 1 open');
  await expect(tile(tb).locator('.tile-bar span')).toHaveCount(1);
  await expect(tile(tb).locator('.tile-bar span')).toHaveAttribute('title', 'Risk');
  await expect(tb.card('c1')).toBeHidden();
  await expect(tb.card('c2')).toBeHidden();
  await expect(tb.card('c3')).toBeVisible();
  await expect(tile(tb).locator('.frame-min')).toHaveAttribute('aria-label', 'Open frame');
  expect(JSON.parse((await tb.localItem(MIN_KEY)) ?? 'null')).toEqual({ min: ['f1'], chip: [] });
  await page.waitForTimeout(400);
  expect(await tb.fake.writes()).toEqual([]);

  await tile(tb).locator('.frame-min').click();
  await expect(tile(tb)).not.toHaveClass(/\bmin\b/);
  // Fitted around the cards again (tagged cards are 127 px tall).
  await expect(tile(tb)).toHaveCSS('width', '654px');
  await expect(tile(tb)).toHaveCSS('height', '227px');
  await expect(tb.card('c1')).toBeVisible();
  expect(await tb.localItem(MIN_KEY)).toBeNull();
  expect(await tb.fake.writes()).toEqual([]);
});

test('links into the tile end on it, merged with a count; links inside it hide', async ({ tb }) => {
  await bootBoard(tb, board);
  await expect(linkShown(tb, 'l3')).toBeVisible();
  await minimize(tb);
  await expect(linkShown(tb, 'l3')).toBeHidden();
  await expect(tb.page.locator('.link-label[data-link="l3"]')).toBeHidden();
  // l1 and l2 both join c3 and the tile: one line, drawn as l1, labelled ×2.
  await expect(linkShown(tb, 'l1')).toBeVisible();
  await expect(linkShown(tb, 'l2')).toBeHidden();
  await expect(tb.page.locator('.link-label[data-link="l1"]')).toHaveText('×2');
  await expect(linkShown(tb, 'l4')).toBeVisible();
  // The line ends on the tile's edge: its last point is within the tile's box.
  const d = (await tb.page.locator('#links-back .link-base').first().getAttribute('d')) ?? '';
  const box = await tile(tb).boundingBox();
  const nums = d.match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
  const [ex, ey] = nums.slice(-2);
  expect(box).not.toBeNull();
  if (box) {
    expect(ex).toBeGreaterThanOrEqual(box.x - 1);
    expect(ex).toBeLessThanOrEqual(box.x + box.width + 1);
    expect(ey).toBeGreaterThanOrEqual(box.y - 1);
    expect(ey).toBeLessThanOrEqual(box.y + box.height + 1);
  }

  await tb.page.keyboard.press('m');
  await tb.page.keyboard.press('m');
  // M works on the selected frame: the tile was selected by its button.
  await expect(tile(tb)).toHaveClass(/\bmin\b/);
  await tile(tb).dblclick({ position: { x: 120, y: 50 } });
  await expect(tile(tb)).not.toHaveClass(/\bmin\b/);
  await expect(linkShown(tb, 'l2')).toBeVisible();
  await expect(linkShown(tb, 'l3')).toBeVisible();
  await expect(tb.page.locator('.link-label[data-link="l1"]')).toBeHidden();
  await expect(tb.page.locator('.link-label[data-link="l3"]')).toHaveText('inside');
});

test('the tile’s toggle switches it to a chip, remembered for the next time', async ({ tb }) => {
  await bootBoard(tb, board);
  await minimize(tb);
  await tile(tb).locator('.frame-style').click();
  await expect(tile(tb)).toHaveClass(/\bchip\b/);
  await expect(tile(tb).locator('.tile-count')).toHaveText('2');
  await expect(tile(tb).locator('.tile-body')).toBeHidden();
  expect(JSON.parse((await tb.localItem(MIN_KEY)) ?? 'null')).toEqual({
    min: ['f1'],
    chip: ['f1'],
  });
  await tile(tb).locator('.frame-min').click();
  await expect(tile(tb)).not.toHaveClass(/\bchip\b/);
  await tile(tb).locator('.frame-min').click();
  await expect(tile(tb)).toHaveClass(/\bchip\b/);
});

test('minimized frames are remembered in this browser across a reload', async ({ tb }) => {
  await bootBoard(tb, board);
  await minimize(tb);
  await tb.reload();
  await expect(tile(tb)).toHaveClass(/\bmin\b/);
  await expect(tb.card('c1')).toBeHidden();
  await expect(tb.page.locator('.link-label[data-link="l1"]')).toHaveText('×2');
});

test('hovering the tile lists its cards; clicking one opens the frame on it', async ({ tb }) => {
  await bootBoard(tb, board);
  await minimize(tb);
  await tb.page.mouse.move(0, 0);
  await tile(tb).hover({ position: { x: 120, y: 60 } });
  const peek = tb.page.locator('#tile-peek');
  await expect(peek).toBeVisible();
  await expect(peek.locator('.peek-head span')).toHaveText('2 cards in Group');
  await expect(peek.locator('.peek-card')).toHaveText(['#1One', '#2Two']);
  await peek.locator('.peek-card[data-card="c2"]').click();
  await expect(tile(tb)).not.toHaveClass(/\bmin\b/);
  await expect(peek).toBeHidden();
  await expect(tb.card('c2')).toHaveClass(/\bselected\b/);
});

test('a filter that matches cards behind the tile rings it and counts them', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board);
  await minimize(tb);
  await page.locator('#filter-input').click();
  await page.keyboard.type('Goal');
  await page.keyboard.press('Enter');
  await expect(tile(tb)).not.toHaveClass(/\bmatch\b/);
  await page.locator('#filter-input').click();
  await page.keyboard.type('Risk');
  await page.keyboard.press('Enter');
  await expect(tile(tb)).toHaveClass(/\bmatch\b/);
  await expect(tile(tb).locator('.tile-count')).toHaveText('2 match');
});

test('going to a card by #number opens its frame', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await minimize(tb);
  await page.locator('#filter-input').click();
  await page.keyboard.type('#2');
  await page.keyboard.press('Enter');
  await expect(tile(tb)).not.toHaveClass(/\bmin\b/);
  await expect(tb.card('c2')).toBeVisible();
  await expect(tb.card('c2')).toHaveClass(/\bselected\b/);
});

test('dropping a card on the tile adds it to the frame, which stays minimized', async ({ tb }) => {
  await bootBoard(tb, board);
  await minimize(tb);
  // c3's grip is near its top-left; drag it so the pointer lands on the tile.
  const g = await tb.startCardDrag('c3');
  const grip = await tb.card('c3').locator('.grip').boundingBox();
  const box = await tile(tb).boundingBox();
  if (!grip || !box) throw new Error('no boxes');
  await g.moveBy(
    box.x + 60 - (grip.x + grip.width / 2),
    box.y + 40 - (grip.y + grip.height / 2),
    8,
  );
  await expect(tile(tb)).toHaveClass(/\bdrop\b/);
  await g.drop();
  await expect(tile(tb)).toHaveClass(/\bmin\b/);
  await expect(tb.card('c3')).toBeHidden();
  await expect(tile(tb).locator('.tile-count')).toHaveText('3 cards');
  await tb.waitForSaved();
  const saved = await tb.savedBoards();
  const fr = (saved[BOARD] as { frames: { cards: string[]; w: number; h: number }[] }).frames[0];
  expect(fr.cards).toEqual(['c1', 'c2', 'c3']);
  // The frame keeps its last open size, never the tile's.
  expect([fr.w, fr.h]).toEqual([654, 227]);
  // c4 → c3 now ends on the tile; c3 → c1, c2 are inside it.
  await expect(linkShown(tb, 'l1')).toBeHidden();
  await expect(linkShown(tb, 'l4')).toBeVisible();
});

test('dragging the tile moves the frame and its cards; the saved frame keeps its open size', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board);
  await minimize(tb);
  const box = await tile(tb).boundingBox();
  if (!box) throw new Error('no tile');
  await page.mouse.move(box.x + 200, box.y + 50);
  await page.mouse.down();
  await page.mouse.move(box.x + 250, box.y + 80, { steps: 5 });
  await page.mouse.up();
  await expect(tile(tb)).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 130, 210)');
  await tb.waitForSaved();
  const saved = (await tb.savedBoards())[BOARD] as {
    cards: { id: string; x: number; y: number }[];
    frames: { x: number; y: number; w: number; h: number }[];
  };
  expect(saved.frames[0]).toMatchObject({ x: 130, y: 210, w: 654, h: 227 });
  expect(saved.cards.slice(0, 2).map((c) => [c.id, c.x, c.y])).toEqual([
    ['c1', 150, 230],
    ['c2', 500, 290],
  ]);
});

test('select-all and the marquee leave out cards behind a tile', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await minimize(tb);
  await page.keyboard.press('Escape');
  await page.keyboard.press('ControlOrMeta+a');
  await expect(page.locator('#cards .card.multi')).toHaveCount(2);
  await expect(tb.card('c1')).not.toHaveClass(/\bmulti\b/);
});

test('a frame minimized with a card selected selects the frame instead', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await tb.selectCard('c1');
  await tile(tb).locator('.frame-title').hover();
  await tile(tb).locator('.frame-min').click();
  await expect(tile(tb)).toHaveClass(/\bselected\b/);
  await expect(page.locator('#cards .card.selected')).toHaveCount(0);
});

test('typing a longer title widens a chip tile, and its links follow the new edge', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board);
  await minimize(tb);
  await tile(tb).locator('.frame-style').click();
  await expect(tile(tb)).toHaveClass(/\bchip\b/);
  const path = page.locator('#links-back g.lb:has(> .link-hit[data-link="l1"]) .link-base');
  const before = await path.getAttribute('d');
  await tile(tb).locator('.frame-title').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' with a much longer title');
  // The line was redrawn for the wider tile, and still ends on the tile's box.
  await expect(path).not.toHaveAttribute('d', before ?? '');
  const box = await tile(tb).boundingBox();
  const nums = ((await path.getAttribute('d')) ?? '').match(/-?\d+(\.\d+)?/g)?.map(Number) ?? [];
  const [ex, ey] = nums.slice(-2);
  expect(box).not.toBeNull();
  if (box) {
    expect(ex).toBeGreaterThanOrEqual(box.x - 1);
    expect(ex).toBeLessThanOrEqual(box.x + box.width + 1);
    expect(ey).toBeGreaterThanOrEqual(box.y - 1);
    expect(ey).toBeLessThanOrEqual(box.y + box.height + 1);
  }
});

// The approved mockups (design audit 7A, docs/workflow-map.md row 11A).
test.describe('tile design (row 11A)', () => {
  // A second frame around c4 alone, below the first.
  const goals = frameDoc('f2', 'Goals', 80, 500, 304, 145, ['c4']);
  const two = boardDoc('Min', 1, [c1, c2, c3, c4], { frames: [group, goals], links });
  const tile2 = (tb: Parameters<typeof frameEl>[0]) => frameEl(tb, 'f2');
  // A press on empty canvas: nothing selected or focused, the pointer away from the tiles.
  const away = async (tb: Parameters<typeof frameEl>[0]) => {
    await tb.page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await tb.page.keyboard.press('Escape');
    await tb.page.mouse.move(1100, 300);
    await expect(tb.page.locator('#frames .frame.selected')).toHaveCount(0);
  };

  test('the chevron at the front opens the tile; hover shows the style toggle and the menu, never delete', async ({
    tb,
  }) => {
    await bootBoard(tb, board);
    await minimize(tb);
    await away(tb);
    const chevron = tile(tb).locator('.frame-min');
    await expect(chevron).toHaveCSS('opacity', '1');
    await expect(chevron).toHaveAttribute('aria-label', 'Open frame');
    const cb = await chevron.boundingBox();
    const tb2 = await tile(tb).locator('.frame-title').boundingBox();
    if (!cb || !tb2) throw new Error('no boxes');
    expect(cb.x).toBeLessThan(tb2.x);
    await expect(tile(tb).locator('.frame-style')).toBeHidden();
    await expect(tile(tb).locator('.frame-more')).toBeHidden();
    await expect(tile(tb).locator('.tile-count')).toBeVisible();

    await tile(tb).hover({ position: { x: 120, y: 50 } });
    await expect(tile(tb).locator('.frame-style')).toBeVisible();
    await expect(tile(tb).locator('.frame-more')).toBeVisible();
    await expect(tile(tb).locator('.frame-del')).toBeHidden();
    // The count gives the buttons its place and starts the line instead.
    await expect(tile(tb).locator('.tile-count')).toBeHidden();
    await expect(tile(tb).locator('.tile-line')).toHaveAttribute('data-count', '2 cards');

    await chevron.click();
    await expect(tile(tb)).not.toHaveClass(/\bmin\b/);
  });

  test('a tile is deleted from its menu; the cards stay', async ({ tb, page }) => {
    await bootBoard(tb, board);
    await minimize(tb);
    await tile(tb).hover({ position: { x: 120, y: 50 } });
    await tile(tb).locator('.frame-more').click();
    const del = page.locator('#frame-menu').getByRole('menuitem', { name: 'Delete frame' });
    await expect(del).toHaveClass(/\bmenu-danger\b/);
    await del.click();
    await expect(page.locator('#frame-menu')).toBeHidden();
    await expect(tile(tb)).toHaveCount(0);
    await expect(tb.card('c1')).toBeVisible();
    await tb.waitForSaved();
    const saved = (await tb.savedBoards())[BOARD] as { frames: unknown[]; cards: unknown[] };
    expect(saved.frames).toEqual([]);
    expect(saved.cards).toHaveLength(4);
  });

  test('a filter names the matches on the tile and dims tiles with none', async ({ tb, page }) => {
    await bootBoard(tb, two);
    await minimize(tb);
    await tile2(tb).locator('.frame-title').hover();
    await tile2(tb).locator('.frame-min').click();
    await expect(tile2(tb)).toHaveClass(/\bmin\b/);
    await page.locator('#filter-input').click();
    await page.keyboard.type('Risk');
    await page.keyboard.press('Enter');
    await expect(tile(tb).locator('.tile-count')).toHaveText('2 match');
    await expect(tile(tb).locator('.tile-line')).toHaveText('#1 One · #2 Two');
    await expect(tile2(tb)).toHaveClass(/\bnomatch\b/);
    await expect(tile2(tb).locator('.tile-line')).toHaveText('no match');
    await away(tb);
    await expect(tile2(tb)).toHaveCSS('opacity', '0.45');

    await page.locator('#filter-input').click();
    await page.keyboard.press('Backspace'); // empty input: removes the Risk chip
    await expect(tile2(tb)).not.toHaveClass(/\bnomatch\b/);
    await expect(tile2(tb).locator('.tile-line')).toHaveText('0 done · 1 open');
    await expect(tile(tb).locator('.tile-line')).toHaveText('1 done · 1 open');
  });

  test('the peek marks each card with its type colour', async ({ tb }) => {
    await bootBoard(tb, two);
    await tile2(tb).locator('.frame-title').hover();
    await tile2(tb).locator('.frame-min').click();
    await tb.page.mouse.move(0, 0);
    await tile2(tb).hover({ position: { x: 120, y: 50 } });
    const dot = tb.page.locator('#tile-peek .peek-card[data-card="c4"] .peek-dot');
    await expect(dot).toBeVisible();
    const goal =
      TYPE_COLORS.Goal.slice(1)
        .match(/../g)
        ?.map((h) => parseInt(h, 16)) ?? [];
    await expect(dot).toHaveCSS('background-color', `rgb(${goal.join(', ')})`);
  });

  test('a chip is only as wide as its title and count', async ({ tb }) => {
    await bootBoard(tb, board);
    await minimize(tb);
    await tile(tb).hover({ position: { x: 120, y: 50 } });
    await tile(tb).locator('.frame-style').click();
    await expect(tile(tb)).toHaveClass(/\bchip\b/);
    await away(tb);
    await expect(tile(tb)).toHaveCSS('height', '32px');
    const box = await tile(tb).boundingBox();
    if (!box) throw new Error('no chip');
    // Chevron 22 + "Group" + "2" + gaps and padding: well under the old pill.
    expect(box.width).toBeLessThan(130);
  });
});
