// Smoke: the app loads in both modes with the shared fixture, and the guards
// record what they must. The guards' verdict logic itself is unit-tested in
// fixtures.spec.ts.
//
// 'the guards' checks that a real page event reaches each guard, then settles
// it so the test can pass: if a guard stopped recording, those tests fail on
// their own assertions.
//
// 'the guards fail the test' checks the end-of-test assertions themselves
// (requests, unexpected errors, announced errors that never happen). They are
// test.fail tests. test.fail alone accepts any failure, so each is annotated
// `guard-self-test` with its guard's label, and the fixture's guardSelfTest
// check turns any other outcome into a real failure: a body assertion that
// fails, a second error, or an error without that label. A guard that no
// longer fails the test shows as "expected to fail, but passed". Each runs on
// the blank page the fixture starts with (no app, no fake runtime) and
// creates exactly one guard violation.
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

test.describe('the guards fail the test', () => {
  const OUTSIDE = 'https://example.invalid/beacon';
  // The label is the guard's assertion message in fixtures.ts.
  const guard = (label: string) => ({
    annotation: { type: 'guard-self-test', description: label },
  });

  test.fail(
    'a request outside the page origin',
    guard('requests outside the page origin'),
    async ({ page, requests, errors }) => {
      // Answered locally, as an opaque no-cors response: no network error and
      // no CORS message reaches the console.
      await page.route(OUTSIDE, (r) => r.fulfill({ status: 204 }));
      expect(page.url()).toBe('about:blank');
      const type = await page.evaluate(
        async (u) => (await fetch(u, { mode: 'no-cors' })).type,
        OUTSIDE,
      );
      expect(type).toBe('opaque');
      expect(requests.outside()).toEqual([OUTSIDE]);
      expect(errors.unexpected()).toEqual([]);
    },
  );

  test.fail(
    'an unannounced console.error',
    guard('unexpected page errors'),
    async ({ page, requests, errors }) => {
      const logged = page.waitForEvent('console', (m) => m.type() === 'error');
      await page.evaluate(() => console.error('unannounced'));
      await logged;
      expect(errors.unexpected()).toEqual(['console.error: unannounced']);
      expect(requests.outside()).toEqual([]);
    },
  );

  test.fail(
    'an unannounced page error',
    guard('unexpected page errors'),
    async ({ page, requests, errors }) => {
      const reported = page.waitForEvent('pageerror');
      await page.evaluate(() => window.reportError(new Error('unannounced')));
      await reported;
      expect(errors.unexpected()).toEqual([expect.stringMatching(/^pageerror: .*unannounced/)]);
      expect(requests.outside()).toEqual([]);
    },
  );

  test.fail(
    'an announced error that never happens',
    guard('announced page errors that did not happen'),
    async ({ page, requests, errors }) => {
      errors.expect(/^console\.error: never logged$/);
      // A round trip to the page, so an error it might have logged has arrived.
      expect(await page.evaluate(() => document.readyState)).toBe('complete');
      expect(errors.unexpected()).toEqual([]);
      expect(requests.outside()).toEqual([]);
    },
  );
});
