// The board lock, saving and guards (docs/proposals/board-lock.md, workflow-map
// row 13A). `"lock": true` in the board document locks the board for every
// tab: nothing saved in the board changes, the board is never written, and a
// change from the inbox is rejected with `locked`. Looking still works:
// selecting, the lens, minimize. The switch that sets the lock is row 13B, so
// here the lock arrives the way another tab writes it: as a remote body.
import { boardDoc, cardDoc, expect, test, type JsonObject, type Tether } from './fixtures';
import { BOARD, bootBoard } from './helpers/editing';

const cards = () => [cardDoc('c1', 1, 100, 200, 'One'), cardDoc('c2', 2, 500, 200, 'Two')];
const frames = (): JsonObject[] => [
  { id: 'f1', title: 'Group', x: 60, y: 140, w: 360, h: 200, cards: ['c1'] },
];
const open = (): JsonObject => boardDoc('Plan', 1, cards(), { seq: 2, frames: frames() });
const locked = (): JsonObject => ({ ...open(), lock: true });

const MAKING = [
  '#new-card',
  '#tidy',
  '#add-frame',
  '#add-lane',
  '#add-image',
  '#paste-image',
  '#duplicate',
  '#undo',
  '#redo',
];

const boardWrites = async (tb: Tether, board = BOARD) =>
  (await tb.fake.writes()).filter((w) => w.path === `boards/${board}`);

async function expectLocked(tb: Tether): Promise<void> {
  const p = tb.page;
  await expect(p.locator('#app')).toHaveClass(/\blocked\b/);
  await expect(p.locator('#app')).not.toHaveClass(/\breadonly\b/);
  for (const s of MAKING) await expect(p.locator(s), s).toBeDisabled();
  const fields = p.locator('#cards textarea');
  for (let i = 0; i < (await fields.count()); i++)
    await expect(fields.nth(i)).toHaveJSProperty('readOnly', true);
  await expect(p.locator('#cards .check').first()).toBeDisabled();
  await expect(p.locator('#frames .frame-title').first()).toHaveJSProperty('readOnly', true);
  // Not view-only: that keeps its own status.
  await expect(tb.status).not.toHaveText('View only');
}

test.describe('the board lock', () => {
  test('a lock written by another tab locks the open board live, and unlocking undoes it', async ({
    tb,
  }) => {
    await bootBoard(tb, open(), { clock: 'manual' });
    await tb.expectEditable();
    await expect(tb.page.locator('#app')).not.toHaveClass(/\blocked\b/);

    await tb.fake.remoteSet('boards/' + BOARD, locked());
    await tb.tick(50);
    await expectLocked(tb);

    await tb.fake.remoteSet('boards/' + BOARD, open());
    await tb.tick(50);
    await tb.expectEditable();
    await expect(tb.page.locator('#app')).not.toHaveClass(/\blocked\b/);
    await expect(tb.title('c1')).toHaveJSProperty('readOnly', false);
  });

  test('on a locked board no gesture or key changes anything, and nothing is written', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, locked(), { clock: 'manual' });
    await expectLocked(tb);
    const before = await tb.fake.serverDoc('boards/' + BOARD);

    // Dragging a card moves the board (lock-ui.spec.ts), not the card on it.
    // A card can still be ending its entry animation here: read the boxes once that is over.
    await tb.cards.evaluateAll((els) =>
      Promise.all(
        els.flatMap((el) => el.getAnimations({ subtree: true }).map((a) => a.finished)),
      ).then(() => {}),
    );
    const apart = async () => {
      const [a, b] = [await tb.card('c1').boundingBox(), await tb.card('c2').boundingBox()];
      return a && b && [Math.round(b.x - a.x), Math.round(b.y - a.y)];
    };
    const at = await apart();
    await tb.dragCard('c2', 120, 80);
    expect(await apart()).toEqual(at);
    // Typing in a title changes nothing.
    await tb.title('c1').click();
    await page.keyboard.type('xyz');
    await expect(tb.title('c1')).toHaveValue('One');
    await tb.leaveField();
    // Double-click on the canvas makes no card.
    await page.mouse.dblclick(900, 600);
    // Keys: new card, frame, lane, status, delete, undo.
    await tb.selectCard('c2');
    for (const k of ['n', 'f', 'l', '1', '3', 'Delete', 'ControlOrMeta+z', 'ControlOrMeta+y'])
      await page.keyboard.press(k);
    await page.keyboard.press('Escape');
    await tb.tick(1_000);

    expect(await tb.cardIds()).toEqual(['c1', 'c2']);
    await expect(page.locator('#frames .frame')).toHaveCount(1);
    await expect(page.locator('.lane')).toHaveCount(0);
    expect(await boardWrites(tb)).toEqual([]);
    tb.expectDoc(await tb.fake.serverDoc('boards/' + BOARD), before);
  });

  test('looking still works on a locked board: select all, Shift-click, minimize', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, locked(), { clock: 'manual' });
    await page.locator('#viewport').click({ position: { x: 900, y: 600 } });
    await page.keyboard.press('ControlOrMeta+a');
    await expect(page.locator('#cards .card.multi')).toHaveCount(2);
    await page.keyboard.press('Escape');

    await tb.selectCard('c1');
    await page.keyboard.down('Shift');
    await tb.card('c2').click({ position: { x: 40, y: 8 } });
    await page.keyboard.up('Shift');
    await expect(page.locator('#cards .card.multi')).toHaveCount(2);

    await page.locator('#frames .frame .frame-min').first().click();
    await expect(page.locator('#frames .frame.min')).toHaveCount(1);
    await tb.tick(1_000);
    expect(await boardWrites(tb)).toEqual([]);
  });

  test('undo is off while locked: a step made before the lock stays on the stack', async ({
    tb,
  }) => {
    await bootBoard(tb, open(), { clock: 'manual' });
    await tb.typeTitle('c1', '!');
    await tb.leaveField();
    await tb.tick(500);
    await tb.tick(500);
    await expect(tb.page.locator('#undo')).toBeEnabled();
    const saved = (await tb.fake.serverDoc('boards/' + BOARD)) ?? {};
    expect(saved.cards).toMatchObject([{ title: 'One!' }, { title: 'Two' }]);
    const lockedNow = { ...saved, lock: true };
    await tb.fake.remoteSet('boards/' + BOARD, lockedNow);
    await tb.tick(50);
    await expect(tb.page.locator('#undo')).toBeDisabled();
    await tb.page.keyboard.press('ControlOrMeta+z');
    await expect(tb.title('c1')).toHaveValue('One!');

    // Unlocked again, the step is still there.
    await tb.fake.remoteSet('boards/' + BOARD, saved);
    await tb.tick(50);
    await expect(tb.page.locator('#app')).not.toHaveClass(/\blocked\b/);
    await expect(tb.title('c1')).toHaveJSProperty('readOnly', false);
    await expect(tb.page.locator('#undo')).toBeEnabled();
  });

  test('a change sent to a locked board is rejected with `locked` and changes nothing', async ({
    tb,
  }) => {
    await bootBoard(tb, locked(), { clock: 'manual' });
    const path = `boards/${BOARD}/changes/ch1`;
    await tb.fake.remoteSet(path, {
      v: 1,
      at: '2026-12-23T10:00:00Z',
      by: 'claude',
      ops: [{ op: 'patchCard', id: 'c1', set: { title: 'Changed' } }],
    });
    await tb.tick(1);
    await tb.tick(500);
    await expect.poll(async () => (await tb.fake.serverDoc(path))?.state).toBe('rejected');
    expect((await tb.fake.serverDoc(path))?.error).toMatchObject({ reason: 'locked' });
    await expect(tb.title('c1')).toHaveValue('One');
    expect(await boardWrites(tb)).toEqual([]);
  });

  test('a locked board in the list has no Rename or Delete; an unlocked one keeps both', async ({
    tb,
  }) => {
    const other = { ...boardDoc('Other', 2, [cardDoc('o1', 1, 100, 100, 'O')]), lock: true };
    await bootBoard(tb, locked(), { clock: 'manual', others: { b2: other } });
    await tb.openBoardPanel();
    for (const name of ['Plan', 'Other']) {
      await expect(tb.boardRow(name).locator('.row-btn')).toHaveCount(0);
    }
    await tb.fake.remoteSet('boards/' + BOARD, open());
    await tb.tick(50);
    await expect(tb.boardRow('Plan').locator('.row-btn')).toHaveCount(2);
    await expect(tb.boardRow('Other').locator('.row-btn')).toHaveCount(0);
  });

  test('opening another board keeps each one its own lock', async ({ tb }) => {
    const other = boardDoc('Other', 2, [cardDoc('o1', 1, 100, 100, 'O')]);
    await bootBoard(tb, locked(), { clock: 'manual', others: { b2: other } });
    await expectLocked(tb);
    await tb.switchBoard('Other');
    await tb.tick(50);
    await tb.expectEditable();
    await expect(tb.page.locator('#app')).not.toHaveClass(/\blocked\b/);
    await tb.switchBoard('Plan');
    await tb.tick(50);
    await expectLocked(tb);
  });

  test('editing an unlocked board never writes a lock key', async ({ tb }) => {
    await bootBoard(tb, open(), { clock: 'manual' });
    await tb.typeTitle('c2', '?');
    await tb.leaveField();
    await tb.tick(500);
    const saved = await tb.fake.serverDoc('boards/' + BOARD);
    expect(saved).not.toHaveProperty('lock');
    expect(Object.keys(saved ?? {})).toEqual(Object.keys(open()));
  });

  test('view-only wins over the lock: the view-only state, no `locked` class', async ({ tb }) => {
    const fake = await tb.boot({ claude: { db: { docs: { ['boards/' + BOARD]: open() } } } });
    await fake.failNext({ op: 'db.set', code: 'revoked' });
    await tb.typeTitle('c1', ' x');
    await tb.expectViewOnly();
    await fake.remoteSet('boards/' + BOARD, locked());
    await expect(tb.page.locator('#app')).not.toHaveClass(/\blocked\b/);
    await tb.expectViewOnly();
  });
});
