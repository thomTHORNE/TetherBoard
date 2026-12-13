// Solo and the frame menu (docs/workflow-map.md row 3; modules.md §5.22):
// Solo keeps one frame open and minimizes every other one; Esc or the
// toolbar chip's × brings back exactly the frames minimized before. Like
// minimizing, it is this viewer's alone: nothing is written to the board, and
// Solo itself is not remembered (the stored record keeps the frames
// minimized before it).
import type { Page } from '@playwright/test';
import { boardDoc, cardDoc, expect, test } from './fixtures';
import { frameDoc } from './helpers/docs';
import { BOARD, bootBoard, frameEl, ORIGIN_VIEW } from './helpers/editing';
import type { Tether } from './fixtures';

const MIN_KEY = 'tether-min-v1-' + BOARD;

const cards = [
  cardDoc('c1', 1, 100, 200, 'One'),
  cardDoc('c2', 2, 500, 200, 'Two'),
  cardDoc('c3', 3, 900, 200, 'Three'),
];
const frames = [
  frameDoc('f1', 'Alpha', 80, 180, 304, 145, ['c1']),
  frameDoc('f2', 'Beta', 480, 180, 304, 145, ['c2']),
  frameDoc('f3', 'Gamma', 880, 180, 304, 145, ['c3']),
];
const board = boardDoc('Solo', 1, cards, { frames });

const minIds = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('#frames .frame.min')].map((el) => el.dataset.id),
  );

async function menu(tb: Tether, id: string, item: string): Promise<void> {
  await frameEl(tb, id).locator('.frame-title').hover();
  await frameEl(tb, id).locator('.frame-more').click();
  await tb.page.locator('#frame-menu').getByRole('menuitem', { name: item }).click();
}

/** Boots with `min` already minimized in this browser. */
async function bootWith(tb: Tether, min: string[]): Promise<void> {
  if (!min.length) return bootBoard(tb, board);
  await tb.boot({
    claude: { db: { docs: { ['boards/' + BOARD]: board } } },
    localStorage: {
      ['tether-view-v2-' + BOARD]: ORIGIN_VIEW,
      'tether-last-board': BOARD,
      [MIN_KEY]: JSON.stringify({ min, chip: [] }),
    },
  });
}

test('Solo from the frame menu minimizes every other frame; the chip names it; nothing is saved', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board);
  await frameEl(tb, 'f2').locator('.frame-title').hover();
  await frameEl(tb, 'f2').locator('.frame-more').click();
  await expect(page.locator('#frame-menu [role=menuitem]')).toHaveText([
    'MinimizeM',
    'Solo this frameShift M',
    'Minimize all others',
    'Open all frames',
    'Delete frame',
  ]);
  await page.locator('#frame-menu').getByRole('menuitem', { name: 'Solo this frame' }).click();
  await expect(page.locator('#frame-menu')).toBeHidden();
  expect(await minIds(page)).toEqual(['f1', 'f3']);
  await expect(frameEl(tb, 'f1')).toHaveClass(/\bfaded\b/);
  await expect(tb.card('c2')).toBeVisible();
  await expect(page.locator('#solo-chip')).toBeVisible();
  await expect(page.locator('#solo-name')).toHaveText('Beta');
  // Solo is not remembered: nothing was minimized before it.
  expect(await tb.localItem(MIN_KEY)).toBeNull();
  await page.waitForTimeout(400);
  expect(await tb.fake.writes()).toEqual([]);
});

test('Esc ends Solo and brings back exactly the frames minimized before', async ({ tb, page }) => {
  await bootWith(tb, ['f3']);
  expect(await minIds(page)).toEqual(['f3']);
  await menu(tb, 'f1', 'Solo this frame');
  expect(await minIds(page)).toEqual(['f2', 'f3']);
  // Opening a tile during Solo lasts only until it ends.
  await frameEl(tb, 'f2').dblclick({ position: { x: 120, y: 50 } });
  expect(await minIds(page)).toEqual(['f3']);
  expect(JSON.parse((await tb.localItem(MIN_KEY)) ?? 'null')).toEqual({ min: ['f3'], chip: [] });
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('#solo-chip')).toBeHidden();
  expect(await minIds(page)).toEqual(['f3']);
  await expect(frameEl(tb, 'f3')).not.toHaveClass(/\bfaded\b/);
});

test('the chip’s × ends Solo; Shift+M on a selected frame toggles it', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await frameEl(tb, 'f3').locator('.frame-title').click();
  await page.keyboard.press('Escape');
  await frameEl(tb, 'f3').click({ position: { x: 290, y: 140 } });
  await expect(frameEl(tb, 'f3')).toHaveClass(/\bselected\b/);
  await page.keyboard.press('Shift+M');
  expect(await minIds(page)).toEqual(['f1', 'f2']);
  await page.locator('#solo-end').click();
  expect(await minIds(page)).toEqual([]);
  await expect(page.locator('#solo-chip')).toBeHidden();
  await frameEl(tb, 'f3').click({ position: { x: 290, y: 140 } });
  await page.keyboard.press('Shift+M');
  await expect(page.locator('#solo-name')).toHaveText('Gamma');
  await page.keyboard.press('Shift+M');
  await expect(page.locator('#solo-chip')).toBeHidden();
  expect(await minIds(page)).toEqual([]);
});

test('Solo on another frame during Solo still ends back at the first “before”', async ({
  tb,
  page,
}) => {
  await bootWith(tb, ['f3']);
  await menu(tb, 'f1', 'Solo this frame');
  await frameEl(tb, 'f2').locator('.frame-title').hover();
  await frameEl(tb, 'f2').locator('.frame-more').click();
  await page.locator('#frame-menu').getByRole('menuitem', { name: 'Solo this frame' }).click();
  expect(await minIds(page)).toEqual(['f1', 'f3']);
  await expect(page.locator('#solo-name')).toHaveText('Beta');
  await page.locator('#solo-end').click();
  expect(await minIds(page)).toEqual(['f3']);
});

test('Minimize all others and Open all frames stay, and are remembered', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await menu(tb, 'f1', 'Minimize all others');
  expect(await minIds(page)).toEqual(['f2', 'f3']);
  await expect(page.locator('#solo-chip')).toBeHidden();
  await expect(frameEl(tb, 'f2')).not.toHaveClass(/\bfaded\b/);
  expect(JSON.parse((await tb.localItem(MIN_KEY)) ?? 'null')).toEqual({
    min: ['f2', 'f3'],
    chip: [],
  });
  await menu(tb, 'f2', 'Open all frames');
  expect(await minIds(page)).toEqual([]);
  expect(await tb.localItem(MIN_KEY)).toBeNull();
});

test('a reload during Solo comes back without it, as before Solo', async ({ tb, page }) => {
  await bootWith(tb, ['f3']);
  await menu(tb, 'f1', 'Solo this frame');
  await tb.reload();
  await expect(page.locator('#solo-chip')).toBeHidden();
  expect(await minIds(page)).toEqual(['f3']);
});

test('deleting the Solo frame ends Solo and brings back the frames minimized before', async ({
  tb,
  page,
}) => {
  await bootWith(tb, ['f3']);
  await menu(tb, 'f1', 'Solo this frame');
  await frameEl(tb, 'f1').locator('.frame-title').hover();
  await frameEl(tb, 'f1').locator('.frame-del').click();
  await expect(page.locator('#solo-chip')).toBeHidden();
  expect(await minIds(page)).toEqual(['f3']);
  await expect(tb.card('c2')).toBeVisible();
});

test('Esc closes the frame menu first, without ending Solo', async ({ tb, page }) => {
  await bootBoard(tb, board);
  await menu(tb, 'f1', 'Solo this frame');
  await frameEl(tb, 'f1').locator('.frame-title').hover();
  await frameEl(tb, 'f1').locator('.frame-more').click();
  await expect(page.locator('#frame-menu')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#frame-menu')).toBeHidden();
  await expect(page.locator('#solo-chip')).toBeVisible();
});
