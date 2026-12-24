import { useState } from 'react';
import { nameOf, useMasters } from '../../lib/masters';
import { Badge, Button, ErrorBar, Pager, Spinner } from '../../ui';
import { Dialog } from '../../ui/Dialog';
import { bankQuery, count, withFilter, type BankQuestionDto } from './bank';
import { BankFilters, DifficultyMark, useBank } from './BankFilters';
import './questions.css';

// Chooses questions to copy into an exam. The choice survives searching and paging until the dialog closes.
export function BankPicker({ open, inExam, onAdd, onClose }: {
  open: boolean; inExam: (number | null)[]; onAdd(questions: BankQuestionDto[]): void; onClose(): void;
}) {
  const [params, setParams] = useState(() => new URLSearchParams());
  const [picked, setPicked] = useState<BankQuestionDto[]>([]);
  const masters = useMasters();
  const bank = useBank(params, open);
  const error = masters.error ?? bank.error;
  const close = () => { setPicked([]); onClose(); };
  const toggle = (q: BankQuestionDto) => setPicked(p => (p.some(x => x.id === q.id) ? p.filter(x => x.id !== q.id) : [...p, q]));

  return (
    <Dialog open={open} title="Add from the question bank" onClose={close}
      actions={<>
        <span className="secondary picker-count" role="status">{picked.length > 0 && `${picked.length} chosen`}</span>
        <Button onClick={close}>Cancel</Button>
        <Button variant="primary" disabled={picked.length === 0} onClick={() => { onAdd(picked); close(); }}>
          {picked.length === 0 ? 'Add questions' : `Add ${count(picked.length, 'question')}`}
        </Button>
      </>}>
      {/* The dialog sits inside the exam form: Enter in here must not save the exam. */}
      <div className="picker" onKeyDown={e => { if (e.key === 'Enter' && e.target instanceof HTMLInputElement) e.preventDefault(); }}>
        {error ? <ErrorBar error={error} onRetry={() => { masters.refetch(); void bank.refetch(); }} />
          : !masters.data || !bank.data ? <Spinner size={28} />
          : (
            <>
              <BankFilters params={params} masters={masters.data} onFilter={(name, value) => setParams(p => withFilter(p, name, value))} />
              {bank.data.items.length === 0
                ? <p className="empty">{bankQuery(params) ? 'No question matches.' : 'The bank is empty. Add questions to it on the Question bank page.'}</p>
                : (
                  <ul aria-label="Questions" aria-busy={bank.isPlaceholderData}>
                    {bank.data.items.map(q => (
                      <li key={q.id}>
                        <label className="pick">
                          <input type="checkbox" aria-label={q.title} aria-describedby={`pick-${q.id}`} checked={picked.some(x => x.id === q.id)} onChange={() => toggle(q)} />
                          <span className="bank-title">
                            <span><strong>{q.title}</strong>{inExam.includes(q.id) && <> <Badge>In this exam</Badge></>}</span>
                            <span className="secondary caption clamp">{q.text}</span>
                          </span>
                          <span className="pick-facts secondary caption" id={`pick-${q.id}`}>
                            <DifficultyMark value={q.difficulty} />
                            <span>{count(q.marks, 'mark')} · {q.testCases.length === 0 ? 'no tests' : count(q.testCases.length, 'test')}</span>
                            <span>{nameOf(masters.data!.subjects, q.subjectId)}</span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                )}
              <Pager page={bank.data.page} pageSize={bank.data.pageSize} total={bank.data.total} onPage={p => setParams(x => withFilter(x, 'page', String(p)))} />
            </>
          )}
      </div>
    </Dialog>
  );
}
