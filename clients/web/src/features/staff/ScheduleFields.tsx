import type { ExamMode, MasterDto } from '../../api/types';
import type { Masters } from '../../lib/masters';
import { Card, Select, TextField } from '../../ui';
import type { ExamForm, FormErrors } from './examForm';

export const masterOptions = (list: MasterDto[]) => list.map(m => <option key={m.id} value={m.id}>{m.name}</option>);

// When, where and for whom. Part of the exam editor.
export function ScheduleFields({ form, errors, masters, update }: {
  form: ExamForm; errors: FormErrors; masters: Masters; update(patch: Partial<ExamForm>): void;
}) {
  return (
    <>
      <Card className="stack">
        <TextField label="Title" value={form.title} error={errors.title} onChange={e => update({ title: e.target.value })} />
        <div className="grid-2">
          <TextField label="Starts" type="datetime-local" value={form.startsAt} onChange={e => update({ startsAt: e.target.value })} hint="Your local time." />
          <TextField label="Ends" type="datetime-local" value={form.endsAt} error={errors.endsAt} onChange={e => update({ endsAt: e.target.value })} />
          <TextField label="Duration (minutes)" type="number" min={1} inputMode="numeric" value={form.durationMinutes} error={errors.durationMinutes}
            onChange={e => update({ durationMinutes: e.target.value })} />
          <Select label="Mode" value={form.mode} onChange={e => update({ mode: e.target.value as ExamMode })}>
            <option value="DesktopOnly">Desktop only (strict proctoring)</option>
            <option value="WebAllowed">Web allowed</option>
          </Select>
          <Select label="Subject (optional)" value={form.subjectId} onChange={e => update({ subjectId: e.target.value })}>
            <option value="">No subject</option>{masterOptions(masters.subjects)}
          </Select>
          <Select label="Room (optional)" value={form.roomId} onChange={e => update({ roomId: e.target.value })}>
            <option value="">No room</option>{masterOptions(masters.rooms)}
          </Select>
          <TextField label="Pass mark (%)" type="number" min={0} max={100} inputMode="numeric" value={form.passPercent} error={errors.passPercent}
            onChange={e => update({ passPercent: e.target.value })} />
        </div>
      </Card>

      <Card className="stack">
        <h2 className="subtitle">Who takes it</h2>
        <div className="grid-3">
          <Select label="Department" value={form.branchId} error={errors.branchId} onChange={e => update({ branchId: e.target.value })}>
            <option value="">Choose…</option>{masterOptions(masters.branches)}
          </Select>
          <Select label="Year (optional)" value={form.classId} onChange={e => update({ classId: e.target.value })}>
            <option value="">Whole department</option>{masterOptions(masters.classes)}
          </Select>
          <Select label="Batch (optional)" value={form.batchId} onChange={e => update({ batchId: e.target.value })}>
            <option value="">Whole year</option>{masterOptions(masters.batches)}
          </Select>
        </div>
      </Card>
    </>
  );
}
