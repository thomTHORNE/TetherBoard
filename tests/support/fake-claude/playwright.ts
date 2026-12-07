// Playwright side of the fake Claude runtime: installs it in a page before the
// page's scripts run, serves stored assets at /_blob/<id>, and gives specs a
// typed async handle on the in-page control surface, so specs never write
// page.evaluate strings. See tests/support/README.md.

import type { Page, Route } from '@playwright/test';
import { CONTROL_GLOBAL, fakeClaudeInitScript } from './init-script';
import type { FakeClaudeConfig, FakeClaudeControl } from './types';

/** The control surface, every method async (it runs in the page). */
export type FakeClaudePage = {
  [K in keyof FakeClaudeControl]: FakeClaudeControl[K] extends (...args: infer A) => infer R
    ? (...args: A) => Promise<Awaited<R>>
    : never;
};

const METHODS = [
  'serverDocs',
  'serverDoc',
  'remoteSet',
  'remoteDelete',
  'confirm',
  'holdWrites',
  'releaseWrites',
  'writes',
  'deliveries',
  'activeListeners',
  'failNext',
  'clearFailures',
  'failListeners',
  'revoke',
  'useCalls',
  'assets',
  'assetBase64',
  'assetContentType',
  'saves',
  'desktopCalls',
  'setDesktopInstallState',
  'settle',
  'persistedState',
] as const satisfies readonly (keyof FakeClaudeControl)[];

// Compile-time check that METHODS lists every control method.
type Missing = Exclude<keyof FakeClaudeControl, (typeof METHODS)[number]>;
const allListed: Missing extends never ? true : Missing = true;
void allListed;

type ControlGlobals = Record<string, Record<string, (...args: unknown[]) => unknown> | undefined>;

async function callControl(page: Page, method: string, args: unknown[]): Promise<unknown> {
  return page.evaluate(
    ({ name, method, args }) => {
      const control = (window as unknown as ControlGlobals)[name];
      if (!control) throw new Error('The fake Claude runtime is not installed in this page.');
      const fn = control[method];
      if (!fn) throw new Error('Unknown fake Claude control method: ' + method);
      return fn(...args);
    },
    { name: CONTROL_GLOBAL, method, args },
  );
}

/**
 * Installs the fake in `page`: call it before `page.goto`. Each page load
 * (reloads and `goto` included) starts a new runtime; the store and the
 * assets carry over from the previous load (unless `persistAcrossLoads` is
 * false), while the logs, queued failures and held writes start afresh from
 * `config`. With `{ absent: true }` nothing is installed: the page has no
 * `window.claude` and runs in local mode.
 */
export async function installFakeClaude(
  page: Page,
  config: FakeClaudeConfig = {},
): Promise<FakeClaudePage> {
  if (!config.absent) {
    await page.addInitScript({ content: fakeClaudeInitScript(config) });
    await page.route('**/_blob/**', (route) => serveBlob(page, route));
  }
  const handle: Partial<Record<keyof FakeClaudeControl, (...args: unknown[]) => Promise<unknown>>> =
    {};
  for (const method of METHODS) {
    handle[method] = (...args: unknown[]) => {
      if (config.absent) {
        return Promise.reject(new Error('Local mode: the page has no fake Claude runtime.'));
      }
      return callControl(page, method, args);
    };
  }
  return handle as unknown as FakeClaudePage;
}

/** Serves an asset the page stored through the fake, as the platform serves
 * `/_blob/<id>`; 404 for anything else. */
async function serveBlob(page: Page, route: Route): Promise<void> {
  const url = new URL(route.request().url());
  const id = decodeURIComponent(url.pathname.slice(url.pathname.indexOf('/_blob/') + 7));
  let base64: unknown = null;
  let contentType: unknown = null;
  try {
    base64 = await callControl(page, 'assetBase64', [id]);
    contentType = await callControl(page, 'assetContentType', [id]);
  } catch {
    // The page navigated away or the fake isn't there: not found.
  }
  if (typeof base64 !== 'string') {
    await route.fulfill({ status: 404, body: 'not found' });
    return;
  }
  await route.fulfill({
    status: 200,
    contentType: typeof contentType === 'string' ? contentType : 'application/octet-stream',
    body: Buffer.from(base64, 'base64'),
  });
}
