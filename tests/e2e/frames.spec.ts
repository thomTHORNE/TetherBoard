// Frames: add (F with a selection, the toolbar button), title, growing with
// their cards, dragging a frame with its cards, dropping cards in and taking
// them out (Alt-drop, the "take out" button and its toast), delete
// (v1-map §2.7; modules.md §5.7; bugs.md bug 16).
//
// Boards are seeded with the view at the origin (helpers/editing.ts): card
// coordinates are client coordinates. Cards are 264 × 105 px; a frame with
// cards is their bounding box padded by 20 px (v1 FRAME_PAD, FRAME_TOP), and
// v1 writes that box into the frame on every render.
import { boardDoc, cardDoc, expect, test } from './fixtures';
import { frameDoc } from './helpers/docs';
import {
  BOARD,
  bootBoard,
  dragFrom,
  frameEl,
  frameTitle,
  shiftClickCard,
  toast,
} from './helpers/editing';

const c1 = cardDoc('c1', 1, 100, 200, 'One');
const c2 = cardDoc('c2', 2, 450, 260, 'Two');
const c3 = cardDoc('c3', 3, 850, 450, 'Three');
const free = boardDoc('Frames', 1, [c1, c2, c3]);
// c1 and c2: x 100-714, y 200-365, padded by 20.
const group = frameDoc('f1', 'Group', 80, 180, 654, 205, ['c1', 'c2']);
const framed = boardDoc('Frames', 1, [c1, c2, c3], { frames: [group] });

test.describe('add', () => {
  test('F frames the selected cards; type its title', async ({ tb, page }) => {
    await bootBoard(tb, free);
    await tb.selectCard('c1');
    await shiftClickCard(tb, 'c2');
    await page.keyboard.press('f');
    const id = tb.ids[0];
    const frame = frameEl(tb, id);
    await expect(frame).toHaveClass(/\bselected\b/);
    await expect(frame).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 80, 180)');
    await expect(frame).toHaveCSS('width', '654px');
    await expect(frame).toHaveCSS('height', '205px');
    await expect(tb.card('c1')).toHaveClass(/\bin-frame\b/);
    await expect(tb.card('c3')).not.toHaveClass(/\bin-frame\b/);
    await expect(page.locator('#cards .card.multi')).toHaveCount(0);
    const title = frameTitle(tb, id);
    await expect(title).toBeFocused();
    await expect(title).toHaveAttribute('placeholder', 'Frame');
    // The title input is as wide as its text (or placeholder), so a chip tile fits its title.
    const fits = () =>
      title.evaluate(
        (e) => (e as HTMLInputElement).scrollWidth <= (e as HTMLInputElement).clientWidth,
      );
    const width = () => title.evaluate((e) => e.getBoundingClientRect().width);
    expect(await fits()).toBe(true);
    const before = await width();
    expect(before).toBeLessThan(64);
    await page.keyboard.type('A longer group title');
    // Fonts differ between machines: the title grows and still shows all its text.
    await expect.poll(width).toBeGreaterThan(before * 2);
    expect(await fits()).toBe(true);
    await page.keyboard.press('Enter');
    await expect(title).not.toBeFocused();
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, c2, c3], {
        frames: [frameDoc(id, 'A longer group title', 80, 180, 654, 205, ['c1', 'c2'])],
      }),
    );
  });

  test('the Frame button with nothing selected adds an empty frame at the centre', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, free);
    await page.locator('#add-frame').click();
    const id = tb.ids[0];
    // Centred on the viewport centre (640, 360): 320 × 180.
    await expect(frameEl(tb, id)).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 480, 270)');
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, c2, c3], { frames: [frameDoc(id, '', 480, 270, 320, 180)] }),
    );
    await tb.waitForSaved();

    // An empty frame keeps its own geometry when dragged.
    await page.keyboard.press('Escape'); // leave the title
    await dragFrom(tb, { x: 700, y: 400 }, -30, 20);
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, c2, c3], { frames: [frameDoc(id, '', 450, 290, 320, 180)] }),
    );
  });

  test('a card in another frame moves to the new frame', async ({ tb, page }) => {
    await bootBoard(tb, framed);
    await tb.selectCard('c2');
    await page.locator('#add-frame').click();
    const id = tb.ids[0];
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, c2, c3], {
        frames: [
          frameDoc('f1', 'Group', 80, 180, 304, 145, ['c1']),
          frameDoc(id, '', 430, 240, 304, 145, ['c2']),
        ],
      }),
    );
  });
});

test.describe('frames follow their cards', () => {
  test('dragging a member card out of the box grows the frame', async ({ tb, page }) => {
    await bootBoard(tb, framed);
    await expect(frameTitle(tb, 'f1')).toHaveValue('Group');
    const g = await tb.startCardDrag('c2');
    await g.moveBy(200, 100);
    const tip = page.locator('#drag-tip');
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText('Frame grows to fit · hold Alt to take it out');
    await expect(tip.locator('kbd')).toHaveText('Alt');
    await g.drop();
    await expect(tip).toBeHidden();
    const moved = cardDoc('c2', 2, 650, 360, 'Two');
    await expect(frameEl(tb, 'f1')).toHaveCSS('width', '854px');
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, moved, c3], {
        frames: [frameDoc('f1', 'Group', 80, 180, 854, 305, ['c1', 'c2'])],
      }),
    );
    await page.keyboard.press('Escape');
    await page.mouse.move(1270, 700);
    await expect(page).toHaveScreenshot('frame-grown.png', { maxDiffPixels: 0 });
  });

  test('drag a frame: its cards move with it', async ({ tb }) => {
    await bootBoard(tb, framed);
    await dragFrom(tb, { x: 400, y: 350 }, 50, 40); // inside the frame, between the cards
    await expect(frameEl(tb, 'f1')).toHaveClass(/\bselected\b/);
    await tb.expectSaved(
      BOARD,
      boardDoc(
        'Frames',
        1,
        [cardDoc('c1', 1, 150, 240, 'One'), cardDoc('c2', 2, 500, 300, 'Two'), c3],
        { frames: [frameDoc('f1', 'Group', 130, 220, 654, 205, ['c1', 'c2'])] },
      ),
    );
  });

  test('double-click inside a frame adds a card to it', async ({ tb, page }) => {
    await bootBoard(tb, framed);
    await page.mouse.dblclick(400, 350);
    const id = tb.ids[0];
    await expect(tb.card(id)).toHaveClass(/\bin-frame\b/);
    // The card at (400 - 132, 350 - 24); the frame grows down to it.
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, c2, c3, cardDoc(id, 4, 268, 326)], {
        frames: [frameDoc('f1', 'Group', 80, 180, 654, 271, ['c1', 'c2', id])],
      }),
    );
  });
});

test.describe('drop in and take out', () => {
  test('drop a card into a frame', async ({ tb, page }) => {
    await bootBoard(tb, framed);
    const g = await tb.startCardDrag('c3');
    await g.moveBy(-560, -130);
    await expect(frameEl(tb, 'f1')).toHaveClass(/\bdrop\b/);
    const tip = page.locator('#drag-tip');
    await expect(tip).toBeVisible();
    await expect(tip).toHaveText('Move into “Group”');
    await g.drop();
    await expect(frameEl(tb, 'f1')).not.toHaveClass(/\bdrop\b/);
    await expect(tb.card('c3')).toHaveClass(/\bin-frame\b/);
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, c2, cardDoc('c3', 3, 290, 320, 'Three')], {
        frames: [frameDoc('f1', 'Group', 80, 180, 654, 265, ['c1', 'c2', 'c3'])],
      }),
    );
  });

  test('hold Alt while dropping to take a card out', async ({ tb, page }) => {
    await bootBoard(tb, framed);
    const g = await tb.startCardDrag('c2');
    await g.moveBy(300, 200);
    await page.keyboard.down('Alt');
    await g.moveBy(10, 0);
    const tip = page.locator('#drag-tip');
    await expect(tip).toHaveText('Release to take out of the frame');
    await expect(tb.card('c2')).toHaveClass(/\bleaving\b/);
    await g.drop();
    await page.keyboard.up('Alt');
    await expect(tb.card('c2')).not.toHaveClass(/\bleaving\b/);
    await expect(tb.card('c2')).not.toHaveClass(/\bin-frame\b/);
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, cardDoc('c2', 2, 760, 460, 'Two'), c3], {
        frames: [frameDoc('f1', 'Group', 80, 180, 304, 145, ['c1'])],
      }),
    );
  });

  test('a card dragged inside its own frame never targets it', async ({ tb, page }) => {
    // v1 dropDestination skips the frames the dragged cards came from, so the
    // home frame gets no `.drop` and no "Move into" tip.
    await bootBoard(tb, framed);
    const g = await tb.startCardDrag('c2');
    await g.moveBy(-300, -30);
    const tip = page.locator('#drag-tip');
    await expect(tip).toBeHidden();
    await expect(frameEl(tb, 'f1')).not.toHaveClass(/\bdrop\b/);
    await g.drop();
    await expect(frameEl(tb, 'f1')).not.toHaveClass(/\bdrop\b/);
    await expect(tb.card('c2')).toHaveClass(/\bin-frame\b/);
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, cardDoc('c2', 2, 150, 230, 'Two'), c3], {
        frames: [frameDoc('f1', 'Group', 80, 180, 354, 175, ['c1', 'c2'])],
      }),
    );
  });

  test('Alt pressed and released with the pointer still switches the tip', async ({ tb, page }) => {
    await bootBoard(tb, framed);
    const g = await tb.startCardDrag('c2');
    await g.moveBy(300, 200);
    const tip = page.locator('#drag-tip');
    const grows = 'Frame grows to fit \u00b7 hold Alt to take it out';
    await expect(tip).toHaveText(grows);
    await expect(tb.card('c2')).not.toHaveClass(/\bleaving\b/);
    await page.keyboard.down('Alt');
    await expect(tip).toHaveText('Release to take out of the frame');
    await expect(tb.card('c2')).toHaveClass(/\bleaving\b/);
    await page.keyboard.up('Alt');
    await expect(tip).toHaveText(grows);
    await expect(tb.card('c2')).not.toHaveClass(/\bleaving\b/);
    await g.drop();
    await expect(tip).toBeHidden();
    await expect(tb.card('c2')).toHaveClass(/\bin-frame\b/);
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, cardDoc('c2', 2, 750, 460, 'Two'), c3], {
        frames: [frameDoc('f1', 'Group', 80, 180, 954, 405, ['c1', 'c2'])],
      }),
    );
  });

  test('dragging a multi-selection over a frame drops both cards into it', async ({ tb, page }) => {
    const target = frameDoc('f1', 'Group', 830, 430, 304, 145, ['c3']);
    await bootBoard(tb, boardDoc('Frames', 1, [c1, c2, c3], { frames: [target] }));
    await tb.selectCard('c1');
    await shiftClickCard(tb, 'c2');
    await expect(page.locator('#cards .card.multi')).toHaveCount(2);
    const g = await tb.startCardDrag('c1');
    await g.moveBy(800, 300);
    await expect(frameEl(tb, 'f1')).toHaveClass(/\bdrop\b/);
    await expect(page.locator('#drag-tip')).toHaveText('Move into \u201cGroup\u201d');
    await g.drop();
    await expect(frameEl(tb, 'f1')).not.toHaveClass(/\bdrop\b/);
    await expect(tb.card('c1')).toHaveClass(/\bin-frame\b/);
    await expect(tb.card('c2')).toHaveClass(/\bin-frame\b/);
    await tb.expectSaved(
      BOARD,
      boardDoc(
        'Frames',
        1,
        [cardDoc('c1', 1, 900, 500, 'One'), cardDoc('c2', 2, 1250, 560, 'Two'), c3],
        { frames: [frameDoc('f1', 'Group', 830, 430, 704, 255, ['c3', 'c1', 'c2'])] },
      ),
    );
  });

  test('the take-out button: a toast, and the card moves clear of the frame', async ({
    tb,
    page,
  }) => {
    // c5 overlaps the frame that c1 alone leaves behind (x 80-384, y 180-325).
    const c5 = cardDoc('c5', 5, 150, 320, 'Five');
    await bootBoard(
      tb,
      boardDoc('Frames', 1, [c1, c5], {
        frames: [frameDoc('f1', 'Pair', 80, 180, 324, 265, ['c1', 'c5'])],
      }),
    );
    await tb.card('c5').hover();
    await tb.card('c5').locator('.card-out').click();
    await expect(toast(tb)).toBeVisible();
    await expect(page.locator('#toast-text')).toHaveText('Took #5 out of the frame');
    await expect(page.locator('#toast-undo')).toBeHidden();
    // Placed 40 px right of the frame (animated).
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, cardDoc('c5', 5, 424, 320, 'Five')], {
        seq: 5,
        frames: [frameDoc('f1', 'Pair', 80, 180, 304, 145, ['c1'])],
      }),
    );
    await expect(tb.card('c5')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 424, 320)');
  });

  test('take out with a multi-selection counts every selected card (bug #16)', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, framed);
    await tb.selectCard('c2');
    await shiftClickCard(tb, 'c3');
    await expect(page.locator('#cards .card.multi')).toHaveCount(2);
    // From the keyboard (focus the button, press Enter) the button acts on
    // the whole multi-selection.
    await tb.card('c2').locator('.card-out').focus();
    await page.keyboard.press('Enter');
    // v1-quirk (bugs.md bug 16): c3 was in no frame, yet the toast
    // counts it.
    await expect(page.locator('#toast-text')).toHaveText('Took 2 cards out of their frames');
    await expect(page.locator('#cards .card.multi')).toHaveCount(2);
    // c2 does not overlap the frame c1 leaves behind, so it stays put.
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, c2, c3], {
        frames: [frameDoc('f1', 'Group', 80, 180, 304, 145, ['c1'])],
      }),
    );
  });
});

test.describe('Shift-drag on a frame', () => {
  // v1: the frame's pointerdown hands a Shift press to the marquee before it
  // would select or drag the frame, so the frame stays unselected and unmoved.
  test('starts a marquee over the cards; the frame is not selected or moved', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, framed);
    const m = page.mouse;
    // (90, 300) is inside the frame's left padding, clear of every card.
    await m.move(90, 300);
    await page.keyboard.down('Shift');
    await m.down();
    await m.move(500, 300, { steps: 6 });
    await expect(page.locator('#marquee')).toBeVisible();
    await expect(tb.card('c1')).toHaveClass(/\bmulti\b/);
    await expect(tb.card('c2')).toHaveClass(/\bmulti\b/);
    await expect(tb.card('c3')).not.toHaveClass(/\bmulti\b/);
    await expect(frameEl(tb, 'f1')).not.toHaveClass(/\bselected\b/);
    await expect(frameEl(tb, 'f1')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 80, 180)');
    await m.up();
    await page.keyboard.up('Shift');
    await expect(page.locator('#marquee')).toBeHidden();
    await expect(page.locator('#cards .card.multi')).toHaveCount(2);
    await expect(page.locator('#frames .frame.selected')).toHaveCount(0);
    await expect(page.locator('#cards .card.selected')).toHaveCount(0);
    await tb.waitForSaved();
    expect(await tb.fake.writes()).toEqual([]);
  });
});

test.describe('delete', () => {
  test('Delete removes the selected frame and keeps its cards', async ({ tb, page }) => {
    await bootBoard(tb, framed);
    await page.mouse.click(400, 350);
    await expect(frameEl(tb, 'f1')).toHaveClass(/\bselected\b/);
    await page.keyboard.press('Delete');
    await expect(frameEl(tb, 'f1')).toHaveCount(0);
    await expect(tb.cards).toHaveCount(3);
    await expect(page.locator('#cards .card.in-frame')).toHaveCount(0);
    await tb.expectSaved(BOARD, free);
  });

  test('Delete frame in the frame menu (a frame has no delete button)', async ({ tb }) => {
    await bootBoard(tb, framed);
    await frameEl(tb, 'f1').hover({ position: { x: 320, y: 170 } });
    await expect(frameEl(tb, 'f1').locator('.frame-del')).toHaveCount(0);
    await frameEl(tb, 'f1').locator('.frame-more').click();
    await tb.page.locator('#frame-menu').getByRole('menuitem', { name: 'Delete frame' }).click();
    await expect(frameEl(tb, 'f1')).toHaveCount(0);
    await tb.expectSaved(BOARD, free);
  });
});

// The approved mockups (design audit 7B, docs/workflow-map.md row 11B).
test.describe('frame design (row 11B)', () => {
  const box = (l: ReturnType<typeof frameEl>) =>
    l.boundingBox().then((b) => {
      if (!b) throw new Error('no box');
      return b;
    });

  test('the head reads "⌄ Title · N cards"; the chevron minimizes', async ({ tb, page }) => {
    await bootBoard(tb, framed);
    await page.mouse.move(1200, 700);
    const head = frameEl(tb, 'f1');
    const chevron = head.locator('.frame-min');
    await expect(chevron).toBeVisible();
    await expect(chevron).toHaveAttribute('aria-label', 'Minimize frame');
    await expect(head.locator('.tile-count')).toHaveText('2 cards');
    const [cb, tbx, nb] = await Promise.all([
      box(chevron),
      box(head.locator('.frame-title')),
      box(head.locator('.tile-count')),
    ]);
    expect(cb.x).toBeLessThan(tbx.x);
    expect(tbx.x).toBeLessThan(nb.x);
    await chevron.click();
    await expect(head).toHaveClass(/\bmin\b/);
  });

  test('status: the badge follows the title; Focus is tinted, Done lighter, Dropped dashed and struck', async ({
    tb,
  }) => {
    const f2 = cardDoc('c4', 4, 100, 600, 'Four');
    const frames = [
      { ...frameDoc('f1', 'Focus one', 80, 180, 654, 205, ['c1', 'c2']), status: 'focus' },
      { ...frameDoc('f2', 'Done one', 830, 430, 304, 145, ['c3']), status: 'done' },
      { ...frameDoc('f3', 'Dropped one', 80, 580, 304, 145, ['c4']), status: 'dropped' },
    ];
    await bootBoard(tb, boardDoc('Frames', 1, [c1, c2, c3, f2], { frames }));
    const badge = frameEl(tb, 'f1').locator('.frame-badge');
    await expect(badge).toHaveText('● Focus');
    await expect(badge).toHaveCSS('text-transform', 'uppercase');
    const [title, b, count] = await Promise.all([
      box(frameEl(tb, 'f1').locator('.frame-title')),
      box(badge),
      box(frameEl(tb, 'f1').locator('.tile-count')),
    ]);
    expect(b.x).toBeGreaterThan(title.x);
    expect(b.x).toBeLessThan(count.x);
    await expect(frameEl(tb, 'f1')).not.toHaveCSS('background-color', 'rgba(44, 44, 43, 0.03)');
    await expect(frameEl(tb, 'f2')).toHaveCSS('opacity', '0.8');
    await expect(frameEl(tb, 'f3')).toHaveCSS('outline-style', 'dashed');
    await expect(frameEl(tb, 'f3')).toHaveCSS('opacity', '0.7');
    await expect(frameEl(tb, 'f3').locator('.frame-title')).toHaveCSS(
      'text-decoration-line',
      'line-through',
    );
  });

  test('the frame menu: plain shortcuts, a STATUS header, the current status highlighted', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, framed);
    await frameEl(tb, 'f1').locator('.frame-title').hover();
    await frameEl(tb, 'f1').locator('.frame-more').click();
    const fm = page.locator('#frame-menu');
    await expect(fm.locator('kbd')).toHaveCount(0);
    await expect(fm.locator('.kb').first()).toHaveText('M');
    await expect(fm.locator('.menu-head')).toHaveCSS('text-transform', 'uppercase');
    await expect(fm.locator('.menu-sep')).toHaveCount(2);
    const active = fm.getByRole('menuitemradio', { name: 'Active' });
    await expect(active).toHaveAttribute('aria-checked', 'true');
    await page.mouse.move(1200, 700);
    await expect(active).toHaveCSS('font-weight', '600');
    await expect(active).toHaveCSS('background-color', 'rgb(244, 243, 243)');
  });

  test('Solo tints the Solo frame', async ({ tb, page }) => {
    await bootBoard(tb, framed);
    await frameEl(tb, 'f1').locator('.frame-title').hover();
    await frameEl(tb, 'f1').locator('.frame-more').click();
    await page.locator('#frame-menu').getByRole('menuitem', { name: 'Solo this frame' }).click();
    await expect(frameEl(tb, 'f1')).toHaveClass(/\bsolo\b/);
    await page.keyboard.press('Escape');
    await expect(frameEl(tb, 'f1')).not.toHaveClass(/\bsolo\b/);
  });
});
