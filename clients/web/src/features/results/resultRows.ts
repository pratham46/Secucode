import type { ResultRowDto } from './types';

export type Verdict = 'Passed' | 'Failed' | 'Needs marking' | 'Being marked' | 'Working' | 'Absent' | 'Not started';

// Someone without an attempt is only absent once the exam is over.
export const verdict = (r: ResultRowDto, examOver: boolean): Verdict =>
  r.status === 'Absent' ? (examOver ? 'Absent' : 'Not started')
    : r.status === 'InProgress' ? 'Working'
      : r.passed !== null ? (r.passed ? 'Passed' : 'Failed')
        : r.needsMarking ? 'Needs marking' : 'Being marked';

export type Group = 'all' | 'passed' | 'failed' | 'open' | 'absent';
export const groupOf = (r: ResultRowDto): Exclude<Group, 'all'> =>
  r.status === 'Absent' ? 'absent' : r.passed === null ? 'open' : r.passed ? 'passed' : 'failed';

export type SortKey = 'studentName' | 'percent' | 'strikes' | 'submittedAt';
export interface Sort { key: SortKey; descending: boolean }

const names = new Intl.Collator(undefined, { sensitivity: 'base', numeric: true });

// Rows with nothing to compare (absent, not marked) stay at the bottom in both directions.
export function sortRows(rows: ResultRowDto[], { key, descending }: Sort): ResultRowDto[] {
  const value = (r: ResultRowDto) => (key === 'strikes' && r.attemptId === null ? null : r[key]);
  return [...rows].sort((a, b) => {
    const [x, y] = [value(a), value(b)];
    if (x !== y && (x === null || y === null)) return x === null ? 1 : -1;
    const order = typeof x === 'number' ? x - (y as number) : names.compare(x ?? '', String(y ?? ''));
    return (descending ? -order : order) || names.compare(a.studentName, b.studentName);
  });
}

export function filterRows(rows: ResultRowDto[], search: string, group: Group): ResultRowDto[] {
  const text = search.trim().toLowerCase();
  return rows.filter(r => (group === 'all' || groupOf(r) === group)
    && (r.studentName.toLowerCase().includes(text) || r.username.toLowerCase().includes(text)));
}

// A cell starting with = + - @ (or a tab or line break before one) is run as a formula by Excel; the apostrophe makes it text.
const cell = (v: string | number | null) => {
  if (typeof v === 'number') return String(v);
  const text = /^[\s]*[=+\-@]/.test(v ?? '') || /^[\t\r\n]/.test(v ?? '') ? `'${v}` : (v ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
export const toCsv = (rows: (string | number | null)[][]) => rows.map(r => r.map(cell).join(',')).join('\r\n') + '\r\n';

export const marksheetCsv = (rows: ResultRowDto[], examOver: boolean) => toCsv([
  ['Name', 'Username', 'Marks', 'Out of', 'Percent', 'Result', 'Marked by hand', 'Strikes', 'Submitted'],
  ...rows.map(r => [
    r.studentName, r.username, r.marks, r.marks === null ? null : r.maxMarks, r.percent, verdict(r, examOver), r.overridden ? 'Yes' : '',
    r.attemptId === null ? null : r.strikes, r.submittedAt === null ? null : new Date(r.submittedAt).toLocaleString('sv'), // 2026-12-24 14:05:00, local time
  ]),
]);

export const csvFileName = (title: string) => `${title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80) || 'exam'}-results.csv`;
