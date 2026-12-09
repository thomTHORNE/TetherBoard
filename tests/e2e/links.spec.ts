// Links: connect by dragging a card's edge dot, the sides chosen, arrow
// direction, reverse, labels, delete, reattaching an end, lineage highlight
// and duplicate prevention (v1-map §2.8, §2.10, §4.1; modules.md §5.6).
//
// Boards are seeded with the view at the origin (helpers/editing.ts): card
// coordinates are client coordinates. Cards are 264 × 105 px.
import { boardDoc, cardDoc, expect, test, type Tether } from './fixtures';
import { linkDoc, type Dir, type Side } from './helpers/docs';
import {
  BOARD,
  bootBoard,
  clickCanvas,
  linkBase,
  linkHit,
  linkLabel,
  linkPoint,
  linkTool,
  selectLink,
  touchDown,
} from './helpers/editing';

const A = cardDoc('A', 1, 80, 150, 'A');
const B = cardDoc('B', 2, 520, 150, 'B');
const C = cardDoc('C', 3, 520, 420, 'C');
const D = cardDoc('D', 4, 960, 420, 'D');
const E = cardDoc('E', 5, 80, 420, 'E');
const cards = [A, B, C, D, E];
const board = (links: ReturnType<typeof linkDoc>[] = []) => boardDoc('Links', 1, cards, { links });
const ab = (dir: Dir = 'forward', extra: Parameters<typeof linkDoc>[4] = {}) =>
  linkDoc('l1', 'A', 'B', dir, { as: 'right', bs: 'left', ...extra });

/** Drags from `from`'s edge dot on `side` to client point (x, y), dropping
 * there. */
async function connectTo(tb: Tether, from: string, side: Side, x: number, y: number) {
  await tb.card(from).hover();
  const a = await tb.card(from).locator(`.anchor[data-side="${side}"]`).boundingBox();
  if (!a) throw new Error('no anchor');
  const m = tb.page.mouse;
  await m.move(a.x + a.width / 2, a.y + a.height / 2);
  await m.down();
  await m.move(x, y, { steps: 8 });
  await m.up();
}

/** marker-start / marker-end of the link's base path, and the radius of its
 * start and end dots (0 under an arrowhead). */
async function arrows(tb: Tether, id: string) {
  return linkHit(tb, id).evaluate((hit) => {
    const g = hit.parentElement!;
    const base = g.querySelector('.link-base')!;
    const dots = [...g.querySelectorAll('.end-base')].map((c) => c.getAttribute('r'));
    return {
      start: base.getAttribute('marker-start'),
      end: base.getAttribute('marker-end'),
      dots,
    };
  });
}

test.describe('connect', () => {
  test('drag an edge dot onto a card: a forward link from that side', async ({ tb, page }) => {
    await bootBoard(tb, board());
    await tb.connect('A', 'B', 'right');
    const id = tb.ids[0];
    await expect(linkHit(tb, id)).toHaveCount(1);
    // Dropped on the middle of B: the nearest side is the top (top and
    // bottom tie; v1 keeps the first in top, right, bottom, left).
    await tb.expectSaved(
      BOARD,
      board([linkDoc(id, 'A', 'B', 'forward', { as: 'right', bs: 'top' })]),
    );
    expect(await arrows(tb, id)).toEqual({
      start: null,
      end: 'url(#tb-arrow-base)',
      dots: ['3', '0'],
    });
    await expect(page.locator('body')).not.toHaveClass(/\bconnecting\b/);
    await expect(page.locator('#links-front .link-temp')).toHaveCount(0);
  });

  test('the target side is the one nearest the drop point', async ({ tb }) => {
    await bootBoard(tb, board());
    await connectTo(tb, 'A', 'bottom', C.x + 10, C.y + 50); // near C's left edge
    await connectTo(tb, 'B', 'right', D.x + 130, D.y + 100); // near D's bottom edge
    await tb.expectSaved(
      BOARD,
      board([
        linkDoc(tb.ids[0], 'A', 'C', 'forward', { as: 'bottom', bs: 'left' }),
        linkDoc(tb.ids[1], 'B', 'D', 'forward', { as: 'right', bs: 'bottom' }),
      ]),
    );
  });

  test('while dragging: a dashed line, the target highlighted; Escape cancels', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, board());
    await tb.card('A').hover();
    const a = await tb.card('A').locator('.anchor[data-side="right"]').boundingBox();
    if (!a) throw new Error('no anchor');
    const m = page.mouse;
    await m.move(a.x + a.width / 2, a.y + a.height / 2);
    await m.down();
    await m.move(B.x + 20, B.y + 52, { steps: 8 });
    await expect(page.locator('body')).toHaveClass(/\bconnecting\b/);
    await expect(page.locator('#links-front .link-temp')).toHaveCount(1);
    await expect(tb.card('B')).toHaveClass(/\bdrop-target\b/);
    await expect(tb.card('B').locator('.anchor.hot')).toHaveAttribute('data-side', 'left');
    await page.keyboard.press('Escape');
    await expect(page.locator('body')).not.toHaveClass(/\bconnecting\b/);
    await expect(page.locator('#links-front .link-temp')).toHaveCount(0);
    await expect(tb.card('B')).not.toHaveClass(/\bdrop-target\b/);
    await m.up();
    await expect(page.locator('#links-back .link-hit')).toHaveCount(0);

    // Dropped on the empty canvas: nothing either.
    await connectTo(tb, 'A', 'right', 400, 620);
    await expect(page.locator('#links-back .link-hit')).toHaveCount(0);
    await tb.waitForSaved();
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('no duplicate links (either direction) and no link to the same card', async ({
    tb,
    page,
  }) => {
    const doc = board([ab()]);
    await bootBoard(tb, doc);
    await tb.connect('A', 'B', 'bottom'); // same ends, other sides
    await tb.connect('B', 'A', 'left'); // same ends, reversed
    await connectTo(tb, 'A', 'right', A.x + 60, A.y + 60); // onto itself
    await expect(page.locator('#links-back .link-hit')).toHaveCount(1);
    await tb.waitForSaved();
    expect(await tb.fake.writes()).toEqual([]);
    await expect(page.locator('#undo')).toBeDisabled();
  });

  test('drag an end handle to reattach that end', async ({ tb, page }) => {
    await bootBoard(tb, board([ab()]));
    await selectLink(tb, 'l1');
    const end = page.locator('#end-b');
    await expect(end).toHaveClass(/\bshow\b/);
    const box = await end.boundingBox();
    if (!box) throw new Error('no end handle');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(C.x + 132, C.y + 10, { steps: 8 }); // near C's top edge
    await page.mouse.up();
    await tb.expectSaved(
      BOARD,
      board([linkDoc('l1', 'A', 'C', 'forward', { as: 'right', bs: 'top' })]),
    );
  });
});

test('a stored link without sides gets them from the first render, saved with the next edit', async ({
  tb,
}) => {
  // Diagonal neighbours, centres 330 px right and 150 px down: facing()
  // compares |dx| / (w/2 + 40) = 330 / 172 with |dy| / (h/2 + 40) =
  // 150 / 92.5, so the 40 px margins make it a right/left link (without
  // them, 330 / 132 < 150 / 52.5 would make it bottom/top).
  const p = cardDoc('P', 1, 100, 150, 'P');
  const q = cardDoc('Q', 2, 430, 300, 'Q');
  await bootBoard(tb, boardDoc('Sides', 1, [p, q], { links: [linkDoc('l1', 'P', 'Q')] }));
  await expect(linkHit(tb, 'l1')).toHaveCount(1);
  await tb.waitForSaved();
  expect(await tb.fake.writes()).toEqual([]); // filled in, not yet written
  await tb.typeTitle('Q', '!');
  await tb.expectSaved(
    BOARD,
    boardDoc('Sides', 1, [p, cardDoc('Q', 2, 430, 300, 'Q!')], {
      links: [linkDoc('l1', 'P', 'Q', 'forward', { as: 'right', bs: 'left' })],
    }),
  );
});

test.describe('the link toolbar', () => {
  test('arrow style cycles one-way, two-way, none', async ({ tb, page }) => {
    await bootBoard(tb, board([ab()]));
    await selectLink(tb, 'l1');
    const style = page.locator('#link-tools button[data-act="style"]');
    const icon = page.locator('#lt-style-icon');
    await expect(style).toHaveAttribute('title', 'One-way arrow (click to change)');
    await expect(icon).toHaveAttribute('d', 'M2 7h10M9 4l3 3-3 3');

    await linkTool(tb, 'style');
    await expect(style).toHaveAttribute('title', 'Two-way arrow (click to change)');
    await expect(icon).toHaveAttribute('d', 'M2 7h10M9 4l3 3-3 3M5 4L2 7l3 3');
    expect(await arrows(tb, 'l1')).toEqual({
      start: 'url(#tb-arrow-base)',
      end: 'url(#tb-arrow-base)',
      dots: ['0', '0'],
    });
    await tb.expectSaved(BOARD, board([ab('both')]));

    await linkTool(tb, 'style');
    await expect(style).toHaveAttribute('title', 'No arrow (click to change)');
    await expect(icon).toHaveAttribute('d', 'M2 7h10');
    expect(await arrows(tb, 'l1')).toEqual({ start: null, end: null, dots: ['3', '3'] });
    await tb.expectSaved(BOARD, board([ab('none')]));

    await linkTool(tb, 'style');
    await expect(style).toHaveAttribute('title', 'One-way arrow (click to change)');
    await tb.expectSaved(BOARD, board([ab('forward')]));
  });

  test('reverse swaps the ends and their sides; no arrow becomes one-way', async ({ tb }) => {
    await bootBoard(tb, board([ab('none')]));
    await selectLink(tb, 'l1');
    await linkTool(tb, 'reverse');
    await tb.expectSaved(
      BOARD,
      board([linkDoc('l1', 'B', 'A', 'forward', { as: 'left', bs: 'right' })]),
    );
    await tb.waitForSaved();
    await linkTool(tb, 'reverse');
    await tb.expectSaved(BOARD, board([ab('forward')]));
  });

  test('delete from the toolbar, or with Delete', async ({ tb, page }) => {
    const bc = linkDoc('l2', 'B', 'C', 'forward', { as: 'bottom', bs: 'top' });
    await bootBoard(tb, board([ab(), bc]));
    await selectLink(tb, 'l1');
    await linkTool(tb, 'delete');
    await expect(linkHit(tb, 'l1')).toHaveCount(0);
    await expect(page.locator('#link-tools')).not.toHaveClass(/\bshow\b/);
    await tb.expectSaved(BOARD, board([bc]));
    await selectLink(tb, 'l2');
    await page.keyboard.press('Delete');
    await expect(linkHit(tb, 'l2')).toHaveCount(0);
    await tb.expectSaved(BOARD, board());
  });
});

test.describe('labels', () => {
  test('add, edit, cancel with Escape, clear', async ({ tb, page }) => {
    await bootBoard(tb, board([ab()]));
    const input = page.locator('#link-label-input');
    await selectLink(tb, 'l1');
    await linkTool(tb, 'label');
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
    await expect(input).toHaveAttribute('placeholder', 'Path label, e.g. Yes');
    await expect(page.locator('#link-tools')).not.toHaveClass(/\bshow\b/);
    await page.keyboard.type('  Yes ');
    await page.keyboard.press('Enter');
    await expect(input).toBeHidden();
    await expect(linkLabel(tb, 'l1')).toBeVisible();
    await expect(linkLabel(tb, 'l1')).toHaveText('Yes');
    await tb.expectSaved(BOARD, board([ab('forward', { label: 'Yes' })]));
    await tb.waitForSaved();

    // Editing selects the old text: typing replaces it. Escape keeps the old.
    await linkTool(tb, 'label');
    await expect(input).toHaveValue('Yes');
    await page.keyboard.type('No');
    await page.keyboard.press('Escape');
    await expect(input).toBeHidden();
    await expect(linkLabel(tb, 'l1')).toHaveText('Yes');
    // Escape stops at the input: the link stays selected.
    await expect(page.locator('#link-tools')).toHaveClass(/\bshow\b/);

    // A blank label removes it; leaving the input (a click elsewhere) commits.
    await linkTool(tb, 'label');
    await page.keyboard.type('   ');
    await clickCanvas(tb, { x: 900, y: 650 });
    await expect(input).toBeHidden();
    await expect(linkLabel(tb, 'l1')).toBeHidden();
    await tb.expectSaved(BOARD, board([ab()]));
    expect((await tb.fake.writes()).length).toBe(2);
  });

  // The background pointerdown blurs the focused label input first, which
  // commits the label; a touch press has no mousedown to do it.
  for (const how of ['mouse', 'touch'] as const) {
    test(`a ${how} press on the background commits a label being typed`, async ({ tb, page }) => {
      await bootBoard(tb, board([ab()]));
      const input = page.locator('#link-label-input');
      await selectLink(tb, 'l1');
      await linkTool(tb, 'label');
      await page.keyboard.type('Yes');
      await expect(input).toBeFocused();
      if (how === 'mouse') await clickCanvas(tb, { x: 900, y: 650 });
      else {
        const finger = await touchDown(tb, { x: 900, y: 650 });
        await expect(input).toBeHidden();
        expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
        await finger.lift();
      }
      await expect(input).toBeHidden();
      await expect(linkLabel(tb, 'l1')).toHaveText('Yes');
      await expect(page.locator('#link-tools')).not.toHaveClass(/\bshow\b/);
      await tb.expectSaved(BOARD, board([ab('forward', { label: 'Yes' })]));
    });
  }

  test('labels are cut to 60 characters', async ({ tb, page }) => {
    await bootBoard(tb, board([ab()]));
    await selectLink(tb, 'l1');
    await linkTool(tb, 'label');
    await page.keyboard.type('L'.repeat(70));
    await expect(page.locator('#link-label-input')).toHaveValue('L'.repeat(60));
    await page.keyboard.press('Enter');
    await tb.expectSaved(BOARD, board([ab('forward', { label: 'L'.repeat(60) })]));
  });

  test('a stored label over 60 characters loads cut, and is saved cut', async ({ tb }) => {
    // clean() trims and slices on load (v1-map §6.1).
    await bootBoard(tb, board([ab('forward', { label: '  ' + 'M'.repeat(65) })]));
    await expect(linkLabel(tb, 'l1')).toHaveText('M'.repeat(60));
    await tb.typeTitle('E', '!');
    await tb.expectSaved(
      BOARD,
      boardDoc('Links', 1, [A, B, C, D, cardDoc('E', 5, 80, 420, 'E!')], {
        links: [ab('forward', { label: 'M'.repeat(60) })],
      }),
    );
  });

  test('double-clicking a label hits the toolbar that the first click opened', async ({
    tb,
    page,
  }) => {
    // v1-quirk: the first click on a label selects the link, which shows the
    // link toolbar centred on the same point as the label; the second click
    // lands on its "Arrow style" button. So a double-click changes the arrow
    // style instead of editing the label (the label's dblclick handler,
    // v1 1826, is unreachable with a pointer).
    await bootBoard(tb, board([ab('forward', { label: 'Yes' })]));
    const box = await linkLabel(tb, 'l1').boundingBox();
    if (!box) throw new Error('no label');
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('#link-label-input')).toBeHidden();
    await tb.expectSaved(BOARD, board([ab('both', { label: 'Yes' })]));
  });
});

test.describe('highlights', () => {
  // A → B → C ← D, and E — A with no arrow.
  const chain = board([
    ab(),
    linkDoc('l2', 'B', 'C', 'forward', { as: 'bottom', bs: 'top' }),
    linkDoc('l3', 'D', 'C', 'forward', { as: 'left', bs: 'right' }),
    linkDoc('l4', 'E', 'A', 'none', { as: 'top', bs: 'bottom' }),
  ]);
  const on = async (tb: Tether) => {
    const out: string[] = [];
    for (const id of ['l1', 'l2', 'l3', 'l4']) {
      if (/\bon\b/.test((await linkLabel(tb, id).getAttribute('class')) ?? '')) out.push(id);
    }
    return out;
  };
  const far = async (tb: Tether) => {
    const out: string[] = [];
    for (const id of ['l1', 'l2', 'l3', 'l4']) {
      if (/\bfar\b/.test((await linkBase(tb, id).getAttribute('class')) ?? '')) out.push(id);
    }
    return out;
  };

  test('a selected card lights its links and dims-in its lineage', async ({ tb, page }) => {
    await bootBoard(tb, chain);
    await tb.selectCard('B');
    await page.mouse.move(1200, 680); // off every card
    // Its own links are "on"; the rest of its chain (walking arrows forwards
    // and backwards, and arrowless links either way) is "far". D → C points
    // into the chain from outside the walk, so it is neither.
    await expect.poll(() => on(tb)).toEqual(['l1', 'l2']);
    expect(await far(tb)).toEqual(['l4']);

    // Hovering a link replaces the chain focus.
    const p = await linkPoint(tb, 'l3');
    await page.mouse.move(p.x, p.y);
    await expect.poll(() => on(tb)).toEqual(['l1', 'l2', 'l3']);
    expect(await far(tb)).toEqual([]);

    // Selecting another card moves the chain.
    await tb.selectCard('D');
    await page.mouse.move(1200, 680);
    await expect.poll(() => on(tb)).toEqual(['l3']);
    expect(await far(tb)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect.poll(() => on(tb)).toEqual([]);
  });

  test('the drawing: curves, arrowheads, labels', async ({ tb, page }) => {
    await bootBoard(
      tb,
      board([
        linkDoc('l1', 'A', 'B', 'forward', { as: 'right', bs: 'top', label: 'Yes' }),
        linkDoc('l2', 'B', 'C', 'both', { as: 'right', bs: 'right' }),
        linkDoc('l3', 'D', 'C', 'none', { as: 'left', bs: 'bottom', label: 'Maybe' }),
        linkDoc('l4', 'E', 'A', 'forward', { as: 'right', bs: 'left' }),
      ]),
    );
    await page.mouse.move(1270, 700);
    await expect(page).toHaveScreenshot('links.png', { maxDiffPixels: 0 });
  });
});
