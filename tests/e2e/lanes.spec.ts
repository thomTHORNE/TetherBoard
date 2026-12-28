// Board lanes, row 6A (docs/specs/lanes.md). Lanes are saved last in the
// board as `laneDir` and `lanes`. Boards are seeded with the view at the
// origin, so board coordinates are client coordinates.
import { boardDoc, cardDoc, expect, test, type JsonObject } from './fixtures';
import { BOARD, bootBoard } from './helpers/editing';
import { toastText } from './helpers/media';

type Tb = Parameters<typeof bootBoard>[0];

const c1 = cardDoc('c1', 1, 600, 220, 'One');
const lanesBoard = (lanes: JsonObject[], laneDir = 'across', cards = [c1]): JsonObject => ({
  ...boardDoc('Lanes', 1, cards),
  laneDir,
  lanes,
});
const discovery = { id: 'a', title: 'Discovery', at: 150 };
const build = { id: 'b', title: 'Build', at: 380 };
const pricing = { id: 's', title: 'Pricing', at: 900, parent: 'a', side: 1 };
const seeded = lanesBoard([discovery, build, pricing]);

const lane = (tb: Tb, id: string) => tb.page.locator(`#lanes .lane[data-lane="${id}"]`);
const line = (tb: Tb, id: string) => lane(tb, id).locator('.lane-line');
const titleOf = (tb: Tb, id: string) => lane(tb, id).locator('.lane-title');
const titleInput = (tb: Tb) => tb.page.locator('#lane-title-input');
const hint = (tb: Tb) => tb.page.locator('#lane-hint');

async function saved(tb: Tb): Promise<JsonObject> {
  return (await tb.savedBoards())[BOARD];
}

/** Clicks a lane's line at board point (x, y), away from its title. */
async function clickLine(tb: Tb, x: number, y: number): Promise<void> {
  await tb.page.mouse.click(x, y);
}

test.describe('placing a lane', () => {
  test('Lane, click, title: the first lane is saved across, last in the board', async ({ tb }) => {
    await bootBoard(tb, boardDoc('Lanes', 1, [c1]));
    await tb.act('#add-lane');
    await expect(hint(tb)).toBeVisible();
    await expect(hint(tb).getByRole('radio', { name: 'Across' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await tb.page.mouse.move(300, 300);
    await expect(tb.page.locator('#lane-guide')).toBeVisible();
    await tb.page.mouse.click(300, 300);
    await expect(titleInput(tb)).toBeFocused();
    await tb.page.keyboard.type('Discovery');
    await tb.page.keyboard.press('Enter');
    await expect(hint(tb)).toBeHidden();
    await expect.poll(async () => (await saved(tb)).lanes).toBeDefined();
    const doc = await saved(tb);
    expect(Object.keys(doc)).toEqual([
      'name',
      'createdAt',
      'cards',
      'seq',
      'frames',
      'links',
      'laneDir',
      'lanes',
    ]);
    expect(doc.laneDir).toBe('across');
    expect(doc.lanes).toEqual([{ id: expect.any(String), title: 'Discovery', at: 300 }]);
    await expect(titleOf(tb, (doc.lanes as JsonObject[])[0].id as string)).toHaveText('Discovery');
  });

  test('L and Tab place the first lane down', async ({ tb, page }) => {
    await bootBoard(tb, boardDoc('Lanes', 1, [c1]));
    await page.keyboard.press('l');
    await page.keyboard.press('Tab');
    await expect(hint(tb).getByRole('radio', { name: 'Down' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    await page.mouse.click(500, 300);
    await page.keyboard.type('Build');
    await page.keyboard.press('Enter');
    await expect.poll(async () => (await saved(tb)).laneDir).toBe('down');
    expect((await saved(tb)).lanes).toEqual([{ id: expect.any(String), title: 'Build', at: 500 }]);
  });

  test('later lanes follow the first; Tab does not change it', async ({ tb, page }) => {
    await bootBoard(tb, lanesBoard([discovery]));
    await page.keyboard.press('l');
    await expect(hint(tb)).toHaveText('Lanes on this board run across');
    await page.keyboard.press('Tab');
    await page.mouse.click(300, 500);
    await page.keyboard.type('Launch');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => ((await saved(tb)).lanes as JsonObject[]).map((l) => l.title))
      .toEqual(['Discovery', 'Launch']);
    expect((await saved(tb)).laneDir).toBe('across');
    expect(((await saved(tb)).lanes as JsonObject[])[1].at).toBe(500);
  });

  test('Esc or an empty title places nothing', async ({ tb, page }) => {
    await bootBoard(tb, boardDoc('Lanes', 1, [c1]));
    await page.keyboard.press('l');
    await page.mouse.click(300, 300);
    await page.keyboard.press('Escape');
    await expect(titleInput(tb)).toBeHidden();
    await page.keyboard.press('l');
    await page.mouse.click(300, 400);
    await page.keyboard.press('Enter');
    await expect(titleInput(tb)).toBeHidden();
    await expect(tb.page.locator('#lanes .lane')).toHaveCount(0);
    // Esc while placing stops placing.
    await page.keyboard.press('l');
    await page.keyboard.press('Escape');
    await expect(hint(tb)).toBeHidden();
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('placing a lane is one undo step', async ({ tb, page }) => {
    await bootBoard(tb, boardDoc('Lanes', 1, [c1]));
    await page.keyboard.press('l');
    await page.mouse.click(300, 300);
    await page.keyboard.type('Discovery');
    await page.keyboard.press('Enter');
    await expect(tb.page.locator('#lanes .lane')).toHaveCount(1);
    await tb.undo();
    await expect(tb.page.locator('#lanes .lane')).toHaveCount(0);
    await tb.expectSaved(BOARD, boardDoc('Lanes', 1, [c1]));
  });
});

test.describe('drawing saved lanes', () => {
  test('top lanes span the screen; a sub-lane runs from its parent to the next lane', async ({
    tb,
  }) => {
    await bootBoard(tb, seeded);
    const vw = tb.page.viewportSize()!.width;
    const a = (await line(tb, 'a').boundingBox())!;
    expect(a.x).toBeLessThanOrEqual(0);
    expect(a.x + a.width).toBeGreaterThanOrEqual(vw);
    expect(Math.round(a.y + a.height / 2)).toBe(150);
    const s = (await line(tb, 's').boundingBox())!;
    expect(Math.round(s.x + s.width / 2)).toBe(900);
    expect(Math.round(s.y)).toBe(150);
    expect(Math.round(s.y + s.height)).toBe(380);
    await expect(lane(tb, 's')).toHaveClass(/\bsub\b/);
    await expect(titleOf(tb, 'a')).toHaveText('Discovery');
    await expect(titleOf(tb, 's')).toHaveText('Pricing');
  });

  test('lanes running down are vertical', async ({ tb }) => {
    await bootBoard(tb, lanesBoard([{ id: 'a', title: 'Discovery', at: 200 }], 'down'));
    const a = (await line(tb, 'a').boundingBox())!;
    expect(Math.round(a.x + a.width / 2)).toBe(200);
    expect(a.height).toBeGreaterThanOrEqual(tb.page.viewportSize()!.height);
  });

  test('a top lane keeps its title at the visible left edge when the board pans', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, seeded);
    const before = (await titleOf(tb, 'a').boundingBox())!;
    await page.mouse.move(400, 600);
    await page.mouse.wheel(-500, 0);
    await expect
      .poll(async () => Math.round((await titleOf(tb, 'a').boundingBox())!.x))
      .toBe(Math.round(before.x));
    // Panning down moves the lane and its title with the board.
    await page.mouse.wheel(0, 50);
    await expect
      .poll(async () => Math.round((await line(tb, 'a').boundingBox())!.y))
      .toBeLessThan(150);
  });

  test('a sub-lane keeps its title in view when the board pans, up to its end', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, seeded);
    const box = async () => (await titleOf(tb, 's').boundingBox())!;
    const top = async () => Math.round((await box()).y);
    expect(await top()).toBe(160);
    await page.mouse.move(400, 600);
    // The start (y 150) is now above the screen: the title waits below the toolbar.
    await page.mouse.wheel(0, 200);
    await expect.poll(top).toBe(60);
    // The end (y 380) is now at 60: the title stops there instead of passing it.
    await page.mouse.wheel(0, 120);
    await expect.poll(top).toBe(28);
    expect(Math.round((await line(tb, 's').boundingBox())!.x)).toBe(899);
    // Back at the start it sits where it did.
    await page.mouse.wheel(0, -320);
    await expect.poll(top).toBe(160);
  });

  test('a sub-lane running up keeps its title at the bottom edge', async ({ tb, page }) => {
    await bootBoard(tb, lanesBoard([build, { ...pricing, parent: 'b', side: -1 }]));
    const vh = page.viewportSize()!.height;
    const top = async () => Math.round((await titleOf(tb, 's').boundingBox())!.y);
    expect(await top()).toBe(348);
    await page.mouse.move(400, 600);
    await page.mouse.wheel(0, -vh);
    await expect.poll(top).toBe(vh - 32);
  });

  for (const side of [1, -1]) {
    test(`a sub-lane running ${side > 0 ? 'right' : 'left'} keeps its title in view, up to its end`, async ({
      tb,
      page,
    }) => {
      const vw = page.viewportSize()!.width;
      const left = { id: 'a', title: 'Discovery', at: 200 };
      const right = { id: 'b', title: 'Build', at: 700 };
      const sub = { id: 's', title: 'Pricing', at: 300, parent: side > 0 ? 'a' : 'b', side };
      await bootBoard(tb, lanesBoard([left, right, sub], 'down'));
      // The title's edge nearest the sub-lane's start, and the one nearest its end.
      const edges = async () => {
        const b = (await titleOf(tb, 's').boundingBox())!;
        const [l, r] = [Math.round(b.x), Math.round(b.x + b.width)];
        return side > 0 ? { near: l, far: r } : { near: r, far: l };
      };
      const near = async () => (await edges()).near;
      const far = async () => (await edges()).far;
      expect(await near()).toBe(side > 0 ? 212 : 688);
      await page.mouse.move(400, 600);
      // The start goes 100 px off screen.
      const pan = side > 0 ? 300 : 700 - vw - 100;
      await page.mouse.wheel(pan, 0);
      await expect.poll(near).toBe(side > 0 ? 16 : vw - 16);
      // The end comes to 40 px from the edge, less than the title needs.
      await page.mouse.wheel(side * 360, 0);
      await expect.poll(far).toBe(side > 0 ? 28 : vw - 28);
      // With only 5 px of the line left, the title goes on leaving with it.
      await page.mouse.wheel(side * 35, 0);
      await expect.poll(far).toBe(side > 0 ? -7 : vw + 7);
    });
  }

  test('a board with lanes and no cards shows no empty-board prompt', async ({ tb }) => {
    await bootBoard(tb, lanesBoard([discovery], 'across', []));
    await expect(lane(tb, 'a')).toBeVisible();
    await expect(tb.page.locator('#empty')).toBeHidden();
  });
});

test.describe('editing lanes', () => {
  test('a click selects a lane and shows its tools; selecting a card clears it', async ({ tb }) => {
    await bootBoard(tb, seeded);
    await clickLine(tb, 400, 150);
    await expect(lane(tb, 'a')).toHaveClass(/\bselected\b/);
    await expect(tb.page.locator('#lane-tools')).toBeVisible();
    await tb.selectCard('c1');
    await expect(lane(tb, 'a')).not.toHaveClass(/\bselected\b/);
    await expect(tb.page.locator('#lane-tools')).toBeHidden();
  });

  test('dragging a top lane moves it with its sub-lanes, as one undo step', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, seeded);
    // Selected first: a press on an unselected lane draws a sub-lane (row 6B).
    await clickLine(tb, 400, 150);
    await page.mouse.move(400, 150);
    await page.mouse.down();
    await page.mouse.move(400, 180, { steps: 3 });
    await page.mouse.move(400, 200, { steps: 3 });
    await page.mouse.up();
    await tb.expectSaved(BOARD, lanesBoard([{ ...discovery, at: 200 }, build, pricing]));
    const s = (await line(tb, 's').boundingBox())!;
    expect(Math.round(s.y)).toBe(200);
    await tb.undo();
    await tb.expectSaved(BOARD, seeded);
  });

  test('a click on the title renames the lane', async ({ tb, page }) => {
    await bootBoard(tb, seeded);
    await titleOf(tb, 'b').click();
    await expect(titleInput(tb)).toBeFocused();
    await expect(titleInput(tb)).toHaveValue('Build');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Ship');
    await page.keyboard.press('Enter');
    await tb.expectSaved(BOARD, lanesBoard([discovery, { ...build, title: 'Ship' }, pricing]));
  });

  test('Esc or an empty title keeps the old title', async ({ tb, page }) => {
    await bootBoard(tb, seeded);
    await titleOf(tb, 'b').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('Nope');
    await page.keyboard.press('Escape');
    await titleOf(tb, 'b').click();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Enter');
    await expect(titleOf(tb, 'b')).toHaveText('Build');
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('Delete removes a lane and its sub-lanes; Undo brings them back', async ({ tb, page }) => {
    await bootBoard(tb, seeded);
    await clickLine(tb, 400, 150);
    await page.keyboard.press('Delete');
    await expect(lane(tb, 'a')).toHaveCount(0);
    await expect(lane(tb, 's')).toHaveCount(0);
    await expect(lane(tb, 'b')).toHaveCount(1);
    await expect(toastText(tb)).toHaveText('Deleted lane “Discovery” and 1 sub-lane');
    await tb.expectSaved(BOARD, lanesBoard([build]));
    await tb.page.locator('#toast-undo').click();
    await tb.expectSaved(BOARD, seeded);
    await expect(lane(tb, 's')).toHaveCount(1);
  });

  test('the Delete button in the lane tools works too', async ({ tb }) => {
    await bootBoard(tb, seeded);
    await clickLine(tb, 400, 380);
    await tb.page.locator('#lane-tools').getByRole('button', { name: 'Delete lane' }).click();
    await expect(toastText(tb)).toHaveText('Deleted lane “Build”');
    await tb.expectSaved(BOARD, lanesBoard([discovery, pricing]));
  });

  test('deleting the last lane removes the direction too', async ({ tb, page }) => {
    await bootBoard(tb, lanesBoard([discovery]));
    await clickLine(tb, 400, 150);
    await page.keyboard.press('Backspace');
    await tb.expectSaved(BOARD, boardDoc('Lanes', 1, [c1]));
  });
});

test.describe('sub-lanes (row 6B)', () => {
  const plus = (tb: Tb) => tb.page.locator('#lane-plus');
  const run = (tb: Tb) => tb.page.locator('#lane-run');

  test('hovering an unselected lane shows a + on the line at the pointer', async ({ tb, page }) => {
    await bootBoard(tb, seeded);
    await page.mouse.move(400, 150);
    await expect(plus(tb)).toBeVisible();
    const b = (await plus(tb).boundingBox())!;
    expect(Math.round(b.x + b.width / 2)).toBe(400);
    expect(Math.round(b.y + b.height / 2)).toBe(150);
    await page.mouse.move(480, 151);
    await expect
      .poll(async () => Math.round((await plus(tb).boundingBox())!.x + b.width / 2))
      .toBe(480);
    await page.mouse.move(400, 300);
    await expect(plus(tb)).toBeHidden();
  });

  test('a selected lane shows no +', async ({ tb, page }) => {
    await bootBoard(tb, seeded);
    await clickLine(tb, 400, 150);
    await expect(lane(tb, 'a')).toHaveClass(/\bselected\b/);
    await page.mouse.move(450, 150);
    await expect(plus(tb)).toBeHidden();
  });

  test('dragging the + off one side draws a sub-lane to the next lane; its title saves it', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, seeded);
    await page.mouse.move(500, 150);
    await page.mouse.down();
    await page.mouse.move(500, 180, { steps: 3 });
    await page.mouse.move(500, 220, { steps: 3 });
    await expect(tb.page.locator('#lane-preview')).toBeVisible();
    await expect(run(tb)).toHaveText('Runs down to Build');
    await page.mouse.up();
    await expect(titleInput(tb)).toBeFocused();
    await page.keyboard.type('Mobile');
    await page.keyboard.press('Enter');
    await expect(run(tb)).toBeHidden();
    await expect.poll(async () => ((await saved(tb)).lanes as JsonObject[]).length).toBe(4);
    const lanes = (await saved(tb)).lanes as JsonObject[];
    expect(lanes.slice(0, 3)).toEqual([discovery, build, pricing]);
    expect(lanes[3]).toEqual({
      id: expect.any(String),
      title: 'Mobile',
      at: 500,
      parent: 'a',
      side: 1,
    });
    const l = (await line(tb, lanes[3].id as string).boundingBox())!;
    expect(Math.round(l.x + l.width / 2)).toBe(500);
    expect(Math.round(l.y)).toBe(150);
    expect(Math.round(l.y + l.height)).toBe(380);
    await expect(lane(tb, lanes[3].id as string)).toHaveClass(/\bsub\b/);
    // One undo step.
    await tb.undo();
    await tb.expectSaved(BOARD, seeded);
  });

  test('upwards with nothing in the way it runs on; Esc or an empty title adds nothing', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, seeded);
    await page.mouse.move(500, 150);
    await page.mouse.down();
    await page.mouse.move(500, 100, { steps: 4 });
    await expect(run(tb)).toHaveText('Runs up');
    await page.mouse.up();
    await page.keyboard.type('Nope');
    await page.keyboard.press('Escape');
    await expect(titleInput(tb)).toBeHidden();
    await expect(tb.page.locator('#lane-preview')).toBeHidden();
    await page.mouse.move(600, 380);
    await page.mouse.down();
    await page.mouse.move(600, 420, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.press('Enter');
    await expect(tb.page.locator('#lanes .lane')).toHaveCount(3);
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('a press without dragging off the lane selects it instead', async ({ tb, page }) => {
    await bootBoard(tb, seeded);
    await page.mouse.move(500, 380);
    await page.mouse.down();
    await page.mouse.move(504, 381);
    await page.mouse.up();
    await expect(lane(tb, 'b')).toHaveClass(/\bselected\b/);
    await expect(titleInput(tb)).toBeHidden();
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('sub-lanes can have sub-lanes', async ({ tb, page }) => {
    await bootBoard(tb, seeded);
    await page.mouse.move(900, 250);
    await page.mouse.down();
    await page.mouse.move(960, 250, { steps: 4 });
    await expect(run(tb)).toHaveText('Runs right');
    await page.mouse.up();
    await page.keyboard.type('Deep');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => ((await saved(tb)).lanes as JsonObject[])[3])
      .toEqual({ id: expect.any(String), title: 'Deep', at: 250, parent: 's', side: 1 });
  });

  test('a selected sub-lane slides along its parent, as one undo step', async ({ tb, page }) => {
    await bootBoard(tb, seeded);
    await clickLine(tb, 900, 300);
    await expect(lane(tb, 's')).toHaveClass(/\bselected\b/);
    await page.mouse.move(900, 300);
    await page.mouse.down();
    await page.mouse.move(930, 300, { steps: 3 });
    await page.mouse.move(950, 300, { steps: 3 });
    await page.mouse.up();
    await tb.expectSaved(BOARD, lanesBoard([discovery, build, { ...pricing, at: 950 }]));
    await tb.undo();
    await tb.expectSaved(BOARD, seeded);
  });

  test('a view-only board shows no +', async ({ tb, page }) => {
    await bootBoard(tb, seeded);
    await tb.fake.revoke();
    await tb.expectViewOnly();
    await page.mouse.move(400, 150);
    await expect(plus(tb)).toBeHidden();
  });
});

test('a view-only board shows lanes but cannot change them', async ({ tb, page }) => {
  await bootBoard(tb, seeded);
  await tb.fake.revoke();
  await tb.expectViewOnly();
  await expect(lane(tb, 's')).toBeVisible();
  await expect(page.locator('#add-lane')).toBeDisabled();
  await page.keyboard.press('l');
  await expect(hint(tb)).toBeHidden();
  // The title is part of the canvas here.
  await titleOf(tb, 'a').click({ force: true });
  await expect(titleInput(tb)).toBeHidden();
  await clickLine(tb, 400, 150);
  await expect(lane(tb, 'a')).not.toHaveClass(/\bselected\b/);
  expect(await tb.fake.writes()).toEqual([]);
});

test('an old board without lanes saves no lane keys after an edit', async ({ tb }) => {
  await bootBoard(tb, boardDoc('Old', 1, [c1]));
  await tb.typeTitle('c1', '!');
  await tb.expectSaved(BOARD, boardDoc('Old', 1, [cardDoc('c1', 1, 600, 220, 'One!')]));
  expect(JSON.stringify(await saved(tb))).not.toContain('lane');
});

// Row 11D: lanes as on the approved Lanes and Lane editing mockups
// (docs/workflow-map.md, audit 7D).
test.describe('lane design (row 11D)', () => {
  const tools = (tb: Tb) => tb.page.locator('#lane-tools');

  test('the Lane button shows the ┬ icon', async ({ tb }) => {
    await bootBoard(tb, boardDoc('Lanes', 1, [c1]));
    const paths = tb.page.locator('#add-lane svg path');
    await expect(paths).toHaveCount(2);
    expect(await paths.evaluateAll((ps) => ps.map((p) => p.getAttribute('d')))).toEqual([
      'M1.5 7h11',
      'M7 7v5.5',
    ]);
  });

  test('placing: "Lanes run" beside a dashed guide, the chosen direction in dark', async ({
    tb,
  }) => {
    await bootBoard(tb, boardDoc('Lanes', 1, [c1]));
    await tb.act('#add-lane');
    await expect(hint(tb)).toHaveText(/^Lanes run\s*Across\s*Down\s*Tab$/);
    await tb.page.mouse.move(300, 300);
    const guide = tb.page.locator('#lane-guide');
    await expect(guide).toBeVisible();
    expect(await guide.evaluate((el) => getComputedStyle(el).borderTopStyle)).toBe('dashed');
    // The hint sits just below the guide, at the left edge.
    const h = (await hint(tb).boundingBox())!;
    expect(Math.round(h.x)).toBe(16);
    expect(h.y).toBeGreaterThan(300);
    expect(h.y).toBeLessThan(330);
    const across = hint(tb).getByRole('radio', { name: 'Across' });
    expect(await across.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe(
      'rgb(63, 61, 57)',
    );
  });

  test('the title field of a new lane says "Enter saves · Esc removes the lane"; renaming does not', async ({
    tb,
  }) => {
    await bootBoard(tb, seeded);
    await tb.act('#add-lane');
    await tb.page.mouse.click(300, 600);
    const note = tb.page.locator('#lane-input-hint');
    await expect(note).toBeVisible();
    await expect(note).toHaveText('Enter saves · Esc removes the lane');
    const i = (await titleInput(tb).boundingBox())!;
    const n = (await note.boundingBox())!;
    expect(n.y).toBeGreaterThan(i.y + i.height);
    await tb.page.keyboard.press('Escape');
    await expect(note).toBeHidden();
    await titleOf(tb, 'b').click();
    await expect(titleInput(tb)).toBeFocused();
    await expect(note).toBeHidden();
  });

  test('a selected lane keeps its grey line with a halo, and its title gets a double ring', async ({
    tb,
  }) => {
    await bootBoard(tb, seeded);
    await clickLine(tb, 400, 150);
    await expect(lane(tb, 'a')).toHaveClass(/\bselected\b/);
    const title = await titleOf(tb, 'a').evaluate((el) => getComputedStyle(el).boxShadow);
    expect(title).toContain('rgb(39, 131, 222) 0px 0px 0px 4px');
    const line0 = await line(tb, 'a').evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, shadow: cs.boxShadow };
    });
    expect(line0).toEqual({
      bg: 'rgb(159, 155, 148)',
      shadow: 'rgb(229, 242, 252) 0px 0px 0px 4px',
    });
  });

  test('the tools: a 36 px bar with move, rename, a divider and a red delete', async ({ tb }) => {
    await bootBoard(tb, seeded);
    await clickLine(tb, 400, 150);
    await expect(tools(tb)).toBeVisible();
    expect(Math.round((await tools(tb).boundingBox())!.height)).toBe(36);
    expect(
      await tools(tb)
        .locator(':scope > *')
        .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label') ?? e.className)),
    ).toEqual(['Drag to move', 'Rename lane', 'lane-tools-sep', 'Delete lane']);
    const del = tools(tb).getByRole('button', { name: 'Delete lane' });
    expect(await del.evaluate((el) => getComputedStyle(el).color)).toBe('rgb(207, 81, 72)');
  });

  test('dragging the move handle moves the lane like dragging its line', async ({ tb, page }) => {
    await bootBoard(tb, seeded);
    await clickLine(tb, 400, 150);
    const handle = tools(tb).getByRole('button', { name: 'Drag to move' });
    const b = (await handle.boundingBox())!;
    const x = b.x + b.width / 2,
      y = b.y + b.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y + 30, { steps: 3 });
    await page.mouse.move(x, y + 50, { steps: 3 });
    await page.mouse.up();
    await tb.expectSaved(BOARD, lanesBoard([{ ...discovery, at: 200 }, build, pricing]));
    await expect(lane(tb, 'a')).toHaveClass(/\bselected\b/);
    await tb.undo();
    await tb.expectSaved(BOARD, seeded);
  });
});

test.describe('long titles (bug 71)', () => {
  const LONG = 'Camera position and gaze are agreed with the whole team before we start filming';
  const long = { id: 'l', title: LONG, at: 300 };
  const box = async (tb: Tb) => (await titleInput(tb).boundingBox())!;
  const overflow = (tb: Tb) =>
    titleInput(tb).evaluate((el) => Math.max(el.scrollWidth - el.clientWidth, 0));

  test('renaming hides the title and shows all of it in the field', async ({ tb, page }) => {
    await bootBoard(tb, lanesBoard([long]));
    const pill = (await titleOf(tb, 'l').boundingBox())!;
    await titleOf(tb, 'l').click();
    await expect(titleInput(tb)).toBeFocused();
    await expect(titleOf(tb, 'l')).toBeHidden();
    expect((await box(tb)).x).toBe(pill.x);
    expect(await overflow(tb)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(titleOf(tb, 'l')).toBeVisible();
    // A short title keeps the field's least width, and typing widens it.
    await titleOf(tb, 'l').click();
    await page.keyboard.type('Build');
    expect((await box(tb)).width).toBe(190);
    await page.keyboard.type(' the whole set before anyone arrives');
    expect((await box(tb)).width).toBeGreaterThan(190);
    expect(await overflow(tb)).toBe(0);
    await page.keyboard.press('Enter');
    await expect(titleOf(tb, 'l')).toBeVisible();
  });

  test('the field stops at the window edge', async ({ tb, page }) => {
    const vw = page.viewportSize()!.width;
    const near = { ...long, at: vw - 300 };
    const nearer = { ...long, id: 'm', at: vw - 100 };
    await bootBoard(tb, lanesBoard([near, nearer], 'down'));
    for (const id of ['l', 'm']) {
      await titleOf(tb, id).click({ position: { x: 20, y: 12 } });
      await expect(titleInput(tb)).toBeFocused();
      const b = await box(tb);
      expect(Math.round(b.x + b.width)).toBe(vw - 8);
      expect(b.width).toBeGreaterThanOrEqual(190);
      await page.keyboard.press('Escape');
    }
  });

  test('on a sub-lane running left the field grows to the left', async ({ tb }) => {
    const a = { id: 'a', title: 'Discovery', at: 100 };
    const b = { id: 'b', title: 'Build', at: 900 };
    const sub = { ...long, at: 500, parent: 'b', side: -1 };
    await bootBoard(tb, lanesBoard([a, b, sub], 'down'));
    const pill = (await titleOf(tb, 'l').boundingBox())!;
    await titleOf(tb, 'l').click();
    const f = await box(tb);
    expect(Math.round(f.x + f.width)).toBe(Math.round(pill.x + pill.width));
    expect(f.x).toBeLessThan(pill.x);
    expect(await overflow(tb)).toBe(0);
  });

  test('a shortened title shows in full on hover, a short one does not', async ({ tb, page }) => {
    await bootBoard(tb, lanesBoard([discovery, long]));
    await titleOf(tb, 'l').hover();
    await expect(titleOf(tb, 'l')).toHaveAttribute('title', LONG);
    await titleOf(tb, 'a').hover();
    await expect(titleOf(tb, 'a')).not.toHaveAttribute('title');
    // Renamed to a short title, it has nothing more to show.
    await titleOf(tb, 'l').click();
    await page.keyboard.type('Short');
    await page.keyboard.press('Enter');
    await page.mouse.move(600, 600);
    await titleOf(tb, 'l').hover();
    await expect(titleOf(tb, 'l')).not.toHaveAttribute('title');
  });

  test('a view-only board shows it on hover too, and a drag from the title pans', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, lanesBoard([long]));
    await tb.fake.revoke();
    await tb.expectViewOnly();
    await titleOf(tb, 'l').hover();
    await expect(titleOf(tb, 'l')).toHaveAttribute('title', LONG);
    const y = (await titleOf(tb, 'l').boundingBox())!.y;
    await page.mouse.down();
    await page.mouse.move(300, 400, { steps: 4 });
    await page.mouse.up();
    await expect
      .poll(async () => (await titleOf(tb, 'l').boundingBox())!.y)
      .toBeGreaterThan(y + 50);
    await expect(titleOf(tb, 'l')).not.toBeFocused();
    await expect(titleInput(tb)).toBeHidden();
  });
});
