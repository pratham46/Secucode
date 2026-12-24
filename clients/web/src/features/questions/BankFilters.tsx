import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { Difficulty, MasterDto, PageDto } from '../../api/types';
import { useAuth, useSession } from '../../auth/AuthContext';
import type { Masters } from '../../lib/masters';
import { Select, TextField } from '../../ui';
import { bankDepartments, bankQuery, DIFFICULTIES, type BankFilter, type BankQuestionDto } from './bank';

// One page of the bank. The page before stays on screen while the next one loads.
export function useBank(params: URLSearchParams, enabled = true) {
  const { api } = useAuth();
  const query = bankQuery(params);
  return useQuery({ queryKey: ['question-bank', query], queryFn: () => api.get<PageDto<BankQuestionDto>>(`/api/question-bank?${query}`), placeholderData: keepPreviousData, enabled });
}

export const options = (list: MasterDto[]) => list.map(m => <option key={m.id} value={m.id}>{m.name}</option>);

export function BankFilters({ params, masters, onFilter }: { params: URLSearchParams; masters: Masters; onFilter(name: BankFilter, value: string): void }) {
  const departments = bankDepartments(useSession(), masters.branches);
  return (
    <div className="bank-filters" role="search">
      <SearchBox value={params.get('search') ?? ''} onChange={v => onFilter('search', v)} />
      <Select label="Subject" value={params.get('subjectId') ?? ''} onChange={e => onFilter('subjectId', e.target.value)}>
        <option value="">All subjects</option>{options(masters.subjects)}
      </Select>
      <Select label="Difficulty" value={params.get('difficulty') ?? ''} onChange={e => onFilter('difficulty', e.target.value)}>
        <option value="">Any</option>{DIFFICULTIES.map(d => <option key={d}>{d}</option>)}
      </Select>
      {departments.length > 1 && (
        <Select label="Department" value={params.get('branchId') ?? ''} onChange={e => onFilter('branchId', e.target.value)}>
          <option value="">All departments</option>{options(departments)}
        </Select>
      )}
    </div>
  );
}

// Typing stays in the box and is passed on when it pauses, so a keystroke is neither a request nor a navigation.
function SearchBox({ value, onChange }: { value: string; onChange(value: string): void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]); // cleared from outside, or Back
  useEffect(() => {
    if (text === value) return;
    const timer = setTimeout(() => onChange(text), 250);
    return () => clearTimeout(timer);
  }, [text, value, onChange]);
  return <TextField label="Search" type="search" placeholder="Title or text" value={text} onChange={e => setText(e.target.value)} />;
}

const LEVEL: Record<Difficulty, number> = { Easy: 1, Medium: 2, Hard: 3 };

export function DifficultyMark({ value }: { value: Difficulty }) {
  return (
    <span className="difficulty">
      <span className="difficulty-bars" aria-hidden="true">{[1, 2, 3].map(n => <i key={n} data-on={n <= LEVEL[value] || undefined} />)}</span>
      {value}
    </span>
  );
}
