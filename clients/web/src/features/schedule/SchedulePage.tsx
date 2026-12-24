import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth, useSession } from '../../auth/AuthContext';
import { useMasters } from '../../lib/masters';
import { Button, EmptyState, ErrorBar, InfoBar, Select, Spinner, Tabs } from '../../ui';
import { masterOptions } from '../staff/ScheduleFields';
import { addDays, dayKey, formatWhen, overlaps, parseDay, periodOf, step, type View } from './calendar';
import { ExamDialogs } from './ExamDialogs';
import { useStaffOptions } from './InvigilatorSelect';
import { ListView } from './ListView';
import type { ScheduleExam } from './types';
import { WeekView } from './WeekView';
import './schedule.css';

const FILTERS = [
  { key: 'branchId', label: 'Department', list: 'branches', all: 'All departments' },
  { key: 'classId', label: 'Year', list: 'classes', all: 'All years' },
  { key: 'subjectId', label: 'Subject', list: 'subjects', all: 'All subjects' },
  { key: 'roomId', label: 'Room', list: 'rooms', all: 'All rooms' },
] as const;
const FILTER_KEYS = [...FILTERS.map(f => f.key), 'staffId'];

const weekTitle = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const monthTitle = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);
  return now;
}

// The view, the date, the filters and the selected exam all live in the URL, so Back and shared links land in the same place.
export function SchedulePage() {
  const { api } = useAuth();
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const now = useNow();
  const masters = useMasters();
  const staff = useStaffOptions();
  const [narrow] = useState(() => window.matchMedia?.('(max-width: 1099px)').matches ?? false); // a week needs about 730px beside the menu
  const [moved, setMoved] = useState<{ exam: ScheduleExam; told: boolean } | null>(null);

  const set = (changes: Record<string, string | null>) => {
    setMoved(null);
    setParams(old => {
      const next = new URLSearchParams(old);
      for (const [k, v] of Object.entries(changes)) if (v) next.set(k, v); else next.delete(k);
      return next;
    }, { replace: true });
  };

  const view: View = params.get('view') === 'week' ? 'week' : params.get('view') === 'list' ? 'list' : narrow ? 'list' : 'week';
  const date = parseDay(params.get('date'), now);
  const period = periodOf(view, date);
  const unit = view === 'week' ? 'week' : 'month';
  const filtered = FILTER_KEYS.some(k => params.get(k));

  const query = new URLSearchParams({ from: period.from.toISOString(), to: period.to.toISOString() });
  for (const k of FILTER_KEYS) if (params.get(k)) query.set(k, params.get(k)!);
  const schedule = useQuery({
    queryKey: ['schedule', query.toString()],
    queryFn: () => api.get<ScheduleExam[]>(`/api/schedule?${query}`),
    placeholderData: keepPreviousData,
  });

  if (masters.error) return <ErrorBar error={masters.error} onRetry={masters.refetch} />;
  if (!masters.data) return <Spinner size={28} />;

  const loading = schedule.isPending || schedule.isPlaceholderData; // placeholder = still showing the previous week or filter
  const exams = (schedule.data ?? []).filter(e => overlaps(e, period.from, period.to));
  const clashing = exams.filter(e => e.clashes.length > 0).length;
  const selected = exams.find(e => String(e.id) === params.get('exam')) ?? null;
  const select = (e: ScheduleExam) => set({ exam: String(e.id) });
  const lists = masters.data;
  const clearFilters = () => set(Object.fromEntries(FILTER_KEYS.map(k => [k, null])));

  return (
    <>
      <div className="page-header">
        <h1 className="title">Schedule</h1>
        {session.canCreateExams && <Link className="btn btn-primary" to="/exams/new">New exam</Link>}
      </div>

      <div className="schedule-bar">
        <div className="row">
          <Button onClick={() => set({ date: null })}>Today</Button>
          <Button variant="subtle" className="icon" aria-label={`Previous ${unit}`} onClick={() => set({ date: dayKey(step(view, date, -1)) })}><Chevron d="M10 3 5 8l5 5" /></Button>
          <Button variant="subtle" className="icon" aria-label={`Next ${unit}`} onClick={() => set({ date: dayKey(step(view, date, 1)) })}><Chevron d="m6 3 5 5-5 5" /></Button>
        </div>
        <div className="schedule-period">
          <h2 className="subtitle">{view === 'week' ? weekTitle.formatRange(period.from, addDays(period.to, -1)) : monthTitle.format(period.from)}</h2>
          <p className="secondary" role="status">
            {schedule.isError ? '' : loading ? 'Loading…' : `${exams.length === 1 ? '1 exam' : `${exams.length} exams`}${clashing ? `, ${clashing} with clashes` : ''}`}
          </p>
        </div>
        <Tabs label="View" value={view} onChange={v => set({ view: v })} tabs={[{ key: 'week', label: 'Week' }, { key: 'list', label: 'List' }]} />
      </div>

      <div className="schedule-filters">
        {FILTERS.map(f => (
          <Select key={f.key} label={f.label} value={params.get(f.key) ?? ''} onChange={e => set({ [f.key]: e.target.value })}>
            <option value="">{f.all}</option>{masterOptions(lists[f.list])}
          </Select>
        ))}
        <Select label="Staff" value={params.get('staffId') ?? ''} onChange={e => set({ staffId: e.target.value })} error={staff.error ? "Couldn't load the staff list." : undefined}>
          <option value="">All staff</option>{staff.data?.map(s => <option key={s.id} value={s.id}>{s.fullName}</option>)}
        </Select>
        {filtered && <Button variant="subtle" onClick={clearFilters}>Clear filters</Button>}
      </div>

      {moved && <InfoBar kind="success" title={`“${moved.exam.title}” is now ${formatWhen(moved.exam)}${moved.exam.roomName ? ` in ${moved.exam.roomName}` : ''}.`}>
        {moved.told && 'Its students have been notified.'}
      </InfoBar>}

      <div className="schedule-body" data-loading={loading}>
        {schedule.isError ? <ErrorBar error={schedule.error} onRetry={() => void schedule.refetch()} />
          : schedule.isPending ? <Spinner size={28} />
          : exams.length === 0 && !loading ? (
          <div className="card">
            <EmptyState title={`No exams this ${unit}${filtered ? ' match these filters' : ''}`}
              action={filtered ? <Button onClick={clearFilters}>Clear filters</Button>
                : session.canCreateExams ? <Link className="btn" to="/exams/new">Schedule one</Link> : undefined}>
              {filtered ? `Clear them to see every exam, or look at another ${unit}.` : `Look at another ${unit} with the arrows above.`}
            </EmptyState>
          </div>
        ) : view === 'week' ? <WeekView exams={exams} monday={period.from} now={now} onSelect={select} />
          : <ListView exams={exams} now={now} onSelect={select} />}
      </div>

      <ExamDialogs exam={selected} now={now} masters={lists} onClose={() => set({ exam: null })}
        onMoved={e => {
          set({ exam: null, date: dayKey(new Date(e.startsAt)) });
          // Same rule as the API: students hear about a new time or room, not a new invigilator, and never about an inactive exam.
          setMoved({ exam: e, told: e.isActive && !!selected && (e.startsAt !== selected.startsAt || e.endsAt !== selected.endsAt || e.roomId !== selected.roomId) });
        }} />
    </>
  );
}

const Chevron = ({ d }: { d: string }) => (
  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
