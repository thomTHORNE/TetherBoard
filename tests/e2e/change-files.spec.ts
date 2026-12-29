// Importing a change file into one board (docs/specs/change-files.md section 3,
// workflow-map row 29A): the review screen in the boards panel, Apply and its
// undo. The file format and the pure rules are pinned by tests/unit/changes/.
//
// Where "no write" is the point, the clock is manual, so the 460 ms save
// debounce can be run through before the write log is read.
import type { Locator } from '@playwright/test';
import { clean } from '../../src/schema/clean';
import { boardDoc, cardDoc, expect, FIXED_NOW, KEYS, test, type Tether } from './fixtures';
import type { JsonObject } from './fixtures';
import { BOARD, bootBoard } from './helpers/editing';
import { importFile, ioMsg, jsonFile, toastText, type TestFile } from './helpers/media';

// ---------------------------------------------------------------- boards

const DESC = 'alpha\nbeta';
const c1 = cardDoc('c1', 1, 100, 200, 'Login flow', { desc: DESC });
const c2 = cardDoc('c2', 2, 500, 200, 'Session storage');
const c3 = cardDoc('c3', 3, 900, 200, 'Old idea');

const main = (cards = [c1, c2, c3], rest: { seq?: number } = {}): JsonObject =>
  boardDoc('Architecture', 1, cards, rest);
const beta = boardDoc('Beta', 2, [cardDoc('o1', 1, 100, 200, 'Elsewhere')]);
const OTHERS = { b2: beta };

// ---------------------------------------------------------------- files

const retitle = (id: string, title: string): JsonObject => ({
  op: 'patchCard',
  id,
  set: { title },
});
const done = (id: string): JsonObject => ({ op: 'setStatus', id, status: 'done' });
const remove = (id: string): JsonObject => ({ op: 'removeCard', id });
const add = (id: string, title: string, y = 500): JsonObject => ({
  op: 'addCard',
  card: { id, x: 100, y, title, desc: '', done: false, tags: [] },
});
const editDesc = (card: string, old: string, next: string): JsonObject => ({
  op: 'editText',
  card,
  field: 'desc',
  old,
  new: next,
});
const comment = (card: string, id: string, text: string): JsonObject => ({
  op: 'addComment',
  card,
  comment: { id, text },
});

/** Before FIXED_NOW, so a comment takes this time and not the clamped one. */
const AT = '2025-12-31T10:00:00Z';

const changes = (ops: JsonObject[], extra: JsonObject = {}): TestFile =>
  jsonFile('changes.json', {
    app: 'tether-board',
    kind: 'changes',
    v: 1,
    board: BOARD,
    at: AT,
    ops,
    ...extra,
  });

/** One added, two changed, one removed. */
const OPS = [retitle('c1', 'Login flow v2'), done('c2'), remove('c3'), add('n1', 'Rate limits')];

/** A card an agent added, as saved. */
const contributed = (id: string, num: number, title: string, y = 500) => {
  const { tags, num: n, done: d, ...rest } = cardDoc(id, num, 100, y, title);
  return { ...rest, done: d, contributed: true, tags, num: n };
};

/** `main()` after OPS. */
const applied = (): JsonObject =>
  main(
    [
      cardDoc('c1', 1, 100, 200, 'Login flow v2', { desc: DESC }),
      cardDoc('c2', 2, 500, 200, 'Session storage', { done: true }),
      contributed('n1', 4, 'Rate limits'),
    ],
    { seq: 4 },
  );

// ---------------------------------------------------------------- the page

const panel = (tb: Tether): Locator => tb.boardPanel;
const review = (tb: Tether): Locator => tb.page.locator('#change-review');
const head = (tb: Tether): Locator => tb.page.locator('#board-title');
const count = (tb: Tether): Locator => tb.page.locator('#board-count');
const ok = (tb: Tether): Locator => tb.page.locator('#change-ok');
const cancel = (tb: Tether): Locator => tb.page.locator('#change-cancel');
const warn = (tb: Tether): Locator => review(tb).locator('.chg-warn');
const undoBtn = (tb: Tether): Locator => tb.page.locator('#toast-undo');
const rowsOf = (tb: Tether, kind: 'added' | 'changed' | 'removed'): Locator =>
  review(tb).locator(`.chg-row[data-kind="${kind}"]`);

const CHANGED_WHILE_LOOKING = 'The board changed while you were looking. Check again.';
const STALE =
  'This board changed after it was exported for the agent. Check the old text below before you apply.';

const expectState = (tb: Tether, state: string): Promise<void> =>
  expect(review(tb)).toHaveAttribute('data-state', state);

/** Imports `file` and waits for the screen `state`. */
async function openFile(tb: Tether, file: TestFile, state: string): Promise<void> {
  await importFile(tb, file);
  await expectState(tb, state);
  await expect(panel(tb)).toHaveAttribute('data-form', 'changes');
  await expect(review(tb)).toBeVisible();
}

/** The review is gone and the panel is closed or shows the list again. */
async function expectNoReview(tb: Tether): Promise<void> {
  await expect(review(tb)).toBeHidden();
  await expect(panel(tb)).not.toHaveAttribute('data-form', 'changes');
}

async function expectList(tb: Tether): Promise<void> {
  await expectNoReview(tb);
  await expect(tb.page.locator('#board-list')).toBeVisible();
  await expect(head(tb)).toHaveText('Boards');
}

/** Every document the test could have touched, as text. */
const everyDoc = async (tb: Tether, board = BOARD): Promise<string> =>
  JSON.stringify([
    await tb.fake.serverDocs('boards'),
    await tb.fake.serverDocs('groups'),
    await tb.fake.serverDocs(`boards/${board}/changes`),
  ]);

const writeLog = async (tb: Tether): Promise<string[]> =>
  (await tb.fake.writes()).map((w) => `${w.op} ${w.path}`);

/** Runs saves and deliveries, then asserts nothing was written at all. */
async function expectNothingWritten(tb: Tether, before: string): Promise<void> {
  await tb.tick(2_000);
  expect(await writeLog(tb)).toEqual([]);
  expect(await everyDoc(tb)).toBe(before);
}

const boot = (tb: Tether, doc = main()): Promise<void> =>
  bootBoard(tb, doc, { clock: 'manual', others: OTHERS });

const isBold = async (l: Locator): Promise<void> => {
  await expect
    .poll(() => l.evaluate((el) => Number(getComputedStyle(el).fontWeight)))
    .toBeGreaterThanOrEqual(600);
};

const panelWidth = async (tb: Tether): Promise<number> =>
  Math.round((await panel(tb).boundingBox())!.width);

// ---------------------------------------------------------------- the screens

test.describe('the preview', () => {
  test('header, sections, rows, note, foot and buttons; nothing is written', async ({ tb }) => {
    await boot(tb);
    const before = await everyDoc(tb);
    await openFile(tb, changes(OPS, { note: 'Close the login work' }), 'preview');

    await expect(head(tb)).toHaveText('Changes for Architecture');
    await expect(count(tb)).toHaveText('1 added · 2 changed · 1 removed');
    await expect(review(tb).locator('.chg-note')).toHaveText(
      'Note from the agent: Close the login work',
    );
    await expect(warn(tb)).toHaveCount(0);
    await expect(review(tb).locator('.chg-head')).toHaveText([
      /^Added\D*1$/,
      /^Changed\D*2$/,
      /^Removed\D*1$/,
    ]);

    await expect(rowsOf(tb, 'added')).toHaveCount(1);
    await expect(rowsOf(tb, 'added').locator('.chg-title')).toHaveText('Rate limits');
    await expect(rowsOf(tb, 'added').locator('.chg-num')).toHaveCount(0);
    await expect(rowsOf(tb, 'added').locator('.chg-line')).toHaveText(['New card']);

    const changed = rowsOf(tb, 'changed');
    await expect(changed.locator('.chg-title')).toHaveText(['Login flow v2', 'Session storage']);
    await expect(changed.locator('.chg-num')).toHaveText([/^#?1$/, /^#?2$/]);
    await expect(changed.first().locator('.chg-old')).toContainText('Login flow');
    await expect(changed.first().locator('.chg-new')).toContainText('Login flow v2');
    await expect(changed.nth(1).locator('.chg-line')).toHaveText(['Status: Active → Done']);

    await expect(rowsOf(tb, 'removed').locator('.chg-title')).toHaveText('Old idea');
    await expect(rowsOf(tb, 'removed').locator('.chg-num')).toHaveText(/^#?3$/);

    await expect(review(tb)).toContainText('Undo takes it all back.');
    await expect(cancel(tb)).toHaveText('Cancel');
    await expect(ok(tb)).toHaveText('Apply 4 changes');
    await expect(cancel(tb)).toBeFocused();
    expect(await panelWidth(tb)).toBe(440);
    await expect(ioMsg(tb)).toHaveText('');

    // Before Apply neither the board in the page nor the saved one changes.
    await expect(tb.title('c1')).toHaveValue('Login flow');
    await expect(tb.card('c3')).toHaveCount(1);
    await expect(tb.card('n1')).toHaveCount(0);
    await expectNothingWritten(tb, before);
  });

  test('a new card shows its whole description, as text', async ({ tb }) => {
    await boot(tb);
    const desc = 'Five tries a minute\n<b>per address</b>';
    const card = { id: 'n1', x: 100, y: 500, title: 'Rate limits', desc };
    await openFile(tb, changes([{ op: 'addCard', card }]), 'preview');
    const added = rowsOf(tb, 'added');
    await expect(added.locator('.chg-line')).toHaveText(['New card', 'Description']);
    expect(await added.locator('.chg-new').textContent()).toBe(desc);
    await expect(added.locator('.chg-old')).toHaveCount(0);
    await ok(tb).click();
    await expect(tb.card('n1').locator('textarea.desc')).toHaveValue(desc);
  });

  test('one change: singular button, only its section, no note', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes([editDesc('c1', 'beta', 'gamma')]), 'preview');
    await expect(count(tb)).toHaveText('1 changed');
    await expect(review(tb).locator('.chg-head')).toHaveText([/^Changed\D*1$/]);
    await expect(review(tb).locator('.chg-note')).toHaveCount(0);
    await expect(warn(tb)).toHaveCount(0);
    await expect(review(tb).locator('.chg-old')).toContainText('beta');
    await expect(review(tb).locator('.chg-new')).toContainText('gamma');
    await expect(review(tb).locator('.chg-old')).not.toContainText('alpha');
    await expect(ok(tb)).toHaveText('Apply 1 change');
  });

  test('a base that is not the board’s stamp warns; the right one does not', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes(OPS, { base: 'stale0' }), 'preview');
    await expect(warn(tb)).toHaveText(STALE);
    await cancel(tb).click();

    // Loaded here, after the screen showed: the stamp is what 29B will write.
    const path: string = '../../src/changes/change-file';
    const { boardStamp } = (await import(path)) as { boardStamp: (b: unknown) => string };
    await openFile(tb, changes(OPS, { base: boardStamp(clean(main())) }), 'preview');
    await expect(warn(tb)).toHaveCount(0);
  });

  const comments = [comment('c1', 'k1', 'Shipped'), comment('c2', 'k2', 'Too')];
  const rename = { op: 'renameBoard', name: 'Arch 2' };
  for (const [what, ops, foot] of [
    ['one comment', [done('c2'), comments[0]!], 'Undo takes it all back, except the comment.'],
    ['two comments', [done('c2'), ...comments], 'Undo takes it all back, except the comments.'],
    ['a new name', [done('c2'), rename], 'Undo takes it all back, except the name.'],
    [
      'a comment and a name',
      [done('c2'), comments[0]!, rename],
      'Undo takes it all back, except the comment and the name.',
    ],
    ['only a comment', [comments[0]!], 'Undo doesn’t take this back.'],
  ] as const) {
    test(`the foot says what Undo keeps: ${what}`, async ({ tb }) => {
      await boot(tb);
      await openFile(tb, changes([...ops]), 'preview');
      await expect(review(tb)).toContainText(foot);
    });
  }

  test('a renamed board that is no sheet gets no sheet line', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes([{ op: 'renameBoard', name: 'Arch 2' }]), 'preview');
    await expect(rowsOf(tb, 'changed').locator('.chg-title')).toHaveText('Board name');
    await expect(rowsOf(tb, 'changed')).toContainText('Architecture → Arch 2');
    await expect(review(tb)).not.toContainText('The sheet keeps its own name.');
  });

  test('a panel that was closed is opened for the review', async ({ tb }) => {
    await boot(tb);
    await expect(panel(tb)).toBeHidden();
    await tb.page.locator('#import-file').setInputFiles(changes(OPS));
    await expectState(tb, 'preview');
    await expect(panel(tb)).toBeVisible();
  });
});

test.describe('the screens that change nothing', () => {
  test('missing: the board isn’t here', async ({ tb }) => {
    await boot(tb);
    const before = await everyDoc(tb);
    await openFile(tb, changes(OPS, { board: 'gone' }), 'missing');
    await expect(head(tb)).toHaveText('Import a change file');
    await expect(count(tb)).toHaveText('');
    await expect(review(tb)).toContainText('This change file is for a board that isn’t here.');
    await expect(review(tb)).toContainText('Nothing was changed.');
    await expect(cancel(tb)).toHaveText('Close');
    await expect(cancel(tb)).toBeFocused();
    await expect(ok(tb)).toBeHidden();
    expect(await panelWidth(tb)).toBe(400);
    await cancel(tb).click();
    await expectList(tb);
    await expectNothingWritten(tb, before);
  });

  test('other: a board, with Open and Cancel', async ({ tb }) => {
    await boot(tb);
    const before = await everyDoc(tb);
    await openFile(tb, changes([retitle('o1', 'Here')], { board: 'b2' }), 'other');
    await expect(head(tb)).toHaveText('Import a change file');
    await expect(count(tb)).toHaveText('');
    await expect(review(tb)).toContainText(
      'This change file is for the board Beta. You have Architecture open.',
    );
    await isBold(review(tb).getByText('Beta', { exact: true }));
    await isBold(review(tb).getByText('Architecture', { exact: true }));
    await expect(review(tb)).toContainText('You see the changes before anything is applied.');
    await expect(cancel(tb)).toHaveText('Cancel');
    await expect(cancel(tb)).toBeFocused();
    await expect(ok(tb)).toHaveText('Open Beta');
    expect(await panelWidth(tb)).toBe(400);
    await cancel(tb).click();
    await expectList(tb);
    await expectNothingWritten(tb, before);
  });

  test('locked: a locked board is left alone', async ({ tb }) => {
    await boot(tb, { ...main(), lock: true });
    const before = await everyDoc(tb);
    await openFile(tb, changes(OPS), 'locked');
    await expect(head(tb)).toHaveText('Changes for Architecture');
    await expect(count(tb)).toHaveText('');
    await expect(review(tb)).toContainText(
      'Architecture is locked for everyone. Switch it to Edit, then import the file again.',
    );
    await isBold(review(tb).getByText('Architecture is locked for everyone.', { exact: true }));
    await expect(review(tb)).toContainText('Nothing was changed.');
    await expect(cancel(tb)).toHaveText('Close');
    await expect(cancel(tb)).toBeFocused();
    await expect(ok(tb)).toBeHidden();
    expect(await panelWidth(tb)).toBe(400);
    await cancel(tb).click();
    await expectList(tb);
    await expectNothingWritten(tb, before);
  });

  for (const [what, ops] of [
    ['a status the card already has', [{ op: 'setStatus', id: 'c2', status: 'active' }]],
    ['a card added and removed again', [add('n1', 'Gone'), remove('n1')]],
  ] as const) {
    test(`nothing: ${what}`, async ({ tb }) => {
      await boot(tb);
      const before = await everyDoc(tb);
      await openFile(tb, changes([...ops]), 'nothing');
      await expect(head(tb)).toHaveText('Changes for Architecture');
      await expect(count(tb)).toHaveText('');
      await expect(review(tb)).toContainText('Everything in this file is already on the board.');
      await expect(review(tb)).toContainText('Nothing to change.');
      await expect(cancel(tb)).toHaveText('Close');
      await expect(cancel(tb)).toBeFocused();
      await expect(ok(tb)).toBeHidden();
      expect(await panelWidth(tb)).toBe(400);
      await cancel(tb).click();
      await expectList(tb);
      await expectNothingWritten(tb, before);
    });
  }
});

test.describe('a rejected file', () => {
  const bad = editDesc('c2', 'zzz', 'yyy');
  const three = [retitle('c1', 'One!'), bad, remove('c3')];

  test('an op that doesn’t fit: the card, the op, the reason, and the report', async ({
    tb,
    context,
  }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await boot(tb);
    const before = await everyDoc(tb);
    await openFile(tb, changes(three), 'rejected');
    await expect(head(tb)).toHaveText('Changes for Architecture');
    await expect(count(tb)).toHaveText('3 changes');
    const box = review(tb).locator('.chg-box');
    await expect(box).toContainText('Nothing was changed.');
    await expect(box).toContainText(
      'One of the 3 changes doesn’t fit this board, so none was applied.',
    );
    await isBold(box.getByText('Nothing was changed.', { exact: true }));
    await expect(review(tb)).toContainText('#2 Session storage');
    await expect(review(tb)).toContainText('Change 2 of 3, edit description');
    await expect(review(tb).locator('.chg-reason')).toHaveText(
      'The text to replace isn’t on the card: “zzz”',
    );
    await expect(review(tb)).toContainText(
      'Paste the report to the agent to get a corrected file.',
    );
    await expect(cancel(tb)).toHaveText('Close');
    await expect(cancel(tb)).toBeFocused();
    await expect(ok(tb)).toHaveText('Copy report');
    expect(await panelWidth(tb)).toBe(440);

    await ok(tb).click();
    await expect(ok(tb)).toHaveText('Copied');
    expect(await tb.page.evaluate(() => navigator.clipboard.readText())).toBe(
      [
        'TetherBoard did not apply the change file. Nothing was changed.',
        'Board: Architecture (b1)',
        'Operation 2 of 3 (ops[1]): text not found',
        JSON.stringify(bad),
        'No operation of the file was applied. Fix this one and send the whole file again.',
      ].join('\n'),
    );

    await cancel(tb).click();
    await expectList(tb);
    await expect(ioMsg(tb)).toHaveText('');
    await expectNothingWritten(tb, before);
  });

  test('a single op on a card that isn’t there: the op’s name stands for the card', async ({
    tb,
  }) => {
    await boot(tb);
    await openFile(tb, changes([done('nope')]), 'rejected');
    await expect(count(tb)).toHaveText('1 change');
    await expect(review(tb).locator('.chg-box')).toContainText(
      'The change doesn’t fit this board, so it wasn’t applied.',
    );
    await expect(review(tb)).toContainText('Set status');
    await expect(review(tb)).toContainText('Change 1 of 1, set status');
    await expect(review(tb).locator('.chg-reason')).toHaveText('There is no such card on it.');
  });

  test('a value that can’t be read is a rejection, not a silent failure', async ({ tb }) => {
    await boot(tb);
    const before = await everyDoc(tb);
    // JSON can hold an object that JavaScript can't turn into text.
    const title = { toString: 1, valueOf: 1 };
    await openFile(tb, changes([{ op: 'patchCard', id: 'c1', set: { title } }]), 'rejected');
    await expect(review(tb).locator('.chg-box')).toContainText('This file can’t be used.');
    await expect(review(tb).locator('.chg-reason')).toHaveText(
      'It has a value the app can’t read.',
    );
    await expectNothingWritten(tb, before);
  });

  test('a file that doesn’t parse: only the reason, and its report', async ({ tb, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await boot(tb);
    const before = await everyDoc(tb);
    await openFile(tb, changes(OPS, { v: 2 }), 'rejected');
    await expect(head(tb)).toHaveText('Changes for Architecture');
    await expect(count(tb)).toHaveText('');
    await expect(review(tb).locator('.chg-box')).toContainText('Nothing was changed.');
    await expect(review(tb).locator('.chg-box')).toContainText('This file can’t be used.');
    await expect(review(tb).locator('.chg-reason')).toHaveText(
      'The file is in a version this app doesn’t know.',
    );
    await expect(review(tb)).not.toContainText(/Change \d+ of \d+/);
    await ok(tb).click();
    await expect(ok(tb)).toHaveText('Copied');
    expect(await tb.page.evaluate(() => navigator.clipboard.readText())).toBe(
      [
        'TetherBoard did not apply the change file. Nothing was changed.',
        'Board: Architecture (b1)',
        'The file: unsupported version',
        'Fix this and send the whole file again.',
      ].join('\n'),
    );
    await expectNothingWritten(tb, before);
  });

  test('without a usable board id the header names no board', async ({ tb }) => {
    await boot(tb);
    const before = await everyDoc(tb);
    await openFile(tb, changes(OPS, { board: '' }), 'rejected');
    await expect(head(tb)).toHaveText('Import a change file');
    await expect(count(tb)).toHaveText('');
    await expect(review(tb).locator('.chg-reason')).toHaveText('“board” is missing or not valid.');
    await expectNothingWritten(tb, before);
  });
});

// ---------------------------------------------------------------- sheets

test.describe('sheets', () => {
  const visual = boardDoc('Auburn [visual]', 2, [cardDoc('v1', 1, 100, 200, 'Look')]);
  const arch = boardDoc('Auburn [architecture]', 3, [cardDoc('a1', 1, 100, 200, 'Host')]);
  const stem = boardDoc('Stem', 1);
  const grow = boardDoc('Grove [notes]', 4);
  const auburn = {
    name: 'Auburn',
    createdAt: 9,
    sheets: [
      { id: 'visual', name: 'Visual' },
      { id: 'arch', name: 'Architecture' },
    ],
  };
  const grove = { name: 'Grove', createdAt: 10, sheets: [{ id: 'grow', name: 'Notes' }] };
  const bootSheets = async (tb: Tether, open: string) => {
    await tb.boot({
      hash: 'b-' + open,
      claude: {
        db: {
          docs: {
            'boards/visual': visual,
            'boards/arch': arch,
            'boards/stem': stem,
            'boards/grow': grow,
            'groups/g': auburn,
            'groups/h': grove,
          },
        },
      },
    });
  };
  const forVisual = (ops: JsonObject[]) => changes(ops, { board: 'visual' });

  test('a file for another sheet: Open shows its preview, Apply writes only it', async ({ tb }) => {
    await bootSheets(tb, 'arch');
    await openFile(tb, forVisual([retitle('v1', 'Look!')]), 'other');
    await expect(review(tb)).toContainText(
      'This change file is for the sheet Visual. You have Architecture open.',
    );
    await isBold(review(tb).getByText('Visual', { exact: true }));
    await expect(ok(tb)).toHaveText('Open Visual');

    await ok(tb).click();
    await expectState(tb, 'preview');
    await expect(tb.page.locator('#sheet-name')).toHaveText('Visual');
    await expect(head(tb)).toHaveText('Changes for Visual');
    await expect(tb.title('v1')).toHaveValue('Look');
    await expect(cancel(tb)).toBeFocused();

    await ok(tb).click();
    await expect(toastText(tb)).toHaveText('Applied 1 change');
    await expect(tb.title('v1')).toHaveValue('Look!');
    await tb.expectSaved(
      'visual',
      boardDoc('Auburn [visual]', 2, [cardDoc('v1', 1, 100, 200, 'Look!')]),
    );
    expect(await writeLog(tb)).toEqual(['set boards/visual']);
  });

  test('a sheet of another grouping is named with its grouping', async ({ tb }) => {
    await bootSheets(tb, 'grow');
    await openFile(tb, forVisual([retitle('v1', 'Look!')]), 'other');
    await expect(review(tb)).toContainText(
      'This change file is for the sheet Visual in Auburn. You have Notes open.',
    );
    await expect(ok(tb)).toHaveText('Open Visual in Auburn');
  });

  test('a renamed sheet keeps its sheet name, and the row says so', async ({ tb }) => {
    await bootSheets(tb, 'visual');
    await openFile(tb, forVisual([{ op: 'renameBoard', name: 'Auburn [looks]' }]), 'preview');
    await expect(head(tb)).toHaveText('Changes for Visual');
    await expect(rowsOf(tb, 'changed')).toContainText('Auburn [visual] → Auburn [looks]');
    await expect(rowsOf(tb, 'changed')).toContainText('The sheet keeps its own name.');
  });

  test('on a sheet, the texts say sheet, not board', async ({ tb }) => {
    await bootSheets(tb, 'visual');
    await openFile(tb, forVisual([editDesc('v1', 'missing', 'x')]), 'rejected');
    await expect(review(tb)).toContainText(
      'The change doesn’t fit this sheet, so it wasn’t applied.',
    );
    // The review stands where the import button is.
    await cancel(tb).click();
    await openFile(tb, forVisual([retitle('v1', 'Look')]), 'nothing');
    await expect(review(tb)).toContainText('Everything in this file is already on the sheet.');
    await cancel(tb).click();
    const stale = changes([retitle('v1', 'Look!')], { board: 'visual', base: 'old' });
    await openFile(tb, stale, 'preview');
    await expect(warn(tb)).toContainText('This sheet changed after it was exported for the agent.');
  });

  test('a locked sheet of another: Open, then locked', async ({ tb }) => {
    await bootSheets(tb, 'arch');
    await tb.fake.remoteSet('boards/visual', { ...visual, lock: true });
    await openFile(tb, forVisual([retitle('v1', 'Look!')]), 'other');
    await ok(tb).click();
    await expectState(tb, 'locked');
    await expect(review(tb)).toContainText('Visual is locked for everyone.');
    expect(await writeLog(tb)).toEqual([]);
  });
});

// ---------------------------------------------------------------- apply and undo

test.describe('Apply', () => {
  test('writes exactly the new board, nothing else, and closes with a toast', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes(OPS), 'preview');
    await ok(tb).click();

    await expect(panel(tb)).toBeHidden();
    await expect(toastText(tb)).toHaveText('Applied 4 changes');
    await expect(undoBtn(tb)).toBeVisible();
    await expect(tb.title('c1')).toHaveValue('Login flow v2');
    await expect(tb.card('c3')).toHaveCount(0);
    await expect(tb.title('n1')).toHaveValue('Rate limits');

    await tb.tick(2_000);
    await tb.expectSaved(BOARD, applied());
    expect(await writeLog(tb)).toEqual(['set boards/b1']);
    expect(await everyDoc(tb)).toBe(JSON.stringify([{ b1: applied(), b2: beta }, {}, {}]));
    await expect(ioMsg(tb)).toHaveText('');
  });

  test('one Ctrl+Z restores the board', async ({ tb, page }) => {
    await boot(tb);
    await openFile(tb, changes(OPS), 'preview');
    await ok(tb).click();
    await tb.tick(2_000);
    await tb.expectSaved(BOARD, applied());

    await page.keyboard.press('ControlOrMeta+z');
    await expect(tb.title('c1')).toHaveValue('Login flow');
    await expect(tb.card('c3')).toHaveCount(1);
    await expect(tb.card('n1')).toHaveCount(0);
    await tb.tick(2_000);
    await tb.expectSaved(BOARD, main());
  });

  test('the toast’s Undo restores the board', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes(OPS), 'preview');
    await ok(tb).click();
    await tb.tick(2_000);
    await tb.expectSaved(BOARD, applied());

    await undoBtn(tb).click();
    await expect(tb.title('c1')).toHaveValue('Login flow');
    await expect(tb.card('n1')).toHaveCount(0);
    await tb.tick(2_000);
    await tb.expectSaved(BOARD, main());
  });

  test('the toast’s Undo after a later edit changes nothing and says so', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes(OPS), 'preview');
    await ok(tb).click();
    await expect(toastText(tb)).toHaveText('Applied 4 changes');
    await tb.typeTitle('c2', '!');
    await undoBtn(tb).click();

    await expect(toastText(tb)).toHaveText('The board changed since. Undo with Ctrl+Z.');
    await expect(tb.title('c2')).toHaveValue('Session storage!');
    await expect(tb.title('c1')).toHaveValue('Login flow v2');
    await expect(tb.card('n1')).toHaveCount(1);
    await tb.tick(2_000);
    await tb.expectSaved(
      BOARD,
      main(
        [
          cardDoc('c1', 1, 100, 200, 'Login flow v2', { desc: DESC }),
          cardDoc('c2', 2, 500, 200, 'Session storage!', { done: true }),
          contributed('n1', 4, 'Rate limits'),
        ],
        { seq: 4 },
      ),
    );
  });

  test('a change from elsewhere also counts as changed since', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes(OPS), 'preview');
    await ok(tb).click();
    await tb.tick(2_000);
    await tb.expectSaved(BOARD, applied());
    const remote = { ...applied(), name: 'Architecture 2' };
    await tb.fake.remoteSet('boards/' + BOARD, remote);
    await tb.tick(50);
    await expect(tb.boardName).toHaveText('Architecture 2');

    await undoBtn(tb).click();
    await expect(toastText(tb)).toHaveText('The board changed since. Undo with Ctrl+Z.');
    await tb.tick(2_000);
    await tb.expectSaved(BOARD, remote);
    await expect(tb.card('n1')).toHaveCount(1);
  });

  test('after another board is opened, the toast’s Undo changes neither', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes(OPS), 'preview');
    await ok(tb).click();
    await tb.tick(2_000);
    await tb.expectSaved(BOARD, applied());
    await tb.navigateHash('b-b2');
    await tb.tick(50);
    await expect(tb.card('o1')).toHaveCount(1);
    if (await undoBtn(tb).isVisible()) await undoBtn(tb).click();
    await tb.tick(2_000);
    expect(await everyDoc(tb)).toBe(JSON.stringify([{ b1: applied(), b2: beta }, {}, {}]));
    await expect(tb.card('o1')).toHaveCount(1);
  });

  test('a comment-only file: applied, with no Undo', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes([comment('c1', 'k1', 'Shipped')]), 'preview');
    await expect(ok(tb)).toHaveText('Apply 1 change');
    await ok(tb).click();
    await expect(toastText(tb)).toHaveText('Applied 1 change');
    await expect(undoBtn(tb)).toBeHidden();

    const { num, ...rest } = c1;
    const commented = {
      ...rest,
      comments: [{ id: 'k1', by: 'contributor', at: Date.UTC(2025, 11, 31, 10), text: 'Shipped' }],
      num,
    };
    await tb.tick(2_000);
    await tb.expectSaved(BOARD, main([commented, c2, c3]));
    expect(await writeLog(tb)).toEqual(['set boards/b1']);
  });

  test('the same apply on localStorage, without Claude', async ({ tb, page }) => {
    await bootBoard(tb, main(), { mode: 'local', others: OTHERS });
    await openFile(tb, changes(OPS), 'preview');
    await ok(tb).click();
    await expect(toastText(tb)).toHaveText('Applied 4 changes');
    await expect(panel(tb)).toBeHidden();
    await tb.expectSaved(BOARD, applied());
    tb.expectDoc((await tb.savedBoards()).b2, beta);
    expect(await tb.localKeys()).not.toContainEqual(expect.stringContaining('changes'));
    expect(await tb.localItem(KEYS.boards)).not.toContain('"changes"');

    await page.keyboard.press('ControlOrMeta+z');
    await tb.expectSaved(BOARD, main());
  });
});

test.describe('the board changes while the preview shows', () => {
  test('a remote body that changes a row: the new screen first, then Apply', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes(OPS), 'preview');
    const remote = main([c1, cardDoc('c2', 2, 500, 200, 'Sessions'), c3]);
    await tb.fake.remoteSet('boards/' + BOARD, remote);
    await tb.tick(50);
    await expect(tb.title('c2')).toHaveValue('Sessions');

    await ok(tb).click();
    await expect(warn(tb)).toContainText(CHANGED_WHILE_LOOKING);
    await expectState(tb, 'preview');
    await expect(rowsOf(tb, 'changed').locator('.chg-title')).toHaveText([
      'Login flow v2',
      'Sessions',
    ]);
    await expect(tb.card('n1')).toHaveCount(0);
    await tb.tick(2_000);
    expect(await writeLog(tb)).toEqual([]);
    tb.expectDoc(await tb.fake.serverDoc('boards/' + BOARD), remote);

    await ok(tb).click();
    await expect(toastText(tb)).toHaveText('Applied 4 changes');
    await tb.tick(2_000);
    await tb.expectSaved(
      BOARD,
      main(
        [
          cardDoc('c1', 1, 100, 200, 'Login flow v2', { desc: DESC }),
          cardDoc('c2', 2, 500, 200, 'Sessions', { done: true }),
          contributed('n1', 4, 'Rate limits'),
        ],
        { seq: 4 },
      ),
    );
    expect(await writeLog(tb)).toEqual(['set boards/b1']);
  });

  test('an inbox change that changes a row: nothing of the file is applied yet', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes(OPS), 'preview');
    await tb.fake.remoteSet(`boards/${BOARD}/changes/ch1`, {
      v: 1,
      at: '2025-12-31T11:00:00Z',
      by: 'claude',
      ops: [retitle('c2', 'Sessions')],
    });
    await tb.tick(1);
    await tb.tick(1_000);
    await expect(tb.title('c2')).toHaveValue('Sessions');
    const before = await everyDoc(tb);
    const writes = await writeLog(tb);

    await ok(tb).click();
    await expect(warn(tb)).toContainText(CHANGED_WHILE_LOOKING);
    await expect(tb.card('n1')).toHaveCount(0);
    await tb.tick(2_000);
    expect(await writeLog(tb)).toEqual(writes);
    expect(await everyDoc(tb)).toBe(before);

    await ok(tb).click();
    await expect(toastText(tb)).toHaveText('Applied 4 changes');
    await expect(tb.title('n1')).toHaveValue('Rate limits');
    await expect(tb.title('c2')).toHaveValue('Sessions');
  });

  test('a change that stops an op fitting: the rejected screen', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes([editDesc('c1', 'beta', 'gamma')]), 'preview');
    const remote = main([cardDoc('c1', 1, 100, 200, 'Login flow', { desc: 'alpha' }), c2, c3]);
    await tb.fake.remoteSet('boards/' + BOARD, remote);
    await tb.tick(50);
    await ok(tb).click();
    await expectState(tb, 'rejected');
    await expect(warn(tb)).toContainText(CHANGED_WHILE_LOOKING);
    await tb.tick(2_000);
    expect(await writeLog(tb)).toEqual([]);
    tb.expectDoc(await tb.fake.serverDoc('boards/' + BOARD), remote);
  });

  test('a change elsewhere on the board: applies on top and keeps it', async ({ tb }) => {
    const c4 = cardDoc('c4', 4, 100, 700, 'Mine');
    const c4b = cardDoc('c4', 4, 100, 700, 'Mine, edited');
    await boot(tb, main([c1, c2, c3, c4]));
    await openFile(tb, changes([retitle('c1', 'Login flow v2')]), 'preview');
    await tb.fake.remoteSet('boards/' + BOARD, main([c1, c2, c3, c4b]));
    await tb.tick(50);
    await expect(tb.title('c4')).toHaveValue('Mine, edited');

    await ok(tb).click();
    await expect(toastText(tb)).toHaveText('Applied 1 change');
    await tb.tick(2_000);
    await tb.expectSaved(
      BOARD,
      main([cardDoc('c1', 1, 100, 200, 'Login flow v2', { desc: DESC }), c2, c3, c4b]),
    );
    expect(await writeLog(tb)).toEqual(['set boards/b1']);
  });

  test('another board opened meanwhile: Apply shows other and writes nothing', async ({ tb }) => {
    await boot(tb);
    const before = await everyDoc(tb);
    await openFile(tb, changes(OPS), 'preview');
    await tb.navigateHash('b-b2');
    await tb.tick(50);
    await expect(tb.card('o1')).toHaveCount(1);
    await ok(tb).click();
    await expectState(tb, 'other');
    await expect(review(tb)).toContainText('You have Beta open.');
    await expect(ok(tb)).toHaveText('Open Architecture');
    await expectNothingWritten(tb, before);
  });

  test('a snapshot of another board doesn’t replace the review', async ({ tb }) => {
    await boot(tb);
    await openFile(tb, changes(OPS), 'preview');
    await tb.fake.remoteSet('boards/b2', { ...beta, name: 'Beta 2' });
    await tb.tick(2_000);
    await expectState(tb, 'preview');
    await expect(head(tb)).toHaveText('Changes for Architecture');
    await expect(count(tb)).toHaveText('1 added · 2 changed · 1 removed');
    await expect(review(tb)).toBeVisible();
    await expect(tb.page.locator('#board-list')).toBeHidden();
    await expect(review(tb).locator('.chg-row')).toHaveCount(4);
  });
});

// ---------------------------------------------------------------- the shared toast

test.describe('the toast’s Undo is shared', () => {
  const file = () => changes([retitle('c1', 'Login flow v2')]);
  const cards = [
    cardDoc('c1', 1, 600, 380, 'Login flow'),
    cardDoc('c2', 2, 100, 100, 'Session storage'),
    cardDoc('c3', 3, 900, 500, 'Old idea'),
  ];
  const scattered: JsonObject = boardDoc('Architecture', 1, cards, {
    links: [{ id: 'l1', a: 'c1', b: 'c2', dir: 'forward' }],
  });

  const saved = async (tb: Tether): Promise<string> =>
    JSON.stringify((await tb.savedBoards())[BOARD]);

  test('after a tidy, the file’s Undo undoes the file only', async ({ tb }) => {
    await bootBoard(tb, scattered);
    const seed = await saved(tb);
    await tb.act('#tidy');
    await expect(undoBtn(tb)).toBeVisible();
    await expect.poll(() => saved(tb)).not.toBe(seed);
    await tb.waitForSaved();
    const tidied = await saved(tb);

    await openFile(tb, file(), 'preview');
    await ok(tb).click();
    await expect.poll(() => saved(tb)).toContain('Login flow v2');
    await undoBtn(tb).click();
    await expect(tb.title('c1')).toHaveValue('Login flow');
    await expect.poll(() => saved(tb)).toBe(tidied);
  });

  test('a tidy after the file: its Undo leaves the file applied', async ({ tb }) => {
    await bootBoard(tb, scattered);
    await openFile(tb, file(), 'preview');
    await ok(tb).click();
    await expect.poll(() => saved(tb)).toContain('Login flow v2');
    await tb.waitForSaved();
    const after = await saved(tb);
    await tb.act('#tidy');
    await expect.poll(() => saved(tb)).not.toBe(after);
    await undoBtn(tb).click();
    await expect.poll(() => saved(tb)).toBe(after);
    await expect(tb.title('c1')).toHaveValue('Login flow v2');
  });

  test('after a deleted lane, the file’s Undo does not bring the lane back', async ({
    tb,
    page,
  }) => {
    const lanes: JsonObject = {
      ...main(),
      laneDir: 'across',
      lanes: [{ id: 'a', title: 'Now', at: 450 }],
    };
    await bootBoard(tb, lanes);
    await page.mouse.click(400, 450);
    await page.keyboard.press('Delete');
    await expect(toastText(tb)).toHaveText('Deleted lane “Now”');
    await tb.expectSaved(BOARD, main());

    await openFile(tb, file(), 'preview');
    await ok(tb).click();
    await expect(toastText(tb)).toHaveText('Applied 1 change');
    await undoBtn(tb).click();
    await expect(tb.title('c1')).toHaveValue('Login flow');
    await expect(page.locator('#lanes .lane')).toHaveCount(0);
    await tb.expectSaved(BOARD, main());
  });
});

// ---------------------------------------------------------------- leaving

test.describe('leaving the review', () => {
  test('Cancel goes back to the list; the same file can be chosen again', async ({ tb }) => {
    await boot(tb);
    const before = await everyDoc(tb);
    const file = changes(OPS);
    await openFile(tb, file, 'preview');
    await cancel(tb).click();
    await expectList(tb);
    await openFile(tb, file, 'preview');
    await expect(ok(tb)).toHaveText('Apply 4 changes');
    await expectNothingWritten(tb, before);
  });

  test('Escape closes the panel and drops the file', async ({ tb, page }) => {
    await boot(tb);
    const before = await everyDoc(tb);
    await openFile(tb, changes(OPS), 'preview');
    await expect(cancel(tb)).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(panel(tb)).toBeHidden();
    await tb.openBoardPanel();
    await expectList(tb);
    await expectNothingWritten(tb, before);
  });

  for (const [how, close] of [
    ['the board button', (tb: Tether) => tb.closeBoardPanel()],
    ['a press on the canvas', (tb: Tether) => tb.page.mouse.click(1200, 650)],
  ] as const) {
    test(`closing with ${how} drops the file`, async ({ tb }) => {
      await boot(tb);
      const before = await everyDoc(tb);
      await openFile(tb, changes(OPS), 'preview');
      await close(tb);
      await expect(panel(tb)).toBeHidden();
      await tb.openBoardPanel();
      await expectList(tb);
      await expectNothingWritten(tb, before);
    });
  }

  test('an export file still imports as before', async ({ tb }) => {
    await bootBoard(tb, main());
    await importFile(
      tb,
      jsonFile('boards.json', {
        app: 'tether-board',
        format: 1,
        exportedAt: new Date(FIXED_NOW).toISOString(),
        boards: [{ id: 'b9', ...beta }],
      }),
    );
    await expect(ioMsg(tb)).toHaveText('Imported 1 board.');
    await expect(tb.boardName).toHaveText('Beta');
    await expect(tb.card('o1')).toHaveCount(1);
    await expect(tb.page.locator('#board-panel[data-form="changes"]')).toHaveCount(0);
  });
});

// ---------------------------------------------------------------- text is text

test.describe('markup in the file or the board is shown as text', () => {
  const img = '<img src=x onerror="window.__xss=1">';
  const bold = '<b>bold</b>';

  const noMarkup = async (tb: Tether) => {
    await expect(panel(tb).locator('img')).toHaveCount(0);
    expect(await tb.page.evaluate(() => (window as { __xss?: number }).__xss)).toBeUndefined();
  };

  test('note, titles, descriptions, tags and names in the preview', async ({ tb }) => {
    await boot(tb, boardDoc(bold, 1, [c1, c2, cardDoc('c3', 3, 900, 200, img)]));
    await openFile(
      tb,
      changes(
        [
          editDesc('c1', 'beta', img),
          retitle('c2', bold),
          {
            op: 'addTag',
            card: 'c2',
            tag: { id: 't1', prop: 'custom', label: '<i>x</i>', color: '#387dc9' },
          },
          remove('c3'),
          add('n1', img),
          { op: 'renameBoard', name: img },
        ],
        { note: img },
      ),
      'preview',
    );
    await expect(head(tb)).toHaveText('Changes for ' + bold);
    await expect(review(tb).locator('.chg-note')).toHaveText('Note from the agent: ' + img);
    await expect(rowsOf(tb, 'added').locator('.chg-title')).toHaveText(img);
    await expect(rowsOf(tb, 'removed').locator('.chg-title')).toHaveText(img);
    await expect(rowsOf(tb, 'changed')).toContainText(['→ ' + img, img, 'Tag added: <i>x</i>']);
    await expect(rowsOf(tb, 'changed').last().locator('.chg-title')).toHaveText(bold);
    await expect(review(tb).locator('.chg-new').first()).toContainText(img);
    await noMarkup(tb);
  });

  test('the old text and card title on the rejected screen', async ({ tb }) => {
    await boot(tb, main([cardDoc('c1', 1, 100, 200, img)]));
    await openFile(tb, changes([editDesc('c1', bold, 'x')]), 'rejected');
    await expect(review(tb)).toContainText('#1 ' + img);
    await expect(review(tb).locator('.chg-reason')).toContainText(`“${bold}”`);
    await noMarkup(tb);
  });

  test('board names on the other screen', async ({ tb }) => {
    await bootBoard(tb, boardDoc(img, 1), {
      others: { b2: boardDoc(bold, 2) },
    });
    await openFile(tb, changes([add('n1', 'x')], { board: 'b2' }), 'other');
    await expect(review(tb)).toContainText(`the board ${bold}. You have ${img} open.`);
    await expect(ok(tb)).toHaveText('Open ' + bold);
    await noMarkup(tb);
  });
});

// ---------------------------------------------------------------- a phone

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 640 }, hasTouch: true });

  test('a long file: the panel fits, the rows scroll, header and foot stay', async ({ tb }) => {
    await boot(tb);
    const ops = Array.from({ length: 40 }, (_, i) => add(`n${i}`, `New ${i}`, 500 + i * 100));
    await openFile(tb, changes(ops, { note: 'Many' }), 'preview');

    const box = (await panel(tb).boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.y).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(390);
    expect(box.y + box.height).toBeLessThanOrEqual(640);
    expect(box.width).toBeLessThanOrEqual(370);

    const last = review(tb).locator('.chg-row').last();
    await expect(last).not.toBeInViewport();
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport({ ratio: 1 });
    for (const fixed of [head(tb), review(tb).locator('.chg-note'), ok(tb), cancel(tb)])
      await expect(fixed).toBeInViewport({ ratio: 1 });
    await expect(review(tb).getByText('Undo takes it all back.')).toBeInViewport({ ratio: 1 });

    await ok(tb).click();
    await expect(toastText(tb)).toHaveText('Applied 40 changes');
  });
});
