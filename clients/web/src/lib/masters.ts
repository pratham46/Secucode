import { useQueries } from '@tanstack/react-query';
import type { MasterDto } from '../api/types';
import { useAuth } from '../auth/AuthContext';

const PATHS = ['branches', 'classes', 'batches', 'subjects', 'rooms'] as const;
export type MasterKind = (typeof PATHS)[number];
export type Masters = Record<MasterKind, MasterDto[]>;

// Departments, years, batches, subjects and rooms: small lists used by almost every staff page, cached for 5 minutes.
// Query keys are ['branches'], ['classes'], ...: invalidate those after editing a list.
export function useMasters(): { data: Masters | null; error: unknown; refetch(): void } {
  const { api } = useAuth();
  const results = useQueries({
    queries: PATHS.map(path => ({ queryKey: [path], queryFn: () => api.get<MasterDto[]>(`/api/${path}`), staleTime: 300_000 })),
  });
  const ready = results.every(r => r.data);
  return {
    data: ready ? (Object.fromEntries(PATHS.map((p, i) => [p, results[i].data])) as Masters) : null,
    error: results.find(r => r.error)?.error ?? null,
    refetch: () => results.forEach(r => void r.refetch()),
  };
}

export const nameOf = (list: MasterDto[], id: number | null) => (id === null ? '' : (list.find(m => m.id === id)?.name ?? ''));

// "Computer Engineering · TE · A1"
export const scopeLabel = (m: Masters, s: { branchId: number | null; classId: number | null; batchId: number | null }) =>
  [nameOf(m.branches, s.branchId), nameOf(m.classes, s.classId), nameOf(m.batches, s.batchId)].filter(Boolean).join(' · ') || 'Whole college';
