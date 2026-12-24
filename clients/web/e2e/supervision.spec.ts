import { expect, test, type APIRequestContext } from '@playwright/test';
import { apiAs, createExam, signIn } from './helpers';

const NAMES = ['Aditi Kulkarni', 'Bhavesh Patil', 'Chaitra Hegde', 'Devansh Joshi', 'Esha Nair', 'Farhan Shaikh', 'Gauri Deshmukh', 'Harsh Agarwal'];

// A class of students who all started the exam, through the API.
async function classInExam(examId: number): Promise<{ name: string; api: APIRequestContext; attemptId: number }[]> {
  const admin = await apiAs('superadmin', 'Admin@123');
  const list = async (path: string) => (await (await admin.get(path)).json()) as { id: number; name: string }[];
  const [roles, branches, classes, batches] = await Promise.all(['/api/roles', '/api/branches', '/api/classes', '/api/batches'].map(list));
  const id = (rows: { id: number; name: string }[], name: string) => rows.find(r => r.name === name)!.id;
  const run = Date.now().toString(36);
  return Promise.all(NAMES.map(async (name, i) => {
    const username = `sup${run}${i}`;
    const created = await admin.post('/api/users', {
      data: {
        username, password: 'Student@123', fullName: name, email: null, pin: '1234',
        assignments: [{ roleId: id(roles, 'Student'), branchId: id(branches, 'Computer Engineering'), classId: id(classes, 'TE'), batchId: id(batches, 'A1'), validFrom: null, validTo: null }],
      },
    });
    expect(created.status()).toBe(201);
    const api = await apiAs(username, 'Student@123');
    const attempt = await api.post(`/api/exams/${examId}/attempts`, { data: { pin: '1234' } });
    expect(attempt.status()).toBe(201);
    return { name, api, attemptId: ((await attempt.json()) as { id: number }).id };
  }));
}

test('staff watch an exam live, give more time, and find it in the audit log', async ({ page }) => {
  const title = `Live ${Date.now()}`;
  const exam = await createExam(title, 'DesktopOnly');
  const students = await classInExam(exam.id);
  const event = (i: number, type: string) => students[i].api.post(`/api/attempts/${students[i].attemptId}/events`, { data: { type, detail: null, evidenceId: null } });

  await signIn(page, 'hod.cse', 'Hod@123');
  await page.getByRole('row').filter({ hasText: title }).getByRole('button', { name: 'Live' }).click();
  await expect(page.getByText('Updating live')).toBeVisible();
  const seat = (name: string) => page.getByRole('listitem').filter({ hasText: name });
  await expect(seat('Aditi Kulkarni')).toBeVisible();
  await expect(page.getByRole('listitem').first()).toContainText('Aditi Kulkarni');

  // No reload: each of these arrives over SignalR.
  await event(6, 'FocusLost');
  await expect(seat('Gauri Deshmukh').getByRole('img', { name: '1 of 3 strikes' })).toBeVisible();
  await event(3, 'TabHidden');
  await event(3, 'FocusLost');
  await expect(page.getByRole('listitem').first()).toContainText('Devansh Joshi');
  await expect(seat('Devansh Joshi')).toContainText('Left the window, just now');
  await students[4].api.put(`/api/attempts/${students[4].attemptId}/code`, { data: { code: 'print(1)', language: 'Python' } });
  await expect(seat('Esha Nair')).toContainText('Saved just now');
  await students[7].api.post(`/api/attempts/${students[7].attemptId}/submit`, { data: { code: 'print(1)', language: 'Python', reason: null } });
  await expect(seat('Harsh Agarwal')).toContainText('Submitted');

  for (const [scheme, width] of [['light', 1366], ['dark', 1366], ['light', 900]] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width, height: 860 });
    await page.waitForTimeout(400); // the colours fade over
    await page.screenshot({ path: `test-results/screens/supervision-live-${scheme}-${width}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1366, height: 860 });

  const minutesLeft = async () => Number((await seat('Aditi Kulkarni').locator('.seat-time').textContent())!.split(':')[0]);
  const before = await minutesLeft();
  await page.getByRole('button', { name: 'Give everyone more time' }).click();
  const dialog = page.getByRole('dialog', { name: 'Give everyone more time' });
  await dialog.getByLabel('Extra minutes').fill('10');
  await dialog.getByLabel('Reason (kept in the audit log)').fill('Power cut in the lab');
  await page.screenshot({ path: 'test-results/screens/supervision-extend-light.png' });
  await dialog.getByRole('button', { name: 'Give more time' }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(minutesLeft).toBeGreaterThanOrEqual(before + 9);

  await page.getByRole('link', { name: 'Audit log' }).click();
  await page.getByLabel('About').selectOption('Exam');
  const entry = page.locator('details').filter({ hasText: `Gave everyone more time in ${title}` });
  await expect(entry).toContainText('Reason: Power cut in the lab');
  await entry.locator('summary').click();
  await expect(entry.getByRole('rowheader', { name: 'Ends' })).toBeVisible();
  await page.screenshot({ path: 'test-results/screens/supervision-audit-light-1366.png' });
  await page.getByLabel('About').selectOption('');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.setViewportSize({ width: 900, height: 860 });
  await page.screenshot({ path: 'test-results/screens/supervision-audit-dark-900.png' });
});
