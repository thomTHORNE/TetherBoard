// Card status and frame status (docs/specs/status.md §4, §5, and §1's "old
// boards load unchanged"). A card is Focus, Active, Done or Dropped; a frame
// is the same. Cards: `status` ('focus' | 'dropped') sits right after `done`;
// Done stays `done: true`. Frames: `status` is the last key. A Dropped frame
// only changes how its cards look (`in-dropped`), never their own status.
//
// Boards are seeded with the view at the origin: card coordinates are client
// coordinates. Cards are 264 × 105 px.
import { boardDoc, cardDoc, expect, test, type CardDoc, type JsonObject } from './fixtures';
import { frameDoc, linkDoc, typeTag } from './helpers/docs';
import { BOARD, bootBoard, frameEl, shiftClickCard } from './helpers/editing';
import { toastText } from './helpers/media';

const MIN_KEY = 'tether-min-v1-' + BOARD;
type Tb = Parameters<typeof frameEl>[0];

/** A card as the app saves it with a status: `status` right after `done`. */
function withStatus(c: CardDoc, status: 'focus' | 'dropped'): JsonObject {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(c)) {
    out[k] = v as never;
    if (k === 'done') out.status = status;
  }
  return out;
}

const c1 = cardDoc('c1', 1, 100, 100, 'One');
const c2 = cardDoc('c2', 2, 450, 100, 'Two');
const c3 = cardDoc('c3', 3, 800, 100, 'Three');
const plain = boardDoc('Status', 1, [c1, c2, c3]);

const menu = (tb: Tb) => tb.page.locator('#status-menu');
const num = (tb: Tb, id: string) => tb.card(id).locator('.card-num');
const undoBtn = (tb: Tb) => tb.page.locator('#undo');

async function pick(tb: Tb, id: string, item: string): Promise<void> {
  await num(tb, id).click();
  await menu(tb).getByRole('menuitemradio', { name: item }).click();
}

async function frameMenu(tb: Tb, id: string): Promise<void> {
  await frameEl(tb, id).locator('.frame-title').hover();
  await frameEl(tb, id).locator('.frame-more').click();
}

test.describe('card status menu', () => {
  test('the number opens the status menu with the current status checked', async ({ tb }) => {
    await bootBoard(tb, plain);
    await num(tb, 'c1').click();
    await expect(menu(tb)).toBeVisible();
    await expect(menu(tb)).toHaveAttribute('role', 'menu');
    await expect(menu(tb).getByRole('menuitem', { name: 'Copy reference' })).toBeVisible();
    await expect(menu(tb).getByRole('menuitemradio')).toHaveText([
      /Focus/,
      /Active/,
      /Done/,
      /Dropped/,
    ]);
    await expect(menu(tb).getByRole('menuitemradio', { name: 'Active' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(menu(tb).getByRole('menuitemradio', { name: 'Focus' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    // Opening a menu writes nothing.
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('Copy reference still copies the number', async ({ tb }) => {
    await bootBoard(tb, plain);
    await num(tb, 'c2').click();
    await menu(tb).getByRole('menuitem', { name: 'Copy reference' }).click();
    await expect(toastText(tb)).toHaveText('Copied #2');
    await expect(menu(tb)).toBeHidden();
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('Focus saves status right after done and shows the state; Dropped replaces it', async ({
    tb,
  }) => {
    await bootBoard(tb, plain);
    await pick(tb, 'c1', 'Focus');
    await expect(menu(tb)).toBeHidden();
    await expect(tb.card('c1')).toHaveClass(/\bst-focus\b/);
    await expect(tb.card('c1').locator('.card-state')).toHaveText('Focus');
    await tb.expectSaved(BOARD, boardDoc('Status', 1, [withStatus(c1, 'focus') as never, c2, c3]));

    await tb.waitForSaved();
    await pick(tb, 'c1', 'Dropped');
    await expect(tb.card('c1')).toHaveClass(/\bst-dropped\b/);
    await expect(tb.card('c1')).not.toHaveClass(/\bst-focus\b/);
    await expect(tb.card('c1').locator('.card-state')).toHaveText('Dropped');
    await tb.expectSaved(
      BOARD,
      boardDoc('Status', 1, [withStatus(c1, 'dropped') as never, c2, c3]),
    );
  });

  test('Done sets done and removes status; Active clears both', async ({ tb }) => {
    const focused = boardDoc('Status', 1, [withStatus(c1, 'focus') as never, c2, c3]);
    await bootBoard(tb, focused);
    await expect(tb.card('c1')).toHaveClass(/\bst-focus\b/);
    await num(tb, 'c1').click();
    await expect(menu(tb).getByRole('menuitemradio', { name: 'Focus' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await menu(tb).getByRole('menuitemradio', { name: 'Done' }).click();
    await expect(tb.card('c1')).toHaveClass(/\bdone\b/);
    await expect(tb.card('c1')).not.toHaveClass(/\bst-focus\b/);
    await tb.expectSaved(
      BOARD,
      boardDoc('Status', 1, [cardDoc('c1', 1, 100, 100, 'One', { done: true }), c2, c3]),
    );

    await tb.waitForSaved();
    await pick(tb, 'c1', 'Active');
    await expect(tb.card('c1')).not.toHaveClass(/\bdone\b/);
    await tb.expectSaved(BOARD, plain);
  });

  test('a menu pick is one undo step', async ({ tb }) => {
    await bootBoard(tb, plain);
    await pick(tb, 'c1', 'Dropped');
    await expect(tb.card('c1')).toHaveClass(/\bst-dropped\b/);
    await tb.act(undoBtn(tb));
    await expect(tb.card('c1')).not.toHaveClass(/\bst-dropped\b/);
    await expect(undoBtn(tb)).toBeDisabled();
    await tb.expectSaved(BOARD, plain);
  });

  test('ticking the checkbox on a Focus card sets Done and removes status', async ({ tb }) => {
    await bootBoard(tb, boardDoc('Status', 1, [withStatus(c1, 'focus') as never, c2, c3]));
    await tb.card('c1').locator('.check').click();
    await expect(tb.card('c1')).toHaveClass(/\bdone\b/);
    await expect(tb.card('c1')).not.toHaveClass(/\bst-focus\b/);
    await tb.expectSaved(
      BOARD,
      boardDoc('Status', 1, [cardDoc('c1', 1, 100, 100, 'One', { done: true }), c2, c3]),
    );
  });
});

test.describe('keys 1 to 4', () => {
  test('on a selected card they set Focus, Active, Done, Dropped', async ({ tb, page }) => {
    await bootBoard(tb, plain);
    await tb.selectCard('c1');
    await page.keyboard.press('1');
    await expect(tb.card('c1')).toHaveClass(/\bst-focus\b/);
    await tb.expectSaved(BOARD, boardDoc('Status', 1, [withStatus(c1, 'focus') as never, c2, c3]));
    await page.keyboard.press('3');
    await expect(tb.card('c1')).toHaveClass(/\bdone\b/);
    await expect(tb.card('c1')).not.toHaveClass(/\bst-focus\b/);
    await page.keyboard.press('4');
    await expect(tb.card('c1')).toHaveClass(/\bst-dropped\b/);
    await expect(tb.card('c1')).not.toHaveClass(/\bdone\b/);
    await page.keyboard.press('2');
    await expect(tb.card('c1')).not.toHaveClass(/\b(st-dropped|st-focus|done)\b/);
    await tb.expectSaved(BOARD, plain);
  });

  test('on several selected cards they apply to all as one undo step', async ({ tb, page }) => {
    await bootBoard(tb, plain);
    await tb.selectCard('c1');
    await shiftClickCard(tb, 'c2');
    await expect(page.locator('#cards .card.multi')).toHaveCount(2);
    await page.keyboard.press('4');
    await expect(tb.card('c1')).toHaveClass(/\bst-dropped\b/);
    await expect(tb.card('c2')).toHaveClass(/\bst-dropped\b/);
    await expect(tb.card('c3')).not.toHaveClass(/\bst-dropped\b/);
    await tb.expectSaved(
      BOARD,
      boardDoc('Status', 1, [
        withStatus(c1, 'dropped') as never,
        withStatus(c2, 'dropped') as never,
        c3,
      ]),
    );
    await page.keyboard.press('ControlOrMeta+z');
    await expect(tb.card('c1')).not.toHaveClass(/\bst-dropped\b/);
    await expect(tb.card('c2')).not.toHaveClass(/\bst-dropped\b/);
    await tb.expectSaved(BOARD, plain);
  });

  test('a key pressed while the status menu is open sets the status and closes the menu', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, plain);
    await tb.selectCard('c1');
    await num(tb, 'c1').click();
    await expect(menu(tb)).toBeVisible();
    await page.keyboard.press('3');
    await expect(tb.card('c1')).toHaveClass(/\bdone\b/);
    await expect(menu(tb)).toBeHidden();
  });

  test('setting the status a card already has changes nothing', async ({ tb, page }) => {
    await bootBoard(tb, plain);
    await tb.selectCard('c1');
    await page.keyboard.press('2');
    await expect(undoBtn(tb)).toBeDisabled();
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('typing a digit in a title types it and sets no status', async ({ tb }) => {
    await bootBoard(tb, plain);
    await tb.typeTitle('c1', '1');
    await expect(tb.title('c1')).toHaveValue('One1');
    await expect(tb.card('c1')).not.toHaveClass(/\bst-focus\b/);
    await tb.expectSaved(
      BOARD,
      boardDoc('Status', 1, [cardDoc('c1', 1, 100, 100, 'One1'), c2, c3]),
    );
  });
});

test('links touching a dropped card, own or by its frame, are faded', async ({ tb }) => {
  const d3 = withStatus(c3, 'dropped') as never;
  const fr = frameDoc('f1', 'Frame', 430, 80, 304, 145, ['c2']);
  const links = [
    linkDoc('l1', 'c1', 'c3'), // c3 dropped itself
    linkDoc('l2', 'c1', 'c2'), // c2 in a dropped frame
    linkDoc('l3', 'c2', 'c1'),
  ];
  // l4 touches only active cards, to compare.
  const c4 = cardDoc('c4', 4, 100, 400, 'Four');
  const c5 = cardDoc('c5', 5, 450, 400, 'Five');
  const board = boardDoc('Faded', 1, [c1, c2, d3, c4, c5], {
    frames: [{ ...fr, status: 'dropped' }],
    links: [...links, linkDoc('l4', 'c4', 'c5')],
  });
  await bootBoard(tb, board);
  const back = (id: string) =>
    tb.page.locator(`#links-back g.lb:has(> .link-hit[data-link="${id}"])`);
  for (const id of ['l1', 'l2', 'l3']) {
    await expect(back(id), id).toHaveClass(/\bfaded\b/);
  }
  await expect(back('l4')).not.toHaveClass(/\bfaded\b/);
  // Front groups follow link order.
  const front = tb.page.locator('#links-front g.lf');
  await expect(front.nth(0)).toHaveClass(/\bfaded\b/);
  await expect(front.nth(1)).toHaveClass(/\bfaded\b/);
  await expect(front.nth(3)).not.toHaveClass(/\bfaded\b/);
  await expect(tb.page.locator('.link-label[data-link="l1"]')).toHaveClass(/\bfaded\b/);
});

test.describe('filter by status', () => {
  const fr = { ...frameDoc('f1', 'Frame', 430, 80, 304, 145, ['c2']), status: 'dropped' };
  const board = boardDoc(
    'Filter',
    1,
    [withStatus(c1, 'focus') as never, c2, withStatus(c3, 'dropped') as never],
    { frames: [fr] },
  );
  const input = (tb: Tb) => tb.page.locator('#filter-input');
  const matching = (tb: Tb) =>
    tb.page
      .locator('#cards .card.match')
      .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id));

  test('is:fo offers Focus; choosing it matches only own-status cards', async ({ tb }) => {
    await bootBoard(tb, board);
    await input(tb).click();
    await tb.page.keyboard.type('is:fo');
    const opt = tb.page.locator('#filter-menu .filter-opt[data-key="is:focus"]');
    await expect(opt).toBeVisible();
    await expect(opt).toContainText('Focus');
    await opt.click();
    await expect(tb.page.locator('#filter-chips .tag-label')).toHaveText(['Focus']);
    await expect(tb.page.locator('#filter-chips .tag').first()).toHaveAttribute(
      'title',
      'Status: Focus',
    );
    expect(await matching(tb)).toEqual(['c1']);
  });

  test('is:dropped does not match a card that is only in a dropped frame', async ({ tb }) => {
    await bootBoard(tb, board);
    await input(tb).click();
    await tb.page.keyboard.type('dropped');
    await tb.page.locator('#filter-menu .filter-opt[data-key="is:dropped"]').click();
    await expect(tb.page.locator('#filter-chips .tag-label')).toHaveText(['Dropped']);
    expect(await matching(tb)).toEqual(['c3']);
    await expect(tb.card('c2')).toHaveClass(/\bin-dropped\b/);
  });
});

test.describe('frame status', () => {
  const fr = frameDoc('f1', 'Group', 80, 80, 654, 145, ['c1', 'c2']);
  const board = boardDoc('Frames', 1, [c1, c2, c3], { frames: [fr] });

  test('the frame menu has a Status group; Dropped saves last and dims the cards', async ({
    tb,
  }) => {
    await bootBoard(tb, board);
    await frameMenu(tb, 'f1');
    const fm = tb.page.locator('#frame-menu');
    await expect(fm.getByRole('menuitemradio')).toHaveText(['Focus', 'Active', 'Done', 'Dropped']);
    await expect(fm.getByRole('menuitemradio', { name: 'Active' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await expect(frameEl(tb, 'f1').locator('.frame-badge')).toBeHidden();
    await fm.getByRole('menuitemradio', { name: 'Dropped' }).click();

    await expect(frameEl(tb, 'f1')).toHaveClass(/\bst-dropped\b/);
    await expect(frameEl(tb, 'f1').locator('.frame-badge')).toHaveText('Dropped');
    await expect(tb.card('c1')).toHaveClass(/\bin-dropped\b/);
    await expect(tb.card('c2')).toHaveClass(/\bin-dropped\b/);
    await expect(tb.card('c3')).not.toHaveClass(/\bin-dropped\b/);
    // The cards' own status is untouched.
    await expect(tb.card('c1')).not.toHaveClass(/\bst-dropped\b/);
    await expect(tb.card('c1').locator('.card-state')).toBeHidden();
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, c2, c3], { frames: [{ ...fr, status: 'dropped' }] }),
    );

    await tb.waitForSaved();
    await tb.page.keyboard.press('ControlOrMeta+z');
    await expect(frameEl(tb, 'f1')).not.toHaveClass(/\bst-dropped\b/);
    await expect(tb.card('c1')).not.toHaveClass(/\bin-dropped\b/);
    await tb.expectSaved(BOARD, board);
  });

  test('Focus and Done frames carry their class and badge', async ({ tb }) => {
    await bootBoard(tb, board);
    await frameMenu(tb, 'f1');
    await tb.page.locator('#frame-menu').getByRole('menuitemradio', { name: 'Focus' }).click();
    await expect(frameEl(tb, 'f1')).toHaveClass(/\bst-focus\b/);
    await expect(frameEl(tb, 'f1').locator('.frame-badge')).toHaveText('● Focus');
    await tb.waitForSaved();
    await frameMenu(tb, 'f1');
    await tb.page.locator('#frame-menu').getByRole('menuitemradio', { name: 'Done' }).click();
    await expect(frameEl(tb, 'f1')).toHaveClass(/\bst-done\b/);
    await expect(frameEl(tb, 'f1')).not.toHaveClass(/\bst-focus\b/);
    await expect(frameEl(tb, 'f1').locator('.frame-badge')).toHaveText('✓ Done');
    await tb.expectSaved(
      BOARD,
      boardDoc('Frames', 1, [c1, c2, c3], { frames: [{ ...fr, status: 'done' }] }),
    );
    // Done changes the frame, not its cards.
    await expect(tb.card('c1')).not.toHaveClass(/\bdone\b/);
  });

  test('a Done or Dropped frame minimizes to a chip; the toggle makes it a summary and is remembered', async ({
    tb,
  }) => {
    const done = boardDoc('Frames', 1, [c1, c2, c3], { frames: [{ ...fr, status: 'done' }] });
    await bootBoard(tb, done);
    const tile = frameEl(tb, 'f1');
    await tile.locator('.frame-title').hover();
    await tile.locator('.frame-min').click();
    await expect(tile).toHaveClass(/\bmin\b/);
    await expect(tile).toHaveClass(/\bchip\b/);
    await expect(tile.locator('.tile-count')).toHaveText('✓ all done');
    expect(JSON.parse((await tb.localItem(MIN_KEY)) ?? 'null')).toEqual({
      min: ['f1'],
      chip: [],
    });

    await tile.locator('.frame-style').click();
    await expect(tile).not.toHaveClass(/\bchip\b/);
    await expect(tile.locator('.tile-count')).toHaveText('2 cards');
    await expect(tile.locator('.frame-badge')).toHaveText('✓ Done');
    expect(JSON.parse((await tb.localItem(MIN_KEY)) ?? 'null')).toEqual({
      min: ['f1'],
      chip: [],
      sum: ['f1'],
    });

    // The choice survives a reload.
    await tb.reload();
    await expect(tile).toHaveClass(/\bmin\b/);
    await expect(tile).not.toHaveClass(/\bchip\b/);
  });

  test('a Dropped frame minimizes to a chip that reads "dropped"', async ({ tb }) => {
    await bootBoard(
      tb,
      boardDoc('Frames', 1, [c1, c2, c3], { frames: [{ ...fr, status: 'dropped' }] }),
    );
    const tile = frameEl(tb, 'f1');
    await tile.locator('.frame-title').hover();
    await tile.locator('.frame-min').click();
    await expect(tile).toHaveClass(/\bchip\b/);
    await expect(tile.locator('.tile-count')).toHaveText('dropped');
  });

  test('an Active frame still minimizes to a summary', async ({ tb }) => {
    await bootBoard(tb, board);
    const tile = frameEl(tb, 'f1');
    await tile.locator('.frame-title').hover();
    await tile.locator('.frame-min').click();
    await expect(tile).toHaveClass(/\bmin\b/);
    await expect(tile).not.toHaveClass(/\bchip\b/);
    await expect(tile.locator('.tile-count')).toHaveText('2 cards');
  });
});

test.describe('view-only board', () => {
  test('the number copies directly, keys 1 to 4 do nothing, the frame menu has no Status', async ({
    tb,
    page,
  }) => {
    const fr = frameDoc('f1', 'Group', 80, 80, 654, 145, ['c1', 'c2']);
    await bootBoard(tb, boardDoc('RO', 1, [c1, c2, c3], { frames: [fr] }));
    await tb.fake.revoke();
    await tb.expectViewOnly();

    await num(tb, 'c3').click();
    await expect(toastText(tb)).toHaveText('Copied #3');
    await expect(menu(tb)).toBeHidden();

    await tb.selectCard('c3');
    await page.keyboard.press('1');
    await page.keyboard.press('4');
    await expect(tb.card('c3')).not.toHaveClass(/\b(st-focus|st-dropped)\b/);

    await frameMenu(tb, 'f1');
    await expect(page.locator('#frame-menu')).toBeVisible();
    await expect(page.locator('#frame-menu').getByRole('menuitemradio')).toHaveCount(0);
    await expect(
      page.locator('#frame-menu').getByRole('menuitem', { name: 'Delete frame' }),
    ).toHaveCount(0);
    expect(await tb.fake.writes()).toEqual([]);
  });
});

test('an old board without any status loads, and an unrelated edit saves no status keys', async ({
  tb,
}) => {
  const fr = frameDoc('f1', 'Group', 80, 80, 654, 145, ['c1', 'c2']);
  const old = boardDoc('Old', 1, [c1, c2, c3], { frames: [fr] });
  await bootBoard(tb, old);
  for (const id of ['c1', 'c2', 'c3']) {
    await expect(tb.card(id)).not.toHaveClass(/\b(st-focus|st-dropped|in-dropped)\b/);
    await expect(tb.card(id).locator('.card-state')).toBeHidden();
  }
  await expect(frameEl(tb, 'f1')).not.toHaveClass(/\bst-(focus|done|dropped)\b/);
  await expect(frameEl(tb, 'f1').locator('.frame-badge')).toBeHidden();

  await tb.typeTitle('c3', '!');
  await tb.expectSaved(
    BOARD,
    boardDoc('Old', 1, [c1, c2, cardDoc('c3', 3, 800, 100, 'Three!')], { frames: [fr] }),
  );
  const saved = JSON.stringify((await tb.savedBoards())[BOARD]);
  expect(saved).not.toContain('"status"');
});

// Row 11C: the card status looks and the status menu as on the approved
// Status mockup (docs/workflow-map.md, audit 7C).
test.describe('card status design (row 11C)', () => {
  const typedBoard = boardDoc('Status', 1, [
    withStatus(
      cardDoc('c1', 3, 100, 100, 'One', { tags: [typeTag('k1', 'Risk')] }),
      'focus',
    ) as never,
    withStatus(
      cardDoc('c2', 5, 450, 100, 'Two', { tags: [typeTag('k2', 'Open question')] }),
      'dropped',
    ) as never,
    c3,
  ]);
  /** The text the state label adds around itself: before and after. */
  const marks = (tb: Tb, id: string) =>
    tb
      .card(id)
      .locator('.card-state')
      .evaluate((el) => ['::before', '::after'].map((p) => getComputedStyle(el, p).content));

  test('Focus reads "● Focus · #3" in semibold accent, with a 5 px halo', async ({ tb }) => {
    await bootBoard(tb, typedBoard);
    await expect(tb.card('c1').locator('.card-meta')).toHaveText('Focus#3');
    expect(await marks(tb, 'c1')).toEqual(['"● "', '" ·"']);
    // Polled: the number's colour and the card's entry animation run for a moment.
    const look = () =>
      tb.card('c1').evaluate((el) => {
        const n = getComputedStyle(el.querySelector('.card-num') as Element);
        return { color: n.color, weight: n.fontWeight, shadow: getComputedStyle(el).boxShadow };
      });
    await expect.poll(async () => (await look()).color).toBe('rgb(31, 115, 199)');
    expect((await look()).weight).toBe('600');
    await expect
      .poll(async () => (await look()).shadow)
      .toContain('rgb(229, 242, 252) 0px 0px 0px 5px');
  });

  test('Dropped reads "Dropped · #5", its type label is grey and it has no type colour', async ({
    tb,
  }) => {
    await bootBoard(tb, typedBoard);
    const card = tb.card('c2');
    await expect(card.locator('.card-meta')).toHaveText('Dropped#5');
    expect(await marks(tb, 'c2')).toEqual(['none', '" ·"']);
    await expect.poll(() => card.evaluate((el) => getComputedStyle(el).opacity)).toBe('0.7');
    const look = await card.evaluate((el) => ({
      type: getComputedStyle(el.querySelector('.type-tag') as Element).color,
      edge: getComputedStyle(el, '::after').display,
      dash: getComputedStyle(el.querySelector('.title') as Element).textDecorationStyle,
    }));
    expect(look.type).toBe('rgb(125, 122, 117)');
    expect(look.edge).toBe('none');
    expect(look.dash).toBe('dashed');
  });

  test('the menu: "Copy reference #3", Duplicate, a separator, status icons, plain digits, the checked row tinted', async ({
    tb,
  }) => {
    await bootBoard(tb, typedBoard);
    await num(tb, 'c1').click();
    await expect(menu(tb).getByRole('menuitem')).toHaveText(['Copy reference #3', /^Duplicate/]);
    await expect(menu(tb).locator('.menu-sep')).toHaveCount(1);
    await expect(menu(tb).locator('kbd')).toHaveCount(0);
    await expect(menu(tb).locator('.kb')).toHaveText(['D', '1', '2', '3', '4']);
    await expect(menu(tb).locator('.st-ico')).toHaveCount(4);
    const checked = menu(tb).getByRole('menuitemradio', { name: 'Focus' });
    await expect(checked).toHaveAttribute('aria-checked', 'true');
    const look = await checked.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, color: cs.color, weight: cs.fontWeight };
    });
    expect(look).toEqual({ bg: 'rgb(229, 242, 252)', color: 'rgb(31, 115, 199)', weight: '600' });
  });
});
