import { expect, test, type Page } from '@playwright/test';
import { apiAs, signIn } from './helpers';

// Everything happens in the week after next, so the seeded exam (open now) stays out of the way.
const monday = new Date();
monday.setHours(0, 0, 0, 0);
monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7) + 14);
const at = (day: number, hour: number) => new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + day, 0, hour * 60);
const pad = (n: number) => String(n).padStart(2, '0');
const isoDay = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const input = (d: Date) => `${isoDay(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const week = `/schedule?view=week&date=${isoDay(monday)}`;

interface Named { id: number; name: string }
let ids: { room: Record<string, number>; branch: Record<string, number>; year: Record<string, number>; batch: Record<string, number>; hod: number };

const byName = (list: Named[]) => Object.fromEntries(list.map(x => [x.name, x.id]));

test.beforeAll(async () => {
  const admin = await apiAs('superadmin', 'Admin@123');
  const faculty = await apiAs('faculty.cse', 'Faculty@123');
  const hodUser = await apiAs('hod.cse', 'Hod@123');
  const get = async (path: string) => byName((await (await admin.get(`/api/${path}`)).json()) as Named[]);
  if (!('Lab 1' in (await get('rooms')))) {
    for (const [name, capacity] of [['Lab 1', 30], ['Lab 2', 30], ['Seminar Hall', 1]] as const) await admin.post('/api/rooms', { data: { name, capacity } });
    for (const name of ['Data Structures', 'Operating Systems', 'Database Systems']) await admin.post('/api/subjects', { data: { name } });
  }
  const subject = await get('subjects');
  const staff = (await (await admin.get('/api/staff-options')).json()) as { id: number; fullName: string }[];
  const me = staff.find(s => s.fullName.includes('Patil'))!.id;
  ids = { room: await get('rooms'), branch: await get('branches'), year: await get('classes'), batch: await get('batches'), hod: staff.find(s => s.fullName.includes('Kulkarni'))!.id };
  const cse = ids.branch['Computer Engineering'];
  const { TE, BE } = ids.year;
  const { A1, A2 } = ids.batch;

  const create = async (client: typeof faculty, title: string, startsAt: Date, endsAt: Date, more: object) => {
    const res = await client.post('/api/exams', {
      data: {
        title, mode: 'WebAllowed', durationMinutes: 60, isActive: true, startsAt: startsAt.toISOString(), endsAt: endsAt.toISOString(),
        branchId: cse, classId: null, batchId: null, allowQuestionEditAfterAttempts: true, allowAttemptReset: true, allowAttemptReopen: true, allowTimeExtension: true,
        questions: [{ id: null, text: 'Print a greeting.' }], ...more,
      },
    });
    expect(res.status()).toBe(201);
  };
  const existing = (await (await faculty.get(`/api/schedule?from=${at(0, 0).toISOString()}&to=${at(7, 0).toISOString()}`)).json()) as unknown[];
  if (existing.length > 0) return; // a retry in the same run
  await create(faculty, 'Data Structures Practical', at(0, 10), at(0, 12), { classId: TE, batchId: A1, roomId: ids.room['Lab 1'], subjectId: subject['Data Structures'], invigilatorId: me });
  await create(faculty, 'Second Batch Practical', at(0, 12), at(0, 14), { classId: TE, batchId: A2, roomId: ids.room['Lab 1'], subjectId: subject['Data Structures'] });
  await create(faculty, 'Operating Systems Lab Test', at(2, 10), at(2, 13), { classId: TE, roomId: ids.room['Lab 2'], subjectId: subject['Operating Systems'], invigilatorId: me });
  await create(hodUser, 'Database Systems Viva Coding', at(2, 11), at(2, 12.5), { classId: BE, roomId: ids.room['Lab 2'], subjectId: subject['Database Systems'] });
  await create(hodUser, 'Department Coding Aptitude Test', at(2, 11.5), at(2, 14), { roomId: ids.room['Seminar Hall'], invigilatorId: me });
  await create(faculty, 'Quick Quiz', at(3, 9), at(3, 9.25), { classId: BE });
  await create(faculty, 'Overnight Hackathon', at(3, 22), at(4, 2), { classId: BE });
  await create(faculty, 'Draft Paper', at(4, 14), at(4, 16), { classId: TE, isActive: false });
});

const block = (page: Page, title: string) => page.getByRole('button', { name: new RegExp(`^${title}, `) });

test('staff see the week, find a clash and move the exam', async ({ page }) => {
  await signIn(page, 'faculty.cse', 'Faculty@123');
  await page.goto(week);
  await expect(page.getByText('8 exams, 3 with clashes')).toBeVisible();
  await expect(block(page, 'Overnight Hackathon')).toHaveCount(2); // Thursday evening and Friday morning
  await expect(block(page, 'Data Structures Practical')).not.toHaveAttribute('aria-label', /clashes/); // 10-12 and 12-14 only touch

  // Overlapping exams sit side by side: none covers another, and each is wide enough to read.
  const boxes = await Promise.all(['Operating Systems Lab Test', 'Database Systems Viva Coding', 'Department Coding Aptitude Test'].map(t => block(page, t).boundingBox()));
  const [a, b, c] = boxes.map(x => x!).sort((x, y) => x.x - y.x);
  expect(a.x + a.width).toBeLessThanOrEqual(b.x);
  expect(b.x + b.width).toBeLessThanOrEqual(c.x);
  for (const x of [a, b, c]) expect(x.width).toBeGreaterThan(85);

  // By keyboard: open, close, and focus is back where it was.
  await block(page, 'Operating Systems Lab Test').focus();
  await page.keyboard.press('Tab');
  await expect(block(page, 'Database Systems Viva Coding')).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Enter');
  const details = page.getByRole('dialog', { name: 'Operating Systems Lab Test' });
  await expect(details.getByRole('listitem').filter({ hasText: 'Database Systems Viva Coding' })).toContainText('Same room');
  await expect(details.getByRole('listitem').filter({ hasText: 'Department Coding Aptitude Test' })).toContainText('Same students and invigilator');
  await expect(details.getByRole('link', { name: 'Edit' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(block(page, 'Operating Systems Lab Test')).toBeFocused();

  await page.keyboard.press('Enter');
  await details.getByRole('button', { name: 'Reschedule' }).click();
  const move = page.getByRole('dialog', { name: /^Reschedule/ });
  await move.getByLabel('Starts').fill(input(at(0, 11)));
  await expect(move.getByLabel('Ends')).toHaveValue(input(at(0, 14))); // still three hours
  await expect(move.getByRole('status')).toContainText('Same students and invigilator');
  await expect(move.getByRole('button', { name: 'Reschedule anyway' })).toBeEnabled();
  await move.getByLabel('Starts').fill(input(at(8, 9)));
  await expect(move.getByRole('status')).toHaveText('No clashes at this time.');
  await move.getByLabel('Reason').fill('Lab 2 is being rewired');
  await move.getByRole('button', { name: 'Reschedule', exact: true }).click();

  await expect(page.getByRole('status').filter({ hasText: 'is now' })).toContainText('students have been notified');
  await expect(page).toHaveURL(new RegExp(`date=${isoDay(at(8, 0))}`)); // the calendar follows the exam
  await expect(block(page, 'Operating Systems Lab Test')).toBeVisible();
});

test('filters live in the URL and someone else\'s exam is read-only', async ({ page }) => {
  await signIn(page, 'faculty.cse', 'Faculty@123');
  await page.goto(week);
  await page.getByLabel('Room').selectOption({ label: 'Seminar Hall' });
  await expect(page).toHaveURL(new RegExp(`roomId=${ids.room['Seminar Hall']}`));
  await expect(page.getByText(/^1 exam,/)).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Room')).toHaveValue(String(ids.room['Seminar Hall']));

  await block(page, 'Department Coding Aptitude Test').click();
  const details = page.getByRole('dialog');
  await expect(details).toContainText(/Seminar Hall has 1 seat for \d+ students\./);
  await expect(details.getByRole('link', { name: 'Attempts' })).toBeVisible(); // its invigilator
  await expect(details.getByRole('link', { name: 'Edit' })).toHaveCount(0);
  await expect(details.getByRole('button', { name: 'Reschedule' })).toHaveCount(0);
  await details.getByRole('button', { name: 'Close' }).click();

  await page.getByRole('button', { name: 'Next week' }).click();
  await page.getByRole('button', { name: 'Next week' }).click();
  await expect(page.getByText('No exams this week match these filters')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).first().click();
  await expect(page).not.toHaveURL(/roomId/);
});

test('the exam editor warns about clashes and saves the invigilator', async ({ page }) => {
  await signIn(page, 'faculty.cse', 'Faculty@123');
  await page.goto('/exams/new');
  await page.getByLabel('Title').fill('Clash Check Exam');
  await expect(page.getByText('Choose a time and a department to see clashes with other exams.')).toBeVisible();
  await page.getByLabel('Starts').fill(input(at(0, 11)));
  await page.getByLabel('Ends').fill(input(at(0, 13)));
  await page.getByLabel('Department').selectOption({ label: 'Computer Engineering' });
  const panel = page.getByRole('status').filter({ hasText: 'clash' });
  await expect(panel).toContainText('2 clashes');
  await expect(panel).toContainText('Same students,');
  await page.getByLabel('Room').selectOption({ label: 'Lab 1' });
  await expect(panel).toContainText('Same students and room,');
  await page.screenshot({ path: 'test-results/screens/schedule-editor-light.png', fullPage: true });

  await page.getByLabel('Year').selectOption({ label: 'BE' });
  await page.getByLabel('Room').selectOption({ label: 'Lab 2' });
  await expect(page.getByText('No clashes at this time.')).toBeVisible();
  await page.getByLabel('Invigilator').selectOption(String(ids.hod));
  await page.getByLabel('Question 1', { exact: true }).fill('Print a greeting.');
  await page.getByRole('button', { name: 'Save exam' }).click();
  await expect(page.getByRole('heading', { name: 'Exams' })).toBeVisible();

  // Editing it: it doesn't clash with itself, and the invigilator is still there.
  await page.goto(`${week}&staffId=${ids.hod}`);
  await block(page, 'Clash Check Exam').click();
  await expect(page.getByRole('dialog')).toContainText('Dr. Asha Kulkarni');
  await page.getByRole('link', { name: 'Edit' }).click();
  await expect(page.getByLabel('Invigilator')).toHaveValue(String(ids.hod));
  await expect(page.getByText('No clashes at this time.')).toBeVisible();
});

for (const scheme of ['light', 'dark'] as const) {
  test(`schedule screens in ${scheme}`, async ({ page }) => {
    const shot = async (name: string) => {
      await expect(page.locator('.schedule-body')).toHaveAttribute('data-loading', 'false');
      await page.waitForTimeout(250); // fades and pop-ins
      await page.screenshot({ path: `test-results/screens/schedule-${name}-${scheme}.png`, fullPage: true });
    };
    await page.emulateMedia({ colorScheme: scheme });
    await signIn(page, 'faculty.cse', 'Faculty@123');
    await page.goto('/schedule');
    await expect(page.locator('.now-line')).toBeVisible();
    await shot('this-week');
    await page.goto(week);
    await expect(block(page, 'Quick Quiz')).toBeVisible();
    await shot('week');
    await block(page, 'Department Coding Aptitude Test').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await shot('details');
    await page.keyboard.press('Escape');
    await block(page, 'Data Structures Practical').first().click();
    await page.getByRole('button', { name: 'Reschedule' }).click();
    await page.getByLabel('Starts').fill(input(at(2, 11)));
    await expect(page.getByRole('button', { name: 'Reschedule anyway' })).toBeEnabled();
    await shot('reschedule');
    await page.keyboard.press('Escape');
    await page.getByRole('tab', { name: 'List' }).click();
    await expect(page.getByRole('button', { name: /Quick Quiz/ })).toBeVisible();
    await shot('list');

    await page.setViewportSize({ width: 900, height: 860 });
    await page.goto(`/schedule?date=${isoDay(monday)}`);
    await expect(page.getByRole('tab', { name: 'List' })).toHaveAttribute('aria-selected', 'true'); // narrow windows open on the list
    await expect(page.getByRole('button', { name: /Quick Quiz/ })).toBeVisible();
    await shot('list-900');
    await page.getByRole('tab', { name: 'Week' }).click();
    await expect(block(page, 'Quick Quiz')).toBeVisible();
    await shot('week-900');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(900); // the calendar scrolls, not the page
    await page.goto('/schedule?view=week&date=2031-01-01');
    await expect(page.getByText('No exams this week')).toBeVisible();
    await shot('empty-900');
  });
}
