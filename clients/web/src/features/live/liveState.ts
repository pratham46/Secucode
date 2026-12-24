import type { AttemptMessage } from '../../api/live';
import type { AttemptSummaryDto, LiveAttemptMessage } from '../../api/types';

const RECENT_MS = 5 * 60_000;

// The list with one pushed change applied, or null when it has to be read again (an attempt we don't know yet).
export function applyLive(list: AttemptSummaryDto[], method: AttemptMessage, m: LiveAttemptMessage, nowIso: string): AttemptSummaryDto[] | null {
  if (!list.some(a => a.id === m.attemptId)) return null;
  return list.map(a => (a.id !== m.attemptId ? a : {
    ...a, status: m.status, deadlineAt: m.deadlineAt, strikes: m.strikes,
    submittedAt: m.status === 'InProgress' ? null : (a.submittedAt ?? nowIso),
    lastSavedAt: method === 'CodeSaved' ? nowIso : a.lastSavedAt,
    ...(m.eventType && { lastEvent: m.eventType, lastEventAt: nowIso }),
  }));
}

// A reset student has several attempts; only the newest one says where they are now.
export function newestPerStudent(list: AttemptSummaryDto[]): AttemptSummaryDto[] {
  const newest = new Map<number, AttemptSummaryDto>();
  for (const a of list) if ((newest.get(a.studentId)?.attemptNumber ?? 0) < a.attemptNumber) newest.set(a.studentId, a);
  return [...newest.values()];
}

export type Attention = 'urgent' | 'watch' | 'none';

export function attention(a: AttemptSummaryDto, now: number): Attention {
  if (a.strikes >= 2) return 'urgent'; // the next strike submits the exam
  return a.strikes === 1 || (a.lastEventAt !== null && now - Date.parse(a.lastEventAt) < RECENT_MS) ? 'watch' : 'none';
}

const RANK: Record<Attention, number> = { urgent: 0, watch: 1, none: 2 };

// Who needs a look first; the rest by name, so the calm seats don't jump around.
export const byAttention = (now: number) => (a: AttemptSummaryDto, b: AttemptSummaryDto) =>
  RANK[attention(a, now)] - RANK[attention(b, now)] || a.studentName.localeCompare(b.studentName);

export function ago(iso: string, now: number): string {
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 60) return s < 10 ? 'just now' : `${s} s ago`;
  return s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`;
}
