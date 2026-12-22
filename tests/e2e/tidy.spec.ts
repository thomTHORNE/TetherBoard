// Tidy: arrange the cards in columns along the links, the toast, and undoing
// a tidy from the toast or with Ctrl+Z, including the toast's Undo after a
// board switch (v1-map §2.9; modules.md §5.13; bugs.md bug 2).
//
// Boards are seeded with the view at the origin (helpers/editing.ts). Cards
// are 264 × 105 px; C has a two-line description (126 px).
import { boardDoc, cardDoc, expect, KEYS, test, type Tether } from './fixtures';
import { linkDoc } from './helpers/docs';
import { BOARD, bootBoard, tagChip } from './helpers/editing';

const cards = [
  cardDoc('A', 1, 600, 380, 'Start'),
  cardDoc('B', 2, 100, 150, 'Left'),
  cardDoc('C', 3, 880, 120, 'Right', { desc: 'two\nlines' }),
  cardDoc('D', 4, 320, 520, 'Before'),
  cardDoc('E', 5, 980, 540, 'Loose'),
  cardDoc('F', 6, 60, 420, 'Also loose'),
];
const links = [
  linkDoc('l1', 'A', 'B', 'forward', { as: 'left', bs: 'right' }),
  linkDoc('l2', 'A', 'C', 'forward', { as: 'right', bs: 'left' }),
  linkDoc('l3', 'D', 'A', 'both', { as: 'top', bs: 'bottom' }),
];
const messy = boardDoc('Tidy', 1, cards, { links });

// D → A → {C, B} in three columns 110 px apart from the leftmost card (x 60),
// C above B (their order before), the loose cards F and E in a row below.
// Every link now runs right side → left side.
const tidiedCards = [
  cardDoc('A', 1, 434, 131, 'Start'),
  cardDoc('B', 2, 808, 286, 'Left'),
  cardDoc('C', 3, 808, 120, 'Right', { desc: 'two\nlines' }),
  cardDoc('D', 4, 60, 131, 'Before'),
  cardDoc('E', 5, 434, 511, 'Loose'),
  cardDoc('F', 6, 60, 511, 'Also loose'),
];
const tidiedLinks = [
  linkDoc('l1', 'A', 'B', 'forward', { as: 'right', bs: 'left' }),
  linkDoc('l2', 'A', 'C', 'forward', { as: 'right', bs: 'left' }),
  linkDoc('l3', 'D', 'A', 'both', { as: 'right', bs: 'left' }),
];
const tidied = boardDoc('Tidy', 1, tidiedCards, { links: tidiedLinks });

async function tidy(tb: Tether) {
  await tb.act('#tidy');
  await expect(tb.page.locator('#toast')).toBeVisible();
}

test('tidy arranges the board, fits the view and offers Undo', async ({ tb, page }) => {
  await bootBoard(tb, messy);
  await tidy(tb);
  await expect(page.locator('#toast-text')).toHaveText('Arranged 6 cards.');
  await expect(page.locator('#toast-undo')).toBeVisible();
  await tb.expectSaved(BOARD, tidied);
  await expect(tb.card('B')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 808, 286)');
  // fitAll(1): the view is centred on the cards at 100% (key order k, x, y).
  await expect(page.locator('#world')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 74, 12)');
  await expect
    .poll(() => tb.localItem(KEYS.viewPrefix + BOARD))
    .toBe(JSON.stringify({ k: 1, x: 74, y: 12 }));
  await page.mouse.move(1270, 600);
  await expect(page).toHaveScreenshot('tidied.png', { maxDiffPixels: 0 });
});

test('Undo in the toast puts every card and link side back', async ({ tb, page }) => {
  await bootBoard(tb, messy);
  await tidy(tb);
  await tb.expectSaved(BOARD, tidied);
  await page.locator('#toast-undo').click();
  await expect(page.locator('#toast')).toBeHidden();
  await tb.expectSaved(BOARD, messy);
  await expect(tb.card('A')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 600, 380)');
});

test('Undo in the toast keeps links deleted since the tidy deleted', async ({ tb, page }) => {
  await bootBoard(tb, messy);
  await tidy(tb);
  await tb.expectSaved(BOARD, tidied);
  await tb.selectCard('B');
  await page.keyboard.press('Delete'); // takes l1 with it
  await expect(tb.card('B')).toHaveCount(0);
  await page.locator('#toast-undo').click();
  await tb.expectSaved(
    BOARD,
    boardDoc('Tidy', 1, [cards[0]!, ...cards.slice(2)], { seq: 6, links: links.slice(1) }),
  );
});

test('Ctrl+Z undoes a tidy too, and hides the toast', async ({ tb, page }) => {
  await bootBoard(tb, messy);
  await tidy(tb);
  await tb.expectSaved(BOARD, tidied);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(page.locator('#toast')).toBeHidden();
  await tb.expectSaved(BOARD, messy);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await tb.expectSaved(BOARD, tidied);
});

test('fewer than two cards: Tidy does nothing', async ({ tb, page }) => {
  await bootBoard(tb, boardDoc('Tidy', 1, [cardDoc('A', 1, 600, 380, 'Start')]));
  await tb.act('#tidy');
  await expect(page.locator('#toast')).toBeHidden();
  await expect(tb.status).toHaveText(tb.savedText);
  expect(await tb.fake.writes()).toEqual([]);
  await expect(page.locator('#undo')).toBeDisabled();
});

test('the toast’s Undo after switching boards deletes the other board’s links (bug #2)', async ({
  tb,
  page,
}) => {
  const other = boardDoc(
    'Other',
    2,
    [cardDoc('o1', 1, 100, 100, 'O1'), cardDoc('o2', 2, 500, 100, 'O2')],
    { links: [linkDoc('l9', 'o1', 'o2', 'forward', { as: 'right', bs: 'left' })] },
  );
  await bootBoard(tb, messy, { others: { other } });
  await tidy(tb);
  await tb.expectSaved(BOARD, tidied);
  await tb.waitForSaved();
  await tb.switchBoard('Other');
  await expect(tb.boardName).toHaveText('Other');
  // v1-quirk (bugs.md bug 2): openBoard neither hides the toast nor
  // forgets the tidy. Its Undo keeps only snapshot links that exist now:
  // none on this board, so every link here is deleted and saved.
  await expect(page.locator('#toast')).toBeVisible();
  await page.locator('#toast-undo').click();
  await expect(page.locator('#links-back .link-hit')).toHaveCount(0);
  await tb.expectSaved('other', boardDoc('Other', 2, other.cards as never, { links: [] }));
  tb.expectDoc(await tb.fake.serverDoc('boards/' + BOARD), tidied);
});

test('tidy: a cycle, two linked groups, a barycentre reorder and wrapped loose cards', async ({
  tb,
  page,
}) => {
  const c = (id: string, n: number, x: number, y: number) => cardDoc(id, n, x, y, id);
  const before = boardDoc(
    'Tidy 2',
    1,
    [
      c('X1', 1, 100, 100),
      c('X2', 2, 500, 120),
      c('X3', 3, 300, 320),
      c('A1', 4, 100, 500),
      c('A2', 5, 100, 650),
      c('B1', 6, 500, 480),
      c('B2', 7, 500, 700),
      c('L1', 8, 900, 100),
      c('L2', 9, 950, 250),
      c('L3', 10, 1000, 400),
      c('L4', 11, 900, 550),
      c('L5', 12, 1100, 650),
    ],
    {
      links: [
        linkDoc('x12', 'X1', 'X2', 'forward', { as: 'right', bs: 'left' }),
        linkDoc('x23', 'X2', 'X3', 'forward', { as: 'bottom', bs: 'top' }),
        linkDoc('x31', 'X3', 'X1', 'forward', { as: 'top', bs: 'bottom' }),
        linkDoc('a1b2', 'A1', 'B2', 'forward', { as: 'right', bs: 'left' }),
        linkDoc('a2b1', 'A2', 'B1', 'forward', { as: 'right', bs: 'left' }),
      ],
    },
  );
  await bootBoard(tb, before);
  await tidy(tb);
  await expect(page.locator('#toast-text')).toHaveText('Arranged 12 cards.');
  // - The cycle X1 → X2 → X3 → X1: the depth-first walk drops the back edge
  //   X3 → X1, so the cycle lays out as three columns 110 px apart, and
  //   X3 → X1 runs backwards: from X3's left side to X1's right side.
  // - The second group starts 105 + 120 px (card height + gap) below the
  //   first, at y 325.
  // - B1 started above B2, but B2 is linked from A1 (the upper card in the
  //   column before), so the barycentre pass puts B2 on top.
  // - The five loose cards wrap at ceil(sqrt(5)) = 3 per row, in position
  //   order (x, then y): L1, L4, L2, then L3, L5; the first row 120 px below
  //   the second group (bottom 655), the second 105 + 40 px lower.
  await tb.expectSaved(
    BOARD,
    boardDoc(
      'Tidy 2',
      1,
      [
        c('X1', 1, 100, 100),
        c('X2', 2, 474, 100),
        c('X3', 3, 848, 100),
        c('A1', 4, 100, 325),
        c('A2', 5, 100, 550),
        c('B1', 6, 474, 550),
        c('B2', 7, 474, 325),
        c('L1', 8, 100, 775),
        c('L2', 9, 848, 775),
        c('L3', 10, 100, 920),
        c('L4', 11, 474, 775),
        c('L5', 12, 474, 920),
      ],
      {
        links: [
          linkDoc('x12', 'X1', 'X2', 'forward', { as: 'right', bs: 'left' }),
          linkDoc('x23', 'X2', 'X3', 'forward', { as: 'right', bs: 'left' }),
          linkDoc('x31', 'X3', 'X1', 'forward', { as: 'left', bs: 'right' }),
          linkDoc('a1b2', 'A1', 'B2', 'forward', { as: 'right', bs: 'left' }),
          linkDoc('a2b1', 'A2', 'B1', 'forward', { as: 'right', bs: 'left' }),
        ],
      },
    ),
  );
});

test('tidy re-sides each link from its own ends, even when two links share an id', async ({
  tb,
}) => {
  // clean() keeps links that share an id. v1 writes the sides onto each link
  // object from that link's own ends, so L a→b gets right/left and L b→a gets
  // left/right; looking the sides up by id would give both the same pair.
  // A self-link (a === b) is dropped by clean() on load and addLink refuses
  // one, so "a copy v1 never touches" cannot exist on a loaded board.
  const c = (id: string, n: number, x: number, y: number) => cardDoc(id, n, x, y, id);
  const stale = { as: 'top', bs: 'bottom' } as const;
  const before = boardDoc(
    'Tidy 3',
    1,
    [
      c('a', 1, 100, 100),
      c('b', 2, 500, 100),
      c('c', 3, 100, 400),
      c('d', 4, 500, 400),
      c('z', 5, 300, 700),
    ],
    {
      links: [
        linkDoc('L', 'a', 'b', 'forward', stale),
        linkDoc('L', 'b', 'a', 'forward', stale),
        linkDoc('M', 'c', 'd', 'forward', stale),
      ],
    },
  );
  await bootBoard(tb, before);
  await tidy(tb);
  await tb.expectSaved(
    BOARD,
    boardDoc(
      'Tidy 3',
      1,
      [
        c('a', 1, 100, 100),
        c('b', 2, 474, 100),
        c('c', 3, 100, 325),
        c('d', 4, 474, 325),
        c('z', 5, 100, 550),
      ],
      {
        links: [
          linkDoc('L', 'a', 'b', 'forward', { as: 'right', bs: 'left' }),
          linkDoc('L', 'b', 'a', 'forward', { as: 'left', bs: 'right' }),
          linkDoc('M', 'c', 'd', 'forward', { as: 'right', bs: 'left' }),
        ],
      },
    ),
  );
});

// ---------------------------------------------------------------- animation
// animateCards (v1 1951-1969) moves the cards from where they are to their
// targets in 380 ms with easeOutCubic, one requestAnimationFrame per step,
// rounding each coordinate; scheduleSave, fitAll and the toast run only when
// the last frame is done. The manual clock drives rAF and performance.now, so
// frames run on the fake 16 ms grid: the tests log each frame's timestamp and
// recompute v1's formula from it (an independent easeOutCubic below). Literal
// positions per frame are not pinned: the paused clock still drifts 1-2 ms
// between the click and the read, so the elapsed time at a frame varies by run.

const START = new Map(cards.map((c) => [c.id, { x: c.x, y: c.y }]));
const END = new Map(tidiedCards.map((c) => [c.id, { x: c.x, y: c.y }]));
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const at = (id: string, t: number) => {
  const a = START.get(id)!;
  const b = END.get(id)!;
  const e = ease(t);
  return { x: Math.round(a.x + (b.x - a.x) * e), y: Math.round(a.y + (b.y - a.y) * e) };
};
const pos = (p: { x: number; y: number }) => `translate(${p.x}px, ${p.y}px)`;

/** Logs the timestamp of every animation frame the page runs from now on. */
async function logFrames(tb: Tether) {
  await tb.page.evaluate(() => {
    const w = window as unknown as { __frames: number[] };
    w.__frames = [];
    const raf = window.requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (cb) =>
      raf((t) => {
        w.__frames.push(t);
        cb(t);
      });
  });
}
const frames = (tb: Tether) =>
  tb.page.evaluate(() => [...(window as unknown as { __frames: number[] }).__frames]);
const now = (tb: Tether) => tb.page.evaluate(() => performance.now());
const transformOf = (tb: Tether, id: string) =>
  tb.card(id).evaluate((el) => (el as HTMLElement).style.transform);

test('the tidy animation: eased steps over 380 ms, saved and fitted only at the end', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, messy, { clock: 'manual' });
  await logFrames(tb);
  await tb.act('#tidy');
  const t0 = await now(tb);
  await tb.tick(100);
  const mid = await frames(tb);
  expect(mid.length).toBeGreaterThan(3);
  const tMid = (mid[mid.length - 1]! - t0) / 380;
  expect(tMid).toBeGreaterThan(0.1);
  expect(tMid).toBeLessThan(1);
  for (const id of START.keys()) {
    expect(await transformOf(tb, id), id).toBe(pos(at(id, tMid)));
  }
  // Partway: neither the start nor the end, and nothing saved, fitted or shown.
  expect(await transformOf(tb, 'A')).not.toBe(pos(START.get('A')!));
  expect(await transformOf(tb, 'A')).not.toBe(pos(END.get('A')!));
  await expect(page.locator('#toast')).toBeHidden();
  await expect(tb.status).toHaveText(tb.savedText);
  await expect(page.locator('#world')).toHaveCSS('transform', 'matrix(1, 0, 0, 1, 0, 0)');
  expect(await tb.fake.writes()).toEqual([]);

  await tb.tick(300);
  for (const id of END.keys()) expect(await transformOf(tb, id), id).toBe(pos(END.get(id)!));
  await expect(page.locator('#toast-text')).toHaveText('Arranged 6 cards.');
  await expect(tb.status).toHaveText('Saving…');
  expect(await tb.fake.writes()).toEqual([]);
  const last = (await frames(tb)).length;
  await tb.tick(450);
  // No frame runs after the last one.
  expect((await frames(tb)).length).toBe(last);
  await tb.expectSaved(BOARD, tidied);
  expect(await tb.fake.writes()).toHaveLength(1);
});

test('reduced motion: tidy ends in the first frame and schedules the save there', async ({
  tb,
  page,
}) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await bootBoard(tb, messy, { clock: 'manual' });
  await logFrames(tb);
  await tb.act('#tidy');
  // Nothing happens synchronously: the first frame has not run.
  expect(await frames(tb)).toEqual([]);
  expect(await transformOf(tb, 'A')).toBe(pos(START.get('A')!));
  await expect(page.locator('#toast')).toBeHidden();
  await tb.tick(20);
  expect(await frames(tb)).toHaveLength(1);
  for (const id of END.keys()) expect(await transformOf(tb, id), id).toBe(pos(END.get(id)!));
  await expect(page.locator('#toast-text')).toHaveText('Arranged 6 cards.');
  await expect(tb.status).toHaveText('Saving…');
  expect(await tb.fake.writes()).toEqual([]);
  await tb.tick(450);
  expect(await frames(tb)).toHaveLength(1);
  await tb.expectSaved(BOARD, tidied);
  expect(await tb.fake.writes()).toHaveLength(1);
});

// ---------------------------------------------------------------- tag popover

for (const key of ['Enter', 'Space'] as const) {
  test(`${key} on the field’s key, then Tidy, with the tag popover open closes it unsaved, tidies, saves once`, async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, messy, { clock: 'manual' });
    await tb.card('A').locator('.tag-add').click();
    await expect(page.locator('#tag-pop')).toBeVisible();
    // The new tag is blank; closing the popover drops it again.
    await expect(tagChip(tb, 'A', tb.ids[0]!)).toHaveCount(1);
    // By keyboard alone: a press outside would close the popover before Tidy runs.
    await page.locator('#field-space').focus();
    await page.keyboard.press(key);
    await expect(page.locator('#tag-pop')).toBeVisible();
    await page.locator('#tidy').focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#tag-pop')).toBeHidden();
    await expect(tagChip(tb, 'A', tb.ids[0]!)).toHaveCount(0);
    // closeTagPop(true) saves nothing itself; the animation is still running.
    await tb.tick(100);
    expect(await tb.fake.writes()).toEqual([]);
    await expect(page.locator('#toast')).toBeHidden();
    await tb.tick(300);
    await expect(page.locator('#toast-text')).toHaveText('Arranged 6 cards.');
    await tb.tick(450);
    await tb.expectSaved(BOARD, tidied);
    const writes = await tb.fake.writes();
    expect(writes.map((w) => [w.op, w.path])).toEqual([['set', 'boards/' + BOARD]]);
  });
}

// ---------------------------------------------------------------- mid-animation

test('a card deleted during the animation is skipped by the later frames', async ({ tb, page }) => {
  await bootBoard(tb, messy, { clock: 'manual' });
  await tb.act('#tidy');
  await tb.tick(100);
  await tb.selectCard('B');
  await page.keyboard.press('Delete');
  await tb.tick(300);
  await expect(tb.card('B')).toHaveCount(0);
  await expect(page.locator('#toast-text')).toHaveText('Arranged 5 cards.');
  await tb.tick(1000);
  // B is gone with its link l1; the others end on the tidy targets and l2, l3
  // keep the sides tidy gave them.
  await tb.expectSaved(
    BOARD,
    boardDoc(
      'Tidy',
      1,
      tidiedCards.filter((c) => c.id !== 'B'),
      {
        seq: 6,
        links: tidiedLinks.slice(1),
      },
    ),
  );
});
