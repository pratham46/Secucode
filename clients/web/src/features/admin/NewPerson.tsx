import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { UserDto } from '../../api/types';
import { useAuth, useSession } from '../../auth/AuthContext';
import type { Masters } from '../../lib/masters';
import { Button, Card, TextField } from '../../ui';
import { AssignmentFields, assignmentOf } from './AssignmentFields';
import { secretOf, SecretField, textOf, useForm } from './form';
import { BackToPeople, withParams } from './peopleLinks';
import { assignableRoles } from './roleRules';
import type { RoleDto } from './types';

export function NewPerson({ masters, roles }: { masters: Masters; roles: RoleDto[] }) {
  const { api } = useAuth();
  const session = useSession();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const offered = assignableRoles(roles, session);
  const [roleId, setRoleId] = useState(offered.length === 1 ? offered[0].id : 0);
  const role = offered.find(r => r.id === roleId);

  const form = useForm(
    d => api.post<UserDto>('/api/users', {
      username: textOf(d, 'username'), fullName: textOf(d, 'fullName'), email: textOf(d, 'email') || null,
      password: secretOf(d, 'password'), pin: textOf(d, 'pin') || null, assignments: [assignmentOf(d)],
    }),
    user => {
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      void queryClient.invalidateQueries({ queryKey: ['staff-options'] });
      navigate(withParams(params, { view: '', person: String(user.id), added: '1' }), { replace: true });
    },
  );

  return (
    <>
      <BackToPeople />
      <h1 className="title">Add person</h1>
      <form className="stack" onSubmit={form.onSubmit}>
        <div className="split">
          <Card className="stack">
            <h2 className="subtitle">Who they are</h2>
            <TextField name="fullName" label="Full name" required maxLength={200} autoFocus autoComplete="off" error={form.error('fullName')} />
            <TextField name="email" label="Email (optional)" type="email" maxLength={200} autoComplete="off" error={form.error('email')} />
            <h2 className="subtitle">What they do</h2>
            <AssignmentFields roles={offered} masters={masters} role={role} onRole={setRoleId} error={form.error} />
          </Card>
          <Card className="stack">
            <h2 className="subtitle">How they sign in</h2>
            <TextField name="username" label="Username" required minLength={3} maxLength={100} pattern="[A-Za-z0-9._\-]+" autoComplete="off" spellCheck={false}
              title="Letters, digits, dots, dashes and underscores" hint="A roll number or staff code works well." error={form.error('username')} />
            <SecretField name="password" label="First password" hint="Tell them yourself. They can change it in Settings." error={form.error('password')} />
            {role?.isStudent && <SecretField pin name="pin" label="PIN" hint="4 to 6 digits, asked for when an exam starts." error={form.error('pin')} />}
          </Card>
        </div>
        {form.bar}
        <div className="row">
          <Button type="submit" variant="primary" busy={form.busy}>Add person</Button>
          <Link className="btn btn-subtle" to={withParams(params, { view: '' })}>Cancel</Link>
        </div>
      </form>
    </>
  );
}
