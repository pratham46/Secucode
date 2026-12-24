import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useBlocker, useSearchParams } from 'react-router-dom';
import { ApiError } from '../../api/client';
import type { Difficulty } from '../../api/types';
import { useAuth, useSession } from '../../auth/AuthContext';
import { useMasters } from '../../lib/masters';
import { Button, Card, ErrorBar, focusFirstProblem, InfoBar, Select, Spinner, TextArea, TextField } from '../../ui';
import { Dialog } from '../../ui/Dialog';
import { bankDepartments, count, DIFFICULTIES, draftFrom, emptyDraft, toBankRequest, validateDraft, type BankDraft, type BankErrors, type BankQuestionDto } from './bank';
import { options } from './BankFilters';
import { TestCasesEditor } from './TestCasesEditor';
import { TrySolution } from './TrySolution';

// id null = a new question. Someone who may only use the question sees it read-only, and can still try a solution.
export function BankQuestionEditor({ id }: { id: string | null }) {
  const { api } = useAuth();
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const queryClient = useQueryClient();
  const masters = useMasters();
  const question = useQuery({
    queryKey: ['bank-question', id], queryFn: () => api.get<BankQuestionDto>(`/api/question-bank/${encodeURIComponent(id!)}`), enabled: id !== null, refetchOnMount: 'always',
  });
  const departments = masters.data ? bankDepartments(session, masters.data.branches) : null;

  const [draft, setDraft] = useState<BankDraft | null>(null);
  const [errors, setErrors] = useState<BankErrors>({});
  const [deleting, setDeleting] = useState(false);
  const dirty = useRef(false);
  const ready = departments !== null && (id === null || (question.data !== undefined && !question.isFetching));
  useEffect(() => {
    if (ready && draft === null) setDraft(question.data ? draftFrom(question.data) : emptyDraft(departments!.length === 1 ? String(departments![0].id) : ''));
  }, [ready, draft, question.data, departments]);
  useEffect(() => scrollTo(0, 0), []);

  // Leaving with unsaved changes asks first, like the exam editor.
  const blocker = useBlocker(({ currentLocation: a, nextLocation: b }) => dirty.current && a.pathname + a.search !== b.pathname + b.search);
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    addEventListener('beforeunload', onUnload);
    return () => removeEventListener('beforeunload', onUnload);
  }, []);

  const close = () => {
    const next = new URLSearchParams(params);
    next.delete('edit');
    setParams(next);
  };
  const changed = async () => {
    dirty.current = false;
    queryClient.removeQueries({ queryKey: ['bank-question', id] });
    await queryClient.invalidateQueries({ queryKey: ['question-bank'] });
    close();
  };
  const save = useMutation({
    mutationFn: (d: BankDraft) => (id === null ? api.post('/api/question-bank', toBankRequest(d)) : api.put(`/api/question-bank/${id}`, toBankRequest(d))),
    onSuccess: changed,
    onError: e => { if (e instanceof ApiError && e.errors) setErrors(Object.fromEntries(Object.entries(e.errors).map(([field, messages]) => [field, messages[0]]))); },
  });
  const remove = useMutation({ mutationFn: () => api.del(`/api/question-bank/${id}`), onSuccess: changed, onSettled: () => setDeleting(false) });

  const loadError = question.error ?? masters.error;
  if (loadError)
    return (
      <>
        <div className="page-header"><h1 className="title">Question</h1><Button onClick={close}>Back to the bank</Button></div>
        <ErrorBar error={loadError} onRetry={() => { void question.refetch(); masters.refetch(); }} />
      </>
    );
  if (!draft || !masters.data || !departments) return <Spinner size={28} />;

  const readOnly = question.data?.canEdit === false;
  const update = (patch: Partial<BankDraft>) => {
    dirty.current = true;
    setDraft(d => d && { ...d, ...patch });
  };
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (readOnly) return;
    const found = validateDraft(draft!);
    setErrors(found);
    if (Object.keys(found).length > 0) focusFirstProblem(e.currentTarget);
    else save.mutate(draft!);
  }
  const used = question.data?.usedInExams ?? 0;

  return (
    <form className="stack bank-editor" onSubmit={submit} noValidate>
      <div className="page-header">
        <h1 className="title">{id === null ? 'New question' : readOnly ? 'Question' : 'Edit question'}</h1>
        <Button onClick={close}>{readOnly ? 'Back to the bank' : 'Cancel'}</Button>
        {id !== null && !readOnly && <Button onClick={() => setDeleting(true)}>Delete</Button>}
        {!readOnly && <Button type="submit" variant="primary" busy={save.isPending}>Save question</Button>}
      </div>
      {(save.error ?? remove.error) !== null && <ErrorBar error={save.error ?? remove.error} />}
      {readOnly && <InfoBar title={`This question belongs to ${question.data!.ownerName}.`}>You can use it in your exams, but not change it here.</InfoBar>}

      <Card className="stack">
        <TextField label="Title" value={draft.title} error={errors.title} readOnly={readOnly} autoFocus={id === null} onChange={e => update({ title: e.target.value })}
          hint="For finding it in the bank. Students don't see it." />
        <TextArea label="Question" rows={7} value={draft.text} error={errors.text} readOnly={readOnly} onChange={e => update({ text: e.target.value })} />
        <div className="bank-facts">
          <Select label="Department" value={draft.branchId} error={errors.branchId} disabled={readOnly} onChange={e => update({ branchId: e.target.value })}>
            {!draft.branchId && <option value="">Choose…</option>}{options(departments)}
          </Select>
          <Select label="Subject (optional)" value={draft.subjectId} error={errors.subjectId} disabled={readOnly} onChange={e => update({ subjectId: e.target.value })}>
            <option value="">No subject</option>{options(masters.data.subjects)}
          </Select>
          <Select label="Difficulty" value={draft.difficulty} error={errors.difficulty} disabled={readOnly} onChange={e => update({ difficulty: e.target.value as Difficulty })}>
            {DIFFICULTIES.map(d => <option key={d}>{d}</option>)}
          </Select>
          <TextField label="Marks" type="number" min={1} max={1000} value={draft.marks} error={errors.marks} readOnly={readOnly} onChange={e => update({ marks: e.target.value })} />
        </div>
        {used > 0 && !readOnly && <p className="secondary">Copied into {count(used, 'exam')}. Changes here don't reach {used === 1 ? 'it' : 'them'}.</p>}
      </Card>

      <Card className="stack">
        <h2 className="subtitle">Test cases</h2>
        <TestCasesEditor tests={draft.testCases} readOnly={readOnly} showErrors={errors.testCases !== undefined} onChange={testCases => update({ testCases })} />
      </Card>

      <TrySolution tests={draft.testCases} />

      <Dialog open={deleting} title="Delete this question?" onClose={() => setDeleting(false)}
        actions={<>
          <Button onClick={() => setDeleting(false)}>Cancel</Button>
          <Button variant="danger" busy={remove.isPending} onClick={() => remove.mutate()}>Delete</Button>
        </>}>
        <p>“{question.data?.title}” will be removed from the bank.{used > 0 && ` The ${used === 1 ? 'exam that copied it keeps its' : `${used} exams that copied it keep their`} copy.`}</p>
      </Dialog>
      <Dialog open={blocker.state === 'blocked'} title="Leave without saving?" onClose={() => blocker.reset?.()}
        actions={<>
          <Button onClick={() => blocker.reset?.()}>Stay</Button>
          <Button variant="danger" onClick={() => blocker.proceed?.()}>Leave</Button>
        </>}>
        <p>Your changes to this question will be lost.</p>
      </Dialog>
    </form>
  );
}
