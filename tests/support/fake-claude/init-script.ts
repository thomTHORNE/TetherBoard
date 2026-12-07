// Builds the script that installs the fake in a page before any of the page's
// own scripts run (Playwright `page.addInitScript({ content })`). The runtime
// is serialized from its compiled source, so the page runs the same code the
// Vitest self-tests check.

import { createFakeClaudeRuntime } from './runtime';
import type { FakeClaudeConfig } from './types';

/** Where the in-page control surface lives: a namespaced, non-enumerable
 * global that tests reach with `page.evaluate`. */
export const CONTROL_GLOBAL = '__fakeClaude';

/** The sessionStorage key that carries the fake's store and assets from one
 * page load to the next (Playwright pages are tabs, so it lasts exactly as
 * long as the page). v1 never touches sessionStorage. */
export const STATE_KEY = '__fakeClaude:state';

export function fakeClaudeInitScript(config: FakeClaudeConfig = {}): string {
  const persist = config.persistAcrossLoads !== false;
  return `(() => {
  const createFakeClaudeRuntime = ${createFakeClaudeRuntime.toString()};
  const key = ${JSON.stringify(STATE_KEY)};
  const storage = ${persist} ? {
    load: () => { try { return sessionStorage.getItem(key); } catch (e) { return null; } },
    save: (state) => { try { sessionStorage.setItem(key, state); } catch (e) {} },
  } : undefined;
  // Timers are looked up at call time, so page.clock drives them whenever it
  // was installed.
  const env = {
    setTimeout: (fn, ms) => window.setTimeout(fn, ms),
    reportError: (e) => window.reportError(e),
    storage,
  };
  const runtime = createFakeClaudeRuntime(${JSON.stringify(config)}, env);
  Object.defineProperty(window, ${JSON.stringify(CONTROL_GLOBAL)}, {
    value: runtime.control, enumerable: false, configurable: true,
  });
  if (runtime.claude) window.claude = runtime.claude;
})();`;
}
