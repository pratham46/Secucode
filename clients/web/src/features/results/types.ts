// Mirrors the results part of server/Secucode.Contracts/GradingContracts.cs.
export type ResultStatus = 'Absent' | 'InProgress' | 'Submitted' | 'AutoSubmitted';

export interface ResultRowDto {
  studentId: number; studentName: string; username: string; attemptId: number | null; status: ResultStatus; submittedAt: string | null;
  marks: number | null; maxMarks: number | null; percent: number | null; passed: boolean | null; overridden: boolean; needsMarking: boolean; strikes: number;
}

// average, highest and lowest are percentages.
export interface ExamResultsDto {
  examId: number; title: string; endsAt: string; passPercent: number; publishedAt: string | null; publishedByName: string | null;
  students: number; appeared: number; inProgress: number; graded: number; pending: number; passed: number;
  average: number | null; highest: number | null; lowest: number | null; rows: ResultRowDto[];
}

export interface SimilarAttemptDto { attemptId: number; studentName: string; username: string }
export interface SimilarPairDto { percent: number; questionText: string; language: string; a: SimilarAttemptDto; b: SimilarAttemptDto }
export interface SimilarityDto { compared: number; tooShort: number; pairs: SimilarPairDto[] }
