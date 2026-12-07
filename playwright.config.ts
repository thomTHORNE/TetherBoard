import { defineConfig, devices } from '@playwright/test';

// Parity: every spec in tests/e2e/ runs twice, against the frozen v1 and the
// build. Both are served over http (v1 reads location.hash and localStorage),
// each by the same static server (scripts/serve-static.mjs). Specs open the app with `page.goto('')`
// (or a hash such as `page.goto('#x')`), which resolves against the project's
// baseURL, so the same spec works unchanged in both projects.
const DIST_PORT = 4173;
const V1_PORT = 4174;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    trace: 'off',
  },
  projects: [
    { name: 'v1', use: { baseURL: `http://127.0.0.1:${V1_PORT}/v1.html` } },
    { name: 'dist', use: { baseURL: `http://127.0.0.1:${DIST_PORT}/index.html` } },
  ],
  webServer: [
    {
      command: `node scripts/serve-static.mjs reference ${V1_PORT}`,
      url: `http://127.0.0.1:${V1_PORT}/v1.html`,
      reuseExistingServer: false,
    },
    {
      command: `node scripts/serve-static.mjs dist ${DIST_PORT}`,
      url: `http://127.0.0.1:${DIST_PORT}/index.html`,
      reuseExistingServer: false,
    },
  ],
});
