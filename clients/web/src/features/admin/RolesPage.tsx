import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { Link, useBlocker, useSearchParams } from 'react-router-dom';
import type { Capability } from '../../api/types';
import { useAuth, useSession } from '../../auth/AuthContext';
import { Badge, Button, Card, ErrorBar, InfoBar, Spinner, TextArea, TextField } from '../../ui';
import { Dialog } from '../../ui/Dialog';
import { useRoles } from './AssignmentFields';
import { FormDialog, textOf, useForm } from './form';
import { changedGrants, LEVEL_LABELS, LEVELS, levelsOf, myRank, toDraft, toGrants } from './roleRules';
import type { RoleDto } from './types';
import './admin.css';

interface Described { name: string; help: string; own?: boolean } // own: "own exams" means something for it

const GROUPS: { title: string; capabilities: Partial<Record<Capability, Described>> }[] = [
  {
    title: 'People and setup',
    capabilities: {
      ManageUsers: { name: 'Manage people', help: 'Add students, edit and deactivate people, reset passwords and PINs.' },
      AssignRoles: { name: 'Give staff roles', help: 'Add, change and remove staff roles ranked below their own.' },
      ManageRoles: { name: 'Manage roles', help: 'Create roles and change this grid. Needs a role for the whole college.' },
      ManageMasters: { name: 'Manage college lists', help: 'Departments, years, batches, subjects and rooms. Needs a role for the whole college.' },
      ManageSettings: { name: 'Change college rules', help: 'The switches that apply to every exam. Needs a role for the whole college.' },
    },
  },
  {
    title: 'Exams',
    capabilities: {
      CreateExams: { name: 'Create exams', help: 'People always manage the exams they created themselves.' },
      ManageExams: { name: 'Manage exams', help: 'Edit, reschedule, activate and delete exams.', own: true },
      ManageQuestionBank: { name: 'Use the question bank', help: 'With own: see all questions, edit their own. In scope: edit everyone’s.', own: true },
      EditQuestionsAfterAttempts: { name: 'Edit questions after the start', help: 'Change an exam’s questions once students have begun.', own: true },
    },
  },
  {
    title: 'During an exam',
    capabilities: {
      ResetAttempts: { name: 'Reset attempts', help: 'Cancel an attempt so the student can start again.', own: true },
      ReopenAttempts: { name: 'Reopen attempts', help: 'Let a student continue after submitting.', own: true },
      ExtendTime: { name: 'Extend time', help: 'Give one student or everyone more minutes.', own: true },
      ViewEvidence: { name: 'See evidence', help: 'Webcam pictures, screenshots and audio.', own: true },
    },
  },
  {
    title: 'Marks and records',
    capabilities: {
      ViewResults: { name: 'See results', help: 'Attempts, live progress, marks and analytics.', own: true },
      GradeAttempts: { name: 'Grade', help: 'Override marks, comment, and run the tests again.', own: true },
      PublishResults: { name: 'Publish results', help: 'Show marks to students, or hide them again.', own: true },
      ViewAudit: { name: 'See the audit log', help: 'Who changed what, and when.', own: true },
    },
  },
];

export function RolesPage() {
  const { api } = useAuth();
  const session = useSession();
  const queryClient = useQueryClient();
  const [params, setParams] = useSearchParams();
  const roles = useRoles();
  const [dialog, setDialog] = useState<'create' | 'edit' | 'delete' | null>(null);

  if (!roles.data)
    return <><h1 className="title">Roles</h1>{roles.isError ? <ErrorBar error={roles.error} onRetry={() => roles.refetch()} /> : <Spinner size={28} />}</>;

  const rank = myRank(roles.data, session);
  const admin = session.hasEverywhere('ManageRoles');
  const role = roles.data.find(r => String(r.id) === params.get('role')) ?? roles.data.find(r => !r.isSystem) ?? roles.data[0];
  const editable = admin && !role.isSystem && role.rank < rank;
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['roles'] });
  const requestOf = (d: FormData, r?: RoleDto) => ({
    name: textOf(d, 'name'), description: textOf(d, 'description') || null,
    rank: r?.isStudent ? 0 : Number(d.get('rank')),
    allowedScopeLevels: r?.isStudent ? 'Batch' : d.getAll('allowedScopeLevels').join(', ') || 'None',
  });

  return (
    <>
      <div className="page-header">
        <h1 className="title">Roles</h1>
        {admin && <Button variant="primary" onClick={() => setDialog('create')}>New role</Button>}
      </div>
      <p className="secondary">A role says what someone can do. Where they can do it is chosen when the role is given to a person. Higher ranks manage lower ones.</p>
      <div className="roles">
        <nav className="role-list" aria-label="Roles">
          {roles.data.map(r => (
            <Link key={r.id} className="role-link" to={`?role=${r.id}`} aria-current={r.id === role.id || undefined}>
              <span>{r.name}</span><span className="num"><span className="sr-only">rank </span>{r.rank}</span>
            </Link>
          ))}
        </nav>
        <Card className="stack">
          <div className="card-head">
            <h2 className="subtitle">{role.name}</h2>
            {editable && (
              <div className="row">
                <Button onClick={() => setDialog('edit')}>Edit role</Button>
                {!role.isStudent && <Button variant="subtle" onClick={() => setDialog('delete')}>Delete</Button>}
              </div>
            )}
          </div>
          {role.description && <p>{role.description}</p>}
          <dl className="facts">
            <dt>Rank</dt><dd>{role.rank}</dd>
            <dt>Given for</dt><dd className="row">{levelsOf(role.allowedScopeLevels).map(l => <Badge key={l}>{LEVEL_LABELS[l]}</Badge>)}</dd>
          </dl>
          {role.isStudent
            ? <p className="secondary">Students take exams and see their own results. They can't be given staff permissions.</p>
            : <Grid key={role.id} role={role} editable={editable} />}
          {!editable && !role.isStudent && (
            <InfoBar title={role.isSystem ? 'Super Admin can do everything and can’t be changed.' : 'You can only change roles ranked below your own.'} />
          )}
        </Card>
      </div>

      <FormDialog open={dialog === 'create'} title="New role" action="Create role" onClose={() => setDialog(null)}
        onSubmit={async d => {
          const created = await api.post<RoleDto>('/api/roles', requestOf(d));
          await refresh();
          setParams({ role: String(created.id) });
        }}>
        {error => <RoleFields maxRank={rank - 1} error={error} />}
      </FormDialog>
      <FormDialog open={dialog === 'edit'} title="Edit role" action="Save role" onClose={() => setDialog(null)}
        onSubmit={async d => { await api.put(`/api/roles/${role.id}`, requestOf(d, role)); await refresh(); }}>
        {error => <RoleFields role={role} maxRank={rank - 1} error={error} />}
      </FormDialog>
      <FormDialog open={dialog === 'delete'} title={`Delete ${role.name}?`} action="Delete role" variant="danger" onClose={() => setDialog(null)}
        onSubmit={async () => { await api.del(`/api/roles/${role.id}`); setParams({}); await refresh(); }}>
        <p>This can't be undone. A role that people still hold can't be deleted.</p>
      </FormDialog>
    </>
  );
}

function RoleFields({ role, maxRank, error }: { role?: RoleDto; maxRank: number; error(field: string): string | undefined }) {
  const levels = role ? levelsOf(role.allowedScopeLevels) : ['Department'];
  return (
    <>
      <TextField name="name" label="Name" required minLength={2} maxLength={100} defaultValue={role?.name} autoFocus error={error('name')} />
      <TextArea name="description" label="Description (optional)" maxLength={500} rows={2} defaultValue={role?.description ?? ''} error={error('description')} />
      {role?.isStudent ? <p className="secondary">The Student role always has rank 0 and is given for a batch.</p> : <>
        <TextField name="rank" label="Rank" type="number" min={1} max={Math.min(999, maxRank)} required defaultValue={role?.rank ?? Math.min(350, maxRank)} error={error('rank')}
          hint={`1 to ${Math.min(999, maxRank)}. HOD is 700 and Faculty 300 unless you changed them.`} />
        <fieldset className="levels">
          <legend>Can be given for</legend>
          {LEVELS.map(l => (
            <label key={l} className="check">
              <input type="checkbox" name="allowedScopeLevels" value={l} defaultChecked={levels.includes(l)} /><span>{LEVEL_LABELS[l]}</span>
            </label>
          ))}
          {error('allowedScopeLevels') && <small className="bad">{error('allowedScopeLevels')}</small>}
        </fieldset>
      </>}
    </>
  );
}

function Grid({ role, editable }: { role: RoleDto; editable: boolean }) {
  const { api } = useAuth();
  const session = useSession();
  const queryClient = useQueryClient();
  const saved = useMemo(() => toDraft(role.grants), [role.grants]);
  const [draft, setDraft] = useState(saved);
  useEffect(() => setDraft(saved), [saved]);
  const changes = changedGrants(role.grants, draft);
  const save = useForm(async () => {
    await api.put(`/api/roles/${role.id}/capabilities`, toGrants(draft));
    await queryClient.invalidateQueries({ queryKey: ['roles'] });
  });
  // Covers choosing another role as well as leaving the page.
  const blocker = useBlocker(changes > 0 && !save.busy);

  return (
    <form className="stack" onSubmit={save.onSubmit}>
      <table className="grants">
        <caption className="sr-only">What {role.name} can do</caption>
        <thead>
          <tr><th scope="col">In scope means the department, year or batch the role is given for.</th>
            <th scope="col" className="choice">No</th><th scope="col" className="choice">Own exams</th><th scope="col" className="choice">In scope</th></tr>
        </thead>
        {GROUPS.map(g => (
          <tbody key={g.title}>
            <tr className="group"><th scope="rowgroup" colSpan={4}>{g.title}</th></tr>
            {(Object.entries(g.capabilities) as [Capability, Described][]).map(([c, d]) => {
              // You can't hand out more than you hold yourself (the server refuses it too).
              const locked = !session.hasEverywhere(c);
              const choice = (reach: 'OwnOnly' | 'InScope' | undefined, label: string) => {
                const wider = saved[c] === undefined ? reach !== undefined : saved[c] === 'OwnOnly' && reach === 'InScope';
                return (
                  <td className="choice">
                    <label>
                      <input type="radio" name={c} aria-label={`${d.name}: ${label}`} checked={draft[c] === reach} disabled={!editable || (locked && wider)}
                        onChange={() => setDraft(old => ({ ...old, [c]: reach }))} />
                    </label>
                  </td>
                );
              };
              return (
                <tr key={c}>
                  <th scope="row"><strong>{d.name}</strong><span className="secondary">{d.help}</span></th>
                  {choice(undefined, 'No')}
                  {d.own || saved[c] === 'OwnOnly' ? choice('OwnOnly', 'Own exams') : <td className="choice" />}
                  {choice('InScope', 'In scope')}
                </tr>
              );
            })}
          </tbody>
        ))}
      </table>
      {save.bar}
      {changes > 0 && (
        <div className="save-bar">
          <span role="status">{changes === 1 ? '1 permission changed' : `${changes} permissions changed`}. It applies at once to everyone with this role.</span>
          <div className="row">
            <Button disabled={save.busy} onClick={() => setDraft(saved)}>Discard</Button>
            <Button type="submit" variant="primary" busy={save.busy}>Save permissions</Button>
          </div>
        </div>
      )}
      <Dialog open={blocker.state === 'blocked'} title="Leave without saving?" onClose={() => blocker.reset?.()}
        actions={<><Button onClick={() => blocker.reset?.()}>Keep editing</Button><Button variant="danger" onClick={() => blocker.proceed?.()}>Discard changes</Button></>}>
        <p>Your changes to {role.name} haven't been saved.</p>
      </Dialog>
    </form>
  );
}
