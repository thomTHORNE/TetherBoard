// Markdown in card descriptions: the formatted view, click-to-edit, the
// formatting shortcuts, list continuation, clickable checklists, links, and
// that a description never becomes markup. The parser itself is unit-tested
// (tests/unit/markdown).
import { boardDoc, cardDoc, expect, test, type Tether } from './fixtures';
import { BOARD, bootBoard } from './helpers/editing';

const card = (desc: string, id = 'A') => cardDoc(id, 1, 80, 150, 'Card', { desc });
const board = (...cards: ReturnType<typeof cardDoc>[]) => boardDoc('Markdown', 1, cards);

const view = (tb: Tether, id = 'A') => tb.card(id).locator('.desc-view');
const field = (tb: Tether, id = 'A') => tb.card(id).locator('textarea.desc');

/** Opens the description for editing, places the caret at its end, and returns the field. */
async function edit(tb: Tether, id = 'A') {
  await view(tb, id).click({ position: { x: 30, y: 5 } });
  await expect(field(tb, id)).toBeFocused();
  await tb.page.keyboard.press('ControlOrMeta+End');
  return field(tb, id);
}

test('a description shows formatted; the textarea is hidden until it is edited', async ({ tb }) => {
  await bootBoard(tb, board(card('Ship **beta** to *pilots*, run `npm test`.\n~~old~~ new')));
  const v = view(tb);
  await expect(v).toBeVisible();
  await expect(field(tb)).toBeHidden();
  await expect(v.locator('strong')).toHaveText('beta');
  await expect(v.locator('em')).toHaveText('pilots');
  await expect(v.locator('code')).toHaveText('npm test');
  await expect(v.locator('s')).toHaveText('old');
  // A single newline stays a line break.
  await expect(v.locator('p br')).toHaveCount(1);
});

test('an empty description keeps the plain textarea and its placeholder', async ({ tb }) => {
  await bootBoard(tb, board(card('')));
  await expect(field(tb)).toBeVisible();
  await expect(field(tb)).toHaveAttribute('placeholder', 'Add a description');
  await expect(view(tb)).toBeHidden();
});

test('markup in a description stays text; plain text written before markdown is unchanged', async ({
  tb,
}) => {
  const d =
    'Use <b>plain</b> <script>window.hit=1</script><img src=x onerror="window.hit=2">\n2*3*4 and snake_case_name';
  await bootBoard(tb, board(card(d)));
  const v = view(tb);
  await expect(v).toContainText('Use <b>plain</b> <script>window.hit=1</script>');
  await expect(v).toContainText('2*3*4 and snake_case_name');
  await expect(v.locator('b, script, img, em, strong')).toHaveCount(0);
  expect(await tb.page.evaluate(() => (window as unknown as { hit?: number }).hit)).toBeUndefined();
});

test('links open outside, only for http(s) addresses', async ({ tb }) => {
  await bootBoard(
    tb,
    board(
      card(
        '[the plan](https://example.com/plan) and https://example.org. [x](javascript:alert(1))',
      ),
    ),
  );
  const links = view(tb).locator('a');
  await expect(links).toHaveCount(2);
  await expect(links.nth(0)).toHaveAttribute('href', 'https://example.com/plan');
  await expect(links.nth(0)).toHaveText('the plan');
  await expect(links.nth(0)).toHaveAttribute('target', '_blank');
  await expect(links.nth(0)).toHaveAttribute('rel', 'noopener noreferrer');
  await expect(links.nth(1)).toHaveAttribute('href', 'https://example.org');
  await expect(view(tb)).toContainText('[x](javascript:alert(1))');
});

test('clicking the view edits the raw text; leaving shows it formatted again', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board(card('Hello **world**')));
  const f = await edit(tb);
  await expect(f).toHaveValue('Hello **world**');
  await expect(view(tb)).toBeHidden();
  await page.keyboard.type(' and *more*');
  await tb.leaveField();
  await expect(field(tb)).toBeHidden();
  await expect(view(tb).locator('em')).toHaveText('more');
  await tb.expectSaved(BOARD, board(card('Hello **world** and *more*')));
});

test('Enter in the title goes on to the description, ready to edit', async ({ tb, page }) => {
  await bootBoard(tb, board(card('Body')));
  await tb.title('A').click();
  await page.keyboard.press('Enter');
  await expect(field(tb)).toBeFocused();
});

test('Ctrl/Cmd+B, I, E and K format the selection, and are saved', async ({ tb, page }) => {
  await bootBoard(tb, board(card('word')));
  await edit(tb);
  await page.keyboard.press('Shift+Home');
  await page.keyboard.press('ControlOrMeta+b');
  await expect(field(tb)).toHaveValue('**word**');
  await page.keyboard.press('ControlOrMeta+b');
  await expect(field(tb)).toHaveValue('word');
  await page.keyboard.press('ControlOrMeta+i');
  await expect(field(tb)).toHaveValue('*word*');
  await page.keyboard.press('End');
  await page.keyboard.type(' ');
  await page.keyboard.press('ControlOrMeta+e');
  await page.keyboard.type('x');
  await expect(field(tb)).toHaveValue('*word* `x`');
  await page.keyboard.press('End');
  await page.keyboard.press('ControlOrMeta+k');
  await page.keyboard.type('https://a.io');
  await expect(field(tb)).toHaveValue('*word* `x`[link](https://a.io)');
  await tb.leaveField();
  await tb.expectSaved(BOARD, board(card('*word* `x`[link](https://a.io)')));
  await expect(view(tb).locator('a')).toHaveAttribute('href', 'https://a.io');
});

test('Enter continues a list, numbers count on, a checklist adds an open box, an empty item ends it', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board(card('- a')));
  await edit(tb);
  await page.keyboard.press('Enter');
  await page.keyboard.type('b');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('1. one');
  await page.keyboard.press('Enter');
  await page.keyboard.type('two');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- [x] done');
  await page.keyboard.press('Enter');
  await page.keyboard.type('next');
  await expect(field(tb)).toHaveValue('- a\n- b\n1. one\n2. two\n- [x] done\n- [ ] next');
  // Shift+Enter is a plain line break.
  await page.keyboard.press('Shift+Enter');
  await expect(field(tb)).toHaveValue('- a\n- b\n1. one\n2. two\n- [x] done\n- [ ] next\n');
});

test('a checklist box ticks from the formatted view; it is saved and undoable', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board(card('Steps\n- [ ] draft\n- [x] review')));
  const boxes = view(tb).locator('.md-task');
  await expect(boxes).toHaveCount(2);
  await expect(boxes.nth(0)).toHaveAttribute('aria-checked', 'false');
  await boxes.nth(0).click();
  await expect(boxes.nth(0)).toHaveAttribute('aria-checked', 'true');
  // Ticking is not editing: the formatted view stays.
  await expect(field(tb)).toBeHidden();
  await tb.expectSaved(BOARD, board(card('Steps\n- [x] draft\n- [x] review')));
  await page.mouse.click(1200, 650);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(boxes.nth(0)).toHaveAttribute('aria-checked', 'false');
  await tb.expectSaved(BOARD, board(card('Steps\n- [ ] draft\n- [x] review')));
});

test('a long description clamps to three lines behind Show more', async ({ tb }) => {
  await bootBoard(tb, board(card('one\ntwo\nthree\nfour\nfive')));
  await expect(tb.card('A')).toHaveClass(/\bclamped\b/);
  const more = tb.card('A').locator('.desc-more');
  await expect(more).toBeVisible();
  const short = (await view(tb).boundingBox())!.height;
  await more.click();
  await expect(more).toHaveText('Show less');
  expect((await view(tb).boundingBox())!.height).toBeGreaterThan(short + 20);
});

test('view-only: the view does not open for editing and boxes cannot be ticked', async ({ tb }) => {
  await bootBoard(tb, board(card('- [ ] todo')));
  await tb.fake.failListeners('revoked');
  await tb.expectViewOnly();
  await view(tb).click();
  await expect(field(tb)).toBeHidden();
  await expect(view(tb).locator('.md-task')).toBeDisabled();
});

test('a remote change to a description redraws it', async ({ tb }) => {
  await bootBoard(tb, board(card('before')));
  await tb.fake.remoteSet('boards/' + BOARD, board(card('**after**')));
  await expect(view(tb).locator('strong')).toHaveText('after');
});

test('headings draw as compact card headings; #3 and #tag stay text', async ({ tb }) => {
  await bootBoard(tb, board(card('# Goals\n## Next\n### Small\n#3 and #tag')));
  const v = view(tb);
  await expect(v.locator('.md-h1')).toHaveText('Goals');
  await expect(v.locator('.md-h2')).toHaveText('Next');
  await expect(v.locator('.md-h3')).toHaveText('Small');
  // Card headings stay out of the page outline's top levels.
  await expect(v.locator('h1, h2, h3')).toHaveCount(0);
  await expect(v.locator('p')).toHaveText('#3 and #tag');
});

test('a pipe table draws with its header, alignment and formatted cells', async ({ tb }) => {
  await bootBoard(tb, board(card('| Who | Due |\n|:---|---:|\n| **Ana** | Fri |\n| Bo | Mon |')));
  const t = view(tb).locator('table');
  await expect(t.locator('th')).toHaveText(['Who', 'Due']);
  await expect(t.locator('tbody tr')).toHaveCount(2);
  await expect(t.locator('tbody td').first().locator('strong')).toHaveText('Ana');
  await expect(t.locator('th').nth(1)).toHaveCSS('text-align', 'right');
  // It fits the card: no wider than the view.
  const [tw, vw] = await Promise.all([
    t.evaluate((e) => e.scrollWidth),
    view(tb).evaluate((e) => e.clientWidth),
  ]);
  expect(tw).toBeLessThanOrEqual(vw);
});

test('nested lists draw nested, and a nested checklist box ticks its own line', async ({ tb }) => {
  const d = '1. Prepare\n   - [ ] draft\n   - [ ] email\n2. Release';
  await bootBoard(tb, board(card(d)));
  const v = view(tb);
  await expect(v.locator('ol > li')).toHaveCount(2);
  await expect(v.locator('ol > li').first().locator('ul .md-task')).toHaveCount(2);
  await v.locator('.md-task').nth(1).click();
  await tb.expectSaved(
    BOARD,
    board(card('1. Prepare\n   - [ ] draft\n   - [x] email\n2. Release')),
  );
});

test('Tab nests a list item and Shift+Tab takes it back out', async ({ tb, page }) => {
  await bootBoard(tb, board(card('- a\n- b')));
  await edit(tb);
  await page.keyboard.press('Tab');
  await expect(field(tb)).toHaveValue('- a\n  - b');
  await expect(field(tb)).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.type('c');
  await expect(field(tb)).toHaveValue('- a\n  - b\n  - c');
  await page.keyboard.press('Shift+Tab');
  await expect(field(tb)).toHaveValue('- a\n  - b\n- c');
  await tb.leaveField();
  await tb.expectSaved(BOARD, board(card('- a\n  - b\n- c')));
  await expect(view(tb).locator('ul ul li')).toHaveText('b');
});

test('on a line that is not a list item, Tab leaves the description as it always did', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board(card('plain')));
  await edit(tb);
  await page.keyboard.press('Tab');
  await expect(field(tb)).not.toBeFocused();
  await expect(field(tb)).toHaveValue('plain');
});

// Three columns, so that it is wider than the card in any font.
const LONG = 'the case for the work '.repeat(6);
const WIDE = `| Name | What it is | Why |\n|---|---|---|\n| Foundation | ${LONG} | ${LONG} |`;
const CODE = '```\nroot/\n├── a.md      ← ' + 'first '.repeat(12) + '\n└── **b**.md\n```';

/** How far an element's content reaches past its box, sideways. */
const over = (tb: Tether, sel: string) =>
  view(tb)
    .locator(sel)
    .evaluate((e) => e.scrollWidth - e.clientWidth);

test('a code block keeps its spacing and marks, and scrolls inside the card', async ({ tb }) => {
  await bootBoard(tb, board(card(CODE)));
  const pre = view(tb).locator('pre');
  await expect(pre).toHaveText(CODE.split('\n').slice(1, -1).join('\n'), { useInnerText: true });
  await expect(pre.locator('*')).toHaveCount(0);
  await expect(pre).toHaveCSS('white-space', 'pre');
  expect(await over(tb, 'pre')).toBeGreaterThan(0);
  expect(await tb.card('A').evaluate((e: HTMLElement) => e.offsetWidth)).toBe(264);
});

test('a table keeps its words whole and scrolls when it is wider than the card', async ({ tb }) => {
  await bootBoard(tb, board(card(WIDE)));
  // "Foundation" is on one line.
  const lines = await view(tb)
    .locator('td')
    .first()
    .evaluate((e) => {
      const r = document.createRange();
      r.selectNodeContents(e);
      return r.getClientRects().length;
    });
  expect(lines).toBe(1);
  expect(await over(tb, '.md-wide')).toBeGreaterThan(0);
  expect(await tb.card('A').evaluate((e: HTMLElement) => e.offsetWidth)).toBe(264);
});

test('a sideways wheel scrolls a wide block; up and down, and anywhere else, moves the board', async ({
  tb,
  page,
}) => {
  await bootBoard(tb, board(card(WIDE), cardDoc('B', 2, 500, 150, 'B', { desc: 'plain' })));
  const box = view(tb).locator('.md-wide');
  const x = async () => (await tb.card('A').boundingBox())!.x;
  const y = async () => (await tb.card('A').boundingBox())!.y;
  // Hovering waits until the card has stopped moving in.
  await box.hover({ position: { x: 40, y: 10 } });
  const [x0, y0] = [await x(), await y()];
  await page.mouse.wheel(20, 0);
  await expect.poll(() => box.evaluate((e) => e.scrollLeft)).toBe(20);
  expect(await x()).toBe(x0);
  await page.mouse.wheel(0, 30);
  await expect.poll(y).toBe(y0 - 30);
  await view(tb, 'B').hover();
  await page.mouse.wheel(50, 0);
  await expect.poll(x).toBe(x0 - 50);
});

test('a link to a file shows its label and path, and opens nothing; #### and --- draw', async ({
  tb,
}) => {
  await bootBoard(tb, board(card('#### Small\n[Terms](Foundation.md#terms)\n---')));
  const f = view(tb).locator('.md-file');
  await expect(f).toHaveText('Terms');
  await expect(f).toHaveAttribute('title', 'Foundation.md#terms');
  await expect(view(tb).locator('a')).toHaveCount(0);
  await expect(view(tb).locator('h6.md-h4')).toHaveText('Small');
  await expect(view(tb).locator('hr')).toHaveCount(1);
});

/** The page point just before character `at` of the text `sel` shows. */
const charPoint = (tb: Tether, sel: string, at: number) =>
  view(tb)
    .locator(sel)
    .evaluate((e, i) => {
      const r = document.createRange();
      r.setStart(e.firstChild!, i);
      r.setEnd(e.firstChild!, i + 1);
      const b = r.getBoundingClientRect();
      return { x: b.left + 1, y: b.top + b.height / 2 };
    }, at);

test('clicking the view puts the caret where the click was', async ({ tb, page }) => {
  const d = '## Plan\n[a](b.md) ship **beta** now\n\n| x | cell |\n|---|---|\n| y | last |';
  await bootBoard(tb, board(card(d)));
  await tb.card('A').locator('.desc-more').click();
  await view(tb).hover();
  const caretAfter = async (sel: string, at: number) => {
    const p = await charPoint(tb, sel, at);
    await page.mouse.click(p.x, p.y);
    await expect(field(tb)).toBeFocused();
    const before = await field(tb).evaluate((t: HTMLTextAreaElement) =>
      t.value.slice(0, t.selectionStart),
    );
    await tb.leaveField();
    await expect(view(tb)).toBeVisible();
    return before;
  };
  expect(await caretAfter('strong', 2)).toBe('## Plan\n[a](b.md) ship **be');
  expect(await caretAfter('td:last-child', 1)).toBe(d.slice(0, d.indexOf('last') + 1));
  expect(await caretAfter('.md-h2', 0)).toBe('## ');
});

test('a click far down a long description keeps the caret on screen', async ({ tb, page }) => {
  const d = Array.from(
    { length: 60 },
    (_, i) => `**Line ${i}** of [the text](a/long/path/to/a/file.md)`,
  );
  await bootBoard(tb, board(card(d.join('\n'))));
  await tb.card('A').locator('.desc-more').click();
  await view(tb).hover({ position: { x: 40, y: 300 } });
  const p = await charPoint(tb, 'strong >> nth=20', 2);
  await page.mouse.click(p.x, p.y);
  await expect(field(tb)).toBeFocused();
  expect(
    await field(tb).evaluate((t: HTMLTextAreaElement) => t.value.slice(0, t.selectionStart)),
  ).toBe(d.slice(0, 20).join('\n') + '\n**Li');
  // Typing at a caret off screen would make the browser scroll the viewport to it.
  await page.keyboard.type('x');
  expect(await page.locator('#viewport').evaluate((v) => [v.scrollLeft, v.scrollTop])).toEqual([
    0, 0,
  ]);
});
