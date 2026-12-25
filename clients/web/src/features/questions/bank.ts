import type { Difficulty, MasterDto, TestCaseDto } from '../../api/types';
import type { Session } from '../../auth/session';
import { newQuestion, type QuestionDraft } from '../staff/examForm';
import { marksError, testCaseError, textError } from './testCases';

export interface BankQuestionDto {
  id: number; title: string; text: string; branchId: number; subjectId: number | null; difficulty: Difficulty; marks: number;
  testCases: TestCaseDto[]; ownerId: number; ownerName: string; usedInExams: number; canEdit: boolean;
}

export const DIFFICULTIES: readonly Difficulty[] = ['Easy', 'Medium', 'Hard'];

export const count = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

// Form state is strings, like the exam editor's.
export interface BankDraft { title: string; text: string; branchId: string; subjectId: string; difficulty: Difficulty; marks: string; testCases: TestCaseDto[] }
export type BankErrors = Partial<Record<keyof BankDraft, string>>;

export const emptyDraft = (branchId = ''): BankDraft =>
  ({ title: '', text: '', branchId, subjectId: '', difficulty: 'Easy', marks: '10', testCases: [] });

export const draftFrom = (q: BankQuestionDto): BankDraft => ({
  title: q.title, text: q.text, branchId: String(q.branchId), subjectId: q.subjectId === null ? '' : String(q.subjectId),
  difficulty: q.difficulty, marks: String(q.marks), testCases: q.testCases,
});

export function validateDraft(d: BankDraft): BankErrors {
  const found: Record<keyof BankErrors, string | null | undefined> = {
    title: !d.title.trim() ? 'Enter a title.' : d.title.trim().length > 200 ? 'Use up to 200 characters.' : null,
    text: textError(d.text),
    branchId: d.branchId ? null : 'Choose a department.',
    subjectId: null,
    difficulty: null,
    marks: marksError(d.marks),
    testCases: testCaseError(d.testCases)?.message,
  };
  return Object.fromEntries(Object.entries(found).filter(([, message]) => message));
}

export const toBankRequest = (d: BankDraft) => ({
  title: d.title.trim(), text: d.text.trim(), branchId: Number(d.branchId), subjectId: d.subjectId ? Number(d.subjectId) : null,
  difficulty: d.difficulty, marks: Number(d.marks), testCases: d.testCases,
});

// The departments whose questions this person can see and add to. The API decides; this only fills the lists.
export function bankDepartments(session: Session, branches: MasterDto[]): MasterDto[] {
  const scopes = session.me.capabilities.filter(c => c.capability === 'ManageQuestionBank').map(c => c.scope.branchId);
  return scopes.includes(null) ? branches : branches.filter(b => scopes.includes(b.id));
}

// Copies go after the questions already there. Only the untouched starter question of a new exam gives up its place.
export function addFromBank(questions: QuestionDraft[], picked: BankQuestionDto[]): QuestionDraft[] {
  const copies = picked.map(q => newQuestion(q.text, null, { marks: String(q.marks), testCases: q.testCases, bankQuestionId: q.id }));
  const [first] = questions;
  const untouched = questions.length === 1 && first.id === null && !first.text.trim() && first.testCases.length === 0;
  return picked.length > 0 && untouched ? copies : [...questions, ...copies];
}

// Filters live in URL parameters, on the page and in the picker. Changing one goes back to page 1.
export type BankFilter = 'search' | 'subjectId' | 'difficulty' | 'branchId' | 'page';
export function withFilter(params: URLSearchParams, name: BankFilter, value: string): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete('page');
  if (value) next.set(name, value);
  else next.delete(name);
  return next;
}

export function bankQuery(params: URLSearchParams): string {
  const names: BankFilter[] = ['search', 'subjectId', 'difficulty', 'branchId', 'page'];
  return new URLSearchParams(names.flatMap(n => (params.get(n) ? [[n, params.get(n)!]] : []))).toString();
}
