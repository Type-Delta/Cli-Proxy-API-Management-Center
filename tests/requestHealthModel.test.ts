import { describe, expect, test } from 'bun:test';
import {
  errorClassInfo,
  formatErrorClass,
  normalizeErrorClass,
} from '@/features/analytics/errorClass';
import { errorBreakdown } from '@/features/analytics/views/analysis/errorBreakdownModel';
import { eventErrorMessage } from '@/features/analytics/views/events/eventDiagnostics';
import type { AnalyticsEvent, DimensionRow } from '@/types';
import { healthSuccessRate } from '@/features/analytics/healthRate';
import {
  requestHealthGrain,
  requestHealthOption,
  requestHealthShare,
  requestHealthStack,
} from '@/features/analytics/views/analysis/requestHealthModel';

describe('failure classes', () => {
  test('formats canonical and legacy values with category', () => {
    expect(formatErrorClass('provider.overloaded')).toBe('Provider · Overloaded');
    expect(formatErrorClass('provider.service_denied')).toBe('Provider · Service Denied');
    expect(formatErrorClass('client.policy_denied')).toBe('Client · Policy Denied');
    expect(normalizeErrorClass('rate_limited')).toBe('provider.overloaded');
    expect(errorClassInfo('cached.overloaded')?.explanation).toContain('did not contact');
    expect(errorClassInfo('provider.service_denied')?.explanation).toContain('denied service');
    expect(errorClassInfo('client.policy_denied')?.explanation).toContain('local key or endpoint');
    expect(errorClassInfo('cached.service_denied')?.explanation).toContain('denied service');
    expect(errorClassInfo('cached.timeout')?.explanation).toContain('timed out');
    expect(errorClassInfo('cached.unavailable')?.explanation).toContain('server error');
    expect(errorClassInfo('cached.model_unavailable')?.explanation).toContain('unavailable');
  });
});

describe('error breakdown', () => {
  test('ranks failures, groups them by category and leaves successes out of the error count', () => {
    const rows = [
      { value: 'success', upstream_attempts: 90 },
      { value: 'client.invalid_request', upstream_attempts: 2 },
      { value: 'provider.timeout', upstream_attempts: 1 },
      { value: 'provider.overloaded', upstream_attempts: 7 },
    ] as DimensionRow[];
    expect(errorBreakdown(rows)).toEqual({
      errors: 10,
      attempts: 100,
      classes: [
        { value: 'provider.overloaded', count: 7 },
        { value: 'client.invalid_request', count: 2 },
        { value: 'provider.timeout', count: 1 },
      ],
      categories: [
        { category: 'provider', count: 8 },
        { category: 'client', count: 2 },
      ],
    });
  });

  test('reads the message from the error shapes providers and CPA use', () => {
    const message = (upstream_error_body: string | null, proxy_error: string | null = null) =>
      eventErrorMessage({ upstream_error_body, proxy_error } as AnalyticsEvent);
    expect(message('{"error":{"type":"x","message":"Too\\n many"}}')).toBe('Too many');
    expect(message('{"error":"plain"}')).toBe('plain');
    expect(message('{"message":"top"}')).toBe('top');
    expect(message('{"detail":"why"}')).toBe('why');
    expect(message('{"error":{"mess')).toBe('{"error":{"mess');
    expect(message('{"code":5}')).toBe('{"code":5}');
    expect(message(null, 'unexpected EOF')).toBe('unexpected EOF');
    expect(message(null)).toBe('');
  });
});

describe('health rate', () => {
  test('uses health_failed and excludes ineligible failures', () => {
    expect(healthSuccessRate(9, 10, 2)).toBeCloseTo(9 / 11);
    expect(healthSuccessRate(5, 3, 0)).toBe(1);
    expect(healthSuccessRate(0, 0, 0)).toBeNull();
  });
});

describe('request health chart model', () => {
  const at = (hour: number, minute = 0) =>
    new Date(Date.UTC(2026, 0, 1, hour, minute)).toISOString();
  const bucket = (
    hour: number,
    succeeded: number,
    failures: Record<string, number>,
    attempts?: number
  ) => ({
    start: at(hour),
    attempts: attempts ?? succeeded + Object.values(failures).reduce((a, b) => a + b, 0),
    succeeded,
    failures,
  });
  const series = (overrides = {}) => ({
    model: null,
    attempts: 0,
    health_failed: 0,
    buckets: [
      bucket(0, 0, {}),
      bucket(1, 6, { 'provider.overloaded': 3, 'provider.timeout': 1, 'cpa.network': 5 }),
      bucket(2, 0, { 'client.invalid_request': 10 }),
    ],
    forecast: [
      {
        start: at(3),
        failure_rate: 0.31,
        low: 0.2,
        high: 0.4,
        by_class: { 'provider.overloaded': 0.11, 'provider.quota_exhausted': 0.2 },
      },
    ],
    forecast_status: 'ok' as const,
    ...overrides,
  });
  const option = (stack: ReturnType<typeof requestHealthStack>, hidden: string[] = []) =>
    requestHealthOption({
      stack,
      hidden: new Set(hidden),
      colorOf: (value) => value,
      bandColor: 'black',
      now: null,
      labels: {
        now: 'Now',
        rate: 'Rate',
        attempts: 'Attempts',
        estimate: 'Estimate',
        range: 'Range',
        partial: 'Partial',
      },
      classLabel: (value) => `<${value}>`,
      formatTick: String,
      formatTime: String,
      formatRate: (value) => `${Math.round(value * 100)}%`,
      formatCount: String,
    }) as unknown as {
      series: Array<{ name: string; stack?: string; data: unknown[] }>;
      tooltip: { formatter: (params: unknown) => string };
    };

  test('stacks provider classes on one denominator; idle is a gap and client errors are zero', () => {
    const stack = requestHealthStack(series(), 'hour', Date.parse(at(2, 30)));
    expect(stack.points.map((point) => point.total)).toEqual([null, 0.4, 0]);
    expect(stack.points[1]?.rates?.['provider.overloaded']).toBeCloseTo(0.3);
    expect(stack.points.map((point) => point.partial)).toEqual([false, false, true]);
  });

  test('includes classes that only the forecast expects, so the stack matches its range', () => {
    const stack = requestHealthStack(series(), 'hour', null);
    expect(stack.classes).toEqual([
      'provider.overloaded',
      'provider.quota_exhausted',
      'provider.timeout',
    ]);
    const html = option(stack).tooltip.formatter([{ axisValue: Date.parse(at(3)) }]);
    expect(html).toContain('31%');
    expect(html).toContain('20%–40%');
    expect(html).toContain('&#60;provider.overloaded&#62;');
  });

  test('shares cover the whole range and leave out client and CPA failures', () => {
    expect(requestHealthShare(series(), 'provider.overloaded')).toEqual({
      count: 3,
      ofFailures: 0.75,
      ofRequests: 0.3,
    });
    expect(requestHealthShare(series({ buckets: [] }), 'provider.timeout')).toEqual({
      count: 0,
      ofFailures: 0,
      ofRequests: 0,
    });
    const serviceDeniedSeries = series({
      buckets: [bucket(1, 8, { 'provider.service_denied': 2 })],
      forecast: [],
    });
    const stack = requestHealthStack(serviceDeniedSeries, 'hour', null);
    expect(stack.classes).toEqual(['provider.service_denied']);
    expect(stack.points[0]?.total).toBeCloseTo(0.2);
    expect(requestHealthShare(serviceDeniedSeries, 'provider.service_denied')).toEqual({
      count: 2,
      ofFailures: 1,
      ofRequests: 0.2,
    });
  });

  test('draws no outline for a class while it stays at zero', () => {
    const buckets = [0, 0, 1, 0, 0].map((failed, hour) =>
      bucket(hour, 1, { 'provider.overloaded': failed })
    );
    const area = option(
      requestHealthStack(series({ buckets, forecast: [] }), 'hour', null)
    ).series.find((item) => item.name === 'provider.overloaded');
    const values = (area?.data as Array<{ value: [number, number | null] }>).map(
      (item) => item.value[1]
    );
    expect(values).toEqual([null, 0, 0.5, 0, null]);
  });

  test('drops forecast hours that overlap observed buckets', () => {
    const forecast = [1, 2, 3].map((hour) => ({
      start: at(hour),
      failure_rate: 0.1,
      low: 0,
      high: 0.2,
      by_class: {},
    }));
    const stack = requestHealthStack(series({ forecast }), 'hour', null);
    expect(stack.forecast.map((point) => point.time)).toEqual([Date.parse(at(3))]);
  });

  test('hiding a class removes its areas and the range of the full total', () => {
    const names = option(requestHealthStack(series(), 'hour', null), [
      'provider.timeout',
    ]).series.map((item) => item.name);
    expect(names).not.toContain('provider.timeout');
    expect(names).not.toContain('band');
    expect(names).toContain('provider.overloaded:forecast');
  });

  test('marks an hour with idle neighbours so it stays visible', () => {
    const stack = requestHealthStack(
      series({
        buckets: [bucket(0, 0, {}), bucket(1, 1, { 'provider.overloaded': 1 }), bucket(2, 0, {})],
        forecast: [],
      }),
      'hour',
      null
    );
    const area = option(stack).series.find((item) => item.name === 'provider.overloaded');
    expect(area?.data[1]).toMatchObject({ symbol: 'circle' });
  });

  test('uses hourly grain through eight days and daily afterward', () => {
    expect(requestHealthGrain('2026-01-01T00:00:00Z', '2026-01-09T00:00:00Z')).toBe('hour');
    expect(requestHealthGrain('2026-01-01T00:00:00Z', '2026-01-09T00:00:01Z')).toBe('day');
  });
});
