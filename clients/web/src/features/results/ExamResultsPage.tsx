import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { ExamDto } from '../../api/types';
import { useAuth, useSession } from '../../auth/AuthContext';
import { formatDateTime, formatWindow } from '../../lib/format';
import { scopeLabel, useMasters } from '../../lib/masters';
import { Button, ErrorBar, EmptyState, Spinner, Stat, Tabs } from '../../ui';
import { Dialog } from '../../ui/Dialog';
import { Marksheet } from './Marksheet';
import { csvFileName, marksheetCsv } from './resultRows';
import { SimilarCode } from './SimilarCode';
import type { ExamResultsDto } from './types';
import './results.css';

type Ask = 'publish' | 'unpublish' | 'regrade';

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const percent = (v: number | null) => (v === null ? '–' : `${v}%`);

export function ExamResultsPage() {
  const { id } = useParams();
  const { api } = useAuth();
  const session = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const masters = useMasters().data;
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'similar' ? 'similar' : 'marks';
  const [asking, setAsking] = useState<Ask | null>(null);

  const exam = useQuery({ queryKey: ['exam', id], queryFn: () => api.get<ExamDto>(`/api/exams/${id}`) });
  const results = useQuery({
    queryKey: ['results', id],
    queryFn: () => api.get<ExamResultsDto>(`/api/exams/${id}/results`),
    // Marks arrive on their own while the grader works through the queue; students finish more slowly.
    refetchInterval: q => {
      const r = q.state.data;
      return !r ? false : r.rows.some(row => row.attemptId !== null && row.status !== 'InProgress' && row.marks === null && !row.needsMarking) ? 4000 : r.inProgress > 0 ? 20_000 : false;
    },
  });
  const act = useMutation({
    mutationFn: (what: Ask) => api.post(`/api/exams/${id}/${what === 'regrade' ? 'regrade' : `results/${what}`}`),
    onSettled: () => {
      setAsking(null);
      return Promise.all([['results', id], ['exam', id], ['attempt']].map(queryKey => queryClient.invalidateQueries({ queryKey })));
    },
  });

  if (!exam.data || !results.data) { // a failed refresh later on keeps what is already on screen
    const error = exam.error ?? results.error;
    return error ? <ErrorBar error={error} onRetry={() => { void exam.refetch(); void results.refetch(); }} /> : <Spinner size={28} />;
  }
  const [e, r] = [exam.data, results.data];
  const over = Date.parse(r.endsAt) <= Date.now();
  const canStart = over || !e.isActive ? 0 : r.students - r.appeared; // published marks show at once, so nobody may still be about to write
  const waiting = [
    r.inProgress > 0 && `${count(r.inProgress, 'student is', 'students are')} still working`,
    r.pending > 0 && `${count(r.pending, 'attempt has', 'attempts have')} no marks yet`,
  ].filter(Boolean).join(' and ');

  function download() {
    // The BOM makes Excel read names in Indian scripts correctly.
    const url = URL.createObjectURL(new Blob(['\uFEFF', marksheetCsv(r.rows, over)], { type: 'text/csv;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = csvFileName(r.title);
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const dialogs: Record<Ask, { title: string; body: ReactNode; confirm: string }> = {
    publish: {
      title: 'Publish these results?',
      confirm: 'Publish results',
      body: (
        <p>{count(r.appeared, 'student gets', 'students get')} a notification and can see their marks, your comments and how each test went. Hidden tests stay hidden.</p>
      ),
    },
    unpublish: {
      title: 'Unpublish these results?',
      confirm: 'Unpublish',
      body: <p>Students will no longer see their marks. Publishing again sends a new notification.</p>,
    },
    regrade: {
      title: 'Mark every submission again?',
      confirm: 'Mark again',
      body: (
        <p>
          Each program is run against the question's current test cases. Marks given by hand and comments stay as they are.
          {r.publishedAt && ' Until a program has been run, its student sees no marks.'}
        </p>
      ),
    },
  };

  return (
    <>
      <div className="page-header">
        <div className="results-heading">
          <h1 className="title">{r.title}</h1>
          <p className="secondary">{['Results', masters && scopeLabel(masters, e), formatWindow(e.startsAt, e.endsAt)].filter(Boolean).join(', ')}</p>
        </div>
        <div className="row">
          <Button onClick={() => navigate('/exams')}>Back to exams</Button>
          <Button onClick={download} disabled={r.rows.length === 0}>Download CSV</Button>
          {session.canOnExam('GradeAttempts', e) && r.appeared > r.inProgress && <Button onClick={() => setAsking('regrade')}>Mark again</Button>}
          {session.canOnExam('PublishResults', e) && (r.publishedAt
            ? <Button onClick={() => setAsking('unpublish')}>Unpublish</Button>
            : <Button variant="primary" disabled={r.appeared === 0 || waiting !== '' || canStart > 0} aria-describedby="publish-state" onClick={() => setAsking('publish')}>Publish results</Button>)}
        </div>
      </div>
      {act.isError && <ErrorBar error={act.error} />}

      <p id="publish-state" className="publish-state" data-published={r.publishedAt !== null || undefined}>
        {r.publishedAt
          ? <><strong>Published</strong> {formatDateTime(r.publishedAt)}{r.publishedByName && ` by ${r.publishedByName}`}.{waiting && ` Since then, ${waiting}.`}</>
          : <><strong>Not published.</strong> {r.appeared === 0 ? 'Nobody has taken this exam yet.' : waiting ? `You can publish once everyone has marks: ${waiting}.` : canStart > 0 ? `${count(canStart, 'student', 'students')} can still start this exam until ${formatDateTime(r.endsAt)}. Publish after that, or deactivate the exam to publish now.` : 'Everyone who took it has marks, so the results are ready to publish.'}</>}
      </p>

      <div className="stats results-stats">
        <Stat label="Took the exam" value={r.appeared} note={`of ${count(r.students, 'student', 'students')}`} />
        <Stat label="Passed" value={r.passed} note={r.graded > 0 ? `${Math.round((100 * r.passed) / r.graded)}% of ${r.graded} marked` : `pass mark ${r.passPercent}%`} />
        <Stat label="Average" value={percent(r.average)} note={`pass mark ${r.passPercent}%`} />
        <Stat label="Highest" value={percent(r.highest)} />
        <Stat label="Lowest" value={percent(r.lowest)} />
      </div>

      <Tabs label="Results" value={tab} onChange={t => setParams(t === 'marks' ? {} : { tab: t }, { replace: true })}
        tabs={[{ key: 'marks', label: 'Marksheet' }, { key: 'similar', label: 'Similar code' }]} />
      {tab === 'similar' ? <SimilarCode examId={r.examId} submitted={r.appeared - r.inProgress} />
        : r.rows.length > 0 ? <Marksheet rows={r.rows} examOver={over} passPercent={r.passPercent} />
        : <EmptyState title="No students in this exam's department, year or batch"><>Add students under People, or check who the exam is for. <Link to="/exams">Back to exams</Link></></EmptyState>}

      <Dialog open={asking !== null} title={asking ? dialogs[asking].title : ''} onClose={() => setAsking(null)}
        actions={asking && <>
          <Button onClick={() => setAsking(null)}>Cancel</Button>
          <Button variant={asking === 'unpublish' ? 'danger' : 'primary'} busy={act.isPending} onClick={() => act.mutate(asking)}>{dialogs[asking].confirm}</Button>
        </>}>
        {asking && dialogs[asking].body}
      </Dialog>
    </>
  );
}
