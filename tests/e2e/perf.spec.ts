// Redraw cost on a larger board, as the number of page layouts the browser
// runs. Dragging a card or typing in one redraws every link and frame; each
// redraw must measure the cards once, not once per link and frame (reading a
// size right after writing a position makes the browser lay out the whole
// page again). Counts come from Chrome's Performance.getMetrics.
import type { CDPSession, Page } from '@playwright/test';
import { boardDoc, cardDoc, expect, test, type CardDoc } from './fixtures';
import { frameDoc, linkDoc } from './helpers/docs';
import { bootBoard } from './helpers/editing';

const FRAMES = 8;
const PER_FRAME = 10;

function bigBoard() {
  const cards: CardDoc[] = [];
  const frames = [];
  for (let f = 0; f < FRAMES; f++) {
    const ids: string[] = [];
    for (let i = 0; i < PER_FRAME; i++) {
      const n = f * PER_FRAME + i + 1;
      const id = 'c' + n;
      ids.push(id);
      cards.push(
        cardDoc(
          id,
          n,
          60 + (f % 4) * 900 + (i % 3) * 290,
          150 + Math.floor(f / 4) * 1100 + Math.floor(i / 3) * 200,
          'Card ' + n,
          {
            desc: 'Some text that wraps over a line or two in the card.',
          },
        ),
      );
    }
    frames.push(frameDoc('f' + f, 'Frame ' + f, 0, 0, 320, 180, ids));
  }
  const links = [];
  const total = FRAMES * PER_FRAME;
  for (let i = 0; i < total * 1.5; i++) {
    const a = (i * 7) % total;
    const b = (a + 1 + ((i * 3) % 11)) % total;
    links.push(
      linkDoc('l' + i, 'c' + (a + 1), 'c' + (b + 1), 'forward', i % 4 ? {} : { label: 'why ' + i }),
    );
  }
  return boardDoc('Big', 1, cards, { frames, links });
}

async function layouts(cdp: CDPSession): Promise<number> {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return metrics.find((m) => m.name === 'LayoutCount')?.value ?? 0;
}

async function counted(page: Page, run: () => Promise<void>): Promise<number> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  const before = await layouts(cdp);
  await run();
  return (await layouts(cdp)) - before;
}

const MOVES = 20;
const KEYS = 10;

test('dragging a card lays the page out about once per move, however many links and frames', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, bigBoard());
  const g = await tb.startCardDrag('c2');
  const n = await counted(page, async () => {
    for (let i = 0; i < MOVES; i++) await g.moveBy(4, 2, 1);
  });
  await g.drop();
  // About 1 a move now. Before the fix: one per frame and per link end, about 120 a move.
  expect(n).toBeLessThanOrEqual(MOVES * 3);
});

test('typing in a card title lays the page out a few times a key, however many links and frames', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, bigBoard());
  await tb.title('c2').click();
  const n = await counted(page, () => page.keyboard.type('abcdefghij'));
  // The title measures its own height, then one redraw: about 4 a key.
  // Before the fix: about 120 a key.
  expect(n).toBeLessThanOrEqual(KEYS * 6);
});

// What a page shows for every link: its path, label place and jump buttons.
async function drawn(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    [...document.querySelectorAll<SVGPathElement>('path.link-base')].map((p) => {
      const id = p.parentElement?.querySelector<SVGPathElement>('.link-hit')?.dataset.link ?? '';
      const parts = [id, p.getAttribute('d')];
      document
        .querySelectorAll<HTMLElement>(
          `.link-label[data-link="${id}"], .link-jump[data-link="${id}"]`,
        )
        .forEach((e) =>
          parts.push(e.style.left, e.style.top, e.style.getPropertyValue('--jump-angle')),
        );
      return parts.join(' ');
    }),
  );
}

test('a drag redraws only the moved card’s links, and leaves the board as a full redraw draws it', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, bigBoard());
  // c2 shares anchor sides with other cards' links, so their jump buttons crowd each other.
  const g = await tb.startCardDrag('c2');
  for (let i = 0; i < MOVES; i++) await g.moveBy(9, 7, 1);
  await g.drop();
  const afterDrag = await drawn(page);
  await tb.waitForSaved();
  await tb.reload();
  await expect(tb.card('c2')).toBeVisible();
  expect(await drawn(page)).toEqual(afterDrag);
});
