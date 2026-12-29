// In-browser self-checks: the fake, injected with addInitScript, drives the
// real build the way the platform would.
// Run: npx playwright test -c tests/support/playwright.config.ts
import { expect, test, type Page } from '@playwright/test';
import { installFakeClaude } from '../playwright';

const status = (page: Page) => page.locator('#status');

function collectErrors(page: Page): Error[] {
  const errors: Error[] = [];
  page.on('pageerror', (e) => errors.push(e));
  return errors;
}

test('boots in db mode against the fake, and the first save lands in the fake db', async ({
  page,
}) => {
  const errors = collectErrors(page);
  const fake = await installFakeClaude(page);
  await page.goto('');
  await expect(status(page)).toHaveText('Saved');
  expect(await fake.useCalls()).toEqual(['desktop', 'downloads', 'assets', 'db']);
  // The board list; the groupings have a listener of their own.
  const first = (await fake.deliveries()).filter((d) => d.collection === 'boards');
  expect(first.map((d) => d.kind === 'snapshot' && d.fromCache)).toEqual([true, false]);
  expect(await fake.writes()).toEqual([]); // 'My first board' is created quietly

  await page.locator('#field-space').click();
  await page.locator('#new-card').click();
  await expect.poll(async () => (await fake.writes()).map((w) => w.status)).toEqual(['confirmed']);
  const boards = await fake.serverDocs('boards');
  const saved = Object.values(boards);
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ name: 'My first board' });
  expect((saved[0] as { cards: unknown[] }).cards).toHaveLength(1);
  await expect(status(page)).toHaveText('Saved');
  expect(errors).toEqual([]);
});

test('shows another viewer’s write, and serves stored assets at /_blob/<id>', async ({ page }) => {
  const errors = collectErrors(page);
  const fake = await installFakeClaude(page, {
    db: { docs: { 'boards/b1': { name: 'Shared', createdAt: 1, cards: [], links: [] } } },
    assets: { items: [{ id: 'img-1', contentType: 'text/plain', base64: btoa('blob bytes') }] },
  });
  await page.goto('');
  await expect(page.locator('#board-name')).toHaveText('Shared');
  await fake.remoteSet('boards/b1', {
    name: 'Shared',
    createdAt: 1,
    cards: [{ id: 'r1', x: 0, y: 0, title: 'From Claude' }],
    links: [],
  });
  await expect(page.locator('.card .title')).toHaveValue('From Claude');

  const blob = await page.evaluate(async () => {
    const ok = await fetch('/_blob/img-1');
    const missing = await fetch('/_blob/nope');
    return [ok.status, await ok.text(), missing.status];
  });
  expect(blob).toEqual([200, 'blob bytes', 404]);
  expect(errors).toEqual([]);
});

test('a terminal revoked on the listener puts the page in view-only mode', async ({ page }) => {
  const fake = await installFakeClaude(page);
  await page.goto('');
  await expect(status(page)).toHaveText('Saved');
  // The board list, the groupings and the links between boards.
  expect(await fake.failListeners('revoked')).toBe(3);
  await expect(status(page)).toHaveText('View only');
  await expect(page.locator('#new-card')).toBeDisabled();
});

test('a store that never answers trips the 10 s loading note', async ({ page }) => {
  await page.clock.install();
  const fake = await installFakeClaude(page, { db: { cache: 'none', confirm: 'never' } });
  await page.goto('');
  await page.clock.runFor(9_000);
  await expect(status(page)).toHaveText('Loading boards…');
  await page.clock.runFor(1_000);
  await expect(status(page)).toHaveText('Can’t reach saved boards yet');
  await fake.confirm();
  await expect(status(page)).toHaveText('Saved');
});

test('while the store is unreachable, a save stays pending until it is reachable', async ({
  page,
}) => {
  await page.clock.install();
  const board = { name: 'Offline', createdAt: 1, cards: [], links: [] };
  const fake = await installFakeClaude(page, {
    db: { docs: { 'boards/b1': board }, confirm: 'never' },
  });
  await page.goto('');
  await page.clock.runFor(100);
  await expect(page.locator('#board-name')).toHaveText('Offline'); // from the cached copy
  await page.locator('#field-space').click();
  await page.locator('#new-card').click();
  await page.clock.runFor(5_000);
  expect((await fake.writes()).map((w) => w.status)).toEqual(['pending']);
  expect(await fake.serverDoc('boards/b1')).toEqual(board);
  await expect(status(page)).toHaveText('Saving…');
  await fake.confirm();
  await page.clock.runFor(100);
  expect((await fake.writes()).map((w) => w.status)).toEqual(['confirmed']);
  await expect(status(page)).toHaveText('Saved');
});

test('the store survives a reload: edit, reload, the board is still there', async ({ page }) => {
  const errors = collectErrors(page);
  const fake = await installFakeClaude(page);
  await page.goto('');
  await expect(status(page)).toHaveText('Saved');
  await page.locator('#field-space').click();
  await page.locator('#new-card').click();
  await page.locator('.card .title').fill('Kept across reloads');
  await expect.poll(async () => (await fake.writes()).at(-1)?.status).toBe('confirmed');
  await expect
    .poll(async () => JSON.stringify(await fake.serverDocs('boards')))
    .toContain('Kept across reloads');
  const before = await fake.serverDocs('boards');

  await page.reload();
  await expect(status(page)).toHaveText('Saved');
  await expect(page.locator('.card .title')).toHaveValue('Kept across reloads');
  expect(await fake.serverDocs('boards')).toEqual(before);
  // A returning viewer: the cached copy first, then the confirmed one.
  const first = (await fake.deliveries()).slice(0, 2);
  const ids = Object.keys(before);
  expect(first).toEqual([
    expect.objectContaining({ kind: 'snapshot', fromCache: true, ids }),
    expect.objectContaining({ kind: 'snapshot', fromCache: false, ids }),
  ]);
  expect(await fake.writes()).toEqual([]); // logs start afresh with each load
  expect(errors).toEqual([]);
});

test('stored assets survive a reload too', async ({ page }) => {
  const fake = await installFakeClaude(page);
  await page.goto('');
  await expect(status(page)).toHaveText('Saved');
  const id = await page.evaluate(async () => {
    const assets = await window.claude?.use('assets');
    const a = await assets?.upload(new Blob(['png bytes'], { type: 'image/png' }));
    return a?.id;
  });
  expect(id).toBe('asset-1');
  await page.reload();
  await expect(status(page)).toHaveText('Saved');
  expect(await fake.assets()).toEqual([{ id: 'asset-1', contentType: 'image/png', sizeBytes: 9 }]);
  const served = await page.evaluate(async () => (await fetch('/_blob/asset-1')).text());
  expect(served).toBe('png bytes');
});

test('persistAcrossLoads: false starts every load from the config', async ({ page }) => {
  const fake = await installFakeClaude(page, { persistAcrossLoads: false });
  await page.goto('');
  await page.locator('#field-space').click();
  await page.locator('#new-card').click();
  await expect.poll(async () => (await fake.writes()).length).toBe(1);
  await expect.poll(async () => Object.keys(await fake.serverDocs('boards')).length).toBe(1);
  await page.reload();
  await expect(status(page)).toHaveText('Saved');
  expect(await fake.serverDocs('boards')).toEqual({});
});

for (const confirmOrder of ['resolve-first', 'snapshot-first'] as const) {
  test(`each test picks the commit order: ${confirmOrder}`, async ({ page }) => {
    const errors = collectErrors(page);
    const fake = await installFakeClaude(page, { db: { confirmOrder } });
    await page.goto('');
    await page.locator('#field-space').click();
    await page.locator('#new-card').click();
    await expect
      .poll(async () => (await fake.writes()).map((w) => w.status))
      .toEqual(['confirmed']);
    await expect(status(page)).toHaveText('Saved');
    const last = (await fake.deliveries()).at(-1);
    expect(last).toMatchObject({ kind: 'snapshot', fromCache: false, hasPendingWrites: false });
    expect(errors).toEqual([]);
  });
}

test('local mode: no window.claude at all', async ({ page }) => {
  const errors = collectErrors(page);
  await installFakeClaude(page, { absent: true });
  await page.goto('');
  await expect(status(page)).toHaveText('Saved in this browser');
  expect(await page.evaluate(() => 'claude' in window)).toBe(false);
  expect(errors).toEqual([]);
});
