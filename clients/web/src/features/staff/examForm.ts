import type { ExamDto, ExamMode, ExamRequest, TestCaseDto } from '../../api/types';
import { questionError } from '../questions/testCases';

export interface QuestionDraft { key: string; id: number | null; text: string; marks: string; testCases: TestCaseDto[]; bankQuestionId: number | null }

// Form state is strings (what the inputs hold); toRequest converts once, on save.
export interface ExamForm {
  title: string;
  startsAt: string; // datetime-local value, local time
  endsAt: string;
  durationMinutes: string;
  mode: ExamMode;
  isActive: boolean;
  branchId: string;
  classId: string;
  batchId: string;
  subjectId: string;
  roomId: string;
  invigilatorId: string;
  passPercent: string;
  version: string | null; // of the exam as loaded, so saving can't undo someone else's change
  allowQuestionEditAfterAttempts: boolean;
  allowAttemptReset: boolean;
  allowAttemptReopen: boolean;
  allowTimeExtension: boolean;
  questions: QuestionDraft[];
}

export type FormErrors = Partial<Record<keyof ExamForm, string>>;

const pad = (n: number) => String(n).padStart(2, '0');

export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// "2026-11-02T10:00" without an offset is local time by the JS spec.
export const fromLocalInput = (value: string) => new Date(value).toISOString();

let nextKey = 0;
export const newQuestion = (text = '', id: number | null = null, more: Partial<QuestionDraft> = {}): QuestionDraft =>
  ({ key: `q${nextKey++}`, id, text, marks: '10', testCases: [], bankQuestionId: null, ...more });

export function emptyForm(now = new Date()): ExamForm {
  const start = new Date(now);
  start.setMinutes(0, 0, 0);
  start.setHours(start.getHours() + 1);
  const end = new Date(start.getTime() + 2 * 3_600_000);
  return {
    title: '', startsAt: toLocalInput(start.toISOString()), endsAt: toLocalInput(end.toISOString()), durationMinutes: '60',
    mode: 'DesktopOnly', isActive: true, branchId: '', classId: '', batchId: '',
    subjectId: '', roomId: '', invigilatorId: '', passPercent: '40', version: null,
    allowQuestionEditAfterAttempts: true, allowAttemptReset: true, allowAttemptReopen: true, allowTimeExtension: true,
    questions: [newQuestion()],
  };
}

const idText = (v: number | null) => (v === null ? '' : String(v));

export function formFromExam(e: ExamDto): ExamForm {
  return {
    title: e.title, startsAt: toLocalInput(e.startsAt), endsAt: toLocalInput(e.endsAt), durationMinutes: String(e.durationMinutes),
    mode: e.mode, isActive: e.isActive, branchId: String(e.branchId), classId: idText(e.classId), batchId: idText(e.batchId),
    subjectId: idText(e.subjectId), roomId: idText(e.roomId), invigilatorId: idText(e.invigilatorId), passPercent: String(e.passPercent), version: e.version,
    allowQuestionEditAfterAttempts: e.allowQuestionEditAfterAttempts, allowAttemptReset: e.allowAttemptReset,
    allowAttemptReopen: e.allowAttemptReopen, allowTimeExtension: e.allowTimeExtension,
    questions: [...(e.questions ?? [])].sort((a, b) => a.sortOrder - b.sortOrder).map(q => newQuestion(q.text, q.id, { marks: String(q.marks), testCases: q.testCases ?? [], bankQuestionId: q.bankQuestionId })),
  };
}

export function validate(f: ExamForm): FormErrors {
  const errors: FormErrors = {};
  if (!f.title.trim()) errors.title = 'Enter a title.';
  if (!f.startsAt || !f.endsAt) errors.endsAt = 'Enter the start and end.';
  else if (new Date(f.endsAt) <= new Date(f.startsAt)) errors.endsAt = 'The end must be after the start.';
  const minutes = Number(f.durationMinutes);
  if (!Number.isInteger(minutes) || minutes <= 0) errors.durationMinutes = 'Enter a whole number of minutes above 0.';
  const pass = Number(f.passPercent);
  if (f.passPercent.trim() === '' || !Number.isInteger(pass) || pass < 0 || pass > 100) errors.passPercent = 'Enter a whole number from 0 to 100.';
  if (!f.branchId) errors.branchId = 'Choose a department.';
  const questions = f.questions.some(q => q.text.trim())
    ? f.questions.map((q, i) => questionError(`Question ${i + 1}`, q)).find(Boolean)
    : 'Add at least one question.';
  if (questions) errors.questions = questions;
  return errors;
}

const optionalId = (v: string) => (v ? Number(v) : null);

export function toRequest(f: ExamForm): ExamRequest {
  return {
    title: f.title.trim(), startsAt: fromLocalInput(f.startsAt), endsAt: fromLocalInput(f.endsAt),
    durationMinutes: Number(f.durationMinutes), mode: f.mode, isActive: f.isActive,
    branchId: Number(f.branchId), classId: optionalId(f.classId), batchId: optionalId(f.batchId),
    subjectId: optionalId(f.subjectId), roomId: optionalId(f.roomId), invigilatorId: optionalId(f.invigilatorId), passPercent: Number(f.passPercent), version: f.version,
    allowQuestionEditAfterAttempts: f.allowQuestionEditAfterAttempts, allowAttemptReset: f.allowAttemptReset,
    allowAttemptReopen: f.allowAttemptReopen, allowTimeExtension: f.allowTimeExtension,
    questions: f.questions.filter(q => q.text.trim()).map(q => ({
      id: q.id, text: q.text.trim(), marks: Number(q.marks), testCases: q.testCases, bankQuestionId: q.bankQuestionId,
    })),
  };
}

export function move<T>(list: T[], index: number, delta: -1 | 1): T[] {
  const to = index + delta;
  if (to < 0 || to >= list.length) return list;
  const copy = [...list];
  [copy[index], copy[to]] = [copy[to], copy[index]];
  return copy;
}

export interface DateRange { from: string; to: string } // yyyy-mm-dd, local

const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export function dateRangeDefaults(now = new Date()): DateRange {
  const from = new Date(now);
  from.setDate(from.getDate() - 7);
  const to = new Date(now);
  to.setDate(to.getDate() + 30);
  return { from: day(from), to: day(to) };
}

export function rangeQuery(r: DateRange): string {
  return new URLSearchParams({
    from: new Date(`${r.from}T00:00`).toISOString(),
    to: new Date(`${r.to}T23:59:59.999`).toISOString(),
  }).toString();
}
