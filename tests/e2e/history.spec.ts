// Undo / redo: shortcuts and buttons over several kinds of edit, the 500 ms
// checkpoint, the 100-step limit, a new edit clearing redo, and undo off in
// view-only mode (v1-map §2.13, T11; modules.md §5.12).
//
// The clock is manual: an undo step is whatever changed between two
// checkpoints, and a checkpoint is taken 500 ms after the last edit, so every
// test ticks past it explicitly. 600 ms also covers the 450 ms save.
import { boardDoc, cardDoc, expect, test, type Tether } from './fixtures';
import { customTag, frameDoc, linkDoc, typeTag } from './helpers/docs';
import { BOARD, bootBoard, selectLink } from './helpers/editing';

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
  // A description with text shows formatted; clicking it opens the text.
  await tb.card('h1').locator('.desc-view').click();
  await expect(tb.card('h1').locator('textarea.desc')).toBeFocused();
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

// ---------------------------------------------------------------------------
// histApply closes an open tag popover without saving (closeTagPop(true)),
// and closing applies a parked remote update on the spot, which pushes onto
// the undo stack and empties the redo stack: undo()/redo() hold on to the old
// redo array (`keep`) and put it back afterwards. The popover is reachable
// with the shortcut only when focus is not in its label input (the shortcut
// ignores typing) and not on a card either (a focused card blocks the
// application of a parked body), so the test clicks the popover's own
// background, which moves focus to the body without closing it.
//
// Pinned (the same under both commit orders): the board shown is the undone
// (or redone) one, never the parked remote body; exactly one write follows,
// the one scheduled by histApply, since the closed popover schedules none;
// the redo entries survive an undo, and the entry the parked body pushed
// stays on the undo stack (v1-quirk: a later Ctrl+Z goes "back" to the
// board that was just left).

const tagK1 = typeTag('k1', 'Risk');
const tagK2 = customTag('k2', 'ux', '#387dc9');
const popBoard = (t1: string) =>
  boardDoc('History', 1, [
    cardDoc('h1', 1, 100, 200, t1),
    cardDoc('h2', 2, 500, 200, 'Two', { tags: [tagK1, tagK2] }),
  ]);

for (const confirmOrder of ['resolve-first', 'snapshot-first'] as const) {
  test.describe(`history applied while a tag popover holds a parked remote update (${confirmOrder})`, () => {
    test.use({ confirmOrder });

    for (const route of ['type', 'custom'] as const) {
      for (const key of ['z', 'y'] as const) {
        test(`${route} tag, Ctrl+${key.toUpperCase()}`, async ({ tb, page }) => {
          await bootBoard(tb, popBoard('P'), { clock: 'manual' });
          await tb.typeTitle('h1', ' a');
          await tb.leaveField();
          await settle(tb, popBoard('P a'));
          await tb.typeTitle('h1', ' b');
          await tb.leaveField();
          await settle(tb, popBoard('P a b'));
          await undoBtn(tb).click(); // undo: [P], redo: [P a b]
          await settle(tb, popBoard('P a'));
          const before = (await tb.fake.writes()).length;

          await tagChipOf(tb, route === 'type' ? 'k1' : 'k2').click();
          await expect(page.locator('#tag-pop')).toBeVisible();
          if (route === 'custom') {
            await tb.tick(50); // the label takes focus on the next frame
            await expect(page.locator('#tag-label')).toBeFocused();
          }
          await page.locator('#tag-pop').click({ position: { x: 3, y: 3 } });
          await expect(page.locator('#tag-pop')).toBeVisible();
          await expect(page.locator('#tag-label')).not.toBeFocused();
          await tb.fake.remoteSet('boards/b1', popBoard('Remote'));
          await tb.tick(1_000);
          await expect(tb.title('h1')).toHaveValue('P a'); // parked
          expect((await tb.fake.writes()).length).toBe(before);

          await page.keyboard.press(`ControlOrMeta+${key}`);
          await expect(page.locator('#tag-pop')).toBeHidden();
          const shown = key === 'z' ? 'P' : 'P a b';
          await expect(tb.title('h1')).toHaveValue(shown);
          await expect(undoBtn(tb)).toBeEnabled();
          await expect(redoBtn(tb)).toBeEnabled({ enabled: key === 'z' });
          await tb.tick(1_000);
          await expect(tb.title('h1')).toHaveValue(shown);
          const wrote = (await tb.fake.writes()).slice(before);
          tb.expectDoc(
            wrote.map((w) => [w.status, w.body]),
            [['confirmed', popBoard(shown)]],
          );
          tb.expectDoc(await tb.fake.serverDoc('boards/b1'), popBoard(shown));
          await expect(tb.title('h1')).toHaveValue(shown);

          // What is left of the history: probe it with the keyboard.
          const trail: string[] = [];
          const press = async (k: string) => {
            await page.keyboard.press(`ControlOrMeta+${k}`);
            await tb.tick(600);
            trail.push(
              `${await tb.title('h1').inputValue()}|${await undoBtn(tb).isEnabled()}|${await redoBtn(tb).isEnabled()}`,
            );
          };
          for (const k of ['y', 'y', 'y', 'z', 'z', 'z', 'z']) await press(k);
          expect(trail).toEqual(
            key === 'z'
              ? [
                  'P a|true|true',
                  'P a b|true|false',
                  'P a b|true|false',
                  'P a|true|true',
                  'P|true|true',
                  'P a|false|true',
                  'P a|false|true',
                ]
              : [
                  'P a b|true|false',
                  'P a b|true|false',
                  'P a b|true|false',
                  'P a|true|true',
                  'P a|true|true',
                  'P|false|true',
                  'P|false|true',
                ],
          );
        });
      }
    }
  });
}

// ---------------------------------------------------------------------------
// histBusy: while a card or frame is dragged, a card resized or a link drawn
// (pointer held), undo and redo do nothing, and nothing of the history is
// lost: once the pointer is released the gesture is one more step.

const tagChipOf = (tb: Tether, tagId: string) =>
  tb.page.locator(`#cards .card[data-id="h2"] .tag[data-tag="${tagId}"]`);

type Held = { held(): Promise<void>; release(): Promise<void> };
type Gesture = {
  /** The board before the gesture, with the first card titled `t1`. */
  before(t1: string): ReturnType<typeof boardDoc>;
  /** The board saved once the gesture is done. */
  after(tb: Tether, t1: string): ReturnType<typeof boardDoc>;
  start(tb: Tether): Promise<Held>;
};

const frameBefore = frameDoc('f1', 'F', 80, 180, 304, 145, ['h1']);
const movedTo140 = 'matrix(1, 0, 0, 1, 140, 200)';

const busyGestures: Record<string, Gesture> = {
  'card drag': {
    before: (t1) => boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, t1), h2]),
    after: (_tb, t1) => boardDoc('History', 1, [cardDoc('h1', 1, 140, 200, t1), h2]),
    start: async (tb) => {
      const g = await tb.startCardDrag('h1');
      await g.moveBy(40, 0);
      return {
        held: () => expect(tb.card('h1')).toHaveCSS('transform', movedTo140),
        release: () => g.drop(),
      };
    },
  },
  'frame drag': {
    before: (t1) =>
      boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, t1), h2], { frames: [frameBefore] }),
    after: (_tb, t1) =>
      boardDoc('History', 1, [cardDoc('h1', 1, 140, 200, t1), h2], {
        frames: [frameDoc('f1', 'F', 120, 180, 304, 145, ['h1'])],
      }),
    start: async (tb) => {
      const m = tb.page.mouse;
      await m.move(230, 316); // inside the frame, below the card
      await m.down();
      await m.move(270, 316, { steps: 5 });
      return {
        held: () => expect(tb.card('h1')).toHaveCSS('transform', movedTo140),
        release: () => m.up(),
      };
    },
  },
  resize: {
    before: (t1) => boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, t1), h2]),
    after: (_tb, t1) =>
      boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, t1, { w: 364, h: 155 }), h2]),
    start: async (tb) => {
      await tb.card('h1').hover();
      const box = await tb.page.locator('#cards .card[data-id="h1"] .resize').boundingBox();
      if (!box) throw new Error('no resize corner');
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const m = tb.page.mouse;
      await m.move(x, y);
      await m.down();
      await m.move(x + 100, y + 50, { steps: 12 });
      return {
        held: () => expect(tb.card('h1')).toHaveClass(/\bresizing\b/),
        release: () => m.up(),
      };
    },
  },
  'link connect': {
    before: (t1) => boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, t1), h2]),
    after: (tb, t1) =>
      boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, t1), h2], {
        links: [linkDoc(tb.ids[0], 'h1', 'h2', 'forward', { as: 'right', bs: 'top' })],
      }),
    start: async (tb) => {
      await tb.card('h1').hover();
      const a = await tb.card('h1').locator('.anchor[data-side="right"]').boundingBox();
      const b = await tb.card('h2').boundingBox();
      if (!a || !b) throw new Error('connect: missing boxes');
      const m = tb.page.mouse;
      await m.move(a.x + a.width / 2, a.y + a.height / 2);
      await m.down();
      await m.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
      return {
        held: () => expect(tb.card('h2')).toHaveClass(/\bdrop-target\b/),
        release: () => m.up(),
      };
    },
  },
};

for (const [name, gesture] of Object.entries(busyGestures)) {
  for (const key of ['z', 'y'] as const) {
    test(`Ctrl+${key.toUpperCase()} during a ${name} does nothing`, async ({ tb, page }) => {
      await bootBoard(tb, gesture.before('One'), { clock: 'manual' });
      await tb.typeTitle('h1', ' a');
      await tb.leaveField();
      await settle(tb, gesture.before('One a'));
      await tb.typeTitle('h1', ' b');
      await tb.leaveField();
      await settle(tb, gesture.before('One a b'));
      await undoBtn(tb).click(); // undo: [One], redo: [One a b]
      await settle(tb, gesture.before('One a'));
      const before = (await tb.fake.writes()).length;

      const hold = await gesture.start(tb);
      await hold.held();
      await page.keyboard.press(`ControlOrMeta+${key}`);
      await tb.tick(100);
      await hold.held();
      await expect(tb.title('h1')).toHaveValue('One a');
      await expect(undoBtn(tb)).toBeEnabled();
      await expect(redoBtn(tb)).toBeEnabled();
      expect((await tb.fake.writes()).length).toBe(before);

      await hold.release();
      await settle(tb, gesture.after(tb, 'One a'));
      await expect(tb.title('h1')).toHaveValue('One a');
      // The gesture is one more step and cleared redo; the earlier steps are
      // still behind it.
      await expect(redoBtn(tb)).toBeDisabled();
      await page.keyboard.press('ControlOrMeta+z');
      await settle(tb, gesture.before('One a'));
      await page.keyboard.press('ControlOrMeta+z');
      await settle(tb, gesture.before('One'));
      await expect(undoBtn(tb)).toBeDisabled();
    });
  }
}

// ---------------------------------------------------------------------------
// After an undo nothing stays selected or highlighted, and the tidy toast
// goes away with its Undo (tidyUndo is dropped).

const far = cardDoc('h2', 2, 800, 200, 'Two'); // a long link, clear of its toolbar
const sel = boardDoc('History', 1, [h1, far], {
  links: [linkDoc('l1', 'h1', 'h2', 'forward', { as: 'right', bs: 'left' })],
});
const selEdited = boardDoc('History', 1, [cardDoc('h1', 1, 100, 200, 'One a'), far], {
  links: [linkDoc('l1', 'h1', 'h2', 'forward', { as: 'right', bs: 'left' })],
});
const litLinks = (tb: Tether) => tb.page.locator('#links-front .link-front.on');

async function editOne(tb: Tether) {
  await bootBoard(tb, sel, { clock: 'manual' });
  await tb.typeTitle('h1', ' a');
  await tb.leaveField();
  await settle(tb, selEdited);
}

test('undo clears the card selection and the highlight that follows it', async ({ tb, page }) => {
  await editOne(tb);
  await tb.selectCard('h1');
  await expect(tb.card('h1')).toHaveClass(/\bselected\b/);
  await page.mouse.move(640, 650); // off the cards: only the selection lights the link
  await expect(litLinks(tb)).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(tb.title('h1')).toHaveValue('One');
  await expect(page.locator('#cards .card.selected, #cards .card.multi')).toHaveCount(0);
  await expect(litLinks(tb)).toHaveCount(0);
  await settle(tb, sel);
});

test('undo clears a link selection and its toolbar', async ({ tb, page }) => {
  await editOne(tb);
  await selectLink(tb, 'l1');
  await page.mouse.move(640, 650);
  await expect(litLinks(tb)).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(tb.title('h1')).toHaveValue('One');
  await expect(page.locator('#link-tools')).not.toHaveClass(/\bshow\b/);
  await expect(litLinks(tb)).toHaveCount(0);
  await settle(tb, sel);
});

test('undo clears a multi-selection', async ({ tb, page }) => {
  await editOne(tb);
  await page.mouse.click(640, 650); // focus off the field
  await page.keyboard.press('ControlOrMeta+a');
  await expect(page.locator('#cards .card.multi')).toHaveCount(2);
  await expect(litLinks(tb)).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(tb.title('h1')).toHaveValue('One');
  await expect(page.locator('#cards .card.multi, #cards .card.selected')).toHaveCount(0);
  await expect(litLinks(tb)).toHaveCount(0);
  await settle(tb, sel);
});

test('undo clears the card hover highlight', async ({ tb, page }) => {
  await editOne(tb);
  await tb.card('h2').hover();
  await expect(litLinks(tb)).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(tb.title('h1')).toHaveValue('One');
  // The pointer has not moved, but the hover is forgotten.
  await expect(litLinks(tb)).toHaveCount(0);
  await settle(tb, sel);
});

test('undo hides the tidy toast and its Undo no longer does anything', async ({ tb, page }) => {
  const messy = boardDoc(
    'History',
    1,
    [cardDoc('A', 1, 600, 380, 'Start'), cardDoc('B', 2, 100, 150, 'Left')],
    { links: [linkDoc('l1', 'A', 'B', 'forward', { as: 'left', bs: 'right' })] },
  );
  const tidied = boardDoc(
    'History',
    1,
    [cardDoc('A', 1, 100, 150, 'Start'), cardDoc('B', 2, 474, 150, 'Left')],
    {
      links: [linkDoc('l1', 'A', 'B', 'forward', { as: 'right', bs: 'left' })],
    },
  );
  await bootBoard(tb, messy);
  await page.locator('#tidy').click();
  await expect(page.locator('#toast')).toBeVisible();
  await expect(page.locator('#toast-undo')).toBeVisible();
  await tb.expectSaved(BOARD, tidied);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('#toast')).toBeHidden();
  await tb.expectSaved(BOARD, messy);
  await expect(tb.card('A')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 600, 380)');
  // Its Undo is gone with the toast: firing it anyway changes nothing.
  await page.locator('#toast-undo').dispatchEvent('click');
  await tb.tick(1_000);
  await tb.expectSaved(BOARD, messy);
  await expect(tb.card('A')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 600, 380)');
  // Redoing the tidy brings no toast back either.
  await page.keyboard.press('ControlOrMeta+y');
  await tb.expectSaved(BOARD, tidied);
  await expect(page.locator('#toast')).toBeHidden();
  await page.locator('#toast-undo').dispatchEvent('click');
  await tb.tick(1_000);
  await tb.expectSaved(BOARD, tidied);
});
