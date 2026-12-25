import type { TestCaseDto } from '../../api/types';

// Same limits as the API (Features/Exams/TestCases.cs).
export const MAX_TESTS = 20;
const MAX_CHARS = 10_000;

// A question's first test starts as a sample: students need at least one example.
export const newTest = (existing: TestCaseDto[]): TestCaseDto => ({ input: '', expected: '', isSample: existing.length === 0, weight: 1 });

export interface TestCaseError { index: number; field: 'input' | 'expected' | 'weight'; message: string }

// The first problem, or null. An empty weight box is NaN. Inputs and outputs are never trimmed: their whitespace counts.
export function testCaseError(tests: TestCaseDto[]): TestCaseError | null {
  for (const [index, t] of tests.entries()) {
    if (!t.expected.trim()) return { index, field: 'expected', message: 'Enter the expected output.' };
    for (const field of ['input', 'expected'] as const)
      if (t[field].length > MAX_CHARS) return { index, field, message: 'Use up to 10,000 characters.' };
    if (!Number.isInteger(t.weight) || t.weight < 1 || t.weight > 100) return { index, field: 'weight', message: 'Use 1 to 100.' };
  }
  return null;
}

export const marksError = (marks: string): string | null => {
  const n = Number(marks);
  return Number.isInteger(n) && n >= 1 && n <= 1000 ? null : 'Enter whole marks from 1 to 1000.';
};

export const textError = (text: string): string | null =>
  !text.trim() ? 'Write the question.' : text.trim().length > MAX_CHARS ? 'Use up to 10,000 characters.' : null;

// One line that says where the problem is, e.g. "Question 2, test 1: Enter the expected output."
// Questions left blank are dropped on save, so one that already has tests is worth stopping for.
export function questionError(name: string, q: { text: string; marks: string; testCases: TestCaseDto[] }): string | null {
  if (!q.text.trim() && q.testCases.length === 0) return null;
  const own = textError(q.text) ?? marksError(q.marks);
  if (own) return `${name}: ${own}`;
  const test = testCaseError(q.testCases);
  return test && `${name}, test ${test.index + 1}: ${test.message}`;
}
