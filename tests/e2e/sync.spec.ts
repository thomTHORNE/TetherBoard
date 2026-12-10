// Live sync: another viewer's writes, deferral while the user types or drags
// (v1-map T5-T10), a remote deletion of the open board, and how remote
// changes enter undo/redo (T8, T11).
//
// Every scenario runs under both commit orders of the fake
// (`confirmOrder`): whether the page's own `set()` resolves before or after
// the confirmed snapshot is not documented, and v1's undo history depends on
// it. v1 and dist must agree under each order.
//
// The store's snapshot bodies are deep-frozen (the fake's default), so these
// scenarios also check that dist (strict mode) never writes to remote data:
// any such write throws, and the error guard fails the test.
import { boardDoc, cardDoc, expect, FIXED_NOW, KEYS, STATUS, test, type Tether } from './fixtures';

const shared = boardDoc('Shared', 1, [
  cardDoc('c1', 1, 0, 0, 'One'),
  cardDoc('c2', 2, 400, 0, 'Two'),
]);
const other = boardDoc('Other', 2, [cardDoc('o1', 1, 0, 0, 'Elsewhere')]);

/** `shared` with card c1 and/or c2 retitled. */
const sharedWith = (t1 = 'One', t2 = 'Two', x1 = 0): ReturnType<typeof boardDoc> =>
  boardDoc('Shared', 1, [cardDoc('c1', 1, x1, 0, t1), cardDoc('c2', 2, 400, 0, t2)]);

/** Boots on board `shared` with a paused clock and lets the boot settle. */
async function bootShared(tb: Tether, docs: Record<string, ReturnType<typeof boardDoc>> = {}) {
  const fake = await tb.boot({
    clock: 'manual',
    claude: { db: { docs: { 'boards/shared': shared, ...docs } } },
    localStorage: { [KEYS.last]: 'shared' },
  });
  await tb.tick(50);
  await tb.waitForLoad();
  await expect(tb.boardName).toHaveText('Shared');
  return fake;
}

const titles = async (tb: Tether) => [
  await tb.title('c1').inputValue(),
  await tb.title('c2').inputValue(),
];

for (const confirmOrder of ['resolve-first', 'snapshot-first'] as const) {
  test.describe(`confirmOrder: ${confirmOrder}`, () => {
    test.use({ confirmOrder });

    test('a remote write from another viewer appears, and nothing is written back', async ({
      tb,
      page,
    }) => {
      const fake = await bootShared(tb);
      const remote = boardDoc('Shared (renamed)', 1, [
        cardDoc('c1', 1, 0, 0, 'One'),
        cardDoc('c2', 2, 400, 0, 'Two (remote)'),
        cardDoc('c3', 3, 0, 200, 'Three'),
      ]);
      await fake.remoteSet('boards/shared', remote);
      await expect(tb.boardName).toHaveText('Shared (renamed)');
      expect(await titles(tb)).toEqual(['One', 'Two (remote)']);
      await expect(tb.title('c3')).toHaveValue('Three');
      await expect(tb.cards).toHaveCount(3);
      await expect(tb.card('c3').locator('.card-num')).toHaveText('#3');
      // A remote change is undoable (histRemote).
      await expect(page.locator('#undo')).toBeEnabled();

      await tb.tick(1_000);
      expect(await fake.writes()).toEqual([]);
      tb.expectDoc(await fake.serverDoc('boards/shared'), remote);
      await expect(tb.status).toHaveText(STATUS.saved);
    });

    test('a remote deletion of a card removes its element at once, never as .leaving', async ({
      tb,
      page,
    }) => {
      const fake = await bootShared(tb);
      await fake.remoteSet(
        'boards/shared',
        boardDoc('Shared (renamed)', 1, [cardDoc('c1', 1, 0, 0, 'One')]),
      );
      // The clock is paused, so a delayed removal (a `leaving` class, then a
      // timeout) would still show here. Read once, with no retrying: the name
      // is rendered in the same task that applied the body.
      await expect(tb.boardName).toHaveText('Shared (renamed)');
      const dom = await page.evaluate(() => ({
        ids: [...document.querySelectorAll('#cards .card')].map(
          (el) => (el as HTMLElement).dataset.id,
        ),
        leaving: document.querySelectorAll('#cards .leaving').length,
        c2: document.getElementById('title-c2'),
      }));
      expect(dom).toEqual({ ids: ['c1'], leaving: 0, c2: null });
    });

    test('a remote write while typing is deferred until focus leaves, then applied', async ({
      tb,
    }) => {
      const fake = await bootShared(tb);
      await tb.typeTitle('c1', ' edited');
      await tb.tick(460);
      await tb.tick(10);
      const mine = sharedWith('One edited');
      tb.expectDoc(
        (await fake.writes()).map((w) => [w.status, w.body]),
        [['confirmed', mine]],
      );

      // Still focused in c1's title: another viewer, who saw the saved edit,
      // retitles c2.
      const remote = sharedWith('One edited', 'Two (remote)');
      await fake.remoteSet('boards/shared', remote);
      expect(await titles(tb)).toEqual(['One edited', 'Two']);
      await tb.tick(1_000);
      expect(await titles(tb)).toEqual(['One edited', 'Two']);

      await tb.leaveField(); // focusout → setTimeout(maybeApplyPending, 0)
      await tb.tick(1);
      expect(await titles(tb)).toEqual(['One edited', 'Two (remote)']);
      await expect(tb.title('c1')).not.toBeFocused();

      await tb.tick(1_000);
      expect(await fake.writes()).toHaveLength(1);
      tb.expectDoc(await fake.serverDoc('boards/shared'), remote);
    });

    test('a remote write while unsaved typing is overwritten by the local save', async ({ tb }) => {
      const fake = await bootShared(tb);
      await tb.typeTitle('c1', ' edited');
      await fake.remoteSet('boards/shared', sharedWith('One', 'Two (remote)'));
      expect(await titles(tb)).toEqual(['One edited', 'Two']);
      await tb.leaveField();
      await tb.tick(1);
      // Still dirty: the remote body stays parked.
      expect(await titles(tb)).toEqual(['One edited', 'Two']);

      // v1-map T10: the local save wins (last writer wins). With
      // resolve-first the parked remote body is applied after the write and
      // then replaced by the page's own confirmed write; either way the
      // remote change is gone.
      await tb.tick(460);
      await tb.tick(50);
      const mine = sharedWith('One edited');
      expect(await titles(tb)).toEqual(['One edited', 'Two']);
      tb.expectDoc(
        (await fake.writes()).map((w) => [w.status, w.body]),
        [['confirmed', mine]],
      );
      tb.expectDoc(await fake.serverDoc('boards/shared'), mine);
    });

    test('a remote write while the board is dirty, with nobody interacting, is parked', async ({
      tb,
    }) => {
      const fake = await bootShared(tb);
      await tb.dragCard('c1', 60, 0); // dropped: unsaved, nothing in progress
      await expect(tb.card('c1')).not.toHaveClass(/\bdragging\b/);
      await expect(tb.status).toHaveText(STATUS.saving);
      await fake.remoteSet('boards/shared', sharedWith('One', 'Two (remote)'));
      // Parked because the board is dirty: the moved card stays put.
      expect(await titles(tb)).toEqual(['One', 'Two']);
      await expect(tb.card('c1')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 60, 0)');

      await tb.tick(460);
      await tb.tick(50);
      const mine = sharedWith('One', 'Two', 60);
      await expect(tb.card('c1')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 60, 0)');
      expect(await titles(tb)).toEqual(['One', 'Two']);
      tb.expectDoc(
        (await fake.writes()).map((w) => [w.status, w.body]),
        [['confirmed', mine]],
      );
      tb.expectDoc(await fake.serverDoc('boards/shared'), mine);
    });

    test('a parked remote body is applied when the write in flight ends', async ({ tb }) => {
      const fake = await bootShared(tb);
      await fake.holdWrites(true);
      await tb.typeTitle('c1', ' edited');
      await fake.remoteSet('boards/shared', sharedWith('One', 'Two (remote)'));
      await tb.leaveField();
      await tb.tick(460);
      expect((await fake.writes()).map((w) => w.status)).toEqual(['held']);
      expect(await titles(tb)).toEqual(['One edited', 'Two']);

      // The write ends. resolve-first: flush's `finally` applies the parked
      // remote body at once (the confirmed snapshot comes a task later).
      // snapshot-first: the confirmed own write replaced the parked body
      // first, so the page shows its own write.
      expect(await fake.releaseWrites()).toBe(1);
      await expect
        .poll(() => titles(tb))
        .toEqual(
          confirmOrder === 'resolve-first' ? ['One', 'Two (remote)'] : ['One edited', 'Two'],
        );

      // Then the page's own confirmed write is the latest body either way.
      await tb.tick(50);
      expect(await titles(tb)).toEqual(['One edited', 'Two']);
      const mine = sharedWith('One edited');
      tb.expectDoc(
        (await fake.writes()).map((w) => [w.status, w.body]),
        [['confirmed', mine]],
      );
      tb.expectDoc(await fake.serverDoc('boards/shared'), mine);
    });

    test('a remote write during a drag is deferred until the drop', async ({ tb }) => {
      const fake = await bootShared(tb);
      const drag = await tb.startCardDrag('c1');
      await drag.moveBy(60, 0);
      await expect(tb.card('c1')).toHaveClass(/\bdragging\b/);
      const remote = sharedWith('One', 'Two (remote)');
      await fake.remoteSet('boards/shared', remote);
      expect(await titles(tb)).toEqual(['One', 'Two']);

      // Back to where it started, then drop: nothing to save, so the parked
      // remote body is applied as soon as the save finds nothing changed.
      await drag.moveBy(-60, 0);
      await drag.drop();
      expect(await titles(tb)).toEqual(['One', 'Two']);
      await tb.tick(460);
      expect(await titles(tb)).toEqual(['One', 'Two (remote)']);
      await tb.tick(1_000);
      expect(await fake.writes()).toEqual([]);
      tb.expectDoc(await fake.serverDoc('boards/shared'), remote);
      await expect(tb.status).toHaveText(STATUS.saved);
    });

    test('a remote write during a drag that moves the card loses to the drop', async ({ tb }) => {
      const fake = await bootShared(tb);
      const drag = await tb.startCardDrag('c1');
      await drag.moveBy(60, 0);
      await fake.remoteSet('boards/shared', sharedWith('One', 'Two (remote)'));
      await drag.drop();
      expect(await titles(tb)).toEqual(['One', 'Two']);
      await tb.tick(460);
      await tb.tick(50);
      // v1-map T10: last writer wins.
      const mine = sharedWith('One', 'Two', 60);
      await expect(tb.card('c1')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 60, 0)');
      expect(await titles(tb)).toEqual(['One', 'Two']);
      tb.expectDoc(
        (await fake.writes()).map((w) => [w.status, w.body]),
        [['confirmed', mine]],
      );
      tb.expectDoc(await fake.serverDoc('boards/shared'), mine);
    });

    // A Shift-drag on the empty canvas (view pinned at the origin, so client =
    // world; the cards sit at y 200, clear of the toolbar): from (700, 500) to
    // (200, 150) it touches c1 and c2.
    const low = (t1 = 'One', t2 = 'Two') =>
      boardDoc('Shared', 1, [cardDoc('c1', 1, 0, 200, t1), cardDoc('c2', 2, 400, 200, t2)]);
    const pinnedShared = async (tb: Tether) => {
      const fake = await tb.boot({
        clock: 'manual',
        claude: { db: { docs: { 'boards/shared': low() } } },
        localStorage: {
          [KEYS.last]: 'shared',
          [KEYS.viewPrefix + 'shared']: JSON.stringify({ x: 0, y: 0, k: 1 }),
        },
      });
      await tb.tick(50);
      await tb.waitForLoad();
      await expect(tb.boardName).toHaveText('Shared');
      return fake;
    };

    // v1-quirk: unlike the card, frame and pin drags, the marquee's pointerup
    // never calls maybeApplyPending. What applies the parked body is the
    // focusout timer queued when the pointerdown blurred the card's title.
    test('a body parked before a marquee stays parked through pointerup', async ({ tb, page }) => {
      const fake = await pinnedShared(tb);
      await tb.title('c1').click();
      await expect(tb.title('c1')).toBeFocused();
      const remote = low('One', 'Two (remote)');
      await fake.remoteSet('boards/shared', remote);
      expect(await titles(tb)).toEqual(['One', 'Two']); // parked: focus is in #cards

      const m = page.mouse;
      await m.move(700, 500);
      await page.keyboard.down('Shift');
      await m.down(); // blurs the title; its focusout timer is queued, not run
      await m.move(200, 150, { steps: 6 });
      await expect(page.locator('#marquee')).toBeVisible();
      expect(await titles(tb)).toEqual(['One', 'Two']);
      await m.up();
      await page.keyboard.up('Shift');
      await expect(page.locator('#marquee')).toBeHidden();
      await expect(page.locator('#cards .card.multi')).toHaveCount(2);
      await expect(tb.title('c1')).not.toBeFocused();
      expect(await titles(tb)).toEqual(['One', 'Two']); // still parked after the drop

      await tb.tick(1); // the queued focusout timer finds nothing to wait for
      expect(await titles(tb)).toEqual(['One', 'Two (remote)']);
      await expect(page.locator('#cards .card.multi')).toHaveCount(2);
      await tb.tick(1_000);
      expect(await fake.writes()).toEqual([]);
      tb.expectDoc(await fake.serverDoc('boards/shared'), remote);
    });

    // Nothing parks it mid-drag: the marquee is not an "interacting" state, so
    // a body that arrives while it is on screen applies at once.
    test('a remote write that arrives mid-marquee applies at once', async ({ tb, page }) => {
      const fake = await pinnedShared(tb);
      const m = page.mouse;
      await m.move(700, 500);
      await page.keyboard.down('Shift');
      await m.down();
      await m.move(200, 150, { steps: 6 });
      await expect(page.locator('#marquee')).toBeVisible();
      await fake.remoteSet('boards/shared', low('One', 'Two (remote)'));
      expect(await titles(tb)).toEqual(['One', 'Two (remote)']);
      await m.up();
      await page.keyboard.up('Shift');
      await expect(page.locator('#marquee')).toBeHidden();
      await tb.tick(1_000);
      expect(await fake.writes()).toEqual([]);
      await expect(page.locator('#cards .card.multi')).toHaveCount(2);
    });

    test('a remote deletion of the open board opens the next board', async ({ tb, page }) => {
      const fake = await bootShared(tb, { 'boards/other': other });
      await fake.remoteDelete('boards/shared');
      await expect(tb.boardName).toHaveText('Other');
      await expect(tb.title('o1')).toHaveValue('Elsewhere');
      await expect(tb.cards).toHaveCount(1);
      expect(await page.evaluate(() => location.hash)).toBe('#b-other');
      expect(await tb.localItem(KEYS.last)).toBe('other');
      await tb.tick(1_000);
      expect(await fake.writes()).toEqual([]);
      tb.expectDoc(await fake.serverDocs('boards'), { other });
    });

    test('a remote deletion with an unsaved local edit never writes to the deleted board', async ({
      tb,
      page,
    }) => {
      const fake = await bootShared(tb, { 'boards/other': other });
      // The edit is still in the 450 ms save debounce when the deletion lands.
      await tb.typeTitle('c1', ' edited');
      await expect(tb.status).toHaveText(STATUS.saving);
      expect(await fake.writes()).toEqual([]);

      await fake.remoteDelete('boards/shared');
      await expect(tb.boardName).toHaveText('Other');
      await expect(tb.title('o1')).toHaveValue('Elsewhere');
      await expect(tb.cards).toHaveCount(1);
      await expect(tb.card('c1')).toHaveCount(0);
      expect(await page.evaluate(() => location.hash)).toBe('#b-other');
      expect(await tb.localItem(KEYS.last)).toBe('other');
      await expect(tb.status).toHaveText(STATUS.saving);

      // The reopen discards the edit: nothing may be written to boards/shared
      // now (v1 would otherwise bring the deleted board back), nor later.
      await tb.tick(2_000);
      expect(await fake.writes()).toEqual([]);
      tb.expectDoc(await fake.serverDocs('boards'), { other });
      // v1-quirk: the "Saving…" of the discarded edit stays: openBoard resets
      // `dirty` but doesn't touch the status, and nothing saves afterwards.
      await expect(tb.status).toHaveText(STATUS.saving);
      await tb.openBoardPanel();
      expect(await tb.boardNames()).toEqual(['Other']);
    });

    test('a remote deletion of the only board opens a new, unsaved "Untitled board"', async ({
      tb,
      page,
    }) => {
      const fake = await bootShared(tb);
      await fake.remoteDelete('boards/shared');
      await expect(tb.boardName).toHaveText('Untitled board');
      await expect(tb.cards).toHaveCount(0);
      expect(await page.evaluate(() => location.hash)).toBe('#b-' + tb.ids[0]);
      await tb.tick(1_000);
      expect(await fake.writes()).toEqual([]);
      expect(await fake.serverDocs('boards')).toEqual({});
      await tb.openBoardPanel();
      expect(await tb.boardNames()).toEqual(['Untitled board']);
    });

    test('undo reverts a remote change, redo restores it; both are saved', async ({ tb, page }) => {
      const fake = await bootShared(tb);
      const remote = sharedWith('One', 'Two (remote)');
      await fake.remoteSet('boards/shared', remote);
      expect(await titles(tb)).toEqual(['One', 'Two (remote)']);
      await expect(page.locator('#redo')).toBeDisabled();

      await tb.undo();
      expect(await titles(tb)).toEqual(['One', 'Two']);
      await expect(page.locator('#redo')).toBeEnabled();
      await tb.tick(460);
      await tb.tick(50);
      tb.expectDoc(await fake.serverDoc('boards/shared'), shared);
      await expect(page.locator('#redo')).toBeEnabled();

      await tb.redo();
      expect(await titles(tb)).toEqual(['One', 'Two (remote)']);
      await tb.tick(460);
      await tb.tick(50);
      tb.expectDoc(await fake.serverDoc('boards/shared'), remote);
      tb.expectDoc(
        (await fake.writes()).map((w) => [w.status, w.body]),
        [
          ['confirmed', shared],
          ['confirmed', remote],
        ],
      );
      await expect(page.locator('#redo')).toBeDisabled();
      await expect(page.locator('#undo')).toBeEnabled();
    });

    // v1-map T7: a snapshot is ignored for the open board while it is
    // `unsaved`. "My first board" is created quietly at boot and stays unsaved
    // until its first edit; its body has no name, so applying it would rename
    // the board "Untitled board" with createdAt 0.
    test('a remote write to another board leaves the new, unsaved open board alone', async ({
      tb,
    }) => {
      const fake = await tb.boot({ clock: 'manual' });
      await tb.tick(50);
      await tb.waitForLoad();
      await expect(tb.boardName).toHaveText('My first board');
      const mine = tb.ids[0];

      await fake.remoteSet('boards/other', other);
      await tb.tick(10);
      await expect(tb.boardName).toHaveText('My first board');
      await expect(tb.cards).toHaveCount(0);
      await tb.openBoardPanel();
      // Ordered by createdAt: Other (2) before the new board (FIXED_NOW + 1).
      expect(await tb.boardNames()).toEqual(['Other', 'My first board']);
      await expect(tb.boardRow('My first board')).toHaveClass(/\bcurrent\b/);
      await tb.closeBoardPanel();
      expect(await fake.writes()).toEqual([]);

      // The first edit saves the board under its own name and creation time.
      const card = await tb.createCardAt(400, 400);
      await tb.typeTitle(card.id, 'Hi');
      await tb.leaveField();
      await tb.tick(460);
      await tb.tick(50);
      const doc = boardDoc('My first board', FIXED_NOW + 1, [cardDoc(card.id, 1, -240, 76, 'Hi')]);
      tb.expectDoc(
        (await fake.writes()).map((w) => [w.path, w.status, w.body]),
        [['boards/' + mine, 'confirmed', doc]],
      );
      tb.expectDoc(await fake.serverDoc('boards/' + mine), doc);
      tb.expectDoc(await fake.serverDoc('boards/other'), other);
      await expect(tb.boardName).toHaveText('My first board');
      await expect(tb.status).toHaveText(STATUS.saved);
    });

    // A body parked for board A (focus in a card, nothing typed) belongs to
    // A: opening B by hash drops it (openBoard resets pendingRemote), so the
    // focusout's deferred maybeApplyPending finds nothing to apply to B.
    test('a remote body parked for one board is not applied to the board opened next', async ({
      tb,
      page,
    }) => {
      const fake = await bootShared(tb, { 'boards/other': other });
      await tb.title('c1').click();
      await expect(tb.title('c1')).toBeFocused();
      const remote = sharedWith('One', 'Two (remote)');
      await fake.remoteSet('boards/shared', remote);
      expect(await titles(tb)).toEqual(['One', 'Two']); // parked: focus is in #cards

      // The hash change keeps focus in c1 until openBoard blurs it.
      await tb.navigateHash('b-other');
      await tb.tick(1);
      await tb.tick(10);
      await expect(tb.boardName).toHaveText('Other');
      await expect(tb.cards).toHaveCount(1);
      await expect(tb.title('o1')).toHaveValue('Elsewhere');
      await expect(tb.card('c1')).toHaveCount(0);
      expect(await page.evaluate(() => location.hash)).toBe('#b-other');
      await tb.tick(1_000);
      expect(await fake.writes()).toEqual([]);

      // B's next edit saves B's own document under B's id.
      await tb.typeTitle('o1', ' x');
      await tb.leaveField();
      await tb.tick(460);
      await tb.tick(50);
      const otherEdited = boardDoc('Other', 2, [cardDoc('o1', 1, 0, 0, 'Elsewhere x')]);
      tb.expectDoc(
        (await fake.writes()).map((w) => [w.path, w.status, w.body]),
        [['boards/other', 'confirmed', otherEdited]],
      );
      tb.expectDoc(await fake.serverDoc('boards/other'), otherEdited);
      tb.expectDoc(await fake.serverDoc('boards/shared'), remote);
      await expect(tb.boardName).toHaveText('Other');

      // A still holds the remote write when it is opened again.
      await tb.navigateHash('b-shared');
      await tb.tick(10);
      await expect(tb.boardName).toHaveText('Shared');
      expect(await titles(tb)).toEqual(['One', 'Two (remote)']);
      await tb.tick(1_000);
      expect(await fake.writes()).toHaveLength(1);
    });

    // v1 quirk: the cursor is in a field with nothing unsaved, so a remote
    // body is parked; the user then types and the save is confirmed. With
    // resolve-first the confirming snapshot equals lastSavedJson, so the
    // parked body is never cleared and blur applies it over the newer typing;
    // the user's next edit then saves it. With snapshot-first the own
    // confirmed snapshot replaces the parked body and the typing survives.
    test('a body parked before typing starts replaces the typing on blur (resolve-first)', async ({
      tb,
    }) => {
      const fake = await bootShared(tb);
      const field = tb.title('c1');
      await field.click();
      await field.press('End'); // focused, nothing typed: interacting but clean
      await fake.remoteSet('boards/shared', sharedWith('One', 'Two (remote)'));
      expect(await titles(tb)).toEqual(['One', 'Two']); // parked
      await tb.page.keyboard.type(' edited');
      await tb.tick(460);
      await tb.tick(50);
      const mine = sharedWith('One edited');
      tb.expectDoc(
        (await fake.writes()).map((w) => [w.status, w.body]),
        [['confirmed', mine]],
      );
      expect(await titles(tb)).toEqual(['One edited', 'Two']);

      await tb.leaveField();
      await tb.tick(1);
      const lost = confirmOrder === 'resolve-first';
      // The stale parked body replaces the typed text on screen...
      expect(await titles(tb)).toEqual(lost ? ['One', 'Two (remote)'] : ['One edited', 'Two']);
      // ...but applying it writes nothing by itself.
      await tb.tick(1_000);
      expect(await fake.writes()).toHaveLength(1);
      tb.expectDoc(await fake.serverDoc('boards/shared'), mine);

      // The next edit saves the whole board, stale text included.
      await tb.typeTitle('c2', '!');
      await tb.tick(460);
      await tb.tick(50);
      expect(await titles(tb)).toEqual(lost ? ['One', 'Two (remote)!'] : ['One edited', 'Two!']);
      tb.expectDoc(
        await fake.serverDoc('boards/shared'),
        lost ? sharedWith('One', 'Two (remote)!') : sharedWith('One edited', 'Two!'),
      );
      expect(await fake.writes()).toHaveLength(2);
    });

    test('undo after a remote write lost to unsaved typing', async ({ tb, page }) => {
      const fake = await bootShared(tb);
      await tb.typeTitle('c1', ' edited');
      await fake.remoteSet('boards/shared', sharedWith('One', 'Two (remote)'));
      await tb.leaveField();
      await tb.tick(460);
      await tb.tick(50);
      expect(await titles(tb)).toEqual(['One edited', 'Two']);

      // Undo steps differ by commit order. With resolve-first the parked
      // remote body was applied for a moment after the write (T10), and that
      // state became an undo step of its own; with snapshot-first the page's
      // own confirmed write replaced the parked body before it was applied.
      const steps =
        confirmOrder === 'resolve-first'
          ? [
              ['One', 'Two (remote)'],
              ['One edited', 'Two'],
              ['One', 'Two'],
            ]
          : [['One', 'Two']];
      for (const step of steps) {
        await page.keyboard.press('Control+z');
        expect(await titles(tb)).toEqual(step);
        await tb.tick(460);
        await tb.tick(50);
        tb.expectDoc(
          await fake.serverDoc('boards/shared'),
          sharedWith(...(step as [string, string])),
        );
      }
      await expect(page.locator('#undo')).toBeDisabled();
      expect(await fake.writes()).toHaveLength(1 + steps.length);
    });
  });
}
