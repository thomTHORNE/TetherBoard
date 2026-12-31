// Image pins: annotate mode, point and box pins, their notes and numbers,
// moving and resizing them, deleting them, finding a pin from its note, and
// connections that start or end at a pin (v1-map §2.5, modules.md §5.8,
// suspected bugs #1 and #11).
//
// Scene: board b1 "Marks" with image card i1 (#1, world (0, 0), 480 wide,
// image 160 x 90) and plain card c2 (#2, world (700, 40)), under a stored view
// (60, 120, k 1). i1's image box is 456 x 256.5 px, so pin fractions are
// exact at the points boxPoint() computes.
import type { Locator } from '@playwright/test';
import { boardDoc, cardDoc, expect, test, type JsonObject, type Tether } from './fixtures';
import {
  assetSeed,
  boxPoint,
  drag,
  expectImageShown,
  note,
  pin,
  pinBadgePoint,
  pinNumbers,
  selectLinkAt,
  toastText,
  viewSeed,
  WIDE_PNG,
} from './helpers/media';

const IMG = { asset: 'asset-1', w: 160, h: 90 };

type Mark = { id: string; n: number; x: number; y: number; note: string; w?: number; h?: number };
/** A pin in clean()'s key order: id, n, x, y, note, [w, h]. */
const mark = (
  id: string,
  n: number,
  x: number,
  y: number,
  noteText = '',
  size?: { w: number; h: number },
): Mark => ({ id, n, x, y, note: noteText, ...(size ? { w: size.w, h: size.h } : {}) });

const i1 = (marks: Mark[], extra: { mseq?: number; title?: string } = {}) =>
  cardDoc('i1', 1, 0, 0, extra.title ?? 'Plan', {
    w: 480,
    image: IMG,
    marks: marks as unknown as JsonObject[],
    ...(extra.mseq !== undefined ? { mseq: extra.mseq } : {}),
  });
const c2 = cardDoc('c2', 2, 700, 40, 'Kitchen');

const board = (
  marks: Mark[],
  rest: { mseq?: number; links?: JsonObject[]; title?: string } = {},
): JsonObject =>
  boardDoc('Marks', 1, [i1(marks, rest), c2], rest.links ? { links: rest.links } : {});

async function bootMarks(
  tb: Tether,
  doc: JsonObject,
  claude: { db?: object } = {},
): Promise<Awaited<ReturnType<Tether['boot']>>> {
  const fake = await tb.boot({
    localStorage: viewSeed('b1', { x: 60, y: 120, k: 1 }),
    claude: {
      ...claude,
      db: { docs: { 'boards/b1': doc } },
      assets: { items: [assetSeed('asset-1', WIDE_PNG)] },
    },
  });
  await expectImageShown(tb, 'i1', 160, 90);
  return fake;
}

/** Turns annotate mode on with the card's Annotate button. */
async function annotate(tb: Tether, id = 'i1'): Promise<void> {
  await tb.card(id).hover();
  await tb.card(id).locator('.annot-btn').click();
  await expect(tb.card(id)).toHaveClass(/\bannotating\b/);
}

const noteText = (tb: Tether, pinId: string) => note(tb, 'i1', pinId).locator('.pn-text');

test.describe('annotate mode', () => {
  test('the Annotate button and M toggle it, Escape leaves it; a double-click on the image does not enter it', async ({
    tb,
    page,
  }) => {
    const fake = await bootMarks(tb, board([]));
    const card = tb.card('i1');
    const btn = card.locator('.annot-btn');
    await expect(btn).toHaveText('Annotate');
    await expect(card.locator('.annot-hint')).toBeHidden();

    // v1-quirk: the first click of a double-click starts a card drag, which
    // captures the pointer on the card, so Chromium targets the dblclick at the
    // card, not the image box: double-clicking the image does nothing.
    await card.locator('.img-box').dblclick();
    await expect(card).not.toHaveClass(/\bannotating\b/);
    await expect(card).toHaveClass(/\bselected\b/);

    await btn.click();
    await expect(card).toHaveClass(/\bannotating\b/);
    await expect(btn).toHaveText('Done');
    await expect(card.locator('.annot-hint')).toBeVisible();
    await expect(card.locator('.annot-hint')).toHaveText('Click: point · Drag: box · Esc: done');
    await btn.click();
    await expect(card).not.toHaveClass(/\bannotating\b/);
    await expect(btn).toHaveText('Annotate');

    await page.keyboard.press('m');
    await expect(card).toHaveClass(/\bannotating\b/);
    await page.keyboard.press('M');
    await expect(card).not.toHaveClass(/\bannotating\b/);
    await page.keyboard.press('m');
    await expect(card).toHaveClass(/\bannotating\b/);
    await page.keyboard.press('Escape');
    await expect(card).not.toHaveClass(/\bannotating\b/);
    await expect(card).toHaveClass(/\bselected\b/); // the first Escape only leaves annotate mode

    // Selecting another card ends annotate mode; M on a plain card does nothing.
    await page.keyboard.press('m');
    await expect(card).toHaveClass(/\bannotating\b/);
    await tb.selectCard('c2');
    await expect(card).not.toHaveClass(/\bannotating\b/);
    await page.keyboard.press('m');
    await expect(tb.card('c2')).not.toHaveClass(/\bannotating\b/);
    await expect(page.locator('#cards .card.annotating')).toHaveCount(0);

    expect(await fake.writes()).toEqual([]);
  });

  test('view-only: no Annotate button, read-only notes, no pins added or deleted', async ({
    tb,
    page,
  }) => {
    const marks = [mark('p1', 1, 0.25, 0.5, 'Door')];
    const fake = await bootMarks(tb, board(marks));
    await fake.failListeners('revoked');
    await tb.expectViewOnly();
    await tb.selectCard('i1');
    await expect(tb.card('i1').locator('.annot-btn')).toBeHidden();
    await page.keyboard.press('m');
    await expect(tb.card('i1')).not.toHaveClass(/\bannotating\b/);
    await expect(noteText(tb, 'p1')).toHaveJSProperty('readOnly', true);
    await expect(note(tb, 'i1', 'p1').locator('.pn-del')).toBeHidden();
    const p = await boxPoint(tb, 'i1', 0.75, 0.25);
    await page.mouse.click(p.x, p.y);
    expect(await pinNumbers(tb, 'i1')).toEqual(['1']);
    expect(await fake.writes()).toEqual([]);
  });
});

test.describe('adding pins', () => {
  test('a click adds a point pin, a drag a box pin; each gets the next number and a note', async ({
    tb,
    page,
  }) => {
    const fake = await bootMarks(tb, board([]));
    await annotate(tb);
    const [p1, p2, p3, p4] = tb.ids;

    const a = await boxPoint(tb, 'i1', 0.25, 0.5);
    await page.mouse.click(a.x, a.y);
    await expect(noteText(tb, p1!)).toBeFocused();
    await page.keyboard.type('Door');
    await page.keyboard.press('Enter'); // Enter leaves the note
    await expect(noteText(tb, p1!)).not.toBeFocused();
    await expect(tb.card('i1')).toHaveClass(/\bannotating\b/);

    await drag(tb, await boxPoint(tb, 'i1', 0.5, 0.25), await boxPoint(tb, 'i1', 0.75, 0.75));
    await expect(noteText(tb, p2!)).toBeFocused();
    await page.keyboard.type('Window');
    await page.keyboard.press('Enter');

    // Dragged up and left: the box is normalised.
    await drag(tb, await boxPoint(tb, 'i1', 0.9, 0.9), await boxPoint(tb, 'i1', 0.8, 0.7));
    await expect(noteText(tb, p3!)).toBeFocused();
    await page.keyboard.press('Enter');

    // A move under 4 px is still a click: a point pin.
    const t = await boxPoint(tb, 'i1', 0.1, 0.1);
    await drag(tb, t, { x: t.x + 2, y: t.y + 2 }, 2);
    await expect(noteText(tb, p4!)).toBeFocused();
    await page.keyboard.press('Enter');

    const marks = [
      mark(p1!, 1, 0.25, 0.5, 'Door'),
      mark(p2!, 2, 0.5, 0.25, 'Window', { w: 0.25, h: 0.5 }),
      mark(p3!, 3, 0.8, 0.7, '', { w: 0.1, h: 0.2 }),
      mark(p4!, 4, 0.1, 0.1),
    ];
    await tb.expectSaved('b1', board(marks));

    expect(await pinNumbers(tb, 'i1')).toEqual(['1', '2', '3', '4']);
    await expect(pin(tb, 'i1', p1!)).toHaveClass('pin pt');
    await expect(pin(tb, 'i1', p1!)).toHaveAttribute('style', 'left: 25%; top: 50%;');
    await expect(pin(tb, 'i1', p2!)).toHaveClass('pin box');
    await expect(pin(tb, 'i1', p2!)).toHaveAttribute(
      'style',
      'left: 50%; top: 25%; width: 25%; height: 50%;',
    );
    await expect(tb.card('i1').locator('.pin-notes .pn .pn-n')).toHaveText(['1', '2', '3', '4']);
    expect(
      await tb
        .card('i1')
        .locator('.pin-notes .pn-text')
        .evaluateAll((els) => els.map((e) => (e as HTMLTextAreaElement).value)),
    ).toEqual(['Door', 'Window', '', '']);
    await expect(tb.card('i1')).toHaveClass(/\bmany-notes\b/);

    // Reload: the pins and notes are still there.
    await tb.waitForSaved();
    await tb.reload();
    await expectImageShown(tb, 'i1', 160, 90);
    expect(await pinNumbers(tb, 'i1')).toEqual(['1', '2', '3', '4']);
    await expect(noteText(tb, p2!)).toHaveValue('Window');
    tb.expectDoc(await fake.serverDoc('boards/b1'), board(marks));
  });

  // The pointer-up handler rounds x, y, w and h to 1e-4. Fractions are taken
  // at non-round points, so the saved literals below are what v1 writes.
  test('a point pin and a box pin are saved rounded to four decimals', async ({ tb, page }) => {
    await bootMarks(tb, board([]));
    await annotate(tb);
    const [p1, p2] = tb.ids;

    const a = await boxPoint(tb, 'i1', 0.00231, 0.00417);
    await page.mouse.click(a.x, a.y);
    await expect(noteText(tb, p1!)).toBeFocused();
    await page.keyboard.press('Enter');

    await drag(
      tb,
      await boxPoint(tb, 'i1', 0.30517, 0.40731),
      await boxPoint(tb, 'i1', 0.50871, 0.70163),
    );
    await expect(noteText(tb, p2!)).toBeFocused();
    await page.keyboard.press('Enter');

    await tb.expectSaved(
      'b1',
      board([
        mark(p1!, 1, 0.0023, 0.0042),
        mark(p2!, 2, 0.3052, 0.4073, '', { w: 0.2035, h: 0.2943 }),
      ]),
    );
  });

  test('numbers are never reused: after deleting #2 the next pin is #4; Delete removes the selected pin', async ({
    tb,
    page,
  }) => {
    const marks = [mark('p1', 1, 0.1, 0.1), mark('p2', 2, 0.2, 0.2), mark('p3', 3, 0.3, 0.3)];
    await bootMarks(tb, board(marks));
    await annotate(tb);
    await note(tb, 'i1', 'p2').hover();
    await note(tb, 'i1', 'p2').locator('.pn-del').click();
    await tb.expectSaved('b1', board([marks[0]!, marks[2]!], { mseq: 3 }));
    expect(await pinNumbers(tb, 'i1')).toEqual(['1', '3']);

    const a = await boxPoint(tb, 'i1', 0.6, 0.6);
    await page.mouse.click(a.x, a.y);
    const p4 = tb.ids[0]!;
    await expect(noteText(tb, p4)).toBeFocused();
    await page.keyboard.press('Enter');
    await tb.expectSaved('b1', board([marks[0]!, marks[2]!, mark(p4, 4, 0.6, 0.6)]));
    expect(await pinNumbers(tb, 'i1')).toEqual(['1', '3', '4']);

    // The new pin is selected; Delete removes it (mseq keeps 4).
    await expect(pin(tb, 'i1', p4)).toHaveClass(/\bsel\b/);
    await page.keyboard.press('Delete');
    await tb.expectSaved('b1', board([marks[0]!, marks[2]!], { mseq: 4 }));

    // Pressing a pin selects it; Backspace removes it.
    const b = await pinBadgePoint(tb, 'i1', 'p1');
    await page.mouse.click(b.x, b.y);
    await expect(pin(tb, 'i1', 'p1')).toHaveClass(/\bsel\b/);
    await page.keyboard.press('Backspace');
    await tb.expectSaved('b1', board([marks[2]!], { mseq: 4 }));
    await expect(tb.card('i1').locator('.pin-notes .pn')).toHaveCount(1);

    // #4 was the highest and is gone; the next pin is still #5 (from mseq).
    const c = await boxPoint(tb, 'i1', 0.7, 0.2);
    await page.mouse.click(c.x, c.y);
    const p5 = tb.ids[1]!;
    await expect(noteText(tb, p5)).toBeFocused();
    await tb.expectSaved('b1', board([marks[2]!, mark(p5, 5, 0.7, 0.2)]));
    expect(await pinNumbers(tb, 'i1')).toEqual(['3', '5']);
  });

  test('a note is saved as typed, up to 500 characters', async ({ tb }) => {
    await bootMarks(tb, board([mark('p1', 1, 0.25, 0.5)]));
    await noteText(tb, 'p1').fill('x'.repeat(600));
    await tb.expectSaved('b1', board([mark('p1', 1, 0.25, 0.5, 'x'.repeat(500))]));
    await expect(noteText(tb, 'p1')).toHaveValue('x'.repeat(600)); // the field keeps it all
  });
});

test.describe('annotate and stacking', () => {
  // Shift+click selects a lone card without raising it (pressing it would),
  // so M is the only thing that can bring the image card above c2.
  test('starting annotate mode raises the card above one that was raised later', async ({
    tb,
    page,
  }) => {
    const over = cardDoc('c2', 2, 300, 40, 'Kitchen');
    const fake = await tb.boot({
      localStorage: viewSeed('b1', { x: 60, y: 120, k: 1 }),
      claude: {
        db: { docs: { 'boards/b1': boardDoc('Marks', 1, [i1([]), over]) } },
        assets: { items: [assetSeed('asset-1', WIDE_PNG)] },
      },
    });
    await expectImageShown(tb, 'i1', 160, 90);
    const z = (id: string) =>
      tb
        .card(id)
        .evaluate((el) => Number.parseInt(getComputedStyle(el).zIndex, 10) || 0 /* auto */);

    await tb.selectCard('c2'); // pressing c2 raises it
    await page.mouse.click(1200, 650); // empty canvas: nothing selected
    await expect(page.locator('#cards .card.selected')).toHaveCount(0);
    await page.keyboard.down('Shift');
    await tb.selectCard('i1');
    await page.keyboard.up('Shift');
    await expect(tb.card('i1')).toHaveClass(/\bselected\b/);
    expect(await z('i1')).toBeLessThan(await z('c2'));

    await page.keyboard.press('m');
    await expect(tb.card('i1')).toHaveClass(/\bannotating\b/);
    expect(await z('i1')).toBeGreaterThan(await z('c2'));
    expect(await fake.writes()).toEqual([]);
  });

  // setReadOnly ends annotate mode, which re-renders the card; the notes'
  // signature includes the read-only flag, so v1 rebuilds the note rows (new
  // textareas, focus lost) instead of keeping the focused one.
  test('losing write permission while annotating rebuilds the note fields', async ({ tb }) => {
    const marks = [mark('p1', 1, 0.25, 0.5, 'Door')];
    const fake = await bootMarks(tb, board(marks));
    await annotate(tb);
    await noteText(tb, 'p1').evaluate((el) => {
      (el as HTMLTextAreaElement & { tag?: string }).tag = 'first';
    });
    await fake.failNext({ op: 'db.set', code: 'revoked' });
    await noteText(tb, 'p1').fill('Door!');
    await tb.expectViewOnly();
    await expect(tb.card('i1')).not.toHaveClass(/\bannotating\b/);
    expect(
      await noteText(tb, 'p1').evaluate((el) => ({
        tag: (el as HTMLTextAreaElement & { tag?: string }).tag ?? null,
        readOnly: (el as HTMLTextAreaElement).readOnly,
        focused: document.activeElement === el,
        value: (el as HTMLTextAreaElement).value,
      })),
    ).toEqual({ tag: null, readOnly: true, focused: false, value: 'Door!' });
    tb.expectDoc(await fake.serverDoc('boards/b1'), board(marks));
  });
});

test.describe('moving and resizing pins', () => {
  test('drag a pin to move it, its corner to resize it; both stay inside the image', async ({
    tb,
    page,
  }) => {
    const marks = [mark('p1', 1, 0.25, 0.5), mark('p2', 2, 0.5, 0.25, '', { w: 0.25, h: 0.5 })];
    await bootMarks(tb, board(marks));
    await annotate(tb);
    const step = { x: 45.6, y: 25.65 }; // a tenth of the box

    const a = await pinBadgePoint(tb, 'i1', 'p1');
    await drag(tb, a, { x: a.x + step.x, y: a.y + step.y });
    await expect(pin(tb, 'i1', 'p1')).toHaveAttribute('style', 'left: 35%; top: 60%;');

    const rs = await pin(tb, 'i1', 'p2').locator('.pin-rs').boundingBox();
    if (!rs) throw new Error('no resize corner');
    const r = { x: rs.x + rs.width / 2, y: rs.y + rs.height / 2 };
    await drag(tb, r, { x: r.x + step.x, y: r.y + step.y });
    await expect(pin(tb, 'i1', 'p2')).toHaveAttribute(
      'style',
      'left: 50%; top: 25%; width: 35%; height: 60%;',
    );
    await tb.expectSaved(
      'b1',
      board([mark('p1', 1, 0.35, 0.6), mark('p2', 2, 0.5, 0.25, '', { w: 0.35, h: 0.6 })]),
    );

    // Moved far past the bottom-right corner: clamped so the box stays inside.
    const b = await pinBadgePoint(tb, 'i1', 'p2');
    await drag(tb, b, { x: b.x + 400, y: b.y + 300 });
    // Resized far past the corner: clamped to the image edge.
    await page.keyboard.press('Escape');
    await annotate(tb);
    const a2 = await pinBadgePoint(tb, 'i1', 'p1');
    await drag(tb, a2, { x: a2.x - 400, y: a2.y - 400 });
    await tb.expectSaved(
      'b1',
      board([mark('p1', 1, 0, 0), mark('p2', 2, 0.65, 0.4, '', { w: 0.35, h: 0.6 })]),
    );
    await expect(pin(tb, 'i1', 'p2')).toHaveAttribute(
      'style',
      'left: 65%; top: 40%; width: 35%; height: 60%;',
    );
  });

  // bugs.md bug 11: clean() applies the 0.01 minimum after clamping the
  // size to 1 - x, so a box pin at x 0.995 is 0.01 wide and ends past the
  // image's right edge.
  test('a box pin at the right edge keeps a 1% width that runs past the image (bug 11)', async ({
    tb,
  }) => {
    const raw = mark('p1', 1, 0.995, 0.5, 'Edge', { w: 0.3, h: 0.3 });
    await bootMarks(tb, board([raw]));
    await expect(pin(tb, 'i1', 'p1')).toHaveAttribute(
      'style',
      'left: 99.5%; top: 50%; width: 1%; height: 30%;',
    );
    const box = await tb.card('i1').locator('.img-box').boundingBox();
    const p = await pin(tb, 'i1', 'p1').boundingBox();
    if (!box || !p) throw new Error('missing boxes');
    expect(p.x + p.width).toBeGreaterThan(box.x + box.width);
    await tb.typeTitle('i1', '!');
    await tb.expectSaved(
      'b1',
      board([mark('p1', 1, 0.995, 0.5, 'Edge', { w: 0.01, h: 0.3 })], { title: 'Plan!' }),
    );
  });
});

test.describe('notes', () => {
  const four = [
    mark('p1', 1, 0.1, 0.1, 'One'),
    mark('p2', 2, 0.2, 0.2, 'Two'),
    mark('p3', 3, 0.3, 0.3, 'Three'),
    mark('p4', 4, 0.4, 0.4, 'Four'),
  ];

  test('more than three notes fold behind "Show all N notes"; a new pin unfolds them', async ({
    tb,
    page,
  }) => {
    const fake = await bootMarks(tb, board(four));
    const card = tb.card('i1');
    const more = card.locator('.notes-more');
    await expect(card).toHaveClass(/\bmany-notes\b/);
    await expect(note(tb, 'i1', 'p3')).toBeVisible();
    await expect(note(tb, 'i1', 'p4')).toHaveClass('pn extra');
    await expect(note(tb, 'i1', 'p4')).toBeHidden();
    await expect(more).toBeVisible();
    await expect(more).toHaveText('Show all 4 notes');
    await more.click();
    await expect(card).toHaveClass(/\bnotes-open\b/);
    await expect(note(tb, 'i1', 'p4')).toBeVisible();
    await expect(more).toHaveText('Show fewer notes');
    await more.click();
    await expect(note(tb, 'i1', 'p4')).toBeHidden();
    await expect(more).toHaveText('Show all 4 notes');
    expect(await fake.writes()).toEqual([]);

    // The new fifth pin's note is folded away, so v1 unfolds the list to focus it.
    await annotate(tb);
    const a = await boxPoint(tb, 'i1', 0.8, 0.2);
    await page.mouse.click(a.x, a.y);
    const p5 = tb.ids[0]!;
    await expect(noteText(tb, p5)).toBeFocused();
    await expect(card).toHaveClass(/\bnotes-open\b/);
    await expect(more).toHaveText('Show fewer notes');
    await tb.expectSaved('b1', board([...four, mark(p5, 5, 0.8, 0.2)]));
  });

  test('a long note and a long title show whole on a narrow card (bug 69)', async ({ tb }) => {
    const long =
      'The primary button sits too low on small phones; move it above the fold and keep at least 24 px between it and the footer, so that thumbs reach it without covering the total.';
    const doc = board([mark('p1', 1, 0.1, 0.1, long), mark('p2', 2, 0.2, 0.2, 'Short')]);
    const [c] = doc.cards as { w?: number; title: string }[];
    c.w = 200;
    c.title = 'A title long enough to need several lines on a card as narrow as this one is';
    await bootMarks(tb, doc);
    const cut = (l: Locator) => l.evaluate((t) => t.scrollHeight - t.clientHeight);
    expect(await cut(noteText(tb, 'p1'))).toBe(0);
    expect(await cut(tb.title('i1'))).toBe(0);
  });

  test('from a note to its pin: hovering highlights both, the number copies "#card.pin", #1.2 goes to the pin', async ({
    tb,
    page,
  }) => {
    const fake = await bootMarks(tb, board(four.slice(0, 2)));
    await note(tb, 'i1', 'p2').hover();
    await expect(pin(tb, 'i1', 'p2')).toHaveClass(/\bhot\b/);
    await expect(note(tb, 'i1', 'p2')).toHaveClass(/\bhot\b/);
    await expect(pin(tb, 'i1', 'p1')).not.toHaveClass(/\bhot\b/);
    await page.mouse.move(1200, 650);
    await expect(pin(tb, 'i1', 'p2')).not.toHaveClass(/\bhot\b/);

    await note(tb, 'i1', 'p2').locator('.pn-n').click();
    await expect(toastText(tb)).toHaveText('Copied #1.2');

    // The filter box takes "#card.pin": it selects the card and flashes the pin.
    await tb.selectCard('c2');
    await page.locator('#filter-input').fill('#1.2');
    await page.locator('#filter-input').press('Enter');
    await expect(page.locator('#filter-input')).toHaveValue('');
    await expect(tb.card('i1')).toHaveClass(/\bselected\b/);
    await expect(pin(tb, 'i1', 'p2')).toHaveClass(/\bflash\b/);
    await expect(pin(tb, 'i1', 'p1')).not.toHaveClass(/\bflash\b/);
    await expect(pin(tb, 'i1', 'p2')).not.toHaveClass(/\bflash\b/, { timeout: 3_000 });
    expect(await fake.writes()).toEqual([]);
  });
});

test.describe('hover', () => {
  // Hovering a note lights its pin and, through hoverPin, only the links
  // that end at that pin. Moving to the card's title clears the hot pin, and
  // the card's own hover then lights every link of the card again.
  test('moving from a note to the card title clears the hot pin and relights the card links', async ({
    tb,
  }) => {
    const two = [mark('p1', 1, 0.25, 0.5), mark('p2', 2, 0.5, 0.25, '', { w: 0.25, h: 0.5 })];
    await bootMarks(
      tb,
      board(two, {
        links: [
          { id: 'l1', a: 'i1', b: 'c2', dir: 'forward', as: 'right', bs: 'left', am: 'p1' },
          { id: 'l2', a: 'c2', b: 'i1', dir: 'forward', as: 'top', bs: 'top', bm: 'p2' },
        ],
      }),
    );
    const lit = (n: number) =>
      tb.page
        .locator('#links-front .link-front')
        .nth(n)
        .evaluate((el) => el.classList.contains('on'));
    const hot = () => tb.card('i1').locator('.hot').count();

    await note(tb, 'i1', 'p1').hover();
    expect(await hot()).toBe(2);
    expect(await note(tb, 'i1', 'p1').evaluate((el) => el.classList.contains('hot'))).toBe(true);
    expect(await pin(tb, 'i1', 'p1').evaluate((el) => el.classList.contains('hot'))).toBe(true);
    expect([await lit(0), await lit(1)]).toEqual([true, false]);

    await tb.card('i1').locator('.title').hover();
    expect(await hot()).toBe(0);
    expect([await lit(0), await lit(1)]).toEqual([true, true]);
  });
});

test.describe('connections at pins', () => {
  const two = [mark('p1', 1, 0.25, 0.5), mark('p2', 2, 0.5, 0.25, '', { w: 0.25, h: 0.5 })];

  test('dragging from a pin connects from it (am); dropping on a pin connects to it (bm)', async ({
    tb,
  }) => {
    await bootMarks(tb, board(two));
    const target = await tb.card('c2').boundingBox();
    if (!target) throw new Error('no c2');
    await drag(tb, await pinBadgePoint(tb, 'i1', 'p1'), {
      x: target.x + target.width / 2,
      y: target.y + target.height / 2,
    });
    const l1 = tb.ids[0]!;
    await tb.expectSaved(
      'b1',
      board(two, {
        links: [{ id: l1, a: 'i1', b: 'c2', dir: 'forward', as: 'right', bs: 'top', am: 'p1' }],
      }),
    );

    // From c2's left dot onto i1's box pin #2.
    await tb.card('c2').hover();
    const dot = await tb.card('c2').locator('.anchor[data-side="left"]').boundingBox();
    if (!dot) throw new Error('no anchor');
    await drag(
      tb,
      { x: dot.x + dot.width / 2, y: dot.y + dot.height / 2 },
      await pinBadgePoint(tb, 'i1', 'p2'),
    );
    const l2 = tb.ids[1]!;
    await tb.expectSaved(
      'b1',
      board(two, {
        links: [
          { id: l1, a: 'i1', b: 'c2', dir: 'forward', as: 'right', bs: 'top', am: 'p1' },
          { id: l2, a: 'c2', b: 'i1', dir: 'forward', as: 'left', bs: 'top', bm: 'p2' },
        ],
      }),
    );
    await expect(tb.page.locator('#links-back .link-hit')).toHaveCount(2);
    await tb.waitForSaved();
    await tb.page.mouse.move(1200, 650);
    await expect(tb.page.locator('#viewport')).toHaveScreenshot('pin-links.png', {
      maxDiffPixels: 0,
    });
  });

  const pinned = { id: 'l1', a: 'i1', b: 'c2', dir: 'forward', as: 'right', bs: 'left', am: 'p1' };

  test('deleting a pin keeps its connection, now from the card', async ({ tb }) => {
    await bootMarks(tb, board(two, { links: [pinned] }));
    await annotate(tb);
    await note(tb, 'i1', 'p1').hover();
    await note(tb, 'i1', 'p1').locator('.pn-del').click();
    await tb.expectSaved(
      'b1',
      board([two[1]!], {
        mseq: 2,
        links: [{ id: 'l1', a: 'i1', b: 'c2', dir: 'forward', as: 'right', bs: 'left' }],
      }),
    );
    await expect(tb.page.locator('#links-back .link-hit')).toHaveCount(1);

    // The pin end is gone in the page too: a new card-to-card connection
    // between the same cards is a duplicate and is not added.
    await tb.page.keyboard.press('Escape');
    await expect(tb.card('i1')).not.toHaveClass(/\bannotating\b/);
    await tb.card('i1').hover();
    const dot = await tb.card('i1').locator('.anchor[data-side="right"]').boundingBox();
    const t = await tb.card('c2').boundingBox();
    if (!dot || !t) throw new Error('missing boxes');
    await drag(
      tb,
      { x: dot.x + dot.width / 2, y: dot.y + dot.height / 2 },
      { x: t.x + t.width / 2, y: t.y + t.height / 2 },
    );
    await tb.typeTitle('i1', '!');
    await tb.expectSaved(
      'b1',
      board([two[1]!], {
        mseq: 2,
        title: 'Plan!',
        links: [{ id: 'l1', a: 'i1', b: 'c2', dir: 'forward', as: 'right', bs: 'left' }],
      }),
    );
    await expect(tb.page.locator('#links-back .link-hit')).toHaveCount(1);
  });

  // bugs.md bug 1: Reverse swaps a/b and as/bs but not am/bm, so `am`
  // now names a pin on the wrong card and clean() drops it: the pin end is
  // lost.
  test('reversing a pin connection drops the pin end (bug 1)', async ({ tb, page }) => {
    await bootMarks(tb, board(two, { links: [pinned] }));
    await selectLinkAt(tb, 'l1', 0.8); // its middle is over card i1
    await page.locator('#link-tools button[data-act="reverse"]').click();
    await tb.expectSaved(
      'b1',
      board(two, {
        links: [{ id: 'l1', a: 'c2', b: 'i1', dir: 'forward', as: 'left', bs: 'right' }],
      }),
    );
  });
});

test('screenshot: an image card with a point pin, a box pin and their notes', async ({ tb }) => {
  await bootMarks(
    tb,
    board([
      mark('p1', 1, 0.25, 0.5, 'Door'),
      mark('p2', 2, 0.5, 0.25, 'Window over the sink', { w: 0.3, h: 0.5 }),
    ]),
  );
  await tb.page.mouse.move(1200, 650);
  await expect(tb.card('i1')).toHaveScreenshot('image-card-pins.png', { maxDiffPixels: 0 });
});
