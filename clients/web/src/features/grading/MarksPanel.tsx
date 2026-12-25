import { useMutation, useQueryClient, type UseMutationResult } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { ApiError } from '../../api/client';
import type { AttemptDto, ExamDto, GradeDto } from '../../api/types';
import { useAuth, useSession } from '../../auth/AuthContext';
import { Badge, Button, Card, ErrorBar, Spinner, TextArea, TextField } from '../../ui';
import { TestResults } from './TestResults';
import './marksPanel.css';

interface GradeInput { marks: number | null; comment: string | null }

const isClosed = (a: AttemptDto) => a.status === 'Submitted' || a.status === 'AutoSubmitted';

// Waiting for the grader: the page asks again every few seconds until this is false.
export const isBeingMarked = (a: AttemptDto, grade: GradeDto | null) => isClosed(a) && !grade?.autoGradedAt;

// What an attempt scored and why; whoever may grade the exam can give other marks, comment and run the tests again.
export function MarksPanel({ attempt, grade, exam }: { attempt: AttemptDto; grade: GradeDto | null; exam: ExamDto }) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  const canGrade = useSession().canOnExam('GradeAttempts', exam) && isClosed(attempt);
  const refresh = () => Promise.all([['attempt'], ['attempts'], ['results']].map(queryKey => queryClient.invalidateQueries({ queryKey })));
  const regrade = useMutation({ mutationFn: () => api.post(`/api/attempts/${attempt.id}/regrade`), onSuccess: refresh });
  const save = useMutation({ mutationFn: (g: GradeInput) => api.put<GradeDto>(`/api/attempts/${attempt.id}/grade`, g), onSuccess: refresh });

  if (!isClosed(attempt))
    return (
      <Card className="stack">
        <h2 className="subtitle">Marks</h2>
        <p className="secondary">{attempt.status === 'Voided' ? "This attempt was voided, so it doesn't count and gets no marks." : 'The code is marked as soon as the student submits it.'}</p>
      </Card>
    );

  const marks = grade?.marks ?? null;
  const percent = marks === null ? null : Math.round((10_000 * marks) / grade!.maxMarks) / 100;
  const passed = marks !== null && 100 * marks >= exam.passPercent * grade!.maxMarks; // the server's rule: the shown percentage is rounded
  const waiting = isBeingMarked(attempt, grade);
  return (
    <Card className="stack">
      <div className="row marks-head">
        <h2 className="subtitle">Marks</h2>
        {canGrade && <Button variant="subtle" busy={regrade.isPending} disabled={waiting} onClick={() => regrade.mutate()}>Run the tests again</Button>}
      </div>
      {regrade.isError && <ErrorBar error={regrade.error} />}
      <div className="marks-panel">
        <div className="stack">
          <div className="marks-total" aria-live="polite">
            {marks === null
              ? <strong className="secondary">{waiting ? <><Spinner size={16} /> Running the tests…</> : 'No marks yet'}</strong>
              : <><strong className="display">{marks}</strong><span className="secondary">of {grade!.maxMarks}</span><Badge tone={passed ? 'success' : 'danger'}>{passed ? 'Pass' : 'Fail'}, {percent}%</Badge></>}
          </div>
          {grade?.manualMarks != null && (
            <p className="secondary">
              Given by {grade.gradedByName ?? 'a person'}. {grade.autoMarks !== null ? `The tests gave ${grade.autoMarks}.` : waiting ? 'The tests are running.' : 'The tests gave no marks.'}
            </p>
          )}
          {canGrade
            ? <MarksForm key={attempt.id} grade={grade} save={save} />
            : grade?.comment && <p className="marks-comment">{grade.comment}</p>}
        </div>
        <div>
          {grade && grade.results.length > 0 ? <TestResults results={grade.results} />
            : waiting ? marks !== null && <p className="row secondary"><Spinner size={16} /> Running the tests…</p>
            : <p className="secondary">This question has no test cases, or its code can't be run on this server. Read the code and give the marks yourself.</p>}
        </div>
      </div>
    </Card>
  );
}

const sameMarks = (a: string, b: string) => a === b || (a !== '' && b !== '' && Number(a) === Number(b));

// When the saved marks change, by this form or by someone else, a field that wasn't touched takes the new value.
// What is being typed stays, so saving the marks never eats the start of the comment.
export function MarksForm({ grade, save }: { grade: GradeDto | null; save: Pick<UseMutationResult<GradeDto, Error, GradeInput>, 'mutate' | 'error' | 'isError' | 'isPending' | 'isSuccess'> }) {
  const saved = { marks: grade?.manualMarks?.toString() ?? '', comment: grade?.comment ?? '' };
  const [marks, setMarks] = useState(saved.marks);
  const [comment, setComment] = useState(saved.comment);
  const [seen, setSeen] = useState(saved);
  if (seen.marks !== saved.marks || seen.comment !== saved.comment) {
    if (marks === seen.marks) setMarks(saved.marks);
    if (comment === seen.comment) setComment(saved.comment);
    setSeen(saved);
  }
  const changed = !sameMarks(marks, saved.marks) || comment.trim() !== saved.comment;
  const errors = save.error instanceof ApiError ? save.error.errors : undefined;
  function submit(e: FormEvent) {
    e.preventDefault();
    save.mutate({ marks: marks === '' ? null : Number(marks), comment: comment.trim() || null });
  }
  return (
    <form className="stack marks-form" onSubmit={submit}>
      <TextField label="Marks by hand" type="number" min={0} max={grade?.maxMarks} step={0.01} inputMode="decimal" value={marks} error={errors?.marks?.[0]}
        hint={grade?.autoMarks != null ? `Empty = ${grade.autoMarks} from the tests` : 'Empty = marks from the tests'} onChange={e => setMarks(e.target.value)} />
      <TextArea label="Comment for the student" maxLength={2000} value={comment} error={errors?.comment?.[0]} onChange={e => setComment(e.target.value)} />
      {save.isError && !errors && <ErrorBar error={save.error} />}
      <div className="row">
        <Button type="submit" variant="primary" busy={save.isPending} disabled={!changed}>Save marks</Button>
        {save.isSuccess && !changed && <span className="secondary" role="status">Saved.</span>}
      </div>
    </form>
  );
}
