// Multiple boards: create, rename, delete and switch through the board panel,
// #b-<id> hash navigation, and the last board remembered across reloads
// (v1-map §2.15, §5).
import { boardDoc, cardDoc, expect, FIXED_NOW, KEYS, STATUS, test } from './fixtures';

const alpha = boardDoc('Alpha', 1, [cardDoc('a1', 1, 0, 0, 'First')]);
const beta = boardDoc('Beta', 2, [cardDoc('b1', 1, 40, 40, 'Second'), cardDoc('b2', 2, 400, 40)]);
const twoBoards = { 'boards/alpha': alpha, 'boards/beta': beta };
const hash = (page: import('@playwright/test').Page) => page.evaluate(() => location.hash);

test.describe('the board panel', () => {
  test('lists the boards, oldest first, with card counts', async ({ tb, page }) => {
    await tb.boot({ claude: { db: { docs: twoBoards } } });
    await tb.openBoardPanel();
    await expect(page.locator('#board-btn')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator('#board-count')).toHaveText('2 boards');
    expect(await tb.boardNames()).toEqual(['Alpha', 'Beta']);
    await expect(tb.boardRow('Alpha')).toHaveClass(/\bcurrent\b/);
    await expect(tb.boardRow('Alpha').locator('small')).toHaveText('1 card · open');
    await expect(tb.boardRow('Beta')).not.toHaveClass(/\bcurrent\b/);
    await expect(tb.boardRow('Beta').locator('small')).toHaveText('2 cards');

    await page.keyboard.press('Escape');
    await expect(tb.boardPanel).toBeHidden();
    await expect(page.locator('#board-btn')).toHaveAttribute('aria-expanded', 'false');
  });

  test('boards created at the same time are ordered by name, and the first opens', async ({
    tb,
  }) => {
    // The store hands documents out by id, so 'a-zed' comes first: only the
    // name tiebreak puts "Amy" ahead.
    await tb.boot({
      claude: {
        db: { docs: { 'boards/a-zed': boardDoc('Zed', 5), 'boards/b-amy': boardDoc('Amy', 5) } },
      },
    });
    await expect(tb.boardName).toHaveText('Amy');
    expect(await tb.localItem(KEYS.last)).toBe('b-amy');
    await tb.openBoardPanel();
    expect(await tb.boardNames()).toEqual(['Amy', 'Zed']);
  });

  test('db: create a board', async ({ tb, page }) => {
    const fake = await tb.boot();
    await tb.createBoard('Second');
    const id = tb.ids[1];
    await expect(tb.boardName).toHaveText('Second');
    await expect(page.locator('#empty-title')).toHaveText('Start “Second”');
    expect(await hash(page)).toBe('#b-' + id);
    // Not quiet: the new board is saved at once (empty).
    await tb.expectSaved(id, boardDoc('Second', FIXED_NOW));
    await tb.waitForSaved();
    // "My first board" was never edited, so it was never written.
    expect(Object.keys(await fake.serverDocs('boards'))).toEqual([id]);
    expect((await fake.writes()).map((w) => [w.op, w.path])).toEqual([['set', 'boards/' + id]]);
    expect(await tb.localItem(KEYS.last)).toBe(id);

    await tb.openBoardPanel();
    // Same createdAt (fixed clock): ordered by name.
    expect(await tb.boardNames()).toEqual(['My first board', 'Second']);
    await expect(tb.boardRow('Second')).toHaveClass(/\bcurrent\b/);
    await expect(page.locator('#board-new-name')).toHaveValue('');
  });

  test('local: create a board', async ({ tb, page }) => {
    await tb.boot({ claude: { absent: true } });
    await tb.createBoard('Second');
    const id = tb.ids[1];
    await expect(tb.boardName).toHaveText('Second');
    expect(await hash(page)).toBe('#b-' + id);
    await tb.expectSaved(id, boardDoc('Second', FIXED_NOW));
    expect(Object.keys(await tb.savedBoards())).toEqual([id]);
  });

  test('a blank name creates nothing', async ({ tb, page }) => {
    const fake = await tb.boot();
    await tb.openBoardPanel();
    await page.locator('#board-new-name').fill('   ');
    await page.locator('#board-new-name').press('Enter');
    await expect(tb.boardPanel).toBeVisible();
    expect(await tb.boardNames()).toEqual(['My first board']);
    expect(await fake.writes()).toEqual([]);
  });

  test('rename the open board', async ({ tb, page }) => {
    const fake = await tb.boot({ claude: { db: { docs: twoBoards } } });
    await tb.renameBoard('Alpha', '  Alpha renamed  ');
    await expect(tb.boardName).toHaveText('Alpha renamed');
    await expect(page.locator('#board-btn')).toHaveAttribute(
      'title',
      'Board: Alpha renamed (switch board)',
    );
    expect(await tb.boardNames()).toEqual(['Alpha renamed', 'Beta']);
    await tb.expectSaved('alpha', boardDoc('Alpha renamed', 1, [cardDoc('a1', 1, 0, 0, 'First')]));
    expect((await fake.writes()).map((w) => w.path)).toEqual(['boards/alpha']);
    tb.expectDoc(await fake.serverDoc('boards/beta'), beta);
  });

  test('rename another board writes it directly', async ({ tb }) => {
    const fake = await tb.boot({ claude: { db: { docs: twoBoards } } });
    await tb.renameBoard('Beta', 'Beta 2');
    await expect(tb.boardName).toHaveText('Alpha');
    expect(await tb.boardNames()).toEqual(['Alpha', 'Beta 2']);
    const renamed = boardDoc('Beta 2', 2, [
      cardDoc('b1', 1, 40, 40, 'Second'),
      cardDoc('b2', 2, 400, 40),
    ]);
    await tb.expectSaved('beta', renamed);
    expect((await fake.writes()).map((w) => w.path)).toEqual(['boards/beta']);
    tb.expectDoc(await fake.serverDoc('boards/alpha'), alpha);
    await expect(tb.status).toHaveText(STATUS.saved);
  });

  test('rename to a blank name gives "Untitled board"; Escape cancels', async ({ tb, page }) => {
    await tb.boot({ claude: { db: { docs: twoBoards } } });
    await tb.renameBoard('Beta', '   ');
    expect(await tb.boardNames()).toEqual(['Alpha', 'Untitled board']);
    await tb.expectSaved(
      'beta',
      boardDoc('Untitled board', 2, [
        cardDoc('b1', 1, 40, 40, 'Second'),
        cardDoc('b2', 2, 400, 40),
      ]),
    );

    await tb.boardRow('Alpha').locator('.row-btn:not(.del)').click();
    const input = page.locator('#rename-alpha');
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Alpha');
    await input.fill('Nope');
    await input.press('Escape');
    await expect(input).toHaveCount(0);
    await expect(tb.boardPanel).toBeVisible();
    expect(await tb.boardNames()).toEqual(['Alpha', 'Untitled board']);
    await expect(tb.boardName).toHaveText('Alpha');
  });

  test('delete the open board: it is removed and the next one opens', async ({ tb, page }) => {
    const fake = await tb.boot({ claude: { db: { docs: twoBoards } } });
    await expect.poll(() => tb.localItem(KEYS.viewPrefix + 'alpha')).not.toBeNull();
    const confirm = await tb.askDeleteBoard('Alpha');
    await expect(confirm.locator('p')).toHaveText(
      'Delete “Alpha” and its 1 card? This can’t be undone.',
    );
    await confirm.locator('button.danger').click();

    await expect(tb.boardName).toHaveText('Beta');
    await expect(tb.title('b1')).toHaveValue('Second');
    expect(await hash(page)).toBe('#b-beta');
    await expect
      .poll(async () => (await fake.writes()).map((w) => [w.op, w.path, w.status]))
      .toEqual([['delete', 'boards/alpha', 'confirmed']]);
    tb.expectDoc(await fake.serverDocs('boards'), { beta });
    expect(await tb.localItem(KEYS.viewPrefix + 'alpha')).toBeNull();
    expect(await tb.localItem(KEYS.last)).toBe('beta');
    await expect(tb.status).toHaveText(STATUS.saved);
    expect(await tb.boardNames()).toEqual(['Beta']);
  });

  test('delete another board; cancel keeps it', async ({ tb }) => {
    const fake = await tb.boot({ claude: { db: { docs: twoBoards } } });
    const confirm = await tb.askDeleteBoard('Beta');
    await expect(confirm.locator('p')).toHaveText(
      'Delete “Beta” and its 2 cards? This can’t be undone.',
    );
    await confirm.locator('button:not(.danger)').click();
    await expect(confirm).toHaveCount(0);
    expect(await tb.boardNames()).toEqual(['Alpha', 'Beta']);

    await tb.deleteBoard('Beta');
    await expect.poll(() => tb.boardNames()).toEqual(['Alpha']);
    await expect(tb.boardName).toHaveText('Alpha');
    await expect
      .poll(async () => (await fake.writes()).map((w) => [w.op, w.path, w.status]))
      .toEqual([['delete', 'boards/beta', 'confirmed']]);
    tb.expectDoc(await fake.serverDocs('boards'), { alpha });
  });

  test('delete the only board: a new, unsaved "Untitled board" opens', async ({ tb, page }) => {
    const fake = await tb.boot({ claude: { db: { docs: { 'boards/alpha': alpha } } } });
    await tb.deleteBoard('Alpha');
    await expect(tb.boardName).toHaveText('Untitled board');
    await expect(tb.cards).toHaveCount(0);
    expect(await hash(page)).toBe('#b-' + tb.ids[0]);
    await expect
      .poll(async () => (await fake.writes()).map((w) => [w.op, w.path, w.status]))
      .toEqual([['delete', 'boards/alpha', 'confirmed']]);
    expect(await fake.serverDocs('boards')).toEqual({});
    expect(await tb.boardNames()).toEqual(['Untitled board']);
  });

  test('local: delete a board rewrites the store', async ({ tb }) => {
    await tb.boot({
      claude: { absent: true },
      localStorage: { [KEYS.boards]: JSON.stringify({ boards: { alpha, beta } }) },
    });
    await tb.deleteBoard('Alpha');
    await expect(tb.boardName).toHaveText('Beta');
    expect(await tb.localItem(KEYS.boards)).toBe(JSON.stringify({ boards: { beta } }));
  });

  test('switch boards from the panel', async ({ tb, page }) => {
    const fake = await tb.boot({ claude: { db: { docs: twoBoards } } });
    await tb.switchBoard('Beta');
    await expect(tb.boardName).toHaveText('Beta');
    await expect(tb.cards).toHaveCount(2);
    await expect(tb.title('b1')).toHaveValue('Second');
    await expect(tb.card('a1')).toHaveCount(0);
    expect(await hash(page)).toBe('#b-beta');
    expect(await tb.localItem(KEYS.last)).toBe('beta');
    await expect(page.locator('#undo')).toBeDisabled();
    expect(await fake.writes()).toEqual([]);
  });

  test('switching boards first saves a pending edit', async ({ tb }) => {
    const fake = await tb.boot({ clock: 'manual', claude: { db: { docs: twoBoards } } });
    await tb.tick(50);
    await tb.waitForLoad();
    await tb.typeTitle('a1', ' x');
    await tb.leaveField();
    await tb.switchBoard('Beta'); // well within the 450 ms debounce
    expect(await fake.writes()).toHaveLength(1);
    await tb.tick(100);
    await expect(tb.boardName).toHaveText('Beta');
    tb.expectDoc(
      await fake.serverDoc('boards/alpha'),
      boardDoc('Alpha', 1, [cardDoc('a1', 1, 0, 0, 'First x')]),
    );
    expect((await fake.writes()).map((w) => [w.path, w.status])).toEqual([
      ['boards/alpha', 'confirmed'],
    ]);
  });

  // v1-map T4: flushNow polls `writing` every 40 ms, so the switch waits for
  // the write in flight and for the follow-up write `again` starts after it.
  test('switching boards waits for the write in flight and its follow-up', async ({ tb }) => {
    const fake = await tb.boot({
      clock: 'manual',
      claude: { db: { docs: twoBoards, writes: 'hold' } },
    });
    await tb.tick(50);
    await tb.waitForLoad();
    const statuses = async () => (await fake.writes()).map((w) => w.status);
    await tb.typeTitle('a1', ' x');
    await tb.tick(460);
    expect(await statuses()).toEqual(['held']);

    // Edit again while write 1 is held, then switch within the debounce:
    // flushNow's flush only marks `again`.
    await tb.page.keyboard.type('y');
    await tb.switchBoard('Beta');
    await tb.tick(200);
    await expect(tb.boardName).toHaveText('Alpha');
    await expect(tb.title('a1')).toHaveValue('First xy');
    expect(await statuses()).toEqual(['held']);

    // Write 1 ends; the follow-up writes Alpha again, and the switch still
    // waits for it.
    expect(await fake.releaseWrites()).toBe(1);
    await expect.poll(statuses).toEqual(['confirmed', 'held']);
    await tb.tick(200);
    await expect(tb.boardName).toHaveText('Alpha');

    expect(await fake.releaseWrites()).toBe(1);
    await tb.tick(100);
    await expect(tb.boardName).toHaveText('Beta');
    await expect(tb.title('b1')).toHaveValue('Second');
    expect(await tb.localItem(KEYS.last)).toBe('beta');
    const xy = boardDoc('Alpha', 1, [cardDoc('a1', 1, 0, 0, 'First xy')]);
    tb.expectDoc(
      (await fake.writes()).map((w) => [w.path, w.status, w.body]),
      [
        ['boards/alpha', 'confirmed', boardDoc('Alpha', 1, [cardDoc('a1', 1, 0, 0, 'First x')])],
        ['boards/alpha', 'confirmed', xy],
      ],
    );
    tb.expectDoc(await fake.serverDoc('boards/alpha'), xy);
    tb.expectDoc(await fake.serverDoc('boards/beta'), beta);
    await tb.tick(1_000);
    expect(await fake.writes()).toHaveLength(2);
    await expect(tb.status).toHaveText(STATUS.saved);
  });

  // v1 deleteBoard: the open board's delete waits (40 ms polls) for the write
  // in flight and for the follow-up flush `again` starts, so neither can write
  // the document back after the delete.
  test('deleting the open board waits for the write in flight and its follow-up', async ({
    tb,
  }) => {
    const fake = await tb.boot({
      clock: 'manual',
      claude: { db: { docs: twoBoards, writes: 'hold' } },
    });
    await tb.tick(50);
    await tb.waitForLoad();
    await tb.typeTitle('a1', ' x');
    await tb.tick(460);
    expect((await fake.writes()).map((w) => w.status)).toEqual(['held']);
    // A second edit while write 1 is held: its flush only marks `again`.
    await tb.page.keyboard.type('y');
    await tb.tick(460);
    await tb.leaveField();
    await fake.holdWrites(false); // later writes go through at once

    await tb.deleteBoard('Alpha');
    await tb.tick(200);
    // The delete is still waiting: nothing but write 1 was sent.
    expect((await fake.writes()).map((w) => [w.op, w.path, w.status])).toEqual([
      ['set', 'boards/alpha', 'held'],
    ]);
    await expect(tb.boardName).toHaveText('Alpha');

    expect(await fake.releaseWrites()).toBe(1);
    await tb.tick(200);
    await expect(tb.boardName).toHaveText('Beta');
    await tb.tick(1_000);
    expect((await fake.writes()).map((w) => [w.op, w.path, w.status])).toEqual([
      ['set', 'boards/alpha', 'confirmed'],
      ['set', 'boards/alpha', 'confirmed'],
      ['delete', 'boards/alpha', 'confirmed'],
    ]);
    // The follow-up carried the second edit, and the delete came after it.
    tb.expectDoc(
      (await fake.writes())[1]?.body,
      boardDoc('Alpha', 1, [cardDoc('a1', 1, 0, 0, 'First xy')]),
    );
    tb.expectDoc(await fake.serverDocs('boards'), { beta });
    expect(await tb.boardNames()).toEqual(['Beta']);
  });

  // v1 flush's `finally` starts the follow-up write (`again`) before it looks
  // at a parked remote body. When the write in flight fails, deleteBoard has
  // already cleared `dirty`, so applying the remote body first would make the
  // follow-up a no-op (the body equals lastSavedJson) and lose the local edit.
  test('a failed write with a follow-up still sends it before a parked remote body is applied', async ({
    tb,
  }) => {
    const fake = await tb.boot({
      clock: 'manual',
      claude: { db: { docs: twoBoards, writes: 'hold' } },
    });
    await tb.tick(50);
    await tb.waitForLoad();
    await tb.typeTitle('a1', ' x');
    await tb.tick(460);
    await tb.page.keyboard.type('y');
    await tb.tick(460);
    await tb.leaveField();
    expect((await fake.writes()).map((w) => w.status)).toEqual(['held']);
    // Parked: the board is dirty and a write is in flight.
    await fake.remoteSet(
      'boards/alpha',
      boardDoc('Alpha', 1, [cardDoc('a1', 1, 0, 0, 'First remote')]),
    );
    await fake.holdWrites(false);
    await fake.failNext({ op: 'db.set', code: 'unavailable', at: 'commit' });

    await tb.deleteBoard('Alpha');
    await tb.tick(200);
    expect(await fake.releaseWrites()).toBe(1);
    await tb.tick(200);
    await expect(tb.boardName).toHaveText('Beta');
    await tb.tick(1_000);
    expect((await fake.writes()).map((w) => [w.op, w.path, w.status])).toEqual([
      ['set', 'boards/alpha', 'failed'],
      ['set', 'boards/alpha', 'confirmed'],
      ['delete', 'boards/alpha', 'confirmed'],
    ]);
    tb.expectDoc(
      (await fake.writes())[1]?.body,
      boardDoc('Alpha', 1, [cardDoc('a1', 1, 0, 0, 'First xy')]),
    );
    tb.expectDoc(await fake.serverDocs('boards'), { beta });
    expect(await tb.boardNames()).toEqual(['Beta']);
  });

  // v1 renderBoardUI returns early while the rename input has focus, so a save
  // ending or a remote snapshot does not replace the input under the cursor.
  test('a save ending does not replace the rename input being typed in', async ({ tb, page }) => {
    const fake = await tb.boot({
      clock: 'manual',
      claude: { db: { docs: twoBoards, writes: 'hold' } },
    });
    await tb.tick(50);
    await tb.waitForLoad();
    await tb.typeTitle('a1', ' x');
    await tb.tick(460);
    await tb.leaveField();
    expect((await fake.writes()).map((w) => w.status)).toEqual(['held']);

    await tb.openBoardPanel();
    await tb.boardRow('Beta').locator('.row-btn:not(.del)').click();
    await tb.tick(50); // v1 focuses the input in a timer
    const input = page.locator('#rename-beta');
    await expect(input).toBeFocused();
    await input.fill('Beta typed');

    // The write ends: flush calls renderBoardUI.
    expect(await fake.releaseWrites()).toBe(1);
    await tb.tick(50);
    await expect
      .poll(async () => (await fake.writes()).map((w) => w.status))
      .toEqual(['confirmed']);
    await expect(tb.status).toHaveText(STATUS.saved);
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Beta typed');
    await expect(page.locator('#rename-beta')).toHaveCount(1);
    tb.expectDoc(await fake.serverDoc('boards/beta'), beta);
  });

  test('a remote snapshot does not replace the rename input being typed in', async ({
    tb,
    page,
  }) => {
    const fake = await tb.boot({ claude: { db: { docs: twoBoards } } });
    await tb.openBoardPanel();
    await tb.boardRow('Beta').locator('.row-btn:not(.del)').click();
    const input = page.locator('#rename-beta');
    await expect(input).toBeFocused();
    await input.fill('Beta typed');

    // Another viewer adds a board: v1's listener re-renders the board list.
    const gamma = boardDoc('Gamma', 3, [cardDoc('g1', 1, 0, 0, 'Third')]);
    await fake.remoteSet('boards/gamma', gamma);
    await expect.poll(async () => (await fake.deliveries()).length).toBeGreaterThan(0);
    await fake.settle();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('Beta typed');
    await expect(page.locator('#board-count')).toHaveText('2 boards');

    // Submitting still renames, and the list then shows the new board too.
    await input.press('Enter');
    await tb.expectSaved(
      'beta',
      boardDoc('Beta typed', 2, [cardDoc('b1', 1, 40, 40, 'Second'), cardDoc('b2', 2, 400, 40)]),
    );
    await expect(page.locator('#board-count')).toHaveText('3 boards');
  });
});

test.describe('hash navigation', () => {
  test('#b-<id> opens that board; unknown ids are ignored', async ({ tb, page }) => {
    const fake = await tb.boot({ claude: { db: { docs: twoBoards } } });
    await expect(tb.boardName).toHaveText('Alpha');
    await tb.navigateHash('b-beta');
    await expect(tb.boardName).toHaveText('Beta');
    await expect(tb.title('b1')).toHaveValue('Second');
    expect(await tb.localItem(KEYS.last)).toBe('beta');

    await tb.navigateHash('b-nope');
    expect(await hash(page)).toBe('#b-nope'); // left as typed; nothing reopens
    await expect(tb.boardName).toHaveText('Beta');
    await expect(tb.title('b1')).toHaveValue('Second');
    await tb.navigateHash('b-alpha');
    await expect(tb.boardName).toHaveText('Alpha');
    expect(await fake.writes()).toEqual([]);
  });
});

test.describe('the last board is remembered across reloads', () => {
  test('db', async ({ tb }) => {
    await tb.boot({ claude: { db: { docs: twoBoards } } });
    await tb.switchBoard('Beta');
    await expect(tb.boardName).toHaveText('Beta');
    await tb.goto(); // no hash: only tether-last-board says which board
    await expect(tb.boardName).toHaveText('Beta');
    await expect(tb.title('b1')).toHaveValue('Second');
  });

  test('local', async ({ tb }) => {
    await tb.boot({
      claude: { absent: true },
      localStorage: { [KEYS.boards]: JSON.stringify({ boards: { alpha, beta } }) },
    });
    await tb.switchBoard('Beta');
    await expect(tb.boardName).toHaveText('Beta');
    await tb.goto();
    await expect(tb.boardName).toHaveText('Beta');
    expect(await tb.localItem(KEYS.last)).toBe('beta');
  });
});
