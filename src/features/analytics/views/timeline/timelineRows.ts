import type { TimelineMark } from '@/types/timeline';
import { countUpTo } from '../../timeline/timelineScale';

export const EVENT_ROW = 50;
export const DAY_ROW = 32;
/** Rows drawn outside the visible part, so that tabbing on always finds the next one. */
const SPARE_ROWS = 6;

export type TimelineRow =
  | { day: number; dateOnly: boolean }
  | {
      mark: TimelineMark;
      /** Place among the events, from 1. */
      position: number;
    };

export interface TimelineRows {
  rows: TimelineRow[];
  /** Top of every row, and the full height at the end. */
  tops: Float64Array;
  /** Row of each event, newest first. */
  eventRows: number[];
}

/** Newest first, with a heading for every day. `marks` are in time order. */
export function timelineRows(
  marks: TimelineMark[],
  dayKey: (time: number, dateOnly: boolean) => string
): TimelineRows {
  const rows: TimelineRow[] = [];
  const eventRows: number[] = [];
  let day = '';
  for (let index = marks.length - 1; index >= 0; index -= 1) {
    const mark = marks[index];
    const key = dayKey(mark.start, mark.dateOnly);
    if (key !== day) rows.push({ day: mark.start, dateOnly: mark.dateOnly });
    day = key;
    eventRows.push(rows.length);
    rows.push({ mark, position: eventRows.length });
  }
  const tops = new Float64Array(rows.length + 1);
  rows.forEach((row, index) => {
    tops[index + 1] = tops[index] + ('day' in row ? DAY_ROW : EVENT_ROW);
  });
  return { rows, tops, eventRows };
}

/** The rows to draw for a scroll position, as `[first, end)`. */
export function rowsInView({ rows, tops }: TimelineRows, scroll: number, height: number) {
  return [
    Math.max(0, countUpTo(tops, scroll) - 1 - SPARE_ROWS),
    Math.min(rows.length, countUpTo(tops, scroll + height) + SPARE_ROWS),
  ] as const;
}
