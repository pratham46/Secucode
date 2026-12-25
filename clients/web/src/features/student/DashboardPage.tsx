import { useQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { StudentExamDto, StudentResultDto } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { formatDateTime, formatWindow } from '../../lib/format';
import { useNow } from '../../lib/useNow';
import { closeMedia } from '../../proctoring/media';
import { Badge, Button, Card, EmptyState, ErrorBar, Spinner } from '../../ui';
import { Outcome } from './ResultsPage';
import { countdown, examAction, mostPressing } from './studentExams';
import './student.css';

export function StudentDashboard() {
  const { api } = useAuth();
  const now = useNow();
  const exams = useQuery({ queryKey: ['student-exams'], queryFn: () => api.get<StudentExamDto[]>('/api/exams'), refetchInterval: 30_000 });
  const results = useQuery({ queryKey: ['my-results'], queryFn: () => api.get<StudentResultDto[]>('/api/me/results') });

  useEffect(() => closeMedia(), []); // back from the start page: turn the camera off

  const first = exams.data && mostPressing(exams.data, now);
  const rest = exams.data?.filter(e => e !== first) ?? [];
  const recent = results.data?.filter(r => r.published).slice(0, 3) ?? [];

  return (
    <>
      <div className="page-header">
        <h1 className="title">Exams</h1>
        <Button onClick={() => { void exams.refetch(); void results.refetch(); }}>Refresh</Button>
      </div>
      {exams.isError && <ErrorBar error={exams.error} onRetry={() => exams.refetch()} />}
      {exams.isPending ? <Spinner size={28} />
        : !exams.data ? null
        : !first ? <EmptyState title="No exams coming up">You get a notification when a teacher schedules one for you.</EmptyState>
        : <NextExam e={first} now={now} />}

      {rest.length > 0 && (
        <section className="stack" aria-labelledby="later">
          <h2 id="later" className="subtitle">More exams</h2>
          <div className="upcoming">{rest.map(e => <AgendaRow key={e.id} e={e} now={now} />)}</div>
        </section>
      )}

      {recent.length > 0 && (
        <section className="stack" aria-labelledby="recent">
          <div className="row"><h2 id="recent" className="subtitle">Latest results</h2><Link to="/results">All results</Link></div>
          <ul className="recent">
            {recent.map(r => (
              <li key={r.attemptId}><Link to={`/results/${r.attemptId}`}>{r.examTitle}</Link><Outcome r={r} /></li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

const details = (e: StudentExamDto) => [e.subjectName, e.roomName, `${e.durationMinutes} minutes`].filter(Boolean).join(', ');

function ExamAction({ e, now }: { e: StudentExamDto; now: number }) {
  const navigate = useNavigate();
  const action = examAction(e, now);
  if (action.kind === 'desktop') return <Badge>Desktop app only</Badge>;
  if (action.kind === 'start') return <Button variant="primary" onClick={() => navigate(`/exams/${e.id}/start`)}>Start</Button>;
  if (action.kind === 'resume') return <Button variant="primary" onClick={() => navigate(`/exams/${e.id}/start?resume=${action.attemptId}`)}>Resume</Button>;
  return null;
}

function NextExam({ e, now }: { e: StudentExamDto; now: number }) {
  const starts = Date.parse(e.startsAt), ends = Date.parse(e.endsAt);
  const running = examAction(e, now).kind === 'resume';
  const [label, clock] = running ? ['You are taking this exam', null]
    : now < starts ? ['Starts in', countdown(starts - now)]
    : now < ends ? ['Open now, closes in', countdown(ends - now)] : ['Open for you', null];
  return (
    <Card as="article" className="next-exam">
      <div>
        <h2>{e.title}</h2>
        <p>{details(e)}</p>
        <p className="secondary">{formatWindow(e.startsAt, e.endsAt)}</p>
      </div>
      <div className="next-clock">
        <span className="secondary">{label}</span>
        {clock && <strong>{clock}</strong>}
        <ExamAction e={e} now={now} />
      </div>
    </Card>
  );
}

const dayNumber = new Intl.DateTimeFormat(undefined, { day: 'numeric' });
const month = new Intl.DateTimeFormat(undefined, { month: 'short' });

function AgendaRow({ e, now }: { e: StudentExamDto; now: number }) {
  const starts = new Date(e.startsAt);
  return (
    <article className="upcoming-row">
      <div className="upcoming-date" aria-hidden="true"><strong>{dayNumber.format(starts)}</strong>{month.format(starts)}</div>
      <div>
        <h3>{e.title}</h3>
        <p className="secondary">{details(e)}</p>
      </div>
      <span className="secondary">{now < Date.parse(e.startsAt) ? `Starts ${formatDateTime(e.startsAt)}` : `Open until ${formatDateTime(e.endsAt)}`}</span>
      <ExamAction e={e} now={now} />
    </article>
  );
}
