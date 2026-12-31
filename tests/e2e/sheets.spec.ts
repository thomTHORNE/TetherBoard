// The sheets interface (docs/proposals/board-sheets.md section 2, workflow map
// row 27B): breadcrumb, sheet menu, grouping, managing, ungrouping and the
// lock of one sheet. The rule under every test: only Delete sheet removes
// cards, and no change to a grouping writes a board.
import type { Locator } from '@playwright/test';
import {
  boardDoc,
  cardDoc,
  expect,
  FIXED_NOW,
  KEYS,
  test,
  type JsonObject,
  type Tether,
} from './fixtures';

const visual = boardDoc('Auburn [visual]', 2, [cardDoc('v1', 1, 0, 0, 'Look')]);
const arch = boardDoc('Auburn [architecture]', 3, [cardDoc('a1', 1, 0, 0, 'Host')]);
const suntorn = boardDoc('Suntorn', 4, [cardDoc('s1', 1, 0, 0, 'Watch')]);
const stem = boardDoc('Stem', 1);
const docs = { visual, arch, suntorn, stem };
const seed = Object.fromEntries(Object.entries(docs).map(([k, v]) => ['boards/' + k, v]));
const sheet = (id: string, name: string) => ({ id, name });
const VISUAL = sheet('visual', 'Visual');
const ARCH = sheet('arch', 'Architecture');
const SUNTORN = sheet('suntorn', 'Suntorn');
const auburn = (...sheets: { id: string; name: string }[]) => ({
  name: 'Auburn',
  createdAt: 9,
  sheets: sheets.length ? sheets : [VISUAL, ARCH, SUNTORN],
});

const boot = (
  tb: Tether,
  group: JsonObject | null = auburn(),
  more: Record<string, JsonObject> = {},
  hash = 'b-arch',
) =>
  tb.boot({
    hash,
    claude: { db: { docs: { ...seed, ...(group ? { 'groups/g': group } : {}), ...more } } },
  });
const menu = (tb: Tether) => tb.page.locator('#sheet-menu');
const sub = (tb: Tether) => tb.page.locator('#sheet-sub');
const toast = (tb: Tether) => tb.page.locator('#toast');
const crumb = (tb: Tether) => tb.page.locator('#sheet-name');
const rows = (tb: Tether) => menu(tb).locator('.sheet-row .sheet-go .sheet-text');
const row = (tb: Tether, name: string) => menu(tb).locator('.sheet-row').filter({ hasText: name });
const item = (l: Locator, name: string) => l.getByRole('menuitem', { name, exact: true });
const openMenu = async (tb: Tether) => {
  await tb.page.locator('#sheet-btn').click();
  await expect(menu(tb)).toBeVisible();
};
const act = async (tb: Tether, name: string, action: string) => {
  if (await menu(tb).isHidden()) await openMenu(tb);
  await row(tb, name).hover();
  await row(tb, name).locator('.sheet-more').click();
  await item(sub(tb), action).click();
};
const groupMenu = async (tb: Tether, action: string) => {
  await tb.openBoardPanel();
  await tb.page.locator('.group-row').hover();
  await tb.page.locator('.group-row .sheet-more').click();
  await item(sub(tb), action).click();
};
const groups = (tb: Tether) => tb.fake.serverDocs('groups');
/** Every board is byte for byte what it was, and none was written. */
const boardsUntouched = async (tb: Tether) => {
  expect(JSON.stringify(await tb.fake.serverDocs('boards'))).toBe(JSON.stringify(docs));
  expect(
    (await tb.fake.writes()).filter((w) => w.op === 'set' && w.path.startsWith('boards/')),
  ).toEqual([]);
};

test('an ungrouped board has no breadcrumb', async ({ tb }) => {
  await boot(tb, null);
  await expect(tb.boardName).toHaveText('Auburn [architecture]');
  await expect(tb.page.locator('#sheet-crumb')).toBeHidden();
});

test('the breadcrumb names board and sheet, and the menu switches sheets', async ({ tb }) => {
  await boot(tb);
  await expect(tb.boardName).toHaveText('Auburn');
  await expect(crumb(tb)).toHaveText('Architecture');
  await openMenu(tb);
  await expect(rows(tb)).toHaveText(['Visual', 'Architecture', 'Suntorn']);
  await expect(menu(tb).locator('[aria-current="true"]')).toHaveText('Architecture');
  await item(menu(tb), 'Suntorn').click();
  await expect(menu(tb)).toBeHidden();
  await expect(crumb(tb)).toHaveText('Suntorn');
  await expect(tb.card('s1')).toBeVisible();
  await boardsUntouched(tb);
});

test('the menu works from the keyboard, and Escape closes one level at a time', async ({
  tb,
  page,
}) => {
  await boot(tb);
  await page.locator('#sheet-btn').press('Enter');
  await page.keyboard.press('ArrowDown');
  await expect(menu(tb).getByRole('button', { name: 'Actions for Architecture' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(sub(tb)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sub(tb)).toBeHidden();
  await expect(menu(tb)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu(tb)).toBeHidden();
  await expect(page.locator('#sheet-btn')).toBeFocused();
});

test.describe('grouping', () => {
  const form = (tb: Tether) => tb.page.locator('#group-form');
  const pick = (tb: Tether, name: string) =>
    form(tb)
      .locator('.pick')
      .filter({ has: tb.page.locator('.pick-board', { hasText: name }) });
  const start = async (tb: Tether, name: string) => {
    await tb.openBoardPanel();
    await tb.boardRow(name).hover();
    await tb.boardRow(name).getByRole('button', { name: 'Group with other boards' }).click();
  };

  test('names are suggested, two ticks are needed, boards stay as they were, and Undo ungroups', async ({
    tb,
    page,
  }) => {
    await boot(tb, null);
    await start(tb, 'Auburn [architecture]');
    const ok = page.locator('#group-ok');
    await expect(page.locator('#group-name')).toHaveValue('Auburn');
    await expect(page.locator('#board-count')).toHaveText('1 ticked');
    await expect(ok).toBeDisabled();
    await pick(tb, 'Auburn [visual]').getByRole('checkbox').check();
    await pick(tb, 'Suntorn').getByRole('checkbox').check();
    await expect(form(tb).locator('.pick-name')).toHaveCount(3);
    await expect(pick(tb, '[visual]').locator('.pick-name')).toHaveValue('Visual');
    await expect(pick(tb, 'Suntorn').locator('.pick-name')).toHaveValue('Suntorn');
    // A name nobody typed follows the board's name.
    await page.locator('#group-name').fill('Other');
    await expect(pick(tb, '[visual]').locator('.pick-name')).toHaveValue('Auburn [visual]');
    await page.locator('#group-name').fill('');
    await expect(ok).toBeDisabled();
    await page.locator('#group-name').fill('Auburn');
    await expect(ok).toHaveText('Group 3 boards');
    await ok.click();

    await expect(page.locator('#toast-text')).toHaveText('3 boards are now sheets of Auburn');
    await expect(tb.boardPanel).toBeHidden();
    await expect(crumb(tb)).toHaveText('Architecture');
    expect(await groups(tb)).toEqual({
      [tb.ids[0]!]: { name: 'Auburn', createdAt: FIXED_NOW, sheets: [VISUAL, ARCH, SUNTORN] },
    });
    await page.locator('#toast-undo').click();
    await expect(page.locator('#sheet-crumb')).toBeHidden();
    await expect.poll(() => groups(tb)).toEqual({});
    await boardsUntouched(tb);
  });

  test('a locked board can be grouped, and is not written', async ({ tb, page }) => {
    const locked = { ...visual, lock: true };
    await boot(tb, null, { 'boards/visual': locked });
    await start(tb, 'Auburn [visual]');
    await pick(tb, 'Stem').getByRole('checkbox').check();
    await page.locator('#group-ok').click();
    await expect(toast(tb)).toBeVisible();
    expect((await tb.fake.writes()).map((w) => w.path)).toEqual(['groups/' + tb.ids[0]!]);
    expect(await tb.fake.serverDoc('boards/visual')).toEqual(locked);
  });

  test('a board never saved is saved before it is grouped', async ({ tb, page }) => {
    await tb.boot({ claude: { db: { docs: {} } } });
    await tb.createBoard('Second');
    await expect.poll(async () => Object.keys(await tb.fake.serverDocs('boards'))).toHaveLength(1);
    await start(tb, 'My first board');
    await pick(tb, 'Second').getByRole('checkbox').check();
    await page.locator('#group-ok').click();
    await expect(toast(tb)).toContainText('2 boards are now sheets of My first board');
    expect((await tb.fake.writes()).map((w) => w.path)).toEqual([
      'boards/' + tb.ids[1]!,
      'boards/' + tb.ids[0]!,
      'groups/' + tb.ids[2]!,
    ]);
  });

  test('the open board, never saved, is saved before it is grouped', async ({ tb, page }) => {
    await tb.boot({ claude: { db: { docs: {} } } });
    await tb.fake.remoteSet('boards/stem', stem);
    await start(tb, 'My first board');
    await pick(tb, 'Stem').getByRole('checkbox').check();
    await page.locator('#group-ok').click();
    await expect(toast(tb)).toContainText('2 boards are now sheets of My first board');
    await expect
      .poll(async () => (await tb.fake.writes()).map((w) => w.path))
      .toEqual(['boards/' + tb.ids[0]!, 'groups/' + tb.ids[1]!]);
  });

  test('a ticked board deleted elsewhere meanwhile stays out', async ({ tb, page }) => {
    await boot(tb, null);
    await start(tb, 'Auburn [architecture]');
    for (const n of ['Suntorn', 'Stem']) await pick(tb, n).getByRole('checkbox').check();
    await tb.fake.remoteDelete('boards/stem');
    await page.locator('#group-ok').click();
    await expect(toast(tb)).toContainText('2 boards are now sheets of Auburn');
    await expect
      .poll(async () => Object.values(await groups(tb))[0]?.sheets)
      .toEqual([ARCH, SUNTORN]);
  });

  test('a later toast’s Undo leaves the grouping alone', async ({ tb, page }) => {
    await boot(tb, null, {
      'boards/arch': boardDoc('Auburn [architecture]', 3, [
        cardDoc('a1', 1, 0, 0, 'Host'),
        cardDoc('a2', 2, 900, 700, 'Archive'),
      ]),
    });
    await start(tb, 'Auburn [architecture]');
    await pick(tb, 'Suntorn').getByRole('checkbox').check();
    await page.locator('#group-ok').click();
    await expect(toast(tb)).toContainText('are now sheets of');
    await tb.act('#tidy');
    await expect(toast(tb)).not.toContainText('are now sheets of');
    await page.locator('#toast-undo').click();
    await expect(toast(tb)).toBeHidden();
    await expect(crumb(tb)).toHaveText('Architecture');
    expect(Object.keys(await groups(tb))).toHaveLength(1);
  });

  test('when it can’t be saved the form stays, and says so', async ({ tb, page }) => {
    await boot(tb, null);
    await start(tb, 'Stem');
    await pick(tb, 'Suntorn').getByRole('checkbox').check();
    await tb.fake.failNext({ op: 'db.set', code: 'unavailable', path: 'groups/' + tb.ids[0]! });
    await page.locator('#group-ok').click();
    await expect(toast(tb)).toContainText('couldn’t be saved');
    await expect(page.locator('#group-ok')).toBeEnabled();
    await expect.poll(() => groups(tb)).toEqual({});
  });

  test('names are text, never markup', async ({ tb, page }) => {
    const evil = '<img src=x onerror="window.hit=1">';
    await boot(tb, { ...auburn(VISUAL, { id: 'arch', name: evil }), name: evil });
    await expect(tb.boardName).toHaveText(evil);
    await openMenu(tb);
    await expect(rows(tb).nth(1)).toHaveText(evil);
    await tb.openBoardPanel();
    await expect(page.locator('.group-row b')).toHaveText(evil);
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
  });
});

test.describe('the boards list', () => {
  test('a grouping counts as one board, folds, and stays folded after a reload', async ({
    tb,
    page,
  }) => {
    await boot(tb);
    await tb.openBoardPanel();
    await expect(page.locator('#board-count')).toHaveText('2 boards');
    expect(await tb.boardNames()).toEqual(['Stem']);
    await expect(page.locator('.sheet-open .sheet-text')).toHaveText([
      'Visual',
      'Architecture',
      'Suntorn',
    ]);
    await page.locator('.group-fold').click();
    await expect(page.locator('.sheet-open')).toHaveCount(0);
    expect(await tb.localItem('tether-group-fold')).toBe('["g"]');
    await tb.reload();
    await tb.openBoardPanel();
    await expect(page.locator('.group-fold')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('.sheet-open')).toHaveCount(0);
    await boardsUntouched(tb);
  });

  test('rename, then ungroup: every board is as it was', async ({ tb, page }) => {
    await boot(tb);
    await groupMenu(tb, 'Rename');
    await page.locator('.group-row input').fill('Watch project');
    await page.keyboard.press('Enter');
    await expect(tb.boardName).toHaveText('Watch project');
    await groupMenu(tb, 'Ungroup');
    await expect(page.locator('.group-row')).toContainText('Its 3 sheets become separate boards');
    await page.locator('.group-row').getByRole('button', { name: 'Ungroup' }).click();
    await expect(page.locator('#sheet-crumb')).toBeHidden();
    await expect(tb.boardName).toHaveText('Auburn [architecture]');
    expect(await tb.boardNames()).toEqual([
      'Stem',
      'Auburn [visual]',
      'Auburn [architecture]',
      'Suntorn',
    ]);
    await expect.poll(() => groups(tb)).toEqual({});
    await boardsUntouched(tb);
  });
});

test.describe('one sheet', () => {
  test('rename, move, drag and take out write only the grouping', async ({ tb, page }) => {
    await boot(tb);
    await act(tb, 'Suntorn', 'Rename');
    await page.locator('#sheet-menu input').fill('Watch');
    await page.keyboard.press('Enter');
    await expect(rows(tb)).toHaveText(['Visual', 'Architecture', 'Watch']);
    await act(tb, 'Watch', 'Move up');
    await expect(rows(tb)).toHaveText(['Visual', 'Watch', 'Architecture']);
    await act(tb, 'Visual', 'Move down');
    await expect(rows(tb)).toHaveText(['Watch', 'Visual', 'Architecture']);

    await row(tb, 'Architecture').hover();
    const grip = (await row(tb, 'Architecture').locator('.sheet-grip').boundingBox())!;
    const top = (await row(tb, 'Watch').boundingBox())!;
    await page.mouse.move(grip.x + 7, grip.y + 7);
    await page.mouse.down();
    await page.mouse.move(grip.x + 7, top.y + 20, { steps: 4 });
    await page.mouse.move(grip.x + 7, top.y + 4, { steps: 4 });
    await page.mouse.up();
    await expect
      .poll(async () => (await groups(tb)).g)
      .toEqual(auburn(ARCH, sheet('suntorn', 'Watch'), VISUAL));

    await act(tb, 'Visual', 'Take out of Auburn');
    await expect(rows(tb)).toHaveText(['Architecture', 'Watch']);
    await expect
      .poll(async () => (await groups(tb)).g)
      .toEqual(auburn(ARCH, sheet('suntorn', 'Watch')));
    await boardsUntouched(tb);
  });

  test('after a rename or a Cancel the focus is back on the row', async ({ tb, page }) => {
    await boot(tb);
    const more = menu(tb).getByRole('button', { name: 'Actions for ' });
    await act(tb, 'Suntorn', 'Rename');
    await page.locator('#sheet-menu input').fill('Watch');
    await page.keyboard.press('Enter');
    await expect(more.nth(2)).toBeFocused();
    await act(tb, 'Visual', 'Delete sheet');
    await menu(tb).getByRole('button', { name: 'Cancel' }).click();
    await expect(more.nth(0)).toBeFocused();
  });

  test('a sheet locked elsewhere while its name is typed keeps its name', async ({ tb, page }) => {
    await boot(tb);
    await act(tb, 'Visual', 'Rename');
    await page.locator('#sheet-menu input').fill('Look');
    await tb.fake.remoteSet('boards/visual', { ...visual, lock: true });
    await page.keyboard.press('Enter');
    await expect(row(tb, 'Visual').locator('.row-lock')).toHaveCount(1);
    await item(menu(tb), 'Manage sheets').click();
    await tb.fake.remoteSet('boards/visual', visual);
    await page.locator('#group-form').getByRole('button', { name: 'Cancel' }).click();
    await openMenu(tb);
    await item(menu(tb), 'Manage sheets').click();
    await page.locator('[data-id="visual"] .pick-name').fill('Look');
    await page.locator('#group-name').fill('Auburn 2');
    await tb.fake.remoteSet('boards/visual', { ...visual, lock: true });
    await page.locator('#group-ok').click();
    await expect.poll(() => groups(tb)).toEqual({ g: { ...auburn(), name: 'Auburn 2' } });
  });

  for (const from of ['sheet menu', 'boards list'])
    test(`a new sheet’s name survives a change elsewhere (${from})`, async ({ tb, page }) => {
      await boot(tb);
      if (from === 'boards list') await groupMenu(tb, 'Add a sheet');
      else {
        await openMenu(tb);
        await item(menu(tb), 'Add a sheet').click();
      }
      await item(sub(tb), 'New empty sheet').click();
      const input = page.locator('#sheet-sub input');
      await input.fill('Costs');
      await tb.fake.remoteSet('boards/visual', { ...visual, cards: [] });
      await tb.fake.remoteSet('boards/late', boardDoc('Late', 5));
      await expect(input).toHaveValue('Costs');
      await expect(input).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(sub(tb)).toBeHidden();
      await expect(
        from === 'boards list'
          ? page.locator('.group-row .sheet-more')
          : item(menu(tb), 'Add a sheet'),
      ).toBeFocused();
      // What changed meanwhile shows once the name is out of the way.
      if (from === 'boards list') expect(await tb.boardNames()).toEqual(['Stem', 'Late']);
      else await expect(row(tb, 'Visual')).toContainText('0 cards');
    });

  for (const changed of [false, true])
    test(`one click leaves a new sheet’s name for another board (list ${changed ? 'changed' : 'unchanged'})`, async ({
      tb,
      page,
    }) => {
      await boot(tb);
      await groupMenu(tb, 'Add a sheet');
      await item(sub(tb), 'New empty sheet').click();
      await page.locator('#sheet-sub input').fill('Costs');
      if (changed) await tb.fake.remoteSet('boards/late', boardDoc('Late', 5));
      await page.locator('.sheet-open', { hasText: 'Suntorn' }).click();
      await expect(crumb(tb)).toHaveText('Suntorn');
      await expect(tb.boardPanel).toBeHidden();
      await tb.openBoardPanel();
      expect(await tb.boardNames()).toEqual(changed ? ['Stem', 'Late'] : ['Stem']);
    });

  test('taking out the last sheet removes the grouping', async ({ tb, page }) => {
    await boot(tb, auburn(ARCH));
    await act(tb, 'Architecture', 'Take out of Auburn');
    await expect(page.locator('#sheet-crumb')).toBeHidden();
    await expect(menu(tb)).toBeHidden();
    await expect.poll(() => groups(tb)).toEqual({});
    await boardsUntouched(tb);
  });

  test('Delete sheet asks, deletes that board alone, and opens the next sheet', async ({
    tb,
    page,
  }) => {
    await boot(tb);
    await act(tb, 'Architecture', 'Delete sheet');
    await expect(menu(tb)).toContainText('Delete “Architecture” and its 1 card?');
    await menu(tb).getByRole('button', { name: 'Cancel' }).click();
    await boardsUntouched(tb);
    await act(tb, 'Architecture', 'Delete sheet');
    await menu(tb).getByRole('button', { name: 'Delete sheet' }).click();
    await expect(crumb(tb)).toHaveText('Suntorn');
    await expect.poll(async () => (await groups(tb)).g).toEqual(auburn(VISUAL, SUNTORN));
    expect(await tb.fake.serverDocs('boards')).toEqual({ visual, suntorn, stem });
    await expect(page.locator('#cards .card')).toHaveCount(1);
  });

  test('a delete that fails keeps the sheet in its place', async ({ tb }) => {
    await boot(tb);
    await tb.fake.failNext({ op: 'db.delete', code: 'unavailable', path: 'boards/visual' });
    await act(tb, 'Visual', 'Delete sheet');
    await menu(tb).getByRole('button', { name: 'Delete sheet' }).click();
    await expect(tb.status).toHaveAttribute('data-kind', 'error');
    await openMenu(tb);
    await expect(rows(tb)).toHaveText(['Visual', 'Architecture', 'Suntorn']);
    expect(await groups(tb)).toEqual({ g: auburn() });
    await boardsUntouched(tb);
  });

  test('add an empty sheet: its board is written first, has its name and opens', async ({
    tb,
    page,
  }) => {
    await boot(tb);
    await openMenu(tb);
    await item(menu(tb), 'Add a sheet').click();
    await item(sub(tb), 'New empty sheet').click();
    await page.locator('#sheet-sub input').fill('Costs');
    await page.keyboard.press('Enter');
    await expect(crumb(tb)).toHaveText('Costs');
    const id = tb.ids[0]!;
    // The name shows from the page's own write, a moment before the server has it.
    await expect
      .poll(async () => (await groups(tb)).g)
      .toEqual(auburn(VISUAL, ARCH, SUNTORN, sheet(id, 'Costs')));
    expect((await tb.fake.writes()).map((w) => w.path)).toEqual(['boards/' + id, 'groups/g']);
    expect(await tb.fake.serverDoc('boards/' + id)).toEqual(boardDoc('Costs', FIXED_NOW));
    expect(await tb.fake.serverDocs('boards')).toMatchObject(docs);
  });

  test('bring in a board from the boards list', async ({ tb }) => {
    await boot(tb);
    await groupMenu(tb, 'Add a sheet');
    await item(sub(tb), 'Stem 0').click();
    await expect
      .poll(async () => (await groups(tb)).g)
      .toEqual(auburn(VISUAL, ARCH, SUNTORN, sheet('stem', 'Stem')));
    await expect(tb.boardPanel).toBeHidden();
    await boardsUntouched(tb);
  });
});

test.describe('Manage sheets', () => {
  const pick = (tb: Tether, id: string) => tb.page.locator(`#group-rows [data-id="${id}"]`);
  const manage = async (tb: Tether) => {
    await openMenu(tb);
    await item(menu(tb), 'Manage sheets').click();
  };

  test('saves names, order and ticks in one write, and keeps a sheet added meanwhile', async ({
    tb,
    page,
  }) => {
    await boot(tb, auburn(VISUAL, ARCH), {
      'boards/late': boardDoc('Late', 5),
    });
    await manage(tb);
    await page.locator('#group-name').fill('Auburn 2');
    await pick(tb, 'arch').locator('.pick-name').fill('Build');
    await pick(tb, 'visual').getByRole('checkbox').uncheck();
    await pick(tb, 'stem').getByRole('checkbox').check();
    const grip = (await pick(tb, 'stem').locator('.sheet-grip').boundingBox())!;
    const first = (await pick(tb, 'visual').boundingBox())!;
    await page.mouse.move(grip.x + 7, grip.y + 7);
    await page.mouse.down();
    await page.mouse.move(grip.x + 7, first.y + 4, { steps: 6 });
    await page.mouse.up();
    // Letting go of the grip must not untick the row.
    await expect(pick(tb, 'stem').getByRole('checkbox')).toBeChecked();
    await tb.fake.remoteSet('groups/g', auburn(VISUAL, ARCH, sheet('late', 'Late')));
    await expect(page.locator('#group-name')).toHaveValue('Auburn 2');
    await page.locator('#group-ok').click();
    await expect(tb.boardPanel).toBeHidden();
    expect(await groups(tb)).toEqual({
      g: {
        name: 'Auburn 2',
        createdAt: 9,
        sheets: [sheet('stem', 'Stem'), sheet('arch', 'Build'), sheet('late', 'Late')],
      },
    });
    expect((await tb.fake.writes()).map((w) => w.path)).toEqual(['groups/g']);
  });

  test('Cancel changes nothing', async ({ tb, page }) => {
    await boot(tb);
    await manage(tb);
    await page.locator('#group-name').fill('Nope');
    await page.locator('#group-form').getByRole('button', { name: 'Cancel' }).click();
    await expect(tb.boardPanel).toBeHidden();
    expect(await tb.fake.writes()).toEqual([]);
    await tb.openBoardPanel();
    await expect(page.locator('#board-title')).toHaveText('Boards');
  });
});

test.describe('the lock', () => {
  test('Read locks the open sheet alone, in its own words', async ({ tb, page }) => {
    await boot(tb);
    await page.locator('#mode-read').click();
    await expect(page.locator('#lock-chip')).toHaveText('Sheet locked');
    await expect(page.locator('#mode-tip')).toContainText('Architecture is locked for everyone');
    await expect(page.locator('#mode-tip')).toContainText('The other sheets of Auburn stay open.');
    await expect.poll(async () => (await tb.fake.serverDoc('boards/arch'))?.lock).toBe(true);
    await openMenu(tb);
    await expect(row(tb, 'Architecture').locator('.row-lock')).toHaveCount(1);
    await expect(menu(tb).locator('.row-lock')).toHaveCount(1);
    // A locked sheet keeps its name and its cards; its place may change (D3).
    await row(tb, 'Architecture').hover();
    await row(tb, 'Architecture').locator('.sheet-more').click();
    await expect(item(sub(tb), 'Rename')).toBeDisabled();
    await expect(item(sub(tb), 'Delete sheet')).toBeDisabled();
    await expect(item(sub(tb), 'Move up')).toBeEnabled();
    await page.keyboard.press('Escape');
    await item(menu(tb), 'Suntorn').click();
    await tb.expectEditable();
    await expect(page.locator('#lock-chip')).toBeHidden();
    expect(await tb.fake.serverDocs('boards')).toMatchObject({ visual, suntorn, stem });
  });

  test('another sheet is locked and unlocked from the menu, with its cards as they were', async ({
    tb,
  }) => {
    await boot(tb);
    await act(tb, 'Visual', 'Lock this sheet');
    await expect(row(tb, 'Visual').locator('.row-lock')).toHaveCount(1);
    await expect.poll(() => tb.fake.serverDoc('boards/visual')).toEqual({ ...visual, lock: true });
    await tb.expectEditable();
    await act(tb, 'Visual', 'Unlock this sheet');
    await expect(row(tb, 'Visual').locator('.row-lock')).toHaveCount(0);
    await boardsJson(tb);
  });
  test('a lock that fails is tried again, unless another was asked for since', async ({ tb }) => {
    await boot(tb);
    const fail = () =>
      tb.fake.failNext({ op: 'db.set', code: 'unavailable', path: 'boards/visual' });
    const locks = async () =>
      (await tb.fake.writes()).filter((w) => w.status !== 'failed').map((w) => !!w.body?.lock);
    await fail();
    await act(tb, 'Visual', 'Lock this sheet');
    await expect(tb.status).toHaveAttribute('data-kind', 'error');
    await expect.poll(locks).toEqual([true]);
    await expect(tb.status).toHaveAttribute('data-kind', 'saved');

    await act(tb, 'Visual', 'Unlock this sheet');
    await expect.poll(locks).toEqual([true, false]);
    await fail();
    await act(tb, 'Visual', 'Lock this sheet');
    await expect(tb.status).toHaveAttribute('data-kind', 'error');
    await act(tb, 'Visual', 'Lock this sheet');
    await act(tb, 'Visual', 'Unlock this sheet');
    await expect.poll(locks).toEqual([true, false, true, false]);
    // Longer than the longest wait before a retry (3 s).
    await tb.page.waitForTimeout(3200);
    expect(await locks()).toEqual([true, false, true, false]);
  });
  const boardsJson = async (tb: Tether) =>
    expect
      .poll(async () => JSON.stringify(await tb.fake.serverDocs('boards')))
      .toBe(JSON.stringify(docs));
});

test('a sheet deleted in another tab: the next sheet opens', async ({ tb }) => {
  await boot(tb);
  await tb.fake.remoteDelete('boards/arch');
  await expect(crumb(tb)).toHaveText('Suntorn');
  await tb.fake.remoteDelete('boards/suntorn');
  await expect(crumb(tb)).toHaveText('Visual');
  expect(await tb.fake.writes()).toEqual([]);
});

test.describe('search', () => {
  const input = (tb: Tether) => tb.page.locator('#filter-input');
  const find = async (tb: Tether, text: string) => {
    await input(tb).click();
    await input(tb).fill(text);
  };
  const heads = (tb: Tether) => tb.page.locator('#filter-menu h3');
  const far = boardDoc('Suntorn', 4, [
    cardDoc('s1', 1, 0, 0, 'Watch'),
    cardDoc('a1', 2, 4000, 3000, 'Host of faces'),
  ]);

  test('finds cards on the other sheets, and Enter opens the sheet at the card', async ({
    tb,
    page,
  }) => {
    // Its id is also a card's on the open sheet: the sheet decides which is meant.
    await boot(tb, auburn(), {
      'boards/suntorn': far,
      'boards/stem': boardDoc('Stem', 1, [cardDoc('x', 1, 0, 0, 'Host outside')]),
    });
    await find(tb, 'host');
    await expect(heads(tb)).toHaveText(['Architecturethis sheet', 'Suntorn']);
    const rows = page.locator('#filter-menu .filter-opt');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(1)).toContainText('#2 Host of faces');
    await expect(rows.nth(1).locator('.filter-verb')).toHaveText('open sheet');
    await expect(page.locator('#filter-menu .filter-foot')).toHaveText(
      'Every sheet of Auburn is searched · Enter goes there',
    );
    await find(tb, '#1');
    await expect(page.locator('#filter-menu .filter-foot')).toContainText('#12 goes to card 12');
    await find(tb, 'host');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await expect(crumb(tb)).toHaveText('Suntorn');
    await expect(tb.card('a1')).toHaveClass(/selected/);
    await expect(tb.card('a1')).toBeInViewport();
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('an edit just made is saved before the sheet changes, and is found from there', async ({
    tb,
    page,
  }) => {
    await boot(tb);
    await tb.typeTitle('a1', ' archive');
    await find(tb, 'watch');
    await page.keyboard.press('Enter');
    await expect(crumb(tb)).toHaveText('Suntorn');
    await find(tb, 'archive');
    await expect(heads(tb)).toHaveText(['Architecture']);
    await page.locator('#filter-menu .filter-opt').click();
    await expect(crumb(tb)).toHaveText('Architecture');
    await expect(tb.card('a1')).toHaveClass(/selected/);
  });

  test('on a phone the sheet’s name stands above its cards', async ({ tb, page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await boot(tb);
    await find(tb, 'watch');
    const head = (await heads(tb).boundingBox())!;
    const first = (await page.locator('#filter-menu .filter-opt').first().boundingBox())!;
    expect(first.y).toBeGreaterThanOrEqual(head.y + head.height);
    expect(first.x).toBeLessThan(head.x + 10);
  });

  test('a card that is gone from the sheet by then is not gone to', async ({ tb, page }) => {
    await boot(tb);
    await find(tb, 'watch');
    await tb.fake.remoteSet('boards/suntorn', boardDoc('Suntorn', 4));
    await page.keyboard.press('Enter');
    await expect(page.locator('#filter-menu')).toContainText('Nothing matches');
    await expect(crumb(tb)).toHaveText('Architecture');
  });

  test('names are text; an ungrouped board searches itself, as before', async ({ tb, page }) => {
    const evil = '<img src=x>';
    await boot(tb, { ...auburn(ARCH, { id: 'suntorn', name: evil }), name: evil });
    await find(tb, 'watch');
    await expect(heads(tb)).toHaveText([evil]);
    await expect(page.locator('#filter-menu .filter-foot')).toContainText(evil);
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    await tb.fake.remoteDelete('groups/g');
    await find(tb, 'watch ');
    await expect(page.locator('#filter-menu')).toContainText('Nothing matches');
    await find(tb, 'host');
    await expect(heads(tb)).toHaveText(['Cards']);
    await expect(page.locator('#filter-menu .filter-foot')).toContainText('#12 goes to card 12');
  });
});

test('view only: sheets switch, and nothing that changes a grouping is offered', async ({
  tb,
  page,
}) => {
  await boot(tb);
  await tb.fake.failNext({ op: 'db.set', code: 'revoked' });
  await tb.typeTitle('a1', ' x');
  await tb.expectViewOnly();
  await openMenu(tb);
  await expect(menu(tb).getByRole('menuitem')).toHaveCount(3);
  await expect(menu(tb).locator('.sheet-more, .sheet-grip')).toHaveCount(0);
  await item(menu(tb), 'Visual').click();
  await expect(crumb(tb)).toHaveText('Visual');
  await tb.openBoardPanel();
  await expect(page.locator('.group-row .sheet-more, .row-group')).toHaveCount(0);
});

// A list of boards that isn't the store's could prune sheets, so nothing that
// changes a grouping is offered on one, even with the groupings confirmed.
test.describe('without the store’s own list of boards', () => {
  const offered = (tb: Tether) => menu(tb).locator('.sheet-more');

  test('a copy from an earlier visit: sheets switch, and the rest waits for the store', async ({
    tb,
  }) => {
    await tb.boot({
      hash: 'b-arch',
      claude: { db: { docs: { ...seed, 'groups/g': auburn() }, confirm: 'manual' } },
    });
    await tb.fake.confirm('groups');
    await openMenu(tb);
    await expect(rows(tb)).toHaveCount(3);
    await expect(offered(tb)).toHaveCount(0);
    await tb.fake.confirm();
    await expect(offered(tb)).toHaveCount(3);
  });

  test('the boards’ listener ends, the groupings’ does not', async ({ tb }) => {
    await boot(tb);
    await openMenu(tb);
    await expect(offered(tb)).toHaveCount(3);
    expect(await tb.fake.failListeners('unavailable', undefined, 'boards')).toBe(1);
    await expect(offered(tb)).toHaveCount(0);
  });
});

test('another tab regrouping shows at once, in the open menu too', async ({ tb }) => {
  await boot(tb);
  await openMenu(tb);
  await tb.fake.remoteSet('groups/g', { ...auburn(ARCH, SUNTORN), name: 'Watch' });
  await expect(rows(tb)).toHaveText(['Architecture', 'Suntorn']);
  await expect(tb.boardName).toHaveText('Watch');
  await tb.fake.remoteDelete('groups/g');
  await expect(menu(tb)).toBeHidden();
  await expect(tb.boardName).toHaveText('Auburn [architecture]');
});

test('local mode: group and ungroup leave the boards as stored', async ({ tb, page }) => {
  await tb.boot({
    claude: { absent: true },
    hash: 'b-arch',
    localStorage: { [KEYS.boards]: JSON.stringify({ boards: docs, groups: { g: auburn() } }) },
  });
  await act(tb, 'Visual', 'Take out of Auburn');
  await expect(rows(tb)).toHaveText(['Architecture', 'Suntorn']);
  await groupMenu(tb, 'Ungroup');
  await page.locator('.group-row').getByRole('button', { name: 'Ungroup' }).click();
  await expect(page.locator('#sheet-crumb')).toBeHidden();
  await expect.poll(() => tb.localItem(KEYS.boards)).toBe(JSON.stringify({ boards: docs }));
});

test('on a phone only the sheet’s name shows, and the menu is headed with the board', async ({
  tb,
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await boot(tb);
  await expect(tb.boardName).toBeHidden();
  await expect(crumb(tb)).toBeVisible();
  await openMenu(tb);
  await expect(menu(tb).locator('.sheet-head')).toBeVisible();
  await expect(menu(tb).locator('.sheet-head')).toHaveText('Auburn');
});
