import type {
  BenchmarkAssessment,
  BenchmarkModelEntry,
  BenchmarkPublicScore,
  BenchmarkResultsResponse,
  BenchmarkSet,
  BenchmarkTarget,
  BenchmarkTargetResult,
} from '@/types';

export const passRate = (score: { passed: number; graded: number }): number | null =>
  score.graded > 0 ? (score.passed / score.graded) * 100 : null;

/** "claude-opus-5-6" -> "Opus 5.6"; anything unfamiliar keeps its model ID. */
export function modelDisplayName(model: string): string {
  const words = model.replace(/^claude-/, '').split('-');
  const merged: string[] = [];
  for (const word of words) {
    const previous = merged[merged.length - 1];
    if (/^\d{1,2}$/.test(word) && previous && /^[\d.]+$/.test(previous)) {
      merged[merged.length - 1] = `${previous}.${word}`;
    } else merged.push(word);
  }
  return merged
    .map((word) => (word === 'gpt' || word === 'glm' ? word.toUpperCase() : word))
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ')
    .replace(/^(GPT|GLM) /, '$1-');
}

export const targetName = (target: BenchmarkTarget) =>
  `${modelDisplayName(target.model)} · ${target.effort}${target.providers?.length ? ` · ${target.providers.join(', ')}` : ''}`;

export const RESULT_RANGES = ['30', '90', 'all'] as const;
export type ResultRange = (typeof RESULT_RANGES)[number];

export type TargetPoint = {
  set: BenchmarkSet;
  result: BenchmarkTargetResult;
};

export type TargetSeries = {
  target: BenchmarkTarget;
  /** Palette slot, shared by every effort of one model; stable while filters change. */
  colorIndex: number;
  points: TargetPoint[];
  assessment: BenchmarkResultsResponse['targets'][number]['assessment'];
  publicScores: BenchmarkPublicScore[];
};

export const modelKey = ({ providers, model }: BenchmarkTarget) =>
  `${providers?.join(',') ?? ''}/${model}`;

/** Target IDs an entry stands for, one per effort, as CPA builds them. */
export const entryTargetIds = ({ model, providers, efforts }: BenchmarkModelEntry): string[] =>
  efforts.map(
    (effort) =>
      `${providers.length > 0 ? `${[...providers].sort().join(',')}/` : ''}${model}@${effort}`
  );

/** Finished sets grouped per target, oldest first, inside the selected range. */
export function buildTargetSeries(
  data: BenchmarkResultsResponse,
  range: ResultRange,
  now: number
): TargetSeries[] {
  const start = range === 'all' ? -Infinity : now - Number(range) * 86_400_000;
  const models = [...new Set(data.targets.map(({ target }) => modelKey(target)))];
  return data.targets.map(({ target, assessment, public_label: label }) => ({
    target,
    colorIndex: models.indexOf(modelKey(target)),
    assessment,
    points: data.sets.flatMap((set) => {
      if (set.state === 'running' || Date.parse(set.started_at) < start) return [];
      const result = set.targets.find((entry) => entry.target.id === target.id);
      return result && result.graded > 0 ? [{ set, result }] : [];
    }),
    publicScores: label
      ? data.public_scores.filter(
          (score) => score.label === label && Date.parse(score.date) >= start
        )
      : [],
  }));
}

export type TargetMetric = 'cost' | 'time' | 'output' | 'tokens';

const METRIC_FIELDS = {
  cost: { value: 'avg_cost_usd', samples: 'cost' },
  time: { value: 'avg_agent_ms', samples: 'time' },
  output: { value: 'avg_output_tokens', samples: 'usage' },
  tokens: { value: 'avg_total_tokens', samples: 'usage' },
} as const satisfies Record<
  TargetMetric,
  { value: keyof BenchmarkTargetResult; samples: keyof BenchmarkTargetResult['samples'] }
>;

export const metricValue = (result: BenchmarkTargetResult, metric: TargetMetric): number | null =>
  result[METRIC_FIELDS[metric].value];

/** Every effort level, lowest first. */
export const EFFORT_ORDER = ['low', 'medium', 'high', 'xhigh', 'max'];

export type EffortMark = { target: BenchmarkTarget; result: BenchmarkTargetResult; value: number };

export type ModelRange = {
  key: string;
  target: BenchmarkTarget;
  colorIndex: number;
  /** One entry per run: a mark for each effort and the average the line passes through. */
  points: Array<{ set: BenchmarkSet; middle: number; marks: EffortMark[] }>;
};

/** Sorts items top to bottom and moves them just enough to be `gap` apart, around the same center. */
export function spreadApart<T extends { y: number }>(items: T[], gap: number): T[] {
  const sorted = [...items].sort((a, b) => a.y - b.y);
  const placed: number[] = [];
  for (const { y } of sorted)
    placed.push(Math.max(y, (placed[placed.length - 1] ?? -Infinity) + gap));
  const shift =
    sorted.reduce((sum, { y }, index) => sum + placed[index] - y, 0) / (sorted.length || 1);
  return sorted.map((item, index) => ({ ...item, y: placed[index] - shift }));
}

/** Merges the efforts of each model, so one run reads as one mark with a range. */
export function buildModelRanges(
  series: TargetSeries[],
  valueOf: (result: BenchmarkTargetResult) => number | null
): ModelRange[] {
  const ranges = new Map<string, ModelRange>();
  for (const { target, colorIndex, points } of series) {
    const key = modelKey(target);
    const range = ranges.get(key) ?? { key, target, colorIndex, points: [] };
    ranges.set(key, range);
    for (const { set, result } of points) {
      const value = valueOf(result);
      if (value === null) continue;
      const existing = range.points.find((point) => point.set.id === set.id);
      if (existing) existing.marks.push({ target, result, value });
      else range.points.push({ set, middle: 0, marks: [{ target, result, value }] });
    }
  }
  for (const { points } of ranges.values()) {
    points.sort((a, b) => Date.parse(a.set.started_at) - Date.parse(b.set.started_at));
    for (const point of points) {
      point.marks.sort(
        (a, b) => EFFORT_ORDER.indexOf(b.target.effort) - EFFORT_ORDER.indexOf(a.target.effort)
      );
      point.middle = point.marks.reduce((sum, mark) => sum + mark.value, 0) / point.marks.length;
    }
  }
  return [...ranges.values()];
}

export type TargetSummary = {
  passed: number;
  graded: number;
  invalid: number;
  rate: number | null;
  metrics: Record<TargetMetric, number | null>;
};

/** Pools a series; averages are weighted by the attempts behind them. */
export function summarizeSeries(points: TargetPoint[]): TargetSummary {
  const summary: TargetSummary = {
    passed: 0,
    graded: 0,
    invalid: 0,
    rate: null,
    metrics: { cost: null, time: null, output: null, tokens: null },
  };
  for (const { result } of points) {
    summary.passed += result.passed;
    summary.graded += result.graded;
    summary.invalid += result.invalid;
  }
  summary.rate = passRate(summary);
  for (const metric of Object.keys(METRIC_FIELDS) as TargetMetric[]) {
    let sum = 0;
    let weight = 0;
    for (const { result } of points) {
      const value = metricValue(result, metric);
      if (value === null) continue;
      const samples = result.samples[METRIC_FIELDS[metric].samples];
      sum += value * samples;
      weight += samples;
    }
    summary.metrics[metric] = weight > 0 ? sum / weight : null;
  }
  return summary;
}

/** Where a score axis ending at 100 starts, with a little room under the lowest score. */
export function scoreAxisRange(scores: number[]): { min: number; interval: number } {
  const lowest = scores.length > 0 ? Math.min(...scores) - 3 : 0;
  const interval = lowest >= 50 ? 10 : 20;
  return { min: Math.max(0, Math.floor(lowest / interval) * interval), interval };
}

/** Points no other point beats on both lower cost and higher score, cheapest first. */
export function paretoFrontier<T extends { x: number; y: number }>(points: T[]): T[] {
  const frontier: T[] = [];
  for (const point of [...points].sort((a, b) => a.x - b.x || b.y - a.y)) {
    const best = frontier[frontier.length - 1];
    if (!best || point.y > best.y) frontier.push(point);
  }
  return frontier;
}

/** "instance_ansible__ansible-1b70260d…" -> { owner: "ansible", repository: "ansible", commit: "1b70260" }. */
export function describeCase(name: string): { owner: string; repository: string; commit: string } {
  const match = /^instance_([^_]+(?:_[^_]+)*?)__(.+?)-([0-9a-f]{7})[0-9a-f]{33}/.exec(name);
  return match
    ? { owner: match[1], repository: match[2], commit: match[3] }
    : { owner: '', repository: name, commit: '' };
}

export type CaseMatrix = {
  sets: BenchmarkSet[];
  rows: Array<{
    name: string;
    cells: Array<{ passed: number; graded: number; invalid: number } | null>;
  }>;
};

/** One row per task and one column per set, newest sets last and capped to stay readable. */
export function buildCaseMatrix(points: TargetPoint[], limit = 12): CaseMatrix {
  const recent = points.slice(-limit);
  const names: string[] = [];
  for (const { result } of recent) {
    for (const entry of result.cases) if (!names.includes(entry.case)) names.push(entry.case);
  }
  return {
    sets: recent.map(({ set }) => set),
    rows: names.map((name) => ({
      name,
      cells: recent.map(({ result }) => result.cases.find((entry) => entry.case === name) ?? null),
    })),
  };
}

const STATUS_ORDER = ['drop', 'watch', 'normal', 'collecting'] as const;

export type ModelSummary = {
  key: string;
  target: BenchmarkTarget;
  colorIndex: number;
  /** Pooled score of the last two runs, or of the latest run until a comparison is possible. */
  current: { passed: number; graded: number };
  /** Pass rate the current attempts would have at each effort's earlier rate. */
  usual: number | null;
  /** Where the current score would land nine times in ten if nothing had changed. */
  usualRange: [number, number] | null;
  changePercent: number | null;
  official: { rate: number; efforts: string[] } | null;
  /** Most serious status of any effort, and the efforts that have it. */
  status: BenchmarkAssessment['status'];
  statusEfforts: TargetSeries[];
  effortCount: number;
};

/** One summary per model over all its efforts, in their original order. */
export function summarizeModels(series: TargetSeries[]): ModelSummary[] {
  return [...new Set(series.map(({ target }) => modelKey(target)))].map((key) => {
    const efforts = series.filter(({ target }) => modelKey(target) === key);
    const current = { passed: 0, graded: 0 };
    // Efforts differ in difficulty and history, so each is compared with its own earlier rate.
    let expected = 0;
    let variance = 0;
    const compared = efforts.flatMap(({ assessment: { baseline, recent } }) => {
      const rate = baseline && passRate(baseline);
      return baseline && recent && recent.graded > 0 && rate !== null
        ? [{ recent, rate, history: baseline.graded }]
        : [];
    });
    for (const { recent, rate, history } of compared) {
      current.passed += recent.passed;
      current.graded += recent.graded;
      expected += rate * recent.graded;
      // Chance affects both the current tries and the history they are compared with.
      variance += recent.graded ** 2 * rate * (100 - rate) * (1 / recent.graded + 1 / history);
    }
    if (compared.length === 0) {
      for (const { points } of efforts) {
        const latest = points[points.length - 1]?.result;
        current.passed += latest?.passed ?? 0;
        current.graded += latest?.graded ?? 0;
      }
    }
    const usual = compared.length > 0 ? expected / current.graded : null;
    // 1.645 puts 5% below the range, the same limit CPA uses to flag a fall.
    const margin = (1.645 * Math.sqrt(variance)) / current.graded;
    const now = passRate(current);
    const official = efforts.flatMap(({ target, publicScores }) => {
      const rate = publicScores[publicScores.length - 1]?.monthly?.pass_rate;
      return rate === undefined ? [] : [{ effort: target.effort, rate: rate * 100 }];
    });
    const status =
      STATUS_ORDER.find((level) => efforts.some(({ assessment }) => assessment.status === level)) ??
      'collecting';
    return {
      key,
      target: efforts[0].target,
      colorIndex: efforts[0].colorIndex,
      current,
      usual,
      usualRange:
        usual === null ? null : [Math.max(0, usual - margin), Math.min(100, usual + margin)],
      changePercent: usual && now !== null ? (now / usual - 1) * 100 : null,
      official:
        official.length > 0
          ? {
              rate: official.reduce((sum, { rate }) => sum + rate, 0) / official.length,
              efforts: official.map(({ effort }) => effort),
            }
          : null,
      status,
      statusEfforts: efforts.filter(({ assessment }) => assessment.status === status),
      effortCount: efforts.length,
    };
  });
}

export type ScoreChange = {
  key: string;
  target: BenchmarkTarget;
  colorIndex: number;
  /** Null until some effort has two runs. */
  first: ScoreMoment | null;
  latest: ScoreMoment;
  changePercent: number | null;
};
/** Average rate over a model's efforts, with the first and last run dates it covers. */
type ScoreMoment = { rate: number; dates: [string, string] };

/**
 * Each model's first and latest score in the given series. Both sides average the same efforts, so
 * an effort added later cannot look like a change.
 */
export function scoreChanges(series: TargetSeries[]): ScoreChange[] {
  return [...new Set(series.map(({ target }) => modelKey(target)))].flatMap((key) => {
    const efforts = series.filter(
      ({ target, points }) => modelKey(target) === key && points.length > 0
    );
    if (efforts.length === 0) return [];
    const repeated = efforts.filter(({ points }) => points.length > 1);
    const compared = repeated.length > 0 ? repeated : efforts;
    const moment = (pick: 'first' | 'latest'): ScoreMoment => {
      const points = compared.map(({ points }) => points[pick === 'first' ? 0 : points.length - 1]);
      const dates = points.map(({ set }) => set.started_at).sort();
      return {
        rate: points.reduce((sum, { result }) => sum + (passRate(result) ?? 0), 0) / points.length,
        dates: [dates[0], dates[dates.length - 1]],
      };
    };
    const first = repeated.length > 0 ? moment('first') : null;
    const latest = moment('latest');
    return [
      {
        key,
        target: efforts[0].target,
        colorIndex: efforts[0].colorIndex,
        first,
        latest,
        changePercent: first && first.rate > 0 ? (latest.rate / first.rate - 1) * 100 : null,
      },
    ];
  });
}

/**
 * Rough cost of one run, from what a scored task cost in each target's last completed run,
 * repeated tries included; null when nothing is known.
 */
export function estimateRunCost(
  data: BenchmarkResultsResponse | null,
  targetIds: string[],
  attemptsPerTarget: number
): { cost: number; unknown: number } | null {
  let cost = 0;
  let unknown = 0;
  for (const id of targetIds) {
    const latest = [...(data?.sets ?? [])]
      .reverse()
      .filter(({ state }) => state === 'completed')
      .flatMap((set) => set.targets)
      .find((entry) => entry.target.id === id && entry.avg_cost_usd !== null);
    if (latest) cost += (latest.total_cost_usd / latest.graded) * attemptsPerTarget;
    else unknown += 1;
  }
  return unknown === targetIds.length ? null : { cost, unknown };
}
