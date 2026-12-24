import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../auth/AuthContext';
import { Select } from '../../ui';
import type { StaffOption } from './types';

export function useStaffOptions(branchId = '') {
  const { api } = useAuth();
  return useQuery({
    queryKey: ['staff-options', branchId],
    queryFn: () => api.get<StaffOption[]>(`/api/staff-options${branchId && `?branchId=${branchId}`}`),
    staleTime: 300_000,
  });
}

const option = (s: StaffOption) => <option key={s.id} value={s.id}>{s.fullName} ({s.roles.join(', ')})</option>;

// The department's own staff first; colleagues from other departments often invigilate too.
export function InvigilatorSelect({ value, branchId, currentName, onChange }: {
  value: string; branchId: string; currentName?: string | null; onChange(value: string): void;
}) {
  const all = useStaffOptions();
  const near = useStaffOptions(branchId);
  const here = branchId ? near.data ?? [] : [];
  const others = (all.data ?? []).filter(s => !here.some(h => h.id === s.id));
  const listed = !value || all.data?.some(s => String(s.id) === value);
  return (
    <Select label="Invigilator (optional)" value={value} error={all.error ? "Couldn't load the staff list." : undefined} onChange={e => onChange(e.target.value)}>
      <option value="">No invigilator</option>
      {!listed && <option value={value}>{currentName ?? 'Current invigilator'}{all.data ? ' (no longer active)' : ''}</option>}
      {here.length > 0 && <optgroup label="This department">{here.map(option)}</optgroup>}
      {here.length > 0 ? others.length > 0 && <optgroup label="Other departments">{others.map(option)}</optgroup> : others.map(option)}
    </Select>
  );
}
