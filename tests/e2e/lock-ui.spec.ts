// The board lock's interface (docs/proposals/board-lock.md section 7, workflow-map
// row 13B): the Edit/Read switch at the top right, the action list row, the
// "Locked for everyone" chip, the refusal note and the board list's padlock.
// What a lock stops is row 13A's (lock.spec.ts); here the user sets it.
import { boardDoc, cardDoc, expect, test, type JsonObject, type Tether } from './fixtures';
import { BOARD, bootBoard } from './helpers/editing';

const open = (): JsonObject =>
  boardDoc('Plan', 1, [cardDoc('c1', 1, 100, 200, 'One'), cardDoc('c2', 2, 500, 200, 'Two')]);
const locked = (): JsonObject => ({ ...open(), lock: true });

const saved = (tb: Tether) => tb.fake.serverDoc('boards/' + BOARD);
const edit = (tb: Tether) => tb.page.locator('#mode-edit');
const read = (tb: Tether) => tb.page.locator('#mode-read');
const chip = (tb: Tether) => tb.page.locator('#lock-chip');
const note = (tb: Tether) => tb.page.locator('#lock-note');
const row = (tb: Tether) => tb.page.locator('#lock-toggle');

test.describe('the lock switch', () => {
  test('Read locks the board for everyone and saves at once; Edit unlocks it', async ({ tb }) => {
    await bootBoard(tb, open(), { clock: 'manual' });
    await expect(edit(tb)).toHaveAttribute('aria-current', 'true');
    await expect(chip(tb)).toBeHidden();

    await read(tb).click();
    await tb.tick(500);
    await expect(tb.page.locator('#app')).toHaveClass(/\blocked\b/);
    await expect(read(tb)).toHaveAttribute('aria-current', 'true');
    await expect(read(tb)).toHaveClass(/\bon\b/);
    await expect(edit(tb)).not.toHaveAttribute('aria-current');
    // The chip takes the saved status's place.
    await expect(chip(tb)).toBeVisible();
    await expect(chip(tb)).toHaveText('Locked for everyone');
    await expect(tb.status).toBeHidden();
    const doc = await saved(tb);
    expect(doc?.lock).toBe(true);
    expect(Object.keys(doc ?? {}).at(-1)).toBe('lock');

    await edit(tb).click();
    await tb.tick(500);
    await expect(tb.page.locator('#app')).not.toHaveClass(/\blocked\b/);
    await expect(edit(tb)).toHaveAttribute('aria-current', 'true');
    await expect(chip(tb)).toBeHidden();
    await expect(tb.status).toBeVisible();
    expect(await saved(tb)).not.toHaveProperty('lock');
    await tb.expectEditable();
  });

  test('the switch works from the keyboard and explains Read', async ({ tb, page }) => {
    await bootBoard(tb, open(), { clock: 'manual' });
    await read(tb).focus();
    await expect(page.locator('#mode-tip')).toBeVisible();
    await expect(page.locator('#mode-tip')).toHaveText(
      'Lock the board for everyone' +
        'Nobody can change it until someone switches back to Edit. Anyone who can edit can unlock.',
    );
    await page.keyboard.press('Enter');
    await expect(tb.page.locator('#app')).toHaveClass(/\blocked\b/);
    await edit(tb).focus();
    await page.keyboard.press('Space');
    await expect(tb.page.locator('#app')).not.toHaveClass(/\blocked\b/);
  });

  test('a board that arrives locked shows Read, and another tab unlocking shows Edit', async ({
    tb,
  }) => {
    await bootBoard(tb, locked(), { clock: 'manual' });
    await expect(read(tb)).toHaveAttribute('aria-current', 'true');
    await expect(chip(tb)).toBeVisible();
    await tb.fake.remoteSet('boards/' + BOARD, open());
    await tb.tick(50);
    await expect(edit(tb)).toHaveAttribute('aria-current', 'true');
    await expect(chip(tb)).toBeHidden();
  });

  test('the action list row locks and unlocks, with no key, and says what is off', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, open(), { clock: 'manual' });
    await tb.openActions();
    await expect(row(tb)).toHaveText(/^Read \(lock the board\)/);
    await expect(row(tb).locator('kbd')).toHaveCount(0);
    await row(tb).click();
    await expect(tb.page.locator('#app')).toHaveClass(/\blocked\b/);

    await tb.openActions();
    await expect(row(tb)).toHaveText(/^Edit \(unlock the board\)/);
    await expect(page.locator('#field-actions .filter-foot')).toHaveText(
      'Locked for everyone: Make and Arrange are off until Edit',
    );
    await expect(page.locator('#new-card')).toBeDisabled();
    await row(tb).click();
    await expect(tb.page.locator('#app')).not.toHaveClass(/\blocked\b/);
    await tb.openActions();
    await expect(page.locator('#field-actions .filter-foot')).toHaveText(/^A key runs its row/);
  });

  test('a refused change shows one note, whose button unlocks', async ({ tb, page }) => {
    await bootBoard(tb, locked(), { clock: 'manual' });
    await expect(note(tb)).toBeHidden();
    await page.keyboard.press('n');
    await expect(note(tb)).toBeVisible();
    await expect(note(tb)).toHaveText(/The board is locked\s*Switch to Edit/);
    await expect(tb.cards).toHaveCount(2);

    await note(tb).getByRole('button', { name: 'Switch to Edit' }).click();
    await expect(note(tb)).toBeHidden();
    await expect(tb.page.locator('#app')).not.toHaveClass(/\blocked\b/);
  });

  test('double-click, Delete, a drag and typing on a locked board show the note', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, locked(), { clock: 'manual' });
    const tries: Array<() => Promise<void>> = [
      () => page.locator('#viewport').dblclick({ position: { x: 900, y: 600 } }),
      async () => {
        await tb.card('c1').click({ position: { x: 5, y: 5 } });
        await page.keyboard.press('Delete');
      },
      () => tb.dragCard('c2', 120, 80),
      async () => {
        await tb.title('c1').click();
        await page.keyboard.type('x');
      },
    ];
    for (const [i, t] of tries.entries()) {
      await page.evaluate(() => document.querySelector('#lock-note')?.setAttribute('hidden', ''));
      await t();
      await expect(note(tb), `try ${i}`).toBeVisible();
    }
    await expect(tb.cards).toHaveCount(2);
    await expect(tb.title('c1')).toHaveValue('One');
    // Looking is not refused.
    await tb.leaveField();
    await page.evaluate(() => document.querySelector('#lock-note')?.setAttribute('hidden', ''));
    await tb.card('c2').click({ position: { x: 5, y: 5 }, modifiers: ['Shift'] });
    await page.keyboard.press('v');
    await expect(note(tb)).toBeHidden();
  });

  test('the board list marks locked boards with a padlock', async ({ tb }) => {
    const other = boardDoc('Other', 2, [cardDoc('o1', 1, 100, 100, 'O')]);
    await bootBoard(tb, locked(), { clock: 'manual', others: { b2: other } });
    await tb.openBoardPanel();
    await expect(tb.boardRow('Plan').locator('.row-lock')).toHaveCount(1);
    await expect(tb.boardRow('Other').locator('.row-lock')).toHaveCount(0);
  });

  test('view-only has no switch', async ({ tb }) => {
    const fake = await tb.boot({ claude: { db: { docs: { ['boards/' + BOARD]: open() } } } });
    await fake.failNext({ op: 'db.set', code: 'revoked' });
    await tb.typeTitle('c1', ' x');
    await tb.expectViewOnly();
    await expect(tb.page.locator('#mode')).toBeHidden();
    await expect(row(tb)).toBeDisabled();
  });
});
