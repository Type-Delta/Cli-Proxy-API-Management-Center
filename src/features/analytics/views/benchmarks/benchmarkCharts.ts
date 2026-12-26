import type { EChartsCoreOption } from 'echarts/core';
import type { TFunction } from 'i18next';
import {
  formatCompactTokens,
  formatCost,
  formatSplitDuration,
} from '../../components/analyticsFormatting';
import type { AnalyticsPalette } from '../../components/chartTheme';
import { tooltipPanel, type TooltipRow } from '../analysis/analysisModel';
import {
  buildModelRanges,
  EFFORT_ORDER,
  metricValue,
  modelDisplayName,
  modelKey,
  paretoFrontier,
  passRate,
  scoreAxisRange,
  spreadApart,
  summarizeSeries,
  targetName,
  type EffortMark,
  type ModelRange,
  type TargetMetric,
  type TargetSeries,
} from './benchmarkModel';

export const seriesColor = (palette: AnalyticsPalette | null, index: number) =>
  palette?.categorical[index] ?? palette?.categoricalOther ?? '#888';

export function formatMetric(metric: TargetMetric, value: number | null, locale?: string): string {
  if (value === null) return '—';
  if (metric === 'cost') return formatCost(value, locale);
  if (metric === 'time') return formatSplitDuration(value, locale);
  return formatCompactTokens(Math.round(value), locale).text;
}

export const formatRate = (value: number | null) =>
  value === null ? '—' : `${Math.round(value)}%`;

const dateLabel = (value: string | number, locale?: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(value));

type ChartContext = {
  t: TFunction;
  locale?: string;
  palette: AnalyticsPalette | null;
};

type AxisExtent = { min: number; max: number };
const axisPadding = (min: number, max: number) => Math.max((max - min) * 0.08, 43_200_000);

// A plain value axis spaces its labels evenly; the time axis also labels each month start, which
// collides with a nearby week label.
const dateAxis = (locale?: string) => ({
  type: 'value',
  // Room for the marks at both ends.
  min: ({ min, max }: AxisExtent) => min - axisPadding(min, max),
  max: ({ min, max }: AxisExtent) => max + axisPadding(min, max),
  minInterval: 86_400_000,
  splitNumber: 5,
  axisLabel: {
    hideOverlap: true,
    showMinLabel: false,
    showMaxLabel: false,
    formatter: (value: number) =>
      new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(value),
  },
  splitLine: { show: false },
});

/** Percent axis up to 100 that leaves out the empty range below the lowest score. */
const scoreAxis = (scores: number[]) => {
  const { min, interval } = scoreAxisRange(scores);
  return { type: 'value', min, max: 100, interval, axisLabel: { formatter: '{value}%' } };
};

type PointParam = { data?: { tooltip?: string } };
const pointTooltip = {
  trigger: 'item',
  appendToBody: true,
  formatter: (param: PointParam) => param.data?.tooltip ?? '',
};

type RangeParams = { dataIndex: number; coordSys: { width: number } };
type RangeApi = {
  value: (dimension: number) => number;
  coord: (point: [number, number]) => [number, number];
};

const DOT = 4.5;
/** Paint order: joining lines lie under every model, then each model has its own block of layers. */
const JOIN_LAYER = 0;
const LAYER = { range: 1, backdrop: 2, meter: 3, dot: 4 };
const modelLayer = (index: number, layer: number) => index * 10 + layer;

/** Square size and meter width; smaller where runs sit close together, as on a phone. */
const meterSize = (runSpacing: number) => {
  const square = runSpacing < 60 ? 3 : 4;
  return { square, width: (square + 1) * EFFORT_ORDER.length - 1 };
};

/** An effort level as five equal squares in a row, filled from the left. */
const effortMeter = (
  left: number,
  y: number,
  effort: string,
  square: number,
  index: number,
  color: string,
  backdrop?: string
) => {
  const top = y - square / 2;
  const box = (x: number, width: number, margin: number) => ({
    x: x - margin,
    y: top - margin,
    width: width + margin * 2,
    height: square + margin * 2,
  });
  return [
    // Keeps the lines behind the meter from showing between its squares.
    {
      type: 'rect',
      z2: modelLayer(index, LAYER.backdrop),
      shape: box(left, (square + 1) * EFFORT_ORDER.length - 1, 1),
      style: { fill: backdrop ?? 'transparent' },
    },
    ...EFFORT_ORDER.map((_, step) => ({
      type: 'rect',
      z2: modelLayer(index, LAYER.meter),
      shape: { ...box(left + step * (square + 1), square, 0), r: 0.5 },
      style: { fill: color, opacity: step <= EFFORT_ORDER.indexOf(effort) ? 1 : 0.25 },
    })),
  ];
};

/** The same meter as in the charts, for a tooltip row. */
const effortMarker = (effort: string, color: string) =>
  `<span style="display:inline-flex;gap:1px;flex:none">${EFFORT_ORDER.map(
    (_, step) =>
      `<span style="width:5px;height:5px;border-radius:0.5px;background:${color};opacity:${step <= EFFORT_ORDER.indexOf(effort) ? 1 : 0.3}"></span>`
  ).join('')}</span>`;

/** The range line and its position dots as one outline, so a translucent fill has no darker overlaps. */
const rangeOutline = (x: number, ys: number[]) => {
  const r = 3;
  // Every part runs clockwise: overlaps of opposite directions would cut holes.
  return [
    `M${x - 1} ${Math.min(...ys)}H${x + 1}V${Math.max(...ys)}H${x - 1}Z`,
    ...ys.map((y) => `M${x - r} ${y}A${r} ${r} 0 0 1 ${x + r} ${y}A${r} ${r} 0 0 1 ${x - r} ${y}Z`),
  ].join('');
};

/**
 * One custom series per model. Each run is a vertical range with a meter beside it per effort
 * and a dot at the average; the line joins the dots. A run with one effort is just its meter. Drawn
 * by hand because a candlestick has four fixed values, while a run has as many as it has efforts.
 */
function rangeSeries(
  ranges: ModelRange[],
  format: (value: number) => string,
  details: (mark: EffortMark) => TooltipRow[],
  { t, locale, palette }: ChartContext,
  /** Named under the tooltip title when the values don't explain themselves. */
  unit?: string
) {
  const runs = Math.max(1, ...ranges.map(({ points }) => points.length));
  return ranges.map((range, index) => {
    const color = seriesColor(palette, range.colorIndex);
    const name = modelDisplayName(range.target.model);
    return {
      id: range.key,
      name,
      type: 'custom',
      z: 3,
      encode: { x: 0, y: [1, 2, 3] },
      renderItem: (params: RangeParams, api: RangeApi) => {
        const spacing = params.coordSys.width / runs;
        const { square, width } = meterSize(spacing);
        const single = range.points[params.dataIndex].marks.length === 1;
        // Keeps models that ran together side by side, as far as the space between runs allows.
        const dodge = Math.min(width + DOT * 2 + 6, spacing / ranges.length);
        // The meters sit right of the line, so the line moves left to keep the mark centered.
        const offset = (index - (ranges.length - 1) / 2) * dodge - (single ? 0 : (width + 2.5) / 2);
        const place = (time: number, value: number): [number, number] => {
          const [x, y] = api.coord([time, value]);
          return [x + offset, y];
        };
        const point = range.points[params.dataIndex];
        const time = api.value(0);
        const [x, middle] = place(time, point.middle);
        const meters = spreadApart(
          point.marks.map(({ value, target }) => ({
            y: place(time, value)[1],
            effort: target.effort,
          })),
          square + 2
        );
        const previous = range.points[params.dataIndex - 1];
        const stroke = { stroke: color, fill: 'none', lineWidth: 2 };
        const top = meters[0].y;
        const bottom = meters[meters.length - 1].y;
        const left = single ? x - width / 2 : x + DOT + 2.5;
        return {
          type: 'group',
          children: [
            ...(previous
              ? [
                  {
                    type: 'line',
                    z2: JOIN_LAYER,
                    silent: true,
                    shape: (() => {
                      const [x1, y1] = place(Date.parse(previous.set.started_at), previous.middle);
                      return { x1, y1, x2: x, y2: middle };
                    })(),
                    style: { ...stroke, opacity: 0.75 },
                  },
                ]
              : []),
            ...(!single
              ? [
                  {
                    // The dots mark the height each meter belongs to.
                    type: 'path',
                    z2: modelLayer(index, LAYER.range),
                    shape: {
                      pathData: rangeOutline(
                        x,
                        meters.map(({ y }) => y)
                      ),
                    },
                    style: { fill: color, opacity: 0.4 },
                  },
                ]
              : []),
            ...meters.flatMap(({ y, effort }) =>
              effortMeter(left, y, effort, square, index, color, palette?.card)
            ),
            ...(!single
              ? [
                  {
                    type: 'circle',
                    z2: modelLayer(index, LAYER.dot),
                    shape: { cx: x, cy: middle, r: DOT },
                    style: { fill: color, stroke: palette?.card, lineWidth: 1.5 },
                  },
                ]
              : []),
            // A thin range is hard to point at, so the whole mark reacts to the pointer.
            {
              type: 'rect',
              shape: {
                x: Math.min(x - DOT, left) - 2,
                y: top - 8,
                width: left + width - Math.min(x - DOT, left) + 4,
                height: bottom - top + 16,
              },
              style: { fill: 'transparent' },
            },
          ],
        };
      },
      data: range.points.map(({ set, middle, marks }) => {
        const values = marks.map(({ value }) => value);
        return {
          value: [Date.parse(set.started_at), middle, Math.min(...values), Math.max(...values)],
          tooltip: tooltipPanel(`${name} · ${dateLabel(set.started_at, locale)}`, [
            ...(unit ? [{ name: unit, text: '' }] : []),
            ...marks.flatMap((mark) => [
              {
                name: mark.target.effort,
                text: format(mark.value),
                marker: effortMarker(mark.target.effort, color),
              },
              ...details(mark).map((row) => ({ ...row, nested: true })),
            ]),
            ...(marks.length > 1
              ? [{ name: t('analytics.benchmarks.average'), text: format(middle) }]
              : []),
            {
              name: t('analytics.benchmarks.cli'),
              text:
                [...new Set(marks.flatMap(({ result }) => result.cli_versions))].join(', ') || '—',
              detail: true,
            },
          ]),
        };
      }),
    };
  });
}

/** Own scores as ranges over the tested efforts; matching public daily scores as dashed lines. */
export function scoreHistoryOption(
  series: TargetSeries[],
  showPublic: boolean,
  context: ChartContext
): EChartsCoreOption {
  const { t, locale, palette } = context;
  return {
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    tooltip: pointTooltip,
    xAxis: dateAxis(locale),
    yAxis: scoreAxis(
      series.flatMap(({ points, publicScores }) => [
        ...points.map(({ result }) => passRate(result) ?? 0),
        ...(showPublic ? publicScores : []).flatMap(({ daily }) =>
          daily ? [daily.pass_rate * 100] : []
        ),
      ])
    ),
    series: [
      ...rangeSeries(
        buildModelRanges(series, passRate),
        formatRate,
        ({ result }) => [
          { name: t('analytics.benchmarks.passed'), text: `${result.passed} / ${result.graded}` },
          ...(['cost', 'time'] as const).map((metric) => ({
            name: t(`analytics.benchmarks.metric_${metric}`),
            text: formatMetric(metric, metricValue(result, metric), locale),
          })),
        ],
        context
      ),
      ...(showPublic ? series : []).flatMap((entry) => {
        if (entry.publicScores.length === 0) return [];
        const color = seriesColor(palette, entry.colorIndex);
        return [
          {
            id: `${entry.target.id}:public`,
            name: `${targetName(entry.target)} (${t('analytics.benchmarks.official')})`,
            type: 'line',
            symbol: 'emptyCircle',
            symbolSize: 6,
            lineStyle: { color, width: 1.5, type: 'dashed', opacity: 0.7 },
            itemStyle: { color, opacity: 0.8 },
            data: entry.publicScores.flatMap((score) =>
              score.daily
                ? [
                    {
                      value: [Date.parse(score.date), score.daily.pass_rate * 100],
                      tooltip: tooltipPanel(dateLabel(`${score.date}T00:00`, locale), [
                        {
                          name: `${score.label} · ${t('analytics.benchmarks.official')}`,
                          text: formatRate(score.daily.pass_rate * 100),
                          color,
                        },
                        {
                          name: t('analytics.benchmarks.passed'),
                          text: `${score.daily.passed} / ${score.daily.graded}`,
                          detail: true,
                        },
                      ]),
                    },
                  ]
                : []
            ),
          },
        ];
      }),
    ],
  };
}

/** Score against cost, time or tokens. Efforts of one model are joined by a line. */
export function tradeoffOption(
  series: TargetSeries[],
  metric: TargetMetric,
  logScale: boolean,
  showPareto: boolean,
  { t, locale, palette }: ChartContext
): EChartsCoreOption {
  const points = series.flatMap((entry) => {
    const summary = summarizeSeries(entry.points);
    const x = summary.metrics[metric];
    // A logarithmic axis has no zero.
    if (x === null || (logScale && x <= 0) || summary.rate === null) return [];
    return [{ entry, summary, x, y: summary.rate }];
  });
  const byModel = new Map<string, typeof points>();
  for (const point of points) {
    const key = modelKey(point.entry.target);
    byModel.set(key, [...(byModel.get(key) ?? []), point]);
  }
  return {
    grid: { left: 8, right: 32, top: 24, bottom: 28, containLabel: true },
    tooltip: pointTooltip,
    xAxis: {
      type: logScale ? 'log' : 'value',
      name: t(`analytics.benchmarks.metric_${metric}`),
      nameLocation: 'middle',
      nameGap: 32,
      splitLine: { show: false },
      axisLabel: {
        hideOverlap: true,
        formatter: (value: number) => formatMetric(metric, value, locale),
      },
      // Room for the labels beside the outer points.
      ...(logScale && points.length > 0
        ? {
            min: Math.min(...points.map(({ x }) => x)) / 2.2,
            max: Math.max(...points.map(({ x }) => x)) * 2.6,
          }
        : { min: 0, max: ({ max }: AxisExtent) => max * 1.5 }),
    },
    yAxis: scoreAxis(points.map(({ y }) => y)),
    series: [
      ...[...byModel.values()].map((group, index) => ({
        type: 'line',
        symbol: 'circle',
        symbolSize: 12,
        lineStyle: { color: seriesColor(palette, group[0].entry.colorIndex), width: 2 },
        // A layer per model, and labels on alternate sides, keep close models apart.
        z: 3 + index,
        labelLayout: { hideOverlap: true, moveOverlap: 'shiftY' },
        data: [...group]
          .sort((a, b) => a.x - b.x)
          .map(({ entry, summary, x, y }) => {
            const color = seriesColor(palette, entry.colorIndex);
            return {
              value: [x, y],
              itemStyle: { color },
              label: {
                show: true,
                position: index % 2 === 0 ? 'right' : 'left',
                color: palette?.textPrimary,
                textBorderColor: palette?.card,
                textBorderWidth: 3,
                fontSize: 12,
                formatter: `${modelDisplayName(entry.target.model)} ${entry.target.effort}`,
              },
              tooltip: tooltipPanel(targetName(entry.target), [
                { name: t('analytics.benchmarks.score'), text: formatRate(y), color },
                {
                  name: t('analytics.benchmarks.passed'),
                  text: `${summary.passed} / ${summary.graded}`,
                  detail: true,
                },
                {
                  name: t(`analytics.benchmarks.metric_${metric}`),
                  text: formatMetric(metric, x, locale),
                },
              ]),
            };
          }),
      })),
      ...(showPareto
        ? [
            {
              type: 'line',
              silent: true,
              symbol: 'none',
              lineStyle: { color: palette?.textTertiary, width: 1.5, type: 'dashed' },
              data: paretoFrontier(points).map(({ x, y }) => [x, y]),
            },
          ]
        : []),
    ],
  };
}

/** One metric per run over time, so a change in how a model works is visible even at a flat score. */
export function metricHistoryOption(
  series: TargetSeries[],
  metric: TargetMetric,
  context: ChartContext
): EChartsCoreOption {
  const { t, locale } = context;
  return {
    grid: { left: 8, right: 16, top: 16, bottom: 8, containLabel: true },
    tooltip: pointTooltip,
    xAxis: dateAxis(locale),
    yAxis: {
      type: 'value',
      min: 0,
      splitNumber: 4,
      axisLabel: { formatter: (value: number) => formatMetric(metric, value, locale) },
    },
    series: rangeSeries(
      buildModelRanges(series, (result) => metricValue(result, metric)),
      (value) => formatMetric(metric, value, locale),
      () => [],
      context,
      t(`analytics.benchmarks.metric_${metric}`)
    ),
  };
}
