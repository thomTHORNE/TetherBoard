// The fake Claude runtime, for Vitest (Node side). Playwright specs use
// ./playwright.ts instead. See tests/support/README.md.

import { createFakeClaudeRuntime } from './runtime';
import type { FakeClaudeConfig, FakeClaudeEnv, FakeClaudeRuntime } from './types';

export type * from './types';
export { CONTROL_GLOBAL, fakeClaudeInitScript } from './init-script';

/**
 * A fresh fake runtime: `claude` is what the page would see as
 * `window.claude` (`undefined` with `absent: true`), `control` is the test's
 * handle. Timers come from `env`: pass the happy-dom window a page runs in so
 * its clock drives the fake; the default is the test's global scope.
 */
export function createFakeClaude(
  config: FakeClaudeConfig = {},
  env: FakeClaudeEnv = globalThis,
): FakeClaudeRuntime {
  return createFakeClaudeRuntime(config, env);
}
