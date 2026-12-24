// The comments tab and popover (docs/proposals/card-comments.md section 2,
// workflow-map row 24B). What is saved and merged is in comments.spec.ts.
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
import { BOARD, bootBoard } from './helpers/editing';

const PATH = 'boards/' + BOARD;
const NOW = new Date(FIXED_NOW).getTime();
const MIN = 60_000;

type By = 'author' | 'contributor';
const said = (id: string, by: By, text: string, ago = 10): JsonObject => ({
  id,
  by,
  at: NOW - ago * MIN,
  text,
});

const Q = said('q', 'author', 'Is 14 days enough?', 30);
const A = said('a', 'contributor', 'Probably not. #2 assumes 30.', 20);

/** cardDoc() plus keys it doesn't take, comments with them. The app's own clean() orders them. */
const cardAt = (id: string, num: number, x: number, y: number, extra: JsonObject = {}): CardDoc =>
  ({ ...cardDoc(id, num, x, y, 'Card ' + num), ...extra }) as unknown as CardDoc;
const card = (id: string, num: number, x: number, extra?: JsonObject): CardDoc =>
  cardAt(id, num, x, 200, extra);
const plan = (first: JsonObject = {}, rest: JsonObject = {}): JsonObject => ({
  ...boardDoc('Plan', 1, [card('c1', 1, 100, first), card('c2', 2, 800)], { seq: 2 }),
  ...rest,
});
const talk = (...comments: JsonObject[]): JsonObject => plan({ comments });

const tab = (tb: Tether, id = 'c1') => tb.card(id).locator('.cmt-tab');
const pop = (tb: Tether) => tb.page.locator('#comments');
const field = (tb: Tether) => tb.page.locator('#comments-text');
const bubbles = (tb: Tether) => tb.page.locator('.cmt-bubble');
const button = (tb: Tether, name: string) => pop(tb).getByRole('button', { name, exact: true });
const press = (tb: Tether, key: string) => tb.page.keyboard.press(key);

type Saved = { id: string; by: By; at: number; text: string };
async function savedCard(tb: Tether, id = 'c1') {
  const doc = await tb.fake.serverDoc(PATH);
  return (doc?.cards as (JsonObject & { comments?: Saved[] })[]).find((c) => c.id === id)!;
}
const texts = async (tb: Tether, id = 'c1') =>
  ((await savedCard(tb, id)).comments ?? []).map((c) => c.text);
const remote = (tb: Tether, doc: JsonObject) => tb.fake.remoteSet(PATH, doc);

test.describe('the tab', () => {
  test('shows how many, how many new, a tick when resolved, and + only on hover', async ({
    tb,
  }) => {
    const doc = plan({ comments: [Q] });
    (doc.cards as JsonObject[]).push(
      card('c3', 3, 1100, { comments: [Q, A] }),
      cardAt('c4', 4, 100, 500, { comments: [Q], commentsResolved: true }),
    );
    await bootBoard(tb, doc);
    await expect(tab(tb)).toHaveAccessibleName('1 comment');
    await expect(tab(tb)).toHaveText('1');
    await expect(tab(tb, 'c3')).toHaveAccessibleName('1 new comment');
    await expect(tab(tb, 'c4')).toHaveAccessibleName('Resolved comments');
    await expect(tab(tb, 'c4')).toHaveText('');
    await expect(tab(tb, 'c2')).toHaveCSS('opacity', '0');
    await tb.card('c2').hover();
    await expect(tab(tb, 'c2')).toHaveCSS('opacity', '1');
  });

  test('covers no handle, no text and no resize corner, on a low card and a tall one', async ({
    tb,
  }) => {
    const doc = plan({ comments: [Q] });
    (doc.cards as JsonObject[]).push(
      cardAt('c3', 3, 100, 450, {
        desc: 'A long line of words. '.repeat(12),
        comments: [Q],
      }),
    );
    await bootBoard(tb, doc);
    for (const id of ['c1', 'c3']) {
      await tb.selectCard(id);
      await expect(tab(tb, id)).toHaveCSS('opacity', '1');
      const names = ['.anchor[data-side="right"]', '.resize', '.title', '.tags'];
      if (id === 'c3') names.push('.desc-view');
      // At rest (a card grows a little as it appears), and all at the same moment.
      const covered = await tb.card(id).evaluate(async (el, sels) => {
        await Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished));
        const box = (sel: string) => el.querySelector(sel)!.getBoundingClientRect();
        const t = box('.cmt-tab');
        return sels.filter((sel) => {
          const o = box(sel);
          return !(
            o.right <= t.left + 0.5 ||
            t.right <= o.left + 0.5 ||
            o.bottom <= t.top + 0.5 ||
            t.bottom <= o.top + 0.5
          );
        });
      }, names);
      expect(covered, id).toEqual([]);
    }
  });
});

test.describe('writing', () => {
  test('the first comment: C opens, Enter sends, and it is saved at once as the Author', async ({
    tb,
  }) => {
    await bootBoard(tb, plan());
    await tb.selectCard('c1');
    await press(tb, 'c');
    await expect(pop(tb)).toBeVisible();
    await expect(field(tb)).toBeFocused();
    await expect(pop(tb)).toContainText('No comments yet.');
    await tb.page.keyboard.type('One');
    await press(tb, 'Shift+Enter');
    await tb.page.keyboard.type('two');
    await press(tb, 'Enter');
    await expect(bubbles(tb)).toHaveText(['Onetwo']);
    await expect(field(tb)).toHaveValue('');
    await expect.poll(() => texts(tb)).toEqual(['One\ntwo']);
    expect((await savedCard(tb)).comments![0]!.by).toBe('author');
    await expect(pop(tb)).toContainText('No answer yet.');
    await expect(tab(tb)).toHaveText('1');

    await press(tb, 'Enter');
    await tb.page.keyboard.type('   ');
    await press(tb, 'Enter');
    await expect(bubbles(tb)).toHaveCount(1);
    await press(tb, 'Escape');
    await expect(pop(tb)).toBeHidden();
    await expect(tb.card('c1')).toHaveClass(/selected/);
  });

  test('a reply that arrives while writing shows, and keeps the draft and the focus', async ({
    tb,
  }) => {
    await bootBoard(tb, talk(Q));
    await tab(tb).click();
    await tb.page.keyboard.type('And for te');
    await remote(tb, talk(Q, A));
    await expect(bubbles(tb)).toHaveCount(2);
    await tb.page.keyboard.type('ams');
    await expect(field(tb)).toHaveValue('And for teams');
    await expect(pop(tb).locator('.cmt-new')).toHaveText('New');
    // Seen as it arrived.
    await expect(tab(tb)).toHaveAccessibleName('2 comments');
  });

  test('a draft waits while another card is selected', async ({ tb }) => {
    await bootBoard(tb, talk(Q));
    await tab(tb).click();
    await tb.page.keyboard.type('Half a thought');
    await tb.selectCard('c2');
    await expect(pop(tb)).toBeHidden();
    await tab(tb).click();
    await expect(field(tb)).toHaveValue('Half a thought');
  });

  test('too long a comment, and a nearly full board, are refused and the text stays', async ({
    tb,
  }) => {
    const doc = talk(Q);
    (doc.cards as JsonObject[])[1]!.desc = 'x'.repeat(198_500);
    await bootBoard(tb, doc);
    await tab(tb).click();
    await field(tb).fill('y'.repeat(4001));
    await press(tb, 'Enter');
    await expect(pop(tb)).toContainText('at most 4,000 characters');
    await field(tb).fill('z'.repeat(3000));
    await expect(tb.page.locator('#comments-warn')).toBeHidden();
    await press(tb, 'Enter');
    await expect(pop(tb)).toContainText('The board is nearly full');
    await expect(field(tb)).toHaveValue('z'.repeat(3000));
    await expect(bubbles(tb)).toHaveCount(1);
    await field(tb).fill('Short');
    await press(tb, 'Enter');
    await expect.poll(() => texts(tb)).toEqual([Q.text, 'Short']);
  });

  test('markup in a comment is text, and a checklist box can’t be ticked', async ({ tb }) => {
    const html = '<img src=x onerror="window.hit=1"> **bold**';
    await bootBoard(tb, talk(said('m', 'contributor', html + '\n\n- [ ] box')));
    await tab(tb).click();
    await expect(bubbles(tb).locator('img')).toHaveCount(0);
    await expect(bubbles(tb)).toContainText('<img src=x');
    await expect(bubbles(tb).locator('strong')).toHaveText('bold');
    await expect(bubbles(tb).locator('.md-task')).toBeDisabled();
    await expect(bubbles(tb).locator('.md-task')).toHaveCSS('border-top-style', 'solid');
  });
});

test.describe('edit and delete', () => {
  test('a click shows the buttons; an older comment is edited in place', async ({ tb }) => {
    await bootBoard(tb, talk(Q, A, said('b', 'author', 'Then 30.', 5)));
    await tab(tb).click();
    await expect(button(tb, 'Delete')).toHaveCount(0);
    await bubbles(tb)
      .nth(1)
      .click({ position: { x: 5, y: 5 } });
    await expect(button(tb, 'Delete')).toBeVisible();
    await expect(button(tb, 'Edit')).toHaveCount(0);
    await bubbles(tb).nth(0).click();
    await button(tb, 'Edit').click();
    const editor = pop(tb).getByRole('textbox', { name: 'Edit comment' });
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue('Is 14 days enough?');
    await editor.fill('  ');
    await expect(button(tb, 'Save')).toBeDisabled();
    await editor.fill('Is 21 days enough?');
    // A reply meanwhile changes nothing here.
    await remote(
      tb,
      talk(Q, A, said('b', 'author', 'Then 30.', 5), said('d', 'contributor', 'Yes.', 1)),
    );
    await expect(bubbles(tb)).toHaveCount(4);
    await expect(editor).toBeFocused();
    await expect(editor).toHaveValue('Is 21 days enough?');
    await press(tb, 'Enter');
    await expect(editor).toHaveCount(0);
    await expect.poll(async () => (await texts(tb))[0]).toBe('Is 21 days enough?');
    expect((await savedCard(tb)).comments![0]!.at).toBe(Q.at);
    await expect(pop(tb)).not.toContainText('Edited');
  });

  test('Esc cancels the edit, then closes', async ({ tb }) => {
    await bootBoard(tb, talk(Q));
    await tab(tb).click();
    await bubbles(tb).click();
    await button(tb, 'Edit').click();
    await tb.page.keyboard.type(' Really?');
    await press(tb, 'Escape');
    await expect(bubbles(tb)).toHaveText(['Is 14 days enough?']);
    await expect(button(tb, 'Edit')).toHaveCount(0);
    await press(tb, 'Escape');
    await expect(pop(tb)).toBeHidden();
    expect(await texts(tb)).toEqual([Q.text]);
  });

  test('delete has its own Undo, and Ctrl+Z leaves comments alone', async ({ tb }) => {
    await bootBoard(tb, talk(Q, A));
    await tab(tb).click();
    await bubbles(tb)
      .nth(1)
      .click({ position: { x: 5, y: 5 } });
    await button(tb, 'Delete').click();
    await expect(tb.page.locator('#toast-text')).toHaveText('Comment deleted');
    await expect.poll(() => texts(tb)).toEqual([Q.text]);
    await expect(tb.page.locator('#undo')).toBeDisabled();
    await tb.page.locator('#toast-undo').click();
    await expect(bubbles(tb)).toHaveCount(2);
    await expect.poll(() => texts(tb)).toEqual([Q.text, A.text]);
  });

  test('its Undo does nothing on another board', async ({ tb }) => {
    const other = boardDoc('Other', 2, [card('c1', 1, 100)]);
    await bootBoard(tb, talk(Q), { others: { b2: other } });
    await tab(tb).click();
    await bubbles(tb).click();
    await button(tb, 'Delete').click();
    await tb.switchBoard('Other');
    await expect(pop(tb)).toBeHidden();
    await tb.page.locator('#toast-undo').dispatchEvent('click');
    await expect(tab(tb)).toHaveAccessibleName('Add a comment');
  });

  test('by keyboard alone; Delete on a comment does not delete the card', async ({ tb }) => {
    await bootBoard(tb, talk(Q));
    await tb.selectCard('c1');
    await press(tb, 'c');
    await press(tb, 'Shift+Tab');
    await press(tb, 'Shift+Tab');
    await expect(bubbles(tb)).toBeFocused();
    await press(tb, 'Delete');
    await expect(tb.card('c1')).toBeVisible();
    await press(tb, 'Enter');
    await press(tb, 'Tab');
    await expect(button(tb, 'Edit')).toBeFocused();
    await press(tb, 'Enter');
    await tb.page.keyboard.type(' Or 21?');
    await press(tb, 'Enter');
    await expect(bubbles(tb)).toHaveText(['Is 14 days enough? Or 21?']);
  });
});

test.describe('resolving, new, waiting', () => {
  test('resolve and reopen; a new comment reopens too', async ({ tb }) => {
    await bootBoard(tb, talk(Q, A));
    await tab(tb).click();
    await button(tb, 'Resolve comments').click();
    await expect(pop(tb)).toContainText('Resolved by the Author.');
    await expect(tab(tb)).toHaveAccessibleName('Resolved comments');
    await expect.poll(async () => (await savedCard(tb)).commentsResolved).toBe(true);
    await button(tb, 'Reopen comments').click();
    await expect(tab(tb)).toHaveText('2');
    await button(tb, 'Resolve comments').click();
    await field(tb).fill('One more thing');
    await press(tb, 'Enter');
    await expect(button(tb, 'Resolve comments')).toBeVisible();
    await expect.poll(async () => 'commentsResolved' in (await savedCard(tb))).toBe(false);
  });

  test('new until opened, after a reload too; an edited one is new again', async ({ tb }) => {
    await bootBoard(tb, talk(Q, A));
    await expect(tab(tb)).toHaveAccessibleName('1 new comment');
    await tab(tb).click();
    await expect(tab(tb)).toHaveAccessibleName('2 comments');
    await press(tb, 'Escape');
    await tb.page.reload();
    await tb.waitForLoad();
    await expect(tab(tb)).toHaveAccessibleName('2 comments');
    await remote(tb, talk(Q, { ...A, text: 'Certainly not.' }));
    await expect(tab(tb)).toHaveAccessibleName('1 new comment');
  });

  test('a card number flies to its card; the message for the agent is copied', async ({ tb }) => {
    await bootBoard(tb, talk(A, { ...Q, at: NOW }));
    await tb.page.evaluate(() => {
      document.addEventListener('copy', () => {
        const t = document.activeElement;
        document.body.dataset.copied = t instanceof HTMLTextAreaElement ? t.value : '';
      });
    });
    await tab(tb).click();
    await pop(tb).getByRole('button', { name: 'Copy message for your agent' }).click();
    await expect(tb.page.locator('body')).toHaveAttribute(
      'data-copied',
      /"Plan" \(boards\/b1\).*card #1 "Card 1"/,
    );
    await pop(tb).locator('.card-ref').click();
    await expect(tb.card('c2')).toHaveClass(/selected/);
    await expect(pop(tb)).toBeHidden();
  });

  test('a locked board shows comments and takes none', async ({ tb }) => {
    await bootBoard(tb, plan({ comments: [Q, A] }, { lock: true }));
    await tab(tb).click();
    await expect(pop(tb)).toContainText('Locked for everyone. Switch to Edit to comment.');
    await expect(field(tb)).toBeHidden();
    await expect(pop(tb).locator('#comments-resolve')).toBeHidden();
    await bubbles(tb).nth(0).click();
    await expect(pop(tb).locator('.cmt-acts')).toHaveCount(0);
    await tb.card('c2').hover();
    await expect(tab(tb, 'c2')).toBeHidden();
  });

  test('locked while open, the field goes away', async ({ tb }) => {
    await bootBoard(tb, talk(Q));
    await tab(tb).click();
    await tb.page.locator('#mode-read').click();
    await expect(pop(tb)).toContainText('Locked for everyone.');
    await expect(field(tb)).toBeHidden();
  });
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('a sheet under the card; Enter makes a line, the button sends', async ({ tb }) => {
    const doc = talk(Q, A);
    (doc.cards as JsonObject[])[0]!.y = 600;
    await bootBoard(tb, doc);
    await tab(tb).tap();
    // It slides in.
    await pop(tb).evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
    await expect(pop(tb)).toHaveCSS('bottom', '0px');
    const box = (await pop(tb).boundingBox())!;
    expect([box.x, box.width]).toEqual([0, 390]);
    await expect
      .poll(async () => {
        const c = (await tb.card('c1').boundingBox())!;
        return c.y >= 90 && c.y + c.height <= box.y;
      })
      .toBe(true);
    await field(tb).tap();
    await tb.page.keyboard.type('One');
    await press(tb, 'Enter');
    await tb.page.keyboard.type('two');
    await expect(field(tb)).toHaveValue('One\ntwo');
    await button(tb, 'Send comment').tap();
    await expect.poll(() => texts(tb)).toEqual([Q.text, A.text, 'One\ntwo']);
  });

  test('the sheet stands on the on-screen keyboard', async ({ tb }) => {
    // Playwright has no on-screen keyboard: a visual viewport that shrinks stands in for it.
    await tb.page.addInitScript(() => {
      const vv = Object.assign(new EventTarget(), { height: 844, offsetTop: 0 });
      Object.defineProperty(window, 'visualViewport', { value: vv });
    });
    await bootBoard(tb, talk(Q, A));
    await tab(tb).tap();
    const height = (h: number) =>
      tb.page.evaluate((v) => {
        Object.assign(window.visualViewport!, { height: v });
        window.visualViewport!.dispatchEvent(new Event('resize'));
      }, h);
    await height(544);
    await expect(pop(tb)).toHaveCSS('bottom', '300px');
    await expect(pop(tb)).toHaveCSS('max-height', '488px');
    await height(844);
    await expect(pop(tb)).toHaveCSS('bottom', '0px');
  });

  test('a reply arrives while the sheet is open and nothing is typed', async ({ tb }) => {
    await bootBoard(tb, talk(Q));
    await tab(tb).tap();
    await remote(tb, talk(Q, A));
    await expect(bubbles(tb)).toHaveCount(2);
  });
});
