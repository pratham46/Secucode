import { expect, test, type Page } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { apiAs, signIn } from './helpers';

const FACULTY = ['faculty.cse', 'Faculty@123'] as const;
const HOD = ['hod.cse', 'Hod@123'] as const;

async function addToBank(who: readonly [string, string], title: string, more: Record<string, unknown> = {}) {
  const api = await apiAs(...who);
  const branches = (await (await api.get('/api/branches')).json()) as { id: number; name: string }[];
  const res = await api.post('/api/question-bank', {
    data: {
      title, text: `Read two numbers and print their sum. (${title})`, branchId: branches.find(b => b.name === 'Computer Engineering')!.id,
      subjectId: null, difficulty: 'Medium', marks: 20, testCases: [{ input: '2\n3', expected: '5', isSample: true, weight: 1 }, { input: '-4\n4', expected: '0', isSample: false, weight: 3 }], ...more,
    },
  });
  expect(res.status()).toBe(201);
}

async function openBank(page: Page) {
  await page.getByRole('link', { name: 'Question bank' }).click();
  await expect(page.getByRole('heading', { name: 'Question bank' })).toBeVisible();
}

test('a teacher writes a question, tries a solution before saving, and finds it in the bank', async ({ page }) => {
  const title = `Double it ${Date.now()}`;
  await signIn(page, ...FACULTY);
  await openBank(page);
  await page.getByRole('link', { name: 'New question' }).first().click();

  await page.getByRole('button', { name: 'Save question' }).click(); // refused, and it goes to the first problem
  await expect(page.getByLabel('Title')).toBeFocused();
  await expect(page.getByText('Enter a title.')).toBeVisible();

  await page.getByLabel('Title').fill(title);
  await page.getByLabel('Question', { exact: true }).fill('Read lines of numbers until the end. Print each one doubled.');
  await page.getByLabel('Difficulty').selectOption('Hard');
  await page.getByLabel('Marks').fill('15');
  await page.getByRole('button', { name: 'Add test case' }).click();
  await expect(page.getByLabel('Test 1 input')).toBeFocused(); // typing can go on without the mouse
  await page.keyboard.type('1\n2');
  await page.keyboard.press('Tab');
  await page.keyboard.type('2\n4');
  await expect(page.getByLabel('Test 1 is a sample')).toBeChecked();
  await page.getByRole('button', { name: 'Add test case' }).click();
  await page.getByLabel('Test 2 input').fill('  5');
  await page.getByLabel('Test 2 expected output').fill('11');
  await page.getByLabel('Test 2 weight').fill('3');

  await page.getByRole('button', { name: 'Add test case' }).click();
  await page.getByRole('button', { name: 'Remove test 3' }).click();
  await expect(page.getByRole('button', { name: 'Add test case' })).toBeFocused(); // not lost with the row

  await page.getByLabel('Solution').click();
  await page.keyboard.type('import sys\nfor line in sys.stdin: print(int(line) * 2)');
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.getByText('1 of 2 tests passed')).toBeVisible(); // nothing is saved yet
  await page.getByLabel('Test 2 expected output').fill('10');
  await expect(page.getByText("You've made changes since this run.")).toBeVisible();
  await page.getByRole('button', { name: 'Run tests' }).click();
  await expect(page.getByText('2 of 2 tests passed')).toBeVisible();

  if (spawnSync('g++', ['--version']).status !== 0) {
    await page.getByLabel('Language').selectOption('C++');
    await page.getByRole('button', { name: 'Run tests' }).click();
    await expect(page.getByRole('alert')).toContainText('is not installed on the server');
  }

  await page.getByRole('link', { name: 'Exams' }).click(); // unsaved: asks first
  await page.getByRole('button', { name: 'Stay' }).click();
  await page.getByRole('button', { name: 'Save question' }).click();
  await expect(page.getByRole('row').filter({ hasText: title })).toContainText('Hard');

  await page.getByRole('link', { name: title }).click();
  await expect(page.getByLabel('Test 2 input')).toHaveValue('  5');
  await page.getByLabel('Marks').fill('25');
  await page.getByRole('button', { name: 'Save question' }).click();
  const row = page.getByRole('row').filter({ hasText: title });
  await expect(row).toContainText('25');

  await page.getByRole('link', { name: title }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('heading', { name: 'Question bank' })).toBeVisible();
  await expect(row).toHaveCount(0);
});

test("a colleague's question can be used and tried, but not changed", async ({ page }) => {
  const title = `From the HOD ${Date.now()}`;
  await addToBank(HOD, title);
  await signIn(page, ...FACULTY);
  await openBank(page);
  await page.getByLabel('Search').fill(title);
  await expect(page).toHaveURL(/search=/);
  await page.getByRole('link', { name: title }).click();
  await expect(page.getByText('This question belongs to Dr. Asha Kulkarni.')).toBeVisible();
  await expect(page.getByLabel('Title')).not.toBeEditable();
  await expect(page.getByLabel('Test 1 input')).not.toBeEditable();
  await expect(page.getByRole('button', { name: 'Save question' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Run tests' })).toBeEnabled();
  await page.getByRole('button', { name: 'Back to the bank' }).click();
  await expect(page.getByLabel('Search')).toHaveValue(title); // back to the same list
});

test('bank questions are copied into an exam without touching the ones already typed', async ({ page }) => {
  const stamp = Date.now();
  await addToBank(FACULTY, `Pick A ${stamp}`);
  await addToBank(FACULTY, `Pick B ${stamp}`, { marks: 5, testCases: [] });
  await signIn(page, ...FACULTY);
  await page.getByRole('button', { name: 'New exam' }).click();

  const picker = page.getByRole('dialog', { name: 'Add from the question bank' });
  await page.getByRole('button', { name: 'Add from bank' }).click();
  await expect(picker.getByLabel('Search')).toBeFocused();
  await picker.getByLabel('Search').fill(`Pick A ${stamp}`);
  await page.keyboard.press('Enter'); // must not submit the exam around it
  await picker.getByLabel(`Pick A ${stamp}`).check();
  await picker.getByLabel('Search').fill(String(stamp)); // the choice survives another search
  await expect(picker.getByLabel(`Pick B ${stamp}`)).toBeVisible();
  await expect(picker.getByLabel(`Pick A ${stamp}`)).toBeChecked();
  await picker.getByRole('button', { name: 'Add 1 question' }).click();
  await expect(page.getByRole('button', { name: 'Add from bank' })).toBeFocused();
  await expect(page.getByLabel('Question 1', { exact: true })).toHaveValue(new RegExp(`Pick A ${stamp}`)); // took the blank starter's place
  await expect(page.getByLabel('Question 2', { exact: true })).toHaveCount(0);
  await expect(page.getByText('Enter a title.')).toHaveCount(0);

  await page.getByLabel('Question 1', { exact: true }).fill('My own words');
  await page.getByLabel('Question 1 marks').fill('30');
  await page.getByRole('button', { name: 'Add from bank' }).click();
  await expect(picker.getByText('In this exam')).toBeVisible();
  await picker.getByLabel(`Pick B ${stamp}`).check();
  await picker.getByRole('button', { name: 'Add 1 question' }).click();
  await expect(page.getByLabel('Question 1', { exact: true })).toHaveValue('My own words');
  await expect(page.getByLabel('Question 2 marks')).toHaveValue('5');

  await page.getByText('2 test cases, 1 sample').click();
  await page.getByLabel('Question 1, test 2 expected output').fill('');
  await page.getByLabel('Title').fill(`Exam ${stamp}`);
  await page.getByLabel('Department').selectOption({ label: 'Computer Engineering' });
  await page.getByRole('button', { name: 'Save exam' }).click();
  await expect(page.getByRole('alert')).toHaveText('Question 1, test 2: Enter the expected output.');
  await page.getByLabel('Question 1, test 2 expected output').fill('0');
  await page.getByRole('button', { name: 'Save exam' }).click();

  await page.getByRole('row').filter({ hasText: `Exam ${stamp}` }).getByRole('button', { name: 'Edit' }).click();
  await expect(page.getByLabel('Question 1 marks')).toHaveValue('30');
  await expect(page.getByLabel('Question 1, test 1 input')).toHaveValue('2\n3');
  await openBank(page);
  await expect(page.getByRole('row').filter({ hasText: `Pick A ${stamp}` })).toContainText('1 exam');
});

// Screenshots for a human to check, light and dark, wide and narrow.
for (const scheme of ['light', 'dark'] as const) {
  test(`question bank screens in ${scheme}`, async ({ page }) => {
    const shot = async (name: string, fullPage = true) => {
      for (const width of [1366, 900]) {
        await page.setViewportSize({ width, height: 860 });
        await page.waitForTimeout(250); // the menu and dialogs slide
        await page.screenshot({ path: `test-results/screens/questions-${name}-${width}-${scheme}.png`, fullPage });
      }
      await page.setViewportSize({ width: 1366, height: 860 });
    };
    await addToBank(FACULTY, 'Sum of two numbers', { difficulty: 'Easy', marks: 10 });
    await addToBank(FACULTY, 'Balanced brackets', { difficulty: 'Hard', marks: 25, text: 'Read a line of brackets. Print Yes if every bracket is closed by the same kind in the right order, otherwise print No.\nThe line has up to 1000 characters.' });
    await addToBank(HOD, 'Explain a race condition', { testCases: [], marks: 5, text: 'Explain, with a short program, what a race condition is.' });
    await page.emulateMedia({ colorScheme: scheme });
    await signIn(page, ...HOD);
    await openBank(page);
    await expect(page.getByRole('table')).toBeVisible();
    await shot('1-bank');
    await page.getByLabel('Search').fill('nothing like this');
    await expect(page.getByText('No question matches')).toBeVisible();
    await shot('2-no-match');
    await page.getByRole('button', { name: 'Clear filters' }).click();

    await page.getByRole('link', { name: 'Sum of two numbers' }).first().click();
    await page.getByLabel('Solution').click();
    await page.keyboard.type('print(abs(int(input())) + int(input()))');
    await page.getByRole('button', { name: 'Run tests' }).click();
    await expect(page.getByText('1 of 2 tests passed')).toBeVisible();
    await shot('3-editor');
    await page.getByRole('button', { name: 'Cancel' }).click();
    await page.getByRole('link', { name: 'New question' }).click();
    await page.getByRole('button', { name: 'Add test case' }).click();
    await page.getByRole('button', { name: 'Save question' }).click();
    await shot('4-errors');
    await page.getByRole('link', { name: 'Exams' }).click();
    await page.getByRole('button', { name: 'Leave' }).click();

    await page.getByRole('button', { name: 'New exam' }).click();
    await page.getByRole('button', { name: 'Add from bank' }).click();
    const picker = page.getByRole('dialog', { name: 'Add from the question bank' });
    await picker.getByLabel('Sum of two numbers').first().check();
    await picker.getByLabel('Balanced brackets').first().check();
    await shot('5-picker', false);
    await picker.getByRole('button', { name: 'Add 2 questions' }).click();
    await page.getByText('2 test cases, 1 sample').first().click();
    await shot('6-exam-editor');
  });
}
