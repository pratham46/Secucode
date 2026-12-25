import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { LANGUAGES, type Language, type TestCaseDto, type TestResultDto } from '../../api/types';
import { useAuth } from '../../auth/AuthContext';
import { Button, Card, ErrorBar, InfoBar, Select } from '../../ui';
import { CodeEditor } from '../../ui/CodeEditor';
import { TestResults } from '../grading/TestResults';
import { testCaseError } from './testCases';

// Runs the teacher's own solution against the tests on screen, saved or not: a wrong test is found here, not in the exam.
export function TrySolution({ tests }: { tests: TestCaseDto[] }) {
  const { api } = useAuth();
  const [language, setLanguage] = useState<Language>('Python');
  const [code, setCode] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const run = useMutation({
    mutationFn: (body: { language: Language; code: string; testCases: TestCaseDto[] }) => api.post<TestResultDto[]>('/api/question-bank/try', body),
  });

  function start() {
    const wrong = testCaseError(tests);
    const found = !code.trim() ? 'Write a solution first.' : tests.length === 0 ? 'Add a test case first.'
      : wrong ? `Test ${wrong.index + 1}: ${wrong.message}` : null;
    setProblem(found);
    if (!found) run.mutate({ language, code, testCases: tests });
  }

  // Edits replace these values, so the same objects mean nothing changed since the run.
  const sent = run.variables;
  const outdated = sent !== undefined && (sent.testCases !== tests || sent.code !== code || sent.language !== language);

  return (
    <Card className="stack">
      <div className="solution-head">
        <div>
          <h2 className="subtitle">Try a solution</h2>
          <p className="secondary">Check that a correct answer passes. The code isn't saved with the question.</p>
        </div>
        <Select label="Language" value={language} onChange={e => setLanguage(e.target.value as Language)}>
          {LANGUAGES.map(l => <option key={l}>{l}</option>)}
        </Select>
        <Button busy={run.isPending} onClick={start}>Run tests</Button>
      </div>
      <div className="solution">
        <div className="solution-code"><CodeEditor label="Solution" language={language} value={code} onChange={setCode} /></div>
        <div className="solution-results" aria-live="polite" aria-busy={run.isPending}>
          {problem ? <InfoBar kind="warning" title={problem} />
            : run.isPending ? <p className="secondary">Running…</p>
            : run.isError ? <ErrorBar error={run.error} />
            : run.data ? (
              <>
                {outdated && <p className="secondary">You've made changes since this run.</p>}
                <TestResults results={run.data} />
              </>
            )
            : <p className="secondary solution-hint">Results appear here, test by test.</p>}
        </div>
      </div>
    </Card>
  );
}
