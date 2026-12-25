import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { isLanguage, type AttemptDetailDto } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { Card, EmptyState, ErrorBar, Spinner } from '../../ui';
import { CodeEditor } from '../../ui/CodeEditor';
import type { SimilarAttemptDto, SimilarityDto } from './types';

export function SimilarCode({ examId, submitted }: { examId: number; submitted: number }) {
  const { api } = useAuth();
  const [open, setOpen] = useState<string | null>(null);
  // The number of submissions is part of the key: another one means comparing again.
  const similar = useQuery({ queryKey: ['similarity', examId, submitted], queryFn: () => api.get<SimilarityDto>(`/api/exams/${examId}/similarity`) });

  if (similar.isPending) return <div className="row secondary"><Spinner /> Comparing programs…</div>;
  if (similar.isError) return <ErrorBar error={similar.error} onRetry={() => similar.refetch()} />;
  const { compared, tooShort, pairs } = similar.data;
  const scope = `Compared ${compared} ${compared === 1 ? 'program' : 'programs'}${tooShort > 0 ? `; ${tooShort} ${tooShort === 1 ? 'was' : 'were'} too short to compare` : ''}.`;
  if (pairs.length === 0)
    return (
      <EmptyState title={compared < 2 ? 'Nothing to compare yet' : 'No two programs look alike'}>
        <>{scope} Pairs that share 60% or more of their code appear here, even with other names, spacing or comments.</>
      </EmptyState>
    );

  return (
    <div className="stack">
      <p className="secondary">
        {scope} Names, spacing and comments are ignored. A high number is a reason to read both programs, not proof of copying.
      </p>
      <ul className="pairs">
        {pairs.map(p => {
          const key = `${p.a.attemptId}-${p.b.attemptId}`;
          const isOpen = open === key;
          return (
            <li key={key}>
              <button type="button" className="similar-pair" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}>
                <strong className="pair-percent">{p.percent}%</strong>
                <span className="pair-names">{p.a.studentName} <span className="secondary">and</span> {p.b.studentName}</span>
                <span className="pair-question secondary">{p.language}, {p.questionText}</span>
                <span className="secondary" aria-hidden="true">{isOpen ? 'Close' : 'Compare'}</span>
              </button>
              {isOpen && <div className="pair-code"><Program who={p.a} /><Program who={p.b} /></div>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Program({ who }: { who: SimilarAttemptDto }) {
  const { api } = useAuth();
  const detail = useQuery({ queryKey: ['attempt', String(who.attemptId)], queryFn: () => api.get<AttemptDetailDto>(`/api/attempts/${who.attemptId}`) });
  const attempt = detail.data?.attempt;
  return (
    <Card as="article" className="program">
      <header>
        <strong>{who.studentName}</strong> <span className="secondary">{who.username}</span>
        <Link to={`/attempts/${who.attemptId}`}>Open attempt</Link>
      </header>
      {detail.isError ? <ErrorBar error={detail.error} onRetry={() => detail.refetch()} />
        : !attempt ? <Spinner />
        : <div className="program-code"><CodeEditor readOnly value={attempt.code} language={isLanguage(attempt.language) ? attempt.language : 'Python'} label={`Code by ${who.studentName}`} /></div>}
    </Card>
  );
}
