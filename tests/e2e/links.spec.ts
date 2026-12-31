// Links: connect by dragging a card's edge dot, the sides chosen, arrow
// direction, reverse, labels, delete, reattaching an end, lineage highlight
// and duplicate prevention (v1-map §2.8, §2.10, §4.1; modules.md §5.6).
//
// Boards are seeded with the view at the origin (helpers/editing.ts): card
// coordinates are client coordinates. Cards are 264 × 105 px.
import { boardDoc, cardDoc, expect, test, type Side, type Tether } from './fixtures';
import { frameDoc, linkDoc, type Dir } from './helpers/docs';
import {
  addTag,
  BOARD,
  bootBoard,
  clickCanvas,
  frameEl,
  linkBase,
  linkHit,
  linkLabel,
  linkPoint,
  linkTool,
  resizeCard,
  selectLink,
  touchDown,
} from './helpers/editing';

const A = cardDoc('A', 1, 80, 150, 'A');
const B = cardDoc('B', 2, 520, 150, 'B');
const C = cardDoc('C', 3, 520, 420, 'C');
const D = cardDoc('D', 4, 960, 420, 'D');
const E = cardDoc('E', 5, 80, 420, 'E');
const cards = [A, B, C, D, E];
const board = (links: ReturnType<typeof linkDoc>[] = []) => boardDoc('Links', 1, cards, { links });
const ab = (dir: Dir = 'forward', extra: Parameters<typeof linkDoc>[4] = {}) =>
  linkDoc('l1', 'A', 'B', dir, { as: 'right', bs: 'left', ...extra });

/** Drags from `from`'s edge dot on `side` to client point (x, y), dropping
 * there. */
async function connectTo(tb: Tether, from: string, side: Side, x: number, y: number) {
  await tb.card(from).hover();
  const a = await tb.card(from).locator(`.anchor[data-side="${side}"]`).boundingBox();
  if (!a) throw new Error('no anchor');
  const m = tb.page.mouse;
  await m.move(a.x + a.width / 2, a.y + a.height / 2);
  await m.down();
  await m.move(x, y, { steps: 8 });
  await m.up();
}

/** marker-start / marker-end of the link's base path, and the radius of its
 * start and end dots (0 under an arrowhead). */
async function arrows(tb: Tether, id: string) {
  return linkHit(tb, id).evaluate((hit) => {
    const g = hit.parentElement!;
    const base = g.querySelector('.link-base')!;
    const dots = [...g.querySelectorAll('.end-base')].map((c) => c.getAttribute('r'));
    return {
      start: base.getAttribute('marker-start'),
      end: base.getAttribute('marker-end'),
      dots,
    };
  });
}

test.describe('connect', () => {
  test('drag an edge dot onto a card: a forward link from that side', async ({ tb, page }) => {
    await bootBoard(tb, board());
    await tb.connect('A', 'B', 'right');
    const id = tb.ids[0];
    await expect(linkHit(tb, id)).toHaveCount(1);
    // Dropped on the middle of B: the nearest side is the top (top and
    // bottom tie; v1 keeps the first in top, right, bottom, left).
    await tb.expectSaved(
      BOARD,
      board([linkDoc(id, 'A', 'B', 'forward', { as: 'right', bs: 'top' })]),
    );
    expect(await arrows(tb, id)).toEqual({
      start: null,
      end: 'url(#tb-arrow-base)',
      dots: ['3', '0'],
    });
    await expect(page.locator('body')).not.toHaveClass(/\bconnecting\b/);
    await expect(page.locator('#links-front .link-temp')).toHaveCount(0);
  });

  test('the target side is the one nearest the drop point', async ({ tb }) => {
    await bootBoard(tb, board());
    await connectTo(tb, 'A', 'bottom', C.x + 10, C.y + 50); // near C's left edge
    await connectTo(tb, 'B', 'right', D.x + 130, D.y + 100); // near D's bottom edge
    await tb.expectSaved(
      BOARD,
      board([
        linkDoc(tb.ids[0], 'A', 'C', 'forward', { as: 'bottom', bs: 'left' }),
        linkDoc(tb.ids[1], 'B', 'D', 'forward', { as: 'right', bs: 'bottom' }),
      ]),
    );
  });

  test('while dragging: a dashed line, the target highlighted; Escape cancels', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, board());
    await tb.card('A').hover();
    const a = await tb.card('A').locator('.anchor[data-side="right"]').boundingBox();
    if (!a) throw new Error('no anchor');
    const m = page.mouse;
    await m.move(a.x + a.width / 2, a.y + a.height / 2);
    await m.down();
    await m.move(B.x + 20, B.y + 52, { steps: 8 });
    await expect(page.locator('body')).toHaveClass(/\bconnecting\b/);
    await expect(page.locator('#links-front .link-temp')).toHaveCount(1);
    await expect(tb.card('B')).toHaveClass(/\bdrop-target\b/);
    await expect(tb.card('B').locator('.anchor.hot')).toHaveAttribute('data-side', 'left');
    await page.keyboard.press('Escape');
    await expect(page.locator('body')).not.toHaveClass(/\bconnecting\b/);
    await expect(page.locator('#links-front .link-temp')).toHaveCount(0);
    await expect(tb.card('B')).not.toHaveClass(/\bdrop-target\b/);
    await m.up();
    await expect(page.locator('#links-back .link-hit')).toHaveCount(0);

    // Dropped on the empty canvas: nothing either.
    await connectTo(tb, 'A', 'right', 400, 620);
    await expect(page.locator('#links-back .link-hit')).toHaveCount(0);
    await tb.waitForSaved();
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('no duplicate links (either direction) and no link to the same card', async ({
    tb,
    page,
  }) => {
    const doc = board([ab()]);
    await bootBoard(tb, doc);
    await tb.connect('A', 'B', 'bottom'); // same ends, other sides
    await tb.connect('B', 'A', 'left'); // same ends, reversed
    await connectTo(tb, 'A', 'right', A.x + 60, A.y + 60); // onto itself
    await expect(page.locator('#links-back .link-hit')).toHaveCount(1);
    await tb.waitForSaved();
    expect(await tb.fake.writes()).toEqual([]);
    await expect(page.locator('#undo')).toBeDisabled();
  });

  test('drag an end handle to reattach that end', async ({ tb, page }) => {
    await bootBoard(tb, board([ab()]));
    await selectLink(tb, 'l1');
    const end = page.locator('#end-b');
    await expect(end).toHaveClass(/\bshow\b/);
    const box = await end.boundingBox();
    if (!box) throw new Error('no end handle');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(C.x + 132, C.y + 10, { steps: 8 }); // near C's top edge
    await page.mouse.up();
    await tb.expectSaved(
      BOARD,
      board([linkDoc('l1', 'A', 'C', 'forward', { as: 'right', bs: 'top' })]),
    );
  });
});

test('a stored link without sides gets them from the first render, saved with the next edit', async ({
  tb,
}) => {
  // Diagonal neighbours, centres 330 px right and 150 px down: facing()
  // compares |dx| / (w/2 + 40) = 330 / 172 with |dy| / (h/2 + 40) =
  // 150 / 92.5, so the 40 px margins make it a right/left link (without
  // them, 330 / 132 < 150 / 52.5 would make it bottom/top).
  const p = cardDoc('P', 1, 100, 150, 'P');
  const q = cardDoc('Q', 2, 430, 300, 'Q');
  await bootBoard(tb, boardDoc('Sides', 1, [p, q], { links: [linkDoc('l1', 'P', 'Q')] }));
  await expect(linkHit(tb, 'l1')).toHaveCount(1);
  await tb.waitForSaved();
  expect(await tb.fake.writes()).toEqual([]); // filled in, not yet written
  await tb.typeTitle('Q', '!');
  await tb.expectSaved(
    BOARD,
    boardDoc('Sides', 1, [p, cardDoc('Q', 2, 430, 300, 'Q!')], {
      links: [linkDoc('l1', 'P', 'Q', 'forward', { as: 'right', bs: 'left' })],
    }),
  );
});

test.describe('the link toolbar', () => {
  test('arrow style cycles one-way, two-way, none', async ({ tb, page }) => {
    await bootBoard(tb, board([ab()]));
    await selectLink(tb, 'l1');
    const style = page.locator('#link-tools button[data-act="style"]');
    const icon = page.locator('#lt-style-icon');
    await expect(style).toHaveAttribute('title', 'One-way arrow (click to change)');
    await expect(icon).toHaveAttribute('d', 'M2 7h10M9 4l3 3-3 3');

    await linkTool(tb, 'style');
    await expect(style).toHaveAttribute('title', 'Two-way arrow (click to change)');
    await expect(icon).toHaveAttribute('d', 'M2 7h10M9 4l3 3-3 3M5 4L2 7l3 3');
    expect(await arrows(tb, 'l1')).toEqual({
      start: 'url(#tb-arrow-base)',
      end: 'url(#tb-arrow-base)',
      dots: ['0', '0'],
    });
    await tb.expectSaved(BOARD, board([ab('both')]));

    await linkTool(tb, 'style');
    await expect(style).toHaveAttribute('title', 'No arrow (click to change)');
    await expect(icon).toHaveAttribute('d', 'M2 7h10');
    expect(await arrows(tb, 'l1')).toEqual({ start: null, end: null, dots: ['3', '3'] });
    await tb.expectSaved(BOARD, board([ab('none')]));

    await linkTool(tb, 'style');
    await expect(style).toHaveAttribute('title', 'One-way arrow (click to change)');
    await tb.expectSaved(BOARD, board([ab('forward')]));
  });

  test('reverse swaps the ends and their sides; no arrow becomes one-way', async ({ tb }) => {
    await bootBoard(tb, board([ab('none')]));
    await selectLink(tb, 'l1');
    await linkTool(tb, 'reverse');
    await tb.expectSaved(
      BOARD,
      board([linkDoc('l1', 'B', 'A', 'forward', { as: 'left', bs: 'right' })]),
    );
    await tb.waitForSaved();
    await linkTool(tb, 'reverse');
    await tb.expectSaved(BOARD, board([ab('forward')]));
  });

  test('delete from the toolbar, or with Delete', async ({ tb, page }) => {
    const bc = linkDoc('l2', 'B', 'C', 'forward', { as: 'bottom', bs: 'top' });
    await bootBoard(tb, board([ab(), bc]));
    await selectLink(tb, 'l1');
    await linkTool(tb, 'delete');
    await expect(linkHit(tb, 'l1')).toHaveCount(0);
    await expect(page.locator('#link-tools')).not.toHaveClass(/\bshow\b/);
    await tb.expectSaved(BOARD, board([bc]));
    await selectLink(tb, 'l2');
    await page.keyboard.press('Delete');
    await expect(linkHit(tb, 'l2')).toHaveCount(0);
    await tb.expectSaved(BOARD, board());
  });
});

test.describe('labels', () => {
  test('add, edit, cancel with Escape, clear', async ({ tb, page }) => {
    await bootBoard(tb, board([ab()]));
    const input = page.locator('#link-label-input');
    await selectLink(tb, 'l1');
    await linkTool(tb, 'label');
    await expect(input).toBeVisible();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('');
    await expect(input).toHaveAttribute('placeholder', 'Path label, e.g. Yes');
    await expect(page.locator('#link-tools')).not.toHaveClass(/\bshow\b/);
    await page.keyboard.type('  Yes ');
    await page.keyboard.press('Enter');
    await expect(input).toBeHidden();
    await expect(linkLabel(tb, 'l1')).toBeVisible();
    await expect(linkLabel(tb, 'l1')).toHaveText('Yes');
    await tb.expectSaved(BOARD, board([ab('forward', { label: 'Yes' })]));
    await tb.waitForSaved();

    // Editing selects the old text: typing replaces it. Escape keeps the old.
    await linkTool(tb, 'label');
    await expect(input).toHaveValue('Yes');
    await page.keyboard.type('No');
    await page.keyboard.press('Escape');
    await expect(input).toBeHidden();
    await expect(linkLabel(tb, 'l1')).toHaveText('Yes');
    // Escape stops at the input: the link stays selected.
    await expect(page.locator('#link-tools')).toHaveClass(/\bshow\b/);

    // A blank label removes it; leaving the input (a click elsewhere) commits.
    await linkTool(tb, 'label');
    await page.keyboard.type('   ');
    await clickCanvas(tb, { x: 900, y: 650 });
    await expect(input).toBeHidden();
    await expect(linkLabel(tb, 'l1')).toBeHidden();
    await tb.expectSaved(BOARD, board([ab()]));
    expect((await tb.fake.writes()).length).toBe(2);
  });

  // v1 interacting(): a focused label input parks a remote update; closing the
  // editor (endLabelEdit calls maybeApplyPending) applies it.
  test('a remote update is parked while the label is edited, applied when it closes', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, board([ab()]), { clock: 'manual' });
    const input = page.locator('#link-label-input');
    await selectLink(tb, 'l1');
    await linkTool(tb, 'label');
    await expect(input).toBeFocused();

    const remote = boardDoc('Links', 1, [A, cardDoc('B', 2, 520, 150, 'B (remote)'), C, D, E], {
      links: [ab()],
    });
    await tb.fake.remoteSet('boards/' + BOARD, remote);
    await tb.tick(2_000);
    await expect(input).toBeFocused();
    await expect(tb.title('B')).toHaveValue('B');

    await page.keyboard.press('Escape');
    await expect(input).toBeHidden();
    await expect(tb.title('B')).toHaveValue('B (remote)');
    await tb.tick(2_000);
    expect(await tb.fake.writes()).toEqual([]);
    tb.expectDoc(await tb.fake.serverDoc('boards/' + BOARD), remote);
  });

  // The background pointerdown blurs the focused label input first, which
  // commits the label; a touch press has no mousedown to do it.
  for (const how of ['mouse', 'touch'] as const) {
    test(`a ${how} press on the background commits a label being typed`, async ({ tb, page }) => {
      await bootBoard(tb, board([ab()]));
      const input = page.locator('#link-label-input');
      await selectLink(tb, 'l1');
      await linkTool(tb, 'label');
      await page.keyboard.type('Yes');
      await expect(input).toBeFocused();
      if (how === 'mouse') await clickCanvas(tb, { x: 900, y: 650 });
      else {
        const finger = await touchDown(tb, { x: 900, y: 650 });
        await expect(input).toBeHidden();
        expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
        await finger.lift();
      }
      await expect(input).toBeHidden();
      await expect(linkLabel(tb, 'l1')).toHaveText('Yes');
      await expect(page.locator('#link-tools')).not.toHaveClass(/\bshow\b/);
      await tb.expectSaved(BOARD, board([ab('forward', { label: 'Yes' })]));
    });
  }

  test('labels are cut to 60 characters', async ({ tb, page }) => {
    await bootBoard(tb, board([ab()]));
    await selectLink(tb, 'l1');
    await linkTool(tb, 'label');
    await page.keyboard.type('L'.repeat(70));
    await expect(page.locator('#link-label-input')).toHaveValue('L'.repeat(60));
    await page.keyboard.press('Enter');
    await tb.expectSaved(BOARD, board([ab('forward', { label: 'L'.repeat(60) })]));
  });

  test('a stored label over 60 characters loads cut, and is saved cut', async ({ tb }) => {
    // clean() trims and slices on load (v1-map §6.1).
    await bootBoard(tb, board([ab('forward', { label: '  ' + 'M'.repeat(65) })]));
    await expect(linkLabel(tb, 'l1')).toHaveText('M'.repeat(60));
    await tb.typeTitle('E', '!');
    await tb.expectSaved(
      BOARD,
      boardDoc('Links', 1, [A, B, C, D, cardDoc('E', 5, 80, 420, 'E!')], {
        links: [ab('forward', { label: 'M'.repeat(60) })],
      }),
    );
  });

  test('double-clicking a label hits the toolbar that the first click opened', async ({
    tb,
    page,
  }) => {
    // v1-quirk: the first click on a label selects the link, which shows the
    // link toolbar centred on the same point as the label; the second click
    // lands on its "Arrow style" button. So a double-click changes the arrow
    // style instead of editing the label (the label's dblclick handler,
    // v1 1826, is unreachable with a pointer).
    await bootBoard(tb, board([ab('forward', { label: 'Yes' })]));
    const box = await linkLabel(tb, 'l1').boundingBox();
    if (!box) throw new Error('no label');
    await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.locator('#link-label-input')).toBeHidden();
    await tb.expectSaved(BOARD, board([ab('both', { label: 'Yes' })]));
  });
});

test.describe('highlights', () => {
  // A → B → C ← D, and E — A with no arrow.
  const chain = board([
    ab(),
    linkDoc('l2', 'B', 'C', 'forward', { as: 'bottom', bs: 'top' }),
    linkDoc('l3', 'D', 'C', 'forward', { as: 'left', bs: 'right' }),
    linkDoc('l4', 'E', 'A', 'none', { as: 'top', bs: 'bottom' }),
  ]);
  const on = async (tb: Tether) => {
    const out: string[] = [];
    for (const id of ['l1', 'l2', 'l3', 'l4']) {
      if (/\bon\b/.test((await linkLabel(tb, id).getAttribute('class')) ?? '')) out.push(id);
    }
    return out;
  };
  const far = async (tb: Tether) => {
    const out: string[] = [];
    for (const id of ['l1', 'l2', 'l3', 'l4']) {
      if (/\bfar\b/.test((await linkBase(tb, id).getAttribute('class')) ?? '')) out.push(id);
    }
    return out;
  };

  test('a selected card lights its links and dims-in its lineage', async ({ tb, page }) => {
    await bootBoard(tb, chain);
    await tb.selectCard('B');
    await page.mouse.move(1200, 680); // off every card
    // Its own links are "on"; the rest of its chain (walking arrows forwards
    // and backwards, and arrowless links either way) is "far". D → C points
    // into the chain from outside the walk, so it is neither.
    await expect.poll(() => on(tb)).toEqual(['l1', 'l2']);
    expect(await far(tb)).toEqual(['l4']);

    // Hovering a link replaces the chain focus.
    const p = await linkPoint(tb, 'l3');
    await page.mouse.move(p.x, p.y);
    await expect.poll(() => on(tb)).toEqual(['l1', 'l2', 'l3']);
    expect(await far(tb)).toEqual([]);

    // Selecting another card moves the chain.
    await tb.selectCard('D');
    await page.mouse.move(1200, 680);
    await expect.poll(() => on(tb)).toEqual(['l3']);
    expect(await far(tb)).toEqual([]);
    await page.keyboard.press('Escape');
    await expect.poll(() => on(tb)).toEqual([]);
  });

  // Marching ants use the cards' blue (--accent), not the gold of a resting
  // link: the lit lines, their arrowheads and end dots, the dimmer lineage
  // lines, and the line drawn while connecting. Both themes.
  test('marching ants are the card blue, in both themes', async ({ tb, page }) => {
    await bootBoard(tb, chain);
    await tb.selectCard('B');
    await page.mouse.move(1200, 680);
    await expect.poll(() => on(tb)).toEqual(['l1', 'l2']);
    const colours = () =>
      page.evaluate(() => {
        const css = (sel: string, prop: string) =>
          [...document.querySelectorAll(sel)].map((e) =>
            getComputedStyle(e).getPropertyValue(prop),
          );
        const probe = document.createElement('div');
        probe.style.color = 'var(--accent)';
        document.body.append(probe);
        const accent = getComputedStyle(probe).color;
        probe.remove();
        return {
          accent,
          on: css('#links-front .link-front.on', 'stroke'),
          far: css('#links-front .link-front.far', 'stroke'),
          arrow: css('#tb-arrow-front path', 'fill'),
          ends: css('#links-front .end-front.on, #links-front .end-front.far', 'fill'),
          // The resting line under the ants: tinted blue, its gold arrowheads off.
          under: css('#links-back .link-base.on, #links-back .link-base.far', 'stroke'),
          underArrows: css('#links-back .link-base.on, #links-back .link-base.far', 'marker-end'),
          // A lineage line keeps its own arrowheads (blue ones), when it has any.
          farArrows: [...document.querySelectorAll('#links-front .link-front.far')].map((e) => [
            getComputedStyle(e).getPropertyValue('marker-end'),
            e.getAttribute('marker-end') ? 'url("#tb-arrow-front")' : 'none',
          ]),
        };
      });
    for (const theme of ['light', 'dark']) {
      await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), theme);
      // The resting line's stroke eases over .18 s: wait for it to settle.
      await expect
        .poll(async () => (await colours()).under)
        .toEqual(Array(3).fill('rgb(39, 131, 222)'));
      const c = await colours();
      expect(c.accent).toBe('rgb(39, 131, 222)');
      expect(c.on).toEqual([c.accent, c.accent]);
      expect(c.far).toEqual([c.accent]);
      expect(c.arrow).toEqual([c.accent]);
      expect(c.ends.length).toBeGreaterThan(0);
      expect(new Set(c.ends)).toEqual(new Set([c.accent]));
      expect(c.under).toEqual([c.accent, c.accent, c.accent]);
      expect(c.underArrows).toEqual(['none', 'none', 'none']);
      c.farArrows.forEach(([css, own]) => expect(css).toBe(own));
    }

    // The line drawn from a card's edge dot while connecting.
    await tb.card('A').hover();
    const a = await tb.card('A').locator('.anchor[data-side="bottom"]').boundingBox();
    if (!a) throw new Error('no anchor');
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(400, 360, { steps: 4 });
    const temp = await page.evaluate(() => {
      const css = (sel: string, prop: string) =>
        [...document.querySelectorAll(sel)].map((e) => getComputedStyle(e).getPropertyValue(prop));
      return { line: css('.link-temp', 'stroke'), dot: css('.temp-dot', 'fill') };
    });
    expect(temp.line).toEqual(['rgb(39, 131, 222)']);
    expect(new Set(temp.dot)).toEqual(new Set(['rgb(39, 131, 222)']));
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2 - 40, { steps: 4 });
    await page.mouse.up();
  });

  test('the drawing: curves, arrowheads, labels', async ({ tb, page }) => {
    await bootBoard(
      tb,
      board([
        linkDoc('l1', 'A', 'B', 'forward', { as: 'right', bs: 'top', label: 'Yes' }),
        linkDoc('l2', 'B', 'C', 'both', { as: 'right', bs: 'right' }),
        linkDoc('l3', 'D', 'C', 'none', { as: 'left', bs: 'bottom', label: 'Maybe' }),
        linkDoc('l4', 'E', 'A', 'forward', { as: 'right', bs: 'left' }),
      ]),
    );
    await page.mouse.move(1270, 700);
    await expect(page).toHaveScreenshot('links.png', { maxDiffPixels: 0 });
  });
});

// v1 shares one timer slot (`linkTools._t`) between every link's pointerleave
// and the toolbar's pointerenter/leave, so the toolbar can take over a hover
// without the link losing it. The manual clock makes the 260 ms exact.
test.describe('the hover handoff (shared 260 ms timer)', () => {
  // One synchronous read of the toolbar and the links' highlight. Not a
  // retrying assertion: once the toolbar hides, the browser's synthetic mouse
  // move can hover the link underneath again, which would show it again and
  // hide a cleared hover from a retrying check.
  const snap = (tb: Tether) =>
    tb.page.evaluate(() => {
      const tools = document.querySelector('#link-tools') as HTMLElement;
      const on = (sel: string) =>
        [...document.querySelectorAll(sel)].map((e) => e.classList.contains('on'));
      return {
        shown: tools.classList.contains('show'),
        link: tools.dataset.link ?? null,
        labels: on('#link-labels .link-label'),
        fronts: on('#links-front .link-front'),
      };
    });

  test('moving from a link onto its toolbar keeps the hover and the toolbar', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, board([ab()]), { clock: 'manual' });
    const p = await linkPoint(tb, 'l1');
    await page.mouse.move(p.x, p.y);
    expect(await snap(tb)).toEqual({ shown: true, link: 'l1', labels: [true], fronts: [true] });
    const box = await page.locator('#link-tools').boundingBox();
    if (!box) throw new Error('no toolbar');
    await tb.tick(100); // within 260 ms of leaving the link
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await tb.tick(2000);
    expect(await snap(tb)).toEqual({ shown: true, link: 'l1', labels: [true], fronts: [true] });

    // Leaving the toolbar starts its own 260 ms: not cleared at 250, cleared
    // at 260.
    await page.mouse.move(900, 650);
    await tb.tick(250);
    expect((await snap(tb)).shown).toBe(true);
    await tb.tick(10);
    expect(await snap(tb)).toEqual({ shown: false, link: 'l1', labels: [false], fronts: [false] });
    await tb.waitForSaved();
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('leaving a link for another within 260 ms: the second keeps its hover', async ({
    tb,
    page,
  }) => {
    const l2 = linkDoc('l2', 'A', 'E', 'forward', { as: 'bottom', bs: 'top' });
    await bootBoard(tb, board([ab(), l2]), { clock: 'manual' });
    const on1 = { shown: true, link: 'l1', labels: [true, false], fronts: [true, false] };
    const on2 = { shown: true, link: 'l2', labels: [false, true], fronts: [false, true] };
    const p1 = await linkPoint(tb, 'l1');
    await page.mouse.move(p1.x, p1.y);
    expect(await snap(tb)).toEqual(on1);
    await tb.tick(100);
    const p2 = await linkPoint(tb, 'l2');
    await page.mouse.move(p2.x, p2.y);
    expect(await snap(tb)).toEqual(on2);
    await tb.tick(2000); // link 1's 260 ms has passed: it must not clear link 2
    expect(await snap(tb)).toEqual(on2);
    await page.mouse.move(900, 650);
    await tb.tick(260);
    expect(await snap(tb)).toEqual({
      shown: false,
      link: 'l2',
      labels: [false, false],
      fronts: [false, false],
    });
  });
});

test('Escape during an end-handle drag cancels it and keeps the link selected', async ({
  tb,
  page,
}) => {
  // The drag's capture-phase window listener stops the global Escape handler,
  // which would deselect; a second Escape (no drag) does deselect.
  await bootBoard(tb, board([ab()]));
  await selectLink(tb, 'l1');
  const box = await page.locator('#end-b').boundingBox();
  if (!box) throw new Error('no end handle');
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(C.x + 132, C.y + 10, { steps: 8 });
  await expect(page.locator('body')).toHaveClass(/\bconnecting\b/);
  await expect(tb.card('C')).toHaveClass(/\bdrop-target\b/);
  await page.keyboard.press('Escape');
  await expect(page.locator('body')).not.toHaveClass(/\bconnecting\b/);
  await expect(page.locator('#links-front .link-temp')).toHaveCount(0);
  await expect(tb.card('C')).not.toHaveClass(/\bdrop-target\b/);
  await expect(page.locator('#end-a')).toHaveClass(/\bshow\b/);
  await expect(page.locator('#end-b')).toHaveClass(/\bshow\b/);
  await expect(page.locator('#link-tools')).toHaveClass(/\bshow\b/);
  await expect(page.locator('#link-tools')).toHaveAttribute('data-link', 'l1');
  await page.mouse.up(); // the released drag drops nothing
  await expect(page.locator('#end-b')).toHaveClass(/\bshow\b/);
  await expect(page.locator('#link-tools')).toHaveClass(/\bshow\b/);
  await tb.waitForSaved();
  expect(await tb.fake.writes()).toEqual([]);
  await expect(page.locator('#undo')).toBeDisabled();

  await page.keyboard.press('Escape');
  await expect(page.locator('#end-a')).not.toHaveClass(/\bshow\b/);
  await expect(page.locator('#end-b')).not.toHaveClass(/\bshow\b/);
  await expect(page.locator('#link-tools')).not.toHaveClass(/\bshow\b/);
  expect(await tb.fake.writes()).toEqual([]);
});

// PRESERVED V1 BUG: Delete while a connect drag is in flight removes the card
// being dragged from; dropping on a card then still runs addLink(A, B), which
// pushes a link to the deleted card and only then renders. linkGeom throws on
// the missing card, and from then on every renderLinks throws before it reaches
// renderFrames, so frames stop following their cards.
test('v1 bug: a link to a card deleted mid-drag breaks every later renderLinks, frames included', async ({
  tb,
  page,
  errors,
}) => {
  // rectOf reads `c.x` of the missing card, so both projects throw the
  // engine's own TypeError from the same call chain.
  const MISSING = "Cannot read properties of undefined (reading 'x')";
  const frame = frameDoc('f1', 'Group', 500, 400, 304, 145, ['C']);
  const doc = boardDoc('Links', 1, [A, B, C], { frames: [frame] });
  await bootBoard(tb, doc, { clock: 'manual' });
  const thrown: string[] = [];
  page.on('pageerror', (e) => thrown.push(e.message));
  errors.expect(/Cannot read properties of undefined \(reading 'x'\)/);

  await tb.selectCard('A');
  await tb.card('A').hover();
  const a = await tb.card('A').locator('.anchor[data-side="right"]').boundingBox();
  if (!a) throw new Error('no anchor');
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(B.x + 20, B.y + 52, { steps: 8 });
  await expect(tb.card('B')).toHaveClass(/\bdrop-target\b/);
  await page.keyboard.press('Delete');
  // The deleted card's element lingers for 150 ms (class "leaving"), which
  // keeps the drag's pointer capture alive; the manual clock holds it there
  // until after the drop.
  await expect(tb.card('A')).toHaveClass(/\bleaving\b/);
  expect(thrown).toEqual([]);
  await page.mouse.up();
  await expect.poll(() => thrown.length).toBe(1);
  expect(thrown[0]).toBe(MISSING);
  await expect(page.locator('body')).not.toHaveClass(/\bconnecting\b/);
  await tb.tick(600);
  await tb.waitForSaved();
  // The dangling link is in memory but never saved (the document is cleaned
  // when written); the card is gone, the frame is untouched.
  const gone = boardDoc('Links', 1, [B, C], { frames: [frame] });
  expect((await tb.fake.writes()).length).toBe(1);
  tb.expectDoc((await tb.savedBoards())[BOARD], gone);

  // Now resize C (inside the frame): the frame would grow with it, but
  // renderLinks throws before renderFrames, so it keeps its old box.
  await resizeCard(tb, 'C', 100, 0);
  await tb.tick(600);
  await tb.waitForSaved();
  expect(thrown.length).toBe(2);
  expect(thrown[1]).toBe(MISSING);
  await expect(tb.card('C')).toHaveCSS('width', '364px');
  await expect(frameEl(tb, 'f1')).toHaveCSS('width', '304px');
  // The saved card is 364 wide but the saved frame kept its old 304 x 145 box:
  // renderFrames never ran.
  const grown = cardDoc('C', 3, 520, 420, 'C', { w: 364, h: 105 });
  expect((await tb.fake.writes()).length).toBe(2);
  tb.expectDoc(
    (await tb.savedBoards())[BOARD],
    boardDoc('Links', 1, [B, grown], { frames: [frame] }),
  );
});

// v1 closes the tag popover and the board panel from a capture-phase listener
// on `document`, so a press on an element that stops `pointerdown` still closes
// them (v1-map T18).
test.describe('popups close on presses that stop propagation', () => {
  // C to D lies low on the page, clear of the board panel in the top-left.
  const labelled = () =>
    board([linkDoc('l1', 'C', 'D', 'forward', { as: 'right', bs: 'left', label: 'Yes' })]);

  test('a press on a link label closes the tag popover and selects the link', async ({
    tb,
    page,
  }) => {
    await bootBoard(tb, labelled());
    await addTag(tb, 'A');
    await linkLabel(tb, 'l1').click();
    await expect(page.locator('#tag-pop')).toBeHidden();
    await expect(page.locator('#link-tools')).toHaveClass(/\bshow\b/);
    await expect(page.locator('#link-tools')).toHaveAttribute('data-link', 'l1');
    // The blank tag is cleaned up and nothing is written.
    await expect(tb.card('A').locator('.tags .tag')).toHaveCount(0);
    await tb.waitForSaved();
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('a press on a link label closes the board panel', async ({ tb, page }) => {
    await bootBoard(tb, labelled());
    await tb.openBoardPanel();
    await linkLabel(tb, 'l1').click();
    await expect(tb.boardPanel).toBeHidden();
    await expect(page.locator('#board-btn')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator('#link-tools')).toHaveClass(/\bshow\b/);
    expect(await tb.fake.writes()).toEqual([]);
  });

  test('a press on a link toolbar button closes the board panel', async ({ tb, page }) => {
    await bootBoard(tb, labelled());
    await selectLink(tb, 'l1');
    await tb.openBoardPanel();
    await linkTool(tb, 'label');
    await expect(tb.boardPanel).toBeHidden();
    await expect(page.locator('#link-label-input')).toBeFocused();
    expect(await tb.fake.writes()).toEqual([]);
  });
});

// A quick flick, or a busy machine: the browser reports the release where no
// move was reported before it.
test('a line let go over a card links to it, though no move was seen there (bug 55)', async ({
  tb,
  page,
}) => {
  await bootBoard(
    tb,
    boardDoc('Flick', 1, [cardDoc('f1', 1, 200, 300, 'From'), cardDoc('f2', 2, 800, 200, 'To')]),
  );
  await tb.card('f1').hover();
  const from = await tb.card('f1').locator('.anchor[data-side="right"]').boundingBox();
  const to = await tb.card('f2').boundingBox();
  if (!from || !to) throw new Error('missing boxes');
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  // page.mouse always moves before it releases.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchMouseEvent', {
    type: 'mouseReleased',
    x: to.x + to.width / 2,
    y: to.y + 10,
    button: 'left',
    clickCount: 1,
  });
  await expect(page.locator('#links-back .link-hit')).toHaveCount(1);
  await expect(page.locator('body')).not.toHaveClass(/\bconnecting\b/);
});
