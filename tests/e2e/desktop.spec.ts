// The desktop capability: the "Install app" / "Open app" button in a browser
// that can install the app, and the dock icon inside the app (v1-map §2.18,
// modules.md §5.16). `install.state()` values are v1's: 'available',
// 'installed', 'opened', 'cancelled', anything else hides the button.
import type { FakeClaudeConfig } from '../support/fake-claude/types';
import { expect, test, type Tether } from './fixtures';

type BrowserDesktop = Extract<NonNullable<FakeClaudeConfig['desktop']>, { kind: 'browser' }>;

const INSTALL = {
  label: 'Install app',
  title: 'Install Tether as an app on this computer',
  mode: 'install',
};
const OPEN = { label: 'Open app', title: 'Open Tether in its own window', mode: 'open' };

const button = (tb: Tether) => tb.page.locator('#install-app');

async function expectOffer(tb: Tether, offer: typeof INSTALL | null): Promise<void> {
  if (!offer) {
    await expect(button(tb)).toBeHidden();
    return;
  }
  await tb.openActions();
  await expect(button(tb)).toBeVisible();
  await expect(button(tb).locator('span')).toHaveText(offer.label);
  await expect(button(tb)).toHaveAttribute('title', offer.title);
  await expect(button(tb)).toHaveAttribute('data-mode', offer.mode);
}

async function bootDesktop(tb: Tether, desktop: BrowserDesktop) {
  const fake = await tb.boot({ claude: { desktop } });
  await expect.poll(async () => (await fake.desktopCalls()).length).toBeGreaterThan(0);
  return fake;
}

test.describe('in a browser that can install the app', () => {
  test('available: Install app; installing turns it into Open app; opening keeps it', async ({
    tb,
  }) => {
    const fake = await bootDesktop(tb, { kind: 'browser' });
    await expectOffer(tb, INSTALL);
    expect(await fake.desktopCalls()).toEqual([{ method: 'install.state', args: [] }]);

    // request() resolves 'installed': v1 asks state() again and offers Open.
    await tb.act(button(tb));
    await expectOffer(tb, OPEN);
    expect(await fake.desktopCalls()).toEqual([
      { method: 'install.state', args: [] },
      { method: 'install.request', args: [] },
      { method: 'install.state', args: [] },
    ]);

    // open() resolves 'opened': the button stays as it is.
    await tb.act(button(tb));
    await expect
      .poll(async () => (await fake.desktopCalls()).map((c) => c.method))
      .toEqual(['install.state', 'install.request', 'install.state', 'install.open']);
    await expectOffer(tb, OPEN);
    expect(await fake.writes()).toEqual([]);
  });

  test('already installed: Open app at once', async ({ tb }) => {
    const fake = await bootDesktop(tb, { kind: 'browser', installState: 'installed' });
    await expectOffer(tb, OPEN);
    await tb.act(button(tb));
    await expect
      .poll(async () => (await fake.desktopCalls()).map((c) => c.method))
      .toEqual(['install.state', 'install.open']);
    await expectOffer(tb, OPEN);
  });

  test('installed but without install.open: no button', async ({ tb }) => {
    await bootDesktop(tb, { kind: 'browser', installState: 'installed', canOpen: false });
    await expectOffer(tb, null);
  });

  for (const state of ['unsupported', 'opened', 'cancelled']) {
    test(`state '${state}' at load: no button`, async ({ tb }) => {
      await bootDesktop(tb, { kind: 'browser', installState: state });
      await expectOffer(tb, null);
    });
  }

  test('a cancelled install request keeps Install app', async ({ tb }) => {
    const fake = await bootDesktop(tb, { kind: 'browser', requestResult: 'cancelled' });
    await tb.act(button(tb));
    await expect
      .poll(async () => (await fake.desktopCalls()).map((c) => c.method))
      .toEqual(['install.state', 'install.request']);
    await expectOffer(tb, INSTALL);
  });

  test('a request that ends in another state hides the button', async ({ tb }) => {
    const fake = await bootDesktop(tb, { kind: 'browser', requestResult: 'unsupported' });
    await tb.act(button(tb));
    await expectOffer(tb, null);
    expect((await fake.desktopCalls()).map((c) => c.method)).toEqual([
      'install.state',
      'install.request',
    ]);
  });

  test('a rejected request changes nothing and reports no error', async ({ tb }) => {
    const fake = await bootDesktop(tb, { kind: 'browser' });
    await fake.failNext({ op: 'desktop.install.request', code: 'unavailable' });
    await tb.act(button(tb));
    await expect
      .poll(async () => (await fake.desktopCalls()).map((c) => c.method))
      .toEqual(['install.state', 'install.request']);
    await expectOffer(tb, INSTALL);
  });
});

test.describe('without a desktop offer', () => {
  test('desktop is null: v1 asks for it and shows no button', async ({ tb }) => {
    const fake = await tb.boot();
    await expect.poll(() => fake.useCalls()).toContain('desktop');
    expect(await fake.useCalls()).toEqual(['desktop', 'downloads', 'assets', 'db']);
    await expectOffer(tb, null);
    expect(await fake.desktopCalls()).toEqual([]);
  });

  test('local mode (no window.claude): no button', async ({ tb }) => {
    await tb.boot({ claude: { absent: true } });
    await expectOffer(tb, null);
  });
});

test('inside the desktop app: sets the dock icon once, offers nothing', async ({ tb }) => {
  const fake = await tb.boot({ claude: { desktop: { kind: 'app' } } });
  await expect.poll(async () => (await fake.desktopCalls()).length).toBe(1);
  const [call] = await fake.desktopCalls();
  expect(call?.method).toBe('app.dock.setIcon');
  const url = String(call?.args[0]);
  expect(url.startsWith('data:image/png;base64,')).toBe(true);
  await expectOffer(tb, null);
  // The icon v1 draws on a 256 x 256 canvas, compared as an image with v1's.
  const png = Buffer.from(url.slice('data:image/png;base64,'.length), 'base64');
  expect(png.readUInt32BE(16)).toBe(256);
  expect(png.readUInt32BE(20)).toBe(256);
  expect(png).toMatchSnapshot('app-icon.png', { maxDiffPixels: 0 });
  expect(await fake.desktopCalls()).toHaveLength(1); // no second setIcon
});
