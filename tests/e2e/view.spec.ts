// The view (pan and zoom) as it is persisted in `tether-view-v2-<id>`.
//
// v1 stores `JSON.stringify(view)`, so the key order of the live object is
// part of what is saved: a view restored from storage keeps its order, one
// made by fitAll gets k,x,y.
import type { CDPSession, Page } from '@playwright/test';
import { boardDoc, cardDoc, expect, KEYS, test, type Tether } from './fixtures';
import { CONTROL_GLOBAL } from '../support/fake-claude/init-script';
import type { FakeClaudeControl } from '../support/fake-claude/types';
import { addTag, BOARD, bootBoard } from './helpers/editing';

const doc = boardDoc('View', 1, [cardDoc('v1', 1, 100, 200, 'One')]);

async function bootWithView(tb: Tether, view: string): Promise<void> {
  await tb.boot({
    claude: { db: { docs: { 'boards/b1': doc } } },
    localStorage: { [KEYS.viewPrefix + 'b1']: view, [KEYS.last]: 'b1' },
  });
}

/** Waits for v1's debounced view save (300 ms) to replace `before`. */
async function storedView(tb: Tether, before: string): Promise<string> {
  await expect.poll(() => tb.localItem(KEYS.viewPrefix + 'b1')).not.toBe(before);
  return (await tb.localItem(KEYS.viewPrefix + 'b1')) ?? '';
}

test('zooming a restored view saves it with its key order unchanged (x,y,k)', async ({
  tb,
  page,
}) => {
  const before = '{"x":10,"y":20,"k":1}';
  await bootWithView(tb, before);
  await tb.act('#zoom-in');
  const after = await storedView(tb, before);
  expect(after).toBe('{"x":-116,"y":-48,"k":1.2}');
  await expect(page.locator('#zoom-level')).not.toHaveText('100%');
});

test('zooming a restored k,x,y view keeps that order', async ({ tb }) => {
  const before = '{"k":1,"x":10,"y":20}';
  await bootWithView(tb, before);
  await tb.act('#zoom-in');
  const after = await storedView(tb, before);
  expect(after).toBe('{"k":1.2,"x":-116,"y":-48}');
});

// ---------------------------------------------------------------- canvas input
// Wheel, background drag and two-finger pinch (v1 "canvas: pan, pinch, wheel,
// create"). The board is seeded with the view at the origin, so the numbers
// below are exact for the pinned 1280x720 viewport.

const ORIGIN = '{"x":0,"y":0,"k":1}';
const canvasBoard = boardDoc('Canvas', 1, [cardDoc('c1', 1, 100, 200, 'One')]);

const bootCanvas = (tb: Tether) => bootBoard(tb, canvasBoard);

const worldTransform = (tb: Tether) =>
  tb.page.locator('#world').evaluate((el) => (el as HTMLElement).style.transform);

/** Records, after v1's own handler ran, whether each wheel event was cancelled
 * (a cancelled wheel cannot scroll the page). */
async function trackWheel(tb: Tether): Promise<() => Promise<boolean[]>> {
  await tb.page.evaluate(() => {
    const w = window as unknown as { __wheel: boolean[] };
    w.__wheel = [];
    window.addEventListener('wheel', (e) => w.__wheel.push(e.defaultPrevented), { passive: true });
  });
  return () => tb.page.evaluate(() => (window as unknown as { __wheel: boolean[] }).__wheel);
}

/** Lets queued touch pointer events (delivered on a frame) reach the page. */
const nextFrames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
      ),
  );

test.describe('wheel', () => {
  test('a plain wheel pans by -deltaX/-deltaY and cancels the scroll', async ({ tb, page }) => {
    await bootCanvas(tb);
    const prevented = await trackWheel(tb);
    await page.mouse.move(800, 500);
    await page.mouse.wheel(30, 50);
    expect(await storedView(tb, ORIGIN)).toBe('{"x":-30,"y":-50,"k":1}');
    expect(await worldTransform(tb)).toBe('translate(-30px, -50px) scale(1)');
    await expect(page.locator('#zoom-level')).toHaveText('100%');
    expect(await prevented()).toEqual([true]);
  });

  for (const mod of ['Control', 'Meta'] as const) {
    test(`${mod}-wheel zooms around the cursor`, async ({ tb, page }) => {
      await bootCanvas(tb);
      const prevented = await trackWheel(tb);
      await page.mouse.move(400, 300);
      await page.keyboard.down(mod);
      await page.mouse.wheel(0, -100);
      await page.keyboard.up(mod);
      // v1's float arithmetic, step for step.
      const k = Math.min(2.5, Math.max(0.2, 1 * Math.exp(100 * 0.0045)));
      const want = { x: 400 - (400 - 0) * (k / 1), y: 300 - (300 - 0) * (k / 1), k };
      expect(await storedView(tb, ORIGIN)).toBe(JSON.stringify(want));
      // The style serialises the numbers rounded.
      expect(await worldTransform(tb)).toBe('translate(-227.325px, -170.494px) scale(1.56831)');
      expect(want.k).toBeCloseTo(1.56831, 5);
      await expect(page.locator('#zoom-level')).toHaveText('157%');
      expect(await prevented()).toEqual([true]);
    });
  }

  test('over a card textarea a plain wheel does nothing, a ctrl-wheel zooms', async ({
    tb,
    page,
  }) => {
    await bootCanvas(tb);
    const prevented = await trackWheel(tb);
    const box = await tb.title('c1').boundingBox();
    if (!box) throw new Error('no title box');
    // Whole pixels: a wheel event's client position is an integer.
    const at = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
    await page.mouse.move(at.x, at.y);
    await page.mouse.wheel(0, 120);
    expect(await worldTransform(tb)).toBe('translate(0px, 0px) scale(1)');
    expect(await prevented()).toEqual([false]);

    // A pan on the empty canvas is then the only change that gets saved.
    await page.mouse.move(900, 600);
    await page.mouse.wheel(10, 20);
    const panned = '{"x":-10,"y":-20,"k":1}';
    expect(await storedView(tb, ORIGIN)).toBe(panned);

    await page.mouse.move(at.x, at.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    const k = Math.min(2.5, Math.max(0.2, 1 * Math.exp(100 * 0.0045)));
    const want = { x: at.x - (at.x + 10) * (k / 1), y: at.y - (at.y + 20) * (k / 1), k };
    expect(await storedView(tb, panned)).toBe(JSON.stringify(want));
    expect(await prevented()).toEqual([false, true, true]);
  });

  test('while a tag is edited the popover moves with the canvas', async ({ tb, page }) => {
    await bootCanvas(tb);
    // The popover is placed beside its tag, which moves up to 3 px while the
    // card scales in. On a busy machine that starts late, and the card looks
    // still to click() until then.
    await tb
      .card('c1')
      .evaluate((el) => Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)));
    await addTag(tb, 'c1');
    const pop = page.locator('#tag-pop');
    const place = () =>
      pop.evaluate((el) => ({
        left: parseFloat((el as HTMLElement).style.left),
        top: parseFloat((el as HTMLElement).style.top),
      }));
    const before = await place();
    await page.mouse.move(900, 600);
    await page.mouse.wheel(40, -30); // the canvas moves by (-40, +30)
    await expect(pop).toBeVisible();
    const after = await place();
    expect(after.left).toBeCloseTo(before.left - 40, 2);
    expect(after.top).toBeCloseTo(before.top + 30, 2);
    expect(await worldTransform(tb)).toBe('translate(-40px, 30px) scale(1)');
  });
});

test.describe('background drag', () => {
  test('moves the view with the drag, and #viewport is .panning only during it', async ({
    tb,
    page,
  }) => {
    await bootCanvas(tb);
    const viewport = page.locator('#viewport');
    await expect(viewport).not.toHaveClass(/\bpanning\b/);
    await page.mouse.move(900, 500);
    await page.mouse.down();
    await expect(viewport).toHaveClass(/\bpanning\b/);
    await page.mouse.move(950, 470, { steps: 5 });
    await expect(viewport).toHaveClass(/\bpanning\b/);
    expect(await worldTransform(tb)).toBe('translate(50px, -30px) scale(1)');
    await page.mouse.up();
    await expect(viewport).not.toHaveClass(/\bpanning\b/);
    expect(await storedView(tb, ORIGIN)).toBe('{"x":50,"y":-30,"k":1}');
    // Moving after the release changes nothing.
    await page.mouse.move(700, 100);
    expect(await worldTransform(tb)).toBe('translate(50px, -30px) scale(1)');
  });
});

test.describe('pinch', () => {
  type Finger = { id: number; x: number; y: number };
  const send = (
    cdp: CDPSession,
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    touchPoints: Finger[],
  ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });

  test('k follows the finger distance around the midpoint; pan stops with the second finger', async ({
    tb,
    page,
  }) => {
    await bootCanvas(tb);
    const cdp = await page.context().newCDPSession(page);
    const viewport = page.locator('#viewport');

    // One finger pans.
    const f1 = { id: 1, x: 500, y: 400 };
    await send(cdp, 'touchStart', [f1]);
    await expect(viewport).toHaveClass(/\bpanning\b/);
    const a = { ...f1, x: 520 };
    await send(cdp, 'touchMove', [a]);
    await expect.poll(() => worldTransform(tb)).toBe('translate(20px, 0px) scale(1)');

    // A second finger starts a pinch: k doubles when the distance does
    // (200 -> 400), anchored at the midpoint (720, 400).
    const b = { id: 2, x: 720, y: 400 };
    await send(cdp, 'touchStart', [a, b]);
    await send(cdp, 'touchMove', [a, { ...b, x: 920 }]);
    // Touch moves reach the page on the next frame.
    await expect.poll(() => worldTransform(tb)).toBe('translate(-680px, -400px) scale(2)');
    await expect(page.locator('#zoom-level')).toHaveText('200%');

    // Back to 200 apart: k is back to 1, anchored at (620, 400).
    await send(cdp, 'touchMove', [a, b]);
    await expect.poll(() => worldTransform(tb)).toBe('translate(-30px, 0px) scale(1)');

    // The saved view is the pinch's end state, not the earlier pan.
    // Wait for the final value itself: under load the debounced save of an
    // earlier pinch state (the pan, or k = 2) may be stored first.
    await expect.poll(() => tb.localItem(KEYS.viewPrefix + 'b1')).toBe('{"x":-30,"y":0,"k":1}');

    // Lifting one finger ends the pinch and no pan takes over: the finger left
    // down moves nothing. #viewport stays .panning until the last one is up.
    await send(cdp, 'touchEnd', [b]);
    await send(cdp, 'touchMove', [{ ...b, x: 760, y: 450 }]);
    await nextFrames(page);
    expect(await worldTransform(tb)).toBe('translate(-30px, 0px) scale(1)');
    await expect(viewport).toHaveClass(/\bpanning\b/);
    await send(cdp, 'touchEnd', []);
    await expect(viewport).not.toHaveClass(/\bpanning\b/);
  });
});

// The browser scrolls #viewport, though its overflow is hidden, to show a caret
// past the window's edge. The app's own coordinates know nothing of a scroll.
test('typing past the window’s edge pans the board instead of scrolling it (bug 75)', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, {
    ...boardDoc('Edge', 1, [cardDoc('e1', 1, 1130, 300, 'Edge')]),
    laneDir: 'across',
    lanes: [{ id: 'l1', title: 'Lane', at: 150 }],
  });
  const title = tb.title('e1');
  const box = await title.boundingBox();
  if (!box) throw new Error('no title');
  await page.mouse.click(box.x + 10, box.y + 8);
  await page.keyboard.press('End');
  await page.keyboard.type(' of the window and on');
  const viewport = page.locator('#viewport');
  // The board moved to show the caret, by the view and not by a scroll.
  await expect.poll(async () => (await tb.card('e1').boundingBox())?.x).toBeLessThan(1130);
  await expect.poll(() => viewport.evaluate((v) => [v.scrollLeft, v.scrollTop])).toEqual([0, 0]);
  // The lane still runs past both edges.
  const line = await page.locator('.lane-line').boundingBox();
  if (!line) throw new Error('no lane');
  expect(line.x).toBeLessThanOrEqual(0);
  expect(line.x + line.width).toBeGreaterThanOrEqual(1280);
  // A card is made where it is asked for.
  const before = await page.locator('.card').count();
  await page.mouse.dblclick(300, 500);
  await expect(page.locator('.card')).toHaveCount(before + 1);
  const made = await page.locator('.card').last().boundingBox();
  if (!made) throw new Error('no new card');
  expect(Math.abs(made.x + made.width / 2 - 300)).toBeLessThanOrEqual(2);
});

// A closed panel hides the page: nothing in it has a size to measure.
test('a board changed while the page is hidden is drawn again when it shows (bug 76)', async ({
  tb,
  page,
}) => {
  const long = 'A title long enough that it has to wrap on to a second line';
  const board = (cards: string[]) => ({
    ...boardDoc(
      'Hidden',
      1,
      cards.map((id, i) => cardDoc(id, i + 1, 120 + (i % 2) * 420, 200 + (i >> 1) * 260, long)),
    ),
    links: cards.slice(1).map((id) => ({ id: 'l' + id, a: cards[0], b: id, dir: 'forward' })),
    laneDir: 'across',
    lanes: [{ id: 'n1', title: 'Lane', at: 150 }],
  });
  const drawn = () =>
    page.evaluate(() => ({
      cards: [...document.querySelectorAll<HTMLElement>('.card')].map((c) => c.offsetHeight),
      links: [...document.querySelectorAll('.link-hit')].map((p) => p.getAttribute('d')),
      lanes: [...document.querySelectorAll('.lane-line')].map((l) => {
        const r = l.getBoundingClientRect();
        return [r.left, r.right];
      }),
    }));
  await bootBoard(tb, board(['a', 'b']));
  // In one task, so no frame is drawn while hidden: a slow machine does the same.
  await page.evaluate(
    ({ name, path, doc }) => {
      const page = document.documentElement;
      const fake = (window as unknown as Record<string, FakeClaudeControl>)[name];
      page.style.display = 'none';
      fake.remoteSet(path, doc);
      page.style.display = '';
    },
    { name: CONTROL_GLOBAL, path: 'boards/' + BOARD, doc: board(['a', 'b', 'c', 'd']) },
  );
  await expect(page.locator('.card')).toHaveCount(4);
  await expect.poll(async () => (await drawn()).lanes).toEqual([[-12, 1292]]);
  const shown = await drawn();
  // As a page that was never hidden draws it.
  await tb.reload();
  await expect(page.locator('.card')).toHaveCount(4);
  expect(shown).toEqual(await drawn());
});
