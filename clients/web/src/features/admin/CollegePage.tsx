import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ApiError } from '../../api/client';
import type { MasterDto } from '../../api/types';
import { useAuth, useSession } from '../../auth/AuthContext';
import { useMasters, type MasterKind } from '../../lib/masters';
import { Button, Card, DataTable, EmptyState, ErrorBar, Spinner, Tabs, TextField, Toggle, type Column } from '../../ui';
import { FormDialog, idOf, textOf, useForm } from './form';
import type { SettingsDto } from './types';
import './admin.css';

const LISTS: { key: MasterKind; label: string; one: string; example: string; about: string }[] = [
  { key: 'branches', label: 'Departments', one: 'department', example: 'Computer Engineering', about: 'Exams, people and roles belong to departments.' },
  { key: 'classes', label: 'Years', one: 'year', example: 'TE', about: 'The years of study. Every department uses the same list.' },
  { key: 'batches', label: 'Batches', one: 'batch', example: 'A1', about: 'The groups a year is split into. Every student is in one.' },
  { key: 'subjects', label: 'Subjects', one: 'subject', example: 'Data Structures (CS301)', about: 'Used by exams and the question bank.' },
  { key: 'rooms', label: 'Rooms', one: 'room', example: 'Lab 3', about: 'With the number of seats, scheduling can warn when a room is too small.' },
];
type Tab = MasterKind | 'rules';

export function CollegePage() {
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const tabs: { key: Tab; label: string }[] = [
    ...(session.hasEverywhere('ManageMasters') ? LISTS.map(({ key, label }) => ({ key, label })) : []),
    ...(session.hasEverywhere('ManageSettings') ? [{ key: 'rules' as const, label: 'Exam rules' }] : []),
  ];
  const tab = tabs.find(t => t.key === params.get('tab')) ?? tabs[0];
  const list = LISTS.find(l => l.key === tab?.key);

  return (
    <>
      <h1 className="title">College setup</h1>
      {!tab ? <EmptyState title="You can't change the college setup">It needs a role for the whole college. Ask a Super Admin.</EmptyState> : <>
        <Tabs label="College setup" tabs={tabs} value={tab.key} onChange={key => setParams({ tab: key }, { replace: true })} />
        <div className="view setup" role="tabpanel" aria-label={tab.label} key={tab.key}>
          {list ? <MasterList {...list} kind={list.key} /> : <Rules />}
        </div>
      </>}
    </>
  );
}

function MasterList({ kind, label, one, example, about }: { kind: MasterKind; label: string; one: string; example: string; about: string }) {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  const masters = useMasters();
  const [added, setAdded] = useState(0); // a new key empties the form and puts the cursor back in it
  const [open, setOpen] = useState<{ what: 'edit' | 'delete'; item: MasterDto } | null>(null);
  const rooms = kind === 'rooms';
  const refresh = () => queryClient.invalidateQueries({ queryKey: [kind] });
  const requestOf = (d: FormData) => ({ name: textOf(d, 'name'), capacity: idOf(d, 'capacity') });

  const add = useForm(async d => { await api.post(`/api/${kind}`, requestOf(d)); await refresh(); setAdded(n => n + 1); });

  if (!masters.data) return masters.error ? <ErrorBar error={masters.error} onRetry={masters.refetch} /> : <Spinner size={28} />;
  const items = masters.data[kind];
  const columns: Column<MasterDto>[] = [
    { header: 'Name', cell: m => m.name },
    ...(rooms ? [{ header: 'Seats', width: '100px', cell: (m: MasterDto) => m.capacity ?? <span className="secondary">Not set</span> }] : []),
    {
      header: 'Actions', width: '160px',
      cell: m => (
        <div className="row">
          <Button variant="subtle" aria-label={`Edit ${m.name}`} onClick={() => setOpen({ what: 'edit', item: m })}>Edit</Button>
          <Button variant="subtle" aria-label={`Delete ${m.name}`} onClick={() => setOpen({ what: 'delete', item: m })}>Delete</Button>
        </div>
      ),
    },
  ];
  const seats = (error?: string, value?: number | null) => rooms && (
    <TextField name="capacity" label="Seats (optional)" type="number" min={1} max={10000} inputMode="numeric" defaultValue={value ?? ''} error={error} />
  );

  return (
    <>
      <p className="secondary">{about}</p>
      <form className="add-row" key={added} onSubmit={add.onSubmit}>
        <TextField name="name" label={`New ${one}`} placeholder={`e.g. ${example}`} required maxLength={100} autoComplete="off" autoFocus={added > 0} error={add.error('name')} />
        {rooms && <div className="seats">{seats(add.error('capacity'))}</div>}
        <Button type="submit" variant="primary" busy={add.busy}>Add {one}</Button>
      </form>
      {add.bar}
      {items.length === 0 ? <EmptyState title={`No ${label.toLowerCase()} yet`}>Add the first one above.</EmptyState>
        : <DataTable caption={label} rows={items} columns={columns} rowKey={m => m.id} empty="" />}

      <FormDialog open={open?.what === 'edit'} title={`Edit ${one}`} action="Save" onClose={() => setOpen(null)}
        onSubmit={async d => { await api.put(`/api/${kind}/${open?.item.id}`, requestOf(d)); await refresh(); }}>
        {error => <>
          <TextField name="name" label="Name" required maxLength={100} defaultValue={open?.item.name} autoFocus error={error('name')} />
          {seats(error('capacity'), open?.item.capacity)}
        </>}
      </FormDialog>
      <FormDialog open={open?.what === 'delete'} title={`Delete ${open?.item.name ?? ''}?`} action={`Delete ${one}`} variant="danger" onClose={() => setOpen(null)}
        onSubmit={async () => {
          try {
            await api.del(`/api/${kind}/${open?.item.id}`);
          } catch (e) {
            throw e instanceof ApiError && e.status === 409 ? new ApiError(409, 'In use.', `Exams, people or questions still use this ${one}, so it can't be deleted.`) : e;
          }
          await refresh();
        }}>
        <p>Only a {one} that nothing uses can be deleted.</p>
      </FormDialog>
    </>
  );
}

const RULES: { key: keyof SettingsDto; label: string; help: string }[] = [
  { key: 'allowAttemptReset', label: 'Allow resetting attempts', help: 'Staff can cancel an attempt so the student starts again.' },
  { key: 'allowAttemptReopen', label: 'Allow reopening attempts', help: 'Staff can let a student continue after submitting.' },
  { key: 'allowTimeExtension', label: 'Allow extending time', help: 'Staff can give more minutes during an exam.' },
  { key: 'allowQuestionEditAfterAttempts', label: 'Allow editing questions after the start', help: 'Staff can change questions once students have begun.' },
];

function Rules() {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api.get<SettingsDto>('/api/settings') });
  const save = useMutation({
    mutationFn: (next: SettingsDto) => api.put<SettingsDto>('/api/settings', next),
    onSuccess: s => queryClient.setQueryData(['settings'], s),
  });
  if (!settings.data) return settings.isError ? <ErrorBar error={settings.error} onRetry={() => settings.refetch()} /> : <Spinner size={28} />;
  const shown = save.isPending ? save.variables : settings.data;
  return (
    <>
      <p className="secondary">These apply to every exam. A rule that is off here can't be turned on for one exam. Changes save as you make them and are written to the audit log.</p>
      {save.error !== null && <ErrorBar error={save.error} />}
      <Card className="stack">
        {RULES.map(r => (
          <div key={r.key} className="switch-row">
            <Toggle label={r.label} checked={shown[r.key]} disabled={save.isPending} onChange={on => save.mutate({ ...settings.data, [r.key]: on })} />
            <p className="secondary">{r.help}</p>
          </div>
        ))}
      </Card>
    </>
  );
}
