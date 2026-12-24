import { expect, test, type Page } from '@playwright/test';
import { apiAs, signIn } from './helpers';

// Not a test run: pictures of the demo college. Run with E2E_SEED="seed demo" npx playwright test
const shot = async (page: Page, name: string) => {
  for (const [scheme, width] of [['light', 1366], ['dark', 1366], ['light', 900]] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width, height: 860 });
    await page.waitForTimeout(350); // colours fade over
    await page.screenshot({ path: `test-results/screens/demo-${name}-${scheme}-${width}.png` });
  }
  await page.setViewportSize({ width: 1366, height: 860 });
};

test('staff pages', async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on('pageerror', e => errors.push(String(e)));
  const admin = await apiAs('superadmin', 'Admin@123');
  const exams = (await (await admin.get('/api/exams')).json()) as { id: number; title: string; resultsPublishedAt: string | null }[];
  const live = exams.find(e => e.title === 'Sample Coding Test')!.id;
  const done = exams.find(e => e.title.startsWith('Data Structures') && e.resultsPublishedAt)!.id;
  const attempts = (await (await admin.get(`/api/exams/${done}/attempts`)).json()) as { id: number; strikes: number }[];
  await signIn(page, 'superadmin', 'Admin@123');
  for (const [name, path, ready] of [
    ['home', '/home', 'On now'], ['analytics', '/analytics', 'Hardest exams'], ['exams', '/exams', 'Sample Coding Test'], ['schedule', '/schedule', 'Sample Coding Test'],
    ['schedule-list', '/schedule?view=list', 'Sample Coding Test'], ['questions', '/questions', 'Balanced brackets'], ['people', '/people', 'Aarav Deshmukh'], ['roles', '/roles', 'Exam Controller'],
    ['college', '/college', 'Computer Engineering'], ['audit', '/audit', 'Signed in'], ['live', `/exams/${live}/live`, 'Writing now'], ['marksheet', `/exams/${done}/results`, 'Download CSV'],
    ['attempt', `/attempts/${attempts.find(a => a.strikes > 0)!.id}`, 'What the proctoring saw'], ['editor', `/exams/${done}/edit`, 'Question 1'], ['settings', '/settings', 'Change password'],
  ] as const) {
    await page.goto(path);
    await expect(page.getByText(ready).first()).toBeVisible();
    await shot(page, name);
  }
  expect(errors).toEqual([]);
});

test('student pages', async ({ page }) => {
  await signIn(page, 'student1', 'Student@123');
  await shot(page, 'student-exams');
  await page.getByRole('link', { name: 'Results', exact: true }).click();
  await expect(page.getByRole('row').nth(1)).toBeVisible();
  await shot(page, 'student-results');
  await page.getByRole('row').nth(1).getByRole('link').click();
  await expect(page.getByLabel('Your code')).toBeVisible();
  await shot(page, 'student-result');
});
