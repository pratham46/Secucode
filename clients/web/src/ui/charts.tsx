import { useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import './charts.css';

// One series per chart, one colour. The table under each chart holds the same numbers for anyone who can't use the picture.
export function Figure({ title, note, table, children }: { title: string; note?: string; table?: { head: string[]; rows: (string | number)[][] }; children: ReactNode }) {
  return (
    <figure className="card figure">
      <figcaption><strong>{title}</strong>{note && <span className="secondary">{note}</span>}</figcaption>
      {children}
      {table && (
        <details>
          <summary>Show the numbers</summary>
          <table className="figure-table">
            <thead><tr>{table.head.map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
            <tbody>{table.rows.map(r => <tr key={r[0]}><th scope="row">{r[0]}</th>{r.slice(1).map((c, i) => <td key={i}>{c}</td>)}</tr>)}</tbody>
          </table>
        </details>
      )}
    </figure>
  );
}

export interface Point { name: string; short: string; value: number | null; detail: string }

interface PlotProps { label: string; points: Point[]; max: number; unit?: string }

// Round tick steps, at most five of them. At least 1: these axes count things or percentages.
export function ticksFor(max: number): number[] {
  const rough = Math.max(max, 1) / 4;
  const size = 10 ** Math.floor(Math.log10(rough));
  const step = Math.max(1, [1, 2, 5, 10].map(m => m * size).find(s => s >= rough)!);
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step);
}

function Plot({ label, points, max, unit = '', marks }: PlotProps & { marks(top: number, active: number | null): ReactNode }) {
  const [active, setActive] = useState<number | null>(null);
  const ticks = max === 100 ? [0, 25, 50, 75, 100] : ticksFor(max);
  const top = ticks[ticks.length - 1] || 1;
  const n = points.length;
  const every = Math.ceil(n / 10); // name at most ten positions
  const at = active === null ? null : points[active];

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    setActive(Math.min(n - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * n))));
  };
  const key = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (e.key === 'Escape') setActive(null);
    if (!step) return;
    e.preventDefault();
    setActive(a => Math.min(n - 1, Math.max(0, a === null ? (step > 0 ? 0 : n - 1) : a + step)));
  };

  return (
    <div className="plot">
      <div className="plot-ticks" aria-hidden="true">{ticks.map(t => <span key={t} style={{ bottom: `${(t / top) * 100}%` }}>{t}{unit}</span>)}</div>
      <div className="plot-area" role="img" aria-label={label} tabIndex={0} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setActive(null)} onKeyDown={key} onBlur={() => setActive(null)}>
        {ticks.map(t => <i key={t} className="plot-line" style={{ bottom: `${(t / top) * 100}%` }} />)}
        {marks(top, active)}
        {at && active !== null && (
          <div className="plot-tip" style={{ left: `${((active + 0.5) / n) * 100}%` }} data-side={active < n / 4 ? 'right' : active >= (n * 3) / 4 ? 'left' : 'middle'}>
            <strong>{at.value === null ? 'No marks' : `${at.value}${unit}`}</strong>
            <span>{at.name}</span>
            <span>{at.detail}</span>
          </div>
        )}
      </div>
      <div className="plot-names" aria-hidden="true" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>{points.map((p, i) => <span key={p.name}>{i % every === 0 && p.short}</span>)}</div>
    </div>
  );
}

export function LineChart(props: PlotProps) {
  const { points } = props;
  const n = points.length;
  return (
    <Plot {...props} marks={(top, active) => (
      <>
        {active !== null && <i className="plot-cross" style={{ left: `${((active + 0.5) / n) * 100}%` }} />}
        <svg viewBox={`0 0 ${n} ${top}`} preserveAspectRatio="none" aria-hidden="true">
          {/* A position without a value breaks the line instead of pretending to be zero. */}
          <path d={points.map((p, i) => (p.value === null ? '' : `${i > 0 && points[i - 1].value !== null ? 'L' : 'M'}${i + 0.5} ${top - p.value}`)).join('')} />
        </svg>
        {points.map((p, i) => p.value !== null && (n <= 30 || i === active || (points[i - 1]?.value ?? null) === null) && (
          <i key={p.name} className="plot-dot" data-on={i === active} style={{ left: `${((i + 0.5) / n) * 100}%`, bottom: `${(p.value / top) * 100}%` }} />
        ))}
      </>
    )} />
  );
}

export function ColumnChart(props: PlotProps) {
  return (
    <Plot {...props} marks={(top, active) => (
      <div className="plot-columns">
        {props.points.map((p, i) => <span key={p.name} data-on={i === active}>{!!p.value && <i style={{ height: `${(p.value / top) * 100}%` }} />}</span>)}
      </div>
    )} />
  );
}

// A bar for table cells and lists, with its value at the tip.
export function Bar({ value, max, text }: { value: number; max: number; text: string }) {
  return <span className="bar"><i style={{ width: `calc((100% - 4.5em) * ${max > 0 ? value / max : 0})` }} /><span>{text}</span></span>;
}
