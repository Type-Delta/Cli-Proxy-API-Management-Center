import type { TimelineEvent, TimelineMark } from '@/types/timeline';
import type { PeriodText } from './timelineBackdrop';
import type { PeriodUnit } from './timelinePeriods';
import { DAY, HOUR, MINUTE } from './timelineScale';

/** Every supported browser has it; the ES2020 types do not. */
type RangeFormat = Intl.DateTimeFormat & { formatRange: (from: number, to: number) => string };

/** `dateOnly` times are midnight UTC and name a UTC day, which must not move to a local one. */
export interface TimelineDates {
  /** "18 Dec", with the year unless it is the current one. */
  day: (time: number, dateOnly?: boolean) => string;
  /** "Friday 18 December 2026" */
  longDay: (time: number, dateOnly?: boolean) => string;
  clock: (time: number) => string;
  /** "18 Dec, 14:05", or only the day when that is all that is known. */
  moment: (time: number, dateOnly?: boolean) => string;
  /** "Fri 18 Dec 2026, 14:05:09" */
  exact: (time: number) => string;
  /** "2–6 Nov"; one day is written once. */
  days: (from: number, to: number, dateOnly?: boolean) => string;
  /** One unit: "42 minutes", "23 days". */
  roughly: (ms: number) => string;
  /** Two units: "1 hr 50 min". */
  duration: (ms: number) => string;
  tick: (time: number, step: number) => { text: string; major: boolean };
  /** In capitals: "14" with "MON, DEC 2026", "DEC" with "2026", or "2026". */
  period: (time: number, unit: PeriodUnit) => PeriodText;
  /** A key that is equal for times on one calendar day. */
  dayKey: (time: number, dateOnly?: boolean) => string;
}

export function createTimelineDates(language: string): TimelineDates {
  // Plain English has no region; day before month matches the rest of this page.
  const locale = language === 'en' ? 'en-GB' : language;
  const format = (options: Intl.DateTimeFormatOptions) => {
    const local = new Intl.DateTimeFormat(locale, options);
    const utc = new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' });
    return (dateOnly = false) => (dateOnly ? utc : local);
  };
  const day = format({ day: 'numeric', month: 'short' });
  const dayYear = format({ day: 'numeric', month: 'short', year: 'numeric' });
  const longDay = format({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const clock = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' });
  const seconds = new Intl.DateTimeFormat(locale, { timeStyle: 'medium' });
  const exact = new Intl.DateTimeFormat(locale, {
    ...{ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' },
    ...{ hour: '2-digit', minute: '2-digit', second: '2-digit' },
  });
  const month = new Intl.DateTimeFormat(locale, { month: 'short' });
  const dayNumber = new Intl.DateTimeFormat(locale, { day: 'numeric' });
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const monthYear = new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric' });
  const thisYear = new Date().getFullYear();
  const pickDay = (time: number) => (new Date(time).getFullYear() === thisYear ? day : dayYear);
  const dayText = (time: number, dateOnly?: boolean) => pickDay(time)(dateOnly).format(time);

  /** Formatting a range is slow, and zooming asks for the same few again and again. */
  const ranges = new Map<string, string>();

  const units = (['day', 'hour', 'minute', 'second'] as const).map((unit) => {
    const size = { day: DAY, hour: HOUR, minute: MINUTE, second: 1000 }[unit];
    const format = (unitDisplay: 'long' | 'short') =>
      new Intl.NumberFormat(language, { style: 'unit', unit, unitDisplay });
    // Two of a unit read better than one and a bit of the next.
    return {
      size,
      from: unit === 'day' || unit === 'hour' ? 2 * size : size,
      long: format('long'),
      short: format('short'),
    };
  });
  const last = units.length - 1;

  return {
    day: dayText,
    longDay: (time, dateOnly) => longDay(dateOnly).format(time),
    clock: (time) => clock.format(time),
    moment: (time, dateOnly) =>
      dateOnly ? dayText(time, true) : `${dayText(time)}, ${clock.format(time)}`,
    exact: (time) => exact.format(time),
    days: (from, to, dateOnly) => {
      const key = `${from}-${to}-${dateOnly}`;
      const known = ranges.get(key);
      if (known) return known;
      const sameYear = new Date(from).getFullYear() === new Date(to).getFullYear();
      const choose = sameYear ? pickDay(to) : dayYear;
      const range = choose(dateOnly) as RangeFormat;
      const text = range.formatRange(from, to);
      if (ranges.size > 2000) ranges.clear();
      ranges.set(key, text);
      return text;
    },
    roughly: (ms) => {
      const unit = units.find((item) => ms >= item.from) ?? units[last];
      return unit.long.format(Math.round(ms / unit.size));
    },
    duration: (ms) => {
      const at = units.findIndex((item) => ms >= item.size);
      if (at < 0 || at === last) return units[last].short.format(Math.round(ms / 1000));
      const [unit, part] = [units[at], units[at + 1]];
      const parts = Math.round(ms / part.size);
      const each = unit.size / part.size;
      // Rounding can fill the larger unit: 59 min 59.9 sec is an hour.
      if (at > 0 && parts >= units[at - 1].size / part.size) return units[at - 1].short.format(1);
      const rest = parts % each;
      const whole = unit.short.format(Math.floor(parts / each));
      return rest === 0 ? whole : `${whole} ${part.short.format(rest)}`;
    },
    tick: (time, step) => {
      const date = new Date(time);
      if (step >= 365 * DAY) return { text: String(date.getFullYear()), major: true };
      const midnight = date.getHours() === 0 && date.getMinutes() === 0;
      if (step >= DAY || (midnight && step > 1000)) {
        const first = date.getDate() === 1;
        if (first && date.getMonth() === 0)
          return { text: String(date.getFullYear()), major: true };
        if (first) return { text: month.format(date), major: true };
        return { text: day().format(date), major: step < DAY };
      }
      return { text: (step < 60_000 ? seconds : clock).format(date), major: false };
    },
    period: (time, unit) => {
      const year = String(new Date(time).getFullYear());
      const capitals = (text: string) => text.toLocaleUpperCase(locale);
      if (unit === 'year') return { name: year, rest: '' };
      if (unit === 'month') return { name: capitals(month.format(time)), rest: year };
      return {
        name: dayNumber.format(time),
        rest: capitals(`${weekday.format(time)}, ${monthYear.format(time)}`),
      };
    },
    dayKey: (time, dateOnly) => {
      const date = new Date(time);
      return dateOnly ? date.toISOString().slice(0, 10) : localDate(date);
    },
  };
}

const two = (value: number) => String(value).padStart(2, '0');

/** `YYYY-MM-DD` on the local calendar, as date inputs use it. */
export const localDate = (date: Date) =>
  `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

export const localTime = (date: Date) => `${two(date.getHours())}:${two(date.getMinutes())}`;

export const isRange = (event: Pick<TimelineEvent | TimelineMark, 'start' | 'end' | 'ongoing'>) =>
  event.ongoing || (event.end !== null && event.end > event.start);
