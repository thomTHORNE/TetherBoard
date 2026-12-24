// Card comments, format and saving (docs/specs/comments.md, workflow-map row
// 24A). Nothing draws a comment yet, so the scenarios read the saved board and
// the change documents. The one visible part is the "N comments removed" notice.
//
// The clock is manual: `settle` runs the save debounce, the undo checkpoint and
// the fake's deliveries.
import {
  boardDoc,
  cardDoc,
  expect,
  FIXED_NOW,
  test,
  type CardDoc,
  type JsonObject,
  type Tether,
} from './fixtures';
import { linkDoc } from './helpers/docs';
import { BOARD, bootBoard } from './helpers/editing';
import { clickExport, importFile, jsonFile } from './helpers/media';

const PATH = 'boards/' + BOARD;

// ---------------------------------------------------------------- documents

const comment = (
  id: string,
  by: 'author' | 'contributor',
  at: number,
  text: string,
): JsonObject => ({ id, by, at, text });

/** `card` with its comments where clean() writes them: right after `tags`. */
function commented(card: CardDoc, comments: JsonObject[], resolved = false): CardDoc {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(card)) {
    out[k] = v;
    if (k !== 'tags') continue;
    out.comments = comments;
    if (resolved) out.commentsResolved = true;
  }
  return out as unknown as CardDoc;
}

const m1 = comment('m1', 'author', 1000, 'Why this?');
const m2 = comment('m2', 'contributor', 2000, 'Because <b>.');
const m3 = comment('m3', 'contributor', 3000, 'Settled.');

const one = (title = 'One') => cardDoc('c1', 1, 100, 200, title);
const two = (title = 'Two') => cardDoc('c2', 2, 500, 200, title, { w: 320 });

const plan = (cards: CardDoc[], extra: JsonObject = {}): JsonObject => ({
  ...boardDoc('Plan', 1, cards, { seq: 2 }),
  ...extra,
});

/** Two comments on c1; one on c2, resolved. */
const talked = (t1 = 'One', t2 = 'Two'): JsonObject =>
  plan([commented(one(t1), [m1, m2]), commented(two(t2), [m3], true)]);
/** The same board as written by something that knows no comments. */
const silent = (t1 = 'One', t2 = 'Two'): JsonObject => plan([one(t1), two(t2)]);

// ---------------------------------------------------------------- changes

const changePath = (cid: string): string => `${PATH}/changes/${cid}`;
const AT = '2026-01-01T11:00:00Z';
const change = (ops: JsonObject[], at = AT): JsonObject => ({ v: 1, at, by: 'claude', ops });
const addComment = (card: string, id: string, text: string): JsonObject => ({
  op: 'addComment',
  card,
  comment: { id, text },
});
/** The comment an `addComment` in a change dated AT saves. */
const agentSaid = (id: string, text: string): JsonObject =>
  comment(id, 'contributor', Date.parse(AT), text);

// ---------------------------------------------------------------- driving

/** Lets an edit or a change be saved (450 ms), checkpointed (500 ms) and confirmed. */
async function settle(tb: Tether): Promise<void> {
  for (const ms of [1, 600, 50, 50]) await tb.tick(ms);
}

const saved = (tb: Tether) => tb.fake.serverDoc(PATH);
const changeDoc = (tb: Tether, cid: string) => tb.fake.serverDoc(changePath(cid));
const boardWrites = async (tb: Tether, path = PATH) =>
  (await tb.fake.writes()).filter((w) => w.path === path);

const toastBox = (tb: Tether) => tb.page.locator('#toast');
const toastText = (tb: Tether) => tb.page.locator('#toast-text');
const toastUndo = (tb: Tether) => tb.page.locator('#toast-undo');

async function expectNotice(tb: Tether, text: string): Promise<void> {
  await expect(toastBox(tb)).toBeVisible();
  await expect(toastText(tb)).toHaveText(text);
  await expect(toastUndo(tb)).toBeVisible();
}

/** Another writer replaces the whole board. */
async function remoteBoard(tb: Tether, doc: JsonObject): Promise<void> {
  await tb.fake.remoteSet(PATH, doc);
  await tb.tick(50);
}

const press = (tb: Tether, key: string) => tb.page.keyboard.press(key);

// ---------------------------------------------------------------- scenarios

test.describe('comments in the saved board', () => {
  test('a board with comments loads without a write and keeps them through an edit', async ({
    tb,
  }) => {
    await bootBoard(tb, talked(), { clock: 'manual' });
    await settle(tb);
    expect(await boardWrites(tb)).toEqual([]);

    await tb.typeTitle('c1', ' edited');
    await tb.leaveField();
    await settle(tb);
    tb.expectDoc(await saved(tb), talked('One edited'));
  });

  test('export and import keep the comments', async ({ tb }) => {
    await bootBoard(tb, talked(), { clock: 'manual' });
    await clickExport(tb);
    await expect.poll(async () => (await tb.fake.saves()).length).toBe(1);
    const file = (await tb.fake.saves())[0]!.data as string;
    const cards = JSON.stringify(talked().cards);
    expect(JSON.stringify((JSON.parse(file) as { boards: JsonObject[] }).boards[0]!.cards)).toBe(
      cards,
    );

    await importFile(tb, jsonFile('boards.json', file));
    await tb.tick(50);
    const imported = async () =>
      Object.values(await tb.fake.serverDocs('boards')).find((b) => b.name === 'Plan (imported)');
    await expect.poll(async () => JSON.stringify((await imported())?.cards)).toBe(cards);
  });

  test('deleting a card with comments is undone and redone with them', async ({ tb }) => {
    await bootBoard(tb, talked(), { clock: 'manual' });
    await tb.selectCard('c1');
    await press(tb, 'Delete');
    await settle(tb);
    const without = plan([commented(two(), [m3], true)]);
    tb.expectDoc(await saved(tb), without);

    for (let round = 0; round < 2; round++) {
      await press(tb, 'ControlOrMeta+z');
      await settle(tb);
      tb.expectDoc(await saved(tb), talked());
      await press(tb, 'ControlOrMeta+y');
      await settle(tb);
      tb.expectDoc(await saved(tb), without);
    }
  });
});

test.describe('comments from an agent', () => {
  test('addComment saves a Contributor comment on the card and marks the change applied', async ({
    tb,
  }) => {
    await bootBoard(tb, silent(), { clock: 'manual' });
    // Whatever the op says about `by` and `at`, the app decides.
    await tb.fake.remoteSet(
      changePath('ch1'),
      change([
        {
          op: 'addComment',
          card: 'c1',
          comment: { id: 'a1', text: 'Have you seen this?', by: 'author', at: 5 },
        },
      ]),
    );
    await settle(tb);
    tb.expectDoc(
      await saved(tb),
      plan([commented(one(), [agentSaid('a1', 'Have you seen this?')]), two()]),
    );
    expect((await changeDoc(tb, 'ch1'))?.state).toBe('applied');
    await expect(tb.page.locator('#undo')).toBeDisabled();
  });

  test('it adds no undo step: Ctrl+Z undoes the earlier edit and keeps the comment', async ({
    tb,
  }) => {
    await bootBoard(tb, silent(), { clock: 'manual' });
    await tb.typeTitle('c2', ' edited');
    await tb.leaveField();
    await settle(tb);
    await tb.fake.remoteSet(changePath('ch1'), change([addComment('c1', 'a1', 'Note')]));
    await settle(tb);
    const noted = (t2: string) => plan([commented(one(), [agentSaid('a1', 'Note')]), two(t2)]);
    tb.expectDoc(await saved(tb), noted('Two edited'));

    await press(tb, 'ControlOrMeta+z');
    await expect(tb.title('c2')).toHaveValue('Two');
    await settle(tb);
    tb.expectDoc(await saved(tb), noted('Two'));
    await expect(tb.page.locator('#undo')).toBeDisabled();

    await press(tb, 'ControlOrMeta+y');
    await settle(tb);
    tb.expectDoc(await saved(tb), noted('Two edited'));
  });

  test('a comment that arrives after an undo leaves redo in place', async ({ tb }) => {
    await bootBoard(tb, silent(), { clock: 'manual' });
    await tb.typeTitle('c2', ' edited');
    await tb.leaveField();
    await settle(tb);
    await press(tb, 'ControlOrMeta+z');
    await settle(tb);
    await tb.fake.remoteSet(changePath('ch1'), change([addComment('c1', 'a1', 'Note')]));
    await settle(tb);
    await expect(tb.page.locator('#redo')).toBeEnabled();

    await press(tb, 'ControlOrMeta+y');
    await settle(tb);
    tb.expectDoc(
      await saved(tb),
      plan([commented(one(), [agentSaid('a1', 'Note')]), two('Two edited')]),
    );
  });

  test('a commented card deleted at once by the user comes back with the comment on Ctrl+Z', async ({
    tb,
  }) => {
    await bootBoard(tb, silent(), { clock: 'manual' });
    await tb.fake.remoteSet(changePath('ch1'), change([addComment('c1', 'a1', 'Keep me')]));
    await tb.tick(1);
    // Well within the 500 ms checkpoint.
    await tb.selectCard('c1');
    await press(tb, 'Delete');
    await settle(tb);
    tb.expectDoc(await saved(tb), plan([two()]));

    await press(tb, 'ControlOrMeta+z');
    await settle(tb);
    tb.expectDoc(await saved(tb), plan([commented(one(), [agentSaid('a1', 'Keep me')]), two()]));
  });

  test('addComment to a card whose description the user is typing in waits until blur', async ({
    tb,
    page,
  }) => {
    const card = (desc: string) => cardDoc('c1', 1, 100, 200, 'One', { desc });
    await bootBoard(tb, plan([card('line'), two()]), { clock: 'manual' });
    await tb.card('c1').locator('.desc-view').click();
    await page.keyboard.press('ControlOrMeta+End');
    await page.keyboard.type(' typed');
    await expect(page.locator('#desc-c1')).toBeFocused();
    await tb.fake.remoteSet(changePath('ch1'), change([addComment('c1', 'a1', 'Note')]));
    await settle(tb);
    expect((await changeDoc(tb, 'ch1'))?.state).toBeUndefined();
    const typed = card('line typed');
    tb.expectDoc(await saved(tb), plan([typed, two()]));

    await tb.leaveField();
    await settle(tb);
    tb.expectDoc(await saved(tb), plan([commented(typed, [agentSaid('a1', 'Note')]), two()]));
    expect((await changeDoc(tb, 'ch1'))?.state).toBe('applied');
  });

  test('a locked board rejects addComment with "locked"', async ({ tb }) => {
    const locked = plan([one(), two()], { lock: true });
    await bootBoard(tb, locked, { clock: 'manual' });
    await tb.fake.remoteSet(changePath('ch1'), change([addComment('c1', 'a1', 'Note')]));
    await settle(tb);
    expect(await changeDoc(tb, 'ch1')).toMatchObject({
      state: 'rejected',
      error: { op: -1, reason: 'locked' },
    });
    expect(await boardWrites(tb)).toEqual([]);
    tb.expectDoc(await saved(tb), locked);
  });

  test('editComment on an Author comment is rejected with "not yours"; its own is edited', async ({
    tb,
  }) => {
    await bootBoard(tb, talked(), { clock: 'manual' });
    await tb.fake.remoteSet(
      changePath('ch1'),
      change([{ op: 'editComment', card: 'c1', id: 'm1', text: 'Rewritten' }]),
    );
    await settle(tb);
    expect(await changeDoc(tb, 'ch1')).toMatchObject({
      state: 'rejected',
      error: { op: 0, reason: 'not yours' },
    });
    expect(await boardWrites(tb)).toEqual([]);
    tb.expectDoc(await saved(tb), talked());

    await tb.fake.remoteSet(
      changePath('ch2'),
      change([{ op: 'editComment', card: 'c1', id: 'm2', text: 'Because.' }]),
    );
    await settle(tb);
    expect((await changeDoc(tb, 'ch2'))?.state).toBe('applied');
    tb.expectDoc(
      await saved(tb),
      plan([commented(one(), [m1, { ...m2, text: 'Because.' }]), commented(two(), [m3], true)]),
    );
  });

  test('a comment not yet acknowledged survives a remote body without it, with no notice', async ({
    tb,
  }) => {
    await tb.boot({
      clock: 'manual',
      claude: { db: { docs: { [PATH]: silent() }, writes: 'hold' } },
      localStorage: { 'tether-last-board': BOARD },
    });
    await tb.tick(50);
    await tb.waitForLoad();
    await tb.typeTitle('c1', ' x');
    await tb.leaveField();
    await tb.tick(460);
    expect((await boardWrites(tb)).map((w) => w.status)).toEqual(['held']);

    // The change lands during the write, so that write does not save it.
    await tb.fake.remoteSet(changePath('ch1'), change([addComment('c2', 'a1', 'Note')]));
    await tb.tick(1);
    expect(await tb.fake.releaseWrites(1)).toBe(1);
    await tb.tick(50);
    await remoteBoard(tb, silent('One y'));
    await expect(tb.title('c1')).toHaveValue('One y');
    await expect(toastBox(tb)).toBeHidden();

    for (let i = 0; i < 20 && (await changeDoc(tb, 'ch1'))?.state !== 'applied'; i++) {
      await tb.fake.releaseWrites();
      await tb.tick(500);
    }
    expect((await changeDoc(tb, 'ch1'))?.state).toBe('applied');
    tb.expectDoc(
      await saved(tb),
      plan([one('One y'), commented(two(), [agentSaid('a1', 'Note')])]),
    );
    await expect(toastBox(tb)).toBeHidden();
  });
});

test.describe('the "comments removed" notice', () => {
  test('one comment: Undo puts it back, in order, next to what the remote body added', async ({
    tb,
  }) => {
    await bootBoard(tb, plan([commented(one(), [m1, m2]), two()]), { clock: 'manual' });
    await remoteBoard(tb, plan([commented(one(), [m2, m3]), two()]));
    await expectNotice(tb, '1 comment removed');

    await toastUndo(tb).click();
    await expect(toastBox(tb)).toBeHidden();
    await settle(tb);
    tb.expectDoc(await saved(tb), plan([commented(one(), [m1, m2, m3]), two()]));
  });

  test('several comments: Undo restores them and the resolved state, once, with no undo step', async ({
    tb,
  }) => {
    await bootBoard(tb, talked(), { clock: 'manual' });
    await remoteBoard(tb, silent());
    await expectNotice(tb, '3 comments removed');
    await expect(tb.page.locator('#undo')).toBeDisabled();

    await toastUndo(tb).click();
    await expect(toastBox(tb)).toBeHidden();
    await settle(tb);
    tb.expectDoc(await saved(tb), talked());
    await expect(tb.page.locator('#undo')).toBeDisabled();

    const writes = (await boardWrites(tb)).length;
    await toastUndo(tb).dispatchEvent('click');
    await press(tb, 'ControlOrMeta+z');
    await settle(tb);
    expect(await boardWrites(tb)).toHaveLength(writes);
    tb.expectDoc(await saved(tb), talked());
  });

  test('Ctrl+Z after the notice’s Undo reverts the remote edit, not the restored comments', async ({
    tb,
  }) => {
    await bootBoard(tb, talked(), { clock: 'manual' });
    await remoteBoard(tb, silent('One (agent)'));
    await expectNotice(tb, '3 comments removed');
    await toastUndo(tb).click();
    await settle(tb);
    tb.expectDoc(await saved(tb), talked('One (agent)'));

    await press(tb, 'ControlOrMeta+z');
    await expect(tb.title('c1')).toHaveValue('One');
    await settle(tb);
    tb.expectDoc(await saved(tb), talked());
    await expect(tb.page.locator('#undo')).toBeDisabled();
  });

  test('a card deleted right after the notice’s Undo comes back with its comments', async ({
    tb,
  }) => {
    await bootBoard(tb, talked(), { clock: 'manual' });
    await remoteBoard(tb, silent());
    await expectNotice(tb, '3 comments removed');
    // No tick in between: the 500 ms checkpoint has not run.
    await toastUndo(tb).click();
    await tb.selectCard('c1');
    await press(tb, 'Delete');
    await settle(tb);
    tb.expectDoc(await saved(tb), plan([commented(two(), [m3], true)]));

    await press(tb, 'ControlOrMeta+z');
    await settle(tb);
    tb.expectDoc(await saved(tb), talked());
  });

  test('a body parked while the user types gives the notice after blur, and Undo restores', async ({
    tb,
  }) => {
    await bootBoard(tb, talked(), { clock: 'manual' });
    await tb.typeTitle('c1', ' edited');
    await remoteBoard(tb, silent());
    await expect(toastBox(tb)).toBeHidden();

    await tb.leaveField();
    await settle(tb);
    await expectNotice(tb, '3 comments removed');
    await toastUndo(tb).click();
    await settle(tb);
    tb.expectDoc(await saved(tb), talked('One edited'));
  });

  test('its Undo changes nothing on another board', async ({ tb }) => {
    const other = boardDoc('Other', 2, [cardDoc('c1', 1, 100, 200, 'Elsewhere')]);
    await bootBoard(tb, talked(), { clock: 'manual', others: { b2: other } });
    await remoteBoard(tb, silent());
    await expectNotice(tb, '3 comments removed');
    await tb.switchBoard('Other');
    await tb.tick(50);
    await expect(tb.title('c1')).toHaveValue('Elsewhere');

    await toastUndo(tb).dispatchEvent('click');
    await settle(tb);
    expect(await boardWrites(tb)).toEqual([]);
    expect(await boardWrites(tb, 'boards/b2')).toEqual([]);
    tb.expectDoc(await saved(tb), silent());
  });

  test('a body that deletes a whole card gives no notice for it', async ({ tb }) => {
    await bootBoard(tb, talked(), { clock: 'manual' });
    await remoteBoard(tb, plan([commented(two(), [m3], true)]));
    await expect(tb.card('c1')).toHaveCount(0);
    await expect(toastBox(tb)).toBeHidden();

    // Only comments lost from a card that is still there are counted and restored.
    await remoteBoard(tb, plan([two()]));
    await expectNotice(tb, '1 comment removed');
    await toastUndo(tb).click();
    await settle(tb);
    tb.expectDoc(await saved(tb), plan([commented(two(), [m3], true)]));
  });

  test('a locked board shows no notice', async ({ tb }) => {
    await bootBoard(tb, talked(), { clock: 'manual' });
    await remoteBoard(tb, { ...silent('One', 'Two locked'), lock: true });
    await expect(tb.title('c2')).toHaveValue('Two locked');
    await settle(tb);
    await expect(toastBox(tb)).toBeHidden();
    expect(await boardWrites(tb)).toEqual([]);
  });

  test('its Undo does nothing once the board is locked', async ({ tb }) => {
    await bootBoard(tb, talked(), { clock: 'manual' });
    await remoteBoard(tb, silent());
    await expectNotice(tb, '3 comments removed');
    const locked = { ...silent(), lock: true };
    await remoteBoard(tb, locked);
    await expect(tb.page.locator('#app')).toHaveClass(/\blocked\b/);

    await toastUndo(tb).dispatchEvent('click');
    await settle(tb);
    expect(await boardWrites(tb)).toEqual([]);
    tb.expectDoc(await saved(tb), locked);
  });
});

test.describe('the notice and a tidy', () => {
  const links = [linkDoc('l1', 'A', 'B', 'forward', { as: 'left', bs: 'right' })];
  const a = () => cardDoc('A', 1, 600, 380, 'Start');
  const b = () => cardDoc('B', 2, 100, 150, 'Left');
  const messy = () => boardDoc('Plan', 1, [commented(a(), [m1]), b()], { links });
  const bare = () => boardDoc('Plan', 1, [a(), b()], { links });

  async function tidy(tb: Tether): Promise<JsonObject> {
    await tb.act('#tidy');
    await tb.tick(500);
    await settle(tb);
    await expect(toastText(tb)).toHaveText('Arranged 2 cards.');
    return (await saved(tb))!;
  }
  const stripped = (doc: JsonObject): JsonObject => ({
    ...doc,
    cards: (doc.cards as JsonObject[]).map((card) => {
      const rest = { ...card };
      delete rest.comments;
      return rest;
    }),
  });

  test('the notice’s Undo after a tidy does not also undo the tidy', async ({ tb }) => {
    await bootBoard(tb, messy(), { clock: 'manual' });
    const tidied = await tidy(tb);
    expect(tidied).not.toEqual(messy());
    await remoteBoard(tb, stripped(tidied));
    await expectNotice(tb, '1 comment removed');

    await toastUndo(tb).click();
    await tb.tick(500);
    await settle(tb);
    tb.expectDoc(await saved(tb), tidied);
    expect((tidied.cards as JsonObject[])[0]!.comments).toEqual([m1]);
  });

  test('a later tidy toast’s Undo undoes the tidy and restores no comments', async ({ tb }) => {
    await bootBoard(tb, messy(), { clock: 'manual' });
    await remoteBoard(tb, bare());
    await expectNotice(tb, '1 comment removed');
    await tidy(tb);

    await toastUndo(tb).click();
    await tb.tick(500);
    await settle(tb);
    tb.expectDoc(await saved(tb), bare());
  });
});

test('a later notice replaces an earlier one', async ({ tb }) => {
  await bootBoard(tb, talked(), { clock: 'manual' });
  await remoteBoard(tb, plan([commented(one(), [m1]), commented(two(), [m3], true)]));
  await expectNotice(tb, '1 comment removed');
  await remoteBoard(tb, plan([commented(one(), [m1]), two()]));
  await expectNotice(tb, '1 comment removed');

  await toastUndo(tb).click();
  await settle(tb);
  const cards = (await saved(tb))!.cards as JsonObject[];
  expect(cards[1]).toEqual(commented(two(), [m3], true));
});

// A change can’t date a comment after the moment it is applied.
test('an addComment dated in the future is saved with the current time', async ({ tb }) => {
  await bootBoard(tb, silent(), { clock: 'manual' });
  await tb.fake.remoteSet(
    changePath('ch1'),
    change([addComment('c1', 'a1', 'Note')], '2030-01-01T00:00:00Z'),
  );
  await settle(tb);
  const cards = (await saved(tb))!.cards as JsonObject[];
  expect(cards[0]!.comments).toHaveLength(1);
  const [c] = cards[0]!.comments as { at: number }[];
  expect(c!.at).toBeGreaterThanOrEqual(FIXED_NOW);
  expect(c!.at).toBeLessThan(FIXED_NOW + 5_000);
});
