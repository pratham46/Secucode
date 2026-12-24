import { useQuery } from '@tanstack/react-query';
import type { MasterDto } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import type { Masters } from '../../lib/masters';
import { Select, TextField } from '../../ui';
import { idOf, textOf } from './form';
import { scopeNeeds } from './roleRules';
import type { RoleDto } from './types';

export function useRoles() {
  const { api } = useAuth();
  return useQuery({ queryKey: ['roles'], queryFn: () => api.get<RoleDto[]>('/api/roles') });
}

export const assignmentOf = (d: FormData) => ({
  roleId: Number(d.get('roleId')), branchId: idOf(d, 'branchId'), classId: idOf(d, 'classId'), batchId: idOf(d, 'batchId'),
  validFrom: textOf(d, 'validFrom') || null, validTo: textOf(d, 'validTo') || null,
});

export function MasterSelect({ name, label, list, need, widest, error }: {
  name: string; label: string; list: MasterDto[]; need: 'optional' | 'required'; widest: string; error?: string;
}) {
  return (
    <Select name={name} label={need === 'optional' ? `${label} (optional)` : label} required={need === 'required'} error={error} defaultValue="">
      <option value="">{need === 'optional' ? widest : 'Choose…'}</option>
      {list.map(m => <option key={m.id} value={m.id}>{m.name}</option>)}
    </Select>
  );
}

// A role, and where and when it applies. Only the parts the chosen role can have are asked for.
export function AssignmentFields({ roles, masters, role, onRole, error }: {
  roles: RoleDto[]; masters: Masters; role: RoleDto | undefined; onRole(id: number): void; error(field: string): string | undefined;
}) {
  const needs = role && scopeNeeds(role.allowedScopeLevels);
  return (
    <>
      <Select name="roleId" label="Role" required value={role?.id ?? ''} error={error('roleId')} onChange={e => onRole(Number(e.target.value))}>
        <option value="">Choose…</option>
        {roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
      </Select>
      {role?.description && <p className="caption secondary">{role.description}</p>}
      {needs && needs.branchId === 'hidden' && <p className="caption secondary">This role covers the whole college.</p>}
      {needs && needs.branchId !== 'hidden' && (
        <MasterSelect name="branchId" label="Department" list={masters.branches} need={needs.branchId} widest="Whole college" error={error('branchId')} />
      )}
      {needs && (needs.classId !== 'hidden' || needs.batchId !== 'hidden') && (
        <div className="pair">
          {needs.classId !== 'hidden' && <MasterSelect name="classId" label="Year" list={masters.classes} need={needs.classId} widest="All years" error={error('classId')} />}
          {needs.batchId !== 'hidden' && <MasterSelect name="batchId" label="Batch" list={masters.batches} need={needs.batchId} widest="All batches" error={error('batchId')} />}
        </div>
      )}
      {role && !role.isStudent && <PeriodFields noEnd={role.isSystem} error={error} />}
    </>
  );
}

export function PeriodFields({ from, to, noEnd = false, error }: {
  from?: string | null; to?: string | null; noEnd?: boolean; error(field: string): string | undefined;
}) {
  return (
    <div className="pair">
      <TextField name="validFrom" label="From (optional)" type="date" defaultValue={from ?? ''} error={error('validFrom')} />
      {!noEnd && <TextField name="validTo" label="Until (optional)" type="date" defaultValue={to ?? ''} error={error('validTo')} />}
    </div>
  );
}
