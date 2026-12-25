import type { AuditEntryDto } from '../../api/types';
import { formatDateTime } from '../../lib/format';

const ACTIONS: Record<string, string> = {
  'attempt.reset': 'Reset the attempt of', 'attempt.reopen': 'Reopened the attempt of', 'attempt.extend': 'Gave more time to',
  'attempt.grade': 'Changed the marks of', 'attempt.regrade': 'Asked for new marks for',
  'exam.create': 'Created the exam', 'exam.update': 'Changed the exam', 'exam.set_active': 'Switched the exam on or off', 'exam.delete': 'Deleted the exam',
  'exam.extend': 'Gave everyone more time in', 'exam.reschedule': 'Rescheduled the exam', 'exam.regrade': 'Asked for new marks in',
  'exam.publish_results': 'Published the results of', 'exam.unpublish_results': 'Took back the results of',
  'user.create': 'Added the account of', 'user.update': 'Changed the account of', 'user.deactivate': 'Deactivated the account of',
  'user.reset_password': 'Reset the password of', 'user.reset_pin': 'Reset the PIN of', 'assignment.create': 'Gave a role to',
  'assignment.update': 'Changed a role of', 'assignment.delete': 'Removed a role from',
  'role.create': 'Created the role', 'role.update': 'Changed the role', 'role.delete': 'Deleted the role', 'role.grants': 'Changed the permissions of the role',
  'settings.update': 'Changed the college settings',
  'auth.login': 'Signed in', 'auth.login_failed': 'Failed sign-in as',
  'user.change_password': 'Changed their password', 'user.change_pin': 'Changed their PIN', 'user.wrong_password': 'Entered a wrong current password',
};
const VERBS: Record<string, string> = { create: 'Added', update: 'Changed', delete: 'Deleted' };

export const KINDS: Record<string, string> = {
  Exam: 'Exams', Attempt: 'Attempts', User: 'People', RoleAssignment: 'Role assignments', Role: 'Roles', BankQuestion: 'Question bank',
  Branch: 'Departments', Class: 'Years', Batch: 'Batches', Subject: 'Subjects', Room: 'Rooms', SystemSettings: 'College settings',
};
const ONE: Record<string, string> = { Branch: 'department', Class: 'year', Batch: 'batch', Subject: 'subject', Room: 'room', BankQuestion: 'question' };

const parse = (json: string | null): unknown => {
  try { return json === null ? null : JSON.parse(json); } catch { return null; }
};
const nameIn = (json: string | null) => {
  const v = parse(json) as { name?: unknown; title?: unknown; fullName?: unknown } | null;
  const name = v?.title ?? v?.fullName ?? v?.name;
  return typeof name === 'string' ? name : null;
};

// "Reopened the attempt of" + "Asha Rao". The subject is what the entry is about, as it is called now or was called then.
export function describe(e: AuditEntryDto): { action: string; subject: string } {
  const verb = VERBS[e.action.split('.')[1]];
  const action = ACTIONS[e.action] ?? (verb && ONE[e.entityType] ? `${verb} the ${ONE[e.entityType]}` : words(e.action));
  if (['settings.update', 'auth.login', 'user.change_password', 'user.change_pin', 'user.wrong_password'].includes(e.action)) return { action, subject: '' };
  const subject = e.entityName ?? (e.entityType === 'Exam' ? e.examTitle : null) ?? nameIn(e.afterJson) ?? nameIn(e.beforeJson) ?? e.entityId;
  return { action, subject };
}

export interface Change { field: string; before: string | null; after: string | null }
export type NameOf = (key: string, id: number) => string | null; // "branchId", 3 -> "Computer Engineering"

const FIELDS: Record<string, string> = {
  branchId: 'Department', classId: 'Year', batchId: 'Batch', subjectId: 'Subject', roomId: 'Room', invigilatorId: 'Invigilator', roleId: 'Role', userId: 'Person',
  isActive: 'Active', startsAt: 'Starts', endsAt: 'Ends', deadlineAt: 'Deadline', submittedAt: 'Submitted', durationMinutes: 'Duration (minutes)',
  passPercent: 'Pass mark (%)', allowanceMinutes: 'Extra minutes', allowTimeExtension: 'Allow extra time', questions: 'Question', attempts: 'Attempt',
  testCases: 'Test case', tests: 'Test cases', grants: 'Permission', assignments: 'Role',
};
const words = (s: string) => {
  const t = s.replace(/[._]/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
};

function show(value: unknown, key: string, nameOf: NameOf): string {
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (typeof value === 'number') return (key.endsWith('Id') && nameOf(key, value)) || String(value);
  const s = String(value);
  if (/^\d{4}-\d\d-\d\dT/.test(s)) return formatDateTime(s);
  return /^([A-Z][a-z]+){2,}$/.test(s) ? words(s) : s;
}

function flatten(value: unknown, path: string[], nameOf: NameOf, out: Map<string, string>) {
  if (value === null || value === undefined || value === '') return;
  if (typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const parent = path[path.length - 1];
      // "questions" + "0" reads as "Question 1"
      if (Array.isArray(value)) flatten(v, [...path.slice(0, -1), `${parent ?? 'Item'} ${Number(k) + 1}`], nameOf, out);
      else if (k !== 'id') flatten(v, [...path, FIELDS[k] ?? words(k)], nameOf, out);
    }
    return;
  }
  const key = [...path].pop() ?? 'Value';
  const raw = Object.keys(FIELDS).find(k => FIELDS[k] === key) ?? key;
  out.set(path.join(', ') || 'Value', show(value, raw, nameOf));
}

// The fields that differ, in reading order. For something new or deleted, everything it had.
export function changes(e: Pick<AuditEntryDto, 'beforeJson' | 'afterJson'>, nameOf: NameOf = () => null): Change[] {
  const before = new Map<string, string>();
  const after = new Map<string, string>();
  flatten(parse(e.beforeJson), [], nameOf, before);
  flatten(parse(e.afterJson), [], nameOf, after);
  return [...new Set([...before.keys(), ...after.keys()])]
    .map(field => ({ field, before: before.get(field) ?? null, after: after.get(field) ?? null }))
    .filter(c => c.before !== c.after);
}
