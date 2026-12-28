import { describe, expect, test } from 'bun:test';
import {
  buildCaseMatrix,
  buildModelRanges,
  buildTargetSeries,
  currentPoints,
  describeCase,
  entryTargetIds,
  estimateRunCost,
  modelDisplayName,
  paretoFrontier,
  passRate,
  runnerTokenWarningKey,
  scoreAxisRange,
  scoreChanges,
  setupSpans,
  summarizeModels,
  summarizeSeries,
  type TargetSeries,
} from '@/features/analytics/views/benchmarks/benchmarkModel';
import type { BenchmarkResultsResponse, BenchmarkSet, BenchmarkTargetResult } from '@/types';

const target = {
  id: 'codex/gpt-6.2-sol@high',
  model: 'gpt-6.2-sol',
  providers: ['codex'],
  effort: 'high',
  harness: 'codex' as const,
};

const result = (passed: number, graded: number, cost: number | null): BenchmarkTargetResult => ({
  target,
  planned: graded,
  passed,
  graded,
  invalid: 0,
  cli_versions: [],
  cases: [
    { case: 'a', passed, graded, invalid: 0 },
    ...(graded > 2 ? [{ case: 'b', passed: 0, graded: 1, invalid: 0 }] : []),
  ],
  median_agent_ms: null,
  avg_agent_ms: null,
  avg_cost_usd: cost,
  avg_input_tokens: null,
  avg_cached_tokens: null,
  avg_output_tokens: null,
  avg_reasoning_tokens: null,
  avg_total_tokens: null,
  avg_requests: null,
  samples: { cost: cost === null ? 0 : graded, time: 0, usage: 0 },
  total_cost_usd: (cost ?? 0) * graded,
  total_tokens: 10,
});

const set = (
  id: string,
  started: string,
  state: BenchmarkSet['state'],
  entry: BenchmarkTargetResult
) =>
  ({
    id,
    trigger: 'manual',
    state,
    started_at: started,
    ended_at: started,
    suite_revision: 'r',
    task_count: 2,
    repeats: 1,
    targets: [entry],
  }) satisfies BenchmarkSet;

const NOW = Date.parse('2026-12-26T00:00:00Z');
const data: BenchmarkResultsResponse = {
  sets: [
    set('old', '2026-08-01T00:00:00Z', 'completed', result(1, 1, 9)),
    set('one', '2026-12-10T00:00:00Z', 'completed', result(1, 2, 1)),
    set('two', '2026-12-20T00:00:00Z', 'completed', result(6, 6, 3)),
    set('empty', '2026-12-21T00:00:00Z', 'completed', result(0, 0, null)),
    set('live', '2026-12-25T00:00:00Z', 'running', result(1, 1, 5)),
  ],
  targets: [
    {
      target,
      assessment: {
        status: 'normal',
        baseline: null,
        recent: null,
        change_percent: null,
        p_value: null,
      },
      official: null,
    },
  ],
  drop_percent: 30,
  case_titles: {},
};

describe('benchmark results model', () => {
  test('keeps finished, scored sets in range', () => {
    const [series] = buildTargetSeries(data, '30', NOW);
    expect(series.points.map((point) => point.set.id)).toEqual(['one', 'two', 'live']);
    expect(buildTargetSeries(data, 'all', NOW)[0].points).toHaveLength(4);
  });

  test('plots a running target only after every planned attempt is done', () => {
    const partial = { ...result(1, 1, 1), planned: 2 };
    const partialSet = {
      ...set('partial', '2026-12-25T12:00:00Z', 'running', partial),
      task_count: 2,
    };
    const [series] = buildTargetSeries({ ...data, sets: [partialSet] }, '30', NOW);
    expect(series.points).toEqual([]);
  });

  test('weights each average by the attempts that have the measurement', () => {
    const sparse = { ...result(20, 24, 0), samples: { cost: 1, time: 0, usage: 0 } };
    const single = { ...result(1, 1, 5), samples: { cost: 1, time: 0, usage: 0 } };
    const points = [sparse, single].map((entry) => ({
      set: set('s', '2026-12-10T00:00:00Z', 'completed', entry),
      result: entry,
    }));
    expect(summarizeSeries(points).metrics.cost).toBe(2.5);
  });

  test('pools averages over runs', () => {
    const summary = summarizeSeries(buildTargetSeries(data, '30', NOW)[0].points);
    expect(summary.rate).toBeCloseTo(800 / 9, 9);
    expect(summary.metrics.cost).toBeCloseTo(25 / 9, 6);
    expect(summary.metrics.time).toBeNull();
  });

  test('leaves a gap for a task a set did not run', () => {
    const matrix = buildCaseMatrix(buildTargetSeries(data, '30', NOW)[0].points);
    expect(matrix.rows.map((row) => row.name)).toEqual(['a', 'b']);
    expect(matrix.rows[1].cells[0]).toBeNull();
  });

  test('estimates from the last completed run and reports unknown models', () => {
    expect(estimateRunCost(data, [target.id, 'other'], 10)).toEqual({ cost: 30, unknown: 1 });
    expect(estimateRunCost(data, ['other'], 10)).toBeNull();
    expect(estimateRunCost(null, [], 10)).toBeNull();
    // No runner has listed its tasks yet, which must not read as a free run.
    expect(estimateRunCost(data, [target.id], 0)).toBeNull();
  });

  test('names one target per effort the way CPA does', () => {
    const entry = { model: 'm', harness: 'codex' as const, scheduled: true };
    expect(entryTargetIds({ ...entry, providers: ['kiro', 'claude'], efforts: ['high'] })).toEqual([
      'claude,kiro/m@high',
    ]);
    expect(entryTargetIds({ ...entry, providers: [], efforts: ['medium', 'high'] })).toEqual([
      'm@medium',
      'm@high',
    ]);
  });

  test('merges the efforts of one model into a range around their average', () => {
    const medium = { ...target, id: 'codex/gpt-6.2-sol@medium', effort: 'medium' };
    const both: BenchmarkResultsResponse = {
      ...data,
      sets: data.sets.map((entry) =>
        entry.id === 'two'
          ? { ...entry, targets: [{ ...result(1, 2, 1), target: medium }, ...entry.targets] }
          : entry
      ),
      targets: [...data.targets, { ...data.targets[0], target: medium }],
    };
    const series = buildTargetSeries(both, '30', NOW);
    expect(series.map(({ colorIndex }) => colorIndex)).toEqual([0, 0]);
    const ranges = buildModelRanges(series, passRate);
    expect(ranges).toHaveLength(1);
    expect(ranges[0].points.map(({ set: { id }, middle }) => [id, middle])).toEqual([
      ['one', 50],
      ['two', 75],
      ['live', 100],
    ]);
    expect(ranges[0].points[1].marks.map(({ target: { effort } }) => effort)).toEqual([
      'high',
      'medium',
    ]);
  });

  test('finds points that no cheaper point beats', () => {
    const points = [
      { x: 3, y: 60 },
      { x: 1, y: 50 },
      { x: 2, y: 40 },
      { x: 1, y: 45 },
    ];
    expect(paretoFrontier(points)).toEqual([
      { x: 1, y: 50 },
      { x: 3, y: 60 },
    ]);
  });

  test('chooses a stronger runner-token warning while a run is active', () => {
    expect(runnerTokenWarningKey(false)).toBe('analytics.benchmarks.replace_token_message');
    expect(runnerTokenWarningKey(true)).toBe('analytics.benchmarks.replace_token_message_running');
  });

  test('names models and tasks for display', () => {
    expect(modelDisplayName('claude-opus-5-6')).toBe('Opus 5.6');
    expect(modelDisplayName('gpt-6.2-sol')).toBe('GPT-6.2 Sol');
    expect(modelDisplayName('gemini-4-neon-high')).toBe('Gemini 4 Neon High');
    expect(
      describeCase('instance_future-architect__vuls-6682232b5c8a9d08c0e9f15bd90d41bff3875adc')
    ).toEqual({ owner: 'future-architect', repository: 'vuls', commit: '6682232' });
    expect(describeCase('custom')).toEqual({ owner: '', repository: 'custom', commit: '' });
  });
});

describe('model cards', () => {
  const effort = (
    name: string,
    status: 'normal' | 'drop',
    baseline: [number, number],
    recent: [number, number]
  ): TargetSeries => ({
    target: { id: name, model: 'gpt-6.2-sol', effort: name, harness: 'codex' },
    colorIndex: 0,
    points: [],
    assessment: {
      status,
      baseline: { passed: baseline[0], graded: baseline[1] },
      recent: { passed: recent[0], graded: recent[1] },
      change_percent: null,
      p_value: null,
    },
    official: null,
  });

  test('pools the efforts of a model without letting uneven history look like a change', () => {
    // Each effort scores exactly as before; only the amount of history differs.
    const [steady] = summarizeModels([
      effort('medium', 'normal', [40, 100], [4, 10]),
      effort('xhigh', 'normal', [9, 10], [9, 10]),
    ]);
    expect(steady.current).toEqual({ passed: 13, graded: 20 });
    expect(steady.usual).toBeCloseTo(65);
    expect(steady.change).toBe(0);
    const [low, high] = steady.usualRange!;
    expect(low).toBeCloseTo(47.67, 1);
    expect(high).toBeCloseTo(82.33, 1);
  });

  test('marks a partly finished model as benching only when filtered efforts have work left', () => {
    const medium = effort('medium', 'normal', [5, 10], [5, 10]);
    const high = effort('high', 'normal', [5, 10], [5, 10]);
    const running = {
      ...set('running', '2026-12-26T00:00:00Z', 'running', {
        ...result(5, 5, 1),
        target: high.target,
        planned: 10,
      }),
      targets: [
        {
          ...result(10, 10, 1),
          target: high.target,
          planned: 10,
        },
        {
          ...result(2, 2, 1),
          target: medium.target,
          planned: 10,
        },
      ],
    } satisfies BenchmarkSet;
    const [benching] = summarizeModels([medium, high], [running]);
    expect(benching.benching).toEqual({
      finishedEfforts: 1,
      effortCount: 2,
      finishedTasks: 12,
      totalTasks: 20,
    });

    const complete = {
      ...running,
      targets: running.targets.map((entry) => ({
        ...entry,
        passed: entry.planned,
        graded: entry.planned,
      })),
    };
    expect(summarizeModels([medium, high], [complete])[0].benching).toBeNull();
    expect(summarizeModels([high], [running])[0].benching).toBeNull();
    // An effort from an older run has nothing to finish in this one.
    const xhigh = effort('xhigh', 'normal', [5, 10], [5, 10]);
    expect(summarizeModels([high, xhigh], [running])[0].benching).toBeNull();
    expect(summarizeModels([medium, high, xhigh], [running])[0].benching?.effortCount).toBe(2);

    // A first run has no earlier score, so the card shows the tasks finished so far.
    const first = { ...medium, assessment: { ...medium.assessment, baseline: null, recent: null } };
    expect(summarizeModels([first], [running])[0].current).toEqual({ passed: 2, graded: 2 });
  });

  test('reports the most serious status and which efforts have it', () => {
    const [model] = summarizeModels([
      effort('medium', 'normal', [5, 10], [5, 10]),
      effort('high', 'drop', [8, 10], [2, 10]),
    ]);
    expect(model.status).toBe('drop');
    expect(model.statusEfforts.map(({ target }) => target.effort)).toEqual(['high']);
  });
});

test('compares the first and latest run in range, over the efforts that ran more than once', () => {
  const [series] = buildTargetSeries(data, '30', NOW);
  const added: TargetSeries = {
    ...series,
    target: { ...target, id: 'low', effort: 'low' },
    points: [{ ...series.points[1], result: result(0, 6, 1) }],
  };
  const [change] = scoreChanges([series, added]);
  expect([change.first?.rate, change.latest.rate]).toEqual([50, 100]);
  expect(change.change).toBe(50);
  expect(scoreChanges([added])[0]).toMatchObject({ first: null, change: null });
});

test('score axes skip the range below every score', () => {
  expect(scoreAxisRange([92, 74])).toEqual({ min: 70, interval: 10 });
  expect(scoreAxisRange([92, 29])).toEqual({ min: 20, interval: 20 });
  expect(scoreAxisRange([60, 0])).toEqual({ min: 0, interval: 20 });
  expect(scoreAxisRange([])).toEqual({ min: 0, interval: 20 });
});

test('keeps runs of earlier tasks but compares only the current ones', () => {
  const [older, ...rest] = data.sets;
  const changed = { ...data, sets: [{ ...older, suite_revision: 'older-suite' }, ...rest] };
  const [series] = buildTargetSeries(changed, 'all', NOW);
  expect(series.points.map(({ set }) => set.id)).toContain(older.id);
  expect(currentPoints(series).map(({ set }) => set.id)).not.toContain(older.id);
  expect(scoreChanges([series])[0].first?.dates[0]).not.toBe(older.started_at);
  expect(setupSpans([series]).map(({ set }) => set.id)).toEqual([older.id, 'one']);
  expect(summarizeModels([series])[0].outdated).toBeNull();
  // A model that was removed before the tasks changed keeps its last score, marked as such.
  const removed = { ...series, points: series.points.slice(0, 1) };
  expect(summarizeModels([removed])[0]).toMatchObject({
    outdated: { id: older.id },
    current: { passed: 1, graded: 1 },
  });
});

test('a model card leaves out efforts last run on earlier tasks', () => {
  const [series] = buildTargetSeries(data, '30', NOW);
  const [first] = series.points;
  const score = { passed: 9, graded: 10 };
  const stale: TargetSeries = {
    ...series,
    target: { ...target, id: 'stale', effort: 'low' },
    points: [{ ...first, set: { ...first.set, suite_revision: 'older-suite' } }],
    assessment: { ...series.assessment, status: 'drop', baseline: score, recent: score },
  };
  const fresh: TargetSeries = {
    ...series,
    assessment: { ...series.assessment, status: 'collecting', baseline: null, recent: null },
  };
  const { passed, graded } = currentPoints(fresh).slice(-1)[0].result;
  expect(summarizeModels([stale, fresh])[0]).toMatchObject({
    current: { passed, graded },
    usual: null,
    status: 'collecting',
    outdated: null,
  });
});

test('lists tasks that are no longer run after the current ones', () => {
  const [series] = buildTargetSeries(data, '30', NOW);
  const [first, second] = series.points;
  const old = {
    ...first,
    set: { ...first.set, suite_revision: 'older-suite' },
    result: { ...first.result, cases: [{ case: 'z', passed: 1, graded: 1, invalid: 0 }] },
  };
  const { rows } = buildCaseMatrix([old, second]);
  expect(rows.at(-1)).toMatchObject({ name: 'z', earlier: true });
  expect(rows[0].earlier).toBe(false);
});
