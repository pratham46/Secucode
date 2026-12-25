import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import type { AssignmentDto, UserDto } from '../../api/types';
import { useAuth, useSession } from '../../auth/AuthContext';
import { scopeLabel, type Masters } from '../../lib/masters';
import { Badge, Button, Card, ErrorBar, InfoBar, Spinner, TextField } from '../../ui';
import { AssignmentFields, assignmentOf, PeriodFields } from './AssignmentFields';
import { FormDialog, secretOf, SecretField, textOf, useForm } from './form';
import { BackToPeople } from './peopleLinks';
import { assignableRoles, inactiveLabel, periodText } from './roleRules';
import type { RoleDto } from './types';

type Open = 'password' | 'pin' | 'deactivate' | 'add-role' | { edit: AssignmentDto } | { remove: AssignmentDto } | null;

export function Person({ id, masters, roles }: { id: number; masters: Masters; roles: RoleDto[] }) {
  const { api } = useAuth();
  const queryKey = ['users', 'one', id];
  const person = useQuery({ queryKey, queryFn: () => api.get<UserDto>(`/api/users/${id}`) });
  if (!person.data)
    return <><BackToPeople />{person.isError ? <ErrorBar error={person.error} onRetry={() => person.refetch()} /> : <Spinner size={28} />}</>;
  return <PersonDetails user={person.data} masters={masters} roles={roles} />;
}

function PersonDetails({ user, masters, roles }: { user: UserDto; masters: Masters; roles: RoleDto[] }) {
  const { api } = useAuth();
  const session = useSession();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const [open, setOpen] = useState<Open>(null);
  const [done, setDone] = useState(params.has('added') ? `${user.fullName} was added. Give them the username and password yourself.` : '');
  const [roleId, setRoleId] = useState(0);

  const close = () => setOpen(null);
  // Every change ends the same way: fresh data, and one line saying what happened.
  const finish = async (message: string) => {
    void queryClient.invalidateQueries({ queryKey: ['staff-options'] });
    await queryClient.invalidateQueries({ queryKey: ['users'] });
    setDone(message);
  };
  const start = (what: Open) => { setDone(''); setRoleId(0); setOpen(what); };

  const canEdit = session.has('ManageUsers');
  const isStudent = user.assignments.some(a => a.isStudent);
  // A student holds that one role and nothing else, so only offer what the server would accept.
  const offered = isStudent ? [] : assignableRoles(roles, session).filter(r => !r.isStudent || user.assignments.length === 0);
  const mayChange = (a: AssignmentDto) => assignableRoles(roles, session).some(r => r.id === a.roleId);
  const put = (patch: Partial<UserDto>) =>
    api.put(`/api/users/${user.id}`, { fullName: user.fullName, email: user.email, isActive: user.isActive, ...patch });

  const details = useForm(async d => {
    await put({ fullName: textOf(d, 'fullName'), email: textOf(d, 'email') || null });
    await finish('Details saved.');
  });
  const activate = useForm(async () => {
    await put({ isActive: true });
    await finish(`${user.fullName} can sign in again.`);
  });

  const edit = open && typeof open === 'object' && 'edit' in open ? open.edit : null;
  const remove = open && typeof open === 'object' && 'remove' in open ? open.remove : null;
  // Kept while the dialog closes, so its text doesn't blank out.
  const what = (a: AssignmentDto) => `${a.roleName}, ${scopeLabel(masters, a)}`;

  return (
    <>
      <BackToPeople />
      <div className="page-header">
        <h1 className="title person-title">{user.fullName} {!user.isActive && <Badge tone="danger">Deactivated</Badge>}</h1>
      </div>
      {done && <InfoBar kind="success" title={done} />}
      <div className="split">
        <div className="stack">
          <Card className="stack">
            <div className="card-head">
              <h2 className="subtitle">Roles</h2>
              {offered.length > 0 && <Button onClick={() => start('add-role')}>Add role</Button>}
            </div>
            {user.assignments.length === 0
              ? <p className="secondary">No role yet, so {user.fullName} can sign in but can't do anything.</p>
              : (
                <ul className="plain ruled">
                  {user.assignments.map(a => (
                    <li key={a.id} className="role-row">
                      <div>
                        <strong>{a.roleName}</strong> {inactiveLabel(a) && <Badge tone="warning">{inactiveLabel(a)}</Badge>}
                        <div className="secondary">{scopeLabel(masters, a)}</div>
                        {periodText(a) && <div className="caption secondary">{periodText(a)}</div>}
                      </div>
                      {mayChange(a) && (
                        <div className="row">
                          <Button variant="subtle" aria-label={`Change dates of ${what(a)}`} onClick={() => start({ edit: a })}>Dates</Button>
                          <Button variant="subtle" aria-label={`Remove ${what(a)}`} onClick={() => start({ remove: a })}>Remove</Button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
          </Card>
          {canEdit && (
            <Card>
              <form className="stack" onSubmit={details.onSubmit}>
                <h2 className="subtitle">Details</h2>
                <TextField name="fullName" label="Full name" required maxLength={200} defaultValue={user.fullName} error={details.error('fullName')} />
                <TextField name="email" label="Email (optional)" type="email" maxLength={200} defaultValue={user.email ?? ''} error={details.error('email')} />
                {details.bar}
                <div><Button type="submit" busy={details.busy}>Save details</Button></div>
              </form>
            </Card>
          )}
        </div>
        <Card className="stack">
          <h2 className="subtitle">Sign-in</h2>
          <dl className="facts">
            <dt>Username</dt><dd>{user.username}</dd>
            {(isStudent || user.hasPin) && <><dt>PIN</dt><dd>{user.hasPin ? 'Set' : <Badge tone="warning">Not set</Badge>}</dd></>}
          </dl>
          {canEdit && <>
            <div className="row">
              <Button onClick={() => start('password')}>Reset password</Button>
              {(isStudent || user.hasPin || user.assignments.length === 0) && <Button onClick={() => start('pin')}>{user.hasPin ? 'Reset PIN' : 'Set PIN'}</Button>}
            </div>
            <div className="apart stack">
              {user.isActive ? <>
                <p className="secondary">When someone leaves, deactivate them. Their exams, attempts and marks stay.</p>
                <div><Button onClick={() => start('deactivate')}>Deactivate</Button></div>
              </> : (
                <form className="stack" onSubmit={activate.onSubmit}>
                  <p className="secondary">{user.fullName} can't sign in.</p>
                  {activate.bar}
                  <div><Button type="submit" variant="primary" busy={activate.busy}>Activate</Button></div>
                </form>
              )}
            </div>
          </>}
        </Card>
      </div>

      <FormDialog open={open === 'add-role'} title={`Add a role for ${user.fullName}`} action="Add role" onClose={close}
        onSubmit={async d => { await api.post(`/api/users/${user.id}/assignments`, assignmentOf(d)); await finish('Role added.'); }}>
        {error => <AssignmentFields roles={offered} masters={masters} role={offered.find(r => r.id === roleId)} onRole={setRoleId} error={error} />}
      </FormDialog>
      <FormDialog open={edit !== null} title="Change dates" action="Save dates" onClose={close}
        onSubmit={async d => {
          await api.put(`/api/assignments/${edit?.id}`, { validFrom: textOf(d, 'validFrom') || null, validTo: textOf(d, 'validTo') || null });
          await finish('Dates saved.');
        }}>
        {error => edit && <>
          <p>{what(edit)}. Leave a date empty for no limit.</p>
          <PeriodFields from={edit.validFrom} to={edit.validTo} noEnd={roles.find(r => r.id === edit.roleId)?.isSystem} error={error} />
        </>}
      </FormDialog>
      <FormDialog open={remove !== null} title="Remove this role?" action="Remove role" variant="danger" onClose={close}
        onSubmit={async () => { await api.del(`/api/assignments/${remove?.id}`); await finish('Role removed.'); }}>
        {remove && <p>{user.fullName} will no longer be {what(remove)}. This takes effect at once.</p>}
      </FormDialog>
      <FormDialog open={open === 'password'} title="Reset password" action="Reset password" onClose={close}
        onSubmit={async d => {
          await api.post(`/api/users/${user.id}/reset-password`, { newPassword: secretOf(d, 'newPassword') });
          await finish(`Password reset. ${user.fullName} has been signed out and needs the new one from you.`);
        }}>
        {error => <SecretField name="newPassword" label="New password" autoFocus error={error('newPassword')} hint={`${user.fullName} is signed out everywhere, including an exam in progress.`} />}
      </FormDialog>
      <FormDialog open={open === 'pin'} title={user.hasPin ? 'Reset PIN' : 'Set PIN'} action={user.hasPin ? 'Reset PIN' : 'Set PIN'} onClose={close}
        onSubmit={async d => {
          await api.post(`/api/users/${user.id}/reset-pin`, { newPin: textOf(d, 'newPin') });
          await finish(`PIN saved. ${user.fullName} needs it to start the next exam.`);
        }}>
        {error => <SecretField pin name="newPin" label="New PIN" autoFocus error={error('newPin')} hint="4 to 6 digits." />}
      </FormDialog>
      <FormDialog open={open === 'deactivate'} title={`Deactivate ${user.fullName}?`} action="Deactivate" variant="danger" onClose={close}
        onSubmit={async () => { await api.del(`/api/users/${user.id}`); await finish(`${user.fullName} was deactivated.`); }}>
        <p>They are signed out and can't sign in until someone activates them again. Nothing is deleted.</p>
      </FormDialog>
    </>
  );
}
