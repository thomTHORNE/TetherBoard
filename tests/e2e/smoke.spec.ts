import { expect, test } from '@playwright/test';

// Placeholder until the Scenario writer adds the parity scenarios (Phase 2).
test('the page loads and shows the canvas', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (e) => errors.push(e));
  await page.goto('');
  await expect(page.locator('#viewport')).toBeVisible();
  expect(errors).toEqual([]);
});
