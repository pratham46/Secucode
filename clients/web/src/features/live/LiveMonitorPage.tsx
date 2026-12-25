import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ATTEMPT_MESSAGES, connectLive, type LiveHandlers } from '../../api/live';
import type { AttemptSummaryDto, ExamDto } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { ago } from '../../lib/ago';
import { eventLabel, formatDateTime, statusLabel } from '../../lib/format';
import { nameOf, useMasters } from '../../lib/masters';
import { useNow } from '../../lib/useNow';
import { MAX_STRIKES } from '../../proctoring/strikes';
import { formatRemaining } from '../../proctoring/timer';
import { Badge, Button, EmptyState, ErrorBar, Spinner, Stat, TextField } from '../../ui';
import type { ExamResultsDto } from '../results/types';
import { ExtendExamButton } from '../staff/Corrections';
import { applyLive, attention, byAttention, newestPerStudent } from './liveState';
import './live.css';

export function LiveMonitorPage() {
  const { id } = useParams();
  const { api } = useAuth();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const now = useNow();
  const masters = useMasters();
  const [live, setLive] = useState(false);
  const [search, setSearch] = useState('');

  const exam = useQuery({ queryKey: ['exam', id], queryFn: () => api.get<ExamDto>(`/api/exams/${id}`) });
  // Pushes keep this up to date; the slow refresh is for whatever a push missed.
  const attempts = useQuery({ queryKey: ['attempts', id], queryFn: () => api.get<AttemptSummaryDto[]>(`/api/exams/${id}/attempts`), refetchInterval: 60_000 });

  // Only for who is missing: the page works without it.
  const roster = useQuery({ queryKey: ['results', id], queryFn: () => api.get<ExamResultsDto>(`/api/exams/${id}/results`), refetchInterval: 60_000 });

  useEffect(() => {
    const key = ['attempts', id];
    const reload = () => void queryClient.invalidateQueries({ queryKey: key });
    const handlers: LiveHandlers = {};
    for (const method of ATTEMPT_MESSAGES) {
      handlers[method] = m => {
        const list = queryClient.getQueryData<AttemptSummaryDto[]>(key);
        const next = list && applyLive(list, method, m, new Date().toISOString());
        if (next) queryClient.setQueryData(key, next);
        else reload();
      };
    }
    return connectLive(api, handlers, () => { setLive(true); reload(); }, { examId: Number(id), onDisconnected: () => setLive(false) });
  }, [api, id, queryClient]);

  const error = exam.error ?? attempts.error;
  const problem = error && <ErrorBar error={error} onRetry={() => { void exam.refetch(); void attempts.refetch(); }} />;
  if (!exam.data || !attempts.data) return problem || <Spinner size={28} />; // a failed refresh later on keeps what is on screen

  const e = exam.data;
  const everyone = newestPerStudent(attempts.data);
  const matches = (a: AttemptSummaryDto) => a.studentName.toLowerCase().includes(search.trim().toLowerCase());
  const writing = everyone.filter(a => a.status === 'InProgress');
  const finished = everyone.filter(a => a.status === 'Submitted' || a.status === 'AutoSubmitted');
  const reset = everyone.filter(a => a.status === 'Voided');
  const watch = writing.filter(a => attention(a, now) !== 'none').length;
  const started = new Set(everyone.map(a => a.studentId));
  const missing = roster.data?.rows.filter(r => !started.has(r.studentId)) ?? [];
  const room = masters.data && nameOf(masters.data.rooms, e.roomId);

  return (
    <>
      {problem}
      <div className="page-header">
        <div className="live-title">
          <h1 className="title">{e.title}</h1>
          <p className="secondary">
            {examClock(e, now)}{room && `, in ${room}`}. <span className="live-state" data-live={live}>{live ? 'Updating live' : 'Reconnecting…'}</span>
          </p>
        </div>
        <ExtendExamButton exam={e} />
        <Button onClick={() => navigate(`/exams/${e.id}/results`)}>Results</Button>
        <Button onClick={() => navigate('/exams')}>Back to exams</Button>
      </div>

      <div className="card stats">
        <Stat label="Writing now" value={writing.length} />
        <Stat label="Need a look" value={watch} tone={watch > 0 ? 'warning' : undefined} />
        <Stat label="Finished" value={finished.length} />
        {roster.data && <Stat label="Not started" value={missing.length} />}
        <Stat label="Submitted by the system" value={finished.filter(a => a.status === 'AutoSubmitted').length} />
      </div>

      {everyone.length === 0
        ? <EmptyState title="Nobody has started yet">Students appear here the moment they start.</EmptyState>
        : (
          <>
            {everyone.length > 12 && <TextField label="Find a student" type="search" value={search} onChange={x => setSearch(x.target.value)} />}
            <section className="stack" aria-labelledby="writing">
              <h2 id="writing" className="subtitle">Writing now</h2>
              {writing.length === 0 ? <p className="secondary">Nobody is writing at the moment.</p> : (
                <ul className="seat-list">{writing.filter(matches).sort(byAttention(now)).map(a => <Seat key={a.id} a={a} now={now} />)}</ul>
              )}
            </section>
            {finished.length + reset.length > 0 && (
              <section className="stack" aria-labelledby="finished">
                <h2 id="finished" className="subtitle">Finished</h2>
                <ul className="done-list">
                  {[...finished, ...reset].filter(matches).sort((a, b) => a.studentName.localeCompare(b.studentName)).map(a => (
                    <li key={a.id}>
                      <Link to={`/attempts/${a.id}`}>{a.studentName}</Link>
                      <Badge tone={a.status === 'Submitted' ? 'success' : 'warning'}>{a.status === 'Voided' ? 'Reset, can start again' : statusLabel(a.status)}</Badge>
                      <span className="secondary">{a.submittedAt ? ago(a.submittedAt, now) : ''}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      {missing.length > 0 && (
        <section className="stack" aria-labelledby="missing">
          <h2 id="missing" className="subtitle">Not started</h2>
          <ul className="missing">{missing.map(r => <li key={r.studentId}>{r.studentName}</li>)}</ul>
        </section>
      )}
    </>
  );
}

function examClock(e: ExamDto, now: number): string {
  const starts = Date.parse(e.startsAt), ends = Date.parse(e.endsAt);
  if (now < starts) return `Starts ${formatDateTime(e.startsAt)}`;
  return now < ends ? `Closes in ${formatRemaining(ends - now)}` : `Closed ${formatDateTime(e.endsAt)}`;
}

function Seat({ a, now }: { a: AttemptSummaryDto; now: number }) {
  const left = Date.parse(a.deadlineAt) - now;
  return (
    <li>
      <Link className="seat" to={`/attempts/${a.id}`} data-attention={attention(a, now)}>
        <strong className="seat-name">{a.studentName}</strong>
        <span className="seat-time" data-low={left < 5 * 60_000}>{left > 0 ? formatRemaining(left) : "Time's up"}</span>
        <span className="seat-note">
          {a.lastEvent && a.lastEventAt ? `${eventLabel(a.lastEvent)}, ${ago(a.lastEventAt, now)}` : a.lastSavedAt ? `Saved ${ago(a.lastSavedAt, now)}` : 'No code saved yet'}
        </span>
        <span className="seat-strikes" role="img" aria-label={`${a.strikes} of ${MAX_STRIKES} strikes`}>
          {Array.from({ length: MAX_STRIKES }, (_, i) => <i key={i} data-on={i < a.strikes} />)}
        </span>
      </Link>
    </li>
  );
}
