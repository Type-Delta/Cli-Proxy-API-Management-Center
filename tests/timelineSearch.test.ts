import { describe, expect, test } from 'bun:test';
import { coveredEdges, moveInside } from '@/features/analytics/timeline/timelineArea';
import {
  CLOSED_PANEL,
  showsList,
  stepBack,
} from '@/features/analytics/views/timeline/timelinePanel';
import {
  NO_TIMELINE_FILTERS,
  matchesFilters,
  readTimelineFilters,
  writeTimelineFilters,
} from '@/features/analytics/views/timeline/timelineFilters';
import {
  DAY_ROW,
  EVENT_ROW,
  rowsInView,
  timelineRows,
} from '@/features/analytics/views/timeline/timelineRows';
import type { TimelineMark } from '@/types/timeline';

const DAY = 86_400_000;
const marks = (count: number): TimelineMark[] =>
  Array.from({ length: count }, (_, index) => ({
    id: String(index),
    // Three events a day.
    start: Math.floor(index / 3) * DAY + index,
    end: null,
    ongoing: false,
    kind: 'cpa.updated',
    class: 'cpa',
    severity: 'info',
    dateOnly: false,
  }));
const dayKey = (time: number) => String(Math.floor(time / DAY));

describe('uncovered area', () => {
  const host = { left: 200, top: 0, right: 1400, bottom: 800 };
  const band = { start: 200, end: 600 };
  const box = (left: number, top: number, right: number, bottom: number) => ({
    left,
    top,
    right,
    bottom,
  });

  test('a panel over the cards takes its end of the view', () => {
    expect(coveredEdges(host, [box(1020, 84, 1384, 500)], band, false)).toEqual({
      start: 0,
      end: 392,
    });
    expect(coveredEdges(host, [box(216, 84, 500, 500)], band, false)).toEqual({
      start: 312,
      end: 0,
    });
  });

  test('a search field above the cards covers nothing', () => {
    expect(coveredEdges(host, [box(1020, 84, 1384, 130)], band, false)).toEqual({
      start: 0,
      end: 0,
    });
    // Just touching the topmost row is not covering it either.
    expect(coveredEdges(host, [box(1020, 84, 1384, 205)], band, false).end).toBe(0);
  });

  test('on a vertical trunk a bottom panel takes the lower part', () => {
    const phone = { left: 0, top: 220, right: 390, bottom: 720 };
    const width = { start: 0, end: 390 };
    // The field above the canvas is outside of it.
    const panels = [box(12, 60, 378, 106), box(0, 460, 390, 844)];
    expect(coveredEdges(phone, panels, width, true)).toEqual({ start: 0, end: 272 });
    // Pushed up by a keyboard, it hides everything below its top.
    expect(coveredEdges(phone, [box(0, 340, 390, 504)], width, true)).toEqual({
      start: 0,
      end: 392,
    });
  });

  test('gives up when next to nothing stays free', () => {
    expect(coveredEdges(host, [box(280, 84, 1400, 700)], band, false)).toEqual({
      start: 0,
      end: 0,
    });
  });

  test('moves only what is not inside', () => {
    expect(moveInside(100, 200, 0, 800)).toBe(0);
    expect(moveInside(-30, 200, 0, 800)).toBe(30);
    expect(moveInside(700, 200, 0, 800)).toBe(-100);
    // Too long to fit: its start is what counts.
    expect(moveInside(300, 900, 0, 800)).toBe(-300);
  });
});

describe('result rows', () => {
  test('newest first, a heading a day, the same events as the canvas', () => {
    const { rows, tops, eventRows } = timelineRows(marks(6), dayKey);
    expect(rows.map((row) => ('day' in row ? 'day' : row.mark.id))).toEqual([
      ...['day', '5', '4', '3'],
      ...['day', '2', '1', '0'],
    ]);
    expect(eventRows).toEqual([1, 2, 3, 5, 6, 7]);
    expect(rows[5]).toMatchObject({ position: 4 });
    expect(tops[rows.length]).toBe(2 * DAY_ROW + 6 * EVENT_ROW);
  });

  test('draws only what is in view, wherever it is scrolled', () => {
    const list = timelineRows(marks(25_000), dayKey);
    const full = list.tops[list.rows.length];
    for (const scroll of [0, 5_000, full / 2, full - 600]) {
      const [first, end] = rowsInView(list, scroll, 600);
      expect(end - first).toBeLessThan(35);
      expect(list.tops[first]).toBeLessThanOrEqual(scroll);
      expect(list.tops[end]).toBeGreaterThanOrEqual(Math.min(full, scroll + 600));
    }
    expect(rowsInView(timelineRows([], dayKey), 0, 600)).toEqual([0, 0]);
  });
});

describe('search panel', () => {
  const searching = { ...NO_TIMELINE_FILTERS, search: 'price' };

  test('lists events for a search, a filter, a card or on request', () => {
    expect(showsList(CLOSED_PANEL, NO_TIMELINE_FILTERS)).toBe(false);
    expect(showsList(CLOSED_PANEL, searching)).toBe(true);
    expect(showsList(CLOSED_PANEL, { ...NO_TIMELINE_FILTERS, severities: ['critical'] })).toBe(
      true
    );
    expect(showsList({ ...CLOSED_PANEL, all: true }, NO_TIMELINE_FILTERS)).toBe(true);
    // The class chips on the canvas do not bring up a panel.
    expect(showsList(CLOSED_PANEL, { ...NO_TIMELINE_FILTERS, classes: ['cpa'] })).toBe(false);
  });

  test('Escape goes from details to results to the field to nothing', () => {
    const details = stepBack({ ...CLOSED_PANEL, eventId: 'a' }, searching);
    expect(details).toEqual({ panel: CLOSED_PANEL, clear: false });
    const results = stepBack(details.panel, searching);
    expect(results).toEqual({ panel: { ...CLOSED_PANEL, collapsed: true }, clear: false });
    expect(stepBack(results.panel, searching)).toEqual({ panel: CLOSED_PANEL, clear: true });
    expect(stepBack({ ...CLOSED_PANEL, filtersOpen: true }, NO_TIMELINE_FILTERS)).toEqual({
      panel: CLOSED_PANEL,
      clear: false,
    });
  });

  test('canvas and list share one filter, which the URL keeps', () => {
    const filters = { ...searching, classes: ['cpa' as const], severities: ['info' as const] };
    const read = readTimelineFilters(writeTimelineFilters(filters, 'x'));
    expect(read).toEqual(filters);
    const shown = marks(9).filter((mark) => matchesFilters(mark, read));
    expect(timelineRows(shown, dayKey).eventRows).toHaveLength(shown.length);
  });
});
