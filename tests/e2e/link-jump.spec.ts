// Link jump buttons: a button at each end of a link, shown at the ends of the
// hovered or selected card (both ends for a hovered or selected link), flies
// the view to the card at the other end, zooms to it and selects it.
//
// Boards are seeded with the view at the origin (helpers/editing.ts); the
// viewport is 1280 × 720.
import { boardDoc, cardDoc, expect, test, type Tether } from './fixtures';
import { linkDoc } from './helpers/docs';
import { bootBoard } from './helpers/editing';

const A = cardDoc('A', 1, 80, 150, 'Alpha');
const B = cardDoc('B', 2, 520, 150, 'Beta');
// Far off screen, and zoomed out of when the jump starts.
const F = cardDoc('F', 3, 6000, 4200, 'Far');
const links = [
  linkDoc('l1', 'A', 'B', 'forward', { as: 'right', bs: 'left' }),
  linkDoc('l2', 'B', 'F', 'forward', { as: 'bottom', bs: 'top' }),
];
const board = boardDoc('Jumps', 1, [A, B, F], { links });

const jump = (tb: Tether, link: string, end: 'a' | 'b') =>
  tb.page.locator(`.link-jump[data-link="${link}"][data-end="${end}"]`);

/** The ids of the jump buttons shown, as link:end. */
const shown = (tb: Tether) =>
  tb.page
    .locator('.link-jump.show')
    .evaluateAll((els) =>
      els.map((e) => `${(e as HTMLElement).dataset.link}:${(e as HTMLElement).dataset.end}`).sort(),
    );

/** The card's centre in client coordinates. */
async function centre(tb: Tether, id: string) {
  const b = await tb.card(id).boundingBox();
  if (!b) throw new Error('no card ' + id);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** Moves the mouse onto the card's middle (Playwright's hover() would scroll the viewport). */
async function hoverCard(tb: Tether, id: string) {
  const c = await centre(tb, id);
  await tb.page.mouse.move(c.x, c.y);
}

/** The button's centre in client coordinates. */
async function at(tb: Tether, link: string, end: 'a' | 'b') {
  const b = await jump(tb, link, end).boundingBox();
  if (!b) throw new Error('no button');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

test('hovering a card shows the jump buttons at its own ends only', async ({ tb, page }) => {
  await bootBoard(tb, board);
  expect(await shown(tb)).toEqual([]);
  await hoverCard(tb, 'A');
  await expect.poll(() => shown(tb)).toEqual(['l1:a']);
  await hoverCard(tb, 'B');
  await expect.poll(() => shown(tb)).toEqual(['l1:b', 'l2:a']);
  await page.mouse.move(1270, 700);
  await expect.poll(() => shown(tb)).toEqual([]);
});

test('a link hovered from the canvas shows none, so a click near its end selects it', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board);
  await expect(jump(tb, 'l1', 'a')).toBeAttached();
  const p = await at(tb, 'l1', 'a');
  await page.mouse.move(p.x, p.y + 60);
  await page.mouse.move(p.x, p.y);
  await expect(page.locator('#link-tools')).toHaveClass(/\bshow\b/);
  expect(await shown(tb)).toEqual([]);
  await page.mouse.down();
  await page.mouse.up();
  await expect(page.locator('#link-tools')).toHaveAttribute('data-link', 'l1');
  expect(await shown(tb)).toEqual([]);
});

test('the button sits on the line just outside the card, named for the target', async ({ tb }) => {
  await bootBoard(tb, board);
  await hoverCard(tb, 'A');
  const btn = jump(tb, 'l1', 'a');
  await expect(btn).toHaveAttribute('title', 'Go to \u201cBeta\u201d');
  await expect(btn).toHaveAttribute('aria-label', 'Go to \u201cBeta\u201d');
  const b = await at(tb, 'l1', 'a');
  const a = await tb.card('A').boundingBox();
  if (!a) throw new Error('no card');
  // The line leaves A's right edge straight toward B.
  const right = a.x + a.width,
    middle = a.y + a.height / 2;
  expect(b.x).toBeGreaterThan(right + 20);
  expect(b.x).toBeLessThan(right + 36);
  expect(Math.abs(b.y - middle)).toBeLessThan(2);
});

test('running slowly from the card along its line keeps the button, and a click flies to the other card', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board);
  await hoverCard(tb, 'A');
  const btn = jump(tb, 'l1', 'a');
  await expect(btn).toHaveClass(/\bshow\b/);
  const a = await tb.card('A').boundingBox();
  if (!a) throw new Error('no card');
  const b = await at(tb, 'l1', 'a');
  // Out of A's right edge and along the line, a pixel at a time.
  await page.mouse.move(a.x + a.width - 4, b.y);
  await page.mouse.move(b.x, b.y, { steps: 30 });
  await expect(btn).toHaveClass(/\bshow\b/);
  await page.mouse.down();
  await page.mouse.up();
  // Centred (fitAll's 20 px toolbar allowance included) at 100% and selected.
  await expect.poll(async () => (await centre(tb, 'B')).x).toBeCloseTo(640, 0);
  expect((await centre(tb, 'B')).y).toBeCloseTo(380, 0);
  await expect(page.locator('#zoom-level')).toHaveText('100%');
  await expect(tb.card('B')).toHaveClass(/\bselected\b/);
});

test('jumps reach a card far off screen and zoom back in to it, then on along the chain', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board);
  await page.locator('#zoom-out').click();
  await page.locator('#zoom-out').click();
  await hoverCard(tb, 'B');
  const p = await at(tb, 'l2', 'a');
  await page.mouse.move(p.x, p.y, { steps: 5 });
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await centre(tb, 'F')).x).toBeCloseTo(640, 0);
  expect((await centre(tb, 'F')).y).toBeCloseTo(380, 0);
  await expect(page.locator('#zoom-level')).toHaveText('100%');
  await expect(tb.card('F')).toHaveClass(/\bselected\b/);
  // F is selected, so the button at its end shows: back to B.
  await page.mouse.move(1270, 700);
  await expect.poll(() => shown(tb)).toEqual(['l2:b']);
  await expect(jump(tb, 'l2', 'b')).toHaveAttribute('title', 'Go to \u201cBeta\u201d');
  const q = await at(tb, 'l2', 'b');
  await page.mouse.move(q.x, q.y, { steps: 5 });
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await centre(tb, 'B')).x).toBeCloseTo(640, 0);
  await expect(tb.card('B')).toHaveClass(/\bselected\b/);
});

test('lines fanning out of one side get buttons that do not overlap', async ({ tb, page }) => {
  const fan = boardDoc('Fan', 1, [A, B, cardDoc('C', 3, 520, 420, 'Gamma')], {
    links: [
      linkDoc('l1', 'A', 'B', 'forward', { as: 'right', bs: 'left' }),
      linkDoc('l3', 'A', 'C', 'forward', { as: 'right', bs: 'left' }),
    ],
  });
  await bootBoard(tb, fan);
  await hoverCard(tb, 'A');
  await expect.poll(() => shown(tb)).toEqual(['l1:a', 'l3:a']);
  const p = await at(tb, 'l1', 'a'),
    q = await at(tb, 'l3', 'a');
  expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(20);
  // Each still flies to its own card.
  await page.mouse.move(q.x, q.y, { steps: 5 });
  await page.mouse.down();
  await page.mouse.up();
  await expect(tb.card('C')).toHaveClass(/\bselected\b/);
});
