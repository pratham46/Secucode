import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

// Not a test run: pictures of the demo college. Run with E2E_SEED="seed demo" npx playwright test
test('demo college screens', async ({ page }) => {
  test.setTimeout(120_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  await signIn(page, 'superadmin', 'Admin@123');
  for (const [name, path, ready] of [['home', '/home', 'On now'], ['analytics', '/analytics', 'Hardest exams']] as const) {
    await page.goto(path);
    await expect(page.getByText(ready)).toBeVisible();
    for (const [scheme, width] of [['light', 1366], ['dark', 1366], ['light', 900]] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      await page.setViewportSize({ width, height: 860 });
      await page.waitForTimeout(400);
      await page.screenshot({ path: `test-results/screens/demo-${name}-${scheme}-${width}.png`, fullPage: true });
    }
  }
  await page.setViewportSize({ width: 1366, height: 860 });
  await page.getByRole('img', { name: /^Line chart/ }).hover({ position: { x: 300, y: 80 } });
  await page.screenshot({ path: 'test-results/screens/demo-analytics-tip.png' });
  expect(errors).toEqual([]);
});
