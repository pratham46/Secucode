import { describe as group, expect, it } from 'vitest';
import type { AuditEntryDto } from '../../api/types';
import { changes, describe } from './auditText';

const entry = (over: Partial<AuditEntryDto>): AuditEntryDto => ({
  id: 1, actorUserId: 1, actorName: 'Head', action: 'exam.update', entityType: 'Exam', entityId: '7', examId: 7, branchId: 1, reason: null,
  beforeJson: null, afterJson: null, client: 'Web', ip: null, occurredAt: '2026-11-02T10:00:00Z', entityName: null, examTitle: null, ...over,
});

group('describe', () => {
  it('names the person or the exam', () => {
    expect(describe(entry({ action: 'attempt.reopen', entityType: 'Attempt', entityName: 'Asha Rao', examTitle: 'Lab 1' }))).toEqual({ action: 'Reopened the attempt of', subject: 'Asha Rao' });
    expect(describe(entry({ examTitle: 'Lab 1' })).subject).toBe('Lab 1');
  });
  it('falls back to the name it had when it was deleted', () => {
    expect(describe(entry({ action: 'exam.delete', beforeJson: '{"title":"Old exam"}' })).subject).toBe('Old exam');
    expect(describe(entry({ action: 'rooms.delete', entityType: 'Room', beforeJson: '{"name":"Lab 4"}' }))).toEqual({ action: 'Deleted the room', subject: 'Lab 4' });
  });
  it('still says something about an action it has never seen', () => {
    expect(describe(entry({ action: 'exam.some_newThing', entityType: 'Exam' }))).toEqual({ action: 'Exam some new thing', subject: '7' });
  });
});

group('changes', () => {
  it('lists only what differs, in words', () => {
    const c = changes({
      beforeJson: '{"title":"A","isActive":true,"branchId":1,"roomId":null,"questions":[{"text":"Q1","marks":10}]}',
      afterJson: '{"title":"A","isActive":false,"branchId":2,"roomId":4,"questions":[{"text":"Q1","marks":20},{"text":"Q2","marks":10}]}',
    }, (key, id) => (key === 'branchId' ? ['', 'CE', 'IT'][id] : null));
    expect(c).toEqual([
      { field: 'Active', before: 'Yes', after: 'No' },
      { field: 'Department', before: 'CE', after: 'IT' },
      { field: 'Question 1, Marks', before: '10', after: '20' },
      { field: 'Room', before: null, after: '4' },
      { field: 'Question 2, Text', before: null, after: 'Q2' },
      { field: 'Question 2, Marks', before: null, after: '10' },
    ]);
  });
  it('survives missing or broken details', () => {
    expect(changes({ beforeJson: null, afterJson: null })).toEqual([]);
    expect(changes({ beforeJson: '{oops', afterJson: '"x"' })).toEqual([{ field: 'Value', before: null, after: 'x' }]);
  });
});
