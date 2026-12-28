// Boot: local mode, migration from the old single-board key, db mode with an
// empty or filled store, which board opens first, the 10 s loading note, and
// the fallbacks to local mode (v1-map §5).
import { boardDoc, cardDoc, expect, FIXED_NOW, KEYS, STATUS, test } from './fixtures';

const alpha = boardDoc('Alpha', 1, [cardDoc('a1', 1, 0, 0, 'First')]);
const beta = boardDoc('Beta', 2, [cardDoc('b1', 1, 40, 40, 'Second')]);
const twoBoards = { 'boards/alpha': alpha, 'boards/beta': beta };

// With no cards and no saved view, v1 centres the empty board: fitAll() puts
// the world origin at (W/2 - 132, H/2 - 60) for the 1280 x 720 viewport.
const EMPTY_VIEW = '{"x":508,"y":300,"k":1}';

test.describe('local mode (no window.claude)', () => {
  test('first run creates "My first board" without saving it', async ({ tb, page }) => {
    await tb.boot({ claude: { absent: true } });
    const id = tb.ids[0];

    await expect(tb.status).toHaveText(STATUS.savedLocal);
    await expect(tb.status).toHaveAttribute('data-kind', 'saved');
    await expect(tb.boardName).toHaveText('My first board');
    await expect(page.locator('#board-btn')).toHaveAttribute(
      'title',
      'Board: My first board (switch board)',
    );
    await expect(page.locator('#empty')).toBeVisible();
    await expect(page.locator('#empty-title')).toHaveText('Start “My first board”');
    for (const s of ['#new-card', '#tidy', '#add-frame', '#add-image']) {
      await expect(page.locator(s)).toBeEnabled();
    }
    await expect(page.locator('#undo')).toBeDisabled();
    await expect(page.locator('#redo')).toBeDisabled();
    expect(await page.evaluate(() => location.hash)).toBe('#b-' + id);
    expect(await tb.statusLog()).toEqual([STATUS.opening, STATUS.savedLocal]);

    // Created quietly: nothing saved until the first edit. Only the last-board
    // pointer and (300 ms later) the view are stored.
    await expect.poll(() => tb.localKeys()).toEqual([KEYS.last, KEYS.viewPrefix + id]);
    expect(await tb.localItem(KEYS.last)).toBe(id);
    expect(await tb.localItem(KEYS.viewPrefix + id)).toBe(EMPTY_VIEW);
    expect(await tb.localItem(KEYS.boards)).toBeNull();

    // The first edit saves the whole store.
    await tb.act('#new-card');
    await tb.waitForSaved();
    tb.expectDoc(JSON.parse((await tb.localItem(KEYS.boards)) ?? 'null'), {
      boards: { [id]: boardDoc('My first board', FIXED_NOW, [cardDoc(tb.ids[1], 1, 0, 10)]) },
    });
  });

  test('migrates the old tether-board-v1 board into board "main"', async ({ tb, page }) => {
    const old = {
      cards: [
        { id: 'c1', x: 10.4, y: 20, title: 'Old card', tags: [{ id: 't1', label: 'risk' }] },
        { id: 'c2', x: 300, y: 20, title: 'Other', done: 1 },
      ],
      links: [{ id: 'l1', a: 'c1', b: 'c2', dir: 'forward' }],
    };
    const oldRaw = JSON.stringify(old);
    await tb.boot({ claude: { absent: true }, localStorage: { [KEYS.oldBoard]: oldRaw } });

    await expect(tb.boardName).toHaveText('My board');
    await expect(tb.title('c1')).toHaveValue('Old card');
    await expect(tb.title('c2')).toHaveValue('Other');
    await expect(tb.card('c2')).toHaveClass(/\bdone\b/);
    await expect(tb.card('c1').locator('.type-row .tag')).toHaveText('Risk');
    expect(await page.evaluate(() => location.hash)).toBe('#b-main');
    expect(await tb.localItem(KEYS.last)).toBe('main');
    // In memory only until the first edit.
    expect(await tb.localItem(KEYS.boards)).toBeNull();

    await tb.typeTitle('c1', '!');
    await tb.waitForSaved();
    tb.expectDoc(JSON.parse((await tb.localItem(KEYS.boards)) ?? 'null'), {
      boards: {
        main: boardDoc(
          'My board',
          0,
          [
            cardDoc('c1', 1, 10, 20, 'Old card!', {
              tags: [{ id: 't1', prop: 'type', label: 'Risk', color: '#d27b2d' }],
            }),
            cardDoc('c2', 2, 300, 20, 'Other', { done: true }),
          ],
          // Sides are filled in by the first render (v1-map T9) and saved with
          // the next edit.
          { links: [{ id: 'l1', a: 'c1', b: 'c2', dir: 'forward', as: 'right', bs: 'left' }] },
        ),
      },
    });
    // v1 never deletes or rewrites the old key.
    expect(await tb.localItem(KEYS.oldBoard)).toBe(oldRaw);
  });

  test('an old board without cards is not migrated', async ({ tb }) => {
    await tb.boot({
      claude: { absent: true },
      localStorage: { [KEYS.oldBoard]: JSON.stringify({ cards: [], links: [] }) },
    });
    await expect(tb.boardName).toHaveText('My first board');
    expect(await tb.localItem(KEYS.last)).toBe(tb.ids[0]);
  });

  test('an existing tether-boards-v2 store wins over the old key', async ({ tb }) => {
    const store = JSON.stringify({ boards: { alpha, beta } });
    await tb.boot({
      claude: { absent: true },
      localStorage: {
        [KEYS.boards]: store,
        [KEYS.oldBoard]: JSON.stringify({ cards: [{ id: 'x', title: 'Old' }] }),
      },
    });
    await expect(tb.boardName).toHaveText('Alpha');
    await expect(tb.title('a1')).toHaveValue('First');
    await expect(tb.card('x')).toHaveCount(0);
    expect(await tb.localItem(KEYS.boards)).toBe(store);
  });
});

test.describe('db mode', () => {
  test('an empty store: "My first board", created without a write', async ({ tb, page }) => {
    const fake = await tb.boot();
    await expect(tb.status).toHaveText(STATUS.saved);
    await expect(tb.status).toHaveAttribute('data-kind', 'saved');
    await expect(tb.boardName).toHaveText('My first board');
    await expect(page.locator('#empty')).toBeVisible();
    expect(await page.evaluate(() => location.hash)).toBe('#b-' + tb.ids[0]);
    expect(await tb.statusLog()).toEqual([STATUS.opening, STATUS.loading, STATUS.saved]);
    expect(await fake.useCalls()).toEqual(['desktop', 'downloads', 'assets', 'db']);
    // The empty cached snapshot is ignored; the confirmed one loads the board.
    const boards = (await fake.deliveries()).filter(
      (d) => 'collection' in d && d.collection === 'boards',
    );
    expect(boards).toEqual([
      {
        listener: 1,
        kind: 'snapshot',
        collection: 'boards',
        fromCache: true,
        hasPendingWrites: false,
        ids: [],
      },
      {
        listener: 1,
        kind: 'snapshot',
        collection: 'boards',
        fromCache: false,
        hasPendingWrites: false,
        ids: [],
      },
    ]);
    expect(await fake.writes()).toEqual([]);
    expect(await fake.serverDocs('boards')).toEqual({});
    expect(await tb.localItem(KEYS.last)).toBe(tb.ids[0]);
    expect(await tb.localItem(KEYS.boards)).toBeNull();
  });

  test('existing boards: the oldest opens when nothing points elsewhere', async ({ tb, page }) => {
    const fake = await tb.boot({ claude: { db: { docs: twoBoards } } });
    await expect(tb.boardName).toHaveText('Alpha');
    await expect(tb.status).toHaveText(STATUS.saved);
    await expect(tb.title('a1')).toHaveValue('First');
    await expect(tb.cards).toHaveCount(1);
    await expect(page.locator('#empty')).toBeHidden();
    expect(await page.evaluate(() => location.hash)).toBe('#b-alpha');
    expect(await tb.localItem(KEYS.last)).toBe('alpha');
    expect(await fake.writes()).toEqual([]);
    tb.expectDoc(await fake.serverDocs('boards'), { alpha, beta });
  });

  test('existing boards: tether-last-board picks the board', async ({ tb }) => {
    const fake = await tb.boot({
      claude: { db: { docs: twoBoards } },
      localStorage: { [KEYS.last]: 'beta' },
    });
    await expect(tb.boardName).toHaveText('Beta');
    await expect(tb.title('b1')).toHaveValue('Second');
    expect(await fake.writes()).toEqual([]);
  });

  test('existing boards: a #b-<id> hash wins over tether-last-board', async ({ tb, page }) => {
    await tb.boot({
      claude: { db: { docs: twoBoards } },
      localStorage: { [KEYS.last]: 'alpha' },
      hash: 'b-beta',
    });
    await expect(tb.boardName).toHaveText('Beta');
    expect(await page.evaluate(() => location.hash)).toBe('#b-beta');
    expect(await tb.localItem(KEYS.last)).toBe('beta');
  });

  test('existing boards: an unknown hash falls back to tether-last-board', async ({ tb, page }) => {
    await tb.boot({
      claude: { db: { docs: twoBoards } },
      localStorage: { [KEYS.last]: 'beta' },
      hash: 'b-nope',
    });
    await expect(tb.boardName).toHaveText('Beta');
    expect(await page.evaluate(() => location.hash)).toBe('#b-beta');
  });

  test('ids with _ and - open from the hash; names are trimmed and cut to 80', async ({
    tb,
    page,
  }) => {
    const long = 'L'.repeat(90);
    await tb.boot({
      claude: {
        db: {
          docs: {
            'boards/alpha': alpha,
            'boards/b_x-1': boardDoc('  Padded  ', 3, [cardDoc('p1', 1, 0, 0, 'Pad')]),
            'boards/long': boardDoc(long, 4),
          },
        },
      },
      localStorage: { [KEYS.last]: 'alpha' },
      hash: 'b-b_x-1',
    });
    await expect(tb.boardName).toHaveText('Padded');
    await expect(tb.title('p1')).toHaveValue('Pad');
    expect(await page.evaluate(() => location.hash)).toBe('#b-b_x-1');
    expect(await tb.localItem(KEYS.last)).toBe('b_x-1');
    await tb.openBoardPanel();
    expect(await tb.boardNames()).toEqual(['Alpha', 'Padded', 'L'.repeat(80)]);
    await tb.closeBoardPanel();

    // The next save writes the cleaned name.
    await tb.typeTitle('p1', '!');
    await tb.expectSaved('b_x-1', boardDoc('Padded', 3, [cardDoc('p1', 1, 0, 0, 'Pad!')]));
  });

  test('a store that never answers shows the 10 s note, then loads', async ({ tb, page }) => {
    const fake = await tb.boot({
      clock: 'manual',
      claude: { db: { cache: 'none', confirm: 'never' } },
    });
    await tb.tick(9_999);
    await expect(tb.status).toHaveText(STATUS.loading);
    await expect(tb.boardName).toHaveText('Boards');
    await expect(page.locator('#new-card')).toBeDisabled();
    await tb.tick(1);
    await expect(tb.status).toHaveText(STATUS.unreachable);
    await expect(tb.status).toHaveAttribute('data-kind', 'warn');

    await fake.confirm();
    await tb.tick(50);
    await expect(tb.status).toHaveText(STATUS.saved);
    await expect(tb.boardName).toHaveText('My first board');
    await expect(page.locator('#new-card')).toBeEnabled();
    expect(await tb.statusLog()).toEqual([
      STATUS.opening,
      STATUS.loading,
      STATUS.unreachable,
      STATUS.saved,
    ]);
  });

  test('loaded from the cache but never confirmed: "May be out of date"', async ({ tb }) => {
    const fake = await tb.boot({
      clock: 'manual',
      claude: { db: { docs: twoBoards, confirm: 'never' } },
    });
    await tb.tick(50);
    await expect(tb.boardName).toHaveText('Alpha');
    await expect(tb.status).toHaveText(STATUS.saved);
    await tb.tick(10_000);
    await expect(tb.status).toHaveText(STATUS.outOfDate);
    await expect(tb.status).toHaveAttribute('data-kind', 'warn');
    // The confirmed snapshot clears the warning.
    await fake.confirm();
    await expect(tb.status).toHaveText(STATUS.saved);
    expect(await tb.statusLog()).toEqual([
      STATUS.opening,
      STATUS.loading,
      STATUS.saved,
      STATUS.outOfDate,
      STATUS.saved,
    ]);
  });
});

test.describe('fallback to local mode', () => {
  test('use("db") resolving null runs on localStorage', async ({ tb }) => {
    const fake = await tb.boot({ claude: { capabilities: { db: null } } });
    await expect(tb.status).toHaveText(STATUS.savedLocal);
    await expect(tb.boardName).toHaveText('My first board');
    expect(await tb.statusLog()).toEqual([STATUS.opening, STATUS.savedLocal]);

    await tb.act('#new-card');
    await tb.waitForSaved();
    expect(await fake.writes()).toEqual([]);
    tb.expectDoc(JSON.parse((await tb.localItem(KEYS.boards)) ?? 'null'), {
      boards: {
        [tb.ids[0]]: boardDoc('My first board', FIXED_NOW, [cardDoc(tb.ids[1], 1, 0, 10)]),
      },
    });
  });

  test('use("db") that no viewer answers falls back after 10 s', async ({ tb }) => {
    await tb.boot({ clock: 'manual', claude: { capabilities: { db: 'unanswered' } } });
    await tb.tick(9_999);
    await expect(tb.status).toHaveText(STATUS.opening);
    await tb.tick(1);
    await expect(tb.status).toHaveText(STATUS.savedLocal);
    await expect(tb.boardName).toHaveText('My first board');
  });

  test('a listener error before the first snapshot falls back to local', async ({ tb }) => {
    const fake = await tb.boot({ clock: 'manual', claude: { useDelayMs: { db: 100 } } });
    await fake.failNext({ op: 'db.onSnapshot', code: 'unavailable' });
    await tb.tick(200);
    await expect(tb.boardName).toHaveText('My first board');
    await expect(tb.status).toHaveText(STATUS.savedLocal);
    // startLocal() runs first; the error handler then reports the stopped
    // sync, and finishLoad's savedStatus (after an await) wins.
    expect(await tb.statusLog()).toEqual([
      STATUS.opening,
      STATUS.loading,
      STATUS.syncStopped,
      STATUS.savedLocal,
    ]);
  });
});
