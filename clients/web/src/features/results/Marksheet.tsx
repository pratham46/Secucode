import { useMemo, useState, type CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { formatDateTime } from '../../lib/format';
import { Badge, Button, TextField } from '../../ui';
import { filterRows, groupOf, sortRows, verdict, type Group, type Sort, type SortKey, type Verdict } from './resultRows';
import type { ResultRowDto } from './types';

const TONE: Record<Verdict, 'success' | 'danger' | 'warning' | 'accent' | 'neutral'> = {
  Passed: 'success', Failed: 'danger', 'Needs marking': 'warning', 'Being marked': 'accent', Working: 'accent', Absent: 'neutral', 'Not started': 'neutral',
};

const COLUMNS: { key: SortKey | null; label: string; numeric?: boolean; descendingFirst?: boolean }[] = [
  { key: 'studentName', label: 'Student' },
  { key: 'percent', label: 'Marks', numeric: true, descendingFirst: true },
  { key: null, label: 'Percent' },
  { key: null, label: 'Result' },
  { key: 'strikes', label: 'Strikes', numeric: true, descendingFirst: true },
  { key: 'submittedAt', label: 'Submitted' },
];

export function Marksheet({ rows, examOver, passPercent }: { rows: ResultRowDto[]; examOver: boolean; passPercent: number }) {
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState<Group>('all');
  const [sort, setSort] = useState<Sort>({ key: 'studentName', descending: false });
  const shown = useMemo(() => sortRows(filterRows(rows, search, group), sort), [rows, search, group, sort]);

  const groups: { key: Group; label: string }[] = [
    { key: 'all', label: 'Everyone' }, { key: 'passed', label: 'Passed' }, { key: 'failed', label: 'Failed' },
    { key: 'open', label: 'No marks yet' }, { key: 'absent', label: examOver ? 'Absent' : 'Not started' },
  ];
  const size = (g: Group) => (g === 'all' ? rows.length : rows.filter(r => groupOf(r) === g).length);

  return (
    <div className="stack">
      <div className="marksheet-tools">
        <div className="chips" role="group" aria-label="Show">
          {groups.map(g => (
            <button key={g.key} type="button" className="chip" data-group={g.key} aria-pressed={group === g.key} onClick={() => setGroup(g.key)}>
              {g.label} <span>{size(g.key)}</span>
            </button>
          ))}
        </div>
        <TextField label="Search" type="search" placeholder="Name or username" value={search} onChange={e => setSearch(e.target.value)} />
      </div>
      <div className="proportions" aria-hidden="true">
        {groups.slice(1).filter(g => size(g.key) > 0).map(g => <span key={g.key} data-group={g.key} style={{ flexGrow: size(g.key) }} />)}
      </div>
      {shown.length === 0 ? (
        <div className="empty">
          <p>No student matches.</p>
          <Button variant="subtle" onClick={() => { setSearch(''); setGroup('all'); }}>Show everyone</Button>
        </div>
      ) : (
        <div className="table-wrap">
          <table className="table marksheet">
            <caption className="sr-only">Marksheet</caption>
            <thead>
              <tr>
                {COLUMNS.map(c => {
                  const active = c.key !== null && sort.key === c.key;
                  return (
                    <th key={c.label} scope="col" className={c.numeric ? 'num' : undefined} aria-sort={active ? (sort.descending ? 'descending' : 'ascending') : undefined}>
                      {c.key === null ? c.label : (
                        <button type="button" className="sort" onClick={() => setSort({ key: c.key!, descending: active ? !sort.descending : !!c.descendingFirst })}>
                          {c.label}<span aria-hidden="true">{active ? (sort.descending ? '↓' : '↑') : ''}</span>
                        </button>
                      )}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {shown.map(r => {
                const v = verdict(r, examOver);
                return (
                  <tr key={r.studentId}>
                    <td>
                      {r.attemptId === null ? r.studentName : <Link to={`/attempts/${r.attemptId}`}>{r.studentName}</Link>}
                      <small className="secondary">{r.username}</small>
                    </td>
                    <td className="num">
                      {r.marks === null ? <span className="secondary">–</span> : <><strong>{r.marks}</strong><span className="secondary"> / {r.maxMarks}</span></>}
                      {r.overridden && <small className="secondary">by hand</small>}
                    </td>
                    <td>
                      {r.percent !== null && (
                        <span className="score" data-passed={r.passed || undefined} style={{ '--score': `${Math.min(r.percent, 100)}%`, '--pass': `${passPercent}%` } as CSSProperties}>
                          <i aria-hidden="true" /><span>{r.percent}%</span>
                        </span>
                      )}
                    </td>
                    <td><Badge tone={TONE[v]}>{v}</Badge></td>
                    <td className="num">{r.attemptId === null ? '' : r.strikes > 0 ? <strong className="strikes-count">{r.strikes}</strong> : <span className="secondary">0</span>}</td>
                    <td>
                      {r.submittedAt && formatDateTime(r.submittedAt)}
                      {r.status === 'AutoSubmitted' && <small className="secondary">by the server at the deadline</small>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
