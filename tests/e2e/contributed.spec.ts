// Contributed cards (docs/proposals/contributed-cards.md). Saving (workflow-map
// row 15A): the app marks every card a change document adds and keeps the mark;
// the user's own cards never get one. Look (row 15B): the "Contributed" band on
// the card, and a small label where the card is only a row.
import { boardDoc, cardDoc, expect, test, type JsonObject, type Tether } from './fixtures';
import { BOARD, bootBoard, cardSize } from './helpers/editing';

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

test.describe('the letterhead', () => {
  const band = (tb: Tether, id: string) => tb.card(id).locator('.from');

  test('a contributed card has the band and is 16 px taller; the user’s card has none', async ({
    tb,
  }) => {
    await bootBoard(tb, plan());
    await expect(band(tb, 'c2')).toBeVisible();
    await expect(band(tb, 'c2')).toHaveText('Contributed');
    await expect(band(tb, 'c2')).toHaveAttribute('title', 'Added by an AI agent');
    await expect(band(tb, 'c1')).toBeHidden();
    const [own, theirs] = [await cardSize(tb, 'c1'), await cardSize(tb, 'c2')];
    expect(theirs).toEqual({ w: own.w, h: own.h + 16 });
    // Polled: the card scales in when it is first drawn.
    await expect
      .poll(() => band(tb, 'c2').boundingBox())
      .toMatchObject({ x: 500, y: 200, width: 264, height: 28 });
  });

  test('the band stays through typing, a status, ticking off and a reload', async ({ tb }) => {
    await bootBoard(tb, plan());
    await tb.typeTitle('c2', ' by me');
    await tb.leaveField();
    await tb.card('c2').locator('.check').click();
    await expect(tb.card('c2')).toHaveClass(/\bdone\b/);
    await expect(band(tb, 'c2')).toBeVisible();
    await expect(tb.status).toHaveText('Saved');
    await tb.reload();
    await expect(tb.title('c2')).toHaveValue('Two by me');
    await expect(band(tb, 'c2')).toBeVisible();
    await expect(band(tb, 'c1')).toBeHidden();
  });

  test('the card drags by its band', async ({ tb, page }) => {
    await bootBoard(tb, plan());
    await page.mouse.move(540, 214);
    await page.mouse.down();
    await page.mouse.move(590, 274, { steps: 4 });
    await page.mouse.up();
    await expect
      .poll(async () => ((await tb.fake.serverDoc(PATH))?.cards as JsonObject[])[1])
      .toMatchObject({ x: 550, y: 260, contributed: true });
  });

  test('a mark that arrives or goes with a remote body shows or hides the band', async ({ tb }) => {
    await bootBoard(tb, plan(false), { clock: 'manual' });
    await expect(band(tb, 'c2')).toBeHidden();
    await tb.fake.remoteSet(PATH, plan());
    await tb.tick(50);
    await expect(band(tb, 'c2')).toBeVisible();
    await tb.undo();
    await expect(band(tb, 'c2')).toBeHidden();
  });

  test('a locked board shows the band too', async ({ tb }) => {
    await bootBoard(tb, plan(true, { lock: true }));
    await expect(tb.page.locator('#app')).toHaveClass(/\blocked\b/);
    await expect(band(tb, 'c2')).toBeVisible();
  });

  test('view-only shows the band too', async ({ tb }) => {
    const fake = await tb.boot({ claude: { db: { docs: { [PATH]: plan() } } } });
    await fake.failNext({ op: 'db.set', code: 'revoked' });
    await tb.typeTitle('c1', ' x');
    await tb.expectViewOnly();
    await expect(band(tb, 'c2')).toBeVisible();
    await expect(band(tb, 'c1')).toBeHidden();
  });

  test('the peek list and the search rows label contributed cards only', async ({ tb, page }) => {
    await bootBoard(
      tb,
      plan(true, {
        frames: [{ id: 'f1', title: 'Group', x: 60, y: 140, w: 740, h: 240, cards: ['c1', 'c2'] }],
      }),
    );
    await page.locator('#filter-input').fill('Two');
    const row = page.locator('.filter-opt[data-key="card:c2"]');
    await expect(row.locator('.from-tag')).toHaveText('Contributed');
    await page.locator('#filter-input').fill('One');
    await expect(page.locator('.filter-opt[data-key="card:c1"]')).toBeVisible();
    await expect(page.locator('.from-tag')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');

    await page.locator('.frame[data-id="f1"] .frame-min').click();
    await page.locator('.frame[data-id="f1"]').hover();
    const peek = page.locator('#tile-peek');
    await expect(peek.locator('.peek-card[data-card="c2"] .from-tag')).toHaveText('Contributed');
    await expect(peek.locator('.peek-card[data-card="c1"]')).toBeVisible();
    await expect(peek.locator('.from-tag')).toHaveCount(1);
  });
});
