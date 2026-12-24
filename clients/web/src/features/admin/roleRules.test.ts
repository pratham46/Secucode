import { describe, expect, it } from 'vitest';
import type { AssignmentDto, Capability } from '../../api/types';
import { Session } from '../../auth/session';
import { assignableRoles, changedGrants, periodText, scopeNeeds, toGrants } from './roleRules';
import type { RoleDto } from './types';

const role = (id: number, name: string, rank: number, over: Partial<RoleDto> = {}): RoleDto => ({
  id, name, rank, description: null, isSystem: false, isStudent: false, allowedScopeLevels: 'Department', grants: [], ...over,
});
const roles = [role(1, 'Super Admin', 1000, { isSystem: true }), role(2, 'HOD', 700), role(3, 'Faculty', 300), role(4, 'Student', 0, { isStudent: true })];

const session = (roleId: number, ...capabilities: Capability[]) => new Session({
  user: {
    id: 9, username: 'x', fullName: 'X', email: null, isActive: true, hasPin: false,
    assignments: [{ id: 1, roleId, roleName: '', branchId: null, classId: null, batchId: null, validFrom: null, validTo: null, isActive: true, isStudent: false }],
  },
  capabilities: capabilities.map(capability => ({ capability, reach: 'InScope', scope: { branchId: null, classId: null, batchId: null }, roleName: '' })),
});
const names = (list: RoleDto[]) => list.map(r => r.name);

describe('scopeNeeds', () => {
  it('asks for exactly what the role can be given for', () => {
    expect(scopeNeeds('Institution')).toEqual({ branchId: 'hidden', classId: 'hidden', batchId: 'hidden' });
    expect(scopeNeeds('Institution, Department')).toEqual({ branchId: 'optional', classId: 'hidden', batchId: 'hidden' });
    expect(scopeNeeds('Department, Year, Batch')).toEqual({ branchId: 'required', classId: 'optional', batchId: 'optional' });
    expect(scopeNeeds('Year, Batch')).toEqual({ branchId: 'required', classId: 'required', batchId: 'optional' });
    expect(scopeNeeds('Batch')).toEqual({ branchId: 'required', classId: 'required', batchId: 'required' });
  });
});

describe('assignableRoles', () => {
  it('offers only roles below your own', () => {
    expect(names(assignableRoles(roles, session(2, 'ManageUsers', 'AssignRoles')))).toEqual(['Faculty', 'Student']);
  });
  it('lets a Super Admin make another', () => {
    expect(names(assignableRoles(roles, session(1, 'ManageUsers', 'AssignRoles')))).toEqual(['Super Admin', 'HOD', 'Faculty', 'Student']);
  });
  it('needs AssignRoles for staff and ManageUsers for students', () => {
    expect(names(assignableRoles(roles, session(2, 'ManageUsers')))).toEqual(['Student']);
    expect(names(assignableRoles(roles, session(2, 'AssignRoles')))).toEqual(['Faculty']);
  });
});

describe('grants', () => {
  it('counts what changed, including removals', () => {
    const before = [{ capability: 'ViewResults', reach: 'OwnOnly' }, { capability: 'ViewAudit', reach: 'InScope' }] as const;
    const draft = { ViewResults: 'InScope', CreateExams: 'InScope' } as const;
    expect(changedGrants([...before], draft)).toBe(3);
    expect(changedGrants([...before], { ViewResults: 'OwnOnly', ViewAudit: 'InScope' })).toBe(0);
    expect(toGrants(draft)).toEqual([{ capability: 'ViewResults', reach: 'InScope' }, { capability: 'CreateExams', reach: 'InScope' }]);
  });
});

describe('periodText', () => {
  const a = (validFrom: string | null, validTo: string | null): AssignmentDto =>
    ({ id: 1, roleId: 1, roleName: '', branchId: null, classId: null, batchId: null, validFrom, validTo, isActive: true, isStudent: false });
  it('names only the ends that are set', () => {
    expect(periodText(a(null, null))).toBe('');
    expect(periodText(a('2027-01-05', null))).toMatch(/^From .*2027/);
    expect(periodText(a(null, '2027-06-30'))).toMatch(/^Until .*30.*2027|^Until .*2027.*30/);
  });
});
