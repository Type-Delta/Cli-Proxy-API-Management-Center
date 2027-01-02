import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import * as echarts from 'echarts/core';
import {
  BarChart,
  CustomChart,
  HeatmapChart,
  LineChart,
  RadarChart,
  ScatterChart,
} from 'echarts/charts';
import {
  AxisPointerComponent,
  CalendarComponent,
  DataZoomComponent,
  GridComponent,
  LegendComponent,
  MarkAreaComponent,
  MarkLineComponent,
  RadarComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components';
import type { TooltipComponentOption } from 'echarts/components';
import { CanvasRenderer } from 'echarts/renderers';
import type { EChartsCoreOption, EChartsType } from 'echarts/core';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import { usePageTransitionLayer } from '@/components/common/PageTransitionLayer';
import {
  ANALYTICS_THEME_ATTRIBUTES,
  currentAnalyticsTheme,
  registerAnalyticsTheme,
} from './chartTheme';
import {
  ChartEventAlternative,
  ChartMarkerHandles,
  ChartMarkerLines,
} from '../timeline/ChartMarkerLayer';
import {
  resolveChartMarkers,
  type ChartEventMarkers,
  type ChartMarkerLayout,
} from '../timeline/chartMarkers';
import styles from './AnalyticsChart.module.scss';

// Explicit registration only: the console ships as one inlined index.html, so `import * as
// echarts from 'echarts'` would put every chart type in every deployment's payload.
echarts.use([
  LineChart,
  BarChart,
  ScatterChart,
  CustomChart,
  RadarChart,
  HeatmapChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  CalendarComponent,
  VisualMapComponent,
  AxisPointerComponent,
  DataZoomComponent,
  MarkAreaComponent,
  MarkLineComponent,
  RadarComponent,
  CanvasRenderer,
]);

export type AnalyticsChartReveal = 'wipe' | 'fade';

export type AnalyticsChartProps = {
  /** Pure data and geometry. Colour comes from the registered theme, not from here. */
  option: EChartsCoreOption;
  /** Replay entry animation when a chart switches to a different dataset. */
  animationKey?: string;
  /** Preserve series models for animated dataset switches. */
  mergeUpdates?: boolean;
  /**
   * Offloads entrance motion to the browser compositor: ECharts paints the final state once
   * (`animation: false`) while CSS plays the reveal (`wipe` or `fade`) on the canvas layer.
   */
  reveal?: AnalyticsChartReveal;
  /** Delay in milliseconds before a CSS reveal begins (used for staggered KPI sparklines). */
  revealDelay?: number;
  /** Replays the CSS reveal without forced reflow when this key changes. */
  revealKey?: string;
  /** Reserved before the first frame, so a chart never shifts the card it lands in. */
  height: number;
  /** The chart's one-sentence summary; keep it under 200 characters. */
  ariaLabel: string;
  /** Visually-hidden text alternative — the numbers behind the picture. */
  description?: ReactNode;
  /** Controls drawn over the top-right of the plot, outside the chart image role. */
  overlay?: ReactNode;
  /** Distance from the chart top to the overlay controls. */
  overlayTop?: number;
  children?: ReactNode;
  eventMarkers?: ChartEventMarkers;
  onEvents?: Record<string, (params: unknown) => void>;
  /** Receives the live ECharts instance, or null when the chart is disposed. */
  onChartReady?: (chart: EChartsType | null) => void;
  className?: string;
  /** Overlays a spinner over the last frame; the chart itself is not torn down. */
  loading?: boolean;
  /** Renders the shared EmptyState in place instead of a chart. */
  empty?: { title: string; description?: string };
  /** False parks the chart at tabIndex -1 for cards that already own the tab stop. */
  focusable?: boolean;
};

const reducedMotionQuery = () =>
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)')
    : null;

const optionNeedsTooltipPortal = (option: EChartsCoreOption) => {
  const tooltip = option.tooltip as TooltipComponentOption | TooltipComponentOption[] | undefined;
  return Boolean(tooltip && !Array.isArray(tooltip) && tooltip.appendToBody === true);
};

// Share one lazy portal across all portaled charts so ZRender caches its corner markers and
// projection matrix on the portal element once instead of repeating 4x getBoundingClientRect +
// 8x8 matrix inversion per chart.
let sharedTooltipPortal: HTMLDivElement | null = null;
let sharedTooltipPortalUsers = 0;

const acquireTooltipPortal = () => {
  if (typeof document === 'undefined') return null;
  if (!sharedTooltipPortal || !sharedTooltipPortal.isConnected) {
    sharedTooltipPortal = document.createElement('div');
    sharedTooltipPortal.className = styles.tooltipPortal;
    document.body.appendChild(sharedTooltipPortal);
  }
  sharedTooltipPortalUsers += 1;
  return sharedTooltipPortal;
};

const releaseTooltipPortal = () => {
  sharedTooltipPortalUsers = Math.max(0, sharedTooltipPortalUsers - 1);
  if (sharedTooltipPortalUsers === 0 && sharedTooltipPortal) {
    sharedTooltipPortal.remove();
    sharedTooltipPortal = null;
  }
};

type TooltipPositionCallback = Extract<
  NonNullable<TooltipComponentOption['position']>,
  (...args: never[]) => unknown
>;

const createPortaledTooltipPosition =
  (host: HTMLDivElement): TooltipPositionCallback =>
  (point, _params, _element, _rect, size) => {
    const hostRect = host.getBoundingClientRect();
    const [contentWidth, contentHeight] = size.contentSize;
    const viewportWidth = document.documentElement.clientWidth;
    const viewportHeight = document.documentElement.clientHeight;
    const desiredViewportX = hostRect.left + point[0] + 20;
    const desiredViewportY = hostRect.top + point[1] - contentHeight - 20;
    const viewportX = Math.min(
      Math.max(desiredViewportX, 0),
      Math.max(0, viewportWidth - contentWidth)
    );
    const viewportY = Math.min(
      Math.max(desiredViewportY, 0),
      Math.max(0, viewportHeight - contentHeight)
    );

    return [viewportX - hostRect.left, viewportY - hostRect.top];
  };

const withTooltipPortal = (
  option: EChartsCoreOption,
  portal: HTMLDivElement | null,
  host: HTMLDivElement | null
) => {
  const tooltip = option.tooltip as TooltipComponentOption | TooltipComponentOption[] | undefined;
  if (!portal || !host || !tooltip || Array.isArray(tooltip) || tooltip.appendToBody !== true)
    return option;
  return {
    ...option,
    tooltip: {
      ...tooltip,
      appendToBody: false,
      appendTo: portal,
      ...(tooltip.position === undefined ? { position: createPortaledTooltipPosition(host) } : {}),
    },
  };
};

const CSS_VAR_PATTERN = /var\(\s*(--[a-zA-Z0-9_-]+)\s*(?:,\s*([^)]+))?\)/g;

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (typeof value !== 'object' || value === null) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Canvas 2D cannot parse CSS `var(--...)` custom properties directly (unlike SVG). Resolve them
 * copy-on-write against the current document theme while leaving non-plain instances (such as
 * ECharts `LinearGradient` or functions) untouched.
 */
// eslint-disable-next-line react-refresh/only-export-components -- unit tests cover this adapter seam.
export function resolveChartCssVars<T>(value: T, readVar: (name: string) => string): T {
  if (typeof value === 'string') {
    if (!value.includes('var(--')) return value;
    return value.replace(CSS_VAR_PATTERN, (match, name: string, fallback?: string) => {
      const resolved = readVar(name).trim();
      return resolved || fallback?.trim() || match;
    }) as T;
  }
  if (Array.isArray(value)) {
    let changed = false;
    const next = new Array<unknown>(value.length);
    for (let index = 0; index < value.length; index += 1) {
      const item = value[index];
      const resolved = resolveChartCssVars(item, readVar);
      next[index] = resolved;
      if (resolved !== item) changed = true;
    }
    return (changed ? next : value) as T;
  }
  if (isPlainObject(value)) {
    let changed = false;
    const next: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      const resolved = resolveChartCssVars(entry, readVar);
      next[key] = resolved;
      if (resolved !== entry) changed = true;
    }
    return (changed ? next : value) as T;
  }
  return value;
}

const cssVarCache = new Map<string, Map<string, string>>();

const createDocumentVarReader = () => {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return () => '';
  }
  const theme = currentAnalyticsTheme();
  let bucket = cssVarCache.get(theme);
  if (!bucket) {
    bucket = new Map<string, string>();
    cssVarCache.set(theme, bucket);
  }
  let computed: CSSStyleDeclaration | null = null;
  return (name: string) => {
    const cached = bucket.get(name);
    if (cached !== undefined) return cached;
    computed ??= getComputedStyle(document.documentElement);
    const resolved = computed.getPropertyValue(name).trim();
    bucket.set(name, resolved);
    return resolved;
  };
};

const applyChartOption = ({
  chart,
  option,
  portal,
  host,
  replay,
  merge = false,
  disableAnimation = false,
}: {
  chart: EChartsType;
  option: EChartsCoreOption;
  portal: HTMLDivElement | null;
  host: HTMLDivElement;
  replay: boolean;
  merge?: boolean;
  disableAnimation?: boolean;
}) => {
  const motion = reducedMotionQuery();
  const resolvedOption = resolveChartCssVars(option, createDocumentVarReader());
  const nextOption = withTooltipPortal(resolvedOption, portal, host);
  const staticRender = disableAnimation || Boolean(motion?.matches);

  // The first setOption can happen while PageTransition is still hiding the layer. Clearing the
  // previous frame before activation gives ECharts a real initial state to animate from again.
  if (replay && !staticRender) chart.clear();
  chart.setOption(staticRender ? { ...nextOption, animation: false } : nextOption, {
    notMerge: !merge,
    ...(merge ? { replaceMerge: ['series', 'graphic'] } : {}),
  });
};

const VIEWPORT_ROOT_MARGIN = '120px 0px';

/**
 * The single ECharts host for analytics.
 *
 * Owns everything environmental — theme registration and re-theming, resize, reduced motion,
 * accessibility, disposal — so ports only ever build an `option`. Contract: /tmp/cpa-r6/SHAPE-chart.md.
 */
export function AnalyticsChart({
  option,
  animationKey,
  mergeUpdates = false,
  reveal,
  revealDelay,
  revealKey,
  height,
  ariaLabel,
  description,
  overlay,
  overlayTop,
  children,
  eventMarkers,
  onEvents,
  onChartReady,
  className,
  loading = false,
  empty,
  focusable = true,
}: AnalyticsChartProps) {
  const transitionLayer = usePageTransitionLayer();
  const layerVisible =
    transitionLayer === null || (transitionLayer.isCurrentLayer && !transitionLayer.isAnimating);
  const hostRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<EChartsType | null>(null);
  const optionRef = useRef(option);
  const animationKeyRef = useRef(animationKey);
  const mergeUpdatesRef = useRef(mergeUpdates);
  const revealRef = useRef(reveal);
  const revealKeyRef = useRef(revealKey);
  const eventsRef = useRef(onEvents);
  const readyRef = useRef(onChartReady);
  const appliedRef = useRef<EChartsCoreOption | null>(null);
  const renderedRef = useRef(false);
  const wasVisibleRef = useRef(false);
  const themeRef = useRef<string | null>(null);
  const tooltipPortalRef = useRef<HTMLDivElement | null>(null);
  const skip = Boolean(empty);
  const needsPortal = !skip && optionNeedsTooltipPortal(option);
  const hasMarkerFrame = Boolean(eventMarkers);
  const markersRef = useRef(eventMarkers);
  const [markerLayout, setMarkerLayout] = useState<ChartMarkerLayout>(null);
  const [nearViewport, setNearViewport] = useState(
    () => typeof IntersectionObserver !== 'function'
  );
  const [revealPhase, setRevealPhase] = useState<'a' | 'b' | null>(null);
  const isVisible = layerVisible && nearViewport;
  const visibleRef = useRef(isVisible);
  const syncMarkers = useCallback(() => {
    const chart = chartRef.current;
    const markers = markersRef.current;
    if (markers && chart) setMarkerLayout(resolveChartMarkers(chart, markers));
  }, []);
  const hideAxisTooltip = () => {
    chartRef.current?.dispatchAction({ type: 'hideTip' });
    chartRef.current?.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
  };
  const triggerReveal = useCallback(() => {
    if (!revealRef.current) return;
    setRevealPhase((phase) => (phase === 'a' ? 'b' : 'a'));
  }, []);

  useEffect(() => {
    if (skip) return;
    const host = hostRef.current;
    if (!host || typeof IntersectionObserver !== 'function') {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const intersecting = entries.some((entry) => entry.isIntersecting);
        setNearViewport((previous) => (previous === intersecting ? previous : intersecting));
      },
      { rootMargin: VIEWPORT_ROOT_MARGIN, threshold: 0 }
    );
    observer.observe(host);
    return () => observer.disconnect();
  }, [hasMarkerFrame, skip]);

  useLayoutEffect(() => {
    markersRef.current = eventMarkers;
    if (eventMarkers && renderedRef.current && isVisible && !skip) syncMarkers();
  }, [eventMarkers, isVisible, skip, syncMarkers]);

  useLayoutEffect(() => {
    if (!needsPortal) return;
    const portal = acquireTooltipPortal();
    tooltipPortalRef.current = portal;
    return () => {
      releaseTooltipPortal();
      tooltipPortalRef.current = null;
    };
  }, [needsPortal]);

  // Latest props for the imperative paths (init, theme change) that run outside a render.
  useLayoutEffect(() => {
    optionRef.current = option;
    mergeUpdatesRef.current = mergeUpdates;
    revealRef.current = reveal;
    eventsRef.current = onEvents;
    readyRef.current = onChartReady;
  });

  useLayoutEffect(() => {
    visibleRef.current = isVisible;
  }, [isVisible]);

  // Lazily create the ECharts instance the first time the chart enters the viewport margin;
  // once created it stays alive across scrolls so re-entering only pushes stale options.
  const [activated, setActivated] = useState(() => typeof IntersectionObserver !== 'function');
  useEffect(() => {
    if (!skip && isVisible && !activated) setActivated(true);
  }, [activated, isVisible, skip]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || skip || !activated) return;
    const motion = reducedMotionQuery();

    const apply = (chart: EChartsType) => {
      applyChartOption({
        chart,
        option: optionRef.current,
        portal: tooltipPortalRef.current,
        host,
        replay: false,
        merge: false,
        disableAnimation: Boolean(revealRef.current),
      });
      appliedRef.current = optionRef.current;
      renderedRef.current = true;
      revealKeyRef.current = revealKey;
      triggerReveal();
      syncMarkers();
    };
    const create = () => {
      // Themes resolve their colours at init, so a theme change means a fresh instance. That is
      // one re-init per manual theme toggle — not a hot path.
      themeRef.current = currentAnalyticsTheme();
      const initWidth = host.clientWidth;
      const initHeight = host.clientHeight;
      const chart = echarts.init(host, registerAnalyticsTheme(styles.tooltip), {
        renderer: 'canvas',
        ...(initWidth > 0 && initHeight > 0 ? { width: initWidth, height: initHeight } : {}),
      });
      for (const [event, handler] of Object.entries(eventsRef.current ?? {})) {
        chart.on(event, handler);
      }
      // Event handles sit outside ECharts, so follow a pan or zoom as the plot moves.
      chart.on('datazoom', syncMarkers);
      chartRef.current = chart;
      if (visibleRef.current) apply(chart);
      readyRef.current?.(chart);
    };
    const destroy = () => {
      readyRef.current?.(null);
      chartRef.current?.dispose();
      chartRef.current = null;
      renderedRef.current = false;
      appliedRef.current = null;
    };
    const recreate = () => {
      destroy();
      create();
    };

    create();

    const resize = new ResizeObserver(() => {
      const chart = chartRef.current;
      if (!chart) return;
      const width = host.clientWidth;
      const height = host.clientHeight;
      // ResizeObserver also fires on observation; resizing unchanged geometry cancels entrance motion.
      if (chart.getWidth() !== width || chart.getHeight() !== height) {
        chart.resize({ width, height });
        if (renderedRef.current) syncMarkers();
      }
    });
    resize.observe(host);
    // The theme store writes `data-theme`/`data-palette` on <html>; a theme change means a fresh
    // instance. Mode and palette are written one after the other, so compare against the theme in
    // use rather than re-creating on every attribute mutation.
    const themeWatcher = new MutationObserver(() => {
      if (currentAnalyticsTheme() !== themeRef.current) recreate();
    });
    themeWatcher.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ANALYTICS_THEME_ATTRIBUTES,
    });
    motion?.addEventListener('change', recreate);

    return () => {
      resize.disconnect();
      themeWatcher.disconnect();
      motion?.removeEventListener('change', recreate);
      destroy();
    };
    // revealKey is read on initial paint only; subsequent revealKey updates flow through the option effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activated, hasMarkerFrame, skip, syncMarkers, triggerReveal]);

  // Wait for the shared route transition to settle before the first visible paint. This is also
  // the activation edge when switching analytics tabs, so charts replay their entrance together
  // with the newly visible view instead of animating behind the transition layer.
  useEffect(() => {
    const wasVisible = wasVisibleRef.current;
    wasVisibleRef.current = layerVisible;
    if (skip || !layerVisible || wasVisible || !nearViewport) return;
    const chart = chartRef.current;
    const host = hostRef.current;
    if (!chart || !host) return;
    applyChartOption({
      chart,
      option: optionRef.current,
      portal: tooltipPortalRef.current,
      host,
      replay: renderedRef.current,
      merge: mergeUpdatesRef.current,
      disableAnimation: Boolean(revealRef.current),
    });
    appliedRef.current = optionRef.current;
    renderedRef.current = true;
    revealKeyRef.current = revealKey;
    triggerReveal();
    syncMarkers();
  }, [layerVisible, nearViewport, revealKey, skip, syncMarkers, triggerReveal]);

  useEffect(() => {
    const chart = chartRef.current;
    // `create` already painted this option; only a genuinely new one has to be pushed.
    if (!chart || !isVisible) return;
    const replay = animationKeyRef.current !== animationKey;
    const replayReveal = Boolean(reveal) && revealKeyRef.current !== revealKey;
    if (appliedRef.current === option && !replay && !replayReveal) return;
    // Merge only for charts with stable series identities; replaceMerge removes obsolete series.
    const host = hostRef.current;
    if (!host) return;
    applyChartOption({
      chart,
      option,
      portal: tooltipPortalRef.current,
      host,
      replay,
      merge: mergeUpdates,
      disableAnimation: Boolean(reveal),
    });
    animationKeyRef.current = animationKey;
    revealKeyRef.current = revealKey;
    appliedRef.current = option;
    renderedRef.current = true;
    if (replayReveal) triggerReveal();
    syncMarkers();
  }, [animationKey, isVisible, mergeUpdates, option, reveal, revealKey, syncMarkers, triggerReveal]);

  const hidden = description ?? children;
  const style = {
    '--analytics-chart-height': `${height}px`,
    ...(revealDelay !== undefined ? { '--analytics-chart-reveal-delay': `${revealDelay}ms` } : {}),
  } as CSSProperties;

  if (empty) {
    return (
      <div className={[styles.host, className].filter(Boolean).join(' ')} style={style}>
        <EmptyState title={empty.title} description={empty.description} />
      </div>
    );
  }

  const revealAttr = reveal && revealPhase ? `${reveal}-${revealPhase}` : undefined;
  const canvas = (
    <div
      ref={hostRef}
      className={styles.canvas}
      data-chart-reveal={revealAttr}
      role="img"
      aria-label={ariaLabel}
      aria-busy={loading || undefined}
      tabIndex={focusable ? 0 : -1}
    />
  );
  const layout = eventMarkers?.events.length ? markerLayout : null;
  const framed = hasMarkerFrame || Boolean(overlay);
  return (
    <div className={[styles.host, className].filter(Boolean).join(' ')} style={style}>
      {framed ? (
        <div className={styles.markerFrame}>
          {layout && <ChartMarkerLines layout={layout} />}
          {canvas}
          {layout && (
            <ChartMarkerHandles
              layout={layout}
              timeZone={eventMarkers?.timeZone}
              labelClearance={eventMarkers?.labelClearance}
              onEnter={hideAxisTooltip}
            />
          )}
          {overlay && (
            <div
              className={styles.overlay}
              style={overlayTop === undefined ? undefined : { top: overlayTop }}
            >
              {overlay}
            </div>
          )}
        </div>
      ) : (
        canvas
      )}
      {loading && (
        <span className={styles.loading} role="status" aria-hidden="true">
          <LoadingSpinner size={18} />
        </span>
      )}
      {hidden || layout?.clusters.length ? (
        <div className={styles.alternative}>
          {hidden}
          {layout && layout.clusters.length > 0 && (
            <ChartEventAlternative
              events={layout.clusters.flatMap(({ events }) => events)}
              timeZone={eventMarkers?.timeZone}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}
