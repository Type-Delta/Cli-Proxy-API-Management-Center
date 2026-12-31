import { describe, expect, test } from 'bun:test';
import type { TFunction } from 'i18next';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { formatDateTimeRange } from '@/features/analytics/components/analyticsFormatting';
import { ChartMarkerDetails } from '@/features/analytics/timeline/ChartMarkerLayer';
import { chartMarkers, timelineEventHref } from '@/features/analytics/timeline/chartMarkers';
import { changeLines } from '@/features/analytics/timeline/eventText';
import type { TimelineEvent } from '@/types/timeline';

function event(start: number, overrides: Partial<TimelineEvent> = {}): TimelineEvent {
  return {
    id: String(start),
    class: 'cpa',
    kind: 'cpa.restarted',
    start,
    end: null,
    ongoing: false,
    precision: 'exact',
    severity: 'info',
    title: '',
    details: '',
    origin: 'automatic',
    subject: { providers: [], models: [], credentialId: '', credentialLabel: '', runId: '' },
    changes: [],
    links: [],
    stats: {},
    updatedAt: null,
    ...overrides,
  };
}

const time = { type: 'time', start: 100, end: 200 } as const;

describe('chart event markers', () => {
  test('places time events at their instant and merges neighbors with a critical primary', () => {
    const critical = event(128, { severity: 'critical' });
    const { clusters } = chartMarkers([event(175), critical, event(125)], time, 20, 220);
    expect(clusters.map(({ x, events }) => [x, events.length])).toEqual([
      [73, 2],
      [170, 1],
    ]);
    expect(clusters[0].primary).toBe(critical);
  });

  test('puts events inside their category bucket on padded and unpadded axes', () => {
    const events = [event(115), event(165), event(185), event(215)];
    const categories = { type: 'category', starts: [100, 160, 180], end: 210 } as const;
    const padded = chartMarkers(events, { ...categories, centers: [50, 150, 250] }, 0, 300);
    const unpadded = chartMarkers(events, { ...categories, centers: [0, 150, 300] }, 0, 300);
    expect(padded.clusters.map(({ x }) => x)).toEqual([25, 125, 200 + 100 / 6]);
    expect(unpadded.clusters.map(({ x }) => x)).toEqual([18.75, 112.5, 237.5]);
  });

  test('clips bands and excludes both off-window points and ranges with no overlap', () => {
    const leftHanging = event(80, { end: 130 });
    const rightHanging = event(180, { end: 300 });
    const ongoing = event(150, { ongoing: true });
    const { bands, clusters } = chartMarkers(
      [event(40, { end: 100 }), event(77), rightHanging, ongoing, leftHanging, event(215)],
      time,
      20,
      220
    );
    expect(bands).toEqual([
      { left: 20, right: 80, event: leftHanging },
      { left: 120, right: 220, event: ongoing },
      { left: 180, right: 220, event: rightHanging },
    ]);
    expect(clusters.map(({ x }) => x)).toEqual([20, 120, 180]);
  });

  test('maps events between evenly spaced runs by their real times', () => {
    const projection = {
      type: 'ordered',
      times: [100, 500, 900],
      centers: [100, 200, 300],
      start: 100,
      end: 900,
    } as const;
    const { clusters } = chartMarkers(
      [event(50), event(300), event(700), event(950)],
      projection,
      0,
      400
    );
    expect(clusters.map(({ x }) => x)).toEqual([150, 250]);
  });

  test('keeps one benchmark run marker at the category center', () => {
    const { clusters } = chartMarkers(
      [event(100)],
      { type: 'ordered', times: [100], centers: [120], start: 100, end: 100 },
      0,
      240
    );
    expect(clusters.map(({ x }) => x)).toEqual([120]);
  });

  test('clips ongoing category bands to the visible window', () => {
    const ongoing = event(30, { ongoing: true });
    const result = chartMarkers(
      [ongoing],
      { type: 'category', starts: [100], centers: [100], end: 210 },
      0,
      200
    );
    expect(result.bands).toEqual([{ left: 0, right: 200, event: ongoing }]);
  });

  test('caps the handle count at twelve and retains every visible event', () => {
    const events = Array.from({ length: 50 }, (_, i) => event(100 + i * 2));
    for (const width of [250, 1400]) {
      const groups = chartMarkers(events, time, 0, width).clusters;
      expect(groups.length).toBeLessThanOrEqual(12);
      expect(groups.flatMap((group) => group.events)).toEqual(events);
      expect(groups.slice(1).every(({ x }, i) => x - groups[i].x >= 16)).toBe(true);
    }
  });

  test('escapes tooltip text and encodes event IDs inside the hash route', () => {
    const id = '"&next=/elsewhere';
    const markup = renderToStaticMarkup(
      createElement(ChartMarkerDetails, {
        events: [{ id, title: '<img src=x onerror=alert(1)>', time: '<time>&', color: 'red' }],
        more: 'and <b>4</b> more',
      })
    );
    expect(markup).not.toContain('<img');
    expect(markup).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(markup).toContain('&lt;time&gt;&amp;');
    expect(markup).toContain('and &lt;b&gt;4&lt;/b&gt; more');
    expect(timelineEventHref(id)).toBe('#/analytics/timeline?event=%22%26next%3D%2Felsewhere');
  });

  test('names each change in one line and leaves long revisions out', () => {
    const t = ((key: string, options: { defaultValue: string }) =>
      key.endsWith('.task_count') ? 'Tasks' : options.defaultValue) as unknown as TFunction;
    const change = (field: string, before = '', after = '') => ({ field, before, after });
    expect(
      changeLines(t, [
        change('task_count', '10', '20'),
        change('target', '', 'sol@high'),
        change('target', 'terra@low'),
        change('server.port'),
        change('suite_revision', 'a'.repeat(41), 'b'),
      ])
    ).toEqual([
      'Tasks: 10 → 20',
      'target: + sol@high',
      'target: − terra@low',
      'server.port',
      'suite revision',
    ]);
  });

  test('writes a shared day once and keeps date-only events on their UTC day', () => {
    const at = Date.UTC(2026, 11, 28, 5);
    const range = formatDateTimeRange(at, at + 4 * 3_600_000, 'en', 'UTC');
    expect(range.match(/Dec/g)).toHaveLength(1);
    const day = Date.UTC(2026, 11, 28);
    expect(formatDateTimeRange(day, day, 'en', 'America/New_York', true)).toBe('Dec 28, 2026');
  });
});
