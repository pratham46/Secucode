import { describe, expect, it } from 'vitest';
import type { MeResponse, TestCaseDto } from '../../api/types';
import { Session } from '../../auth/session';
import { newQuestion } from '../staff/examForm';
import { addFromBank, bankDepartments, bankQuery, draftFrom, emptyDraft, toBankRequest, validateDraft, withFilter, type BankQuestionDto } from './bank';
import { questionError, testCaseError } from './testCases';

const test = (more: Partial<TestCaseDto> = {}): TestCaseDto => ({ input: '1', expected: '1', isSample: false, weight: 1, ...more });
const bankQuestion: BankQuestionDto = {
  id: 7, title: 'Sum', text: 'Add two numbers.', branchId: 1, subjectId: null, difficulty: 'Medium', marks: 25,
  testCases: [test({ input: ' 2\n3 \n', expected: ' 5\n', isSample: true })], ownerId: 3, ownerName: 'P', usedInExams: 2, canEdit: true,
};
const copyOfBank = { id: null, text: 'Add two numbers.', marks: '25', testCases: bankQuestion.testCases, bankQuestionId: 7 };

describe('adding from the bank', () => {
  it('replaces the single blank starter question of a new exam', () => {
    expect(addFromBank([newQuestion()], [bankQuestion])).toMatchObject([copyOfBank]);
    expect(addFromBank([newQuestion()], [])).toHaveLength(1);
  });

  it('never replaces anything already typed or saved', () => {
    for (const mine of [newQuestion('Mine'), newQuestion('', null, { testCases: [test()] }), newQuestion('', 5)])
      expect(addFromBank([mine], [bankQuestion])).toEqual([mine, expect.objectContaining(copyOfBank)]);
    const two = [newQuestion(), newQuestion()];
    expect(addFromBank(two, [bankQuestion]).slice(0, 2)).toEqual(two);
  });

  it('gives every copy its own key', () => {
    const copies = addFromBank([newQuestion()], [bankQuestion, bankQuestion]);
    expect(new Set(copies.map(q => q.key)).size).toBe(2);
  });
});

describe('test cases', () => {
  it('points at the first problem', () => {
    expect(testCaseError([test(), test({ expected: ' \n' })])).toMatchObject({ index: 1, field: 'expected' });
    expect(testCaseError([test({ weight: NaN })])).toMatchObject({ index: 0, field: 'weight' });
    expect(testCaseError([test({ weight: 1.5 })])).toMatchObject({ field: 'weight' });
    expect(testCaseError([test({ weight: 101 })])).toMatchObject({ field: 'weight' });
    expect(testCaseError([test({ input: 'x'.repeat(10_001) })])).toMatchObject({ field: 'input' });
    expect(testCaseError([test({ input: '' })])).toBeNull();
  });

  it('says which question of an exam is wrong', () => {
    const q = { text: 'Q', marks: '10', testCases: [test()] };
    expect(questionError('Question 2', q)).toBeNull();
    expect(questionError('Question 2', { ...q, testCases: [test({ expected: '' })] })).toBe('Question 2, test 1: Enter the expected output.');
    expect(questionError('Question 2', { ...q, marks: '0' })).toBe('Question 2: Enter whole marks from 1 to 1000.');
    expect(questionError('Question 2', { ...q, text: ' ' })).toBe('Question 2: Write the question.'); // its tests would be lost
    expect(questionError('Question 2', { text: ' ', marks: '', testCases: [] })).toBeNull(); // left blank: dropped on save
  });
});

describe('bank question form', () => {
  it('round-trips a question and keeps the whitespace of its tests', () => {
    const { title, text, branchId, subjectId, difficulty, marks, testCases } = bankQuestion;
    expect(toBankRequest(draftFrom(bankQuestion))).toEqual({ title, text, branchId, subjectId, difficulty, marks, testCases });
    expect(validateDraft(draftFrom(bankQuestion))).toEqual({});
  });

  it('explains what is missing', () => {
    expect(Object.keys(validateDraft({ ...emptyDraft(), marks: '', testCases: [test({ expected: '' })] }))).toEqual(['title', 'text', 'branchId', 'marks', 'testCases']);
  });
});

describe('bank filters', () => {
  it('goes back to page 1 when a filter changes, and ignores other parameters', () => {
    const params = withFilter(new URLSearchParams('edit=4&page=3&difficulty=Hard'), 'search', 'a b');
    expect(bankQuery(params)).toBe('search=a+b&difficulty=Hard');
    expect(bankQuery(withFilter(params, 'page', '2'))).toBe('search=a+b&difficulty=Hard&page=2');
    expect(bankQuery(withFilter(params, 'difficulty', ''))).toBe('search=a+b');
  });

  it('offers only the departments the permission covers', () => {
    const branches = [{ id: 1, name: 'CSE', capacity: null }, { id: 2, name: 'Mech', capacity: null }];
    const session = (branchId: number | null) => new Session({
      capabilities: [
        { capability: 'ManageQuestionBank', reach: 'OwnOnly', scope: { branchId, classId: null, batchId: null }, roleName: 'Faculty' },
        { capability: 'CreateExams', reach: 'InScope', scope: { branchId: 2, classId: null, batchId: null }, roleName: 'Faculty' },
      ],
    } as unknown as MeResponse);
    expect(bankDepartments(session(1), branches).map(b => b.id)).toEqual([1]);
    expect(bankDepartments(session(null), branches).map(b => b.id)).toEqual([1, 2]);
  });
});
