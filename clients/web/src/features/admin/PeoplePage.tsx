import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { PageDto, UserDto } from '../../api/types';
import { useAuth, useSession } from '../../auth/AuthContext';
import { scopeLabel, useMasters, type Masters } from '../../lib/masters';
import { Badge, Button, DataTable, EmptyState, ErrorBar, Pager, Select, Spinner, TextField, type Column } from '../../ui';
import { useRoles } from './AssignmentFields';
import { ImportPeople } from './ImportPeople';
import { NewPerson } from './NewPerson';
import { Person } from './Person';
import { inactiveLabel, periodText } from './roleRules';
import type { RoleDto } from './types';
import './admin.css';

// /people is the list; ?person=12, ?view=new and ?view=import are pages of their own that keep the list's filters for the way back.
export function PeoplePage() {
  const [params] = useSearchParams();
  const masters = useMasters();
  const roles = useRoles();
  const person = params.get('person');
  const view = params.get('view');

  const error = masters.error ?? roles.error;
  if (error) return <><h1 className="title">People</h1><ErrorBar error={error} onRetry={() => { masters.refetch(); void roles.refetch(); }} /></>;
  if (!masters.data || !roles.data) return <><h1 className="title">People</h1><Spinner size={28} /></>;

  const shared = { masters: masters.data, roles: roles.data };
  return (
    <div className="view" key={person ?? view ?? 'list'}>
      {person ? <Person id={Number(person)} {...shared} />
        : view === 'new' ? <NewPerson {...shared} />
        : view === 'import' ? <ImportPeople />
        : <PeopleList {...shared} />}
    </div>
  );
}

// The same address with some parameters changed; '' removes one.
export function withParams(params: URLSearchParams, patch: Record<string, string>): string {
  const next = new URLSearchParams(params);
  for (const [k, v] of Object.entries(patch)) if (v) next.set(k, v); else next.delete(k);
  return `?${next}`;
}

export function BackToPeople() {
  const [params] = useSearchParams();
  return <Link className="back" to={withParams(params, { person: '', view: '', added: '' })}>← People</Link>;
}

function PeopleList({ masters, roles }: { masters: Masters; roles: RoleDto[] }) {
  const { api } = useAuth();
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const [q, role, branch, page] = ['q', 'role', 'branch', 'page'].map(k => params.get(k) ?? '');
  const [typed, setTyped] = useState(q);
  const set = (patch: Record<string, string>) => setParams(withParams(params, { page: '', ...patch }), { replace: true });

  // Search as you type, once the typing pauses.
  useEffect(() => {
    if (typed.trim() === q) return;
    const timer = setTimeout(() => set({ q: typed.trim() }), 300);
    return () => clearTimeout(timer);
  });

  const query = new URLSearchParams({ page: page || '1' });
  if (q) query.set('search', q);
  if (role) query.set('roleId', role);
  if (branch) query.set('branchId', branch);
  const people = useQuery({
    queryKey: ['users', query.toString()],
    queryFn: () => api.get<PageDto<UserDto>>(`/api/users?${query}`),
    placeholderData: keepPreviousData,
  });
  const filtered = Boolean(q || role || branch);
  const canAdd = session.has('ManageUsers');

  const columns: Column<UserDto>[] = [
    {
      header: 'Name', width: '32%',
      cell: u => (
        <div className="who">
          <Link to={withParams(params, { person: String(u.id) })}>{u.fullName}</Link>
          <span className="caption secondary">{u.username}</span>
        </div>
      ),
    },
    {
      header: 'Roles',
      cell: u => u.assignments.length === 0 ? <span className="secondary">No role yet</span> : (
        <ul className="plain">
          {u.assignments.map(a => (
            <li key={a.id}>
              {a.roleName} <span className="secondary">{scopeLabel(masters, a)}{periodText(a) && `, ${periodText(a).toLowerCase()}`}</span>{' '}
              {inactiveLabel(a) && <Badge tone="warning">{inactiveLabel(a)}</Badge>}
            </li>
          ))}
        </ul>
      ),
    },
    { header: 'Account', width: '140px', cell: u => u.isActive ? <span className="secondary">Active</span> : <Badge tone="danger">Deactivated</Badge> },
  ];

  return (
    <>
      <div className="page-header">
        <h1 className="title">People</h1>
        {canAdd && <>
          <Link className="btn" to={withParams(params, { view: 'import' })}>Import from CSV</Link>
          <Link className="btn btn-primary" to={withParams(params, { view: 'new' })}>Add person</Link>
        </>}
      </div>
      <div className="people-filters">
        <TextField label="Search" type="search" placeholder="Name or username" value={typed} onChange={e => setTyped(e.target.value)} />
        <Select label="Role" value={role} onChange={e => set({ role: e.target.value })}>
          <option value="">All roles</option>{roles.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
        </Select>
        <Select label="Department" value={branch} onChange={e => set({ branch: e.target.value })}>
          <option value="">All departments</option>{masters.branches.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
      </div>
      {people.isPending ? <Spinner size={28} />
        : people.isError ? <ErrorBar error={people.error} onRetry={() => people.refetch()} />
        : people.data.total === 0 ? (
          filtered
            ? <EmptyState title="Nobody matches these filters" action={<Button onClick={() => { setTyped(''); set({ q: '', role: '', branch: '' }); }}>Clear filters</Button>}>
                You only see people in the departments, years and batches you manage.
              </EmptyState>
            : <EmptyState title="Nobody here yet">Add people one at a time, or import a whole batch from a CSV file.</EmptyState>
        ) : (
          <div className="stack" aria-busy={people.isPlaceholderData}>
            <p className="secondary count" role="status">{people.data.total === 1 ? '1 person' : `${people.data.total} people`}</p>
            <DataTable caption="People" rows={people.data.items} columns={columns} rowKey={u => u.id} empty="Nobody on this page." />
            <Pager page={people.data.page} pageSize={people.data.pageSize} total={people.data.total} onPage={p => set({ page: String(p) })} />
          </div>
        )}
    </>
  );
}
