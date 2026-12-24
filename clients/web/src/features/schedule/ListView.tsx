import { Badge } from '../../ui';
import { dayKey, formatTimes, groupByDay } from './calendar';
import { clashCount } from './clashes';
import { audienceOf, stateOf } from './examState';
import type { ScheduleExam } from './types';

const endDay = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const heading = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

export function ListView({ exams, now, onSelect }: { exams: ScheduleExam[]; now: Date; onSelect(exam: ScheduleExam): void }) {
  return (
    <div className="agenda">
      {groupByDay(exams).map(({ day, items }) => (
        <section key={dayKey(day)}>
          <h3>{heading.format(day)}{dayKey(day) === dayKey(now) && <Badge tone="accent">Today</Badge>}</h3>
          <ul>
            {items.map(e => {
              const state = stateOf(e, now);
              const ends = new Date(e.endsAt);
              return (
                <li key={e.id}>
                  <button type="button" className="agenda-row" data-state={state} onClick={() => onSelect(e)}>
                    <span className="agenda-time">{formatTimes(e)}{dayKey(ends) !== dayKey(day) && <small className="secondary">ends {endDay.format(ends)}</small>}</span>
                    <span className="agenda-exam"><strong>{e.title}</strong><small className="secondary">{audienceOf(e)}{e.subjectName && ` · ${e.subjectName}`}</small></span>
                    <span className={e.roomName ? '' : 'secondary'}>{e.roomName ?? 'No room'}</span>
                    <span className={e.invigilatorName ? '' : 'secondary'}>{e.invigilatorName ?? 'No invigilator'}</span>
                    <span className="agenda-flags">
                      {state === 'live' && <Badge tone="success">Live</Badge>}
                      {state === 'inactive' && <Badge>Inactive</Badge>}
                      {e.clashes.length > 0 && <Badge tone="warning">{clashCount(e.clashes)}</Badge>}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
