// Smoke: the app loads in both modes with the shared fixture, and the guards
// record what they must. The guards' verdict logic itself is unit-tested in
// fixtures.spec.ts; here each test checks that a real page event reaches the
// guard, then settles it so the test can pass. If a guard stopped recording,
// these tests fail on their own assertions (no test.fail, which can't tell
// one failure from another).
import { expect, STATUS, test } from './fixtures';

test('the page loads and shows the canvas (db mode)', async ({ tb, page }) => {
  await tb.boot();
  await expect(page.locator('#viewport')).toBeVisible();
  await expect(tb.status).toHaveText(STATUS.saved);
});

test('the page loads and shows the canvas (local mode)', async ({ tb, page }) => {
  await tb.boot({ claude: { absent: true } });
  await expect(page.locator('#viewport')).toBeVisible();
  await expect(tb.status).toHaveText(STATUS.savedLocal);
  expect(await page.evaluate(() => 'claude' in window)).toBe(false);
});

test.describe('the guards', () => {
  test('same-origin, /_blob/, blob: and data: requests are not recorded', async ({
    tb,
    page,
    requests,
  }) => {
    await tb.boot({
      claude: { assets: { items: [{ id: 'a-1', contentType: 'text/plain', base64: btoa('x') }] } },
    });
    const statuses = await page.evaluate(async () => {
      const blobUrl = URL.createObjectURL(new Blob(['y']));
      return Promise.all(
        [location.href, '/_blob/a-1', blobUrl, 'data:text/plain,z'].map(
          async (u) => (await fetch(u)).status,
        ),
      );
    });
    expect(statuses).toEqual([200, 200, 200, 200]);
    expect(requests.outside()).toEqual([]);
  });

  test('a request outside the page origin is recorded', async ({ tb, page, requests }) => {
    await page.route('https://example.invalid/**', (r) => r.abort());
    await tb.boot();
    expect(requests.outside()).toEqual([]);
    const failed = page.waitForEvent('requestfailed');
    await page.evaluate(() => {
      const img = new Image();
      img.src = 'https://example.invalid/pixel.png';
      document.body.append(img);
    });
    await failed;
    expect(requests.outside()).toEqual(['https://example.invalid/pixel.png']);
    requests.acknowledge(/^https:\/\/example\.invalid\//);
  });

  test('an unannounced console.error is recorded', async ({ tb, page, errors }) => {
    await tb.boot();
    expect(errors.unexpected()).toEqual([]);
    const logged = page.waitForEvent('console', (m) => m.type() === 'error');
    await page.evaluate(() => console.error('unexpected one'));
    await logged;
    expect(errors.unexpected()).toEqual(['console.error: unexpected one']);
    errors.expect(/^console\.error: unexpected one$/);
    expect(errors.unexpected()).toEqual([]);
  });

  test('an unannounced page error is recorded', async ({ tb, page, errors }) => {
    await tb.boot();
    const reported = page.waitForEvent('pageerror');
    await page.evaluate(() => window.reportError(new Error('unexpected two')));
    await reported;
    expect(errors.unexpected()).toEqual([expect.stringMatching(/^pageerror: .*unexpected two/)]);
    errors.expect(/unexpected two/);
  });
});
