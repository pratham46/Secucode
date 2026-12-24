import type { ScheduleExam } from './types';

export const audienceOf = (e: ScheduleExam) => [e.branchName, e.className, e.batchName].filter(Boolean).join(' · ');

export function stateOf(e: ScheduleExam, now: Date): 'inactive' | 'live' | 'past' | 'next' {
  if (!e.isActive) return 'inactive';
  if (new Date(e.endsAt) <= now) return 'past';
  return new Date(e.startsAt) <= now ? 'live' : 'next';
}
