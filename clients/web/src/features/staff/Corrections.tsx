import { useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent, type ReactNode } from 'react';
import type { AttemptDto, Capability, ExamDto } from '../../api/types';
import { useAuth, useSession } from '../../auth/AuthContext';
import { formatDateTime } from '../../lib/format';
import { Button, Checkbox, ErrorBar, TextArea, TextField } from '../../ui';
import { Dialog } from '../../ui/Dialog';

// Minutes and a reason: what every correction needs. The server checks again and explains when a correction is switched off.
function CorrectionDialog({ open, title, confirm, minutesLabel, minutesOptional = false, children, extra, onClose, onSubmit }: {
  open: boolean; title: string; confirm: string; minutesLabel: string; minutesOptional?: boolean; children: ReactNode; extra?: ReactNode;
  onClose(): void; onSubmit(minutes: number | null, reason: string): Promise<unknown>;
}) {
  const formId = useId();
  const [minutes, setMinutes] = useState('');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const close = () => { setMinutes(''); setReason(''); setError(null); onClose(); };
  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(minutes === '' ? null : Number(minutes), reason.trim());
      close();
    } catch (x) {
      setError(x);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} title={title} onClose={close}
      actions={<><Button onClick={close}>Cancel</Button><Button type="submit" form={formId} variant="primary" busy={busy}>{confirm}</Button></>}>
      <form id={formId} className="stack" onSubmit={submit}>
        <div>{children}</div>
        {error !== null && <ErrorBar error={error} />}
        <TextField label={minutesLabel} type="number" min={1} max={240} step={1} inputMode="numeric" required={!minutesOptional} autoFocus
          value={minutes} onChange={e => setMinutes(e.target.value)} />
        <TextArea label="Reason (kept in the audit log)" rows={2} maxLength={500} required value={reason} onChange={e => setReason(e.target.value)} />
        {extra}
      </form>
    </Dialog>
  );
}

type Kind = 'extend' | 'reopen' | 'reset';
const NEEDS: Record<Kind, Capability> = { extend: 'ExtendTime', reopen: 'ReopenAttempts', reset: 'ResetAttempts' };
const LABEL: Record<Kind, string> = { extend: 'Give more time', reopen: 'Reopen', reset: 'Reset' };

// The corrections this person may make on this attempt, in its current state.
export function AttemptCorrections({ attempt, exam, studentName }: { attempt: AttemptDto; exam: ExamDto; studentName: string }) {
  const { api } = useAuth();
  const session = useSession();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState<Kind | null>(null);

  const possible: Kind[] = attempt.status === 'InProgress' ? ['extend', 'reset'] : attempt.status === 'Voided' ? [] : ['reopen', 'reset'];
  const allowed = possible.filter(k => session.canOnExam(NEEDS[k], exam));
  if (allowed.length === 0) return null;

  const windowOver = Date.now() >= Date.parse(exam.endsAt);
  const send = async (kind: Kind, body: object) => {
    await api.post(`/api/attempts/${attempt.id}/${kind}`, body);
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['attempt', String(attempt.id)] }),
      queryClient.invalidateQueries({ queryKey: ['attempts', String(attempt.examId)] }),
    ]);
  };

  return (
    <>
      {allowed.map(k => <Button key={k} onClick={() => setOpen(k)}>{LABEL[k]}</Button>)}
      <CorrectionDialog open={open === 'extend'} title={`Give ${studentName} more time`} confirm="Give more time" minutesLabel="Extra minutes"
        onClose={() => setOpen(null)} onSubmit={(minutes, reason) => send('extend', { minutes, reason })}>
        The exam now ends for them at {formatDateTime(attempt.deadlineAt)}. Their timer changes right away.
      </CorrectionDialog>
      <CorrectionDialog open={open === 'reopen'} title={`Reopen ${studentName}'s attempt`} confirm="Reopen" minutesLabel="Minutes to finish"
        onClose={() => setOpen(null)} onSubmit={(extraMinutes, reason) => send('reopen', { extraMinutes, reason })}>
        They carry on with the same question and code. The time starts now.
      </CorrectionDialog>
      <CorrectionDialog open={open === 'reset'} title={`Reset ${studentName}'s attempt`} confirm="Reset"
        minutesLabel={windowOver ? 'Minutes for the new attempt' : 'Minutes for the new attempt (optional)'} minutesOptional={!windowOver}
        onClose={() => setOpen(null)} onSubmit={(extraMinutes, reason) => send('reset', { extraMinutes, reason })}>
        This attempt stops counting, and they can start again from the beginning. Its code and evidence are kept.
      </CorrectionDialog>
    </>
  );
}

export function ExtendExamButton({ exam }: { exam: ExamDto }) {
  const { api } = useAuth();
  const session = useSession();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [extendWindow, setExtendWindow] = useState(true);
  if (!session.canOnExam('ExtendTime', exam)) return null;

  return (
    <>
      <Button onClick={() => setOpen(true)}>Give everyone more time</Button>
      <CorrectionDialog open={open} title="Give everyone more time" confirm="Give more time" minutesLabel="Extra minutes" onClose={() => setOpen(false)}
        extra={<Checkbox label="Also move the end of the exam, so late starters get the time too" checked={extendWindow} onChange={setExtendWindow} />}
        onSubmit={async (minutes, reason) => {
          await api.post(`/api/exams/${exam.id}/extend`, { minutes, reason, extendWindow });
          await Promise.all([
            queryClient.invalidateQueries({ queryKey: ['exam', String(exam.id)] }),
            queryClient.invalidateQueries({ queryKey: ['attempts', String(exam.id)] }),
          ]);
        }}>
        Everyone who is writing now gets the extra minutes.
      </CorrectionDialog>
    </>
  );
}
