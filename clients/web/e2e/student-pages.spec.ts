import { expect, test } from '@playwright/test';
import { apiAs, createExam, signIn } from './helpers';

test('a student sees what is next, hears about news live, and finds their results', async ({ page }) => {
  const stamp = Date.now();
  const faculty = await apiAs('faculty.cse', 'Faculty@123');
  const branches = (await (await faculty.get('/api/branches')).json()) as { id: number; name: string }[];
  const exam = (title: string, startsInHours: number) => ({
    title, mode: 'WebAllowed', durationMinutes: 45, isActive: true,
    startsAt: new Date(stamp + startsInHours * 3_600_000).toISOString(), endsAt: new Date(stamp + (startsInHours + 2) * 3_600_000).toISOString(),
    branchId: branches.find(b => b.name === 'Computer Engineering')!.id, classId: null, batchId: null,
    allowQuestionEditAfterAttempts: true, allowAttemptReset: true, allowAttemptReopen: true, allowTimeExtension: true, questions: [{ id: null, text: 'Q' }],
  });
  const taken = await createExam(`Taken ${stamp}`, 'WebAllowed');
  const student = await apiAs('student1', 'Student@123');
  const attempt = (await (await student.post(`/api/exams/${taken.id}/attempts`, { data: { pin: '1234' } })).json()) as { id: number };
  await student.post(`/api/attempts/${attempt.id}/submit`, { data: { code: 'print("hi")', language: 'Python', reason: null } });

  await signIn(page, 'student1', 'Student@123');
  const bell = page.getByRole('button', { name: /^Notifications/ });
  await expect(bell).toHaveAccessibleName(/unread/);
  await bell.click();
  await page.getByRole('button', { name: 'Mark all as read' }).click();
  await expect(bell).toHaveAccessibleName('Notifications');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog', { name: 'Notifications' })).toBeHidden();

  // The exam appears without a reload, together with its notification.
  await faculty.post('/api/exams', { data: exam(`Linked lists ${stamp}`, 26) });
  await expect(bell).toHaveAccessibleName('Notifications, 1 unread');
  await expect(page.getByRole('article').filter({ hasText: `Linked lists ${stamp}` })).toBeVisible();
  await faculty.post('/api/exams', { data: exam(`Sorting ${stamp}`, 75) });
  await expect(bell).toHaveAccessibleName('Notifications, 2 unread');
  await createExam(`Open now ${stamp}`, 'WebAllowed');
  await expect(page.getByRole('article').filter({ hasText: `Open now ${stamp}` }).getByRole('button', { name: 'Start' })).toBeVisible();

  for (const [scheme, width] of [['light', 1366], ['dark', 1366], ['light', 900]] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width, height: 860 });
    await page.waitForTimeout(400); // the colours fade over
    await page.screenshot({ path: `test-results/screens/student-dashboard-${scheme}-${width}.png` });
  }
  await page.setViewportSize({ width: 1366, height: 860 });
  await bell.click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/screens/student-bell-light-1366.png' });
  await page.getByRole('button', { name: new RegExp(`New exam: Sorting ${stamp}`) }).click();
  await expect(bell).toHaveAccessibleName('Notifications, 2 unread');

  await page.getByRole('link', { name: 'Results', exact: true }).click();
  await expect(page.getByRole('row').filter({ hasText: `Taken ${stamp}` })).toContainText('Not out yet');
  await page.getByRole('link', { name: `Taken ${stamp}` }).click();
  await expect(page.getByText("The results aren't out yet.")).toBeVisible();
  await expect(page.getByLabel('Your code')).toContainText('print("hi")');
});
