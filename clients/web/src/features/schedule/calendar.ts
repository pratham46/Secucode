import { toLocalInput } from '../staff/examForm';

// Everything here is in the browser's time zone; the API speaks UTC.
export type View = 'week' | 'list';
interface Slot { startsAt: string; endsAt: string }

export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
export const startOfWeek = (d: Date) => addDays(d, -((d.getDay() + 6) % 7)); // Monday
export const dayKey = (d: Date) => toLocalInput(d.toISOString()).slice(0, 10);

export function parseDay(value: string | null, fallback: Date): Date {
  const d = new Date(`${value}T00:00`);
  return Number.isNaN(d.getTime()) ? fallback : d;
}

// The week view shows a week, the list a month. `to` is the first moment after it.
export function periodOf(view: View, d: Date): { from: Date; to: Date } {
  if (view === 'week') return { from: startOfWeek(d), to: addDays(startOfWeek(d), 7) };
  return { from: new Date(d.getFullYear(), d.getMonth(), 1), to: new Date(d.getFullYear(), d.getMonth() + 1, 1) };
}

export const step = (view: View, d: Date, by: 1 | -1) => (view === 'week' ? addDays(d, 7 * by) : new Date(d.getFullYear(), d.getMonth() + by, 1));

export const overlaps = (e: Slot, from: Date, to: Date) => new Date(e.startsAt) < to && new Date(e.endsAt) > from;

// The part of an exam that falls on one day, in hours from midnight, and its place among the ones it overlaps.
export interface Segment<T> { item: T; start: number; end: number; lane: number; lanes: number; continued: boolean; continues: boolean }

const MIN_HOURS = 0.75; // a shorter block couldn't hold its title

export function layoutDay<T extends Slot>(items: T[], day: Date): Segment<T>[] {
  const next = addDays(day, 1);
  const segments = items.filter(e => overlaps(e, day, next)).map(item => {
    const [from, to] = [new Date(item.startsAt), new Date(item.endsAt)];
    const [continued, continues] = [from < day, to > next];
    // By the clock on the wall, not elapsed time, so days with a clock change still line up with the hours.
    const start = Math.min(continued ? 0 : from.getHours() + from.getMinutes() / 60, 24 - MIN_HOURS);
    const end = Math.max(to >= next ? 24 : to.getHours() + to.getMinutes() / 60, start + MIN_HOURS);
    return { item, start, end, lane: 0, lanes: 1, continued, continues };
  }).sort((a, b) => a.start - b.start || b.end - a.end);

  // Each takes the first free lane; a group that overlaps, directly or through others, shares one lane count.
  let group: Segment<T>[] = [];
  let laneEnds: number[] = [];
  for (const s of segments) {
    if (laneEnds.every(end => end <= s.start)) [group, laneEnds] = [[], []];
    const free = laneEnds.findIndex(end => end <= s.start);
    s.lane = free === -1 ? laneEnds.length : free;
    laneEnds[s.lane] = s.end;
    group.push(s);
    for (const g of group) g.lanes = laneEnds.length;
  }
  return segments;
}

export const hourRange = (segments: { start: number; end: number }[]) => ({
  from: Math.min(8, ...segments.map(s => Math.floor(s.start))),
  to: Math.max(18, ...segments.map(s => Math.ceil(s.end))),
});

// Expects items in order of start, as the API returns them.
export function groupByDay<T extends Slot>(items: T[]): { day: Date; items: T[] }[] {
  const groups = new Map<string, { day: Date; items: T[] }>();
  for (const item of items) {
    const day = addDays(new Date(item.startsAt), 0);
    const key = dayKey(day);
    if (!groups.has(key)) groups.set(key, { day, items: [] });
    groups.get(key)!.items.push(item);
  }
  return [...groups.values()];
}

// For datetime-local inputs: the end that keeps an exam's length when its start moves.
export const endAfter = (start: string, lengthMs: number) => (start ? toLocalInput(new Date(Date.parse(start) + lengthMs).toISOString()) : '');

const time = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });
const when = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const formatTime = (iso: string) => time.format(new Date(iso));
export const formatTimes = (e: Slot) => `${formatTime(e.startsAt)} – ${formatTime(e.endsAt)}`;
export const formatWhen = (e: Slot) => when.formatRange(new Date(e.startsAt), new Date(e.endsAt)); // names the day once unless it crosses midnight
