import { defineConfig, devices } from '@playwright/test';

// Parity: every spec in tests/e2e/ runs twice, against the frozen v1 and the
// build. Both are served over http (v1 reads location.hash and localStorage),
// each by the same static server (scripts/serve-static.mjs). Specs open the app with `page.goto('')`
// (or a hash such as `page.goto('#x')`), which resolves against the project's
// baseURL, so the same spec works unchanged in both projects.
// Override with PW_DIST_PORT / PW_V1_PORT so several runs can share a machine
// (parallel agents, mutation runs in scratch copies).
const DIST_PORT = Number(process.env.PW_DIST_PORT ?? 4173);
const V1_PORT = Number(process.env.PW_V1_PORT ?? 4174);

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  // A stray test.only would silently shrink the suite.
  forbidOnly: true,
  retries: 0,
  reporter: 'list',
  // One screenshot baseline shared by both projects, so dist is compared with
  // v1 rather than with itself. Create or update baselines from v1 only:
  //   npx playwright test --project=v1 --update-snapshots
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}{ext}',
  use: {
    ...devices['Desktop Chrome'],
    // Pinned explicitly: expected coordinates and views in the specs depend on them.
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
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
