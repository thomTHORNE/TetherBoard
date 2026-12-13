// Tags: type tags (fixed colours, one per card), custom tags with colours,
// editing a label, removing, the blank-tag cleanup, and how clean() treats
// seeded type-like tags (v1-map §2.12, §6.1; modules.md §5.10; bugs.md bugs 6, 7).
// Also checks that the shared document builders (helpers/docs.ts) are fixed
// points of clean().
import { test as base } from '@playwright/test';
import { bodyOf } from '../../src/schema/body';
import { PALETTE as APP_PALETTE } from '../../src/schema/constants';
import { typeOf } from '../../src/schema/tags';
import { boardDoc, cardDoc, expect, STATUS, test, type Tether } from './fixtures';
import { customTag, frameDoc, linkDoc, PALETTE, TYPE_COLORS, typeTag } from './helpers/docs';
import { addTag, BOARD, bootBoard, clickCanvas, tagChip } from './helpers/editing';

base('docs builders are fixed points of clean() and bodyOf()', () => {
  const doc = boardDoc(
    'Board',
    5,
    [
      cardDoc('a', 1, 0, 0, 'A', {
        tags: [
          typeTag('t1', 'Open question'),
          customTag('t2', 'x', '#ABCDEF'),
          customTag('t3', ''),
        ],
      }),
      cardDoc('b', 2, 300, 0, 'B', { tags: [customTag('t4', 'Risk', PALETTE[3])] }),
      cardDoc('c', 3, 0, 300, 'C', {
        image: { asset: 'asset-1', w: 10, h: 10 },
        marks: [{ id: 'p1', n: 1, x: 0.5, y: 0.5, note: '' }],
      }),
    ],
    {
      frames: [frameDoc('f1', 'F', 1, 2, 320, 180, ['a']), frameDoc('f2', '', 0, 0, 160, 100)],
      links: [
        linkDoc('l1', 'a', 'b'),
        linkDoc('l2', 'b', 'a', 'both', { as: 'top', bs: 'left', label: 'Yes' }),
        linkDoc('l3', 'a', 'c', 'none', { as: 'right', bs: 'bottom', label: 'p', bm: 'p1' }),
        linkDoc('l4', 'c', 'b', 'forward', { am: 'p1' }),
      ],
    },
  );
  expect(bodyOf(String(doc.name), doc.createdAt, doc)).toBe(JSON.stringify(doc));
  for (const [name, color] of Object.entries(TYPE_COLORS)) {
    expect(typeOf(name)).toEqual({ name, color });
  }
  expect([...APP_PALETTE]).toEqual([...PALETTE]);
});

const plain = cardDoc('t1', 1, 100, 200, 'Plain');
const k1 = typeTag('k1', 'Risk');
const k2 = customTag('k2', 'ux', '#387dc9');
const typed = (tags = [k1, k2]) => cardDoc('t2', 2, 500, 200, 'Typed', { tags });
const board = (t1 = plain, t2 = typed()) => boardDoc('Tags', 1, [t1, t2]);

const pop = (tb: Tether) => tb.page.locator('#tag-pop');
const seg = (tb: Tether, prop: 'type' | 'custom') =>
  tb.page.locator(`#tag-prop button[data-prop="${prop}"]`);

test.describe('type tags', () => {
  test('+ Tag on an untyped card opens the type list; pick a type', async ({ tb, page }) => {
    await bootBoard(tb, board());
    await addTag(tb, 't1');
    const id = tb.ids[0];
    await expect(seg(tb, 'type')).toHaveAttribute('aria-checked', 'true');
    await expect(seg(tb, 'custom')).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('#type-list')).toBeVisible();
    await expect(page.locator('#custom-fields')).toBeHidden();
    await expect(page.locator('#type-list button[aria-checked="true"]')).toHaveCount(0);
    await expect(tagChip(tb, 't1', id)).toHaveText('Untitled');

    await page.locator('#type-list button[data-type="Goal"]').click();
    await expect(pop(tb)).toBeHidden();
    const chip = tagChip(tb, 't1', id);
    await expect(chip).toHaveClass('tag type-tag');
    await expect(chip).toHaveText('Goal');
    await expect(chip).toHaveAttribute('title', 'Type: Goal');
    await expect(tb.card('t1').locator('.type-row .tag')).toHaveCount(1);
    await expect(tb.card('t1')).toHaveClass(/\btyped\b/);
    await tb.expectSaved(
      BOARD,
      board(cardDoc('t1', 1, 100, 200, 'Plain', { tags: [typeTag(id, 'Goal')] })),
    );
  });

  test('a Branch type tag marks the card with a dot and the branch style', async ({ tb, page }) => {
    await bootBoard(tb, board());
    await addTag(tb, 't1');
    await page.locator('#type-list button[data-type="Branch"]').click();
    await expect(tb.card('t1')).toHaveClass(/\bbranch\b/);
    await expect(tagChip(tb, 't1', tb.ids[0]).locator('.tag-dot')).toHaveCount(1);
    await tb.expectSaved(
      BOARD,
      board(cardDoc('t1', 1, 100, 200, 'Plain', { tags: [typeTag(tb.ids[0], 'Branch')] })),
    );
  });

  test('a card has one type: picking a type for another tag replaces it', async ({ tb, page }) => {
    await bootBoard(tb, board());
    await tagChip(tb, 't2', 'k2').click();
    await expect(seg(tb, 'custom')).toHaveAttribute('aria-checked', 'true');
    await seg(tb, 'type').click();
    await expect(page.locator('#type-list')).toBeVisible();
    await page.locator('#type-list button[data-type="Goal"]').click();
    await expect(tb.card('t2').locator('.tag')).toHaveCount(1);
    await tb.expectSaved(BOARD, board(plain, typed([typeTag('k2', 'Goal')])));
  });

  test('switching a type tag to Custom keeps its label and colour', async ({ tb, page }) => {
    await bootBoard(tb, board());
    await tagChip(tb, 't2', 'k1').click();
    await expect(page.locator('#type-list button[aria-checked="true"]')).toHaveAttribute(
      'data-type',
      'Risk',
    );
    await seg(tb, 'custom').click();
    await expect(page.locator('#tag-label')).toBeFocused();
    await expect(page.locator('#tag-label')).toHaveValue('Risk');
    await expect(tb.card('t2')).not.toHaveClass(/\btyped\b/);
    await page.keyboard.press('Enter');
    await expect(pop(tb)).toBeHidden();
    await tb.expectSaved(
      BOARD,
      board(plain, typed([customTag('k1', 'Risk', TYPE_COLORS.Risk), k2])),
    );
  });

  test('a seeded card keeps only its first type-like tag (bug #7)', async ({ tb }) => {
    // v1-quirk (bugs.md bug 7): clean() drops every type-like tag after
    // the first, whether it says prop 'type' or has no prop and a type name.
    const raw = {
      id: 't1',
      x: 100,
      y: 200,
      title: 'Plain',
      num: 1,
      tags: [
        { id: 'a', label: 'risk', color: '#000000' },
        { id: 'b', prop: 'type', label: 'Goal' },
        { id: 'c', label: 'Decision' },
        { id: 'd', prop: 'custom', label: 'Goal', color: '#50946e' },
        { id: 'e', prop: 'type', label: 'Nope', color: 'red' },
      ],
    };
    await bootBoard(tb, boardDoc('Tags', 1, [raw as never, typed()]));
    await expect(tb.card('t1').locator('.type-row .tag')).toHaveText(['Risk']);
    await expect(tb.card('t1').locator('.tags .tag')).toHaveText(['Goal', 'Nope']);
    await tb.typeTitle('t1', '!');
    await tb.expectSaved(
      BOARD,
      board(
        cardDoc('t1', 1, 100, 200, 'Plain!', {
          tags: [typeTag('a', 'Risk'), customTag('d', 'Goal', '#50946e'), customTag('e', 'Nope')],
        }),
      ),
    );
  });
});

test.describe('custom tags', () => {
  test('+ Tag on a typed card: a custom tag with the next palette colour', async ({ tb, page }) => {
    await bootBoard(tb, board());
    await addTag(tb, 't2');
    const id = tb.ids[0];
    await expect(seg(tb, 'custom')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('#custom-fields')).toBeVisible();
    await expect(page.locator('#type-list')).toBeHidden();
    const label = page.locator('#tag-label');
    await expect(label).toBeFocused();
    // Two tags already: PALETTE[2].
    await expect(page.locator(`#tag-swatches .swatch[data-color="${PALETTE[2]}"]`)).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.keyboard.type('Urgent');
    await expect(tagChip(tb, 't2', id)).toHaveText('Urgent');
    await page.locator(`#tag-swatches .swatch[data-color="${PALETTE[8]}"]`).click();
    await expect(page.locator('#tag-swatches .swatch[aria-checked="true"]')).toHaveAttribute(
      'data-color',
      PALETTE[8],
    );
    await expect(page.locator('#tag-color-custom')).toHaveValue(PALETTE[8]);
    await label.press('Enter');
    await expect(pop(tb)).toBeHidden();
    await expect(tagChip(tb, 't2', id)).toHaveAttribute('title', 'Custom: Urgent');
    await tb.expectSaved(BOARD, board(plain, typed([k1, k2, customTag(id, 'Urgent', PALETTE[8])])));
  });

  test('pick any colour with the colour input', async ({ tb, page }) => {
    await bootBoard(tb, board());
    await tagChip(tb, 't2', 'k2').click();
    await expect(page.locator('#tag-color-custom')).toHaveValue('#387dc9');
    await page.locator('#tag-color-custom').fill('#123456');
    await expect(page.locator('#tag-swatches .swatch[aria-checked="true"]')).toHaveCount(0);
    await page.locator('#tag-done').click();
    await tb.expectSaved(BOARD, board(plain, typed([k1, customTag('k2', 'ux', '#123456')])));
  });

  test('edit a label; Done closes', async ({ tb, page }) => {
    await bootBoard(tb, board());
    await tagChip(tb, 't2', 'k2').click();
    const label = page.locator('#tag-label');
    await expect(label).toHaveValue('ux');
    await expect(label).toBeFocused();
    await page.keyboard.type('design'); // the label is selected: typing replaces it
    await page.locator('#tag-done').click();
    await expect(pop(tb)).toBeHidden();
    await expect(tagChip(tb, 't2', 'k2')).toHaveText('design');
    await tb.expectSaved(BOARD, board(plain, typed([k1, customTag('k2', 'design', '#387dc9')])));
  });

  test('Remove tag', async ({ tb, page }) => {
    await bootBoard(tb, board());
    await tagChip(tb, 't2', 'k2').click();
    await page.locator('#tag-remove').click();
    await expect(pop(tb)).toBeHidden();
    await expect(tagChip(tb, 't2', 'k2')).toHaveCount(0);
    await tb.expectSaved(BOARD, board(plain, typed([k1])));
  });
});

test.describe('blank tags', () => {
  for (const how of ['Escape', 'Done', 'a click on the canvas'] as const) {
    test(`a new tag left blank is removed (${how}) and nothing is written`, async ({
      tb,
      page,
    }) => {
      await bootBoard(tb, board());
      await addTag(tb, 't2');
      await expect(tb.card('t2').locator('.tags .tag')).toHaveCount(2);
      if (how === 'Escape') await page.keyboard.press('Escape');
      else if (how === 'Done') await page.locator('#tag-done').click();
      else await clickCanvas(tb, { x: 900, y: 600 });
      await expect(pop(tb)).toBeHidden();
      await expect(tb.card('t2').locator('.tags .tag')).toHaveCount(1);
      await tb.waitForSaved();
      expect(await tb.fake.writes()).toEqual([]);
    });
  }

  test('a blank tag survives when another chip is clicked (bug #6)', async ({ tb, page }) => {
    await bootBoard(tb, board());
    await addTag(tb, 't2');
    const blank = tb.ids[0];
    // v1-quirk (bugs.md bug 6): clicking another tag chip opens it
    // without closing the blank one, so the cleanup never runs.
    await tagChip(tb, 't2', 'k2').click();
    await expect(page.locator('#tag-label')).toHaveValue('ux');
    await page.locator('#tag-done').click();
    await expect(tagChip(tb, 't2', blank)).toHaveText('Untitled');
    await tb.expectSaved(BOARD, board(plain, typed([k1, k2, customTag(blank, '', PALETTE[2])])));
  });
});

// ---------------------------------------------------------------------------
// Popover placement (placePop), at the pinned 1280x720 viewport and the view
// at the origin. A card at (x, y) draws its first tag chip at
// (x + 36, y + 73), 26.21875 x 20 px; the popover is 236 x 156.

const POP_W = 236;
const POP_H = 156;

/** Waits until the chip has settled where the card's entry animation ends,
 * then opens its popover. */
async function openAt(tb: Tether, cardId: string, tagId: string, at: { x: number; y: number }) {
  const chip = tagChip(tb, cardId, tagId);
  await expect
    .poll(async () => {
      const b = await chip.boundingBox();
      return b && { x: b.x, y: b.y };
    })
    .toEqual(at);
  await chip.click();
  await expect(pop(tb)).toBeVisible();
}

const popPos = (tb: Tether) =>
  pop(tb).evaluate((el) => ({
    left: (el as HTMLElement).style.left,
    top: (el as HTMLElement).style.top,
    h: (el as HTMLElement).offsetHeight,
  }));

const place = boardDoc('Place', 1, [
  cardDoc('pa', 1, 100, 200, 'Top left', { tags: [customTag('ka', 'ux')] }),
  cardDoc('pb', 2, 100, 600, 'Bottom', { tags: [customTag('kb', 'ux')] }),
  cardDoc('pc', 3, 1100, 200, 'Right', { tags: [customTag('kc', 'ux')] }),
]);

test.describe('popover placement', () => {
  test('below the chip when there is room', async ({ tb }) => {
    await bootBoard(tb, place);
    await openAt(tb, 'pa', 'ka', { x: 136, y: 273 });
    // top = chip.bottom + 8, left = chip.left.
    expect(await popPos(tb)).toEqual({ left: '136px', top: '301px', h: POP_H });
  });

  test('a chip near the bottom opens it above the chip', async ({ tb }) => {
    await bootBoard(tb, place);
    await openAt(tb, 'pb', 'kb', { x: 136, y: 673 });
    // 693 + 8 + 156 > 720 - 8: top = max(8, 673 - 156 - 8).
    expect(await popPos(tb)).toEqual({ left: '136px', top: '509px', h: POP_H });
  });

  test('a chip near the right edge clamps the left to innerWidth - 236 - 8', async ({ tb }) => {
    await bootBoard(tb, place);
    await openAt(tb, 'pc', 'kc', { x: 1136, y: 273 });
    expect(1280 - POP_W - 8).toBe(1036);
    expect(await popPos(tb)).toEqual({ left: '1036px', top: '301px', h: POP_H });
  });

  test('resizing the window while editing repositions the popover', async ({ tb, page }) => {
    await bootBoard(tb, place);
    await openAt(tb, 'pc', 'kc', { x: 1136, y: 273 });
    expect(await popPos(tb)).toMatchObject({ left: '1036px', top: '301px' });

    // Narrower: the clamp follows innerWidth (900 - 236 - 8 = 656).
    await page.setViewportSize({ width: 900, height: 720 });
    await expect.poll(() => popPos(tb)).toEqual({ left: '656px', top: '301px', h: POP_H });

    // Shorter: no room below any more (301 + 156 > 400 - 8), so it flips
    // above the chip: max(8, 273 - 156 - 8).
    await page.setViewportSize({ width: 900, height: 400 });
    await expect.poll(() => popPos(tb)).toEqual({ left: '656px', top: '109px', h: POP_H });

    // Back to the original size: below the chip, clamped at 1036 again.
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect.poll(() => popPos(tb)).toEqual({ left: '1036px', top: '301px', h: POP_H });
    // Resizing is not an edit.
    await tb.waitForSaved();
    expect(await tb.fake.writes()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
// #tag-remove does not call renderFilter (closeTagPop does).

test.describe('removing a tag while a filter is active', () => {
  const fboard = boardDoc('FilterRemove', 1, [
    cardDoc('r1', 1, 100, 200, 'One', { tags: [customTag('ra', 'ux', '#387dc9')] }),
    cardDoc('r2', 2, 500, 200, 'Two', { tags: [customTag('rb', 'ux', '#387dc9')] }),
    cardDoc('r3', 3, 900, 200, 'Three', { tags: [customTag('rc', 'api', '#50946e')] }),
  ]);
  const matching = (tb: Tether) =>
    tb.page
      .locator('#cards .card.match')
      .evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id));

  async function filterOnUx(tb: Tether) {
    await bootBoard(tb, fboard);
    await tb.page.locator('#filter-input').click();
    await tb.page.keyboard.type('ux');
    await tb.page.keyboard.press('Enter');
    expect(await matching(tb)).toEqual(['r1', 'r2']);
    await expect(tb.page.locator('#filter-count')).toHaveText('2 cards');
  }

  test('Remove leaves the count and the .match classes stale', async ({ tb, page }) => {
    await filterOnUx(tb);
    await tagChip(tb, 'r1', 'ra').click();
    await page.locator('#tag-remove').click();
    await expect(pop(tb)).toBeHidden();
    await expect(tagChip(tb, 'r1', 'ra')).toHaveCount(0);
    // v1-quirk: #tag-remove never calls renderFilter. updateCardEl re-tests
    // the edited card (r1 loses .match) but the count is not recomputed: it
    // still says 2 although only r2 has the tag.
    expect(await matching(tb)).toEqual(['r2']);
    await expect(page.locator('#filter-count')).toHaveText('2 cards');
    await tb.expectSaved(
      BOARD,
      boardDoc('FilterRemove', 1, [
        cardDoc('r1', 1, 100, 200, 'One'),
        cardDoc('r2', 2, 500, 200, 'Two', { tags: [customTag('rb', 'ux', '#387dc9')] }),
        cardDoc('r3', 3, 900, 200, 'Three', { tags: [customTag('rc', 'api', '#50946e')] }),
      ]),
    );
    // Still stale after the save settles.
    expect(await matching(tb)).toEqual(['r2']);
    await expect(page.locator('#filter-count')).toHaveText('2 cards');
  });

  test('Done after an edit does re-render the filter (contrast)', async ({ tb, page }) => {
    await filterOnUx(tb);
    await tagChip(tb, 'r1', 'ra').click();
    await expect(page.locator('#tag-label')).toBeFocused();
    await page.keyboard.type('zzz'); // the label is selected: typing replaces it
    await page.locator('#tag-done').click();
    expect(await matching(tb)).toEqual(['r2']);
    await expect(page.locator('#filter-count')).toHaveText('1 card');
  });
});

// ---------------------------------------------------------------------------
// A remote update that arrives while a tag is being edited is parked
// (interacting() is true) and not applied by closing the popover itself:
// closing always schedules a save, so the board is dirty and the body waits
// for the save to find nothing changed (Done, outside press) or is merged
// with the local write (Remove; row 10: the remote edit survives). Same under
// both commit orders.

for (const confirmOrder of ['resolve-first', 'snapshot-first'] as const) {
  test.describe(`remote update during tag editing (confirmOrder: ${confirmOrder})`, () => {
    test.use({ confirmOrder });

    const rk1 = typeTag('k1', 'Risk');
    const rk2 = customTag('k2', 'ux', '#387dc9');
    const rboard = (t1Title: string, tags = [rk1, rk2]) =>
      boardDoc('Remote', 1, [
        cardDoc('t1', 1, 100, 200, t1Title),
        cardDoc('t2', 2, 500, 200, 'Typed', { tags }),
      ]);
    const writeBodies = async (tb: Tether) =>
      (await tb.fake.writes()).map((w) => [w.status, w.body]);

    async function editAndReceive(tb: Tether) {
      await bootBoard(tb, rboard('Plain'), { clock: 'manual' });
      await tagChip(tb, 't2', 'k2').click();
      await expect(pop(tb)).toBeVisible();
      await tb.fake.remoteSet('boards/b1', rboard('Remote'));
      await tb.tick(1_000);
      // Parked: nothing changes while the popover is open.
      await expect(tb.title('t1')).toHaveValue('Plain');
      await expect(pop(tb)).toBeVisible();
      expect(await tb.fake.writes()).toEqual([]);
    }

    for (const how of ['Done', 'an outside press'] as const) {
      test(`applied after ${how} once the save finds nothing changed`, async ({ tb, page }) => {
        await editAndReceive(tb);
        if (how === 'Done') await page.locator('#tag-done').click();
        else await clickCanvas(tb, { x: 900, y: 600 });
        await expect(pop(tb)).toBeHidden();
        // Closing scheduled a save: the board is dirty, so still parked.
        await expect(tb.title('t1')).toHaveValue('Plain');
        await expect(tb.status).toHaveText(STATUS.saving);

        await tb.tick(460);
        await expect(tb.title('t1')).toHaveValue('Remote');
        await expect(tb.card('t2').locator('.tags .tag')).toHaveCount(1);
        await expect(tb.status).toHaveText(STATUS.saved);
        await tb.tick(1_000);
        expect(await tb.fake.writes()).toEqual([]);
        tb.expectDoc(await tb.fake.serverDoc('boards/b1'), rboard('Remote'));
      });
    }

    test('Remove: the local removal is written and the parked body is merged in', async ({
      tb,
      page,
    }) => {
      await editAndReceive(tb);
      await page.locator('#tag-remove').click();
      await expect(pop(tb)).toBeHidden();
      await expect(tb.card('t2').locator('.tags .tag')).toHaveCount(0);
      await expect(tb.title('t1')).toHaveValue('Plain');
      await expect(tb.status).toHaveText(STATUS.saving);

      await tb.tick(460);
      await tb.tick(50);
      // row 10: the removal is written, then the parked body is merged in: the
      // remote retitle survives (v1-map T10 dropped it), the tag stays removed,
      // and the merged body is written because the store lacks the retitle.
      const mine = rboard('Plain', [rk1]);
      const merged = rboard('Remote', [rk1]);
      await expect(tb.title('t1')).toHaveValue('Remote');
      await expect(tb.card('t2').locator('.tags .tag')).toHaveCount(0);
      await tb.tick(460);
      await tb.tick(50);
      await tb.tick(1_000);
      tb.expectDoc(await writeBodies(tb), [
        ['confirmed', mine],
        ['confirmed', merged],
      ]);
      tb.expectDoc(await tb.fake.serverDoc('boards/b1'), merged);
      await expect(tb.title('t1')).toHaveValue('Remote');
    });
  });
}
