import { useRef } from 'react';
import type { TestCaseDto } from '../../api/types';
import { Button, Checkbox, TextArea, TextField } from '../../ui';
import { MAX_TESTS, newTest, testCaseError } from './testCases';
import './questions.css';

// The tests of one question, in the bank and in the exam editor. `of` names the question when a page shows several.
export function TestCasesEditor({ of, tests, showErrors = false, readOnly = false, onChange }: {
  of?: string; tests: TestCaseDto[]; showErrors?: boolean; readOnly?: boolean; onChange(tests: TestCaseDto[]): void;
}) {
  const addButton = useRef<HTMLButtonElement>(null);
  const added = useRef(false); // a test added by hand gets the focus; loaded ones don't
  const problem = showErrors ? testCaseError(tests) : null;
  const set = (index: number, patch: Partial<TestCaseDto>) => onChange(tests.map((t, i) => (i === index ? { ...t, ...patch } : t)));

  return (
    <div className="test-editor">
      {tests.length === 0
        ? <p className="secondary">No test cases. Without them, someone has to mark every answer by hand.</p>
        : (
          <>
            <p className="secondary">Students see the samples; the rest stay hidden. A test with weight 2 counts twice.</p>
            <div className="test-editor-head" aria-hidden="true">
              <span /><span>Input</span><span>Expected output</span><span>Weight</span><span>Sample</span>
            </div>
            <ol>
              {tests.map((t, i) => {
                const name = of ? `${of}, test ${i + 1}` : `Test ${i + 1}`;
                const errorIn = (field: 'input' | 'expected' | 'weight') => (problem?.index === i && problem.field === field ? problem.message : undefined);
                return (
                  <li key={i} className="test-editor-row">
                    <span className="test-editor-number" aria-hidden="true">{i + 1}</span>
                    <TextArea label={`${name} input`} rows={2} wrap="off" spellCheck={false} readOnly={readOnly} value={t.input} error={errorIn('input')}
                      autoFocus={added.current && i === tests.length - 1} onChange={e => set(i, { input: e.target.value })} />
                    <TextArea label={`${name} expected output`} rows={2} wrap="off" spellCheck={false} readOnly={readOnly} value={t.expected} error={errorIn('expected')}
                      onChange={e => set(i, { expected: e.target.value })} />
                    <TextField label={`${name} weight`} type="number" min={1} max={100} readOnly={readOnly} value={Number.isNaN(t.weight) ? '' : t.weight} error={errorIn('weight')}
                      onChange={e => set(i, { weight: e.target.valueAsNumber })} />
                    <Checkbox label={`${name} is a sample`} disabled={readOnly} checked={t.isSample} onChange={isSample => set(i, { isSample })} />
                    {!readOnly && (
                      <Button variant="subtle" className="icon" aria-label={`Remove ${name.replace(/^Test/, 'test')}`} title="Remove"
                        onClick={() => {
                          if (i === tests.length - 1) addButton.current?.focus(); // this button goes away with its row
                          onChange(tests.filter((_, x) => x !== i));
                        }}>
                        <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                      </Button>
                    )}
                  </li>
                );
              })}
            </ol>
          </>
        )}
      {!readOnly && (
        <div className="row">
          <button ref={addButton} type="button" className="btn" aria-label={of ? `Add test case to ${of.toLowerCase()}` : undefined} disabled={tests.length >= MAX_TESTS}
            onClick={() => { added.current = true; onChange([...tests, newTest(tests)]); }}>Add test case</button>
          {tests.length >= MAX_TESTS && <span className="secondary">A question can have up to {MAX_TESTS}.</span>}
        </div>
      )}
    </div>
  );
}
