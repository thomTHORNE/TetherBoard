// Comments in the sidebar, the popover's expand button and the filter
// and search (docs/proposals/card-comments.md section 2, workflow-map rows 24C and 24D). The
// conversation itself is covered in comments-ui.spec.ts.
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
import { frameDoc } from './helpers/docs';
import { bootBoard } from './helpers/editing';

const NOW = new Date(FIXED_NOW).getTime();
const said = (id: string, by: 'author' | 'contributor', text: string, ago: number): JsonObject => ({
  id,
  by,
  at: NOW - ago * 60_000,
  text,
});
const cardAt = (id: string, num: number, x: number, y: number, extra: JsonObject = {}): CardDoc =>
  ({ ...cardDoc(id, num, x, y, 'Card ' + num), ...extra }) as unknown as CardDoc;

// Three open conversations, one resolved, one card without comments.
const plan = (extra: JsonObject = {}, more: CardDoc[] = []): JsonObject => ({
  ...boardDoc(
    'Plan',
    1,
    [
      cardAt('c1', 1, 80, 150, {
        comments: [
          said('q', 'author', 'Is 14 days enough?', 30),
          said('q2', 'author', 'Or 21?', 9),
        ],
      }),
      cardAt('c2', 2, 480, 150, { comments: [said('a', 'contributor', 'See #1.', 5)] }),
      cardAt('c3', 3, 80, 420, { comments: [said('b', 'author', 'Old', 90)] }),
      cardAt('c4', 4, 480, 420, {
        comments: [said('d', 'author', 'Fine', 3)],
        commentsResolved: true,
      }),
      cardAt('c5', 5, 80, 580),
      ...more,
    ],
    { seq: 5 + more.length },
  ),
  ...extra,
});

const side = (tb: Tether) => tb.page.locator('#side');
const talk = (tb: Tether) => tb.page.locator('#side-comments');
const pop = (tb: Tether) => tb.page.locator('#comments');
const rows = (tb: Tether) => tb.page.locator('#side-open .side-row');
const field = (tb: Tether) => tb.page.locator('#comments-text');
const bubbles = (tb: Tether) => tb.page.locator('.cmt-bubble');
const tab = (tb: Tether, id: string) => tb.card(id).locator('.cmt-tab');
const press = (tb: Tether, key: string) => tb.page.keyboard.press(key);
const select = (tb: Tether, id: string) => tb.card(id).click({ position: { x: 5, y: 5 } });

test('it follows the selection, and lists the open conversations latest first', async ({ tb }) => {
  await bootBoard(tb, plan());
  await press(tb, 's');
  await expect(tb.page.locator('#side-none')).toHaveText(
    'Select a card to see its links and comments.',
  );
  await expect(talk(tb)).toBeHidden();
  await expect(rows(tb)).toHaveText(['#2Card 21 new', '#1Card 12', '#3Card 31']);
  await select(tb, 'c1');
  await expect(bubbles(tb)).toHaveText(['Is 14 days enough?', 'Or 21?']);
  await expect(talk(tb).locator('.side-count')).toHaveText('2');
  await expect(rows(tb).nth(1)).toHaveAttribute('aria-current', 'true');
  await select(tb, 'c5');
  await expect(talk(tb)).toContainText('No comments yet.');
  await expect(talk(tb).locator('.side-count')).toHaveText('0');
  // Shown here, so it is read, and its row says so.
  await select(tb, 'c2');
  await expect(talk(tb).locator('.cmt-new')).toHaveText('New');
  await expect(rows(tb)).toHaveText(['#2Card 21', '#1Card 12', '#3Card 31']);
  // As the links do, it stays when nothing is selected.
  await tb.page.mouse.click(400, 680);
  await expect(bubbles(tb)).toHaveText(['See #1.']);
});

test('one conversation in one place: S moves it, the tab updates it, folding gives it back', async ({
  tb,
}) => {
  await bootBoard(tb, plan());
  await tab(tb, 'c1').click();
  await tb.page.keyboard.type('Half a thought');
  await pop(tb).getByRole('button', { name: 'Open in sidebar' }).click();
  await expect(pop(tb)).toBeHidden();
  await expect(talk(tb).locator('#comments-text')).toHaveValue('Half a thought');
  await expect(field(tb)).toBeFocused();
  await tab(tb, 'c3').click();
  await expect(pop(tb)).toBeHidden();
  await expect(bubbles(tb)).toHaveText(['Old']);
  await expect(field(tb)).toBeFocused();
  await expect(tb.card('c3')).toHaveClass(/selected/);
  // Again: it stays.
  await tab(tb, 'c3').click();
  await expect(bubbles(tb)).toHaveCount(1);

  await talk(tb).locator('.side-head').click();
  await expect(bubbles(tb)).toHaveCount(0);
  await tab(tb, 'c1').click();
  await expect(pop(tb)).toBeVisible();
  await expect(field(tb)).toHaveValue('Half a thought');
  await talk(tb).locator('.side-head').click();
  await expect(pop(tb)).toBeHidden();
  await expect(talk(tb).locator('.cmt-bubble')).toHaveCount(2);
  await tb.page.locator('#side-comments .side-head').press('s');
  await expect(side(tb)).toBeHidden();
  await expect(pop(tb)).toBeHidden();
});

test('writing, editing and resolving here; the lists follow', async ({ tb }) => {
  await bootBoard(tb, plan());
  await press(tb, 's');
  await tab(tb, 'c3').click();
  await tb.page.keyboard.type('Any news?');
  await press(tb, 'Enter');
  await expect(rows(tb)).toHaveText(['#3Card 32', '#2Card 21 new', '#1Card 12']);
  await expect(talk(tb).locator('.side-count')).toHaveText('2');
  await bubbles(tb).nth(0).click();
  await talk(tb).getByRole('button', { name: 'Edit', exact: true }).click();
  await tb.page.keyboard.type('er');
  await press(tb, 'Enter');
  await expect(bubbles(tb)).toHaveText(['Older', 'Any news?']);
  await talk(tb).getByRole('button', { name: 'Resolve comments' }).click();
  await expect(rows(tb)).toHaveText(['#2Card 21 new', '#1Card 12']);
  await expect(bubbles(tb)).toHaveCount(2);
  await talk(tb).getByRole('button', { name: 'Reopen comments' }).click();
  await expect(rows(tb)).toHaveCount(3);
  // Esc leaves the field and closes nothing.
  await field(tb).click();
  await press(tb, 'Escape');
  await expect(field(tb)).not.toBeFocused();
  await expect(side(tb)).toBeVisible();
});

test('a row flies to its card, also out of a minimized frame, and rings it on hover', async ({
  tb,
}) => {
  await bootBoard(
    tb,
    plan({ frames: [frameDoc('f1', 'Frame', 2000, 1500, 400, 300, ['c6'])] }, [
      cardAt('c6', 6, 2050, 1580, { comments: [said('z', 'author', 'In here', 1)] }),
    ]),
  );
  await press(tb, 's');
  await rows(tb).nth(2).hover();
  await expect(tb.card('c1')).toHaveClass(/\bside-hit\b/);
  await rows(tb).nth(0).click();
  await expect(tb.card('c6')).toHaveClass(/\bselected\b/);
  await expect(bubbles(tb)).toHaveText(['In here']);
});

test('what is folded survives a reload', async ({ tb }) => {
  await bootBoard(tb, plan());
  await press(tb, 's');
  await tb.page.locator('#side-open .side-head').click();
  await select(tb, 'c1');
  await talk(tb).locator('.side-head').click();
  await tb.reload();
  await select(tb, 'c1');
  for (const id of ['side-open', 'side-comments'])
    await expect(tb.page.locator(`#${id} .side-head`)).toHaveAttribute('aria-expanded', 'false');
  await expect(tb.page.locator('#side-links .side-head')).toHaveAttribute('aria-expanded', 'true');
  await expect(rows(tb).first()).toBeHidden();
  await expect(bubbles(tb)).toHaveCount(0);
});

test('11 open conversations scroll in their own list and leave the reply field in sight', async ({
  tb,
}) => {
  const more = Array.from({ length: 8 }, (_, i) =>
    cardAt('m' + i, 10 + i, 2000, i * 200, {
      comments: [said('m' + i, 'author', 'Check', 200 + i)],
    }),
  );
  await bootBoard(tb, plan({}, more));
  await press(tb, 's');
  await select(tb, 'c1');
  await expect(rows(tb)).toHaveCount(11);
  const list = tb.page.locator('#side-open .side-body');
  expect(
    await list.evaluate((el) => [el.clientHeight <= 162, el.scrollHeight > el.clientHeight]),
  ).toEqual([true, true]);
  await expect(field(tb)).toBeInViewport({ ratio: 1 });
  await expect(rows(tb).first()).toBeInViewport({ ratio: 1 });
});

test('a locked board: read here too, with nothing to write or resolve', async ({ tb }) => {
  await bootBoard(tb, plan({ lock: true }));
  await press(tb, 's');
  await select(tb, 'c1');
  await expect(bubbles(tb)).toHaveCount(2);
  await expect(talk(tb)).toContainText('Locked for everyone.');
  await expect(field(tb)).toBeHidden();
  await expect(tb.page.locator('#side-resolve')).toBeHidden();
});

test('the filter rings the open conversations and follows a change', async ({ tb }) => {
  await bootBoard(tb, plan());
  await tb.page.locator('#filter-input').fill('is:comments');
  await tb.page.locator('#filter-menu .filter-opt[data-key="is:comments"]').click();
  await expect(tb.page.locator('#filter-count')).toHaveText('3 cards');
  await expect(tb.card('c1')).toHaveClass(/\bmatch\b/);
  await expect(tb.card('c4')).not.toHaveClass(/\bmatch\b/);
  await press(tb, 'Escape');
  await tab(tb, 'c1').click();
  await pop(tb).getByRole('button', { name: 'Resolve comments' }).click();
  await expect(tb.page.locator('#filter-count')).toHaveText('2 cards');
  await expect(tb.card('c1')).not.toHaveClass(/\bmatch\b/);
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('no expand button; the sidebar shows the conversation, and a row closes it', async ({
    tb,
  }) => {
    await bootBoard(tb, plan());
    await tab(tb, 'c1').tap();
    await expect(tb.page.locator('#comments-expand')).toBeHidden();
    await tb.page.locator('#comments-close').tap();
    await press(tb, 's');
    await expect(talk(tb).locator('.cmt-bubble')).toHaveCount(2);
    await rows(tb).filter({ hasText: 'Card 2' }).tap();
    await expect(side(tb)).toBeHidden();
    await expect(tb.card('c2')).toHaveClass(/\bselected\b/);
    await expect(pop(tb)).toBeHidden();
    // Not shown yet, so still new.
    await expect(tab(tb, 'c2')).toHaveAccessibleName('1 new comment');
  });
});

test.describe('search finds comments', () => {
  const option = (tb: Tether, key: string) =>
    tb.page.locator(`#filter-menu .filter-opt[data-key="${key}"]`);
  const find = async (tb: Tether, text: string) => {
    await tb.page.locator('#filter-input').click();
    await tb.page.locator('#filter-input').fill(text);
  };

  test('Enter goes to the card and opens the conversation, a resolved one too', async ({ tb }) => {
    await bootBoard(tb, plan());
    await find(tb, 'fine');
    await expect(option(tb, 'comment:c4/d').locator('.tag-label')).toHaveText('#4 Fine');
    await expect(option(tb, 'comment:c4/d').locator('small')).toHaveText('Author · Resolved');
    await press(tb, 'Enter');
    await expect(tb.page.locator('#filter-menu')).toBeHidden();
    await expect(tb.card('c4')).toHaveClass(/\bselected\b/);
    await expect(pop(tb)).toBeVisible();
    await expect(bubbles(tb)).toHaveText(['Fine']);
    await expect(field(tb)).toBeFocused();
    // Again, with its popover open: it stays open.
    await find(tb, 'fine');
    await press(tb, 'Enter');
    await expect(pop(tb)).toBeVisible();
  });

  test('an older comment is scrolled into sight', async ({ tb }) => {
    const comments = Array.from({ length: 30 }, (_, i) =>
      said('n' + i, i % 2 ? 'author' : 'contributor', i ? 'Reply ' + i : 'The needle', 100 - i),
    );
    await bootBoard(tb, plan({}, [cardAt('c6', 6, 800, 150, { comments })]));
    await find(tb, 'needle');
    await press(tb, 'Enter');
    await expect(bubbles(tb).first()).toBeInViewport();
    await expect(bubbles(tb).last()).not.toBeInViewport();
  });

  test('with Comments in the sidebar it shows there; markup stays text', async ({ tb }) => {
    await bootBoard(
      tb,
      plan({}, [cardAt('c6', 6, 800, 150, { comments: [said('x', 'author', '<b>bold</b>', 1)] })]),
    );
    await press(tb, 's');
    await find(tb, 'bold');
    await expect(option(tb, 'comment:c6/x').locator('.tag-label')).toHaveText('#6 <b>bold</b>');
    await press(tb, 'Enter');
    await expect(talk(tb).locator('.cmt-bubble')).toHaveCount(1);
    await expect(pop(tb)).toBeHidden();
  });

  test('on a phone it opens the sheet, with the card in view', async ({ tb }) => {
    await tb.page.setViewportSize({ width: 390, height: 844 });
    await bootBoard(tb, plan());
    await find(tb, 'fine');
    await option(tb, 'comment:c4/d').click();
    await expect(pop(tb)).toBeVisible();
    await expect(tb.card('c4')).toBeInViewport();
  });
});
