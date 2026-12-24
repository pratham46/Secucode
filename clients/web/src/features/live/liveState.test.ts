import { describe, expect, it } from 'vitest';
import type { AttemptSummaryDto, LiveAttemptMessage } from '../../api/types';
import { ago } from '../../lib/ago';
import { applyLive, attention, byAttention, newestPerStudent } from './liveState';

const now = Date.parse('2026-11-02T10:00:00Z');
const at = (minutesAgo: number) => new Date(now - minutesAgo * 60_000).toISOString();
const row = (id: number, over: Partial<AttemptSummaryDto> = {}): AttemptSummaryDto => ({
  id, studentId: id, studentName: `Student ${id}`, attemptNumber: 1, status: 'InProgress', client: 'Web', startedAt: at(20), deadlineAt: at(-40),
  submittedAt: null, strikes: 0, marks: null, maxMarks: null, lastSavedAt: null, lastEvent: null, lastEventAt: null, ...over,
});
const message = (over: Partial<LiveAttemptMessage> = {}): LiveAttemptMessage =>
  ({ attemptId: 1, examId: 9, studentId: 1, status: 'InProgress', deadlineAt: at(-40), strikes: 0, eventType: null, ...over });

describe('applyLive', () => {
  it('records an event with its strike, leaving other students alone', () => {
    const [a, b] = applyLive([row(1), row(2)], 'EventRecorded', message({ strikes: 1, eventType: 'TabHidden' }), at(0))!;
    expect(a).toMatchObject({ strikes: 1, lastEvent: 'TabHidden', lastEventAt: at(0), lastSavedAt: null });
    expect(b).toEqual(row(2));
  });
  it('keeps the last event when only code was saved', () => {
    const [a] = applyLive([row(1, { lastEvent: 'FaceMissing', lastEventAt: at(3) })], 'CodeSaved', message(), at(0))!;
    expect(a).toMatchObject({ lastEvent: 'FaceMissing', lastEventAt: at(3), lastSavedAt: at(0) });
  });
  it('sets and clears the submission time', () => {
    const [closed] = applyLive([row(1)], 'AttemptSubmitted', message({ status: 'Submitted' }), at(0))!;
    expect(closed.submittedAt).toBe(at(0));
    expect(applyLive([closed], 'AttemptReopened', message(), at(0))![0].submittedAt).toBeNull();
  });
  it('asks for a new list when the attempt is unknown', () => {
    expect(applyLive([row(1)], 'AttemptStarted', message({ attemptId: 5 }), at(0))).toBeNull();
  });
});

it('shows only the newest attempt of a reset student', () => {
  const list = [row(1, { status: 'Voided' }), row(3, { studentId: 1, attemptNumber: 2 }), row(2)];
  expect(newestPerStudent(list).map(a => a.id)).toEqual([3, 2]);
});

it('puts students who need a look first, the rest by name', () => {
  const calm = row(1, { studentName: 'Asha' });
  const old = row(2, { studentName: 'Bala', lastEvent: 'AudioUnavailable', lastEventAt: at(6) });
  const recent = row(3, { studentName: 'Zoya', lastEvent: 'FaceMissing', lastEventAt: at(1) });
  const twice = row(4, { studentName: 'Yash', strikes: 2 });
  expect([calm, old, recent, twice].map(a => attention(a, now))).toEqual(['none', 'none', 'watch', 'urgent']);
  expect([old, recent, calm, twice].sort(byAttention(now)).map(a => a.studentName)).toEqual(['Yash', 'Zoya', 'Asha', 'Bala']);
});

it('says how long ago', () => {
  expect([ago(at(0), now), ago(at(0.5), now), ago(at(7), now), ago(at(130), now)]).toEqual(['just now', '30 s ago', '7 min ago', '2 h ago']);
});
