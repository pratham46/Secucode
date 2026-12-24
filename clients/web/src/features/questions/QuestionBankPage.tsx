import { Link, useSearchParams } from 'react-router-dom';
import { useSession } from '../../auth/AuthContext';
import { nameOf, useMasters } from '../../lib/masters';
import { Button, DataTable, EmptyState, ErrorBar, Pager, Spinner, type Column } from '../../ui';
import { bankDepartments, bankQuery, count, withFilter, type BankFilter, type BankQuestionDto } from './bank';
import { BankFilters, DifficultyMark, useBank } from './BankFilters';
import { BankQuestionEditor } from './BankQuestionEditor';
import './questions.css';

// ?edit=<id> or ?edit=new opens the editor over the list; the filters stay in the URL, so closing it returns to the same list.
export function QuestionBankPage() {
  const edit = useSearchParams()[0].get('edit');
  return edit === null ? <BankList /> : <BankQuestionEditor key={edit} id={edit === 'new' ? null : edit} />;
}

function BankList() {
  const session = useSession();
  const [params, setParams] = useSearchParams();
  const masters = useMasters();
  const bank = useBank(params);
  const m = masters.data;

  const editLink = (id: number | 'new') => {
    const next = new URLSearchParams(params);
    next.set('edit', String(id));
    return `?${next}`;
  };
  const onFilter = (name: BankFilter, value: string) => setParams(withFilter(params, name, value), { replace: name !== 'page' });

  const error = masters.error ?? bank.error;
  if (error) return <><Header /><ErrorBar error={error} onRetry={() => { masters.refetch(); void bank.refetch(); }} /></>;
  if (!m || !bank.data) return <><Header /><Spinner size={28} /></>;

  const severalDepartments = bankDepartments(session, m.branches).length > 1;
  const columns: Column<BankQuestionDto>[] = [
    {
      header: 'Title', width: '40%', cell: q => (
        <div className="bank-title">
          <Link to={editLink(q.id)}>{q.title}</Link>
          <span className="secondary caption bank-excerpt">{q.text}</span>
        </div>
      ),
    },
    { header: 'Subject', cell: q => nameOf(m.subjects, q.subjectId) || none },
    { header: 'Difficulty', cell: q => <DifficultyMark value={q.difficulty} /> },
    { header: 'Marks', cell: q => q.marks },
    { header: 'Tests', cell: q => q.testCases.length || <span className="secondary">None</span> },
    { header: 'Used in', cell: q => (q.usedInExams ? count(q.usedInExams, 'exam') : none) },
    {
      header: 'Owner', cell: q => (
        <div className="bank-title">
          {q.ownerName}
          {severalDepartments && <span className="secondary caption">{nameOf(m.branches, q.branchId)}</span>}
        </div>
      ),
    },
  ];

  const { items, total, page, pageSize } = bank.data;
  const add = <Link className="btn btn-primary" to={editLink('new')}>New question</Link>;
  if (total === 0 && !bankQuery(params) && !bank.isPlaceholderData)
    return (
      <>
        <Header />
        <div className="card">
          <EmptyState title="The bank is empty" action={add}>
            Write a question once, with test cases that mark it automatically, and copy it into any exam.
          </EmptyState>
        </div>
      </>
    );

  return (
    <>
      <Header>{add}</Header>
      <BankFilters params={params} masters={m} onFilter={onFilter} />
      <div className="bank-list" aria-busy={bank.isPlaceholderData}>
        <p className="secondary" role="status">{count(total, 'question')}</p>
        {items.length > 0
          ? <DataTable caption="Question bank" rows={items} columns={columns} rowKey={q => q.id} empty="" />
          : (
            <div className="card">
              <EmptyState title="No question matches" action={<Button onClick={() => setParams({}, { replace: true })}>Clear filters</Button>}>
                Try another word, or fewer filters.
              </EmptyState>
            </div>
          )}
      </div>
      <Pager page={page} pageSize={pageSize} total={total} onPage={p => { onFilter('page', String(p)); scrollTo(0, 0); }} />
    </>
  );
}

const none = <span className="secondary"><span aria-hidden="true">–</span><span className="sr-only">None</span></span>;

const Header = ({ children }: { children?: React.ReactNode }) => (
  <div className="page-header"><h1 className="title">Question bank</h1>{children}</div>
);
