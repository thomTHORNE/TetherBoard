// The change inbox (docs/specs/changes.md, workflow-map row 9): another
// viewer (the agent) creates documents under `boards/<id>/changes/<cid>`; the
// open board applies them, saves, marks the document `applied` (deleted 60 s
// later) or `rejected`, and never touches a card the user is holding.
//
// The clock is manual everywhere: `settle` runs the save debounce (460 ms) and
// the fake's deliveries, so nothing here sleeps.
import { boardDoc, cardDoc, expect, KEYS, STATUS, test, type Tether } from './fixtures';
import { BOARD, bootBoard, ORIGIN_VIEW } from './helpers/editing';
import type { JsonObject } from './fixtures';

const DESC = 'line one\nline two';

const base = (): JsonObject =>
  boardDoc('Inbox', 1, [
    cardDoc('c1', 1, 100, 200, 'One', { desc: DESC }),
    cardDoc('c2', 2, 500, 200, 'Two'),
  ]);

/** `base()` with c1 and c2 changed. */
const baseWith = (t1 = 'One', t2 = 'Two', desc1 = DESC): JsonObject =>
  boardDoc('Inbox', 1, [
    cardDoc('c1', 1, 100, 200, t1, { desc: desc1 }),
    cardDoc('c2', 2, 500, 200, t2),
  ]);

const changePath = (cid: string, board = BOARD): string => `boards/${board}/changes/${cid}`;

/** A pending change document as an agent writes it. */
const change = (at: string, ops: JsonObject[], note?: string): JsonObject => ({
  v: 1,
  at,
  by: 'claude',
  ...(note === undefined ? {} : { note }),
  ops,
});

const retitle = (id: string, title: string): JsonObject => ({
  op: 'patchCard',
  id,
  set: { title },
});

/** Lets a change apply, the board save (460 ms debounce) and the document be
 * acknowledged. */
async function settle(tb: Tether): Promise<void> {
  await tb.tick(1);
  await tb.tick(500);
  await tb.tick(50);
  await tb.tick(50);
}

const boardWrites = async (tb: Tether, board = BOARD) =>
  (await tb.fake.writes()).filter((w) => w.path === `boards/${board}`);

const writesUnder = async (tb: Tether, prefix: string) =>
  (await tb.fake.writes()).filter((w) => w.path.startsWith(prefix));

const title = (tb: Tether, id: string) => tb.title(id).inputValue();

test.describe('the change inbox', () => {
  test('a pending change applies, is saved, is marked applied and is deleted after 60 s', async ({
    tb,
  }) => {
    await bootBoard(tb, base(), { clock: 'manual' });
    const body = change('2026-12-11T17:40:00Z', [retitle('c1', 'One!')]);
    await tb.fake.remoteSet(changePath('ch1'), body);
    await tb.tick(1);
    await expect(tb.title('c1')).toHaveValue('One!');

    await settle(tb);
    tb.expectDoc(await tb.fake.serverDoc('boards/b1'), baseWith('One!'));
    const marked = await tb.fake.serverDoc(changePath('ch1'));
    expect(marked).toMatchObject({ ...body, state: 'applied' });
    expect(marked?.appliedAt).toBeDefined();

    // Acknowledged documents stay for 60 s so the agent can read the outcome.
    await tb.tick(30_000);
    expect((await tb.fake.serverDoc(changePath('ch1')))?.state).toBe('applied');
    await tb.tick(40_000);
    expect(await tb.fake.serverDoc(changePath('ch1'))).toBeUndefined();
    tb.expectDoc(await tb.fake.serverDoc('boards/b1'), baseWith('One!'));
  });

  test('a change with one bad op leaves the board unchanged and is marked rejected', async ({
    tb,
  }) => {
    await bootBoard(tb, base(), { clock: 'manual' });
    const body = change('2026-12-11T17:40:00Z', [retitle('c1', 'One!'), retitle('nope', 'x')]);
    await tb.fake.remoteSet(changePath('ch1'), body);
    await settle(tb);

    await expect
      .poll(async () => (await tb.fake.serverDoc(changePath('ch1')))?.state)
      .toBe('rejected');
    const marked = await tb.fake.serverDoc(changePath('ch1'));
    expect(marked).toMatchObject({ ...body, state: 'rejected' });
    expect(marked?.rejectedAt).toBeDefined();
    expect((marked?.error as JsonObject | undefined)?.op).toBe(1);
    // All or nothing: op 0 is not applied either, and the board is not written.
    expect(await title(tb, 'c1')).toBe('One');
    expect(await boardWrites(tb)).toEqual([]);
    tb.expectDoc(await tb.fake.serverDoc('boards/b1'), base());
  });

  test('a change to a card the user types in waits for blur; a change to another card applies at once', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, base(), { clock: 'manual' });
    // Type at the end of the first description line, leaving the field focused.
    await tb.card('c1').locator('.desc-view').click(); // opens the textarea
    await page.keyboard.press('ControlOrMeta+Home');
    await page.keyboard.press('End');
    await page.keyboard.type(' typed');
    await expect(page.locator('#desc-c1')).toBeFocused();

    await tb.fake.remoteSet(
      changePath('ch1'),
      change('2026-12-11T17:40:00Z', [
        { op: 'editText', card: 'c1', field: 'desc', old: 'line two', new: 'line 2' },
      ]),
    );
    await tb.fake.remoteSet(
      changePath('ch2'),
      change('2026-12-11T17:40:01Z', [retitle('c2', 'Two!')]),
    );
    await tb.tick(1);
    // c2 is free and applies at once; c1 is held and keeps the typed text only.
    await expect(tb.title('c2')).toHaveValue('Two!');
    await expect(page.locator('#desc-c1')).toHaveValue('line one typed\nline two');
    await tb.tick(1_000);
    await expect(page.locator('#desc-c1')).toHaveValue('line one typed\nline two');
    expect((await tb.fake.serverDoc(changePath('ch1')))?.state).toBeUndefined();

    await tb.leaveField(); // focusout runs maybeApplyPending
    await tb.tick(1);
    await expect(page.locator('#desc-c1')).toHaveValue('line one typed\nline 2');
    await expect(tb.title('c2')).toHaveValue('Two!');

    await settle(tb);
    tb.expectDoc(
      await tb.fake.serverDoc('boards/b1'),
      baseWith('One', 'Two!', 'line one typed\nline 2'),
    );
    expect((await tb.fake.serverDoc(changePath('ch1')))?.state).toBe('applied');
    expect((await tb.fake.serverDoc(changePath('ch2')))?.state).toBe('applied');
  });

  test('an unsaved local edit on another card survives a change', async ({ tb }) => {
    await bootBoard(tb, base(), { clock: 'manual' });
    await tb.typeTitle('c1', ' edited'); // unsaved, c1 still focused
    await tb.fake.remoteSet(
      changePath('ch1'),
      change('2026-12-11T17:40:00Z', [retitle('c2', 'Two!')]),
    );
    await tb.tick(1);
    await expect(tb.title('c2')).toHaveValue('Two!');
    expect(await title(tb, 'c1')).toBe('One edited');

    await settle(tb);
    tb.expectDoc(await tb.fake.serverDoc('boards/b1'), baseWith('One edited', 'Two!'));
    expect((await tb.fake.serverDoc(changePath('ch1')))?.state).toBe('applied');
  });

  test('a change present when the board opens is applied', async ({ tb }) => {
    const body = change('2026-12-11T17:40:00Z', [retitle('c2', 'Two!')]);
    await tb.boot({
      clock: 'manual',
      claude: { db: { docs: { 'boards/b1': base(), [changePath('ch1')]: body } } },
      localStorage: { [KEYS.viewPrefix + BOARD]: ORIGIN_VIEW, [KEYS.last]: BOARD },
    });
    await tb.tick(50);
    await tb.waitForLoad();
    await tb.tick(1);
    await expect(tb.title('c2')).toHaveValue('Two!');

    await settle(tb);
    tb.expectDoc(await tb.fake.serverDoc('boards/b1'), baseWith('One', 'Two!'));
    expect(await tb.fake.serverDoc(changePath('ch1'))).toMatchObject({
      ...body,
      state: 'applied',
    });
  });

  test('one Ctrl+Z reverts one change, and the undo is saved', async ({ tb, page }) => {
    await bootBoard(tb, base(), { clock: 'manual' });
    await tb.fake.remoteSet(
      changePath('ch1'),
      change('2026-12-11T17:40:00Z', [retitle('c1', 'One!')]),
    );
    await settle(tb);
    await tb.fake.remoteSet(
      changePath('ch2'),
      change('2026-12-11T17:41:00Z', [retitle('c2', 'Two!')]),
    );
    await settle(tb);
    tb.expectDoc(await tb.fake.serverDoc('boards/b1'), baseWith('One!', 'Two!'));

    await page.keyboard.press('ControlOrMeta+z');
    await expect(tb.title('c2')).toHaveValue('Two');
    expect(await title(tb, 'c1')).toBe('One!');

    await settle(tb);
    tb.expectDoc(await tb.fake.serverDoc('boards/b1'), baseWith('One!', 'Two'));
    // The undone change is not applied again.
    expect(await title(tb, 'c2')).toBe('Two');
  });

  test('after the board turns view-only, later changes apply nothing and write nothing', async ({
    tb,
  }) => {
    await bootBoard(tb, base(), { clock: 'manual' });
    // The inbox works first, so this scenario cannot pass without one.
    await tb.fake.remoteSet(
      changePath('ch1'),
      change('2026-12-11T17:40:00Z', [retitle('c1', 'One!')]),
    );
    await settle(tb);
    expect((await tb.fake.serverDoc(changePath('ch1')))?.state).toBe('applied');

    await tb.fake.failNext({ op: 'db.set', code: 'not_granted' });
    await tb.typeTitle('c2', ' x');
    await tb.tick(500);
    await tb.tick(50);
    await tb.expectViewOnly();

    const late = change('2026-12-11T17:50:00Z', [retitle('c1', 'Late')]);
    await tb.fake.remoteSet(changePath('ch2'), late);
    await settle(tb);
    expect(await title(tb, 'c1')).toBe('One!');
    expect(await tb.fake.serverDoc(changePath('ch2'))).toEqual(late);
    expect(await writesUnder(tb, changePath('ch2'))).toEqual([]);
    tb.expectDoc(await tb.fake.serverDoc('boards/b1'), baseWith('One!'));
  });

  test('local mode applies nothing and writes nothing under changes', async ({ tb }) => {
    await bootBoard(tb, base(), { mode: 'local', clock: 'manual' });
    await tb.tick(1_000);
    expect(await tb.localKeys()).not.toContainEqual(expect.stringContaining('changes'));
    expect(await tb.localItem(KEYS.boards)).not.toContain('changes');
    await expect(tb.status).toHaveText(STATUS.savedLocal);
  });

  test('switching boards stops applying the old board’s changes', async ({ tb }) => {
    const other = boardDoc('Other', 2, [cardDoc('o1', 1, 100, 200, 'Elsewhere')]);
    await bootBoard(tb, base(), { clock: 'manual', others: { b2: other } });
    await tb.fake.remoteSet(
      changePath('ch1'),
      change('2026-12-11T17:40:00Z', [retitle('c1', 'One!')]),
    );
    await settle(tb);
    expect((await tb.fake.serverDoc(changePath('ch1')))?.state).toBe('applied');

    await tb.switchBoard('Other');
    await tb.tick(50);
    await expect(tb.boardName).toHaveText('Other');
    const before = (await tb.fake.writes()).length;

    // Written for the board that is no longer open: nothing happens to it.
    const late = change('2026-12-11T17:50:00Z', [retitle('c1', 'Late')]);
    await tb.fake.remoteSet(changePath('ch2'), late);
    await settle(tb);
    expect(await tb.fake.serverDoc(changePath('ch2'))).toEqual(late);
    expect((await tb.fake.writes()).length).toBe(before);
    expect(await tb.fake.serverDoc('boards/b1')).toEqual(baseWith('One!'));
    await expect(tb.title('o1')).toHaveValue('Elsewhere');

    // The new board's own inbox works.
    await tb.fake.remoteSet(
      changePath('ch3', 'b2'),
      change('2026-12-11T17:51:00Z', [retitle('o1', 'Elsewhere!')]),
    );
    await settle(tb);
    await expect(tb.title('o1')).toHaveValue('Elsewhere!');
    expect((await tb.fake.serverDoc(changePath('ch3', 'b2')))?.state).toBe('applied');

    // Opening the old board again reads what was left for it.
    await tb.switchBoard('Inbox');
    await tb.tick(50);
    await settle(tb);
    await expect(tb.title('c1')).toHaveValue('Late');
    expect((await tb.fake.serverDoc(changePath('ch2')))?.state).toBe('applied');
  });

  test.describe('the note', () => {
    test('is shown as text in the toast, without an Undo button', async ({ tb, page }) => {
      await bootBoard(tb, base(), { clock: 'manual' });
      const note = '<b>Tick</b> & "go" <img src=x onerror=alert(1)>';
      await tb.fake.remoteSet(
        changePath('ch1'),
        change('2026-12-11T17:40:00Z', [retitle('c1', 'One!')], note),
      );
      await tb.tick(1);
      await expect(page.locator('#toast-text')).toHaveText('Claude: ' + note);
      await expect(page.locator('#toast-text > *')).toHaveCount(0);
      await expect(page.locator('#toast-undo')).toBeHidden();
    });

    test('is cut to 120 characters', async ({ tb, page }) => {
      await bootBoard(tb, base(), { clock: 'manual' });
      const note = 'x'.repeat(100) + 'y'.repeat(100);
      await tb.fake.remoteSet(
        changePath('ch1'),
        change('2026-12-11T17:40:00Z', [retitle('c1', 'One!')], note),
      );
      await tb.tick(1);
      await expect(page.locator('#toast-text')).toHaveText('Claude: ' + note.slice(0, 120));
    });
  });
});
