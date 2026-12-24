import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useBlocker, useNavigate, useParams } from 'react-router-dom';
import type { ExamDto } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { useMasters } from '../../lib/masters';
import { Button, Card, ErrorBar, focusFirstProblem, Spinner, Toggle } from '../../ui';
import { Dialog } from '../../ui/Dialog';
import { emptyForm, formFromExam, toRequest, validate, type ExamForm, type FormErrors } from './examForm';
import { QuestionsEditor } from './QuestionsEditor';
import { ScheduleFields } from './ScheduleFields';

export function ExamEditorPage() {
  const { id } = useParams();
  const editing = id !== undefined;
  const { api } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const masters = useMasters();
  const exam = useQuery({ queryKey: ['exam', id], queryFn: () => api.get<ExamDto>(`/api/exams/${id}`), enabled: editing, refetchOnMount: 'always' });

  const [form, setForm] = useState<ExamForm | null>(() => (editing ? null : emptyForm()));
  const [errors, setErrors] = useState<FormErrors>({});
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const dirty = useRef(false);

  useEffect(() => {
    if (exam.data && !exam.isFetching && form === null) setForm(formFromExam(exam.data));
  }, [exam.data, exam.isFetching, form]);

  // Leaving with unsaved changes: in-app navigation asks; closing the tab gets the browser's own prompt.
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty.current && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    const onUnload = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    addEventListener('beforeunload', onUnload);
    return () => removeEventListener('beforeunload', onUnload);
  }, []);

  const update = (patch: Partial<ExamForm>) => {
    dirty.current = true;
    setForm(f => (f ? { ...f, ...patch } : f));
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    const found = validate(form);
    setErrors(found);
    if (Object.keys(found).length > 0) return focusFirstProblem(e.currentTarget as HTMLFormElement);
    setSaving(true);
    setSaveError(null);
    try {
      const body = toRequest(form);
      if (editing) await api.put(`/api/exams/${id}`, body);
      else await api.post('/api/exams', body);
      dirty.current = false;
      await queryClient.invalidateQueries({ queryKey: ['exams'] });
      await queryClient.invalidateQueries({ queryKey: ['exam', id] });
      navigate('/exams');
    } catch (x) {
      setSaveError(x);
      setSaving(false);
    }
  }

  const loadError = exam.error ?? masters.error;
  if (loadError)
    return <ErrorBar error={loadError} onRetry={() => { void exam.refetch(); masters.refetch(); }} />;
  if (!form || !masters.data) return <Spinner size={28} />;

  return (
    <form className="stack" onSubmit={save} noValidate>
      <div className="page-header">
        <h1 className="title">{editing ? 'Edit exam' : 'New exam'}</h1>
        <Button onClick={() => navigate('/exams')}>Cancel</Button>
        <Button type="submit" variant="primary" busy={saving}>Save exam</Button>
      </div>
      {saveError !== null && <ErrorBar error={saveError} />}

      <ScheduleFields examId={editing ? Number(id) : null} form={form} errors={errors} masters={masters.data} update={update} />

      <Card className="stack">
        <h2 className="subtitle">Settings</h2>
        <Toggle label="Active (students can see it)" checked={form.isActive} onChange={v => update({ isActive: v })} />
        <Toggle label="Allow editing questions after attempts" checked={form.allowQuestionEditAfterAttempts} onChange={v => update({ allowQuestionEditAfterAttempts: v })} />
        <Toggle label="Allow resetting attempts" checked={form.allowAttemptReset} onChange={v => update({ allowAttemptReset: v })} />
        <Toggle label="Allow reopening attempts" checked={form.allowAttemptReopen} onChange={v => update({ allowAttemptReopen: v })} />
        <Toggle label="Allow time extensions" checked={form.allowTimeExtension} onChange={v => update({ allowTimeExtension: v })} />
      </Card>

      <QuestionsEditor questions={form.questions} error={errors.questions} onChange={questions => update({ questions })} />

      <Dialog open={blocker.state === 'blocked'} title="Leave without saving?" onClose={() => blocker.reset?.()}
        actions={<>
          <Button onClick={() => blocker.reset?.()}>Stay</Button>
          <Button variant="danger" onClick={() => blocker.proceed?.()}>Leave</Button>
        </>}>
        <p>Your changes to this exam will be lost.</p>
      </Dialog>
    </form>
  );
}
