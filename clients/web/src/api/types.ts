// Mirrors server/Secucode.Contracts. Keep in step with the C# records; the e2e tests run against the real API.
export type ClientKind = 'Desktop' | 'Web';
export type ExamMode = 'DesktopOnly' | 'WebAllowed';
export type AttemptStatus = 'InProgress' | 'Submitted' | 'AutoSubmitted' | 'Voided';
export type Reach = 'InScope' | 'OwnOnly';
export type Capability =
  | 'ManageSettings' | 'ManageMasters' | 'ManageRoles' | 'AssignRoles' | 'ManageUsers'
  | 'CreateExams' | 'ManageExams'
  | 'ResetAttempts' | 'ReopenAttempts' | 'ExtendTime' | 'EditQuestionsAfterAttempts'
  | 'ViewResults' | 'ViewEvidence' | 'ViewAudit'
  | 'ManageQuestionBank' | 'GradeAttempts' | 'PublishResults';
export type Difficulty = 'Easy' | 'Medium' | 'Hard';
export type NotificationKind =
  | 'ExamScheduled' | 'ExamRescheduled' | 'ExamCancelled' | 'ResultsPublished' | 'TimeExtended' | 'AttemptReset' | 'AttemptReopened';
export type AttemptEventType =
  | 'FaceMissing' | 'MultipleFaces' | 'FaceMismatch' | 'FocusLost' | 'Minimized' | 'TabHidden' | 'FullscreenExited' | 'AudioUnavailable';
export type EvidenceKind = 'ReferenceFace' | 'Webcam' | 'Screenshot' | 'Audio';

export type Language = 'Python' | 'JavaScript' | 'Java' | 'C++';
export const LANGUAGES: readonly Language[] = ['Python', 'JavaScript', 'Java', 'C++'];
export const isLanguage = (v: unknown): v is Language => LANGUAGES.includes(v as Language);

export interface ScopeDto { branchId: number | null; classId: number | null; batchId: number | null }

export interface AssignmentDto {
  id: number; roleId: number; roleName: string;
  branchId: number | null; classId: number | null; batchId: number | null;
  validFrom: string | null; validTo: string | null; isActive: boolean; isStudent: boolean;
}

export interface UserDto {
  id: number; username: string; fullName: string; email: string | null;
  isActive: boolean; hasPin: boolean; assignments: AssignmentDto[];
}

export interface EffectiveCapabilityDto { capability: Capability; reach: Reach; scope: ScopeDto; roleName: string }
export interface MeResponse { user: UserDto; capabilities: EffectiveCapabilityDto[] }
export interface LoginResponse { accessToken: string; refreshToken: string; expiresAt: string; user: UserDto }

export interface MasterDto { id: number; name: string; capacity: number | null }
export interface PageDto<T> { items: T[]; total: number; page: number; pageSize: number }

export interface TestCaseDto { input: string; expected: string; isSample: boolean; weight: number }
export interface QuestionDto { id: number; text: string; sortOrder: number; marks: number; testCases: TestCaseDto[] | null; bankQuestionId: number | null }
export interface QuestionInput { id: number | null; text: string; marks: number; testCases: TestCaseDto[]; bankQuestionId: number | null }

export interface ExamRequest {
  title: string; startsAt: string; endsAt: string; durationMinutes: number; mode: ExamMode; isActive: boolean;
  branchId: number; classId: number | null; batchId: number | null;
  allowQuestionEditAfterAttempts: boolean; allowAttemptReset: boolean; allowAttemptReopen: boolean; allowTimeExtension: boolean;
  questions: QuestionInput[];
  subjectId: number | null; roomId: number | null; invigilatorId: number | null; passPercent: number; version: string | null;
}

export interface ExamDto {
  id: number; title: string; startsAt: string; endsAt: string; durationMinutes: number; mode: ExamMode; isActive: boolean;
  branchId: number; classId: number | null; batchId: number | null; createdBy: number; createdByName: string;
  allowQuestionEditAfterAttempts: boolean; allowAttemptReset: boolean; allowAttemptReopen: boolean; allowTimeExtension: boolean;
  questions: QuestionDto[] | null;
  subjectId: number | null; roomId: number | null; invigilatorId: number | null; passPercent: number; resultsPublishedAt: string | null; version: string | null;
}

export interface StudentExamDto {
  id: number; title: string; startsAt: string; endsAt: string; durationMinutes: number; mode: ExamMode;
  inProgressAttemptId: number | null; subjectName: string | null; roomName: string | null;
}

export interface AttemptDto {
  id: number; examId: number; studentId: number; attemptNumber: number; questionText: string;
  status: AttemptStatus; client: ClientKind; startedAt: string; deadlineAt: string; submittedAt: string | null;
  language: string | null; code: string; strikes: number; submitReason: string | null; serverTime: string; lastSavedAt: string | null;
}

export interface AttemptEventDto { id: number; type: AttemptEventType; occurredAt: string; detail: string | null; evidenceId: number | null }
export interface EvidenceDto { id: number; kind: EvidenceKind; contentType: string; sizeBytes: number; createdAt: string }
// input/expected/actual/error are null when a student looks at a hidden test.
export interface TestResultDto {
  isSample: boolean; weight: number; passed: boolean; input: string | null; expected: string | null; actual: string | null; error: string | null;
  timedOut: boolean; durationMs: number;
}
// marks = manualMarks ?? autoMarks. autoGradedAt null = the grader hasn't run yet.
export interface GradeDto {
  autoMarks: number | null; manualMarks: number | null; marks: number | null; maxMarks: number; comment: string | null;
  results: TestResultDto[]; autoGradedAt: string | null; gradedByName: string | null;
}
export interface AttemptDetailDto {
  attempt: AttemptDto; studentName: string; events: AttemptEventDto[]; evidence: EvidenceDto[];
  samples: TestCaseDto[] | null; grade: GradeDto | null;
}

export interface AttemptSummaryDto {
  id: number; studentId: number; studentName: string; attemptNumber: number; status: AttemptStatus; client: ClientKind;
  startedAt: string; deadlineAt: string; submittedAt: string | null; strikes: number;
  marks: number | null; maxMarks: number | null; lastSavedAt: string | null; lastEvent: AttemptEventType | null; lastEventAt: string | null;
}

export interface RunResult { stdout: string; stderr: string; exitCode: number; timedOut: boolean; durationMs: number }

export interface LiveAttemptMessage {
  attemptId: number; examId: number; studentId: number; status: AttemptStatus; deadlineAt: string; strikes: number;
  eventType: AttemptEventType | null;
}

export interface NotificationDto {
  id: number; kind: NotificationKind; title: string; body: string; link: string | null; createdAt: string; readAt: string | null;
}

export interface AuditEntryDto {
  id: number; actorUserId: number | null; actorName: string | null; action: string; entityType: string; entityId: string;
  examId: number | null; branchId: number | null; reason: string | null; beforeJson: string | null; afterJson: string | null;
  client: string | null; ip: string | null; occurredAt: string; entityName: string | null; examTitle: string | null;
}
export interface AnalyticsDto {
  totals: { exams: number; students: number; attempts: number; marked: number; averagePercent: number | null; passRate: number | null; strikes: number };
  weeks: { weekStart: string; exams: number; attempts: number; averagePercent: number | null; strikes: number }[];
  departments: { branchId: number; name: string; exams: number; attempts: number; averagePercent: number | null; passRate: number | null }[];
  scores: number[]; // attempts per 10%: 0-9, 10-19, ... 90-100
  events: { type: AttemptEventType; count: number }[];
  hardest: { examId: number; title: string; startsAt: string; marked: number; averagePercent: number; passRate: number }[];
}
export interface HomeExamDto { id: number; title: string; startsAt: string; endsAt: string; branchId: number; classId: number | null; batchId: number | null; roomName: string | null; canManage: boolean }
export interface LiveExamDto extends Omit<HomeExamDto, 'startsAt' | 'canManage'> { writing: number; finished: number; needALook: number }
export interface HomeTaskDto { examId: number; title: string; endedAt: string; count: number }
export interface HomeDto { live: LiveExamDto[]; next: HomeExamDto[]; toMark: HomeTaskDto[]; toPublish: HomeTaskDto[] }
export interface NotificationListDto { unread: number; items: NotificationDto[] }

// marks and passed are null until published; published with null marks = not marked.
export interface StudentResultDto {
  attemptId: number; examId: number; examTitle: string; subjectName: string | null; takenAt: string; published: boolean;
  marks: number | null; maxMarks: number | null; passPercent: number; passed: boolean | null;
}

export interface ProblemDetails { status?: number; title?: string; detail?: string | null; errors?: Record<string, string[]> }
