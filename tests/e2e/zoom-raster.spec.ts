// Bug 56: zoomed out, parts of the board were never drawn.
//
// #world carried `will-change: transform` all the time, so Chromium drew it
// once at a fixed scale and only shrank that drawing on zoom. Zoomed out, the
// tiles for the visible area outgrew a small GPU memory budget (as in the
// Claude desktop app) and the rest stayed blank. The hint is now on only
// while the view moves; once it settles the board is drawn at the zoom shown.
import { boardDoc, cardDoc, expect, KEYS, test, type Tether } from './fixtures';
import { linkDoc } from './helpers/docs';
import { bootBoard } from './helpers/editing';

const COLS = 12;
const COUNT = 120;
const cards = Array.from({ length: COUNT }, (_, i) =>
  cardDoc(`c${i}`, i + 1, (i % COLS) * 420, Math.floor(i / COLS) * 260, `Card ${i + 1}`, {
    desc: `Some description text that wraps over a line or two for card ${i + 1}`,
  }),
);
const links = cards.slice(1).map((c, i) => linkDoc(`l${i}`, `c${i}`, c.id));
const doc = boardDoc('Big', 1, cards, { links });

// A small GPU memory budget, as the Claude desktop app has, on a dense display.
test.use({
  viewport: { width: 1750, height: 830 },
  deviceScaleFactor: 2,
  launchOptions: { args: ['--force-gpu-mem-available-mb=64'] },
});

const willChange = (tb: Tether): Promise<string> =>
  tb.page.evaluate(() => getComputedStyle(document.querySelector('#world')!).willChange);

test.describe('the board layer while the view moves (bug 56)', () => {
  test('carries the transform hint only until the view settles', async ({ tb, page }) => {
    await bootBoard(tb, doc);
    await expect.poll(() => willChange(tb)).toBe('auto');
    await page.mouse.move(640, 360);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, 200);
    await page.keyboard.up('Control');
    expect(await willChange(tb)).toBe('transform');
    await expect.poll(() => willChange(tb)).toBe('auto');
  });
});

test.describe('zoomed out on a small GPU budget (bug 56)', () => {
  test('every card on screen is drawn at 30%', async ({ tb, page }) => {
    await tb.boot({
      claude: { db: { docs: { 'boards/b1': doc } } },
      localStorage: {
        [KEYS.viewPrefix + 'b1']: JSON.stringify({ x: 20, y: 60, k: 0.3 }),
        [KEYS.last]: 'b1',
        [KEYS.theme]: 'dark',
      },
    });
    await expect(page.locator('#zoom-level')).toHaveText('30%');
    // Past the settle delay, with time to draw.
    await page.waitForTimeout(800);

    // Each card fully on screen, clear of the toolbar and the hint bar.
    const boxes = await page.locator('.card').evaluateAll((els) =>
      els
        .map((e) => e.getBoundingClientRect())
        .filter((r) => r.top > 70 && r.bottom < 760 && r.left > 0 && r.right < 1750)
        .map((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height })),
    );
    expect(boxes.length).toBeGreaterThan(20);
    const png = (await page.screenshot()).toString('base64');
    // Count the pixels in each card that are brighter than the canvas: its
    // title, text and border. A card that was never drawn has none.
    const lit = await page.evaluate(
      async ({ png, boxes }) => {
        const img = new Image();
        img.src = 'data:image/png;base64,' + png;
        await img.decode();
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext('2d')!;
        g.drawImage(img, 0, 0);
        const s = img.width / window.innerWidth;
        return boxes.map((b) => {
          const d = g.getImageData(b.x * s, b.y * s, b.w * s, b.h * s).data;
          let n = 0;
          for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 300) n++;
          return n;
        });
      },
      { png, boxes },
    );
    const blank = lit.filter((n) => n < 20).length;
    expect(blank, `${blank} of ${lit.length} cards were not drawn`).toBe(0);
  });
});
