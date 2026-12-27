// The Scanner (docs/proposals/scanner.md, workflow-map row 16): Space, X puts a
// crosshair at the centre and the board glides under it. It changes only the
// viewer's view, and nothing meant for it may reach the board.
import type { Page } from '@playwright/test';
import { boardDoc, cardDoc, expect, KEYS, test, type JsonObject, type Tether } from './fixtures';
import { BOARD, bootBoard } from './helpers/editing';

// The viewport is 1280x720 with the view at the origin, so the crosshair starts on
// the board point 640,360. Cards are 264 wide: c1 is under it, c2 right, c3 below, c4 far.
const doc = (): JsonObject =>
  boardDoc('Plan', 4, [
    cardDoc('c1', 1, 508, 330, 'Middle', {
      tags: [{ id: 't1', prop: 'type', label: 'Idea', color: '#2783de' }],
    }),
    cardDoc('c2', 2, 1100, 330, 'Right'),
    cardDoc('c3', 3, 508, 900, 'Below', {
      tags: [{ id: 't2', prop: 'type', label: 'Idea', color: '#2783de' }],
    }),
    cardDoc('c4', 4, 3000, 2000, 'Far'),
  ]);

const layer = (tb: Tether) => tb.page.locator('#scan-layer');
const plus = (tb: Tether) => tb.page.locator('.scan-plus');
const start = async (tb: Tether) => {
  await tb.page.keyboard.press('Space');
  await tb.page.keyboard.press('x');
  await expect(layer(tb)).toBeVisible();
};
const ended = async (tb: Tether) => {
  await expect(layer(tb)).toBeHidden();
  await expect(tb.page.locator('#scan-view')).toBeHidden();
  expect(await tb.page.evaluate(() => document.pointerLockElement)).toBeNull();
};
/** The browser refuses to capture the pointer. */
const refuse = (tb: Tether) =>
  tb.page.evaluate(() => {
    Element.prototype.requestPointerLock = () => Promise.reject(new Error('refused'));
  });
const isCaptured = (tb: Tether) =>
  expect.poll(() => tb.page.evaluate(() => document.pointerLockElement?.id)).toBe('scan-layer');
/** The board point under the crosshair, and the zoom. */
const centre = (tb: Tether) =>
  tb.page.locator('#world').evaluate((el) => {
    const m = new DOMMatrix((el as HTMLElement).style.transform);
    return { x: (640 - m.e) / m.a, y: (360 - m.f) / m.a, k: m.a };
  });
const centreIs = (tb: Tether, x: number, y: number) =>
  expect
    .poll(async () => {
      const c = await centre(tb);
      return Math.abs(c.x - x) <= 1 && Math.abs(c.y - y) <= 1 ? 'there' : `${c.x},${c.y}`;
    })
    .toBe('there');
/** A card's middle, from its rendered size. */
const middleOf = (tb: Tether, id: string) =>
  tb.card(id).evaluate((el) => {
    const c = el as HTMLElement;
    const m = new DOMMatrix(getComputedStyle(c).transform);
    return {
      x: c.offsetLeft + m.e + c.offsetWidth / 2,
      y: c.offsetTop + m.f + c.offsetHeight / 2,
    };
  });
const centreOnCard = async (tb: Tether, id: string) => {
  const p = await middleOf(tb, id);
  await centreIs(tb, p.x, p.y);
};
/** A captured mouse move. Playwright's own reports the position as movement while captured. */
const move = (tb: Tether, movementX: number, movementY: number) =>
  layer(tb).evaluate(
    (el, by) => el.dispatchEvent(new PointerEvent('pointermove', { ...by, bubbles: true })),
    { movementX, movementY },
  );
/**
 * Canvas pixels in the text's colour, away from the mark: the lit lines and
 * edges. The other cards' lines are a grey well apart from it in either theme.
 */
const litPixels = (tb: Tether, map: string) =>
  tb.page.locator(`${map} canvas`).evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const across = c.width > c.height;
    const mark = across
      ? 640 - c.getBoundingClientRect().left
      : 360 - c.getBoundingClientRect().top;
    const ink = parseInt(/\d+/.exec(getComputedStyle(document.body).color)![0], 10);
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) {
      const at = across ? (i / 4) % c.width : Math.floor(i / 4 / c.width);
      if (d[i + 3] > 40 && Math.abs(d[i] - ink) < 16 && Math.abs(at - mark) > 3) n++;
    }
    return n;
  });
/** The screen just above the right arm of the plus, on it, and just below it. */
const plusPixels = async (page: Page): Promise<number[][]> => {
  const shot = (await page.screenshot()).toString('base64');
  return page.evaluate(async (png) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + png;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    return [358, 360, 362].map((y) => [...g.getImageData(646, y, 1, 1).data].slice(0, 3));
  }, shot);
};
/** WCAG's contrast ratio of two colours. */
const contrast = (a: number[], b: number[]): number => {
  const light = (rgb: number[]) => {
    const [r, g, bl] = rgb.map((v) =>
      v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl + 0.05;
  };
  const [x, y] = [light(a), light(b)];
  return Math.max(x, y) / Math.min(x, y);
};
/** Canvas pixels with a colour rather than a grey. */
const colouredPixels = (tb: Tether, map: string) =>
  tb.page.locator(`${map} canvas`).evaluate((el) => {
    const c = el as HTMLCanvasElement;
    const d = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
    let n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40 && Math.abs(d[i + 2] - d[i]) > 30) n++;
    return n;
  });

test.describe('starting and ending', () => {
  // Each on its own page: Chromium refuses to capture the pointer again and again in a short time.
  const ends: Array<[string, (page: Page) => Promise<unknown>]> = [
    ['X', (page) => page.keyboard.press('x')],
    ['a click', (page) => page.mouse.click(700, 500)],
    // With the pointer captured a browser takes Esc itself and only frees the pointer.
    ['Esc, captured', (page) => page.evaluate(() => document.exitPointerLock())],
    ['Esc', (page) => page.keyboard.press('Escape')],
    ['leaving', (page) => page.evaluate(() => window.dispatchEvent(new Event('blur')))],
  ];
  for (const [name, end] of ends)
    test(`Space, X starts it with the pointer captured; ${name} ends it`, async ({ tb, page }) => {
      await bootBoard(tb, doc());
      await start(tb);
      await isCaptured(tb);
      await expect(page.locator('#field-actions')).toBeHidden();
      await end(page);
      await ended(tb);
      await expect(tb.cards).toHaveCount(4);
      expect(await tb.fake.writes()).toEqual([]);
    });

  test('X held down from starting it does not end it', async ({ tb, page }) => {
    await bootBoard(tb, doc());
    await page.keyboard.press('Space');
    await page.keyboard.down('x');
    await page.keyboard.down('x');
    await expect(layer(tb)).toBeVisible();
    await page.keyboard.up('x');
    await expect(layer(tb)).toBeVisible();
  });

  test('search runs it, and an empty board has none', async ({ tb, page }) => {
    await bootBoard(tb, doc());
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    await page.keyboard.type('scanner');
    await page.keyboard.press('Enter');
    await expect(layer(tb)).toBeVisible();
    await page.keyboard.press('x');
    await ended(tb);
    await tb.fake.remoteSet('boards/' + BOARD, boardDoc('Plan', 4, []));
    await expect(tb.cards).toHaveCount(0);
    await tb.openActions();
    await expect(page.locator('#scanner')).toBeDisabled();
  });

  test('works on a view-only and on a locked board', async ({ tb, page }) => {
    await bootBoard(tb, { ...doc(), lock: true });
    await start(tb);
    await page.keyboard.press('ArrowRight');
    await centreOnCard(tb, 'c2');
    await page.keyboard.press('x');
    await ended(tb);
    await expect(page.locator('#lock-note')).toBeHidden();
    await tb.fake.revoke();
    await tb.expectViewOnly();
    await start(tb);
    await page.keyboard.press('ArrowLeft');
    await centreOnCard(tb, 'c1');
  });
});

test.describe('travelling', () => {
  test('the crosshair goes with the pointer, and the view is remembered', async ({ tb, page }) => {
    await bootBoard(tb, doc());
    await start(tb);
    await isCaptured(tb);
    await move(tb, 0, -8);
    await centreIs(tb, 640, 352);
    expect((await centre(tb)).x).toBe(640);
    // A quick move goes further than the pointer did.
    await move(tb, 100, 0);
    await expect.poll(async () => (await centre(tb)).x).toBeGreaterThan(780);
    await page.keyboard.press('x');
    await ended(tb);
    // It stops where it is, on whole pixels.
    const at = await centre(tb);
    expect([at.x, at.y].every(Number.isInteger)).toBe(true);
    await expect
      .poll(() => tb.localItem(KEYS.viewPrefix + BOARD))
      .toBe(JSON.stringify({ x: 640 - at.x, y: 360 - at.y, k: 1 }));
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('arrows go to the next card, and the plus says when one is under the crosshair', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, doc());
    await start(tb);
    await expect(plus(tb)).toHaveClass(/\bon\b/);
    await page.keyboard.press('ArrowRight');
    await centreOnCard(tb, 'c2');
    await expect(plus(tb)).toHaveClass(/\bon\b/);
    await expect(page.locator('#scan-say')).toHaveText('#2 Right');
    await page.keyboard.press('ArrowLeft');
    await centreOnCard(tb, 'c1');
    await page.keyboard.press('ArrowDown');
    await centreOnCard(tb, 'c3');
    // Scrolling pans as on the board, here into the gap between c1 and c3.
    await page.mouse.wheel(0, -250);
    await expect(plus(tb)).not.toHaveClass(/\bon\b/);
  });

  test('a pinch zooms around the crosshair', async ({ tb, page }) => {
    await bootBoard(tb, doc());
    await start(tb);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, 100);
    await page.keyboard.up('Control');
    await expect.poll(async () => (await centre(tb)).k).toBeLessThan(0.7);
    await centreIs(tb, 640, 360);
    await expect(layer(tb)).toBeVisible();
  });

  test('an open sidebar gives way while scanning, and the crosshair stays central', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, doc());
    await page.keyboard.press('s');
    await expect(page.locator('#side')).toBeVisible();
    const from = await centre(tb);
    await start(tb);
    await expect(page.locator('#side')).toBeHidden();
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, 100);
    await page.keyboard.up('Control');
    await expect.poll(async () => (await centre(tb)).k).toBeLessThan(0.7);
    await centreIs(tb, from.x, from.y);
    await page.keyboard.press('x');
    await ended(tb);
    await expect(page.locator('#side')).toBeVisible();
  });

  test('stays within reach of the cards', async ({ tb, page }) => {
    await bootBoard(tb, doc());
    await start(tb);
    await page.mouse.wheel(-9000, 0);
    // 200 px past the leftmost card, at 508.
    await expect.poll(async () => Math.round((await centre(tb)).x)).toBe(308);
  });

  test('a glide takes as long when the browser draws few frames', async ({ tb, page }) => {
    await bootBoard(tb, doc());
    await page.evaluate(() => {
      window.requestAnimationFrame = (f) => window.setTimeout(() => f(performance.now()), 300);
    });
    await start(tb);
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1800);
    const [at, to] = [await centre(tb), await middleOf(tb, 'c2')];
    expect(Math.abs(at.x - to.x)).toBeLessThanOrEqual(1);
  });

  test('under reduced motion the board moves at once', async ({ tb, page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await bootBoard(tb, doc());
    await start(tb);
    const seen = await page.evaluate(async () => {
      const world = document.querySelector<HTMLElement>('#world')!;
      const all = new Set<string>();
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      for (let i = 0; i < 12; i++) {
        await new Promise(requestAnimationFrame);
        all.add(world.style.transform);
      }
      return all.size;
    });
    // Where it was, at most, and where it went.
    expect(seen).toBeLessThanOrEqual(2);
    await centreOnCard(tb, 'c2');
  });
});

test.describe('when the browser refuses to capture the pointer', () => {
  test('until it answers, a pointer resting at an edge moves nothing', async ({ tb, page }) => {
    await bootBoard(tb, doc());
    await page.evaluate(() => {
      Element.prototype.requestPointerLock = () => new Promise<void>(() => {});
    });
    await page.mouse.move(600, 1);
    await start(tb);
    await page.mouse.move(610, 1);
    await page.waitForTimeout(200);
    expect(await centre(tb)).toEqual({ x: 640, y: 360, k: 1 });
  });

  test('the free pointer steers, and the board glides on at a screen edge', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, doc());
    await refuse(tb);
    await page.mouse.move(600, 400);
    await start(tb);
    await page.mouse.move(610, 400);
    await page.mouse.move(700, 400);
    await expect.poll(async () => (await centre(tb)).x).toBeGreaterThan(680);
    await page.mouse.move(700, 2);
    const at = await centre(tb);
    await expect.poll(async () => (await centre(tb)).y).toBeLessThan(at.y - 100);
    await page.keyboard.press('Escape');
    await ended(tb);
  });

  test('a click on a heatmap goes to the nearest card there; one on the board ends it', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, doc());
    await refuse(tb);
    await page.mouse.move(600, 400);
    await start(tb);
    // The far end of the bottom heatmap is the far card's.
    await page.mouse.click(1190, 700);
    await centreOnCard(tb, 'c4');
    await expect(layer(tb)).toBeVisible();
    await page.mouse.click(600, 400);
    await ended(tb);
  });
});

test.describe('nothing reaches the board', () => {
  test('keys, a paste and a double-click change nothing, and the selection stays', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, doc());
    await tb.card('c1').click({ position: { x: 5, y: 5 } });
    await start(tb);
    for (const k of ['n', 'f', 'l', 'm', '3', 'Delete', 'Space', 'Control+z', 'Control+a'])
      await page.keyboard.press(k);
    await page.evaluate(() => {
      const files = new DataTransfer();
      files.items.add(new File(['x'], 'a.png', { type: 'image/png' }));
      window.dispatchEvent(new ClipboardEvent('paste', { clipboardData: files, bubbles: true }));
    });
    await expect(layer(tb)).toBeVisible();
    await expect(page.locator('#field-actions')).toBeHidden();
    // The first click ends the scan; the second must not make the pair add a card.
    await page.mouse.dblclick(300, 600);
    await ended(tb);
    await expect(tb.cards).toHaveCount(4);
    await expect(page.locator('#frames .frame')).toHaveCount(0);
    expect(await tb.fake.writes()).toEqual([]);
    // Double-clicking works again after that.
    await page.waitForTimeout(600);
    await page.mouse.dblclick(300, 600);
    await expect(tb.cards).toHaveCount(5);
  });

  test('one click ends it and keeps the selection', async ({ tb, page }) => {
    await bootBoard(tb, doc());
    await tb.card('c1').click({ position: { x: 5, y: 5 } });
    await start(tb);
    await page.mouse.click(300, 600);
    await ended(tb);
    await expect(tb.card('c1')).toHaveClass(/\bselected\b/);
  });
});

test.describe('what the heatmaps know', () => {
  test('a filter leaves only matching cards, for the plus, the arrows and the lines', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, doc());
    // Playwright's mouse, used on the filter below, sends stray movement while captured.
    await refuse(tb);
    await start(tb);
    await page.keyboard.press('x');
    await page.locator('#filter-input').click();
    await page.keyboard.press('Enter');
    await expect(page.locator('#filter-chips .tag-label')).toHaveText(['Idea']);
    await page.keyboard.press('Escape');
    await tb.leaveField();
    await start(tb);
    await expect(plus(tb)).toHaveClass(/\bon\b/);
    // c2, to the right, doesn't match; c3, below, does.
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(150);
    await centreIs(tb, 640, 360);
    await page.keyboard.press('ArrowDown');
    await centreOnCard(tb, 'c3');
    await expect(page.locator('#scan-hint')).toHaveText(/move to travel/);
    expect(await litPixels(tb, '#scan-x')).toBeGreaterThan(0);
    // No matching card left: said in the message, and nothing is lit or under the plus.
    const cards = [cardDoc('c3', 3, 508, 900, 'Below'), cardDoc('c4', 4, 3000, 2000)];
    await tb.fake.remoteSet('boards/' + BOARD, boardDoc('Plan', 4, cards));
    await expect(page.locator('#scan-hint')).toHaveText('Scanner: no cards match the filter');
    await expect(plus(tb)).not.toHaveClass(/\bon\b/);
    expect(await litPixels(tb, '#scan-x')).toBe(0);
  });

  for (const theme of ['light', 'dark'] as const)
    test(`what the crosshair is near is lit in the text's colour, ${theme}`, async ({
      tb,
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await bootBoard(tb, doc());
      await refuse(tb);
      await start(tb);
      await expect(plus(tb)).toHaveClass(/\bon\b/);
      const [card, arm] = await plusPixels(page);
      expect(contrast(arm, card)).toBeGreaterThan(10);
      for (const map of ['#scan-x', '#scan-y']) {
        expect(await litPixels(tb, map)).toBeGreaterThan(0);
        expect(await colouredPixels(tb, map)).toBe(0);
      }
    });

  // A picture can be as dark, or as bright, as the text's colour.
  for (const [theme, picture] of [
    ['light', '#1d0605'],
    ['light', '#fbf6ea'],
    ['light', '#808080'],
    ['dark', '#808080'],
    ['dark', '#1d0605'],
    ['dark', '#fbf6ea'],
  ] as const)
    test(`the plus stands out on a picture of ${picture}, ${theme} (bug 70)`, async ({
      tb,
      page,
    }) => {
      await page.emulateMedia({ colorScheme: theme });
      await bootBoard(tb, doc());
      await page.addStyleTag({
        content: `.card { background: ${picture} !important; transition: none !important; animation: none !important } .card * { visibility: hidden }`,
      });
      await refuse(tb);
      await start(tb);
      await expect(plus(tb)).toHaveClass(/\bon\b/);
      const [above, arm, below] = await plusPixels(page);
      expect(contrast(arm, above)).toBeGreaterThan(3.9);
      // Black or white, and nothing drawn around it.
      expect(new Set(arm).size).toBe(1);
      const bare = [1, 3, 5].map((i) => parseInt(picture.slice(i, i + 2), 16));
      expect([above, below]).toEqual([bare, bare]);
    });

  test('a minimized frame counts as its tile', async ({ tb, page }) => {
    const framed = {
      ...doc(),
      frames: [{ id: 'f1', title: 'Later', cards: ['c2'], x: 1000, y: 330, w: 400, h: 200 }],
    };
    await tb.boot({
      claude: { db: { docs: { ['boards/' + BOARD]: framed } } },
      localStorage: {
        [KEYS.viewPrefix + BOARD]: '{"x":0,"y":0,"k":1}',
        [KEYS.last]: BOARD,
        ['tether-min-v1-' + BOARD]: '{"min":["f1"],"chip":[],"sum":[]}',
      },
    });
    await start(tb);
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#scan-say')).toHaveText('Later');
    await expect(plus(tb)).toHaveClass(/\bon\b/);
    await expect
      .poll(async () => {
        const b = await page.locator('#frames .frame[data-id="f1"]').boundingBox();
        return Math.abs(b!.x + b!.width / 2 - 640) < 2 && Math.abs(b!.y + b!.height / 2 - 360) < 2;
      })
      .toBe(true);
  });

  test('a change from elsewhere shows at once; losing the last card or the board ends it', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, doc());
    await start(tb);
    await expect(plus(tb)).toHaveClass(/\bon\b/);
    await tb.fake.remoteSet('boards/' + BOARD, boardDoc('Plan', 4, [cardDoc('c4', 4, 3000, 2000)]));
    await expect(plus(tb)).not.toHaveClass(/\bon\b/);
    await page.keyboard.press('ArrowRight');
    await centreOnCard(tb, 'c4');
    await tb.fake.remoteSet('boards/' + BOARD, boardDoc('Plan', 4, []));
    await ended(tb);
  });

  test('switching boards ends it', async ({ tb, page }) => {
    await bootBoard(tb, doc(), {
      others: { other: boardDoc('Other', 1, [cardDoc('o1', 1, 0, 0)]) },
    });
    await start(tb);
    await page.evaluate(() => (location.hash = 'b-other'));
    await ended(tb);
    await expect(tb.card('o1')).toBeVisible();
  });
});
