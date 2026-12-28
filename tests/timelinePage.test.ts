import { describe, expect, mock, spyOn, test } from 'bun:test';
import { createTimelineDates } from '@/features/analytics/timeline/timelineDates';
import { createEventCache, eventWindows } from '@/features/analytics/views/timeline/timelineEvents';
import {
  matchesFilters,
  readTimelineFilters,
  toggleValue,
  writeTimelineFilters,
} from '@/features/analytics/views/timeline/timelineFilters';
import {
  emptyTimelineForm,
  readTimelineForm,
  timelineFormFrom,
  type TimelineForm,
} from '@/features/analytics/views/timeline/timelineForm';
import { normalizeTimelineIndex, timelineApi } from '@/services/api/timeline';
import type { TimelineEvent, TimelineMark } from '@/types/timeline';

const NOW = new Date(2026, 11, 28, 12, 0);
const DAY = 86_400_000;

const event = (change: Partial<TimelineEvent> = {}): TimelineEvent => ({
  id: 'a',
  class: 'other',
  kind: 'other.note',
  start: NOW.getTime(),
  end: null,
  ongoing: false,
  precision: 'exact',
  severity: 'info',
  title: 'Moved',
  details: '',
  origin: 'manual',
  subject: { providers: [], models: [], credentialId: '', credentialLabel: '', runId: '' },
  changes: [],
  links: [],
  stats: {},
  updatedAt: null,
  ...change,
});

describe('timeline form', () => {
  const form = (change: Partial<TimelineForm> = {}): TimelineForm => ({
    ...emptyTimelineForm('other.note', NOW),
    title: 'Moved',
    ...change,
  });
  const errors = (change: Partial<TimelineForm>) => {
    const result = readTimelineForm(form(change), undefined, NOW);
    return 'errors' in result ? result.errors : {};
  };
  const input = (change: Partial<TimelineForm>, edited?: TimelineEvent) => {
    const result = readTimelineForm(form(change), edited, NOW);
    if ('errors' in result) throw new Error(JSON.stringify(result.errors));
    return result.input;
  };

  test('a day without a clock time is stored at midnight UTC', () => {
    expect(input({ date: '2026-12-18', time: '' })).toMatchObject({
      start: Date.UTC(2026, 11, 18),
      precision: 'day',
      end: null,
    });
    expect(input({ date: '2026-12-18', time: '09:30' })).toMatchObject({
      start: new Date(2026, 11, 18, 9, 30).getTime(),
      precision: 'exact',
    });
  });

  test('checks what CPA checks', () => {
    expect(errors({ title: '  ' })).toEqual({ title: 'title_missing' });
    expect(errors({ title: 'x'.repeat(201) })).toEqual({ title: 'title_long' });
    expect(errors({ title: '🎉'.repeat(200) })).toEqual({});
    expect(errors({ details: 'x'.repeat(4001) })).toEqual({ details: 'details_long' });
    expect(errors({ date: '' })).toEqual({ date: 'date_missing' });
    expect(errors({ date: '2027-12-28' })).toEqual({});
    expect(errors({ date: '2027-12-30' })).toEqual({ date: 'date_far' });
    expect(errors({ ending: 'end' })).toEqual({ endDate: 'end_missing' });
    expect(errors({ ending: 'end', endDate: '2026-12-01' })).toEqual({ endDate: 'end_early' });
    expect(errors({ ending: 'end', endDate: '2026-12-28' })).toEqual({});
    for (const linkUrl of ['ftp://example.com', 'example.com', 'javascript:alert(1)'])
      expect(errors({ linkUrl })).toEqual({ linkUrl: 'link_invalid' });
  });

  test('splits names and drops repeats', () => {
    expect(input({ models: ' gpt-6, ,gpt-6, claude ', providers: '' }).subject).toEqual({
      models: ['gpt-6', 'claude'],
      providers: [],
    });
  });

  test('an edit without changes sends back the same event', () => {
    const edited = event({
      start: NOW.getTime() + 12_345,
      end: NOW.getTime() + DAY + 54_321,
      links: [
        { label: 'One', url: 'https://example.com/1' },
        { label: 'Two', url: 'https://example.com/2' },
      ],
    });
    expect(input(timelineFormFrom(edited), edited)).toMatchObject({
      start: edited.start,
      end: edited.end,
      links: edited.links,
      precision: 'exact',
    });
    const day = event({ start: Date.UTC(2026, 11, 1), precision: 'day', ongoing: true });
    expect(input(timelineFormFrom(day), day)).toMatchObject({
      start: day.start,
      ongoing: true,
      precision: 'day',
    });
  });
});

describe('timeline filters', () => {
  test('survive a round trip through the URL and drop unknown values', () => {
    const query = 'q=price&class=market&class=nope&severity=critical&provider=claude&model=a%2Fb';
    const filters = readTimelineFilters(new URLSearchParams(query));
    expect(filters).toEqual({
      search: 'price',
      classes: ['market'],
      severities: ['critical'],
      providers: ['claude'],
      models: ['a/b'],
    });
    const written = writeTimelineFilters(filters, 'x:1');
    expect(written.get('event')).toBe('x:1');
    expect(readTimelineFilters(written)).toEqual(filters);
  });

  test('a chip turns its class off, and the last one off turns all on', () => {
    const all = ['a', 'b', 'c'] as const;
    expect(toggleValue([], 'b', all)).toEqual(['a', 'c']);
    expect(toggleValue(['a', 'c'], 'b', all)).toEqual([]);
    expect(toggleValue(['a'], 'a', all)).toEqual([]);
  });

  test('classes and severities filter together', () => {
    const mark = { class: 'cpa', severity: 'info' } as TimelineMark;
    expect(matchesFilters(mark, { classes: [], severities: [] })).toBe(true);
    expect(matchesFilters(mark, { classes: ['cpa'], severities: ['critical'] })).toBe(false);
  });
});

describe('timeline events', () => {
  test('groups wanted events into windows without dragging in crowds', () => {
    expect(eventWindows([5, 1, 3], 10)).toEqual([[1, 5]]);
    expect(eventWindows([1, 2, 500, 501], 10)).toEqual([
      [1, 2],
      [500, 501],
    ]);
  });

  test('loads each event once per revision', async () => {
    const marks = [0, 1, 2].map((index): TimelineMark => ({
      ...event(),
      id: String(index),
      start: index * DAY,
      dateOnly: false,
    }));
    const list = spyOn(timelineApi, 'list').mockImplementation(async () => ({
      events: marks.map((mark) => event({ id: mark.id, start: mark.start })),
      nextCursor: '',
      total: 3,
      revision: 'r1',
    }));
    try {
      const cache = createEventCache();
      const at = (id: string) => Number(id);
      const [first, second] = await Promise.all([
        cache.load(marks, at, marks, {}, 'r1'),
        cache.load(marks, at, marks, {}, 'r1'),
      ]);
      expect([first, second]).toEqual([true, false]);
      expect(cache.get('2')?.start).toBe(2 * DAY);
      await cache.load(marks, at, marks, {}, 'r1');
      expect(list).toHaveBeenCalledTimes(1);
      await cache.load(marks, at, [marks[0]], {}, 'r2');
      expect(list).toHaveBeenCalledTimes(2);
    } finally {
      mock.restore();
    }
  });
});

describe('timeline dates', () => {
  const dates = createTimelineDates('en');
  test('one day is written once', () => {
    const start = new Date(2025, 11, 18, 9).getTime();
    expect(dates.days(start, start + 3_600_000)).toBe('18 Dec 2025');
    expect(dates.days(start, start + 3 * DAY)).toContain('21 Dec 2025');
  });

  test('a date-only event keeps its day in every time zone', () => {
    expect(dates.moment(Date.UTC(2025, 1, 4), true)).toBe('4 Feb 2025');
    expect(dates.dayKey(Date.UTC(2025, 1, 4), true)).toBe('2025-02-04');
    expect(dates.days(Date.UTC(2025, 1, 4), Date.UTC(2025, 1, 6), true)).toContain('6 Feb 2025');
  });

  test('an exact event at midnight UTC keeps its clock time', () => {
    const midnight = Date.UTC(2025, 1, 4);
    expect(dates.moment(midnight)).toContain(dates.clock(midnight));
    const index = normalizeTimelineIndex({
      kinds: [{ kind: 'provider.outage' }],
      marks: {
        id: ['exact', 'day'],
        start_ms: [midnight, midnight],
        end_ms: [0, 0],
        kind: [0, 0],
        severity: [0, 0],
        date_only: [false, true],
      },
      providers: ['claude'],
      models: ['a/b'],
    });
    expect(index.marks.map((mark) => mark.dateOnly)).toEqual([false, true]);
    expect(index).toMatchObject({ providers: ['claude'], models: ['a/b'] });
  });

  test('a stretch is named in one unit and a duration in two', () => {
    const minute = 60_000;
    expect(dates.roughly(42 * minute)).toBe('42 minutes');
    expect(dates.roughly(23 * DAY)).toBe('23 days');
    expect(dates.roughly(DAY)).toBe('24 hours');
    expect(dates.duration(110 * minute)).toBe('1 hr 50 min');
    expect(dates.duration(120 * minute)).toBe('2 hr');
    expect(dates.duration(50_000)).toBe('50 sec');
    expect(dates.duration(60 * minute - 100)).toBe('1 hr');
    expect(dates.duration(DAY + 2 * 60 * minute)).toBe('1 day 2 hr');
    expect(dates.duration(0)).toBe('0 sec');
  });
});
