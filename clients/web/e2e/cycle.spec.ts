import { expect, test } from '@playwright/test';
import { apiAs, fakeFaces, openStart, signIn, typeCode } from './helpers';

// The whole life of an exam: a teacher writes and publishes it, a student takes it, it is marked by itself, the results go out.
test('an exam from the question bank to the published result', async ({ browser }) => {
  const title = `Doubling ${Date.now()}`;
  const teacherContext = await browser.newContext(), studentContext = await browser.newContext({ permissions: ['camera', 'microphone'] });
  const teacher = await teacherContext.newPage(), student = await studentContext.newPage();
  const errors: string[] = [];
  for (const p of [teacher, student]) p.on('pageerror', e => errors.push(String(e)));

  // The bank holds a question with a sample test and a hidden one worth twice as much.
  const api = await apiAs('faculty.cse', 'Faculty@123');
  const branchId = ((await (await api.get('/api/branches')).json()) as { id: number; name: string }[]).find(b => b.name === 'Computer Engineering')!.id;
  const bank = await api.post('/api/question-bank', {
    data: {
      title: `Double it ${title}`, text: 'Read a number and print its double.', branchId, subjectId: null, difficulty: 'Easy', marks: 30,
      testCases: [{ input: '2', expected: '4', isSample: true, weight: 1 }, { input: '-7', expected: '-14', isSample: false, weight: 2 }],
    },
  });
  expect(bank.status()).toBe(201);
  const question = (await bank.json()) as { id: number; text: string; marks: number; testCases: unknown[] };
  const now = Date.now();
  const created = await api.post('/api/exams', {
    data: {
      title, mode: 'WebAllowed', durationMinutes: 30, isActive: true, startsAt: new Date(now - 60_000).toISOString(), endsAt: new Date(now + 3_600_000).toISOString(),
      branchId, classId: null, batchId: null, allowQuestionEditAfterAttempts: true, allowAttemptReset: true, allowAttemptReopen: true, allowTimeExtension: true,
      questions: [{ id: null, text: question.text, marks: question.marks, testCases: question.testCases, bankQuestionId: question.id }],
    },
  });
  expect(created.status()).toBe(201);
  const examId = ((await created.json()) as { id: number }).id;

  // The student tries the sample and hands in code that is wrong for the hidden test.
  await fakeFaces(student, 1);
  await signIn(student, 'student1', 'Student@123');
  await openStart(student, title);
  await student.getByLabel('PIN').fill('1234');
  await student.getByRole('button', { name: 'Start exam' }).click();
  await expect(student.getByRole('timer')).toBeVisible();
  await typeCode(student, 'print(int(input()) + 2)');
  await student.getByRole('button', { name: /sample/i }).click();
  await expect(student.getByText(/1 of 1|passed/i).first()).toBeVisible();

  await signIn(teacher, 'faculty.cse', 'Faculty@123');
  await teacher.goto(`/exams/${examId}/live`);
  await expect(teacher.getByRole('link', { name: /Neha Sharma/ })).toBeVisible();
  await expect(teacher.getByRole('region', { name: 'Not started' })).toContainText('Aman Verma');

  await student.getByRole('button', { name: 'Submit', exact: true }).click();
  await student.getByRole('dialog', { name: 'Submit your exam?' }).getByRole('button', { name: 'Submit' }).click();
  await expect(student.getByRole('heading', { name: 'Submitted.' })).toBeVisible();

  // Marked by itself: 1 of 3 test weights, 10 of 30 marks.
  await teacher.goto(`/exams/${examId}/results`);
  const row = teacher.getByRole('row').filter({ hasText: 'Neha Sharma' });
  await expect(row).toContainText('10', { timeout: 30_000 });
  await expect(row).toContainText('Failed');

  // Nothing leaks before the teacher publishes.
  await student.goto('/results');
  await expect(student.getByRole('row').filter({ hasText: title })).toContainText('Not out yet');

  // Aman could still start, so the teacher closes the exam before publishing.
  await expect(teacher.getByRole('button', { name: /^Publish/ })).toBeDisabled();
  expect((await api.patch(`/api/exams/${examId}/active`, { data: { isActive: false } })).ok()).toBe(true);
  await teacher.reload();
  await teacher.getByRole('button', { name: /^Publish/ }).click();
  await teacher.getByRole('dialog').getByRole('button', { name: /^Publish/ }).click();
  await expect(teacher.getByRole('button', { name: /^Unpublish/ })).toBeVisible();

  await student.getByRole('button', { name: /^Notifications, \d+ unread/ }).click();
  await student.getByRole('button', { name: new RegExp(`Results are out: ${title}`) }).click();
  await expect(student.getByText('10 of 30 marks')).toBeVisible();
  await expect(student.getByText('Not passed')).toBeVisible();
  await expect(student.getByLabel('Your code')).toContainText('+ 2');
  expect(await student.content()).not.toContain('-14'); // the hidden test stays hidden
  await student.waitForTimeout(400);
  await student.screenshot({ path: 'test-results/screens/cycle-result.png', fullPage: true });
  await teacher.waitForTimeout(400);
  await teacher.screenshot({ path: 'test-results/screens/cycle-marksheet.png', fullPage: true });

  expect(errors).toEqual([]);
  await teacherContext.close();
  await studentContext.close();
});
