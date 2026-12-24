import { expect, test, type Page } from '@playwright/test';
import { signIn } from './helpers';

const HEADER = 'Username,Full name,Email,Password,PIN,Role,Department,Year,Batch';
const csv = (...rows: string[]) => ({ name: 'te-a1.csv', mimeType: 'text/csv', buffer: Buffer.from(`\uFEFF${[HEADER, ...rows].join('\r\n')}\r\n`) });
const open = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click();
const SECRET = 'First-pass7';

test('an admin imports a batch, then manages one of them', async ({ page, browser }) => {
  const tag = `i${Date.now()}`;
  const row = (n: number, batch = 'a1') => `${tag}.${n},"Kulkarni, Asha ${n}",,${SECRET},0042,student,computer engineering,TE,${batch}`;
  await signIn(page, 'superadmin', 'Admin@123');
  await open(page, 'People');
  await page.getByRole('link', { name: 'Import from CSV' }).click();

  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download template' }).click();
  expect((await download).suggestedFilename()).toBe('secucode-people.csv');

  // A bad batch and a repeated username: nobody may be added, and both rows say why.
  await page.getByLabel('Choose a CSV file').setInputFiles(csv(row(1), row(2, 'Z9'), row(3), row(3)));
  await expect(page.getByText('3 rows need fixing')).toBeVisible();
  await expect(page.getByText('There is no batch with that name.')).toBeVisible();
  await expect(page.getByText('This username is in the file more than once.')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Import 4 people' })).toBeDisabled();
  expect(await page.content()).not.toContain(SECRET);

  await page.getByRole('button', { name: 'Choose the corrected file' }).click();
  await page.getByLabel('Choose a CSV file').setInputFiles(csv(row(1), row(2), row(3)));
  await expect(page.getByText('3 people, no problems found.')).toBeVisible();
  await page.getByRole('button', { name: 'Import 3 people' }).click();
  await expect(page.getByText('3 people added')).toBeVisible();
  expect(await page.content()).not.toContain(SECRET);

  await page.getByRole('link', { name: 'See people' }).click();
  await page.getByLabel('Search').fill(tag);
  await expect(page.getByText('3 people', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Kulkarni, Asha 1' }).click();
  await expect(page.getByText('Computer Engineering · TE · A1')).toBeVisible();
  await page.getByLabel('Full name').fill('Asha Kulkarni');
  await page.getByRole('button', { name: 'Save details' }).click();
  await expect(page.getByRole('heading', { name: 'Asha Kulkarni' })).toBeVisible();

  // The student signs in with what was in the file, and changes both secrets.
  const student = await browser.newPage();
  await signIn(student, `${tag}.1`, SECRET);
  await open(student, 'Settings');
  const password = student.locator('form').filter({ hasText: 'Change password' });
  await password.getByLabel('Current password').fill('not-it');
  await password.getByLabel('New password').fill('Second-pass8');
  await password.getByRole('button', { name: 'Change password' }).click();
  await expect(password.getByText("That isn't your current password.")).toBeVisible();
  await password.getByLabel('Current password').fill(SECRET);
  await password.getByRole('button', { name: 'Change password' }).click();
  await expect(password.getByText('Password changed.')).toBeVisible();
  await expect(password.getByLabel('New password')).toHaveValue('');
  const pin = student.locator('form').filter({ hasText: 'Change PIN' });
  await pin.getByLabel('Current password').fill('Second-pass8');
  await pin.getByLabel('New PIN').fill('9081');
  await pin.getByRole('button', { name: 'Change PIN' }).click();
  await expect(pin.getByText('PIN changed.')).toBeVisible();
  await student.reload(); // the new session was stored
  await expect(student.getByRole('heading', { name: 'Settings' })).toBeVisible();

  await page.getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
  await expect(page.getByText('Asha Kulkarni was deactivated.')).toBeVisible();
  await page.getByRole('button', { name: 'Activate' }).click();
  await expect(page.getByText('Asha Kulkarni can sign in again.')).toBeVisible();
  await page.getByRole('link', { name: '← People' }).click();
  await expect(page.getByLabel('Search')).toHaveValue(tag); // the list is as it was left
});

test('an admin adds a teacher and changes their roles', async ({ page }) => {
  const username = `t${Date.now()}`;
  await signIn(page, 'superadmin', 'Admin@123');
  await open(page, 'People');
  await page.getByRole('link', { name: 'Add person' }).click();
  await page.getByLabel('Full name').fill('Meera Joshi');
  await page.getByLabel('Role').selectOption({ label: 'Faculty' });
  await page.getByLabel('Department').selectOption({ label: 'Computer Engineering' });
  await page.getByLabel('Username').fill('superadmin');
  await page.getByLabel('First password').fill('Teach@123');
  await page.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByText("The username 'superadmin' is taken.")).toBeVisible();
  await page.getByLabel('Username').fill(username);
  await page.getByRole('button', { name: 'Add person' }).click();
  await expect(page.getByText('Meera Joshi was added.')).toBeVisible();

  await page.getByRole('button', { name: 'Add role' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Role').getByRole('option', { name: 'Student' })).toHaveCount(0);
  await dialog.getByLabel('Role').selectOption({ label: 'HOD' });
  await dialog.getByLabel('Department').selectOption({ label: 'Mechanical Engineering' });
  await dialog.getByLabel('Until (optional)').fill('2030-06-30');
  await dialog.getByRole('button', { name: 'Add role' }).click();
  await expect(page.getByText('Role added.')).toBeVisible();
  await expect(page.getByText(/^Until .*2030/)).toBeVisible();

  const hod = 'HOD, Mechanical Engineering';
  await page.getByRole('button', { name: `Change dates of ${hod}` }).click();
  await dialog.getByLabel('From (optional)').fill('2031-01-01'); // after the end
  await dialog.getByRole('button', { name: 'Save dates' }).click();
  await expect(dialog.getByText('End date must be on or after the start date.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: `Remove ${hod}` }).click();
  await dialog.getByRole('button', { name: 'Remove role' }).click();
  await expect(page.getByText('Role removed.')).toBeVisible();
  await expect(page.getByText('Mechanical Engineering')).toHaveCount(0);

  await page.getByRole('button', { name: 'Reset password' }).click();
  await dialog.getByLabel('New password').fill('Another@1');
  await dialog.getByRole('button', { name: 'Reset password' }).click();
  await expect(page.getByText(/^Password reset\./)).toBeVisible();
});

test('an admin builds a role', async ({ page }) => {
  const name = `Lab in-charge ${Date.now()}`;
  await signIn(page, 'superadmin', 'Admin@123');
  await open(page, 'Roles');
  await page.getByRole('link', { name: /^Super Admin/ }).click();
  await expect(page.getByRole('radio', { name: 'Grade: In scope' })).toBeDisabled();

  await page.getByRole('button', { name: 'New role' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Rank').fill('350');
  await dialog.getByRole('button', { name: 'Create role' }).click();
  await expect(page.getByRole('heading', { name })).toBeVisible();

  await page.getByRole('radio', { name: 'See results: In scope' }).check();
  await page.getByRole('radio', { name: 'Grade: Own exams' }).check();
  await expect(page.getByText('2 permissions changed')).toBeVisible();
  await page.getByRole('link', { name: /^HOD/ }).click(); // unsaved changes are not thrown away silently
  await dialog.getByRole('button', { name: 'Keep editing' }).click();
  await page.getByRole('button', { name: 'Save permissions' }).click();
  await expect(page.getByText('permissions changed')).toBeHidden();
  await page.reload();
  await expect(page.getByRole('radio', { name: 'Grade: Own exams' })).toBeChecked();

  await page.getByRole('button', { name: 'Edit role' }).click();
  await dialog.getByLabel('Name').fill(`${name} 2`);
  await dialog.getByRole('button', { name: 'Save role' }).click();
  await expect(page.getByRole('heading', { name: `${name} 2` })).toBeVisible();
  await page.getByRole('button', { name: 'Delete' }).click();
  await dialog.getByRole('button', { name: 'Delete role' }).click();
  await expect(page.getByRole('link', { name: new RegExp(name) })).toHaveCount(0);
});

test('an admin sets up the college lists and rules', async ({ page }) => {
  const lab = `Lab ${Date.now()}`;
  await signIn(page, 'superadmin', 'Admin@123');
  await open(page, 'College setup');
  await page.getByRole('tab', { name: 'Rooms' }).click();
  await page.getByLabel('New room').fill(lab);
  await page.getByLabel('Seats (optional)').fill('40');
  await page.getByRole('button', { name: 'Add room' }).click();
  const row = page.getByRole('row').filter({ hasText: lab });
  await expect(row).toContainText('40');
  await expect(page.getByLabel('New room')).toHaveValue('');
  await row.getByRole('button', { name: `Edit ${lab}` }).click();
  await page.getByRole('dialog').getByLabel('Seats (optional)').fill('36');
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
  await expect(row).toContainText('36');
  await row.getByRole('button', { name: `Delete ${lab}` }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete room' }).click();
  await expect(row).toHaveCount(0);

  await page.getByRole('tab', { name: 'Departments' }).click();
  await page.getByRole('button', { name: 'Delete Computer Engineering' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete department' }).click();
  await expect(page.getByRole('dialog').getByText(/still use this department/)).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

  await page.getByRole('tab', { name: 'Exam rules' }).click();
  const reopen = page.getByRole('switch', { name: 'Allow reopening attempts' });
  await page.getByText('Allow reopening attempts').click();
  await expect(reopen).not.toBeChecked();
  await expect(reopen).toBeEnabled();
  await page.reload();
  await expect(reopen).not.toBeChecked();
  await page.getByText('Allow reopening attempts').click();
  await expect(reopen).toBeChecked();
});

test('an HOD is offered only what an HOD may do', async ({ page }) => {
  await signIn(page, 'hod.cse', 'Hod@123');
  await expect(page.getByRole('link', { name: 'Roles', exact: true })).toHaveCount(0);
  await open(page, 'People');
  await page.getByRole('link', { name: 'Add person' }).click();
  const options = page.getByLabel('Role').getByRole('option');
  await expect(options.filter({ hasText: 'Faculty' })).toHaveCount(1);
  await expect(options.filter({ hasText: /^(HOD|Principal|Super Admin)$/ })).toHaveCount(0);
});

// Pictures for a human to check. Not assertions about pixels.
for (const scheme of ['light', 'dark'] as const)
  test(`admin screens in ${scheme}`, async ({ page }) => {
    const shot = async (name: string) => {
      for (const width of [1366, 900]) {
        await page.setViewportSize({ width, height: 860 });
        await page.waitForTimeout(350); // let the entry animation finish
        await page.screenshot({ path: `test-results/screens/admin-${name}-${width}-${scheme}.png`, fullPage: true });
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${name} at ${width} px scrolls sideways`).toBe(true);
      }
      await page.setViewportSize({ width: 1366, height: 860 });
    };
    await page.emulateMedia({ colorScheme: scheme });
    await signIn(page, 'superadmin', 'Admin@123');
    await open(page, 'People');
    await expect(page.getByRole('link', { name: 'Neha Sharma' })).toBeVisible();
    await shot('people');
    await page.getByRole('link', { name: 'Dr. Asha Kulkarni' }).click();
    await expect(page.getByRole('heading', { name: 'Sign-in' })).toBeVisible();
    await shot('person');
    await page.getByRole('button', { name: 'Add role' }).click();
    await page.getByRole('dialog').getByLabel('Role').selectOption({ label: 'Class Coordinator' });
    await shot('person-add-role');
    await page.keyboard.press('Escape');
    await page.getByRole('link', { name: '← People' }).click();
    await page.getByRole('link', { name: 'Add person' }).click();
    await page.getByLabel('Role').selectOption({ label: 'Student' });
    await shot('person-new');
    await page.getByRole('link', { name: '← People' }).click();
    await page.getByRole('link', { name: 'Import from CSV' }).click();
    await shot('import');
    const good = (n: number) => `22ce${n},Student Number ${n},s${n}@college.edu,${SECRET},1234,Student,Computer Engineering,TE,A1`;
    await page.getByLabel('Choose a CSV file').setInputFiles(csv(good(101), '22 ce 102,,wrong,abc,12,Student,Computer Engineering,TE,A7',
      `asha,Kulkarni, Asha,a@b.c,${SECRET},1234,Student,Computer Engineering,TE,A1`, good(104), 'principal,Dr. S. Rao,,Principal@1,,Student,,,'));
    await expect(page.getByText('3 rows need fixing')).toBeVisible();
    await page.getByLabel('Show the rows without problems too').check();
    await shot('import-problems');
    await page.getByRole('button', { name: 'Choose the corrected file' }).click();
    await page.getByLabel('Choose a CSV file').setInputFiles(csv(...Array.from({ length: 24 }, (_, i) => good(101 + i))));
    await expect(page.getByText('24 people, no problems found.')).toBeVisible();
    await shot('import-ready');
    await open(page, 'Roles');
    await page.getByRole('link', { name: /^Faculty/ }).click();
    await page.getByRole('radio', { name: 'Grade: In scope' }).check();
    await shot('roles');
    await page.getByRole('button', { name: 'Discard' }).click();
    await page.getByRole('button', { name: 'Edit role' }).click();
    await shot('role-edit');
    await page.keyboard.press('Escape');
    await open(page, 'College setup');
    await shot('college');
    await page.getByRole('tab', { name: 'Rooms' }).click();
    await shot('college-rooms');
    await page.getByRole('tab', { name: 'Exam rules' }).click();
    await shot('college-rules');
    await open(page, 'Settings');
    await shot('settings');
  });
