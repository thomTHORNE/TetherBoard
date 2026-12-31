// Cards: create, title, description, done, resize, delete, selection (Shift,
// marquee, Ctrl+A), group drag, z-order and card numbers (v1-map §2.4, §2.10,
// §4.3, §4.4; modules.md §5.4, §5.5).
//
// Boards are seeded with the view at the origin (helpers/editing.ts), so card
// coordinates in the documents are client coordinates. A plain card is
// 264 × 105 px in both projects (measured in v1).
import type { Page } from '@playwright/test';
import { boardDoc, cardDoc, expect, KEYS, test, type Tether } from './fixtures';
import { frameDoc, linkDoc } from './helpers/docs';
import {
  BOARD,
  bootBoard,
  cardSize,
  clickCanvas,
  frameEl,
  marquee,
  type Point,
  resizeCard,
  shiftClickCard,
  touchDown,
} from './helpers/editing';

const three = boardDoc('Edit', 1, [
  cardDoc('c1', 1, 100, 200, 'One'),
  cardDoc('c2', 2, 500, 200, 'Two'),
  cardDoc('c3', 3, 100, 450, 'Three'),
]);

// World coordinates are exact here: view {0, 0, 1}, a card at (100, 200) is
// 264 × 105, so it spans x 100-364 and y 200-305. v1 hits a card only when the
// marquee overlaps it by more than zero (strict < and >).
test.describe('marquee boundaries and view', () => {
  const one = boardDoc('Edit', 1, [cardDoc('c1', 1, 100, 200, 'One')]);
  // name, a drag that only touches the edge, a drag one pixel inside
  const edges: [string, Point, Point, Point, Point][] = [
    ['right', { x: 700, y: 250 }, { x: 364, y: 260 }, { x: 700, y: 250 }, { x: 363, y: 260 }],
    ['left', { x: 30, y: 250 }, { x: 100, y: 260 }, { x: 30, y: 250 }, { x: 101, y: 260 }],
    ['bottom', { x: 200, y: 600 }, { x: 300, y: 305 }, { x: 200, y: 600 }, { x: 300, y: 304 }],
    ['top', { x: 200, y: 50 }, { x: 300, y: 200 }, { x: 200, y: 50 }, { x: 300, y: 201 }],
  ];

  test('an edge that only touches a card does not select it; one pixel further does', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, one);
    expect(await cardSize(tb, 'c1')).toEqual({ w: 264, h: 105 });
    for (const [, a, b, a2, b2] of edges) {
      await marquee(tb, a, b);
      await expect(page.locator('#marquee')).toBeHidden();
      await expect(page.locator('#cards .card.selected, #cards .card.multi')).toHaveCount(0);
      await marquee(tb, a2, b2);
      await expect(tb.card('c1')).toHaveClass(/\bselected\b/); // one card: plain selection
      await clickCanvas(tb, { x: 900, y: 600 });
      await expect(page.locator('#cards .card.selected')).toHaveCount(0);
    }
    await tb.waitForSaved();
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('on a panned and zoomed view the marquee works in world coordinates', async ({
    tb,
    page,
  }) => {
    // client = world * 2 + (-200, -100). The cards' world rects:
    // a (150,100)-(414,205), b (500,100)-(764,205), c (150,300)-(414,405),
    // d (150,215)-(414,320), e (700,420)-(964,525).
    const doc = boardDoc('Edit', 1, [
      cardDoc('a', 1, 150, 100, 'A'),
      cardDoc('b', 2, 500, 100, 'B'),
      cardDoc('c', 3, 150, 300, 'C'),
      cardDoc('d', 4, 150, 215, 'D'),
      cardDoc('e', 5, 700, 420, 'E'),
    ]);
    await tb.boot({
      claude: { db: { docs: { ['boards/' + BOARD]: doc } } },
      localStorage: {
        [KEYS.viewPrefix + BOARD]: JSON.stringify({ x: -200, y: -100, k: 2 }),
        [KEYS.last]: BOARD,
      },
    });
    // World rect (125, 175)-(300, 310): touches a (to y 205), c (from y 300)
    // and d, not b or e. Read as client pixels it would touch none of them.
    await marquee(tb, { x: 50, y: 250 }, { x: 400, y: 520 });
    await expect(page.locator('#marquee')).toBeHidden();
    await expect(page.locator('#cards .card.multi')).toHaveCount(3);
    for (const id of ['a', 'c', 'd']) await expect(tb.card(id)).toHaveClass(/\bmulti\b/);
    for (const id of ['b', 'e']) await expect(tb.card(id)).not.toHaveClass(/\bmulti\b/);
    await tb.waitForSaved();
    expect(await tb.fake.writes()).toEqual([]);
  });
});

test.describe('marquee pointercancel', () => {
  const cancel = (page: Page) =>
    page
      .locator('#viewport')
      .evaluate((el) => el.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 })));

  for (const covered of [2, 1]) {
    test(`cancelled over ${covered} card${covered > 1 ? 's' : ''}: hides the marquee, ${covered > 1 ? 'keeps the multi-selection' : 'collapses to a single selection'}`, async ({
      tb,
      page,
    }) => {
      await bootBoard(tb, three);
      const m = page.mouse;
      await m.move(800, 160);
      await page.keyboard.down('Shift');
      await m.down();
      await m.move(covered > 1 ? 300 : 450, 260, { steps: 6 }); // c2 (and c1)
      await expect(page.locator('#marquee')).toBeVisible();
      await cancel(page);
      await expect(page.locator('#marquee')).toBeHidden();
      if (covered > 1) {
        await expect(page.locator('#cards .card.multi')).toHaveCount(2);
        await expect(tb.card('c1')).toHaveClass(/\bmulti\b/);
        await expect(tb.card('c2')).toHaveClass(/\bmulti\b/);
        await expect(page.locator('#cards .card.selected')).toHaveCount(0);
      } else {
        await expect(tb.card('c2')).toHaveClass(/\bselected\b/);
        await expect(page.locator('#cards .card.multi')).toHaveCount(0);
      }
      // The gesture is over: further moves do not change the selection.
      await m.move(100, 460, { steps: 4 });
      await expect(page.locator('#marquee')).toBeHidden();
      await expect(tb.card('c3')).not.toHaveClass(/\b(multi|selected)\b/);
      await m.up();
      await page.keyboard.up('Shift');
      await tb.waitForSaved();
      expect(await tb.fake.writes()).toEqual([]);
    });
  }
});

test.describe('create', () => {
  test('double-click the canvas: a numbered, selected card with its title focused', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, boardDoc('Edit', 1));
    await expect(page.locator('#empty')).toBeVisible();
    await expect(page.locator('#empty-title')).toHaveText('Start “Edit”');

    const card = await tb.createCardAt(600, 300);
    expect(card.id).toBe(tb.ids[0]);
    // The point minus (132, 24): the card's top centre lands under the pointer.
    await expect(card.el).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 468, 276)');
    await expect(card.el).toHaveClass(/\bselected\b/);
    await expect(tb.title(card.id)).toBeFocused();
    await expect(card.el.locator('.card-num')).toHaveText('#1');
    await expect(card.el.locator('.card-num')).toHaveAttribute('aria-label', 'Copy reference #1');
    await expect(page.locator('#empty')).toBeHidden();
    await tb.expectSaved(BOARD, boardDoc('Edit', 1, [cardDoc(card.id, 1, 468, 276)]));
    await tb.waitForSaved();

    // Double-clicking a card (not the canvas) creates nothing.
    await tb.title(card.id).dblclick();
    await expect(tb.cards).toHaveCount(1);
  });

  test('the empty board button adds a selected card with its title focused', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, boardDoc('Edit', 1));
    await expect(page.locator('#empty')).toBeVisible();
    await page.locator('#empty-new').click();
    const id = tb.ids[0];
    await expect(tb.cards).toHaveCount(1);
    await expect(tb.card(id)).toHaveClass(/\bselected\b/);
    await expect(tb.title(id)).toBeFocused();
    await expect(tb.card(id).locator('.card-num')).toHaveText('#1');
    await expect(page.locator('#empty')).toBeHidden();
    // Viewport centre (640, 360) minus (132, 50), no card there yet.
    await tb.expectSaved(BOARD, boardDoc('Edit', 1, [cardDoc(id, 1, 508, 310)]));
  });

  test('N adds a card at the centre, offset by 18 px per card already there', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, three);
    await page.keyboard.press('n');
    const id = tb.ids[0];
    // Viewport centre (640, 360) minus (132, 50), plus 3 % 6 × 18.
    await tb.expectSaved(BOARD, boardDoc('Edit', 1, [...cardsOf(three), cardDoc(id, 4, 562, 364)]));
    await expect(tb.title(id)).toBeFocused();
    // While typing, N types instead of adding a card.
    await page.keyboard.type('n');
    await expect(tb.cards).toHaveCount(4);
    await tb.expectSaved(
      BOARD,
      boardDoc('Edit', 1, [...cardsOf(three), cardDoc(id, 4, 562, 364, 'n')]),
    );
  });

  test('numbers continue from seq and are never reused', async ({ tb, page }) => {
    const doc = boardDoc('Edit', 1, [cardDoc('c1', 1, 100, 200), cardDoc('c3', 3, 500, 200)], {
      seq: 7,
    });
    await bootBoard(tb, doc);
    await tb.act('#new-card');
    const a = tb.ids[0];
    await expect(tb.card(a).locator('.card-num')).toHaveText('#8');
    // 2 cards: offset 36 px from the centre point.
    const withA = boardDoc('Edit', 1, [...cardsOf(doc), cardDoc(a, 8, 544, 346)]);
    await tb.expectSaved(BOARD, withA);

    // Delete #8, then add again: #9, not #8.
    await tb.leaveField();
    await tb.selectCard(a);
    await page.keyboard.press('Delete');
    await expect(tb.card(a)).toHaveCount(0);
    await tb.expectSaved(BOARD, boardDoc('Edit', 1, cardsOf(doc), { seq: 8 }));
    await tb.act('#new-card');
    const b = tb.ids[1];
    await expect(tb.card(b).locator('.card-num')).toHaveText('#9');
    await tb.expectSaved(BOARD, boardDoc('Edit', 1, [...cardsOf(doc), cardDoc(b, 9, 544, 346)]));
  });
});

test.describe('title and description', () => {
  test('type a title, Enter moves to the description, Escape leaves and deselects', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, three);
    await tb.typeTitle('c1', ' more');
    await page.keyboard.press('Enter');
    await expect(page.locator('#desc-c1')).toBeFocused();
    await expect(tb.title('c1')).toHaveValue('One more');
    await page.keyboard.type('First line');
    await page.keyboard.press('Enter'); // a newline in the description
    await page.keyboard.type('Second line');
    await tb.expectSaved(
      BOARD,
      boardDoc('Edit', 1, [
        cardDoc('c1', 1, 100, 200, 'One more', { desc: 'First line\nSecond line' }),
        ...cardsOf(three).slice(1),
      ]),
    );
    await expect(tb.card('c1')).toHaveClass(/\bselected\b/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#desc-c1')).not.toBeFocused();
    // The window's Escape handler then sees no field focused (v1-map T17).
    await expect(tb.card('c1')).not.toHaveClass(/\bselected\b/);
  });

  test('a newline pasted into a title is saved as a space', async ({ tb, page }) => {
    await bootBoard(tb, three);
    await tb.title('c2').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.insertText('Line\nbreak');
    await tb.expectSaved(
      BOARD,
      boardDoc('Edit', 1, [
        cardOf(three, 0),
        cardDoc('c2', 2, 500, 200, 'Line break'),
        cardOf(three, 2),
      ]),
    );
  });

  test('Delete and Backspace while typing edit the text, not the board', async ({ tb, page }) => {
    await bootBoard(tb, three);
    await tb.typeTitle('c1', '');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Home');
    await page.keyboard.press('Delete');
    await expect(tb.cards).toHaveCount(3);
    await tb.expectSaved(
      BOARD,
      boardDoc('Edit', 1, [cardDoc('c1', 1, 100, 200, 'n'), ...cardsOf(three).slice(1)]),
    );
  });

  test('a long description is clamped to three lines; Show more / Show less', async ({
    tb,
    page,
  }) => {
    const doc = boardDoc('Edit', 1, [
      cardDoc('c1', 1, 100, 200, 'Long', { desc: 'a\nb\nc\nd\ne' }),
    ]);
    await bootBoard(tb, doc);
    const card = tb.card('c1');
    const more = card.locator('.desc-more');
    await expect(card).toHaveClass(/\bclamped\b/);
    await expect(more).toBeVisible();
    await expect(more).toHaveText('Show more');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    expect(await cardSize(tb, 'c1')).toEqual({ w: 264, h: 168 });

    await more.click();
    await expect(card).toHaveClass(/\bdesc-open\b/);
    await expect(more).toHaveText('Show less');
    await expect(more).toHaveAttribute('aria-expanded', 'true');
    expect(await cardSize(tb, 'c1')).toEqual({ w: 264, h: 208 });

    await more.click();
    await expect(card).not.toHaveClass(/\bdesc-open\b/);
    await expect(more).toHaveText('Show more');
    expect(await cardSize(tb, 'c1')).toEqual({ w: 264, h: 168 });
    // Showing more or less is a view change: nothing is written.
    await tb.waitForSaved();
    expect(await tb.fake.writes()).toEqual([]);
    await expect(page.locator('#undo')).toBeDisabled();
  });

  test('a clamped description fills a card resized taller; Show more goes once it all fits', async ({
    tb,
    page,
  }) => {
    const doc = boardDoc('Edit', 1, [
      cardDoc('c1', 1, 100, 200, 'Long', { desc: 'a\nb\nc\nd\ne\nf\ng' }),
    ]);
    await bootBoard(tb, doc);
    const card = tb.card('c1');
    const view = card.locator('.desc-view');
    const more = card.locator('.desc-more');
    const viewH = (): Promise<number> => view.evaluate((v) => v.clientHeight);
    expect(await cardSize(tb, 'c1')).toEqual({ w: 264, h: 168 });
    expect(await viewH()).toBe(61); // three lines

    // Two lines taller: the description shows two more lines and still has more.
    await resizeCard(tb, 'c1', 0, 40);
    expect(await cardSize(tb, 'c1')).toEqual({ w: 264, h: 208 });
    expect(await viewH()).toBe(101);
    await expect(card).toHaveClass(/\bclamped\b/);
    await expect(more).toBeVisible();
    await tb.waitForSaved();
    await page.reload();
    await expect(card).toBeVisible();
    expect(await viewH()).toBe(101);
    await expect(more).toBeVisible();

    // Past the end of the text: all of it shows, and Show more has nothing to show.
    await resizeCard(tb, 'c1', 0, 100);
    expect(await cardSize(tb, 'c1')).toEqual({ w: 264, h: 308 });
    await expect(card).not.toHaveClass(/\bclamped\b/);
    await expect(more).toBeHidden();
    await tb.waitForSaved();
    await page.reload();
    await expect(card).toBeVisible();
    await expect(card).not.toHaveClass(/\bclamped\b/);
    await expect(more).toBeHidden();

    // Shorter again: the text is cut and Show more is back.
    await resizeCard(tb, 'c1', 0, -100);
    await expect(card).toHaveClass(/\bclamped\b/);
    await expect(more).toBeVisible();
  });

  test('the description grows as lines are typed, then clamps when left', async ({ tb, page }) => {
    await bootBoard(tb, three);
    const desc = page.locator('#desc-c2');
    await desc.click();
    expect(await cardSize(tb, 'c2')).toEqual({ w: 264, h: 105 });
    await page.keyboard.type('l1');
    await page.keyboard.press('Enter');
    await page.keyboard.type('l2');
    expect(await cardSize(tb, 'c2')).toEqual({ w: 264, h: 126 });
    await expect(tb.card('c2')).not.toHaveClass(/\bclamped\b/);
    for (const l of ['l3', 'l4']) {
      await page.keyboard.press('Enter');
      await page.keyboard.type(l);
    }
    expect(await cardSize(tb, 'c2')).toEqual({ w: 264, h: 166 });
    await expect(tb.card('c2')).toHaveClass(/\bclamped\b/);
    await expect(tb.card('c2').locator('.desc-more')).toBeHidden(); // hidden while focused
    await tb.leaveField();
    await expect(tb.card('c2').locator('.desc-more')).toBeVisible();
    expect(await cardSize(tb, 'c2')).toEqual({ w: 264, h: 168 });
    await tb.expectSaved(
      BOARD,
      boardDoc('Edit', 1, [
        cardOf(three, 0),
        cardDoc('c2', 2, 500, 200, 'Two', { desc: 'l1\nl2\nl3\nl4' }),
        cardOf(three, 2),
      ]),
    );
  });
});

test('the done checkbox toggles and is saved', async ({ tb }) => {
  await bootBoard(tb, three);
  const check = tb.card('c3').locator('.check');
  await check.click();
  await expect(tb.card('c3')).toHaveClass(/\bdone\b/);
  await expect(check).toHaveAttribute('aria-checked', 'true');
  const done = boardDoc('Edit', 1, [
    ...cardsOf(three).slice(0, 2),
    cardDoc('c3', 3, 100, 450, 'Three', { done: true }),
  ]);
  await tb.expectSaved(BOARD, done);
  await tb.waitForSaved();
  await check.click();
  await expect(tb.card('c3')).not.toHaveClass(/\bdone\b/);
  await expect(check).toHaveAttribute('aria-checked', 'false');
  await tb.expectSaved(BOARD, three);
});

test.describe('resize', () => {
  test('drag the corner: width and height are saved; double-click resets', async ({ tb }) => {
    await bootBoard(tb, three);
    await resizeCard(tb, 'c1', 100, 50);
    expect(await cardSize(tb, 'c1')).toEqual({ w: 364, h: 155 });
    const sized = boardDoc('Edit', 1, [
      cardDoc('c1', 1, 100, 200, 'One', { w: 364, h: 155 }),
      ...cardsOf(three).slice(1),
    ]);
    await tb.expectSaved(BOARD, sized);
    await tb.waitForSaved();

    await tb.card('c1').locator('.resize').dblclick();
    expect(await cardSize(tb, 'c1')).toEqual({ w: 264, h: 105 });
    await tb.expectSaved(BOARD, three);
  });

  test('the same drag in 12 pointer moves ends at the same height (bug 25)', async ({ tb }) => {
    await bootBoard(tb, three);
    await resizeCard(tb, 'c1', 100, 50, 12);
    expect(await cardSize(tb, 'c1')).toEqual({ w: 364, h: 155 });
    await tb.expectSaved(
      BOARD,
      boardDoc('Edit', 1, [
        cardDoc('c1', 1, 100, 200, 'One', { w: 364, h: 155 }),
        ...cardsOf(three).slice(1),
      ]),
    );
  });

  const type = { id: 't1', prop: 'type', label: 'Decision', color: '#9a6bb4' };
  const kinds: [string, Parameters<typeof cardDoc>[5]][] = [
    ['only a title', {}],
    ['a title and a type', { tags: [type] }],
    ['a title, a type and a description', { tags: [type], desc: 'Hello' }],
  ];
  for (const [kind, extra] of kinds)
    // Small and large: the description's growth used to be capped at three lines.
    for (const dy of [0, 20, 50, 150])
      test(`a card with ${kind}, ${dy} px taller, keeps its size on a board switch and a reload (bug 66)`, async ({
        tb,
        page,
      }) => {
        const doc = boardDoc('Edit', 1, [cardDoc('c1', 1, 100, 200, 'One', extra)]);
        await bootBoard(tb, doc, { others: { b2: boardDoc('Other', 2) } });
        const start = await cardSize(tb, 'c1');
        const size = { w: 364, h: start.h + dy };
        const more = tb.card('c1').locator('.desc-more');

        await resizeCard(tb, 'c1', 100, dy, 12);
        expect(await cardSize(tb, 'c1')).toEqual(size);
        await expect(more).toBeHidden();
        await tb.expectSaved(
          BOARD,
          boardDoc('Edit', 1, [cardDoc('c1', 1, 100, 200, 'One', { ...extra, ...size })]),
        );
        await tb.waitForSaved();

        await page.evaluate(() => (location.hash = 'b-b2'));
        await expect(page.locator('#cards .card')).toHaveCount(0);
        await page.evaluate((id) => (location.hash = 'b-' + id), BOARD);
        await expect(tb.card('c1')).toBeVisible();
        expect(await cardSize(tb, 'c1')).toEqual(size);
        await expect(more).toBeHidden();

        await page.reload();
        await expect(tb.card('c1')).toBeVisible();
        expect(await cardSize(tb, 'c1')).toEqual(size);
        await expect(more).toBeHidden();
      });

  test('width is clamped to 200-720 px; height never cuts the content', async ({ tb }) => {
    await bootBoard(tb, three);
    await resizeCard(tb, 'c1', -150, -80);
    // Height: 60 px at least while dragging, then raised to the content (105).
    expect(await cardSize(tb, 'c1')).toEqual({ w: 200, h: 105 });
    await tb.expectSaved(
      BOARD,
      boardDoc('Edit', 1, [
        cardDoc('c1', 1, 100, 200, 'One', { w: 200, h: 105 }),
        ...cardsOf(three).slice(1),
      ]),
    );
    await tb.waitForSaved();
    await resizeCard(tb, 'c1', 600, 0);
    expect(await cardSize(tb, 'c1')).toEqual({ w: 720, h: 105 });
    await tb.expectSaved(
      BOARD,
      boardDoc('Edit', 1, [
        cardDoc('c1', 1, 100, 200, 'One', { w: 720, h: 105 }),
        ...cardsOf(three).slice(1),
      ]),
    );
  });
});

test.describe('delete', () => {
  const linked = boardDoc(
    'Edit',
    1,
    [cardDoc('c1', 1, 100, 200, 'One'), cardDoc('c2', 2, 500, 200, 'Two')],
    {
      links: [linkDoc('l1', 'c1', 'c2', 'forward', { as: 'right', bs: 'left' })],
      frames: [frameDoc('f1', 'F', 480, 180, 304, 145, ['c2'])],
    },
  );

  test('the delete button removes the card, its links and its frame membership', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, linked);
    await tb.card('c2').hover();
    await tb.card('c2').locator('.card-del').click();
    await expect(tb.card('c2')).toHaveCount(0);
    await expect(page.locator('#links-back .link-hit')).toHaveCount(0);
    // The emptied frame keeps its last geometry.
    await expect(frameEl(tb, 'f1')).toBeVisible();
    await tb.expectSaved(
      BOARD,
      boardDoc('Edit', 1, [cardDoc('c1', 1, 100, 200, 'One')], {
        seq: 2,
        frames: [frameDoc('f1', 'F', 480, 180, 304, 145, [])],
      }),
    );
  });

  test('Delete or Backspace deletes the selected card', async ({ tb, page }) => {
    await bootBoard(tb, three);
    await tb.selectCard('c1');
    await page.keyboard.press('Delete');
    await expect(tb.card('c1')).toHaveCount(0);
    await tb.selectCard('c3');
    await page.keyboard.press('Backspace');
    await expect(tb.card('c3')).toHaveCount(0);
    await tb.expectSaved(BOARD, boardDoc('Edit', 1, [cardOf(three, 1)], { seq: 3 }));
  });
});

test.describe('selection', () => {
  test('Shift-click adds and removes cards; one left collapses to a single selection', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, three);
    await tb.selectCard('c1');
    await shiftClickCard(tb, 'c2');
    await expect(tb.card('c1')).toHaveClass(/\bmulti\b/);
    await expect(tb.card('c2')).toHaveClass(/\bmulti\b/);
    await expect(page.locator('#cards .card.selected')).toHaveCount(0);
    await shiftClickCard(tb, 'c3');
    await expect(page.locator('#cards .card.multi')).toHaveCount(3);
    await shiftClickCard(tb, 'c1');
    await expect(page.locator('#cards .card.multi')).toHaveCount(2);
    await shiftClickCard(tb, 'c2');
    await expect(page.locator('#cards .card.multi')).toHaveCount(0);
    await expect(tb.card('c3')).toHaveClass(/\bselected\b/);
    await page.keyboard.press('Escape');
    await expect(page.locator('#cards .card.selected')).toHaveCount(0);
  });

  test('a Shift-drag marquee selects the cards it touches; Delete deletes them', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, three);
    await marquee(tb, { x: 60, y: 160 }, { x: 520, y: 260 });
    await expect(page.locator('#marquee')).toBeHidden();
    await expect(tb.card('c1')).toHaveClass(/\bmulti\b/);
    await expect(tb.card('c2')).toHaveClass(/\bmulti\b/);
    await expect(tb.card('c3')).not.toHaveClass(/\bmulti\b/);
    await page.keyboard.press('Delete');
    await expect(tb.cards).toHaveCount(1);
    await tb.expectSaved(BOARD, boardDoc('Edit', 1, [cardOf(three, 2)], { seq: 3 }));
  });

  // The marquee is rebuilt on every move from the selection captured when it
  // started, so pulling it back drops the cards it no longer touches.
  for (const withBase of [false, true]) {
    test(`pulling a marquee back deselects the cards it left${withBase ? '; the starting selection stays' : ''}`, async ({
      tb,
      page,
    }) => {
      await bootBoard(tb, three);
      if (withBase) await tb.selectCard('c3');
      const multi = page.locator('#cards .card.multi');
      const m = page.mouse;
      await m.move(800, 160);
      await page.keyboard.down('Shift');
      await m.down();
      await m.move(300, 260, { steps: 6 }); // touches c2 and c1
      await expect(page.locator('#marquee')).toBeVisible();
      await expect(tb.card('c1')).toHaveClass(/\bmulti\b/);
      await expect(tb.card('c2')).toHaveClass(/\bmulti\b/);
      await expect(multi).toHaveCount(withBase ? 3 : 2);
      await m.move(450, 260, { steps: 6 }); // pulled back: c2 only
      await expect(tb.card('c1')).not.toHaveClass(/\bmulti\b/);
      await expect(tb.card('c2')).toHaveClass(/\bmulti\b/);
      await m.up();
      await page.keyboard.up('Shift');
      await expect(page.locator('#marquee')).toBeHidden();
      await expect(tb.card('c1')).not.toHaveClass(/\bmulti\b/);
      if (withBase) {
        await expect(tb.card('c2')).toHaveClass(/\bmulti\b/);
        await expect(tb.card('c3')).toHaveClass(/\bmulti\b/);
        await expect(multi).toHaveCount(2);
        await expect(page.locator('#cards .card.selected')).toHaveCount(0);
      } else {
        // One card left collapses to a plain selection.
        await expect(tb.card('c2')).toHaveClass(/\bselected\b/);
        await expect(multi).toHaveCount(0);
      }
      await expect(tb.card('c3')).not.toHaveClass(/\bselected\b/);
      await tb.waitForSaved();
      expect(await tb.fake.writes()).toEqual([]); // selection is never saved
    });
  }

  test('a marquee over one card selects just that card', async ({ tb, page }) => {
    await bootBoard(tb, three);
    await marquee(tb, { x: 60, y: 420 }, { x: 150, y: 480 });
    await expect(tb.card('c3')).toHaveClass(/\bselected\b/);
    await expect(page.locator('#cards .card.multi')).toHaveCount(0);
  });

  test('Ctrl+A selects every card; a click on the canvas clears it', async ({ tb, page }) => {
    await bootBoard(tb, three);
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.locator('#cards .card.multi')).toHaveCount(3);
    await clickCanvas(tb, { x: 900, y: 600 });
    await expect(page.locator('#cards .card.multi')).toHaveCount(0);
    await expect(page.locator('#cards .card.selected')).toHaveCount(0);
  });

  test('Ctrl+Alt+A also selects every card (v1 quirk: no altKey test)', async ({ tb, page }) => {
    await bootBoard(tb, three);
    await page.keyboard.press('ControlOrMeta+Alt+a');
    await expect(page.locator('#cards .card.multi')).toHaveCount(3);
    for (const id of ['c1', 'c2', 'c3']) await expect(tb.card(id)).toHaveClass(/\bmulti\b/);
    await tb.waitForSaved();
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('group drag moves every selected card; a click without moving collapses', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, three);
    await marquee(tb, { x: 60, y: 160 }, { x: 520, y: 260 });
    await tb.dragCard('c1', 30, 40);
    const moved = boardDoc('Edit', 1, [
      cardDoc('c1', 1, 130, 240, 'One'),
      cardDoc('c2', 2, 530, 240, 'Two'),
      cardOf(three, 2),
    ]);
    await tb.expectSaved(BOARD, moved);
    await expect(page.locator('#cards .card.multi')).toHaveCount(2);
    await tb.selectCard('c2');
    await expect(page.locator('#cards .card.multi')).toHaveCount(0);
    await expect(tb.card('c2')).toHaveClass(/\bselected\b/);
    await tb.waitForSaved();
    expect((await tb.fake.writes()).length).toBe(1);
  });

  test('a single card drags alone', async ({ tb }) => {
    await bootBoard(tb, three);
    await tb.dragCard('c3', -40, 25);
    await tb.expectSaved(
      BOARD,
      boardDoc('Edit', 1, [...cardsOf(three).slice(0, 2), cardDoc('c3', 3, 60, 475, 'Three')]),
    );
  });
});

test('z-order: the card last pressed comes to the front', async ({ tb }) => {
  await bootBoard(tb, three);
  const z = (id: string) => tb.card(id).evaluate((el) => (el as HTMLElement).style.zIndex);
  expect([await z('c1'), await z('c2'), await z('c3')]).toEqual(['', '', '']);
  await tb.selectCard('c1');
  await tb.selectCard('c2');
  await tb.selectCard('c1');
  expect([await z('c1'), await z('c2'), await z('c3')]).toEqual(['4', '3', '']);

  // Drag c3 over c2: it is drawn on top. Pressing c2 brings c2 back up.
  await tb.dragCard('c3', 400, -230);
  await tb.expectSaved(
    BOARD,
    boardDoc('Edit', 1, [...cardsOf(three).slice(0, 2), cardDoc('c3', 3, 500, 220, 'Three')]),
  );
  expect(await z('c3')).toBe('5');
  const front = () =>
    tb.page.evaluate(
      () =>
        (document.elementFromPoint(700, 280)?.closest('.card') as HTMLElement | null)?.dataset.id,
    );
  expect(await front()).toBe('c3');
  // Press c2's still-visible top-left corner (its grip lies under c3's top
  // edge dot, which would start a connection instead).
  await tb.page.mouse.click(506, 205);
  await expect(tb.card('c2')).toHaveClass(/\bselected\b/);
  expect(await z('c2')).toBe('6');
  expect(await front()).toBe('c2');
});

test('local mode: edits are saved to localStorage the same way', async ({ tb, page }) => {
  await bootBoard(tb, three, { mode: 'local' });
  await tb.card('c2').locator('.check').click();
  await tb.dragCard('c3', 20, -10);
  const edited = boardDoc('Edit', 1, [
    cardOf(three, 0),
    cardDoc('c2', 2, 500, 200, 'Two', { done: true }),
    cardDoc('c3', 3, 120, 440, 'Three'),
  ]);
  await tb.expectSaved(BOARD, edited);
  await expect(tb.status).toHaveText(tb.savedText);
  expect(await tb.localItem(KEYS.boards)).toBe(JSON.stringify({ boards: { [BOARD]: edited } }));
  await expect(page.locator('#undo')).toBeEnabled();
});

// ---------------------------------------------------------------- helpers

type Doc = ReturnType<typeof boardDoc>;
function cardsOf(doc: Doc): ReturnType<typeof cardDoc>[] {
  return doc.cards as unknown as ReturnType<typeof cardDoc>[];
}
function cardOf(doc: Doc, i: number): ReturnType<typeof cardDoc> {
  const c = cardsOf(doc)[i];
  if (!c) throw new Error('no card ' + i);
  return c;
}

// The canvas's background pointerdown blurs the focused field before it
// deselects (v1: `document.activeElement.blur()`). A touch pointerdown has no
// compatibility mousedown to move focus, so there only that explicit blur
// does. The blur handler sees the card still selected: blur comes first.
test.describe('blur before deselect', () => {
  const edited = boardDoc('Edit', 1, [
    cardDoc('c1', 1, 100, 200, 'One!'),
    cardDoc('c2', 2, 500, 200, 'Two'),
    cardDoc('c3', 3, 100, 450, 'Three'),
  ]);

  async function editTitle(tb: Tether) {
    await bootBoard(tb, three);
    await tb.typeTitle('c1', '!');
    await expect(tb.title('c1')).toBeFocused();
    await expect(tb.card('c1')).toHaveClass(/\bselected\b/);
    await tb.page.evaluate(() => {
      const w = window as unknown as { __blur: boolean[] };
      w.__blur = [];
      const t = document.getElementById('title-c1') as HTMLElement;
      t.addEventListener('blur', () =>
        w.__blur.push((t.closest('.card') as HTMLElement).classList.contains('selected')),
      );
    });
  }
  const blurSawSelected = (tb: Tether) =>
    tb.page.evaluate(() => (window as unknown as { __blur: boolean[] }).__blur);

  test('a mouse press on the background commits the title and blurs it first', async ({ tb }) => {
    await editTitle(tb);
    await clickCanvas(tb, { x: 900, y: 650 });
    await expect(tb.card('c1')).not.toHaveClass(/\bselected\b/);
    await expect(tb.title('c1')).not.toBeFocused();
    expect(await blurSawSelected(tb)).toEqual([true]);
    await tb.expectSaved(BOARD, edited);
  });

  test('a touch press on the background blurs the title too', async ({ tb, page }) => {
    await editTitle(tb);
    const finger = await touchDown(tb, { x: 900, y: 650 });
    // Before the finger is lifted no mouse event exists to take focus away.
    await expect(tb.card('c1')).not.toHaveClass(/\bselected\b/);
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    expect(await blurSawSelected(tb)).toEqual([true]);
    await finger.lift();
    await tb.expectSaved(BOARD, edited);
  });
});
