/**
 * How a broker sets the clock of its trade server: the wall time of a zone, moved ahead by whole
 * hours. Most forex servers start their day at the New York close, which is New York + 7.
 */
export interface ServerClock {
  zone: string;
  ahead: number;
}

export const newYorkClose: ServerClock = { zone: 'America/New_York', ahead: 7 };

const HOUR = 3_600_000;
const formats = new Map<string, Intl.DateTimeFormat>();

function parts(zone: string, calendar: 'gregory' | 'persian', at: number): Record<string, number> {
  const key = `${zone} ${calendar}`;
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(`en-US-u-ca-${calendar}-nu-latn`, {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    formats.set(key, format);
  }
  return Object.fromEntries(
    format.formatToParts(at).map((part) => [part.type, Number.parseInt(part.value, 10)]),
  );
}

const offset = (zone: string, at: number): number => {
  const p = parts(zone, 'gregory', at);
  return Date.UTC(p.year!, p.month! - 1, p.day, p.hour, p.minute, p.second) - at;
};

/** The real moment behind a server time. Daylight saving is the zone's, not a fixed difference. */
export function toUtc(serverTime: string, clock: ServerClock): number {
  const wall = Date.parse(`${serverTime}Z`) - clock.ahead * HOUR;
  if (Number.isNaN(wall)) throw new RangeError(`not a server time: ${serverTime}`);
  let at = wall;
  // The second pass settles the hours around a clock change
  for (let pass = 0; pass < 2; pass++) at = wall - offset(clock.zone, at);
  return at;
}

export interface Day {
  year: number;
  month: number;
  day: number;
}

export function jalali(at: number, zone: string): Day {
  const { year, month, day } = parts(zone, 'persian', at);
  return { year: year!, month: month!, day: day! };
}

/** Whose midnight ends a day in the calendar. It is a choice, so the user makes it. */
export type DayRule = 'tehran' | 'server';

export const dayOf = (serverTime: string, clock: ServerClock, rule: DayRule): Day =>
  rule === 'server'
    ? jalali(Date.parse(`${serverTime}Z`), 'UTC')
    : jalali(toUtc(serverTime, clock), 'Asia/Tehran');

/** The days of a Jalali month with their column, Saturday being 0 */
export function monthDays(year: number, month: number): { day: number; column: number }[] {
  const days: { day: number; column: number }[] = [];
  const start = Date.UTC(year + 621, 2, 18, 12) + (month - 1) * 29 * 24 * HOUR;
  for (let at = start; at < start + 70 * 24 * HOUR; at += 24 * HOUR) {
    const date = jalali(at, 'UTC');
    if (date.year === year && date.month === month) {
      days.push({ day: date.day, column: (new Date(at).getUTCDay() + 1) % 7 });
    } else if (days.length > 0) break;
  }
  return days;
}
