import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from 'react-router-dom';
import type { HomeDto, HomeExamDto, HomeTaskDto, LiveExamDto } from '../../api/types';
import { useAuth, useSession } from '../../auth/AuthContext';
import { formatDateTime } from '../../lib/format';
import { scopeLabel, useMasters, type Masters } from '../../lib/masters';
import { useNow } from '../../lib/useNow';
import { formatRemaining } from '../../proctoring/timer';
import { Button, ErrorBar, Spinner } from '../../ui';
import '../student/student.css'; // .upcoming, .recent
import './home.css';

const today = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

export function HomePage() {
  const { api } = useAuth();
  const session = useSession();
  const navigate = useNavigate();
  const now = useNow();
  const masters = useMasters();
  const home = useQuery({ queryKey: ['home'], queryFn: () => api.get<HomeDto>('/api/home'), refetchInterval: 30_000 });
  const h = home.data;

  return (
    <>
      <div className="page-header">
        <h1 className="title">{today.format(now)}</h1>
        {session.has('CreateExams') && <Button variant="primary" onClick={() => navigate('/exams/new')}>New exam</Button>}
      </div>
      {home.isError && <ErrorBar error={home.error} onRetry={() => home.refetch()} />}
      {!h ? home.isPending && <Spinner size={28} /> : (
        <>
          <section className="stack" aria-labelledby="on-now">
            <h2 id="on-now" className="subtitle">On now</h2>
            {h.live.length === 0
              ? <p className="secondary">{h.next.length > 0 ? `No exam is running. The next one starts ${formatDateTime(h.next[0].startsAt)}.` : 'No exam is running, and none is planned this week.'}</p>
              : <div className="live-now">{h.live.map(e => <Live key={e.id} e={e} now={now} masters={masters.data} />)}</div>}
          </section>
          <div className="home-columns">
            <section className="stack" aria-labelledby="week">
              <h2 id="week" className="subtitle">Next 7 days</h2>
              {h.next.length === 0 ? <p className="secondary">Nothing planned.</p> : <div className="upcoming">{h.next.map(e => <Next key={e.id} e={e} masters={masters.data} />)}</div>}
            </section>
            <section className="stack" aria-labelledby="waiting">
              <h2 id="waiting" className="subtitle">Waiting for you</h2>
              {h.toMark.length + h.toPublish.length === 0 ? <p className="secondary">Nothing to mark or publish.</p> : (
                <ul className="recent">
                  {h.toMark.map(t => <Task key={`m${t.examId}`} t={t} what={`${t.count} to mark`} />)}
                  {h.toPublish.map(t => <Task key={`p${t.examId}`} t={t} what="Ready to publish" />)}
                </ul>
              )}
            </section>
          </div>
        </>
      )}
    </>
  );
}

const place = (e: { branchId: number; classId: number | null; batchId: number | null; roomName: string | null }, masters: Masters | null) =>
  [masters && scopeLabel(masters, e), e.roomName].filter(Boolean).join(', ');

function Live({ e, now, masters }: { e: LiveExamDto; now: number; masters: Masters | null }) {
  const left = Date.parse(e.endsAt) - now;
  return (
    <article className="card live-exam">
      <div>
        <h3>{e.title}</h3>
        <p className="secondary">{place(e, masters)}</p>
      </div>
      <p className="live-counts"><strong>{e.writing}</strong> writing, <strong>{e.finished}</strong> finished{e.needALook > 0 && <span>{e.needALook === 1 ? '1 needs a look' : `${e.needALook} need a look`}</span>}</p>
      <p className="live-left secondary">{left > 0 ? `Closes in ${formatRemaining(left)}` : 'Closed'}</p>
      <Link className="btn btn-primary" to={`/exams/${e.id}/live`} aria-label={`Watch ${e.title}`}>Watch</Link>
    </article>
  );
}

function Next({ e, masters }: { e: HomeExamDto; masters: Masters | null }) {
  const start = new Date(e.startsAt);
  return (
    <article className="upcoming-row">
      <div className="upcoming-date"><strong>{start.getDate()}</strong>{start.toLocaleDateString(undefined, { month: 'short' })}</div>
      <div>
        <h3>{e.canManage ? <Link to={`/exams/${e.id}/edit`}>{e.title}</Link> : e.title}</h3>
        <p className="secondary">{place(e, masters)}</p>
      </div>
      <time dateTime={e.startsAt}>{start.toLocaleTimeString(undefined, { timeStyle: 'short' })}</time>
    </article>
  );
}

const Task = ({ t, what }: { t: HomeTaskDto; what: string }) => <li><Link to={`/exams/${t.examId}/results`}>{t.title}</Link><span>{what}</span></li>;
