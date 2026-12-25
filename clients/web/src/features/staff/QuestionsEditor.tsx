import { useState } from 'react';
import { useSession } from '../../auth/AuthContext';
import { Button, Card, TextArea, TextField } from '../../ui';
import { addFromBank, count } from '../questions/bank';
import { BankPicker } from '../questions/BankPicker';
import { marksError } from '../questions/testCases';
import { TestCasesEditor } from '../questions/TestCasesEditor';
import { move, newQuestion, type QuestionDraft } from './examForm';

const testSummary = (q: QuestionDraft) => {
  const samples = q.testCases.filter(t => t.isSample).length;
  return q.testCases.length === 0 ? 'Test cases: none' : `${count(q.testCases.length, 'test case')}, ${count(samples, 'sample')}`;
};

// The exam's questions, in order. Part of the exam editor. An error means the exam was just refused, so the fields show theirs too.
export function QuestionsEditor({ questions, error, onChange }: { questions: QuestionDraft[]; error?: string; onChange(questions: QuestionDraft[]): void }) {
  const canUseBank = useSession().has('ManageQuestionBank');
  const [picking, setPicking] = useState(false);
  const set = (key: string, patch: Partial<QuestionDraft>) => onChange(questions.map(x => (x.key === key ? { ...x, ...patch } : x)));

  return (
    <Card className="stack">
      <h2 className="subtitle">Questions</h2>
      <p className="secondary">Each student gets one of these at random.</p>
      {error && <p role="alert" className="form-problem" tabIndex={-1}>{error}</p>}
      <ol className="question-list">
        {questions.map((q, i) => {
          const name = `Question ${i + 1}`;
          const checked = error !== undefined && (q.text.trim() !== '' || q.testCases.length > 0);
          return (
            <li key={q.key} className="question-item">
              <TextArea label={name} value={q.text} rows={3} onChange={e => set(q.key, { text: e.target.value })} />
              <div className="question-bar">
                <TextField label="Marks" aria-label={`${name} marks`} type="number" min={1} max={1000} value={q.marks}
                  error={(checked && marksError(q.marks)) || undefined} onChange={e => set(q.key, { marks: e.target.value })} />
                {q.bankQuestionId !== null && <span className="secondary">Copied from the bank</span>}
                <div className="row">
                  <Button variant="subtle" aria-label={`Move question ${i + 1} up`} disabled={i === 0} onClick={() => onChange(move(questions, i, -1))}>↑</Button>
                  <Button variant="subtle" aria-label={`Move question ${i + 1} down`} disabled={i === questions.length - 1} onClick={() => onChange(move(questions, i, 1))}>↓</Button>
                  <Button variant="subtle" aria-label={`Remove question ${i + 1}`} disabled={questions.length === 1}
                    onClick={() => onChange(questions.filter(x => x.key !== q.key))}>Remove</Button>
                </div>
              </div>
              <details open={(checked && q.testCases.length > 0) || undefined}>{/* stays open once the missing output is typed */}
                <summary aria-label={`${name}: ${testSummary(q)}`}>{testSummary(q)}</summary>
                <TestCasesEditor of={name} tests={q.testCases} showErrors={checked} onChange={testCases => set(q.key, { testCases })} />
              </details>
            </li>
          );
        })}
      </ol>
      <div className="row">
        <Button onClick={() => onChange([...questions, newQuestion()])}>Add question</Button>
        {canUseBank && <Button onClick={() => setPicking(true)}>Add from bank</Button>}
      </div>
      {canUseBank && <BankPicker open={picking} inExam={questions.map(q => q.bankQuestionId)} onAdd={picked => onChange(addFromBank(questions, picked))} onClose={() => setPicking(false)} />}
    </Card>
  );
}
