import type { Capability, ExamDto, MeResponse, ScopeDto } from '../api/types';

type ExamTarget = Pick<ExamDto, 'createdBy' | 'invigilatorId' | 'branchId' | 'classId' | 'batchId'>;

// Who is signed in and what the UI should offer them. The API stays the authority:
// this only hides actions it would refuse, and a 403 still shows the server's reason.
export class Session {
  constructor(readonly me: MeResponse) {}

  get user() {
    return this.me.user;
  }
  get isStudent(): boolean {
    return this.me.user.assignments.some(a => a.isActive && a.isStudent);
  }
  get canCreateExams(): boolean {
    return this.has('CreateExams');
  }
  get roleNames(): string {
    return [...new Set(this.me.user.assignments.filter(a => a.isActive).map(a => a.roleName))].join(', ');
  }

  // Granted anywhere, at any reach: whether to offer a page at all.
  has(capability: Capability): boolean {
    return this.me.capabilities.some(c => c.capability === capability);
  }
  // Granted for the whole institution (what the masters, settings and role endpoints require).
  hasEverywhere(capability: Capability): boolean {
    return this.me.capabilities.some(c => c.capability === capability && c.reach === 'InScope' && c.scope.branchId === null);
  }

  canManage(exam: ExamTarget): boolean {
    return this.isCreator(exam) || this.grants('ManageExams', exam);
  }
  canViewResults(exam: ExamTarget): boolean {
    return this.isCreator(exam) || exam.invigilatorId === this.me.user.id || this.grants('ViewResults', exam);
  }
  // Everything else on an exam (corrections, evidence, grading, publishing) comes only from the role grid.
  canOnExam(capability: Capability, exam: ExamTarget): boolean {
    return this.grants(capability, exam);
  }

  private isCreator(exam: ExamTarget): boolean {
    return exam.createdBy === this.me.user.id;
  }

  // ponytail: scope containment by ids only (same as the desktop); the API's checks cover anything this misses.
  private grants(capability: Capability, exam: ExamTarget): boolean {
    return this.me.capabilities.some(c =>
      c.capability === capability && (c.reach === 'OwnOnly' ? this.isCreator(exam) : covers(c.scope, exam)));
  }
}

const covers = (s: ScopeDto, e: ExamTarget) =>
  (s.branchId === null || s.branchId === e.branchId) &&
  (s.classId === null || s.classId === e.classId) &&
  (s.batchId === null || s.batchId === e.batchId);
