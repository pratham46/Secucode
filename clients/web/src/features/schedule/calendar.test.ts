import { describe, expect, it } from 'vitest';
import { addDays, endAfter, groupByDay, hourRange, layoutDay, parseDay, periodOf, startOfWeek, step } from './calendar';

const day = new Date(2026, 11, 24); // a Thursday, local time
// Local wall-clock times on that day; hours above 24 or below 0 fall on the days around it.
const exam = (id: string, from: number, to: number) =>
  ({ id, startsAt: new Date(2026, 11, 24, 0, from * 60).toISOString(), endsAt: new Date(2026, 11, 24, 0, to * 60).toISOString() });
const lanes = (items: ReturnType<typeof exam>[]) => layoutDay(items, day).map(s => [s.item.id, s.lane, s.lanes]);

describe('calendar', () => {
  it('starts weeks on Monday and steps by week or month', () => {
    expect(startOfWeek(day)).toEqual(new Date(2026, 11, 21));
    expect(startOfWeek(new Date(2026, 11, 27))).toEqual(new Date(2026, 11, 21)); // Sunday belongs to the week before it
    expect(periodOf('week', day)).toEqual({ from: new Date(2026, 11, 21), to: new Date(2026, 11, 28) });
    expect(periodOf('list', day)).toEqual({ from: new Date(2026, 11, 1), to: new Date(2027, 0, 1) });
    expect(step('week', day, 1)).toEqual(new Date(2026, 11, 31));
    expect(step('list', new Date(2026, 0, 31), 1)).toEqual(new Date(2026, 1, 1)); // not 3 March
  });

  it('reads a day from the URL and falls back when it is not one', () => {
    expect(parseDay('2026-12-24', new Date(0))).toEqual(day);
    expect(parseDay('nonsense', day)).toBe(day);
    expect(parseDay(null, day)).toBe(day);
  });

  it('gives overlapping exams lanes, and exams that only touch the full width', () => {
    expect(lanes([exam('a', 10, 11), exam('b', 11, 12)])).toEqual([['a', 0, 1], ['b', 0, 1]]);
    expect(lanes([exam('a', 9, 12), exam('b', 10, 11), exam('c', 11, 13), exam('d', 14, 15)]))
      .toEqual([['a', 0, 2], ['b', 1, 2], ['c', 1, 2], ['d', 0, 1]]);
    expect(lanes([exam('a', 9, 10), exam('b', 9, 10), exam('c', 9, 10)])).toEqual([['a', 0, 3], ['b', 1, 3], ['c', 2, 3]]);
  });

  it('draws very short exams tall enough to read, without covering the next one', () => {
    const [a, b] = layoutDay([exam('a', 10, 10.25), exam('b', 10.5, 12)], day);
    expect(a.end - a.start).toBeGreaterThanOrEqual(0.75);
    expect([a.lane, b.lane]).toEqual([0, 1]);
    expect(layoutDay([exam('late', 23.9, 24)], day)[0].end).toBe(24);
  });

  it('splits an exam that crosses midnight between both days', () => {
    const night = exam('n', 22, 26);
    expect(layoutDay([night], day)[0]).toMatchObject({ start: 22, end: 24, continued: false, continues: true });
    expect(layoutDay([night], addDays(day, 1))[0]).toMatchObject({ start: 0, end: 2, continued: true, continues: false });
    expect(layoutDay([exam('m', 22, 24)], addDays(day, 1))).toEqual([]); // ends at midnight sharp
  });

  it('shows working hours, and more when an exam needs them', () => {
    expect(hourRange([])).toEqual({ from: 8, to: 18 });
    expect(hourRange(layoutDay([exam('a', 6.5, 7.5), exam('b', 19, 20.5)], day))).toEqual({ from: 6, to: 21 });
  });

  it('groups a list by the day each exam starts', () => {
    const groups = groupByDay([exam('a', 9, 10), exam('b', 23, 25), exam('c', 30, 31)]);
    expect(groups.map(g => [g.day.getDate(), g.items.map(i => i.id)])).toEqual([[24, ['a', 'b']], [25, ['c']]]);
  });

  it('keeps the length when the start moves', () => {
    expect(endAfter('2026-12-24T23:00', 2 * 3_600_000)).toBe('2026-12-25T01:00');
    expect(endAfter('', 3_600_000)).toBe('');
  });
});
