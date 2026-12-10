import { defineConfig, devices } from '@playwright/test';

// Every spec in tests/e2e/ runs against the build, served over http (the app
// reads location.hash and localStorage) by scripts/serve-static.mjs. Specs open
// the app with `page.goto('')` (or a hash such as `page.goto('#x')`), which
// resolves against the baseURL.
// Override with PW_DIST_PORT so several runs can share a machine (parallel
// agents, mutation runs in scratch copies).
const DIST_PORT = Number(process.env.PW_DIST_PORT ?? 4173);

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  // A stray test.only would silently shrink the suite.
  forbidOnly: true,
  retries: 0,
  reporter: 'list',
  // Baselines were recorded from v1, so a diff is a visual change. Update them
  // only for an approved visual change, and only in the CI image:
  //   npx playwright test --update-snapshots
  snapshotPathTemplate: '{testDir}/__screenshots__/{testFilePath}/{arg}{ext}',
  use: {
    ...devices['Desktop Chrome'],
    // Pinned explicitly: expected coordinates and views in the specs depend on them.
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    trace: 'off',
  },
  projects: [{ name: 'dist', use: { baseURL: `http://127.0.0.1:${DIST_PORT}/index.html` } }],
  webServer: [
    {
      command: `node scripts/serve-static.mjs dist ${DIST_PORT}`,
      url: `http://127.0.0.1:${DIST_PORT}/index.html`,
      reuseExistingServer: false,
    },
  ],
});
