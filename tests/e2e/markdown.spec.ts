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
