import type { EChartsType } from 'echarts/core';

export const CHART_ZOOM_IDS = ['chart-zoom-x', 'chart-zoom-y'] as const;

const MIN_ZOOM_SPAN = 5;
/** Wheel movement is converted to a continuous zoom factor instead of ECharts' fixed steps. */
const WHEEL_ZOOM_RATE = 0.0015;

export type ZoomRange = { start: number; end: number };
export type ZoomState = { x: ZoomRange; y: ZoomRange };

type ChartZoomComponent = { id?: string; start?: number; end?: number };
type GridRect = { x: number; y: number; width: number; height: number };
type ChartWithGrid = {
  getModel?: () =>
    | {
        getComponent: (
          name: string,
          index: number
        ) =>
          | {
              coordinateSystem?: { getRect?(): GridRect };
            }
          | undefined;
      }
    | undefined;
};
type Point = { x: number; y: number };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const normalizeRange = ({ start, end }: ZoomRange): ZoomRange => {
  const from = Number.isFinite(start) ? clamp(start, 0, 100) : 0;
  const to = Number.isFinite(end) ? clamp(end, 0, 100) : 100;
  const span = clamp(to - from, MIN_ZOOM_SPAN, 100);
  const nextStart = clamp(from, 0, 100 - span);
  return { start: nextStart, end: nextStart + span };
};

/** Keeps a zoom range centered while changing its span and clamping it to the full axis. */
export function resizeZoomRange(range: ZoomRange, factor: number): ZoomRange {
  return zoomZoomRange(range, factor, 0.5);
}

/** Zooms around a point in the range, with 0 at the low end and 1 at the high end. */
export function zoomZoomRange(range: ZoomRange, factor: number, anchor: number): ZoomRange {
  const { start, end } = normalizeRange(range);
  const span = clamp((end - start) * factor, MIN_ZOOM_SPAN, 100);
  const at = clamp(anchor, 0, 1);
  const anchorPercent = start + at * (end - start);
  const nextStart = clamp(anchorPercent - at * span, 0, 100 - span);
  return { start: nextStart, end: nextStart + span };
}

/** Shifts a range by a percentage of the full axis without changing its span. */
export function panZoomRange(range: ZoomRange, deltaPercent: number): ZoomRange {
  const { start, end } = normalizeRange(range);
  const span = end - start;
  const nextStart = clamp(start + deltaPercent, 0, 100 - span);
  return { start: nextStart, end: nextStart + span };
}

const currentZoomComponents = (chart: EChartsType) => {
  const raw = (
    chart.getOption() as { dataZoom?: ChartZoomComponent | ChartZoomComponent[] } | undefined
  )?.dataZoom;
  const components = Array.isArray(raw) ? raw : raw ? [raw] : [];
  return CHART_ZOOM_IDS.map((dataZoomId) => {
    const component = components.find((entry) => entry.id === dataZoomId);
    return {
      dataZoomId,
      range: {
        start: component?.start ?? 0,
        end: component?.end ?? 100,
      },
    };
  });
};

const zoomState = (chart: EChartsType): ZoomState => {
  const [x, y] = currentZoomComponents(chart);
  return { x: x.range, y: y.range };
};

const gridRect = (chart: EChartsType): GridRect | null => {
  const rect = (chart as unknown as ChartWithGrid)
    .getModel?.()
    ?.getComponent('grid', 0)
    ?.coordinateSystem?.getRect?.();
  return rect && rect.width > 0 && rect.height > 0 ? rect : null;
};

const dispatchZoom = (chart: EChartsType, state: ZoomState) => {
  chart.dispatchAction({
    type: 'dataZoom',
    animation: { duration: 0 },
    batch: [
      { dataZoomId: CHART_ZOOM_IDS[0], ...state.x },
      { dataZoomId: CHART_ZOOM_IDS[1], ...state.y },
    ],
  });
};

/** Zooms both axes around the center of the current viewport. */
export function scaleChartZoom(chart: EChartsType, factor: number) {
  const state = zoomState(chart);
  dispatchZoom(chart, {
    x: zoomZoomRange(state.x, factor, 0.5),
    y: zoomZoomRange(state.y, factor, 0.5),
  });
}

/** Returns both axes to the default fit-everything view. */
export function resetChartZoom(chart: EChartsType) {
  dispatchZoom(chart, { x: { start: 0, end: 100 }, y: { start: 0, end: 100 } });
}

/** Keeps dataZoom state for programmatic buttons, but owns the pointer and wheel gestures here. */
export function chartZoomOption() {
  return [
    {
      id: CHART_ZOOM_IDS[0],
      type: 'inside',
      xAxisIndex: 0,
      minSpan: MIN_ZOOM_SPAN,
      filterMode: 'none',
      disabled: true,
    },
    {
      id: CHART_ZOOM_IDS[1],
      type: 'inside',
      yAxisIndex: 0,
      minSpan: MIN_ZOOM_SPAN,
      filterMode: 'none',
      disabled: true,
    },
  ];
}

const localPoint = (host: HTMLElement, event: { clientX: number; clientY: number }) => {
  const rect = host.getBoundingClientRect();
  return { x: event.clientX - rect.left, y: event.clientY - rect.top };
};

const insideRect = (rect: GridRect, point: Point) =>
  point.x >= rect.x &&
  point.x <= rect.x + rect.width &&
  point.y >= rect.y &&
  point.y <= rect.y + rect.height;

const wheelDelta = (event: WheelEvent, rect: GridRect) => {
  const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? rect.height : 1;
  return clamp(event.deltaY * scale, -240, 240);
};

/**
 * Continuous pan and zoom for the benchmark history charts. ECharts' built-in inside zoom
 * throttles updates and animates every drag step, and its category axis rounds every dataZoom
 * bound to a whole category. This owns the gestures instead and dispatches zero-duration updates
 * on the next animation frame, keeping both axes continuous.
 */
export function bindChartZoomInteractions(chart: EChartsType): () => void {
  const host = chart.getDom() as HTMLElement | null;
  if (!host) return () => {};

  let state = zoomState(chart);
  const syncState = () => {
    state = zoomState(chart);
  };
  chart.on('datazoom', syncState);

  host.dataset.chartZoom = 'true';

  let frame = 0;
  let panX = 0;
  let panY = 0;
  let zoomLog = 0;
  let anchorX = 0.5;
  let anchorY = 0.5;
  const pointers = new Map<number, Point>();
  let lastCenter: Point | null = null;
  let lastDistance = 0;

  const resetGesture = () => {
    panX = 0;
    panY = 0;
    zoomLog = 0;
  };

  const flush = () => {
    frame = 0;
    const rect = gridRect(chart);
    if (!rect || (panX === 0 && panY === 0 && zoomLog === 0)) {
      resetGesture();
      return;
    }
    let x = state.x;
    let y = state.y;
    if (zoomLog !== 0) {
      const factor = Math.exp(clamp(zoomLog, -0.75, 0.75));
      x = zoomZoomRange(x, factor, anchorX);
      y = zoomZoomRange(y, factor, anchorY);
    }
    if (panX !== 0 || panY !== 0) {
      x = panZoomRange(x, (-panX / rect.width) * (x.end - x.start));
      y = panZoomRange(y, (panY / rect.height) * (y.end - y.start));
    }
    state = { x, y };
    dispatchZoom(chart, state);
    resetGesture();
  };

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(flush);
  };

  const setAnchor = (point: Point, rect: GridRect) => {
    anchorX = clamp((point.x - rect.x) / rect.width, 0, 1);
    anchorY = clamp((rect.y + rect.height - point.y) / rect.height, 0, 1);
  };

  const updatePinch = () => {
    const [first, second] = [...pointers.values()];
    if (!first || !second) return;
    const center = { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
    const distance = Math.hypot(first.x - second.x, first.y - second.y) || 1;
    if (lastCenter && lastDistance > 0) {
      panX += center.x - lastCenter.x;
      panY += center.y - lastCenter.y;
      zoomLog += Math.log(lastDistance / distance);
    }
    lastCenter = center;
    lastDistance = distance;
  };

  const onPointerDown = (event: PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    const rect = gridRect(chart);
    if (!rect || !insideRect(rect, localPoint(host, event))) return;
    syncState();
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    try {
      host.setPointerCapture(event.pointerId);
    } catch {
      // Some browsers reject capture for synthetic or already-released pointers.
    }
    if (pointers.size === 1) {
      lastCenter = { x: event.clientX, y: event.clientY };
      lastDistance = 0;
    } else {
      lastCenter = null;
      lastDistance = 0;
      updatePinch();
    }
    host.dataset.chartDragging = 'true';
  };

  const onPointerMove = (event: PointerEvent) => {
    if (!pointers.has(event.pointerId)) return;
    pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.size === 1) {
      const point = pointers.get(event.pointerId)!;
      if (lastCenter) {
        panX += point.x - lastCenter.x;
        panY += point.y - lastCenter.y;
      }
      lastCenter = point;
      lastDistance = 0;
    } else {
      updatePinch();
    }
    const rect = gridRect(chart);
    if (rect) setAnchor(localPoint(host, event), rect);
    schedule();
  };

  const finishPointer = (event: PointerEvent) => {
    pointers.delete(event.pointerId);
    try {
      if (host.hasPointerCapture(event.pointerId)) host.releasePointerCapture(event.pointerId);
    } catch {
      // Capture may already be gone after pointercancel.
    }
    if (pointers.size === 1) {
      lastCenter = { ...pointers.values().next().value! };
      lastDistance = 0;
    } else if (pointers.size === 0) {
      lastCenter = null;
      lastDistance = 0;
      delete host.dataset.chartDragging;
    }
  };

  const onWheel = (event: WheelEvent) => {
    const rect = gridRect(chart);
    if (!rect) return;
    const point = localPoint(host, event);
    if (!insideRect(rect, point)) return;
    event.preventDefault();
    setAnchor(point, rect);
    zoomLog += wheelDelta(event, rect) * WHEEL_ZOOM_RATE;
    schedule();
  };

  host.addEventListener('pointerdown', onPointerDown);
  host.addEventListener('pointermove', onPointerMove);
  host.addEventListener('pointerup', finishPointer);
  host.addEventListener('pointercancel', finishPointer);
  host.addEventListener('lostpointercapture', finishPointer);
  host.addEventListener('wheel', onWheel, { passive: false });

  return () => {
    chart.off('datazoom', syncState);
    if (frame) cancelAnimationFrame(frame);
    for (const pointerId of pointers.keys()) {
      try {
        if (host.hasPointerCapture(pointerId)) host.releasePointerCapture(pointerId);
      } catch {
        // Ignore cleanup errors from already-released pointers.
      }
    }
    pointers.clear();
    host.removeEventListener('pointerdown', onPointerDown);
    host.removeEventListener('pointermove', onPointerMove);
    host.removeEventListener('pointerup', finishPointer);
    host.removeEventListener('pointercancel', finishPointer);
    host.removeEventListener('lostpointercapture', finishPointer);
    host.removeEventListener('wheel', onWheel);
    delete host.dataset.chartDragging;
    delete host.dataset.chartZoom;
  };
}
