import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { modeLabel } from '../../lib/format';
import type { Masters } from '../../lib/masters';
import { Badge, Button, ErrorBar, Select, TextField } from '../../ui';
import { Dialog } from '../../ui/Dialog';
import { fromLocalInput, toLocalInput } from '../staff/examForm';
import { masterOptions } from '../staff/ScheduleFields';
import { endAfter, formatWhen } from './calendar';
import { ClashList, ClashPanel, useClashCheck } from './clashes';
import { audienceOf, stateOf } from './examState';
import { InvigilatorSelect } from './InvigilatorSelect';
import type { ScheduleExam } from './types';

interface Draft { startsAt: string; endsAt: string; lengthMs: number; roomId: string; invigilatorId: string; reason: string }

const lengthOf = (startsAt: string, endsAt: string) => Date.parse(endsAt) - Date.parse(startsAt);
const draftOf = (e: ScheduleExam): Draft => ({
  startsAt: toLocalInput(e.startsAt), endsAt: toLocalInput(e.endsAt), lengthMs: lengthOf(e.startsAt, e.endsAt),
  roomId: e.roomId === null ? '' : String(e.roomId), invigilatorId: e.invigilatorId === null ? '' : String(e.invigilatorId), reason: '',
});
const idOrNull = (v: string) => (v ? Number(v) : null);

// The selected exam: its details, then moving it. Two dialogs in this order, so closing either returns focus to the calendar.
export function ExamDialogs({ exam, now, masters, onClose, onMoved }: {
  exam: ScheduleExam | null; now: Date; masters: Masters; onClose(): void; onMoved(exam: ScheduleExam): void;
}) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  const formId = useId();
  const [draft, setDraft] = useState<Draft | null>(null);
  const patch = (p: Partial<Draft>) => setDraft(d => d && { ...d, ...p });

  const length = draft ? lengthOf(draft.startsAt, draft.endsAt) : NaN;
  const problem = !draft ? undefined
    : Number.isNaN(length) ? 'Enter the start and end.'
    : length <= 0 ? 'The end must be after the start.'
    : Date.parse(draft.endsAt) <= now.getTime() ? 'That time is already over.' : undefined;
  const slot = draft && !problem
    ? { startsAt: fromLocalInput(draft.startsAt), endsAt: fromLocalInput(draft.endsAt), roomId: idOrNull(draft.roomId), invigilatorId: idOrNull(draft.invigilatorId) }
    : null;
  const check = useClashCheck(exam?.isActive && slot ? { examId: exam.id, branchId: exam.branchId, classId: exam.classId, batchId: exam.batchId, ...slot } : null);
  const clashing = !check.pending && !!check.clashes?.length;

  const move = useMutation({
    mutationFn: () => api.post<ScheduleExam>(`/api/exams/${exam!.id}/reschedule`, { ...slot, reason: draft!.reason.trim() || null }),
    onSuccess: moved => {
      void queryClient.invalidateQueries({ queryKey: ['schedule'] });
      void queryClient.invalidateQueries({ queryKey: ['exams'] });
      void queryClient.invalidateQueries({ queryKey: ['exam'] });
      setDraft(null);
      onMoved(moved);
    },
  });
  const close = () => { setDraft(null); move.reset(); onClose(); };
  const save = (e: FormEvent) => { e.preventDefault(); if (slot && !check.pending) move.mutate(); };

  const state = exam && stateOf(exam, now);
  return (
    <>
      <Dialog open={exam !== null && draft === null} title={exam?.title ?? ''} onClose={close}
        actions={<>
          <Button onClick={close}>Close</Button>
          {exam?.canManage && !exam.hasStarted && <Button variant="primary" onClick={() => setDraft(draftOf(exam))}>Reschedule</Button>}
        </>}>
        {exam && (
          <>
            {state !== 'next' && <div>
              {state === 'live' ? <Badge tone="success">Live now</Badge> : <Badge>{state === 'past' ? 'Finished' : 'Inactive: students can’t see it'}</Badge>}
            </div>}
            <dl className="exam-facts">
              <dt>When</dt><dd>{formatWhen(exam)}</dd>
              <dt>Time allowed</dt><dd>{exam.durationMinutes} minutes · {modeLabel(exam.mode)}</dd>
              <dt>Students</dt><dd>{audienceOf(exam)}</dd>
              <dt>Subject</dt><dd>{exam.subjectName ?? 'Not set'}</dd>
              <dt>Room</dt><dd>{exam.roomName ?? 'Not set'}</dd>
              <dt>Invigilator</dt><dd>{exam.invigilatorName ?? 'Not set'}</dd>
              <dt>Created by</dt><dd>{exam.createdByName}</dd>
            </dl>
            {exam.clashes.length > 0 && <div className="clash-panel" data-found="true"><ClashList clashes={exam.clashes} /></div>}
            {(exam.canManage || exam.canViewResults) && (
              <nav className="row" aria-label="Open this exam">
                {exam.canManage && <Link className="btn" to={`/exams/${exam.id}/edit`}>Edit</Link>}
                {exam.canViewResults && state === 'live' && <Link className="btn" to={`/exams/${exam.id}/live`}>Watch live</Link>}
                {exam.canViewResults && <Link className="btn" to={`/exams/${exam.id}/attempts`}>Attempts</Link>}
                {exam.canViewResults && <Link className="btn" to={`/exams/${exam.id}/results`}>Results</Link>}
              </nav>
            )}
            {exam.canManage && exam.hasStarted && state !== 'past' && <p className="secondary">Students have started, so it can't be moved.</p>}
          </>
        )}
      </Dialog>

      <Dialog open={exam !== null && draft !== null} title={`Reschedule ${exam?.title ?? ''}`} onClose={close}
        actions={<>
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" form={formId} variant="primary" busy={move.isPending} disabled={!slot || check.pending}>
            {clashing ? 'Reschedule anyway' : 'Reschedule'}
          </Button>
        </>}>
        {exam && draft && (
          <form id={formId} className="stack" onSubmit={save} noValidate>
            {move.error && <ErrorBar error={move.error} />}
            <TextField label="Starts" type="datetime-local" value={draft.startsAt} hint="The end moves with it. Your local time."
              onChange={e => patch({ startsAt: e.target.value, endsAt: endAfter(e.target.value, draft.lengthMs) })} />
            <TextField label="Ends" type="datetime-local" value={draft.endsAt} error={problem}
              onChange={e => patch({ endsAt: e.target.value, ...(lengthOf(draft.startsAt, e.target.value) > 0 && { lengthMs: lengthOf(draft.startsAt, e.target.value) }) })} />
            <Select label="Room (optional)" value={draft.roomId} onChange={e => patch({ roomId: e.target.value })}>
              <option value="">No room</option>{masterOptions(masters.rooms)}
            </Select>
            <InvigilatorSelect value={draft.invigilatorId} branchId={String(exam.branchId)} currentName={exam.invigilatorName} onChange={invigilatorId => patch({ invigilatorId })} />
            <TextField label="Reason (optional)" value={draft.reason} maxLength={500} hint="Kept in the audit log. Students are only told about the change."
              onChange={e => patch({ reason: e.target.value })} />
            {exam.isActive && <ClashPanel check={check} idle="Enter a time to check for clashes." />}
          </form>
        )}
      </Dialog>
    </>
  );
}
