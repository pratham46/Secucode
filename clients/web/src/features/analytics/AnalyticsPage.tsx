import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import type { AnalyticsDto } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { eventLabel } from '../../lib/format';
import { useMasters } from '../../lib/masters';
import { EmptyState, ErrorBar, Select, Spinner, Stat } from '../../ui';
import { Bar, ColumnChart, Figure, LineChart, type Point } from '../../ui/charts';
import './analytics.css';

const PERIODS = { 30: 'Last 30 days', 90: 'Last 3 months', 180: 'Last 6 months', 365: 'Last year' } as const;
const date = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const shortDate = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', timeZone: 'UTC' });
const percent = (n: number | null) => (n === null ? 'None yet' : `${n}%`);
const many = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

export function AnalyticsPage() {
  const { api } = useAuth();
  const [params, setParams] = useSearchParams();
  const masters = useMasters();
  const days = Number(params.get('days')) in PERIODS ? Number(params.get('days')) : 90;
  const set = (k: string, v: string) => setParams(p => { if (v) p.set(k, v); else p.delete(k); return p; }, { replace: true });

  // Whole days, so the address of the request stays the same while the page is open.
  const from = new Date(), to = new Date();
  from.setHours(0, 0, 0, 0);
  from.setDate(from.getDate() - days);
  to.setHours(23, 59, 59, 0);
  const q = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
  for (const k of ['branchId', 'subjectId']) if (params.get(k)) q.set(k, params.get(k)!);
  const stats = useQuery({ queryKey: ['analytics', q.toString()], queryFn: () => api.get<AnalyticsDto>(`/api/analytics?${q}`), placeholderData: keepPreviousData });

  return (
    <>
      <div className="page-header"><h1 className="title">Analytics</h1></div>
      <div className="analytics-filters">
        <Select label="Period" value={days} onChange={e => set('days', e.target.value)}>
          {Object.entries(PERIODS).map(([d, label]) => <option key={d} value={d}>{label}</option>)}
        </Select>
        <Select label="Department" value={params.get('branchId') ?? ''} onChange={e => set('branchId', e.target.value)}>
          <option value="">All departments</option>
          {masters.data?.branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
        <Select label="Subject" value={params.get('subjectId') ?? ''} onChange={e => set('subjectId', e.target.value)}>
          <option value="">All subjects</option>
          {masters.data?.subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </Select>
      </div>
      {stats.isError ? <ErrorBar error={stats.error} onRetry={() => stats.refetch()} />
        : !stats.data ? <Spinner size={28} />
        : stats.data.totals.attempts === 0 ? <EmptyState title="Nobody has finished an exam in this period">Try a longer period or fewer filters.</EmptyState>
        : <div className="analytics" aria-busy={stats.isPlaceholderData}><Charts a={stats.data} /></div>}
    </>
  );
}

function Charts({ a }: { a: AnalyticsDto }) {
  const weeks: Point[] = a.weeks.map(w => {
    const start = new Date(`${w.weekStart}T00:00Z`);
    return { name: `Week of ${shortDate.format(start)}`, short: shortDate.format(start), value: w.averagePercent, detail: `${many(w.exams, 'exam')}, ${many(w.attempts, 'attempt')}` };
  });
  const scores: Point[] = a.scores.map((count, i) => {
    const range = `${i * 10} to ${i === 9 ? 100 : i * 10 + 9}%`;
    return { name: `scored ${range}`, short: `${i * 10}`, value: count, detail: `${Math.round((count / Math.max(1, a.totals.marked)) * 100)}% of all marked attempts` };
  });
  const mostAlerts = Math.max(0, ...a.events.map(e => e.count));
  const best = a.weeks.filter(w => w.averagePercent !== null);

  return (
    <>
      <div className="card stats">
        <Stat label="Average mark" value={percent(a.totals.averagePercent)} />
        <Stat label="Passed" value={percent(a.totals.passRate)} />
        <Stat label="Exams" value={a.totals.exams} />
        <Stat label="Attempts" value={a.totals.attempts} note={a.totals.marked < a.totals.attempts ? `${a.totals.attempts - a.totals.marked} without marks` : undefined} />
        <Stat label="Students" value={a.totals.students} />
      </div>

      {a.totals.marked > 0 && (
        <div className="analytics-charts">
          <Figure title="Average mark by week" note="All exams that started in the week"
            table={{ head: ['Week of', 'Average', 'Exams', 'Attempts', 'Strikes'], rows: a.weeks.map((w, i) => [weeks[i].short, percent(w.averagePercent), w.exams, w.attempts, w.strikes]) }}>
            <LineChart points={weeks} max={100} unit="%"
              label={`Line chart. Average mark per week, from ${percent(best[0]?.averagePercent ?? null)} in the first week to ${percent(best[best.length - 1]?.averagePercent ?? null)} in the last.`} />
          </Figure>
          <Figure title="How marks are spread" note="Attempts by share of the full marks"
            table={{ head: ['Mark', 'Attempts'], rows: a.scores.map((n, i) => [`${i * 10} to ${i === 9 ? 100 : i * 10 + 9}%`, n]) }}>
            <ColumnChart points={scores} max={Math.max(...a.scores)} label={`Column chart. Attempts per ten percent of the marks: ${a.scores.join(', ')}.`} />
          </Figure>
        </div>
      )}

      <div className="analytics-charts">
        <Figure title="Departments">
          <div className="figure-scroll">
            <table className="figure-table bars">
              <thead><tr><th scope="col">Department</th><th scope="col">Average mark</th><th scope="col">Passed</th><th scope="col">Exams</th></tr></thead>
              <tbody>
                {a.departments.map(d => (
                  <tr key={d.branchId}>
                    <th scope="row">{d.name}</th>
                    <td>{d.averagePercent === null ? 'No marks yet' : <Bar value={d.averagePercent} max={100} text={percent(d.averagePercent)} />}</td>
                    <td>{d.passRate === null ? '' : percent(d.passRate)}</td>
                    <td>{d.exams}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Figure>
        <Figure title="What the proctoring noticed" note={`${many(a.totals.strikes, 'strike')} in ${many(a.totals.attempts, 'attempt')}`}>
          {a.events.length === 0 ? <p className="secondary">Nothing in this period.</p> : (
            <table className="figure-table bars">
              <thead><tr><th scope="col">What happened</th><th scope="col">Times</th></tr></thead>
              <tbody>{a.events.map(e => <tr key={e.type}><th scope="row">{eventLabel(e.type)}</th><td><Bar value={e.count} max={mostAlerts} text={String(e.count)} /></td></tr>)}</tbody>
            </table>
          )}
        </Figure>
      </div>

      {a.hardest.length > 0 && (
        <Figure title="Hardest exams" note="Lowest average mark first">
          <div className="figure-scroll">
            <table className="figure-table bars">
              <thead><tr><th scope="col">Exam</th><th scope="col">Average mark</th><th scope="col">Passed</th><th scope="col">Marked</th><th scope="col">Date</th></tr></thead>
              <tbody>
                {a.hardest.map(e => (
                  <tr key={e.examId}>
                    <th scope="row"><Link to={`/exams/${e.examId}/results`}>{e.title}</Link></th>
                    <td><Bar value={e.averagePercent} max={100} text={percent(e.averagePercent)} /></td>
                    <td>{percent(e.passRate)}</td>
                    <td>{e.marked}</td>
                    <td>{date.format(new Date(e.startsAt))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Figure>
      )}
    </>
  );
}
