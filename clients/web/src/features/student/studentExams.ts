import { ApiError } from '../../api/client';
import type { StudentExamDto } from '../../api/types';
import { formatRemaining } from '../../proctoring/timer';

export type ExamAction =
  | { kind: 'resume'; attemptId: number }
  | { kind: 'start' }
  | { kind: 'desktop' }
  | { kind: 'upcoming'; opensAt: number };

// The PC clock may be a little off; the server makes the final call when Start is pressed.
export const START_SLACK_MS = 5 * 60_000;

export function examAction(e: StudentExamDto, now = Date.now()): ExamAction {
  if (e.mode === 'DesktopOnly') return { kind: 'desktop' };
  if (e.inProgressAttemptId !== null) return { kind: 'resume', attemptId: e.inProgressAttemptId };
  const opensAt = Date.parse(e.startsAt);
  if (now < opensAt - START_SLACK_MS) return { kind: 'upcoming', opensAt };
  // After the window the API lists an exam only when staff allowed a restart, so Start stays on.
  return { kind: 'start' };
}

// What needs the student first: an exam they are in, then the open one that closes first, then whatever comes next.
export function mostPressing(exams: StudentExamDto[], now = Date.now()): StudentExamDto | undefined {
  const rank = (e: StudentExamDto) => ({ resume: 0, start: 1, desktop: 2, upcoming: 2 })[examAction(e, now).kind];
  const when = (e: StudentExamDto) => Date.parse(rank(e) === 1 ? e.endsAt : e.startsAt);
  return [...exams].sort((a, b) => rank(a) - rank(b) || when(a) - when(b))[0];
}

// "3 days", "4 h 05 min", and from the last hour on a running "59:59".
export function countdown(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes >= 48 * 60) return `${Math.floor(minutes / 1440)} days`;
  return minutes >= 60 ? `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min` : formatRemaining(Math.max(0, ms));
}

export function inProgressId(error: unknown): number | null {
  if (!(error instanceof ApiError) || error.status !== 409) return null;
  const m = /\(id (\d+)\)/.exec(error.detail ?? '');
  return m ? Number(m[1]) : null;
}
