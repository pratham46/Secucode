import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import type { StudentResultDto } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { formatDateTime } from '../../lib/format';
import { Badge, DataTable, EmptyState, ErrorBar, Spinner, type Column } from '../../ui';
import './student.css';

export function Outcome({ r }: { r: StudentResultDto }) {
  if (!r.published) return <span className="secondary">Not out yet</span>;
  if (r.marks === null) return <span className="secondary">Not marked</span>;
  return (
    <span className="outcome">
      <span className="marks"><strong>{r.marks}</strong> of {r.maxMarks}</span>
      <Badge tone={r.passed ? 'success' : 'danger'}>{r.passed ? 'Passed' : 'Not passed'}</Badge>
    </span>
  );
}

const columns: Column<StudentResultDto>[] = [
  { header: 'Exam', cell: r => <Link to={`/results/${r.attemptId}`}>{r.examTitle}</Link> },
  { header: 'Subject', cell: r => r.subjectName ?? '' },
  { header: 'Submitted', cell: r => formatDateTime(r.takenAt) },
  { header: 'Result', cell: r => <Outcome r={r} /> },
];

export function ResultsPage() {
  const { api } = useAuth();
  const results = useQuery({ queryKey: ['my-results'], queryFn: () => api.get<StudentResultDto[]>('/api/me/results'), refetchOnMount: 'always' });
  return (
    <>
      <h1 className="title">Results</h1>
      {results.isPending ? <Spinner size={28} />
        : results.isError ? <ErrorBar error={results.error} onRetry={() => results.refetch()} />
        : results.data.length === 0 ? <EmptyState title="No finished exams yet">Your marks appear here once a teacher publishes them.</EmptyState>
        : <DataTable caption="Your results" rows={results.data} columns={columns} rowKey={r => r.attemptId} empty="" />}
    </>
  );
}
