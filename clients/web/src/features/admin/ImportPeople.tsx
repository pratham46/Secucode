import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../auth/AuthContext';
import { Button, Card, Checkbox, EmptyState, ErrorBar, InfoBar, Spinner } from '../../ui';
import { COLUMNS, decodeText, MAX_ROWS, readPeople, TEMPLATE, type PeopleFile, type PersonRow } from './csv';
import { BackToPeople, withParams } from './peopleLinks';
import type { ImportResult } from './types';

const people = (n: number) => (n === 1 ? '1 person' : `${n} people`);

// Choose or paste, see every row with what's wrong with it, then import. The server decides; the first check changes nothing.
export function ImportPeople() {
  const { api } = useAuth();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const [pasted, setPasted] = useState('');
  const [file, setFile] = useState<(PeopleFile & { name: string }) | null>(null);
  const [unreadable, setUnreadable] = useState('');
  const [added, setAdded] = useState(0);

  const send = useMutation({
    gcTime: 0, // its variables hold every password in the file
    mutationFn: async ({ rows, dryRun }: { rows: PersonRow[]; dryRun: boolean }) => {
      const sent = rows.filter(r => !r.problem);
      const result = sent.length === 0 ? { created: 0, errors: [] }
        : await api.post<ImportResult>('/api/users/import', { rows: sent.map(r => r.cells), dryRun });
      const problems = new Map<number, string[]>(rows.filter(r => r.problem).map(r => [r.line, [r.problem!]]));
      for (const e of result.errors) problems.set(sent[e.row - 1].line, [...(problems.get(sent[e.row - 1].line) ?? []), e.message]);
      return { created: result.created, problems };
    },
    onSuccess: ({ created }) => {
      if (created === 0) return;
      setAdded(created);
      clear(); // the rows hold passwords and PINs: nothing of them stays on the page
      void queryClient.invalidateQueries({ queryKey: ['users'] });
      void queryClient.invalidateQueries({ queryKey: ['staff-options'] });
    },
  });

  function clear() {
    setFile(null);
    setPasted('');
    setUnreadable('');
    send.reset();
  }

  function read(name: string, text: string) {
    setUnreadable('');
    setAdded(0);
    try {
      const parsed = readPeople(text);
      setFile({ ...parsed, name });
      send.mutate({ rows: parsed.rows, dryRun: true });
    } catch (e) {
      setUnreadable(e instanceof Error ? e.message : 'This file could not be read.');
    }
  }

  async function choose(chosen: File | undefined) {
    if (!chosen) return;
    if (chosen.size > 5_000_000) return setUnreadable('This file is too big to be a list of people.');
    read(chosen.name, decodeText(await chosen.arrayBuffer()));
  }

  let body: ReactNode;
  if (added > 0)
    body = (
      <Card>
        <EmptyState title={`${people(added)} added`} action={
          <div className="row">
            <Link className="btn btn-primary" to={withParams(params, { view: '' })}>See people</Link>
            <Button onClick={() => setAdded(0)}>Import another file</Button>
          </div>}>
          They can sign in now with the usernames and passwords from your file. Delete the file when you no longer need it: it has everyone's password in it.
        </EmptyState>
      </Card>
    );
  else if (file)
    body = <Preview file={file} send={send} onBack={() => { setFile(null); send.reset(); }} />;
  else
    body = (
      <div className="split">
        <Card className="stack">
          <label className="drop">
            <input type="file" accept=".csv,.txt,text/csv" aria-label="Choose a CSV file" onChange={e => { void choose(e.target.files?.[0]); e.target.value = ''; }} />
            <strong>Choose a CSV file</strong>
            <span className="secondary">or drop it here. Up to {MAX_ROWS} people at a time.</span>
          </label>
          <div className="field">
            <label htmlFor="paste">Or paste rows, with the column names first</label>
            <textarea id="paste" className="input paste" rows={7} spellCheck={false} autoComplete="off" value={pasted} onChange={e => setPasted(e.target.value)}
              placeholder={'Username,Full name,Password,PIN,Role,Department,Year,Batch'} />
          </div>
          {unreadable && <InfoBar kind="error" title="Can't read this.">{unreadable}</InfoBar>}
          <div><Button disabled={!pasted.trim()} onClick={() => read('Pasted rows', pasted)}>Check pasted rows</Button></div>
        </Card>
        <Card className="stack">
          <div className="card-head">
            <h2 className="subtitle">Columns</h2>
            <a className="btn" download="secucode-people.csv" href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE)}`}>Download template</a>
          </div>
          <dl className="columns">
            {COLUMNS.map(c => (
              <div key={c.field}>
                <dt>{c.label}{c.required && <span className="caption secondary"> required</span>}</dt>
                <dd className="secondary">{c.help}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>
    );

  return (
    <>
      <BackToPeople />
      <h1 className="title">Import people</h1>
      {body}
    </>
  );
}

interface Send {
  mutate(v: { rows: PersonRow[]; dryRun: boolean }): void;
  isPending: boolean; error: unknown;
  data?: { problems: Map<number, string[]> };
  variables?: { dryRun: boolean };
}

function Preview({ file, send, onBack }: { file: PeopleFile & { name: string }; send: Send; onBack(): void }) {
  const [all, setAll] = useState(false);
  const problems = send.data?.problems;
  const bad = problems?.size ?? 0;
  const checking = send.isPending && send.variables?.dryRun;
  const importing = send.isPending && !checking;
  const rows = bad > 0 && !all ? file.rows.filter(r => problems!.has(r.line)) : file.rows;

  return (
    <>
      <Card className="import-bar">
        <div>
          <strong>{file.name}</strong>
          <div className="secondary" role="status">
            {checking ? `Checking ${people(file.rows.length)}…`
              : importing ? `Adding ${people(file.rows.length)}. A full file can take a minute or two; keep this page open.`
              : bad > 0 ? <><span className="bad">{bad === 1 ? '1 row needs' : `${bad} rows need`} fixing</span> of {file.rows.length}. Nobody is added until every row is right.</>
              : problems ? `${people(file.rows.length)}, no problems found.` : people(file.rows.length)}
          </div>
        </div>
        <div className="row">
          <Button disabled={importing} onClick={onBack}>{bad > 0 ? 'Choose the corrected file' : 'Choose another file'}</Button>
          <Button variant="primary" busy={send.isPending} disabled={!problems || bad > 0} onClick={() => send.mutate({ rows: file.rows, dryRun: false })}>
            Import {people(file.rows.length)}
          </Button>
        </div>
      </Card>
      {file.ignored.length > 0 && <InfoBar title="Not imported:">{file.ignored.join(', ')}. SecuCode has no such {file.ignored.length === 1 ? 'column' : 'columns'}.</InfoBar>}
      {send.error !== null && <ErrorBar error={send.error} onRetry={() => send.mutate({ rows: file.rows, dryRun: true })} />}
      {bad > 0 && bad < file.rows.length && <Checkbox label="Show the rows without problems too" checked={all} onChange={setAll} />}
      {checking && !problems ? <Spinner size={28} /> : (
        <div className="table-wrap">
          <table className="table import-table">
            <caption className="sr-only">Rows in {file.name}</caption>
            <thead><tr>
              <th scope="col" className="num">Row</th><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Email</th><th scope="col">Sign-in</th>
            </tr></thead>
            {rows.map(r => <PreviewRow key={r.line} row={r} problems={problems?.get(r.line) ?? []} />)}
          </table>
        </div>
      )}
    </>
  );
}

function PreviewRow({ row: { line, cells, problem }, problems }: { row: PersonRow; problems: string[] }) {
  const place = [cells.department, cells.year, cells.batch].map(c => c.trim()).filter(Boolean).join(', ');
  // The password and PIN are only ever named, never shown.
  const secrets = [cells.password && 'Password', cells.pin.trim() && 'PIN'].filter(Boolean).join(' and ');
  return (
    <tbody data-bad={problems.length > 0 || undefined}>
      <tr>
        <td className="num">{line}</td>
        {/* In a shifted row any cell could be the password, so none is shown. */}
        {problem ? <td colSpan={4} className="secondary">Not shown: its values are in the wrong columns.</td> : <>
          <td><div className="who"><span>{cells.fullName}</span><span className="caption secondary">{cells.username}</span></div></td>
          <td><div className="who"><span>{cells.role}</span><span className="caption secondary">{place}</span></div></td>
          <td>{cells.email}</td>
          <td className="secondary">{secrets || 'Nothing given'}</td>
        </>}
      </tr>
      {problems.length > 0 && (
        <tr className="why"><td /><td colSpan={4}><ul className="plain">{problems.map(p => <li key={p}>{p}</li>)}</ul></td></tr>
      )}
    </tbody>
  );
}
