import type { QuotaHistoryInput, QuotaHistorySample } from '@/services/api/quotaHistory';
import type { QuotaFileEntry } from './logic';
import type { QuotaCardState } from './providers';
import type { QuotaProviderType } from './providers/types';
import {
  aggregateQuotaValues,
  rawPlanId,
  selectClaudePrimaryWindow,
  selectLongestRecoveryWindow,
  windowsFor,
  type QuotaSummaryWindow,
} from './quotaSummary';
import { timelineSpan } from './quotaTimelineModel';

export const quotaHistoryEnabled = (tab: string, available: boolean) => tab !== 'all' && available;
export const quotaSummaryVisible = (tab: string, available: boolean, chartAvailable: boolean) =>
  !quotaHistoryEnabled(tab, available) || !chartAvailable;
export const quotaHistorySpan = (offset: number, now: number) =>
  timelineSpan('weekly', offset, now);
/** Day boundaries use local calendar arithmetic, including DST transitions. */
export function quotaHistoryDays(start: number, end: number): number[] {
  const days: number[] = [];
  const day = new Date(start);
  day.setHours(0, 0, 0, 0);
  while (day.getTime() < end) {
    if (day.getTime() >= start) days.push(day.getTime());
    day.setDate(day.getDate() + 1);
  }
  return days;
}

const HOUR = 3600000;
const MAX_GAP = 6 * HOUR;
/** A credential silent this long (disabled, removed, or failing to fetch) leaves the total. */
const RETIRE_AFTER = 24 * HOUR;
const REFILL_GRACE = 75 * 60 * 1000;

export function quotaHistoryInputs(
  entry: QuotaFileEntry,
  quota: QuotaCardState
): QuotaHistoryInput[] {
  if (quota.status !== 'success') return [];
  const index = entry.file.authIndex ?? entry.file['auth_index'];
  if (index == null || String(index).trim() === '') return [];
  const all = windowsFor(entry.type, quota);
  const selected =
    entry.type === 'claude'
      ? all.filter((window) => ['seven-day', 'seven-day-fable'].includes(window.id))
      : [selectLongestRecoveryWindow(entry.type, all)];
  const plan = rawPlanId(entry.type, quota as unknown as Record<string, unknown>);
  return selected.flatMap((window) =>
    window?.remainingPercent == null
      ? []
      : [
          {
            auth_index: String(index),
            window_id:
              entry.type === 'opencode-go'
                ? window.id.replace(/^opencode-go-/, '')
                : entry.type === 'opendesign'
                  ? window.id
                  : entry.type === 'zai'
                    ? window.id.includes('week')
                      ? 'weekly'
                      : window.id.replace(/^zai-hour-(\d+)$/, '$1h')
                    : window.id,
            remaining_percent: window.remainingPercent,
            reset_at: window.resetAtMs === null ? null : new Date(window.resetAtMs).toISOString(),
            period_hours: window.periodHours ?? null,
            plan_id: typeof plan === 'string' ? plan : '',
            capacity: window.capacity ?? null,
          },
        ]
  );
}

type Point = [number, number | null];
const toWindow = (
  sample: QuotaHistorySample,
  remaining = sample.remaining_percent
): QuotaSummaryWindow => ({
  id: sample.window_id,
  label: sample.window_id,
  remainingPercent: remaining,
  resetAtMs: sample.reset_at ? Date.parse(sample.reset_at) : null,
  periodHours: sample.period_hours,
  capacity: sample.capacity,
});
const aggregate = (
  provider: QuotaProviderType,
  latest: Map<string, QuotaHistorySample>,
  now: number,
  project?: (sample: QuotaHistorySample) => number,
  capacity = false
): number | null => {
  const samples = [...latest.values()].filter(
    (sample) => project || now - Date.parse(sample.observed_at) <= RETIRE_AFTER
  );
  if (!project && !samples.some((sample) => now - Date.parse(sample.observed_at) <= MAX_GAP))
    return null;

  const groups = new Map<
    string,
    { samples: QuotaHistorySample[]; planId: string; observedAt: number }
  >();
  for (const sample of samples) {
    const observedAt = Date.parse(sample.observed_at);
    const group = groups.get(sample.credential_id) ?? {
      samples: [],
      planId: sample.plan_id,
      observedAt: Number.NEGATIVE_INFINITY,
    };
    group.samples.push(sample);
    if (observedAt >= group.observedAt) {
      group.planId = sample.plan_id;
      group.observedAt = observedAt;
    }
    groups.set(sample.credential_id, group);
  }

  const isExpiredRefill = (sample: QuotaHistorySample): boolean => {
    if (project) return false;
    const reset = sample.reset_at ? Date.parse(sample.reset_at) : NaN;
    const observedAt = Date.parse(sample.observed_at);
    return Number.isFinite(reset) && reset <= now && observedAt < reset && now - observedAt > REFILL_GRACE;
  };

  const records = [...groups.values()].flatMap((group) => {
    const freshSamples = group.samples.filter((sample) => !isExpiredRefill(sample));
    if (freshSamples.length === 0) return [];
    return [
      {
        samples: freshSamples,
        windows: freshSamples.map((sample) => toWindow(sample)),
        planId: group.planId,
      },
    ];
  });
  const claudePrimary =
    provider === 'claude'
      ? selectClaudePrimaryWindow(records.map((record) => record.windows))
      : null;
  const selected = records.flatMap((record) => {
    const window =
      provider === 'claude'
        ? record.windows.find((candidate) => candidate.id === claudePrimary)
        : selectLongestRecoveryWindow(provider, record.windows);
    const sample = window && record.samples.find((candidate) => candidate.window_id === window.id);
    if (!sample || !window) return [];
    const reset = sample.reset_at ? Date.parse(sample.reset_at) : NaN;
    const observedAt = Date.parse(sample.observed_at);
    const refilled = !project && Number.isFinite(reset) && reset <= now && observedAt < reset;
    return [
      {
        windows: [toWindow(sample, project ? project(sample) : refilled ? 100 : undefined)],
        planId: record.planId,
      },
    ];
  });
  const result = aggregateQuotaValues(provider, selected);
  return capacity ? result.capacity : result.remaining;
};

/**
 * Mean drain per hour over the last week, netted across each reset cycle so a stale or
 * fluctuating reading cancels out instead of counting as spend. Readings join the cycle of their
 * reset instant; without one, any increase starts a new cycle.
 */
export function quotaDrainRate(samples: readonly QuotaHistorySample[], now: number): number {
  const ordered = samples
    .filter(
      (sample) =>
        Date.parse(sample.observed_at) >= now - 7 * 24 * HOUR &&
        Date.parse(sample.observed_at) <= now
    )
    .sort((a, b) => Date.parse(a.observed_at) - Date.parse(b.observed_at));
  const cycles: { reset: number; readings: QuotaHistorySample[] }[] = [];
  for (const sample of ordered) {
    const reset = sample.reset_at ? Date.parse(sample.reset_at) : NaN;
    // A reading taken after its own reset belongs to no cycle it can describe.
    if (reset <= Date.parse(sample.observed_at)) continue;
    const open = cycles[cycles.length - 1];
    const cycle = Number.isFinite(reset)
      ? cycles.find((candidate) => Math.abs(candidate.reset - reset) < HOUR)
      : open &&
          Number.isNaN(open.reset) &&
          sample.remaining_percent <= open.readings[open.readings.length - 1].remaining_percent
        ? open
        : undefined;
    if (cycle) cycle.readings.push(sample);
    else cycles.push({ reset, readings: [sample] });
  }
  let spent = 0,
    hours = 0;
  for (const { readings } of cycles) {
    const first = readings[0],
      last = readings[readings.length - 1];
    spent += Math.max(0, first.remaining_percent - last.remaining_percent);
    hours += (Date.parse(last.observed_at) - Date.parse(first.observed_at)) / HOUR;
  }
  if (hours > 0) return Math.min(100, spent / hours);
  const last = ordered[ordered.length - 1];
  if (!last || !last.reset_at || !last.period_hours || last.period_hours <= 0) return 0;
  const elapsed =
    (Date.parse(last.observed_at) - (Date.parse(last.reset_at) - last.period_hours * HOUR)) / HOUR;
  return elapsed > 0 && elapsed <= last.period_hours
    ? Math.min(100, (100 - last.remaining_percent) / elapsed)
    : 0;
}

export function projectQuota(sample: QuotaHistorySample, rate: number, at: number): number {
  let remaining = sample.remaining_percent;
  let cursor = Date.parse(sample.observed_at);
  let reset = sample.reset_at ? Date.parse(sample.reset_at) : NaN;
  const period = (sample.period_hours ?? 0) * HOUR;
  if (!Number.isFinite(reset))
    return Math.max(0, remaining - (rate * Math.max(0, at - cursor)) / HOUR);
  if (period <= 0) {
    if (reset > cursor && reset <= at) {
      remaining = 100;
      cursor = reset;
    }
    return Math.max(0, remaining - (rate * Math.max(0, at - cursor)) / HOUR);
  }
  if (reset <= cursor) reset += (Math.floor((cursor - reset) / period) + 1) * period;
  if (reset <= at) {
    cursor = reset + Math.floor((at - reset) / period) * period;
    remaining = 100;
  }
  return Math.max(0, remaining - (rate * Math.max(0, at - cursor)) / HOUR);
}

export function quotaHistorySeries(
  provider: QuotaProviderType,
  samples: readonly QuotaHistorySample[],
  start: number,
  end: number,
  now: number,
  liveValue?: number | null,
  activeCredentialIds?: readonly string[] | null,
  liveCapacity?: number | null,
  liveWindows: readonly (QuotaHistoryInput & { credential_id: string })[] = []
): { actual: Point[]; projected: Point[]; capacity: Point[] } {
  const ordered = [...samples]
    .filter((sample) => Number.isFinite(Date.parse(sample.observed_at)))
    .sort((a, b) => Date.parse(a.observed_at) - Date.parse(b.observed_at));
  // CPA's hourly collector cannot read every provider's plan; reuse the plan CPAMC last recorded.
  const plans = new Map(
    ordered
      .filter((sample) => sample.plan_id)
      .map((sample) => [sample.credential_id, sample.plan_id])
  );
  const sorted = ordered.map((sample) =>
    sample.plan_id ? sample : { ...sample, plan_id: plans.get(sample.credential_id) ?? '' }
  );
  const latestObserved = sorted.length ? Date.parse(sorted[sorted.length - 1].observed_at) : now;
  now = Math.max(now, latestObserved);
  const latest = new Map<string, QuotaHistorySample>(),
    histories = new Map<string, QuotaHistorySample[]>();
  for (const sample of sorted) {
    const key = `${sample.credential_id}:${sample.window_id}`;
    const list = histories.get(key) ?? [];
    list.push(sample);
    histories.set(key, list);
  }
  let index = 0;
  const actual: Point[] = [];
  const projected: Point[] = [];
  const capacity: Point[] = [];
  const from = Math.ceil(start / HOUR) * HOUR;
  const until = Math.min(end, now);
  for (let at = from; at <= until; at += HOUR) {
    while (index < sorted.length && Date.parse(sorted[index].observed_at) <= at) {
      const sample = sorted[index++];
      latest.set(`${sample.credential_id}:${sample.window_id}`, sample);
    }
    actual.push([at, aggregate(provider, latest, at)]);
    capacity.push([at, aggregate(provider, latest, at, undefined, true)]);
  }
  while (index < sorted.length && Date.parse(sorted[index].observed_at) <= now) {
    const sample = sorted[index++];
    latest.set(`${sample.credential_id}:${sample.window_id}`, sample);
  }
  if (liveValue != null && now >= start && now < end) {
    if (actual.length && actual[actual.length - 1][0] === now)
      actual[actual.length - 1] = [now, liveValue];
    else actual.push([now, liveValue]);
  }
  if (liveCapacity != null && now >= start && now < end) {
    if (capacity.length && capacity[capacity.length - 1][0] === now)
      capacity[capacity.length - 1] = [now, liveCapacity];
    else capacity.push([now, liveCapacity]);
    capacity.push([end, liveCapacity]);
  }
  // Project the credentials behind the live summary; stored readings of disabled or failing
  // credentials would not match it. Without live readings, project the stored ones.
  const activeIds = activeCredentialIds == null ? null : new Set(activeCredentialIds);
  const active = new Map<string, QuotaHistorySample>(
    liveWindows.length
      ? liveWindows.map((input) => [
          `${input.credential_id}:${input.window_id}`,
          { provider, source: 'cpamc', ...input, observed_at: new Date(now).toISOString() },
        ])
      : [...latest].filter(([, sample]) => !activeIds || activeIds.has(sample.credential_id))
  );
  const hasFresh = [...active.values()].some(
    (sample) => now - Date.parse(sample.observed_at) <= MAX_GAP
  );
  const currentAggregate = aggregate(provider, active, now);
  const projectionMatchesLive =
    liveValue == null || currentAggregate == null || Math.abs(currentAggregate - liveValue) < 0.01;
  if (active.size > 0 && hasFresh && projectionMatchesLive && end > now) {
    const rate = new Map(
      [...active].map(([key]) => [key, quotaDrainRate(histories.get(key) ?? [], now)])
    );
    const projectionStart = Math.max(now, start);
    const resets = new Set<number>();
    for (const sample of active.values()) {
      let reset = sample.reset_at ? Date.parse(sample.reset_at) : NaN;
      if (!Number.isFinite(reset)) continue;
      const period = (sample.period_hours ?? 0) * HOUR;
      if (reset <= projectionStart && period >= 1) {
        reset += (Math.floor((projectionStart - reset) / period) + 1) * period;
      }
      for (let count = 0; reset > projectionStart && reset <= end && count < 10_000; count++) {
        resets.add(reset);
        if (period < 1) break;
        reset += period;
      }
    }
    const times = new Set(resets);
    for (let at = projectionStart; at <= end; at += HOUR) times.add(at);
    const valueAt = (at: number) =>
      aggregate(provider, active, at, (sample) =>
        projectQuota(sample, rate.get(`${sample.credential_id}:${sample.window_id}`) ?? 0, at)
      );
    for (const at of [...times].sort((a, b) => a - b)) {
      if (resets.has(at)) projected.push([at, valueAt(at - 1)]);
      projected.push([at, valueAt(at)]);
    }
  }
  if (projected.length && liveValue != null && now >= start && projected[0][0] === now)
    projected[0][1] = liveValue;
  return { actual, projected, capacity };
}

/** Keep the current capacity visible without clipping larger values, on two round ticks. */
export function quotaHistoryAxis(capacity: number | null | undefined, points: readonly Point[]) {
  const peak = Math.max(capacity ?? 0, ...points.map(([, value]) => value ?? 0), 100);
  const max = Math.ceil(peak / 50) * 50;
  return { max, interval: max / 2 };
}

/** Hours of recorded history the header's burn rate summarizes. */
export const BURN_WINDOW_HOURS = 3;

/**
 * Projected refills, each at the index of the point it lands on. Credentials resetting within
 * `within` ms of each other read as one refill at the chart's scale, so their jumps merge into
 * one labeled total.
 */
export function quotaHistoryJumps(
  projected: readonly Point[],
  within: number
): { at: number; delta: number; index: number }[] {
  const jumps: { at: number; delta: number; index: number }[] = [];
  for (let index = 1; index < projected.length; index++) {
    const [at, value] = projected[index];
    const [previousAt, previous] = projected[index - 1];
    if (at !== previousAt || value == null || previous == null || value <= previous) continue;
    const last = jumps[jumps.length - 1];
    if (last && at - last.at < within) {
      last.delta += value - previous;
      last.index = index;
    } else jumps.push({ at, delta: value - previous, index });
  }
  return jumps;
}

/**
 * Header figures read off the charted series: when the projected total first runs dry, the
 * next projected refill and its size, and the mean observed drop per hour over the burn window.
 */
export function quotaHistoryStats(
  series: { actual: readonly Point[]; projected: readonly Point[] },
  now: number,
  within: number
): {
  emptyAt: number | null;
  nextReset: { at: number; delta: number } | null;
  burnPerHour: number | null;
} {
  const emptyAt = series.projected.find(([at, value]) => at > now && value === 0)?.[0] ?? null;
  const [nextReset = null] = quotaHistoryJumps(series.projected, within);
  let spent = 0,
    hours = 0;
  const recent = series.actual.filter(
    ([at, value]) => value !== null && at >= now - BURN_WINDOW_HOURS * HOUR && at <= now
  );
  for (let index = 1; index < recent.length; index++) {
    const [at, value] = recent[index];
    const [previousAt, previous] = recent[index - 1];
    // A refill hides whatever was spent in that interval, so it drops out of the mean.
    if (previous === null || value === null || at - previousAt > MAX_GAP || value > previous)
      continue;
    spent += previous - value;
    hours += (at - previousAt) / HOUR;
  }
  return {
    emptyAt,
    nextReset: nextReset && { at: nextReset.at, delta: nextReset.delta },
    burnPerHour: hours > 0 ? spent / hours : null,
  };
}
