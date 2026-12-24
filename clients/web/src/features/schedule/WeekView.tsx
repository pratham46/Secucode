import { useEffect, useRef, type CSSProperties } from 'react';
import { addDays, dayKey, formatTime, formatWhen, hourRange, layoutDay, type Segment } from './calendar';
import { ClashIcon } from './clashes';
import { audienceOf, stateOf } from './examState';
import type { ScheduleExam } from './types';

const HOUR = 52; // px
const LANE = 96; // px; narrower than this and a title is unreadable, so the week scrolls sideways instead

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const fullDay = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
const hourLabel = new Intl.DateTimeFormat(undefined, { hour: 'numeric' });

export function WeekView({ exams, monday, now, onSelect }: { exams: ScheduleExam[]; monday: Date; now: Date; onSelect(exam: ScheduleExam): void }) {
  const days = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map(date => ({ date, segments: layoutDay(exams, date) }));
  const segments = days.flatMap(d => d.segments);
  const hours = hourRange(segments);
  const list = Array.from({ length: hours.to - hours.from }, (_, i) => hours.from + i);
  const today = dayKey(now);
  const nowAt = now.getHours() + now.getMinutes() / 60;

  // Open around now this week, and at the first start in any other (not at the tail of an exam from the night before).
  // Only when the week or its hours change: never while someone is reading.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const at = days.some(d => dayKey(d.date) === today) ? nowAt - 2 : Math.min(8, ...segments.filter(s => !s.continued).map(s => s.start));
    if (box.current) box.current.scrollTop = (at - hours.from) * HOUR;
  }, [hours.from, monday.getTime()]);

  // A busy day gets more room: every lane counts as one share of the width.
  const columns = days.map(d => Math.max(1, ...d.segments.map(s => s.lanes))).map(n => `minmax(${n * LANE}px, ${n}fr)`).join(' ');

  return (
    <div className="week" ref={box}>
      <div className="week-grid" style={{ '--hour': `${HOUR}px`, '--hours': list.length, gridTemplateColumns: `60px ${columns}` } as CSSProperties}>
        <div className="week-corner" />
        {days.map(({ date }) => (
          <h3 key={dayKey(date)} className="week-day" data-today={dayKey(date) === today} aria-label={fullDay.format(date)}>
            {weekday.format(date)} <span>{date.getDate()}</span>
          </h3>
        ))}
        <div className="week-hours" aria-hidden="true">{list.map(h => <span key={h}>{hourLabel.format(new Date(2000, 0, 1, h))}</span>)}</div>
        {days.map(({ date, segments }) => (
          <div key={dayKey(date)} className="week-column" role="group" aria-label={fullDay.format(date)} data-today={dayKey(date) === today}>
            {segments.map(s => <Block key={s.item.id} segment={s} from={hours.from} now={now} onSelect={onSelect} />)}
            {dayKey(date) === today && nowAt >= hours.from && nowAt <= hours.to &&
              <div className="now-line" aria-hidden="true" style={{ '--at': nowAt - hours.from } as CSSProperties} />}
          </div>
        ))}
      </div>
    </div>
  );
}

function Block({ segment: s, from, now, onSelect }: { segment: Segment<ScheduleExam>; from: number; now: Date; onSelect(exam: ScheduleExam): void }) {
  const e = s.item;
  const state = stateOf(e, now);
  const clashes = e.clashes.length > 0;
  return (
    <button type="button" className="exam-block" data-state={state} data-clash={clashes}
      aria-label={`${e.title}, ${formatWhen(e)}, ${audienceOf(e)}${e.roomName ? `, ${e.roomName}` : ''}${clashes ? ', has clashes' : ''}${state === 'inactive' ? ', inactive' : ''}${state === 'live' ? ', live now' : ''}`}
      style={{ '--at': s.start - from, '--span': s.end - s.start, '--lane': s.lane, '--lanes': s.lanes, '--title-lines': s.end - s.start < 1.3 ? 1 : s.end - s.start < 2.5 ? 2 : 3 } as CSSProperties}
      onClick={() => onSelect(e)}>
      <strong>{e.title}</strong>
      <span className="exam-block-time">
        {clashes && <ClashIcon />}
        {s.continued ? <span>Until {formatTime(e.endsAt)}</span> : <><span>{formatTime(e.startsAt)}</span><span>– {formatTime(e.endsAt)}</span></>}
      </span>
      {state === 'inactive' && <span>Inactive</span>}
      {e.roomName && <span>{e.roomName}</span>}
      <span>{[e.className, e.batchName].filter(Boolean).join(' · ') || e.branchName}</span>
    </button>
  );
}
