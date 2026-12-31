import { describe, expect, test } from 'bun:test';
import type { EChartsType } from 'echarts/core';
import {
  CHART_ZOOM_IDS,
  chartZoomOption,
  panZoomRange,
  resetChartZoom,
  resizeZoomRange,
  scaleChartZoom,
  zoomZoomRange,
} from '@/features/analytics/components/chartZoom';

describe('chart zoom', () => {
  test('keeps dataZoom state while disabling the built-in throttled gestures', () => {
    const zoom = chartZoomOption();
    expect(zoom).toHaveLength(2);
    expect(zoom).toMatchObject([
      {
        id: CHART_ZOOM_IDS[0],
        type: 'inside',
        xAxisIndex: 0,
        filterMode: 'none',
        disabled: true,
      },
      {
        id: CHART_ZOOM_IDS[1],
        type: 'inside',
        yAxisIndex: 0,
        filterMode: 'none',
        disabled: true,
      },
    ]);
    // Hover updates merge chart options. Omitting the range keeps the user's current zoom.
    expect(zoom[0]).not.toHaveProperty('start');
    expect(zoom[0]).not.toHaveProperty('end');
    expect(zoom[1]).not.toHaveProperty('start');
    expect(zoom[1]).not.toHaveProperty('end');
    expect(zoom[0]).not.toHaveProperty('throttle');
    expect(zoom[0]).not.toHaveProperty('zoomOnMouseWheel');
  });

  test('keeps the zoom center stable and clamps the span', () => {
    expect(resizeZoomRange({ start: 0, end: 100 }, 0.8)).toEqual({ start: 10, end: 90 });
    expect(resizeZoomRange({ start: 20, end: 60 }, 1.25)).toEqual({ start: 15, end: 65 });
    expect(resizeZoomRange({ start: 99, end: 100 }, 0.8)).toEqual({ start: 95, end: 100 });
    expect(resizeZoomRange({ start: 0, end: 100 }, 4)).toEqual({ start: 0, end: 100 });
  });

  test('zooms around the pointer and pans continuously', () => {
    expect(zoomZoomRange({ start: 20, end: 60 }, 0.5, 0.25)).toEqual({
      start: 25,
      end: 45,
    });
    expect(panZoomRange({ start: 20, end: 60 }, 12.5)).toEqual({ start: 32.5, end: 72.5 });
    expect(panZoomRange({ start: 70, end: 90 }, 20)).toEqual({ start: 80, end: 100 });
  });

  test('dispatches paired zoom and reset actions to both axes', () => {
    const actions: unknown[] = [];
    const chart = {
      getOption: () => ({
        dataZoom: [
          { id: CHART_ZOOM_IDS[0], start: 0, end: 100 },
          { id: CHART_ZOOM_IDS[1], start: 20, end: 80 },
        ],
      }),
      dispatchAction: (action: unknown) => actions.push(action),
    } as unknown as EChartsType;

    scaleChartZoom(chart, 0.8);
    resetChartZoom(chart);

    expect(actions).toEqual([
      {
        type: 'dataZoom',
        animation: { duration: 0 },
        batch: [
          { dataZoomId: CHART_ZOOM_IDS[0], start: 10, end: 90 },
          { dataZoomId: CHART_ZOOM_IDS[1], start: 26, end: 74 },
        ],
      },
      {
        type: 'dataZoom',
        animation: { duration: 0 },
        batch: [
          { dataZoomId: CHART_ZOOM_IDS[0], start: 0, end: 100 },
          { dataZoomId: CHART_ZOOM_IDS[1], start: 0, end: 100 },
        ],
      },
    ]);
  });
});
