import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Fragment } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type { AuditEntryDto, ExamDto, PageDto } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { nameOf, useMasters, type Masters } from '../../lib/masters';
import { Button, EmptyState, ErrorBar, Pager, Select, Spinner, TextField } from '../../ui';
import { changes, describe, KINDS } from './auditText';
import './audit.css';

const day = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const FILTERS = ['entityType', 'entityId', 'examId', 'actorId', 'from', 'to'] as const;

// Dates in the address bar are plain local days; the API wants exact moments.
const apiQuery = (params: URLSearchParams) => {
  const q = new URLSearchParams();
  for (const k of [...FILTERS, 'page']) if (params.get(k)) q.set(k, params.get(k)!);
  for (const [k, clock] of [['from', '00:00'], ['to', '23:59:59.999']] as const) {
    const moment = new Date(`${q.get(k)}T${clock}`);
    if (Number.isNaN(moment.getTime())) q.delete(k); // missing, or not a date: anyone can edit the address
    else q.set(k, moment.toISOString());
  }
  return q.toString();
};

export function AuditPage() {
  const { api } = useAuth();
  const [params, setParams] = useSearchParams();
  const masters = useMasters();
  const log = useQuery({ queryKey: ['audit', apiQuery(params)], queryFn: () => api.get<PageDto<AuditEntryDto>>(`/api/audit?${apiQuery(params)}`), placeholderData: keepPreviousData });
  const exams = useQuery({ queryKey: ['exams', 'all'], queryFn: () => api.get<ExamDto[]>('/api/exams'), staleTime: 60_000 });
  const staff = useQuery({ queryKey: ['staff-options'], queryFn: () => api.get<{ id: number; fullName: string }[]>('/api/staff-options'), staleTime: 300_000 });

  const get = (k: string) => params.get(k) ?? '';
  const set = (patch: Record<string, string>) => setParams(p => {
    p.delete('page');
    for (const [k, v] of Object.entries(patch)) if (v) p.set(k, v); else p.delete(k);
    return p;
  }, { replace: true });
  const filtered = FILTERS.some(k => params.has(k));

  let lastDay = '';
  return (
    <>
      <div className="page-header">
        <h1 className="title">Audit log</h1>
        {filtered && <Button variant="subtle" onClick={() => setParams({}, { replace: true })}>Clear filters</Button>}
      </div>
      <div className="audit-filters">
        <Select label="About" value={get('entityType')} onChange={e => set({ entityType: e.target.value, entityId: '' })}>
          <option value="">Everything</option>
          {Object.entries(KINDS).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
        </Select>
        <Select label="Exam" value={get('examId')} onChange={e => set({ examId: e.target.value })}>
          <option value="">Any exam</option>
          {[...(exams.data ?? [])].reverse().map(e => <option key={e.id} value={e.id}>{e.title}</option>)}
        </Select>
        <Select label="Done by" value={get('actorId')} onChange={e => set({ actorId: e.target.value })}>
          <option value="">Anyone</option>
          {staff.data?.map(s => <option key={s.id} value={s.id}>{s.fullName}</option>)}
        </Select>
        <TextField label="From" type="date" value={get('from')} max={get('to') || undefined} onChange={e => set({ from: e.target.value })} />
        <TextField label="To" type="date" value={get('to')} min={get('from') || undefined} onChange={e => set({ to: e.target.value })} />
      </div>

      {log.isError ? <ErrorBar error={log.error} onRetry={() => log.refetch()} />
        : !log.data ? <Spinner size={28} />
        : log.data.items.length === 0 ? (
          <EmptyState title={filtered ? 'Nothing matches these filters' : 'Nothing has been recorded yet'}>
            {filtered ? 'Try a longer period or fewer filters.' : 'Every change that staff make shows up here.'}
          </EmptyState>
        ) : (
          <div className="audit" aria-busy={log.isPlaceholderData}>
            {log.data.items.map(e => {
              const d = day.format(new Date(e.occurredAt));
              const heading = d !== lastDay && <h2 className="audit-day">{d}</h2>;
              lastDay = d;
              return <Fragment key={e.id}>{heading}<Entry e={e} masters={masters.data} /></Fragment>;
            })}
          </div>
        )}
      {log.data && <Pager page={log.data.page} pageSize={log.data.pageSize} total={log.data.total} onPage={p => setParams(q => { q.set('page', String(p)); return q; })} />}
    </>
  );
}

const MASTER_KEYS = { branchId: 'branches', classId: 'classes', batchId: 'batches', subjectId: 'subjects', roomId: 'rooms' } as const;

function Entry({ e, masters }: { e: AuditEntryDto; masters: Masters | null }) {
  const { action, subject } = describe(e);
  const diff = changes(e, (key, id) => (masters && key in MASTER_KEYS ? nameOf(masters[MASTER_KEYS[key as keyof typeof MASTER_KEYS]], id) || null : null));
  const exam = e.examTitle && e.entityType !== 'Exam' ? e.examTitle : null;
  const line = (
    <>
      <time dateTime={e.occurredAt}>{time.format(new Date(e.occurredAt))}</time>
      <span className="audit-who">{e.actorName ?? (e.actorUserId === null ? 'Nobody signed in' : 'Deleted account')}</span>
      <span className="audit-what">
        {action} {subject && <strong>{subject}</strong>}{exam && <> in {exam}</>}
        {e.reason && <span className="audit-reason">Reason: {e.reason}</span>}
      </span>
    </>
  );
  if (diff.length === 0 && e.entityType !== 'Attempt') return <div className="audit-row">{line}</div>;
  return (
    <details>
      <summary className="audit-row">{line}</summary>
      <div className="audit-details">
        {diff.length > 0 && (
          <table>
            <thead><tr><th scope="col">Field</th><th scope="col">Before</th><th scope="col">After</th></tr></thead>
            <tbody>
              {diff.map(c => (
                <tr key={c.field}>
                  <th scope="row">{c.field}</th>
                  <td>{c.before ?? <span className="secondary">None</span>}</td>
                  <td>{c.after ?? <span className="secondary">None</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="secondary">
          {e.client && `From the ${e.client.toLowerCase()} app`}{e.ip && ` at ${e.ip}`}
          {e.entityType === 'Attempt' && <> <Link to={`/attempts/${e.entityId}`}>Open the attempt</Link></>}
        </p>
      </div>
    </details>
  );
}
