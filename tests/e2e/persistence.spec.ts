// Persistence: the debounced save and the whole document it writes, reloads,
// the save status sequence, and save / listener errors (v1-map §2.2, T1-T3).
import { boardDoc, cardDoc, expect, FIXED_NOW, KEYS, STATUS, test } from './fixtures';

const alpha = boardDoc('Alpha', 1, [cardDoc('a1', 1, 0, 0, 'First')]);
const alphaEdited = boardDoc('Alpha', 1, [cardDoc('a1', 1, 0, 0, 'First x')]);

test.describe('the debounced save', () => {
  test('waits 450 ms after the last edit, then writes the whole board', async ({ tb }) => {
    const fake = await tb.boot({ clock: 'manual' });
    await tb.tick(50);
    await tb.waitForLoad();
    const card = await tb.createCardAt(400, 400);
    await tb.typeTitle(card.id, 'Hi');
    await expect(tb.status).toHaveText(STATUS.saving);
    await tb.tick(449);
    expect(await fake.writes()).toEqual([]);
    await tb.tick(1);
    expect((await fake.writes()).map((w) => w.status)).toEqual(['pending']);
    await tb.tick(10);
    // The board was created quietly 1 ms into the run (the fake answers use()
    // and the first snapshots on zero-delay timers).
    const doc = boardDoc('My first board', FIXED_NOW + 1, [cardDoc(card.id, 1, -240, 76, 'Hi')]);
    expect(await fake.writes()).toEqual([
      {
        seq: 1,
        op: 'set',
        path: 'boards/' + tb.ids[0],
        body: doc,
        status: 'confirmed',
        overlapped: false,
      },
    ]);
    tb.expectDoc(await fake.serverDoc('boards/' + tb.ids[0]), doc);
    await expect(tb.status).toHaveText(STATUS.saved);
  });

  test('saves cards and a connection as one whole document', async ({ tb }) => {
    const fake = await tb.boot();
    const a = await tb.createCardAt(400, 400);
    await tb.typeTitle(a.id, 'Cause');
    const b = await tb.createCardAt(900, 300);
    await tb.typeTitle(b.id, 'Effect');
    await tb.leaveField();
    await tb.connect(a.id, b.id, 'right');
    await expect(tb.page.locator('#links-back .link-hit')).toHaveCount(1);
    const link = tb.ids[3];
    // Dropped on the middle of the target: its nearest side is the top.
    await tb.expectSaved(
      tb.ids[0],
      boardDoc(
        'My first board',
        FIXED_NOW,
        [cardDoc(a.id, 1, -240, 76, 'Cause'), cardDoc(b.id, 2, 260, -24, 'Effect')],
        { links: [{ id: link, a: a.id, b: b.id, dir: 'forward', as: 'right', bs: 'top' }] },
      ),
    );
    await tb.waitForSaved();
    expect((await fake.writes()).every((w) => w.status === 'confirmed' && !w.overlapped)).toBe(
      true,
    );
  });

  test('status sequence: Saved, Saving… while the write is in flight, Saved', async ({ tb }) => {
    const fake = await tb.boot({ claude: { db: { writes: 'hold' } } });
    await tb.act('#new-card');
    await expect(tb.status).toHaveText(STATUS.saving);
    await expect(tb.status).toHaveAttribute('data-kind', 'saving');
    await expect.poll(async () => (await fake.writes()).map((w) => w.status)).toEqual(['held']);
    await expect(tb.status).toHaveText(STATUS.saving);
    expect(await fake.releaseWrites()).toBe(1);
    await expect(tb.status).toHaveText(STATUS.saved);
    await expect(tb.status).toHaveAttribute('data-kind', 'saved');
    expect(await tb.statusLog()).toEqual([
      STATUS.opening,
      STATUS.loading,
      STATUS.saved,
      STATUS.saving,
      STATUS.saved,
    ]);
  });

  test('local mode status sequence', async ({ tb }) => {
    await tb.boot({ claude: { absent: true } });
    await tb.act('#new-card');
    await tb.waitForSaved();
    expect(await tb.statusLog()).toEqual([
      STATUS.opening,
      STATUS.savedLocal,
      STATUS.saving,
      STATUS.savedLocal,
    ]);
  });
});

test.describe('reload', () => {
  test('db: edit, reload, the board is still there', async ({ tb, page }) => {
    const fake = await tb.boot({ claude: { db: { docs: { 'boards/alpha': alpha } } } });
    await tb.typeTitle('a1', ' x');
    await tb.expectSaved('alpha', alphaEdited);
    await tb.waitForSaved();

    await tb.reload();
    await expect(tb.boardName).toHaveText('Alpha');
    await expect(tb.title('a1')).toHaveValue('First x');
    await expect(tb.status).toHaveText(STATUS.saved);
    tb.expectDoc(await fake.serverDocs('boards'), { alpha: alphaEdited });
    expect(await fake.writes()).toEqual([]); // opening a board writes nothing
    await expect(page.locator('#undo')).toBeDisabled(); // history starts afresh
  });

  test('local: edit, reload, the board is still there', async ({ tb }) => {
    await tb.boot({
      claude: { absent: true },
      localStorage: { [KEYS.boards]: JSON.stringify({ boards: { alpha } }) },
    });
    await tb.typeTitle('a1', ' x');
    await tb.waitForSaved();
    const saved = JSON.stringify({ boards: { alpha: alphaEdited } });
    expect(await tb.localItem(KEYS.boards)).toBe(saved);

    await tb.reload();
    await expect(tb.boardName).toHaveText('Alpha');
    await expect(tb.title('a1')).toHaveValue('First x');
    await expect(tb.status).toHaveText(STATUS.savedLocal);
    expect(await tb.localItem(KEYS.boards)).toBe(saved);
  });
});

test.describe('what gets written', () => {
  test('an edit that restores the saved state writes nothing', async ({ tb }) => {
    const fake = await tb.boot({
      clock: 'manual',
      claude: { db: { docs: { 'boards/alpha': alpha } } },
    });
    await tb.tick(50);
    await tb.waitForLoad();
    await tb.typeTitle('a1', 'z');
    await tb.page.keyboard.press('Backspace');
    await expect(tb.status).toHaveText(STATUS.saving);
    await tb.tick(460);
    await tb.tick(1_000);
    expect(await fake.writes()).toEqual([]);
    await expect(tb.status).toHaveText(STATUS.saved);
    expect(await tb.statusLog()).toEqual([
      STATUS.opening,
      STATUS.loading,
      STATUS.saved,
      STATUS.saving,
      STATUS.saved,
    ]);
  });

  test('an edit made during a write is saved by a follow-up write, retried if it fails', async ({
    tb,
  }) => {
    const fake = await tb.boot({
      clock: 'manual',
      claude: { db: { docs: { 'boards/alpha': alpha }, writes: 'hold' } },
    });
    await tb.tick(50);
    await tb.waitForLoad();
    await tb.typeTitle('a1', ' x');
    await tb.tick(460);
    expect((await fake.writes()).map((w) => w.status)).toEqual(['held']);

    // Edit again while write 1 is in flight: flush only marks `again`.
    await tb.page.keyboard.type('y');
    await tb.tick(460);
    expect(await fake.writes()).toHaveLength(1);

    // Write 1 ends; v1 keeps the board dirty (`dirty = again`) and writes again.
    expect(await fake.releaseWrites()).toBe(1);
    await expect
      .poll(async () => (await fake.writes()).map((w) => w.status))
      .toEqual(['confirmed', 'held']);

    // Write 2 fails at commit; the retry must still find the board dirty.
    await fake.failNext({ op: 'db.set', code: 'unavailable', at: 'commit' });
    await fake.holdWrites(false);
    expect(await fake.releaseWrites()).toBe(1);
    await expect(tb.status).toHaveText(STATUS.retrying);
    await tb.tick(3_100);
    const xy = boardDoc('Alpha', 1, [cardDoc('a1', 1, 0, 0, 'First xy')]);
    tb.expectDoc(
      (await fake.writes()).map((w) => [w.status, w.body]),
      [
        ['confirmed', alphaEdited],
        ['failed', xy],
        ['confirmed', xy],
      ],
    );
    tb.expectDoc(await fake.serverDoc('boards/alpha'), xy);
    await expect(tb.status).toHaveText(STATUS.saved);
  });
});

test.describe('save errors', () => {
  // Math.random is pinned (`random: { fixed }`), so v1's retry delay,
  // 1500 + random * 1500 ms, is exact: 1500 ms for 0, ~3000 ms for 0.9999.
  const retryCases = [
    { at: 'call', random: 0 },
    { at: 'commit', random: 0 },
    { at: 'call', random: 0.9999 },
  ] as const;
  for (const { at, random } of retryCases) {
    const delay = 1500 + random * 1500;
    test(`a transient error (at ${at}) retries after ${Math.round(delay)} ms (random ${random})`, async ({
      tb,
    }) => {
      const fake = await tb.boot({
        clock: 'manual',
        random: { fixed: random },
        claude: { db: { docs: { 'boards/alpha': alpha } } },
      });
      await tb.tick(50);
      await tb.waitForLoad();
      await fake.failNext({ op: 'db.set', code: 'unavailable', at });
      await tb.typeTitle('a1', ' x');
      await tb.tick(460); // the write fails ~450 ms in, so ~10 ms ago
      await expect(tb.status).toHaveText(STATUS.retrying);
      await expect(tb.status).toHaveAttribute('data-kind', 'error');
      const failed = {
        seq: 1,
        op: 'set',
        path: 'boards/alpha',
        body: at === 'call' ? null : alphaEdited,
        status: 'failed',
        error: 'unavailable',
        overlapped: false,
      };
      expect(await fake.writes()).toEqual([failed]);
      tb.expectDoc(await fake.serverDoc('boards/alpha'), alpha);

      await tb.tick(Math.floor(delay) - 20); // ~10 ms before the retry is due
      expect(await fake.writes()).toHaveLength(1);
      await tb.tick(40); // ~30 ms after
      expect(await fake.writes()).toEqual([
        failed,
        {
          seq: 2,
          op: 'set',
          path: 'boards/alpha',
          body: alphaEdited,
          status: 'confirmed',
          overlapped: false,
        },
      ]);
      tb.expectDoc(await fake.serverDoc('boards/alpha'), alphaEdited);
      await expect(tb.status).toHaveText(STATUS.saved);
      expect(await tb.statusLog()).toEqual([
        STATUS.opening,
        STATUS.loading,
        STATUS.saved,
        STATUS.saving,
        STATUS.retrying,
        STATUS.saved,
      ]);
    });
  }

  test('quota_exceeded shows "Board is too large to save" and does not retry', async ({ tb }) => {
    const fake = await tb.boot({
      clock: 'manual',
      claude: { db: { docs: { 'boards/alpha': alpha } } },
    });
    await tb.tick(50);
    await tb.waitForLoad();
    await fake.failNext({ op: 'db.set', code: 'quota_exceeded' });
    await tb.typeTitle('a1', ' x');
    await tb.tick(460);
    await expect(tb.status).toHaveText(STATUS.tooLarge);
    await expect(tb.status).toHaveAttribute('data-kind', 'error');
    await tb.tick(10_000);
    expect((await fake.writes()).map((w) => [w.status, w.error])).toEqual([
      ['failed', 'quota_exceeded'],
    ]);
    tb.expectDoc(await fake.serverDoc('boards/alpha'), alpha);
    await expect(tb.status).toHaveText(STATUS.tooLarge);
    await tb.expectEditable();
  });

  for (const code of ['revoked', 'not_granted', 'invalid_argument'] as const) {
    test(`${code} switches to view-only`, async ({ tb, page }) => {
      const fake = await tb.boot({ claude: { db: { docs: { 'boards/alpha': alpha } } } });
      await fake.failNext({ op: 'db.set', code });
      await tb.typeTitle('a1', ' x');
      await tb.expectViewOnly();
      expect((await fake.writes()).map((w) => [w.status, w.error])).toEqual([['failed', code]]);
      tb.expectDoc(await fake.serverDoc('boards/alpha'), alpha);
      expect(await tb.statusLog()).toEqual([
        STATUS.opening,
        STATUS.loading,
        STATUS.saved,
        STATUS.saving,
        STATUS.viewOnly,
      ]);

      // Nothing can be created, edited or deleted any more.
      await page.mouse.dblclick(400, 400);
      await page.keyboard.press('n');
      await tb.selectCard('a1');
      await expect(tb.card('a1')).toHaveClass(/\bselected\b/);
      await page.keyboard.press('Delete');
      await expect(tb.cards).toHaveCount(1);
      await expect(tb.title('a1')).toHaveValue('First x');
      await tb.openBoardPanel();
      await expect(tb.boardRow('Alpha').locator('.row-btn')).toHaveCount(0);
      await expect(page.locator('#board-new')).toBeHidden();
      expect(await fake.writes()).toHaveLength(1);
    });
  }

  // bugs.md bug 3: a document over 256 KiB is rejected with
  // invalid_argument, which v1 treats like lost permission (view-only)
  // instead of "Board is too large to save".
  test('a board over 256 KiB goes view-only (bug 3)', async ({ tb }) => {
    const fake = await tb.boot({ claude: { db: { docs: { 'boards/alpha': alpha } } } });
    await tb.title('a1').fill('x'.repeat(270_000));
    await tb.expectViewOnly();
    expect((await fake.writes()).map((w) => [w.status, w.error])).toEqual([
      ['failed', 'invalid_argument'],
    ]);
    tb.expectDoc(await fake.serverDoc('boards/alpha'), alpha);
  });

  // Suspected v1 bug #19 (logged by the orchestrator; not in bugs.md
  // yet): the first save of a never-saved board fails at commit, the store
  // rolls the pending document back, and the snapshot handler takes the board
  // for one deleted by another viewer. v1 drops it, edits included, and opens
  // a new empty "Untitled board". Relies on the fake's assumption that a
  // failed commit is rolled back from the page's view.
  for (const code of ['unavailable', 'revoked'] as const) {
    test(`a ${code} commit failure on a never-saved board loses it (v1 behaviour)`, async ({
      tb,
      page,
    }) => {
      const fake = await tb.boot({ clock: 'manual' });
      await tb.tick(50);
      await tb.waitForLoad();
      await fake.failNext({ op: 'db.set', code, at: 'commit' });
      await tb.act('#new-card');
      await expect(tb.cards).toHaveCount(1);
      await tb.tick(460);
      // The rollback snapshot arrives while the failed write is still in
      // flight; opening the replacement board waits for it (flushNow polls
      // every 40 ms).
      await tb.tick(100);
      await expect(tb.boardName).toHaveText('Untitled board');
      await expect(tb.cards).toHaveCount(0);
      expect(await page.evaluate(() => location.hash)).toBe('#b-' + tb.ids[2]);
      await tb.tick(5_000);
      expect((await fake.writes()).map((w) => [w.path, w.status, w.error])).toEqual([
        ['boards/' + tb.ids[0], 'failed', code],
      ]);
      expect(await fake.serverDocs('boards')).toEqual({});
      // unavailable: stuck on "Not saved, retrying" although nothing will
      // retry. revoked (the likely production trigger, like not_granted or
      // invalid_argument): view-only, with the board already gone.
      if (code === 'revoked') await tb.expectViewOnly();
      else await expect(tb.status).toHaveText(STATUS.retrying);
      await tb.openBoardPanel();
      expect(await tb.boardNames()).toEqual(['Untitled board']);
    });
  }
});

test.describe('listener errors after load', () => {
  test('a terminal snapshot error shows "Live sync stopped"; saving still works', async ({
    tb,
  }) => {
    const fake = await tb.boot({ claude: { db: { docs: { 'boards/alpha': alpha } } } });
    // Four listeners: the board list, the groupings, the links between boards and the open board's change inbox.
    expect(await fake.failListeners('unavailable')).toBe(4);
    await expect(tb.status).toHaveText(STATUS.syncStopped);
    await expect(tb.status).toHaveAttribute('data-kind', 'error');
    await tb.expectEditable();

    // Other viewers' writes no longer arrive.
    await fake.remoteSet('boards/alpha', boardDoc('Alpha', 1, [cardDoc('a1', 1, 0, 0, 'Remote')]));
    await expect(tb.title('a1')).toHaveValue('First');

    // The page's own saves still go through (over the remote write it never
    // saw), and the status says so.
    await tb.typeTitle('a1', ' x');
    await tb.expectSaved('alpha', alphaEdited);
    await expect(tb.status).toHaveText(STATUS.saved);
  });

  for (const code of ['revoked', 'not_granted'] as const) {
    test(`a ${code} listener error switches to view-only`, async ({ tb }) => {
      const fake = await tb.boot({ claude: { db: { docs: { 'boards/alpha': alpha } } } });
      // Four listeners: the board list, the groupings, the links between boards and the open board's change inbox.
      expect(await fake.failListeners(code)).toBe(4);
      await tb.expectViewOnly();
      expect(await fake.writes()).toEqual([]);
    });
  }

  test('revoke(): the listener ends and the page goes view-only', async ({ tb }) => {
    const fake = await tb.boot({ claude: { db: { docs: { 'boards/alpha': alpha } } } });
    await fake.revoke();
    await tb.expectViewOnly();
    expect(await fake.writes()).toEqual([]);
  });
});
