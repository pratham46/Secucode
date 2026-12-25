import { readFileSync } from 'node:fs';
import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { apiAs, fakeFaces, signIn, startExam, submitExam, typeCode } from './helpers';

interface Named { id: number; name: string }
const json = async <T,>(p: Promise<import('@playwright/test').APIResponse>, status = 200) => {
  const res = await p;
  expect(res.status(), await res.text()).toBe(status);
  return (status === 204 ? undefined : await res.json()) as T;
};

const LONGEST = `def read_numbers():
    count = int(input())
    return [int(v) for v in input().split()][:count]

def longest_run(values):
    best, current = 0, 0
    previous = None
    for value in values:
        if previous is not None and value > previous:
            current += 1
        else:
            current = 1
        best = max(best, current)
        previous = value
    return best

print(longest_run(read_numbers()))
`;
const COPIED = `# my own solution
def getData():
    n = int(input())
    return [int(q) for q in input().split()][:n]

def solve(arr):
    res, run = 0, 0
    last = None
    for item in arr:
        if last is not None and item > last: run += 1
        else: run = 1
        res = max(res, run)
        last = item
    return res

print(solve(getData()))
`;
const TESTS = [
  { input: '5\n1 2 3 1 2', expected: '3', isSample: true, weight: 1 },
  { input: '1\n7', expected: '1', isSample: true, weight: 1 },
  { input: '4\n4 3 2 1', expected: '1', isSample: false, weight: 3 },
  { input: '6\n1 2 2 3 4 5', expected: '4', isSample: false, weight: 3 },
];

async function createExam(faculty: APIRequestContext, title: string, endsInMs = 3_600_000) {
  const branches = await json<Named[]>(faculty.get('/api/branches'));
  const now = Date.now();
  return json<{ id: number }>(faculty.post('/api/exams', {
    data: {
      title, mode: 'WebAllowed', durationMinutes: 30, isActive: true, startsAt: new Date(now - 60_000).toISOString(), endsAt: new Date(now + endsInMs).toISOString(),
      branchId: branches.find(b => b.name === 'Computer Engineering')!.id, classId: null, batchId: null,
      allowQuestionEditAfterAttempts: true, allowAttemptReset: true, allowAttemptReopen: true, allowTimeExtension: true,
      questions: [{ id: null, text: 'Read how many numbers there are, then the numbers.\nPrint the length of the longest strictly increasing run.', marks: 20, testCases: TESTS }],
    },
  }), 201);
}

async function takeExam(examId: number, username: string, password: string, code: string) {
  const student = await apiAs(username, password);
  const { id } = await json<{ id: number }>(student.post(`/api/exams/${examId}/attempts`, { data: { pin: '1234' } }), 201);
  await json(student.post(`/api/attempts/${id}/submit`, { data: { code, language: 'Python', reason: null } }));
  return id;
}

const shot = async (page: Page, name: string) => {
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    for (const width of [1366, 900]) {
      await page.setViewportSize({ width, height: 860 });
      await page.waitForTimeout(250); // transitions
      await page.screenshot({ path: `test-results/screens/grading-${name}-${width}-${scheme}.png`, fullPage: true });
    }
  }
  await page.emulateMedia({ colorScheme: 'light' });
  await page.setViewportSize({ width: 1366, height: 860 });
};

test('a student checks the sample tests without leaving the exam', async ({ page }) => {
  await fakeFaces(page, 1);
  const title = `Samples ${Date.now()}`;
  const faculty = await apiAs('faculty.cse', 'Faculty@123');
  const exam = await createExam(faculty, title);
  await signIn(page, 'student1', 'Student@123');
  await startExam(page, title);

  const samples = page.getByRole('region', { name: 'Sample tests' });
  await expect(samples).toContainText('1 2 3 1 2');
  await expect(page.locator('body')).not.toContainText('4 3 2 1'); // hidden
  await typeCode(page, 'print(3)');
  const requests: string[] = [];
  page.on('request', r => { if (r.url().includes('/api/attempts/')) requests.push(`${r.method()} ${new URL(r.url()).pathname.split('/').pop()}`); });
  await page.getByRole('button', { name: 'Run sample tests' }).click();
  const output = page.getByLabel('Output', { exact: true });
  await expect(output).toContainText('1 of 2 tests passed');
  await expect(output).toContainText('Wrong output');
  expect(requests.filter(r => !r.endsWith('evidence'))).toEqual(['POST run-samples']); // nothing saved, no event recorded
  await expect(page.getByText('Left exam: 0 of 3')).toBeVisible();
  expect(await page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
  expect(await page.evaluate(() => { const v = document.querySelector('video')!; return !v.paused && v.srcObject !== null; })).toBe(true);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.waitForTimeout(250);
    await page.screenshot({ path: `test-results/screens/grading-exam-${scheme}.png` });
  }

  await page.getByRole('button', { name: 'Run', exact: true }).click(); // the plain run still works next to it
  await expect(output).toContainText('Exit code 0');
  await submitExam(page);
  await expect(page.getByRole('heading', { name: 'Submitted.' })).toBeVisible({ timeout: 40_000 });

  // Marked in the background: 1 + 0 + 0 + 0 of 8.
  await expect.poll(async () => (await json<{ marks: number | null }[]>(faculty.get(`/api/exams/${exam.id}/attempts`)))[0].marks, { timeout: 40_000 }).toBe(2.5);
});

test('staff check the marks, compare similar code and publish', async ({ page }) => {
  test.setTimeout(180_000);
  const title = `Results ${Date.now()}`;
  const faculty = await apiAs('faculty.cse', 'Faculty@123');
  const admin = await apiAs('superadmin', 'Admin@123');
  const exam = await createExam(faculty, title);

  // A class to look at: two in the seed, ten more.
  const [branches, classes, batches, roles] = await Promise.all(['branches', 'classes', 'batches', 'roles'].map(p => json<Named[]>(admin.get(`/api/${p}`))));
  const id = (list: Named[], name: string) => list.find(x => x.name === name)!.id;
  const people = ['Aditi Rao', 'Bharat Joshi', 'Chitra Nair', 'Devansh Mehta', 'Esha Kulkarni', 'Farhan Shaikh', 'Gauri Deshpande', 'Harsh Vardhan Raghunathan', 'Isha Bose', 'Jatin Malhotra'];
  const usernames = await Promise.all(people.map(async (fullName, i) => {
    const username = `cse${Date.now() % 1_000_000}${i}`;
    await json(admin.post('/api/users', {
      data: {
        username, fullName, email: null, password: 'Student@123', pin: '1234',
        assignments: [{ roleId: id(roles, 'Student'), branchId: id(branches, 'Computer Engineering'), classId: id(classes, 'TE'), batchId: id(batches, 'A1'), validFrom: null, validTo: null }],
      },
    }), 201);
    return username;
  }));
  const neha = await takeExam(exam.id, 'student1', 'Student@123', LONGEST);
  await takeExam(exam.id, 'student2', 'Student@123', COPIED);
  const others = ['print(1)', 'print(3)', 'n = int(input())\nnumbers = list(map(int, input().split()))\nlengths = [1] * n\nfor i in range(1, n):\n    if numbers[i - 1] < numbers[i]:\n        lengths[i] = lengths[i - 1] + 1\nprint(max(lengths))', '', 'while True: pass', 'print(1 if int(input()) < 5 else 4)', 'raise SystemExit(1)'];
  for (const [i, code] of others.entries()) await takeExam(exam.id, usernames[i], 'Student@123', code);

  await signIn(page, 'faculty.cse', 'Faculty@123');
  await page.goto(`/exams/${exam.id}/results`);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  await expect(row('Neha Sharma')).toContainText('20 / 20', { timeout: 60_000 }); // arrives without a reload
  // Everyone is marked, but a few could still start: publishing waits for the end, or for the teacher to close the exam.
  await expect(page.getByText(/students can still start this exam until/)).toBeVisible({ timeout: 90_000 });
  await expect(page.getByRole('button', { name: 'Publish results' })).toBeDisabled();
  await json(faculty.patch(`/api/exams/${exam.id}/active`, { data: { isActive: false } }));
  await page.reload();
  await expect(page.getByText('so the results are ready to publish')).toBeVisible();
  await expect(row('Isha Bose')).toContainText('Not started');
  await expect(row('Devansh Mehta')).toContainText('Failed');

  await page.getByRole('button', { name: 'Marks', exact: true }).click();
  await expect(page.getByRole('columnheader', { name: 'Marks' })).toHaveAttribute('aria-sort', 'descending');
  await expect(page.getByRole('row').nth(1)).toContainText('100%');
  await shot(page, 'marksheet');
  await page.getByRole('button', { name: /^Failed/ }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Passed' })).toHaveCount(0);
  await page.getByLabel('Search').fill('nobody');
  await page.getByRole('button', { name: 'Show everyone' }).click();
  await expect(row('Neha Sharma')).toBeVisible();

  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Download CSV' }).click();
  const csv = readFileSync(await (await download).path(), 'utf8');
  expect(csv).toContain('Neha Sharma,student1,20,20,100,Passed,');
  expect(csv.trim().split('\r\n')).toHaveLength(await page.getByRole('row').count()); // both have a heading row

  await page.getByRole('tab', { name: 'Similar code' }).click();
  await page.getByRole('button', { name: /Aman Verma/ }).click();
  await expect(page.getByLabel('Code by Aman Verma')).toContainText('getData');
  await expect(page.getByLabel('Code by Neha Sharma')).toContainText('read_numbers');
  await shot(page, 'similar');

  await page.getByRole('article').filter({ hasText: 'Neha Sharma' }).getByRole('link', { name: 'Open attempt' }).click();
  await expect(page.getByText('4 of 4 tests passed')).toBeVisible();
  await page.getByLabel('Marks by hand').fill('12.5');
  await page.getByLabel('Comment for the student').fill('Works, but this is very close to another submission. Please see me.');
  await page.getByRole('button', { name: 'Save marks' }).click();
  await expect(page.getByText('Given by Prof. Rahul Patil. The tests gave 20.')).toBeVisible();
  await expect(page.getByText('Saved.')).toBeVisible();
  await expect(page.getByText('Pass, 62.5%')).toBeVisible();
  await shot(page, 'attempt');
  await page.getByRole('button', { name: 'Run the tests again' }).click();
  await expect(page.getByText('4 of 4 tests passed')).toBeVisible({ timeout: 40_000 });
  await expect(page.getByLabel('Marks by hand')).toHaveValue('12.5'); // kept

  await page.getByRole('button', { name: 'Results', exact: true }).click();
  await expect(row('Neha Sharma')).toContainText('by hand');
  await page.getByRole('button', { name: 'Publish results' }).click();
  const dialog = page.getByRole('dialog', { name: 'Publish these results?' });
  await expect(dialog).toContainText('9 students get a notification');
  await page.screenshot({ path: 'test-results/screens/grading-publish-light.png' });
  await dialog.getByRole('button', { name: 'Publish results' }).click();
  await expect(page.getByText(/^Published .* by Prof. Rahul Patil/)).toBeVisible();

  const student = await apiAs('student1', 'Student@123');
  const seen = await (await student.get(`/api/attempts/${neha}`)).text();
  expect(JSON.parse(seen).grade.marks).toBe(12.5);
  expect(seen).not.toContain('4 3 2 1');

  await page.getByRole('button', { name: 'Unpublish' }).click();
  await page.getByRole('dialog', { name: 'Unpublish these results?' }).getByRole('button', { name: 'Unpublish' }).click();
  await expect(page.getByText('Not published.')).toBeVisible();
  expect((await json<{ grade: unknown }>(student.get(`/api/attempts/${neha}`))).grade).toBeNull();
});
