import type { AssignmentDto, Capability, Reach } from '../../api/types';
import type { Session } from '../../auth/session';
import type { GrantDto, RoleDto } from './types';

export const LEVELS = ['Institution', 'Department', 'Year', 'Batch'] as const;
export type Level = (typeof LEVELS)[number];
export const LEVEL_LABELS: Record<Level, string> = { Institution: 'Whole college', Department: 'Department', Year: 'Year', Batch: 'Batch' };

export const levelsOf = (flags: string): Level[] => LEVELS.filter(l => flags.split(', ').includes(l));

type Need = 'hidden' | 'optional' | 'required';

// Which of department, year and batch to ask for: required down to the widest level the role allows, optional down to the narrowest.
export function scopeNeeds(flags: string): Record<'branchId' | 'classId' | 'batchId', Need> {
  const levels = levelsOf(flags).map(l => LEVELS.indexOf(l));
  const need = (level: number): Need => (level > Math.max(...levels) ? 'hidden' : level <= Math.min(...levels) ? 'required' : 'optional');
  return { branchId: need(1), classId: need(2), batchId: need(3) };
}

export const myRank = (roles: RoleDto[], session: Session): number => Math.max(-1, ...myRoles(roles, session).map(r => r.rank));

const myRoles = (roles: RoleDto[], session: Session) =>
  roles.filter(r => session.user.assignments.some(a => a.isActive && a.roleId === r.id));

// The roles worth offering. The API decides; this keeps out the ones it always refuses.
export function assignableRoles(roles: RoleDto[], session: Session): RoleDto[] {
  const rank = myRank(roles, session);
  const superAdmin = myRoles(roles, session).some(r => r.isSystem);
  return roles.filter(r => (r.rank < rank || (r.isSystem && superAdmin)) && session.has(r.isStudent ? 'ManageUsers' : 'AssignRoles'));
}

export type GrantDraft = Partial<Record<Capability, Reach>>;

export const toDraft = (grants: GrantDto[]): GrantDraft => Object.fromEntries(grants.map(g => [g.capability, g.reach]));
export const toGrants = (draft: GrantDraft): GrantDto[] =>
  Object.entries(draft).flatMap(([capability, reach]) => (reach ? [{ capability: capability as Capability, reach }] : []));

export function changedGrants(before: GrantDto[], draft: GrantDraft): number {
  const old = toDraft(before);
  return [...new Set([...Object.keys(old), ...Object.keys(draft)])].filter(c => old[c as Capability] !== draft[c as Capability]).length;
}

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const formatDay = (d: string) => day.format(new Date(`${d}T00:00`)); // without a time it would be read as UTC and could show the day before

export function periodText({ validFrom, validTo }: AssignmentDto): string {
  if (validFrom && validTo) return `${formatDay(validFrom)} – ${formatDay(validTo)}`;
  return validFrom ? `From ${formatDay(validFrom)}` : validTo ? `Until ${formatDay(validTo)}` : '';
}

// Both ends are UTC dates on the server, so its own isActive decides; the start date only says which side of the period we are on.
export const inactiveLabel = (a: AssignmentDto) =>
  a.isActive ? null : a.validFrom && a.validFrom > new Date().toISOString().slice(0, 10) ? 'Not started' : 'Ended';
