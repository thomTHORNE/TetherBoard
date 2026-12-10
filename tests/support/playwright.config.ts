import { defineConfig, devices } from '@playwright/test';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// The harness's in-browser self-checks (tests/support/**/__tests__/*.spec.ts):
// the fake Claude runtime injected into the real build.
// Run with: npx playwright test -c tests/support/playwright.config.ts
// (needs `npm run build` first for the dist project). Same layout as the main
// playwright.config.ts, on other ports so both can run at once.
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const DIST_PORT = 4183;

export default defineConfig({
  testDir: '.',
  forbidOnly: true,
  testMatch: '**/__tests__/*.spec.ts',
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    trace: 'off',
  },
  projects: [{ name: 'dist', use: { baseURL: `http://127.0.0.1:${DIST_PORT}/index.html` } }],
  webServer: [
    {
      command: `node scripts/serve-static.mjs dist ${DIST_PORT}`,
      cwd: ROOT,
      url: `http://127.0.0.1:${DIST_PORT}/index.html`,
      reuseExistingServer: false,
    },
  ],
});
