import { Button, Card, TextArea } from '../../ui';
import { move, newQuestion, type QuestionDraft } from './examForm';

// The exam's questions, in order. Part of the exam editor.
export function QuestionsEditor({ questions, error, onChange }: { questions: QuestionDraft[]; error?: string; onChange(questions: QuestionDraft[]): void }) {
  return (
    <Card className="stack">
      <h2 className="subtitle">Questions</h2>
      <p className="secondary">Each student gets one of these at random.</p>
      {error && <p role="alert" style={{ color: 'var(--danger)' }}>{error}</p>}
      {questions.map((q, i) => (
        <div key={q.key} className="question-row">
          <TextArea label={`Question ${i + 1}`} value={q.text} rows={3}
            onChange={e => onChange(questions.map(x => (x.key === q.key ? { ...x, text: e.target.value } : x)))} />
          <div className="row">
            <Button variant="subtle" aria-label={`Move question ${i + 1} up`} disabled={i === 0} onClick={() => onChange(move(questions, i, -1))}>↑</Button>
            <Button variant="subtle" aria-label={`Move question ${i + 1} down`} disabled={i === questions.length - 1} onClick={() => onChange(move(questions, i, 1))}>↓</Button>
            <Button variant="subtle" aria-label={`Remove question ${i + 1}`} disabled={questions.length === 1}
              onClick={() => onChange(questions.filter(x => x.key !== q.key))}>Remove</Button>
          </div>
        </div>
      ))}
      <div><Button onClick={() => onChange([...questions, newQuestion()])}>Add question</Button></div>
    </Card>
  );
}
