// Contributed cards, saving (docs/proposals/contributed-cards.md,
// workflow-map row 15A): the app marks every card a change document adds and
// keeps the mark; the user's own cards never get one. The look is row 15B.
import { boardDoc, cardDoc, expect, test, type JsonObject, type Tether } from './fixtures';
import { BOARD, bootBoard } from './helpers/editing';

const PATH = 'boards/' + BOARD;
const mine = () => cardDoc('c1', 1, 100, 200, 'One');
/** An agent's card, with or without the mark. */
const agents = (mark = true): JsonObject => {
  const { tags, num, ...rest } = cardDoc('c2', 2, 500, 200, 'Two');
  return { ...rest, ...(mark ? { contributed: true } : {}), tags, num };
};
const plan = (mark = true, extra: JsonObject = {}): JsonObject => ({
  ...boardDoc('Plan', 1, [mine()], { seq: 2 }),
  cards: [mine(), agents(mark)],
  ...extra,
});

/** Lets an edit or a change be saved (450 ms debounce) and confirmed. */
async function settle(tb: Tether): Promise<void> {
  for (const ms of [1, 500, 50, 50]) await tb.tick(ms);
}
const marks = async (tb: Tether): Promise<unknown[]> =>
  (((await tb.fake.serverDoc(PATH)) ?? {}).cards as JsonObject[]).map((c) => [
    c.id,
    c.contributed ?? null,
  ]);
const boardWrites = async (tb: Tether) => (await tb.fake.writes()).filter((w) => w.path === PATH);

test.describe('contributed cards', () => {
  test('a card a change adds is saved marked, and stays marked through edits, undo and redo', async ({
    tb,
  }) => {
    await bootBoard(tb, boardDoc('Plan', 1, [mine()], { seq: 1 }), { clock: 'manual' });
    await tb.fake.remoteSet(`${PATH}/changes/ch1`, {
      v: 1,
      at: '2026-12-23T10:00:00Z',
      ops: [{ op: 'addCard', card: { id: 'c2', x: 500, y: 200, title: 'Two' } }],
    });
    await settle(tb);
    expect(await marks(tb)).toEqual([
      ['c1', null],
      ['c2', true],
    ]);

    await tb.undo();
    await settle(tb);
    expect(await marks(tb)).toEqual([['c1', null]]);
    await tb.redo();
    await settle(tb);
    await tb.typeTitle('c2', ' by me');
    await tb.leaveField();
    await settle(tb);
    await expect(tb.title('c2')).toHaveValue('Two by me');
    expect(await marks(tb)).toEqual([
      ['c1', null],
      ['c2', true],
    ]);
  });

  test('a card the user makes has no mark', async ({ tb }) => {
    await bootBoard(tb, plan(), { clock: 'manual' });
    await tb.createCardAt(300, 500);
    await settle(tb);
    const saved = await marks(tb);
    expect(saved).toHaveLength(3);
    expect(saved[2]).toEqual([expect.any(String), null]);
  });

  test('a remote body that lost a mark gets it back, saved once; nothing else is written', async ({
    tb,
  }) => {
    await bootBoard(tb, plan(), { clock: 'manual' });
    await tb.fake.remoteSet(PATH, plan(false, { name: 'Plan B' }));
    await settle(tb);
    tb.expectDoc(await tb.fake.serverDoc(PATH), plan(true, { name: 'Plan B' }));
    expect(await boardWrites(tb)).toHaveLength(1);

    // A body that kept its marks is not written back.
    await tb.fake.remoteSet(PATH, plan(true, { name: 'Plan C' }));
    await settle(tb);
    expect(await boardWrites(tb)).toHaveLength(1);
  });

  test('while the board is locked the mark is kept but not written until it is unlocked', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, plan(true, { lock: true }), { clock: 'manual' });
    await tb.fake.remoteSet(PATH, plan(false, { name: 'Plan B', lock: true }));
    await settle(tb);
    expect(await boardWrites(tb)).toEqual([]);
    await page.locator('#mode-edit').click();
    await settle(tb);
    tb.expectDoc(await tb.fake.serverDoc(PATH), plan(true, { name: 'Plan B' }));
  });

  test('a locked board is not written either when the body was parked under a focused card', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, plan(true, { lock: true }), { clock: 'manual' });
    await tb.title('c1').focus();
    await tb.fake.remoteSet(PATH, plan(false, { name: 'Plan B', lock: true }));
    await tb.tick(50);
    await tb.leaveField();
    await settle(tb);
    await expect(page.locator('#board-name')).toHaveText('Plan B');
    expect(await boardWrites(tb)).toEqual([]);
    await page.locator('#mode-edit').click();
    await settle(tb);
    tb.expectDoc(await tb.fake.serverDoc(PATH), plan(true, { name: 'Plan B' }));
  });

  test('a body that lost a mark while the user was typing gets it back in the merge', async ({
    tb,
  }) => {
    await bootBoard(tb, plan(), { clock: 'manual' });
    await tb.typeTitle('c1', '!');
    await tb.fake.remoteSet(PATH, plan(false));
    await tb.leaveField();
    await settle(tb);
    await settle(tb);
    await expect(tb.title('c1')).toHaveValue('One!');
    expect(await marks(tb)).toEqual([
      ['c1', null],
      ['c2', true],
    ]);
  });
});
