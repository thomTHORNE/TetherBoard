// The colour theme: System (follows the OS), Light or Dark, chosen with the
// toolbar's #theme-btn and kept per browser in localStorage `tether-theme`.
// It is a viewer preference, so it never reaches a board document.
import type { Page } from '@playwright/test';
import {
  boardDoc,
  cardDoc,
  expect,
  KEYS,
  test,
  type FakeClaudePage,
  type Tether,
} from './fixtures';

const THEME_KEY = KEYS.theme;
const LIGHT_CANVAS = 'rgb(255, 255, 255)';
const DARK_CANVAS = 'rgb(25, 25, 25)';

const doc = boardDoc('Theme', 1, [cardDoc('t1', 1, 100, 200, 'One')]);

async function bootWith(tb: Tether, stored?: string): Promise<FakeClaudePage> {
  return tb.boot({
    claude: { db: { docs: { 'boards/b1': doc } } },
    localStorage:
      stored === undefined ? { [KEYS.last]: 'b1' } : { [KEYS.last]: 'b1', [THEME_KEY]: stored },
  });
}

const canvas = (page: Page): Promise<string> =>
  page.evaluate(() => getComputedStyle(document.body).backgroundColor);
const attr = (page: Page): Promise<string | null> =>
  page.evaluate(() => document.documentElement.getAttribute('data-theme'));

test('by default the theme follows the OS, both ways', async ({ tb, page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await bootWith(tb);
  const btn = page.locator('#theme-btn');
  await expect(btn).toHaveAttribute('data-mode', 'system');
  await expect(btn).toHaveAttribute('aria-label', 'Theme: System');
  expect(await attr(page)).toBeNull();
  expect(await canvas(page)).toBe(DARK_CANVAS);
  await page.emulateMedia({ colorScheme: 'light' });
  expect(await canvas(page)).toBe(LIGHT_CANVAS);
});

test('the button cycles System, Light, Dark and back, and saves the choice', async ({
  tb,
  page,
}) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await bootWith(tb);
  const btn = page.locator('#theme-btn');

  await btn.click();
  await expect(btn).toHaveAttribute('data-mode', 'light');
  await expect(btn).toHaveAttribute('aria-label', 'Theme: Light');
  expect(await attr(page)).toBe('light');
  expect(await canvas(page)).toBe(LIGHT_CANVAS);
  expect(await tb.localItem(THEME_KEY)).toBe('light');

  await btn.click();
  await expect(btn).toHaveAttribute('data-mode', 'dark');
  expect(await attr(page)).toBe('dark');
  expect(await tb.localItem(THEME_KEY)).toBe('dark');
  await page.emulateMedia({ colorScheme: 'light' });
  expect(await canvas(page)).toBe(DARK_CANVAS);

  await btn.click();
  await expect(btn).toHaveAttribute('data-mode', 'system');
  expect(await attr(page)).toBeNull();
  expect(await canvas(page)).toBe(LIGHT_CANVAS);
  expect(await tb.localItem(THEME_KEY)).toBeNull();
});

test('a saved choice is applied on the next load', async ({ tb, page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await bootWith(tb, 'dark');
  await expect(page.locator('#theme-btn')).toHaveAttribute('data-mode', 'dark');
  expect(await attr(page)).toBe('dark');
  expect(await canvas(page)).toBe(DARK_CANVAS);

  await page.locator('#theme-btn').click(); // dark -> system
  await page.locator('#theme-btn').click(); // system -> light
  await tb.reload();
  await expect(page.locator('#theme-btn')).toHaveAttribute('data-mode', 'light');
  expect(await canvas(page)).toBe(LIGHT_CANVAS);
});

test('an unknown stored value means System', async ({ tb, page }) => {
  await page.emulateMedia({ colorScheme: 'dark' });
  await bootWith(tb, 'solarized');
  await expect(page.locator('#theme-btn')).toHaveAttribute('data-mode', 'system');
  expect(await attr(page)).toBeNull();
  expect(await canvas(page)).toBe(DARK_CANVAS);
});

test('the theme never changes a board document', async ({ tb, page }) => {
  const fake = await bootWith(tb);
  await page.locator('#theme-btn').click();
  await page.locator('#theme-btn').click();
  await page.waitForTimeout(1200); // longer than any save debounce
  expect(await fake.writes()).toEqual([]);
});

test('works outside Claude (local mode)', async ({ tb, page }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  await tb.boot({ claude: { absent: true } });
  await page.locator('#theme-btn').click();
  await page.locator('#theme-btn').click();
  expect(await attr(page)).toBe('dark');
  expect(await tb.localItem(THEME_KEY)).toBe('dark');
});
