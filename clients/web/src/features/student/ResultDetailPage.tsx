import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { isLanguage, type AttemptDetailDto, type StudentResultDto } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { formatDateTime } from '../../lib/format';
import { Badge, Button, Card, ErrorBar, InfoBar, Spinner } from '../../ui';
import { CodeEditor } from '../../ui/CodeEditor';
import { TestResults } from '../grading/TestResults';
import './student.css';

export function ResultDetailPage() {
  const { id } = useParams();
  const { api } = useAuth();
  const navigate = useNavigate();
  const detail = useQuery({ queryKey: ['attempt', id], queryFn: () => api.get<AttemptDetailDto>(`/api/attempts/${id}`), refetchOnMount: 'always' });
  const results = useQuery({ queryKey: ['my-results'], queryFn: () => api.get<StudentResultDto[]>('/api/me/results') });

  const error = detail.error ?? results.error;
  if (error) return <ErrorBar error={error} onRetry={() => { void detail.refetch(); void results.refetch(); }} />;
  if (!detail.data || !results.data) return <Spinner size={28} />;
  const { attempt, grade } = detail.data;
  const result = results.data.find(r => r.attemptId === attempt.id);

  return (
    <>
      <div className="page-header">
        <h1 className="title">{result?.examTitle ?? 'Result'}</h1>
        <Button onClick={() => navigate('/results')}>Back to results</Button>
      </div>
      {!result?.published ? <InfoBar title="The results aren't out yet.">You get a notification when your teacher publishes them.</InfoBar> : (
        <Card className="stack">
          <div className="result-head">
            {grade?.marks == null ? <p className="subtitle">Not marked</p> : (
              <>
                <p className="result-marks"><strong>{grade.marks}</strong> of {grade.maxMarks} marks</p>
                <Badge tone={result.passed ? 'success' : 'danger'}>{result.passed ? 'Passed' : 'Not passed'}</Badge>
                <span className="secondary">You need {result.passPercent}% to pass.</span>
              </>
            )}
          </div>
          {grade?.comment && <blockquote className="comment"><p>{grade.comment}</p><footer className="secondary">{grade.gradedByName ?? 'Your teacher'}</footer></blockquote>}
          {grade && grade.results.length > 0 && <TestResults results={grade.results} />}
        </Card>
      )}
      <Card className="stack">
        <h2 className="subtitle">Question</h2>
        <p className="question-text">{attempt.questionText}</p>
        <h2 className="subtitle">Your code{attempt.language && ` in ${attempt.language}`}</h2>
        <div className="code-box"><CodeEditor value={attempt.code} language={isLanguage(attempt.language) ? attempt.language : 'Python'} readOnly label="Your code" /></div>
        {attempt.submittedAt && <p className="secondary">Submitted {formatDateTime(attempt.submittedAt)}</p>}
      </Card>
    </>
  );
}
