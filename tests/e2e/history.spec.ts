// Undo / redo: shortcuts and buttons over several kinds of edit, the 500 ms
// checkpoint, the 100-step limit, a new edit clearing redo, and undo off in
// view-only mode (v1-map §2.13, T11; modules.md §5.12).
//
// The clock is manual: an undo step is whatever changed between two
// checkpoints, and a checkpoint is taken 500 ms after the last edit, so every
// test ticks past it explicitly. 600 ms also covers the 450 ms save.
import { boardDoc, cardDoc, expect, test, type Tether } from './fixtures';
import { frameDoc, linkDoc } from './helpers/docs';
import { BOARD, bootBoard } from './helpers/editing';

const h1 = cardDoc('h1', 1, 100, 200, 'One');
const h2 = cardDoc('h2', 2, 500, 200, 'Two');
const s0 = boardDoc('History', 1, [h1, h2]);

const undoBtn = (tb: Tether) => tb.page.locator('#undo');
const redoBtn = (tb: Tether) => tb.page.locator('#redo');

/** Ticks past the checkpoint and the save, then checks the saved board. */
async function settle(tb: Tether, doc: ReturnType<typeof boardDoc>) {
  await tb.tick(600);
  await tb.expectSaved(BOARD, doc);
}

test('undo and redo over a move, a link, a checkbox and a title', async ({ tb, page }) => {
  await bootBoard(tb, s0, { clock: 'manual' });
  await expect(undoBtn(tb)).toBeDisabled();
  await expect(redoBtn(tb)).toBeDisabled();

  await tb.dragCard('h1', 40, 0);
  await expect(undoBtn(tb)).toBeEnabled(); // a checkpoint is pending
  const s1 = boardDoc('History', 1, [cardDoc('h1', 1, 140, 200, 'One'), h2]);
  await settle(tb, s1);

  await tb.connect('h1', 'h2', 'right');
  const link = linkDoc(tb.ids[0], 'h1', 'h2', 'forward', { as: 'right', bs: 'top' });
  const s2 = boardDoc('History', 1, [cardDoc('h1', 1, 140, 200, 'One'), h2], { links: [link] });
  await settle(tb, s2);

  await tb.card('h2').locator('.check').click();
  const doneH2 = cardDoc('h2', 2, 500, 200, 'Two', { done: true });
  const s3 = boardDoc('History', 1, [cardDoc('h1', 1, 140, 200, 'One'), doneH2], {
    links: [link],
  });
  await settle(tb, s3);

  await tb.typeTitle('h2', ' x');
  await tb.leaveField();
  const s4 = boardDoc(
    'History',
    1,
    [cardDoc('h1', 1, 140, 200, 'One'), cardDoc('h2', 2, 500, 200, 'Two x', { done: true })],
    { links: [link] },
  );
  await settle(tb, s4);
  await expect(redoBtn(tb)).toBeDisabled();

  await page.keyboard.press('ControlOrMeta+z');
  await expect(tb.title('h2')).toHaveValue('Two');
  await expect(redoBtn(tb)).toBeEnabled();
  await settle(tb, s3);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(tb.card('h2')).not.toHaveClass(/\bdone\b/);
  await settle(tb, s2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('#links-back .link-hit')).toHaveCount(0);
  await settle(tb, s1);
  await undoBtn(tb).click();
  await expect(tb.card('h1')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 100, 200)');
  await settle(tb, s0);
  await expect(undoBtn(tb)).toBeDisabled();

  await page.keyboard.press('ControlOrMeta+Shift+z');
  await settle(tb, s1);
  await page.keyboard.press('ControlOrMeta+y');
  await settle(tb, s2);
  await redoBtn(tb).click();
  await settle(tb, s3);
  await redoBtn(tb).click();
  await settle(tb, s4);
  await expect(redoBtn(tb)).toBeDisabled();
  await expect(undoBtn(tb)).toBeEnabled();
});

test('edits within 500 ms of each other are one undo step', async ({ tb, page }) => {
  await bootBoard(tb, s0, { clock: 'manual' });
  await tb.typeTitle('h1', ' a');
  await tb.tick(400);
  await tb.typeTitle('h2', ' b');
  await tb.leaveField();
  await settle(
    tb,
    boardDoc('History', 1, [
      cardDoc('h1', 1, 100, 200, 'One a'),
      cardDoc('h2', 2, 500, 200, 'Two b'),
    ]),
  );
  await page.keyboard.press('ControlOrMeta+z');
  await settle(tb, s0);
  await expect(undoBtn(tb)).toBeDisabled();
});

test('undo within 500 ms of an edit takes the checkpoint first', async ({ tb, page }) => {
  await bootBoard(tb, s0, { clock: 'manual' });
  await tb.typeTitle('h1', ' a');
  await tb.leaveField();
  await tb.tick(200); // the save has not run, the checkpoint is still pending
  expect(await tb.fake.writes()).toEqual([]);
  await expect(undoBtn(tb)).toBeEnabled();
  await page.keyboard.press('ControlOrMeta+z');
  await expect(tb.title('h1')).toHaveValue('One');
  await expect(undoBtn(tb)).toBeDisabled();
  await expect(redoBtn(tb)).toBeEnabled();
  // The board is back to what was saved: nothing to write.
  await settle(tb, s0);
  expect(await tb.fake.writes()).toEqual([]);
  await redoBtn(tb).click();
  await settle(tb, boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, 'One a'), h2]));
});

test('shortcuts are ignored while typing', async ({ tb, page }) => {
  await bootBoard(tb, s0, { clock: 'manual' });
  await tb.typeTitle('h1', 'a'); // one character: one native undo step
  await tb.tick(600);
  await tb.title('h1').click();
  // The board's undo stays out of it: the textarea's own undo takes the key
  // and reverts the typing as an ordinary edit, which the board then records.
  await page.keyboard.press('ControlOrMeta+z');
  await expect(tb.title('h1')).toHaveValue('One');
  await expect(redoBtn(tb)).toBeDisabled();
  await tb.leaveField();
  await settle(tb, s0);
  await expect(undoBtn(tb)).toBeEnabled();
  await undoBtn(tb).click();
  await settle(tb, boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, 'Onea'), h2]));
});

test('a new edit clears redo once its checkpoint is taken', async ({ tb }) => {
  await bootBoard(tb, s0, { clock: 'manual' });
  await tb.typeTitle('h1', ' a');
  await tb.leaveField();
  await tb.tick(600);
  await undoBtn(tb).click();
  await settle(tb, s0);
  await expect(redoBtn(tb)).toBeEnabled();

  // The checkpoint of the new edit lands 500 ms after it: redo stays enabled
  // until then.
  await tb.typeTitle('h2', ' b');
  await tb.tick(499);
  await expect(redoBtn(tb)).toBeEnabled();
  await tb.tick(1);
  await expect(redoBtn(tb)).toBeDisabled();
  await tb.leaveField();
  const s2 = boardDoc('History', 1, [h1, cardDoc('h2', 2, 500, 200, 'Two b')]);
  await settle(tb, s2);

  // v1-quirk: redo looks enabled in that window, but pressing it first takes
  // the checkpoint, which clears redo: nothing is redone.
  await undoBtn(tb).click();
  await settle(tb, s0);
  await tb.typeTitle('h1', ' c');
  await tb.tick(100);
  await expect(redoBtn(tb)).toBeEnabled();
  await redoBtn(tb).click();
  await expect(redoBtn(tb)).toBeDisabled();
  await settle(tb, boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, 'One c'), h2]));
});

test('history keeps the last 100 steps', async ({ tb, page }) => {
  await bootBoard(tb, s0, { clock: 'manual' });
  await tb.typeTitle('h1', '');
  for (let i = 0; i < 101; i++) {
    await page.keyboard.type('x');
    await tb.tick(500);
  }
  await tb.leaveField();
  await settle(
    tb,
    boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, 'One' + 'x'.repeat(101)), h2]),
  );
  for (let i = 0; i < 100; i++) await page.keyboard.press('ControlOrMeta+z');
  // The 101st step back (to plain "One") fell off the stack.
  await expect(undoBtn(tb)).toBeDisabled();
  await expect(tb.title('h1')).toHaveValue('Onex');
  await page.keyboard.press('ControlOrMeta+z');
  await settle(tb, boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, 'Onex'), h2]));
  for (let i = 0; i < 100; i++) await page.keyboard.press('ControlOrMeta+y');
  await expect(redoBtn(tb)).toBeDisabled();
  await settle(
    tb,
    boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, 'One' + 'x'.repeat(101)), h2]),
  );
});

test('view-only mode turns undo and redo off', async ({ tb, page }) => {
  await bootBoard(tb, s0, { clock: 'manual' });
  const fake = tb.fake;
  await tb.typeTitle('h1', ' a');
  await tb.leaveField();
  const edited = boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, 'One a'), h2]);
  await settle(tb, edited);
  await expect(undoBtn(tb)).toBeEnabled();

  await fake.revoke();
  await tb.expectViewOnly();
  await page.keyboard.press('ControlOrMeta+z');
  await tb.tick(600);
  await expect(tb.title('h1')).toHaveValue('One a');
  await expect(undoBtn(tb)).toBeDisabled();
  await expect(redoBtn(tb)).toBeDisabled();
  expect((await fake.writes()).map((w) => w.status)).toEqual(['confirmed']);
});

// T9: histApply recomputes the history snapshot after rendering, because
// rendering can change the board. v1 writes each frame's box (from the cards'
// measured height) into the frame on every render, and a card's description
// is taller while focused (it is clamped to 3 lines otherwise). So the
// checkpoint taken while the description is focused stores the tall box; once
// the field is left the board holds the short one, and applying that
// checkpoint draws the short box again. If the history kept the popped
// string as its snapshot, the next undo/redo would see a change, push it and
// clear redo (nothing could be redone).
test('undo applies a checkpoint that rendering changes; redo still works', async ({ tb, page }) => {
  const desc = 'a\nb\nc\nd\ne\nf';
  const frameShort = frameDoc('f1', 'F', 80, 180, 304, 208, ['h1']);
  const frameTall = frameDoc('f1', 'F', 80, 180, 304, 247, ['h1']);
  const withDesc = (d: string) => cardDoc('h1', 1, 100, 200, 'One', { desc: d });
  const s0 = boardDoc('History', 1, [withDesc(desc), h2], { frames: [frameShort] });
  // Checkpoint taken with the description focused: tall box.
  const sTall = boardDoc('History', 1, [withDesc(desc + 'x'), h2], { frames: [frameTall] });
  const sTallEdited = boardDoc(
    'History',
    1,
    [withDesc(desc + 'x'), cardDoc('h2', 2, 500, 200, 'Two b')],
    { frames: [frameShort] },
  );
  // What the popped checkpoint draws: its text, but the short box.
  const sUndone = boardDoc('History', 1, [withDesc(desc + 'x'), h2], { frames: [frameShort] });

  await bootBoard(tb, s0, { clock: 'manual' });
  const field = tb.card('h1').locator('textarea.desc');
  await field.click();
  await page.keyboard.press('ControlOrMeta+End');
  await page.keyboard.type('x');
  await tb.tick(600);
  await tb.expectSaved(BOARD, sTall);

  // Leaving the description shrinks the frame; the title edit is the next step.
  await tb.typeTitle('h2', ' b');
  await tb.leaveField();
  await settle(tb, sTallEdited);
  await expect(undoBtn(tb)).toBeEnabled();
  await expect(redoBtn(tb)).toBeDisabled();

  await undoBtn(tb).click();
  await expect(tb.title('h2')).toHaveValue('Two');
  await settle(tb, sUndone);
  await expect(undoBtn(tb)).toBeEnabled();
  await expect(redoBtn(tb)).toBeEnabled();

  await redoBtn(tb).click();
  await expect(tb.title('h2')).toHaveValue('Two b');
  await settle(tb, sTallEdited);
  await expect(undoBtn(tb)).toBeEnabled();
  await expect(redoBtn(tb)).toBeDisabled();

  // And all the way back: both steps, then forward again.
  await page.keyboard.press('ControlOrMeta+z');
  await settle(tb, sUndone);
  await page.keyboard.press('ControlOrMeta+z');
  await settle(tb, s0);
  await expect(undoBtn(tb)).toBeDisabled();
  await expect(redoBtn(tb)).toBeEnabled();
  await page.keyboard.press('ControlOrMeta+y');
  await settle(tb, sUndone);
  await expect(undoBtn(tb)).toBeEnabled();
  await expect(redoBtn(tb)).toBeEnabled();
});
