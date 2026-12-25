import type { TestResultDto } from '../../api/types';
import { Badge } from '../../ui';
import './testResults.css';

const outcome = (r: TestResultDto) => (r.passed ? 'Passed' : r.timedOut ? 'Too slow' : r.error ? 'Error' : 'Wrong output');

// The outcome of running code against test cases. A hidden test shows only pass or fail to students (its texts are null).
export function TestResults({ results }: { results: TestResultDto[] }) {
  const passed = results.filter(r => r.passed).length;
  return (
    <div className="test-results">
      <p><strong>{passed} of {results.length}</strong> {results.length === 1 ? 'test' : 'tests'} passed</p>
      <ol>
        {results.map((r, i) => {
          const summary = (
            <>
              <span className="test-name">Test {i + 1}</span>
              <span className="secondary">{r.isSample ? 'Sample' : 'Hidden'}</span>
              <Badge tone={r.passed ? 'success' : 'danger'}>{outcome(r)}</Badge>
              <span className="secondary test-time">{r.durationMs} ms</span>
            </>
          );
          if (r.input === null && r.expected === null && r.actual === null) return <li key={i} className="test-row">{summary}</li>;
          return (
            <li key={i}>
              <details open={!r.passed && results.findIndex(x => !x.passed) === i}>
                <summary className="test-row">{summary}</summary>
                <dl className="test-texts">
                  <Text label="Input" value={r.input} />
                  <Text label="Expected" value={r.expected} />
                  <Text label="Got" value={r.actual} />
                  {r.error && <Text label="Error" value={r.error} />}
                </dl>
              </details>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

const Text = ({ label, value }: { label: string; value: string | null }) => (
  <div>
    <dt>{label}</dt>
    <dd>{value ? <pre>{value}</pre> : <span className="secondary">(empty)</span>}</dd>
  </div>
);
