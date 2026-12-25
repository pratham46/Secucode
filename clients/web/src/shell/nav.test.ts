import { describe, expect, it } from 'vitest';
import type { Capability, MeResponse } from '../api/types';
import { Session } from '../auth/session';
import { navFor } from './nav';

const labels = (isStudent: boolean, ...capabilities: Capability[]) => {
  const me = {
    user: { id: 1, assignments: [{ isActive: true, isStudent }] },
    capabilities: capabilities.map(capability => ({ capability, reach: 'InScope', scope: { branchId: null, classId: null, batchId: null }, roleName: 'R' })),
  } as unknown as MeResponse;
  return navFor(new Session(me)).flatMap(s => s.items.map(i => i.label));
};

describe('navFor', () => {
  it('gives students only their own pages', () => {
    expect(labels(true)).toEqual(['Exams', 'Results', 'Settings']);
  });
  it('gives staff the pages their permissions open, without an empty Manage section', () => {
    expect(labels(false)).toEqual(['Home', 'Exams', 'Schedule', 'Settings']);
    expect(labels(false, 'ManageQuestionBank', 'ViewResults', 'ViewAudit')).toEqual(['Home', 'Exams', 'Schedule', 'Question bank', 'Analytics', 'Audit log', 'Settings']);
    expect(labels(false, 'AssignRoles', 'ManageRoles', 'ManageSettings')).toEqual(['Home', 'Exams', 'Schedule', 'People', 'Roles', 'College setup', 'Settings']);
  });
});
