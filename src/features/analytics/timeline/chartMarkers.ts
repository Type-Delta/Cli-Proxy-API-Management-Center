import type { EChartsType } from 'echarts/core';
import type { TimelineEvent } from '@/types/timeline';

export type ChartEventAxis =
  | { type: 'time' }
  | {
      type: 'category';
      /** Bucket starts, or a category label paired with its bucket start. In axis order. */
      categories: readonly (string | { value: string; start: number })[];
      /** Exclusive end of the last bucket. */
      end: number;
    };

export type ChartEventMarkers = {
  axis: ChartEventAxis;
  events: readonly TimelineEvent[];
  timeZone?: string;
  /** Extra space directly above the plot for its own labels. */
  labelClearance?: number;
};

export type MarkerProjection =
  | { type: 'time'; start: number; end: number }
  | { type: 'category'; starts: readonly number[]; centers: readonly number[]; end: number };

export type MarkerCluster = { x: number; events: TimelineEvent[]; primary: TimelineEvent };
type MarkerBand = { left: number; right: number; event: TimelineEvent };

export const MARKER_LABEL_CLEARANCE = 14;

const MIN_GAP = 16;
const MAX_HANDLES = 12;

export function chartMarkers(
  events: readonly TimelineEvent[],
  axis: MarkerProjection,
  left: number,
  right: number
): { clusters: MarkerCluster[]; bands: MarkerBand[] } {
  const clusters: MarkerCluster[] = [];
  const bands: MarkerBand[] = [];
  const start = axis.type === 'time' ? axis.start : axis.starts[0];
  if (!Number.isFinite(start) || !(axis.end > start) || !(right > left)) {
    return { clusters, bands };
  }
  const pixel = (time: number) => {
    if (axis.type === 'time') {
      return left + ((time - axis.start) / (axis.end - axis.start)) * (right - left);
    }
    // A category owns the interval from its start up to the next category's start. Its
    // pixel boundaries are halfway to the neighboring ticks, including unpadded axes.
    let low = 0;
    let high = axis.starts.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (axis.starts[mid] <= time) low = mid;
      else high = mid - 1;
    }
    const from = low === 0 ? left : (axis.centers[low - 1] + axis.centers[low]) / 2;
    const to =
      low === axis.starts.length - 1 ? right : (axis.centers[low] + axis.centers[low + 1]) / 2;
    const end = axis.starts[low + 1] ?? axis.end;
    return from + ((time - axis.starts[low]) / (end - axis.starts[low])) * (to - from);
  };

  const handles = [...events]
    .sort((a, b) => a.start - b.start)
    .flatMap((event) => {
      const end = event.ongoing ? Infinity : (event.end ?? event.start);
      if (
        !Number.isFinite(event.start) ||
        end < start ||
        event.start > axis.end ||
        (axis.type === 'category' && event.start === axis.end)
      )
        return [];
      const x = pixel(Math.max(event.start, start));
      const isRange = event.ongoing || end > event.start;
      // A range ending exactly on the left edge has no visible portion.
      if (isRange && (end === start || event.start === axis.end)) return [];
      if (isRange) bands.push({ left: x, right: pixel(Math.min(end, axis.end)), event });
      return [{ x, events: [event], primary: event }];
    });

  function merge(a: MarkerCluster, b: MarkerCluster): MarkerCluster {
    const events = [...a.events, ...b.events];
    return {
      x: (a.x * a.events.length + b.x * b.events.length) / events.length,
      events,
      primary:
        a.primary.severity === 'critical'
          ? a.primary
          : b.primary.severity === 'critical'
            ? b.primary
            : a.primary,
    };
  }

  for (const handle of handles) {
    const previous = clusters[clusters.length - 1];
    if (previous && handle.x - previous.x < MIN_GAP) {
      clusters[clusters.length - 1] = merge(previous, handle);
    } else {
      clusters.push(handle);
    }
  }
  // Merging the nearest neighbors retains the longest gaps when the chart is busy.
  while (clusters.length > MAX_HANDLES) {
    let closest = 0;
    for (let index = 1; index < clusters.length - 1; index++) {
      if (
        clusters[index + 1].x - clusters[index].x <
        clusters[closest + 1].x - clusters[closest].x
      ) {
        closest = index;
      }
    }
    clusters.splice(closest, 2, merge(clusters[closest], clusters[closest + 1]));
  }
  return { clusters, bands };
}

export const timelineEventHref = (id: string) =>
  `#/analytics/timeline?event=${encodeURIComponent(id)}`;

type GridRect = { x: number; y: number; width: number; height: number };

export function resolveChartMarkers(chart: EChartsType, { axis, events }: ChartEventMarkers) {
  if (!events.length) return null;
  // ECharts does not expose its laid-out grid rectangle through getOption(). Read the
  // Cartesian grid's geometry here, leaving its layout, model and series untouched.
  const model = (
    chart as unknown as {
      getModel?():
        | {
            getComponent(
              name: string,
              index: number
            ):
              | {
                  coordinateSystem?: { getRect?(): GridRect };
                }
              | undefined;
          }
        | undefined;
    }
  ).getModel?.();
  const rect = model?.getComponent('grid', 0)?.coordinateSystem?.getRect?.();
  if (!rect || rect.width <= 0 || rect.height <= 0) return null;
  const { x, y, width, height } = rect;
  const finder = { xAxisIndex: 0 };
  const projection =
    axis.type === 'time'
      ? {
          type: 'time' as const,
          start: chart.convertFromPixel(finder, x) as number,
          end: chart.convertFromPixel(finder, x + width) as number,
        }
      : {
          type: 'category' as const,
          starts: axis.categories.map((item) =>
            typeof item === 'string' ? Date.parse(item) : item.start
          ),
          centers: axis.categories.map(
            (item) =>
              chart.convertToPixel(finder, typeof item === 'string' ? item : item.value) as number
          ),
          end: axis.end,
        };
  if (
    projection.type === 'category' &&
    (projection.centers.some((center) => !Number.isFinite(center)) ||
      projection.starts.some(
        (start, index, starts) =>
          !Number.isFinite(start) || (index > 0 && start <= starts[index - 1])
      ))
  )
    return null;
  return {
    y,
    height,
    chartWidth: chart.getWidth(),
    ...chartMarkers(events, projection, x, x + width),
  };
}

export type ChartMarkerLayout = ReturnType<typeof resolveChartMarkers>;
