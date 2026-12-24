import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useAuth } from '../../auth/AuthContext';
import { Button } from '../../ui';
import { formatWhen } from './calendar';
import type { Clash, ClashCheck } from './types';
import './schedule.css';

const words = new Intl.ListFormat('en');

// One entry per exam it clashes with (they often share students and an invigilator), and one for too few seats.
export function groupClashes(clashes: Clash[]): Clash[][] {
  const groups = new Map<number | null, Clash[]>();
  for (const c of clashes) groups.set(c.examId, [...(groups.get(c.examId) ?? []), c]);
  return [...groups.values()];
}

export const clashCount = (clashes: Clash[]) => {
  const n = groupClashes(clashes).length;
  return n === 1 ? '1 clash' : `${n} clashes`;
};

export function ClashIcon() {
  return (
    <svg className="clash-icon" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 2 15 14H1z M8 6.5v3.5 M8 12v.01" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function ClashList({ clashes }: { clashes: Clash[] }) {
  return (
    <ul className="clash-list">
      {groupClashes(clashes).map(([c, ...more]) => (
        <li key={c.examId}>
          {c.startsAt && c.endsAt ? (
            <>
              <strong>{c.examTitle}</strong>
              <span>Same {words.format([c, ...more].map(x => x.kind.toLowerCase()))} · {formatWhen({ startsAt: c.startsAt, endsAt: c.endsAt })}</span>
            </>
          ) : <strong>{c.message}</strong>}
        </li>
      ))}
    </ul>
  );
}

export interface ClashState { clashes: Clash[] | undefined; pending: boolean; error: unknown; retry(): void }

// Checks a slot shortly after it stops changing. Null = not enough filled in to check.
// While pending, `clashes` may still be those of the previous slot.
export function useClashCheck(slot: ClashCheck | null): ClashState {
  const { api } = useAuth();
  const wanted = slot && JSON.stringify(slot);
  const [settled, setSettled] = useState(wanted);
  useEffect(() => {
    const t = setTimeout(() => setSettled(wanted), 400);
    return () => clearTimeout(t);
  }, [wanted]);

  const check = useQuery({
    queryKey: ['clashes', settled],
    queryFn: () => api.post<Clash[]>('/api/schedule/clashes', JSON.parse(settled!)),
    enabled: settled !== null,
    placeholderData: keepPreviousData,
  });
  return {
    clashes: wanted === null || settled === null ? undefined : check.data,
    pending: wanted !== null && (wanted !== settled || check.isFetching),
    error: check.error,
    retry: () => void check.refetch(),
  };
}

// Always in the page, so a screen reader hears it change.
export function ClashPanel({ check, idle }: { check: ClashState; idle: string }) {
  const { clashes, pending, error } = check;
  return (
    <div className="clash-panel" role="status" data-pending={pending} data-found={!!clashes?.length}>
      {error && !pending ? <p className="row">Couldn't check for clashes. <Button variant="subtle" onClick={check.retry}>Try again</Button></p>
        : !clashes ? <p className="secondary">{pending ? 'Checking for clashes…' : idle}</p>
        : clashes.length === 0 ? <p className="secondary">{pending ? 'Checking for clashes…' : 'No clashes at this time.'}</p>
        : (
          <>
            <p className="clash-title"><ClashIcon />{pending ? 'Checking again…' : `${clashCount(clashes)}. You can still save if this is on purpose.`}</p>
            <ClashList clashes={clashes} />
          </>
        )}
    </div>
  );
}
