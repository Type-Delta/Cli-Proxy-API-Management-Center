import type { EChartsCoreOption } from 'echarts/core';
import type { TFunction } from 'i18next';
import type { BenchmarkResourceSample, BenchmarkSet, BenchmarkStatus } from '@/types';
import {
  formatCompactTokens,
  formatCost,
  formatSplitDuration,
} from '../../components/analyticsFormatting';
import {
  axisTooltipFormatter,
  snapAxisPointer,
  type AnalyticsPalette,
} from '../../components/chartTheme';
import { chartZoomOption } from '../../components/chartZoom';
import type { ChartEventAxis } from '../../timeline/chartMarkers';
import { tooltipPanel, type TooltipRow } from '../analysis/analysisModel';
import {
  buildModelRanges,
  currentPoints,
  EFFORT_ORDER,
  metricValue,
  modelDisplayName,
  modelKey,
  paretoFrontier,
  passRate,
  scoreAxisRange,
  setupKey,
  setupSpans,
  spreadApart,
  suiteName,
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
  value === null ? '—' : String(Math.round(value));

const dateLabel = (value: string | number, locale?: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(value));

type ChartContext = {
  t: TFunction;
  locale?: string;
  palette: AnalyticsPalette | null;
  /** Phone width: points carry their effort inside, so labels need no room beside them. */
  compact?: boolean;
  /** Model under a hovered or keyboard-focused card; every other model fades. */
  highlightedModel?: string | null;
};

const DIM_OPACITY = 0.2;
const modelOpacity = (target: TargetSeries['target'], highlightedModel?: string | null) =>
  !highlightedModel || modelKey(target) === highlightedModel ? 1 : DIM_OPACITY;

const axisPadding = (min: number, max: number) => Math.max((max - min) * 0.08, 43_200_000);

/** The time the date axis covers for these series; both are 0 without a run. */
export function dateRange(series: TargetSeries[]) {
  const starts = series.flatMap(({ points }) =>
    points.map(({ set }) => Date.parse(set.started_at))
  );
  if (starts.length === 0) return { start: 0, end: 0 };
  const min = Math.min(...starts);
  const max = Math.max(...starts);
  const padding = axisPadding(min, max);
  return { start: Math.floor(min - padding), end: Math.ceil(max + padding) };
}

const DAY_MS = 86_400_000;
const calendarDay = (time: number) => {
  const date = new Date(time);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
};

/** Above the plot: the setup names, then the handles of timeline events. */
export const SETUP_NAME_ROOM = 16;
export const EVENT_ROOM = 24;
export const HISTORY_CHART_TOP = 24;

/** Keeps the overlay inside the plot, below the event/setup band when one exists. */
export const historyOverlayTop = (hasEvents: boolean) =>
  (hasEvents ? SETUP_NAME_ROOM + EVENT_ROOM : HISTORY_CHART_TOP) + 4;
/** Makes room above the plot for the handles of timeline events. */
export const withEventRoom = (option: EChartsCoreOption): EChartsCoreOption => ({
  ...option,
  grid: { ...(option.grid as object), top: SETUP_NAME_ROOM + EVENT_ROOM },
});

export type BenchmarkHistoryAxis = {
  /** Set IDs in run order. Each one is a category, so skipped days take no space. */
  categories: string[];
  /** Real timestamps matching the categories. */
  times: number[];
  labels: string[];
  indexOf: (set: BenchmarkSet) => number;
  markerAxis: Extract<ChartEventAxis, { type: 'ordered' }>;
};

/** Evenly spaced run positions with the real dates kept for labels, tooltips and events. */
export function benchmarkRunAxis(series: TargetSeries[], locale?: string): BenchmarkHistoryAxis {
  const sets = new Map<string, BenchmarkSet>();
  for (const { points } of series) {
    for (const { set } of points) {
      if (Number.isFinite(Date.parse(set.started_at))) sets.set(set.id, set);
    }
  }
  const ordered = [...sets.values()].sort(
    (a, b) => Date.parse(a.started_at) - Date.parse(b.started_at) || a.id.localeCompare(b.id)
  );
  const categories = ordered.map(({ id }) => id);
  const times = ordered.map(({ started_at }) => Date.parse(started_at));
  const indexBySet = new Map(categories.map((id, index) => [id, index]));
  const years = new Set(times.map((time) => new Date(time).getFullYear()));
  const format = new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    ...(years.size > 1 ? { year: 'numeric' as const } : {}),
  });
  const labels = times.map((time) => format.format(time));
  return {
    categories,
    times,
    labels,
    indexOf: (set) => indexBySet.get(set.id) ?? -1,
    markerAxis: {
      type: 'ordered',
      categories: categories.map((_, index) => ({ value: index + 1, time: times[index] })),
    },
  };
}

/** Left category index for every gap that skipped at least one calendar day. */
export function benchmarkAxisBreaks(axis: BenchmarkHistoryAxis): number[] {
  return axis.times.flatMap((time, index) => {
    if (index === 0) return [];
    const days = calendarDay(time) - calendarDay(axis.times[index - 1]);
    return days > 1 ? [index - 1] : [];
  });
}

const historyAxis = (axis: BenchmarkHistoryAxis) => ({
  // A value axis keeps panning continuous. A category axis rounds dataZoom bounds to category
  // indices, which makes every drag and wheel step snap.
  type: 'value',
  min: 0,
  max: axis.categories.length + 1,
  interval: 1,
  axisLabel: {
    hideOverlap: true,
    showMinLabel: false,
    showMaxLabel: false,
    formatter: (value: number) => {
      const index = Math.round(value) - 1;
      return Number.isInteger(value) && index >= 0 && index < axis.labels.length
        ? axis.labels[index]
        : '';
    },
  },
  splitLine: { show: false },
});

/** Replaces each collapsed-day span with a zigzag drawn in the x-axis line style. */
const historyAxisBreaks = (
  axis: BenchmarkHistoryAxis,
  { palette }: ChartContext
): Array<Record<string, unknown>> => {
  const breaks = benchmarkAxisBreaks(axis);
  if (breaks.length === 0) return [];
  // Match the ECharts axis line: theme border colour and one-pixel stroke.
  const breakColor = palette?.border ?? '#888';
  const maskColor = palette?.card ?? 'transparent';
  return [
    {
      id: 'axis-breaks',
      type: 'custom',
      silent: true,
      z: 20,
      clip: false,
      encode: { x: 0, y: [] },
      renderItem: ({ dataIndex, coordSys }: RangeParams, api: RangeApi) => {
        const boundary = breaks[dataIndex];
        const left = api.coord([boundary + 1, 0])[0];
        const right = api.coord([boundary + 2, 0])[0];
        if (!Number.isFinite(left) || !Number.isFinite(right)) return null;
        const x = (left + right) / 2;
        if (x < coordSys.x - 4 || x > coordSys.x + coordSys.width + 4) return null;
        const half = Math.max(3, Math.min(15, Math.abs(right - left) * 0.27));
        const amplitude = Math.max(2.5, Math.min(6.5, half * 0.42));
        const y = coordSys.y + coordSys.height;
        const width = half * 2;
        const start = x - half;
        const points = [
          [start, y],
          [start + width * 0.25, y - amplitude],
          [start + width * 0.5, y + amplitude],
          [start + width * 0.75, y - amplitude],
          [x + half, y],
        ];
        return {
          type: 'group',
          children: [
            {
              type: 'line',
              silent: true,
              shape: { x1: start, y1: y, x2: x + half, y2: y },
              style: { stroke: maskColor, lineWidth: 2.5, lineCap: 'butt' },
            },
            {
              type: 'polyline',
              silent: true,
              shape: { points },
              style: {
                stroke: breakColor,
                lineWidth: 1,
                fill: 'none',
                lineCap: 'round',
                lineJoin: 'round',
              },
            },
          ],
        };
      },
      data: breaks.map((boundary) => ({ value: [boundary + 1] })),
    },
  ];
};

/** Phone width: the plot fills the card, with the vertical axis labels on its grid lines. */
export function edgeToEdge(
  option: EChartsCoreOption,
  palette: AnalyticsPalette | null
): EChartsCoreOption {
  const { grid, xAxis, yAxis } = option as Record<
    'grid' | 'xAxis' | 'yAxis',
    Record<string, unknown>
  >;
  return {
    ...option,
    grid: { ...grid, left: 1, right: 1, top: 22 },
    xAxis: {
      ...xAxis,
      ...(xAxis.type === 'time' ? { splitNumber: 2 } : {}),
      // On a time axis, labels at both ends replace ones that the card would cut off.
      axisLabel: {
        ...(xAxis.axisLabel as object | undefined),
        ...(xAxis.type === 'time' ? { showMinLabel: true, showMaxLabel: true } : {}),
        alignMinLabel: 'left',
        alignMaxLabel: 'right',
      },
    },
    yAxis: {
      ...yAxis,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        ...(yAxis.axisLabel as object | undefined),
        inside: true,
        margin: 0,
        padding: [0, 0, 3, 0],
        verticalAlign: 'bottom',
        textBorderColor: palette?.card,
        textBorderWidth: 3,
      },
    },
  };
}

/** Score axis up to 100 that leaves out the empty range below the lowest score. */
const scoreAxis = (scores: number[]) => {
  const { min, interval } = scoreAxisRange(scores);
  return { type: 'value', min, max: 100, interval };
};

type PointParam = { data?: { tooltip?: string } };
const pointTooltip = {
  trigger: 'item',
  appendToBody: true,
  formatter: (param: PointParam) => param.data?.tooltip ?? '',
};

type PlotArea = { x: number; y: number; width: number; height: number };
type RangeParams = { dataIndex: number; coordSys: PlotArea };
type RangeApi = {
  value: (dimension: number) => number;
  coord: (point: [string | number, number]) => [number, number];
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
  backdrop?: string,
  strength = 1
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
      style: { fill: backdrop ?? 'transparent', opacity: strength === 1 ? 1 : 0 },
    },
    ...EFFORT_ORDER.map((_, step) => ({
      type: 'rect',
      z2: modelLayer(index, LAYER.meter),
      shape: { ...box(left + step * (square + 1), square, 0), r: 0.5 },
      style: {
        fill: color,
        opacity: (step <= EFFORT_ORDER.indexOf(effort) ? 1 : 0.25) * strength,
      },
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
  { t, locale, palette, highlightedModel }: ChartContext,
  history: BenchmarkHistoryAxis,
  /** Named under the tooltip title when the values don't explain themselves. */
  unit?: string
) {
  /** Where one model's mark sits in a run. Models share the room up to the neighboring runs. */
  const slot = (index: number, dataIndex: number, plotWidth: number, api: RangeApi) => {
    const point = ranges[index].points[dataIndex];
    const run = history.indexOf(point.set);
    const at = (runIndex: number) => api.coord([runIndex + 1, 0])[0];
    const room = Math.min(
      plotWidth,
      ...[run - 1, run + 1].flatMap((neighbor) =>
        neighbor < 0 || neighbor >= history.categories.length
          ? []
          : [Math.abs(at(neighbor) - at(run))]
      )
    );
    const { square, width } = meterSize(room);
    const mark = width + DOT * 2 + 2.5;
    const models = ranges.flatMap(({ points }, other) =>
      points.some((entry) => history.indexOf(entry.set) === run) ? [other] : []
    );
    const dodge = Math.min(
      mark + 3.5,
      Math.max(0, room - mark - 4) / Math.max(1, models.length - 1)
    );
    const single = point.marks.length === 1;
    // The meters sit right of the line, so the line moves left to keep the mark centered.
    const x =
      at(run) +
      (models.indexOf(index) - (models.length - 1) / 2) * dodge -
      (single ? 0 : (width + 2.5) / 2);
    return { x, square, width, single };
  };
  return ranges.map((range, index) => {
    const color = seriesColor(palette, range.colorIndex);
    const name = modelDisplayName(range.target.model);
    const strength = modelOpacity(range.target, highlightedModel);
    const emphasized = Boolean(highlightedModel && strength === 1);
    return {
      id: range.key,
      name,
      type: 'custom',
      clip: true,
      z: emphasized ? 10 : 3,
      encode: { x: 0, y: [1, 2, 3] },
      renderItem: (params: RangeParams, api: RangeApi) => {
        const point = range.points[params.dataIndex];
        const { x, square, width, single } = slot(
          index,
          params.dataIndex,
          params.coordSys.width,
          api
        );
        const position = history.indexOf(point.set) + 1;
        const height = (value: number) => api.coord([position, value])[1];
        const middle = height(point.middle);
        const meters = spreadApart(
          point.marks.map(({ value, target }) => ({
            y: height(value),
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
            // A line across a change of tasks would read as a change of the model.
            ...(previous && setupKey(previous.set) === setupKey(point.set)
              ? [
                  {
                    type: 'line',
                    z2: JOIN_LAYER,
                    silent: true,
                    shape: {
                      x1: slot(index, params.dataIndex - 1, params.coordSys.width, api).x,
                      y1: height(previous.middle),
                      x2: x,
                      y2: middle,
                    },
                    style: { ...stroke, opacity: 0.75 * strength },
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
                    style: { fill: color, opacity: 0.4 * strength },
                  },
                ]
              : []),
            ...meters.flatMap(({ y, effort }) =>
              effortMeter(left, y, effort, square, index, color, palette?.card, strength)
            ),
            ...(!single
              ? [
                  {
                    type: 'circle',
                    z2: modelLayer(index, LAYER.dot),
                    shape: { cx: x, cy: middle, r: DOT },
                    style: {
                      fill: color,
                      stroke: palette?.card,
                      lineWidth: 1.5,
                      opacity: strength,
                    },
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
          value: [history.indexOf(set) + 1, middle, Math.min(...values), Math.max(...values)],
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

const OFFICIAL_LABEL_FONT = 11;

/** A phone has no room for names, so there the color and the tooltip say which model it is. */
const officialLabel = ({ target, official }: TargetSeries, compact = false) =>
  [
    ...(compact ? [] : [modelDisplayName(target.model), target.effort]),
    formatRate((official?.pass_rate ?? 0) * 100),
  ].join(' ');

/**
 * A dashed line across the chart for every target with a published score, with its label at one
 * end inside the plot. It spans the whole chart because most were published before the first run here; the
 * tooltip has the date.
 * Drawn by hand: ECharts shows no tooltip of its own for a mark line, and lines a point apart
 * need their labels moved apart.
 */
function officialLines(
  series: TargetSeries[],
  { t, locale, palette, compact, highlightedModel }: ChartContext,
  /** The end with the fewest points. */
  side: 'left' | 'right'
): Array<Record<string, unknown>> {
  const lines = series.flatMap((entry) =>
    entry.official
      ? [{ entry, official: entry.official, rate: entry.official.pass_rate * 100 }]
      : []
  );
  if (lines.length === 0) return [];
  // A phone has its axis labels inside the plot, so these start after them.
  const inset = compact && side === 'left' ? 28 : 6;
  const labelWidth = Math.ceil(
    Math.max(...lines.map(({ entry }) => officialLabel(entry, compact).length)) *
      OFFICIAL_LABEL_FONT *
      0.56
  );
  return [
    {
      id: 'official',
      name: t('analytics.benchmarks.official'),
      type: 'custom',
      clip: true,
      z: 2,
      encode: { x: [], y: 0 },
      renderItem: ({ dataIndex, coordSys }: RangeParams, api: RangeApi) => {
        const { entry } = lines[dataIndex];
        const color = seriesColor(palette, entry.colorIndex);
        const strength = modelOpacity(entry.target, highlightedModel);
        const heights = lines.map(({ rate }, index) => ({ index, y: api.coord([0, rate])[1] }));
        const y = heights[dataIndex].y;
        const labelY =
          spreadApart(heights, OFFICIAL_LABEL_FONT + 3).find(({ index }) => index === dataIndex)
            ?.y ?? y;
        // From the label inwards.
        const step = side === 'left' ? 1 : -1;
        const edge = side === 'left' ? coordSys.x : coordSys.x + coordSys.width;
        const labelX = edge + step * inset;
        const start = labelX + step * (labelWidth + 4);
        const end = edge + step * coordSys.width;
        const dash = {
          stroke: color,
          lineWidth: 1.5,
          lineDash: [5, 4],
          opacity: 0.55 * strength,
          fill: 'none',
        };
        return {
          type: 'group',
          children: [
            {
              type: 'polyline',
              shape: {
                points: [
                  [start, labelY],
                  [start + step * 10, y],
                  [end, y],
                ],
              },
              style: dash,
            },
            {
              type: 'text',
              style: {
                x: labelX,
                y: labelY,
                text: officialLabel(entry, compact),
                align: side,
                verticalAlign: 'middle',
                fill: color,
                stroke: palette?.card,
                lineWidth: 3,
                fontSize: OFFICIAL_LABEL_FONT,
                fontWeight: 600,
                opacity: strength,
              },
            },
            // A thin line is hard to point at.
            {
              type: 'rect',
              shape: {
                x: Math.min(start, end),
                y: y - 5,
                width: Math.abs(end - start),
                height: 10,
              },
              style: { fill: 'transparent' },
            },
          ],
        };
      },
      data: lines.map(({ entry: { target, colorIndex }, official, rate }) => ({
        value: [rate],
        tooltip: tooltipPanel(
          t('analytics.benchmarks.official_point_label', {
            model: modelDisplayName(target.model),
            effort: target.effort,
          }),
          [
            {
              name: t('analytics.benchmarks.official'),
              text: formatRate(rate),
              color: seriesColor(palette, colorIndex),
            },
            ...[
              ...(official.date
                ? [
                    t('analytics.benchmarks.official_date', {
                      date: dateLabel(`${official.date}T12:00:00`, locale),
                    }),
                  ]
                : []),
              t('analytics.benchmarks.source', { source: official.source }),
              t(
                official.same_tasks
                  ? 'analytics.benchmarks.official_same_tasks'
                  : 'analytics.benchmarks.official_tasks',
                { n: official.tasks }
              ),
            ].map((name) => ({ name, text: '', detail: true })),
          ]
        ),
      })),
    },
  ];
}

/** A dotted line where the tasks or grading changed, named after the setup that starts there. */
function setupLines(
  series: TargetSeries[],
  { t, locale, palette, compact }: ChartContext,
  history: BenchmarkHistoryAxis
): Array<Record<string, unknown>> {
  const spans = setupSpans(series);
  if (spans.length < 2) return [];
  const names = spans.map(({ set }) =>
    t('analytics.benchmarks.setup_name', { suite: suiteName(set), n: set.task_count })
  );
  return [
    {
      id: 'setups',
      name: t('analytics.benchmarks.setup_changed'),
      type: 'custom',
      z: 1,
      encode: { x: 0, y: [] },
      renderItem: ({ dataIndex, coordSys }: RangeParams, api: RangeApi) => {
        const at = (index: number) => {
          if (index <= 0) return coordSys.x;
          if (index >= spans.length) return coordSys.x + coordSys.width;
          const run = history.indexOf(spans[index].set);
          if (run <= 0 || run >= history.categories.length) return coordSys.x;
          return Math.round((api.coord([run, 0])[0] + api.coord([run + 1, 0])[0]) / 2);
        };
        const x = at(dataIndex);
        const room = at(dataIndex + 1) - x;
        // An update of the same tasks needs no second name.
        const name = names[dataIndex] === names[dataIndex - 1] ? '' : names[dataIndex];
        return {
          type: 'group',
          children: [
            ...(dataIndex > 0
              ? [
                  {
                    type: 'line',
                    shape: { x1: x, x2: x, y1: coordSys.y - 14, y2: coordSys.y + coordSys.height },
                    style: { stroke: palette?.textTertiary, lineWidth: 1.5, lineDash: [2, 3] },
                  },
                ]
              : []),
            ...(name && room > 60
              ? [
                  {
                    type: 'text',
                    style: {
                      // The phone's own axis label sits in the top left corner.
                      x: x + (dataIndex > 0 ? 5 : compact ? 32 : 0),
                      y: coordSys.y - 8,
                      text: name,
                      width: room - (dataIndex === 0 && compact ? 36 : 10),
                      overflow: 'truncate',
                      align: 'left',
                      verticalAlign: 'middle',
                      fill: palette?.textSecondary,
                      fontSize: 11,
                    },
                  },
                ]
              : []),
            {
              type: 'rect',
              shape: {
                x: x - 5,
                y: coordSys.y - 16,
                width: dataIndex > 0 ? 10 : 0,
                height: coordSys.height + 16,
              },
              style: { fill: 'transparent' },
            },
          ],
        };
      },
      data: spans.map(({ set }, index) => ({
        value: [history.indexOf(set) + 1],
        tooltip: tooltipPanel(index > 0 ? t('analytics.benchmarks.setup_changed') : names[0], [
          ...(index > 0
            ? [
                {
                  name:
                    names[index] === names[index - 1]
                      ? t('analytics.benchmarks.setup_updated')
                      : `${names[index - 1]} → ${names[index]}`,
                  text: '',
                },
              ]
            : []),
          {
            name: t('analytics.benchmarks.setup_first_run', {
              date: dateLabel(set.started_at, locale),
            }),
            text: '',
            detail: true,
          },
        ]),
      })),
    },
  ];
}

const officialRates = (series: TargetSeries[]) =>
  series.flatMap(({ official }) => (official ? [official.pass_rate * 100] : []));

/** Own scores as ranges over the tested efforts; published scores as dashed lines. */
export function scoreHistoryOption(
  series: TargetSeries[],
  showPublic: boolean,
  context: ChartContext,
  history = benchmarkRunAxis(series, context.locale)
): EChartsCoreOption {
  const { t, locale } = context;
  return {
    grid: {
      left: 8,
      right: 16,
      top: HISTORY_CHART_TOP,
      bottom: 8,
      containLabel: true,
    },
    tooltip: pointTooltip,
    dataZoom: chartZoomOption(),
    xAxis: historyAxis(history),
    yAxis: scoreAxis([
      ...series.flatMap(({ points }) => points.map(({ result }) => passRate(result) ?? 0)),
      ...(showPublic ? officialRates(series) : []),
    ]),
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
        context,
        history
      ),
      ...historyAxisBreaks(history, context),
      ...setupLines(series, context, history),
      ...(showPublic ? officialLines(series, context, 'left') : []),
    ],
  };
}

/** `medium` as M and `xhigh` as XH, short enough for the inside of a dot. */
const effortInitials = (effort: string) =>
  (/^x./.test(effort) ? effort.slice(0, 2) : effort.slice(0, 1)).toUpperCase();

/** Score against cost, time or tokens. Efforts of one model are joined by a line. */
export function tradeoffOption(
  series: TargetSeries[],
  metric: TargetMetric,
  logScale: boolean,
  showPareto: boolean,
  showPublic: boolean,
  context: ChartContext
): EChartsCoreOption {
  const { t, locale, palette, compact, highlightedModel } = context;
  const points = series.flatMap((entry) => {
    const summary = summarizeSeries(currentPoints(entry));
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
  const xValues = points.map(({ x }) => x);
  // The labels of the official lines are at the right end, beyond the last point's own label.
  const labeled = showPublic && series.some(({ official }) => official);
  const xExtent =
    xValues.length > 0
      ? logScale
        ? {
            min: Math.min(...xValues) / (compact ? 2.2 : 3),
            max: Math.max(...xValues) * (labeled ? 5 : 2.6),
          }
        : { min: 0, max: Math.max(...xValues) * (labeled ? 1.7 : 1.5) }
      : logScale
        ? { min: 1, max: 10 }
        : { min: 0, max: 1 };
  return {
    grid: {
      left: 8,
      right: 16,
      top: 24,
      bottom: 28,
      containLabel: true,
    },
    tooltip: pointTooltip,
    xAxis: {
      type: logScale ? 'log' : 'value',
      name: t(`analytics.benchmarks.metric_${metric}`),
      nameLocation: 'middle',
      nameGap: 32,
      splitLine: { show: false },
      splitNumber: 4,
      axisLabel: {
        hideOverlap: true,
        showMinLabel: false,
        showMaxLabel: false,
        formatter: (value: number) => formatMetric(metric, value, locale),
      },
      ...(logScale
        ? {
            min: xExtent.min,
            max: xExtent.max,
          }
        : { min: 0, max: xExtent.max }),
    },
    yAxis: scoreAxis([...points.map(({ y }) => y), ...(showPublic ? officialRates(series) : [])]),
    series: [
      ...[...byModel.values()].map((group, index) => {
        const target = group[0].entry.target;
        const color = seriesColor(palette, group[0].entry.colorIndex);
        const strength = modelOpacity(target, highlightedModel);
        const emphasized = Boolean(highlightedModel && strength === 1);
        return {
          id: `tradeoff:${modelKey(target)}`,
          type: 'line',
          symbol: 'circle',
          symbolSize: compact ? 20 : 12,
          lineStyle: { color, width: 2, opacity: strength },
          // A layer per model, and labels on alternate sides, keep close models apart.
          z: emphasized ? 20 : 3 + index,
          ...(compact ? {} : { labelLayout: { hideOverlap: true, moveOverlap: 'shiftY' } }),
          data: [...group]
            .sort((a, b) => a.x - b.x)
            .map(({ entry, summary, x, y }) => {
              const pointColor = seriesColor(palette, entry.colorIndex);
              return {
                value: [x, y],
                itemStyle: { color: pointColor, opacity: strength },
                label: compact
                  ? {
                      show: true,
                      position: 'inside',
                      color: palette?.card,
                      fontSize: 10,
                      fontWeight: 700,
                      opacity: strength,
                      formatter: effortInitials(entry.target.effort),
                    }
                  : {
                      show: true,
                      position: index % 2 === 0 ? 'right' : 'left',
                      color: palette?.textPrimary,
                      textBorderColor: palette?.card,
                      textBorderWidth: 3,
                      fontSize: 12,
                      opacity: strength,
                      formatter: `${modelDisplayName(entry.target.model)} ${entry.target.effort}`,
                    },
                tooltip: tooltipPanel(targetName(entry.target), [
                  { name: t('analytics.benchmarks.score'), text: formatRate(y), color: pointColor },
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
        };
      }),
      ...(showPublic ? officialLines(series, context, 'right') : []),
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
  context: ChartContext,
  history = benchmarkRunAxis(series, context.locale)
): EChartsCoreOption {
  const { t, locale } = context;
  return {
    grid: { left: 8, right: 16, top: HISTORY_CHART_TOP, bottom: 8, containLabel: true },
    tooltip: pointTooltip,
    dataZoom: chartZoomOption(),
    xAxis: historyAxis(history),
    yAxis: {
      type: 'value',
      min: 0,
      splitNumber: 4,
      axisLabel: { formatter: (value: number) => formatMetric(metric, value, locale) },
    },
    series: [
      ...rangeSeries(
        buildModelRanges(series, (result) => metricValue(result, metric)),
        (value) => formatMetric(metric, value, locale),
        () => [],
        context,
        history,
        t(`analytics.benchmarks.metric_${metric}`)
      ),
      ...historyAxisBreaks(history, context),
      ...setupLines(series, context, history),
    ],
  };
}

const RESOURCE_POINT_LIMIT = 720;
const RESOURCE_GAP_MS = 15_000;

const resourceGapMarker = (previous: number, current: number) =>
  previous > 0 && current - previous > RESOURCE_GAP_MS ? (previous + current) / 2 : null;

/** Keeps live charts smooth while retaining a null across an offline gap. */
const resourceSamples = (samples: BenchmarkResourceSample[]) => {
  if (samples.length <= RESOURCE_POINT_LIMIT) return samples;
  const stride = Math.ceil(samples.length / RESOURCE_POINT_LIMIT);
  return samples.filter((_, index) => index % stride === 0 || index === samples.length - 1);
};

export const formatMemoryGb = (value: number, locale?: string) =>
  new Intl.NumberFormat(locale, {
    maximumFractionDigits: 1,
    minimumFractionDigits: value > 0 && value < 1 ? 1 : 0,
  }).format(value / 1024);

const resourceLine = (
  points: Array<[number, number | null]>,
  id: string,
  name: string,
  color: string,
  unit: 'percent' | 'memory'
) => ({
  id,
  name,
  type: 'line',
  data: points,
  showSymbol: false,
  connectNulls: false,
  smooth: 0.16,
  animation: false,
  lineStyle: { color, width: 2 },
  itemStyle: { color },
  emphasis: { focus: 'series', lineStyle: { width: 2.5 } },
  areaStyle: unit === 'memory' ? { color, opacity: 0.08, origin: 'start' } : undefined,
});

export type NextTaskCheck = Pick<
  NonNullable<BenchmarkStatus['active']>['parallel'],
  'needed_mb' | 'reserved_mb' | 'cpu_since'
>;

/**
 * CPU and memory charts for the Setup card and a finished task's telemetry sheet. During a run,
 * `check` shades the room use has to stay within before CPA starts another task.
 */
export function runnerResourceChartOptions(
  samples: BenchmarkResourceSample[],
  { t, locale, palette }: ChartContext,
  check?: NextTaskCheck
): { cpu: EChartsCoreOption; memory: EChartsCoreOption } {
  const shown = resourceSamples([...samples].sort((a, b) => Date.parse(a.at) - Date.parse(b.at)));
  const hostColor = seriesColor(palette, 0);
  const dockerColor = seriesColor(palette, 1);
  const hostName = t('analytics.benchmarks.resource_host');
  const dockerName = t('analytics.benchmarks.resource_docker');
  const points = (pick: (sample: BenchmarkResourceSample) => number | null | undefined) => {
    const result: Array<[number, number | null]> = [];
    let previous = 0;
    for (const sample of shown) {
      const at = Date.parse(sample.at);
      if (!Number.isFinite(at)) continue;
      const gap = resourceGapMarker(previous, at);
      if (gap !== null) result.push([gap, null]);
      const value = pick(sample);
      result.push([at, typeof value === 'number' && Number.isFinite(value) ? value : null]);
      previous = at;
    }
    return result;
  };
  const latest = [...samples].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))[0];
  const memoryTotals = samples.flatMap((sample) => [
    sample.host.memory_total_mb,
    sample.docker?.memory_total_mb ?? 0,
  ]);
  const memoryMax = Math.max(1, ...memoryTotals);
  const percentFormat = (value: number) =>
    new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(value) + '%';
  const memoryFormat = (value: number) => `${formatMemoryGb(value, locale)} GB`;
  const series = {
    hostCpu: resourceLine(
      points((sample) => sample.host.cpu_percent),
      'host-cpu',
      hostName,
      hostColor,
      'percent'
    ),
    dockerCpu: resourceLine(
      points((sample) => sample.docker?.cpu_percent),
      'docker-cpu',
      dockerName,
      dockerColor,
      'percent'
    ),
    hostMemory: resourceLine(
      points((sample) => sample.host.memory_total_mb - sample.host.memory_available_mb),
      'host-memory',
      hostName,
      hostColor,
      'memory'
    ),
    dockerMemory: resourceLine(
      points((sample) =>
        sample.docker
          ? sample.docker.memory_total_mb - sample.docker.memory_available_mb
          : undefined
      ),
      'docker-memory',
      dockerName,
      dockerColor,
      'memory'
    ),
  };
  const room = (color: string | undefined, limit: number) => {
    const start = Date.parse(check?.cpu_since ?? '');
    const end = Date.parse(latest?.at ?? '');
    const first = Date.parse(shown[0]?.at ?? '');
    if (!(start < end) || limit <= 0) return undefined;
    return {
      silent: true,
      itemStyle: { color, opacity: 0.14, borderColor: color, borderWidth: 1, borderType: 'dashed' },
      data: [
        [
          { xAxis: Math.max(start, first), yAxis: 0 },
          { xAxis: end, yAxis: limit },
        ],
      ],
    };
  };
  const memoryRoom = (color: string, total: number) =>
    room(color, check?.needed_mb ? total - check.needed_mb - check.reserved_mb : 0);
  const hasDocker = samples.some((sample) => Boolean(sample.docker));
  const common = {
    animation: false,
    grid: { left: 8, right: 16, top: 18, bottom: 8, containLabel: true },
    xAxis: {
      type: 'time' as const,
      // Labels show minutes, so closer ticks would repeat them.
      minInterval: 60_000,
      splitNumber: 4,
      splitLine: { show: false },
      axisLabel: {
        hideOverlap: true,
        showMinLabel: false,
        showMaxLabel: false,
        formatter: (value: number) =>
          new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(value),
      },
    },
  };
  return {
    cpu: {
      ...common,
      tooltip: {
        trigger: 'axis',
        appendToBody: true,
        axisPointer: snapAxisPointer,
        formatter: axisTooltipFormatter({
          format: percentFormat,
          header: (value) =>
            new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(
              Number(value)
            ),
        }),
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: 100,
        interval: 20,
        axisLabel: { formatter: '{value}%' },
      },
      series: [
        {
          ...series.hostCpu,
          markArea: room(palette?.textTertiary, 60),
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: palette?.textTertiary, type: 'dashed', width: 1 },
            label: {
              color: palette?.textTertiary,
              position: 'insideEndTop',
              formatter: t('analytics.benchmarks.resource_cpu_threshold', { n: 60 }),
            },
            data: [{ yAxis: 60 }],
          },
        },
        ...(hasDocker ? [series.dockerCpu] : []),
      ],
    },
    memory: {
      ...common,
      tooltip: {
        trigger: 'axis',
        appendToBody: true,
        axisPointer: snapAxisPointer,
        formatter: axisTooltipFormatter({
          format: memoryFormat,
          header: (value) =>
            new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(
              Number(value)
            ),
        }),
      },
      yAxis: {
        type: 'value',
        min: 0,
        max: memoryMax,
        interval: memoryMax / 4,
        axisLabel: { formatter: (value: number) => `${formatMemoryGb(value, locale)} GB` },
      },
      series: [
        {
          ...series.hostMemory,
          markArea: latest && memoryRoom(hostColor, latest.host.memory_total_mb),
          markLine: latest
            ? {
                silent: true,
                symbol: 'none',
                lineStyle: { color: hostColor, type: 'dotted', width: 1, opacity: 0.75 },
                label: {
                  color: palette?.textTertiary,
                  position: 'insideEndTop',
                  formatter: t('analytics.benchmarks.resource_total', {
                    name: hostName,
                    value: formatMemoryGb(latest.host.memory_total_mb, locale),
                  }),
                },
                data: [{ yAxis: latest.host.memory_total_mb }],
              }
            : undefined,
        },
        ...(latest?.docker
          ? [
              {
                ...series.dockerMemory,
                markArea: memoryRoom(dockerColor, latest.docker.memory_total_mb),
                markLine: {
                  silent: true,
                  symbol: 'none',
                  lineStyle: { color: dockerColor, type: 'dotted', width: 1, opacity: 0.75 },
                  label: {
                    color: palette?.textTertiary,
                    position: 'insideEndTop',
                    formatter: t('analytics.benchmarks.resource_total', {
                      name: dockerName,
                      value: formatMemoryGb(latest.docker.memory_total_mb, locale),
                    }),
                  },
                  data: [{ yAxis: latest.docker.memory_total_mb }],
                },
              },
            ]
          : []),
      ],
    },
  };
}
