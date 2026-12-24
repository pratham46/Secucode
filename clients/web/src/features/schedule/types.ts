import type { ExamMode } from '../../api/types';

export type ClashKind = 'Students' | 'Room' | 'Invigilator' | 'Capacity';

// The exam fields describe the other exam; they are null for Capacity.
export interface Clash {
  kind: ClashKind; message: string;
  examId: number | null; examTitle: string | null; startsAt: string | null; endsAt: string | null;
}

export interface ScheduleExam {
  id: number; title: string; startsAt: string; endsAt: string; durationMinutes: number; mode: ExamMode; isActive: boolean;
  branchId: number; classId: number | null; batchId: number | null;
  subjectId: number | null; roomId: number | null; invigilatorId: number | null; createdBy: number;
  branchName: string; className: string | null; batchName: string | null;
  subjectName: string | null; roomName: string | null; invigilatorName: string | null; createdByName: string;
  hasStarted: boolean; canManage: boolean; canViewResults: boolean; clashes: Clash[];
}

export interface ClashCheck {
  examId: number | null; startsAt: string; endsAt: string;
  branchId: number; classId: number | null; batchId: number | null; roomId: number | null; invigilatorId: number | null;
}

export interface StaffOption { id: number; fullName: string; roles: string[] }
