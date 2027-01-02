import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { prefersReducedMotion } from '@/hooks/motion';

type AnimatedMetricProps = {
  value: number | null | undefined;
  format: (value: number) => string;
  /** Integer precision used by the counter while preserving formatted decimals. */
  scale?: number;
};

const COUNT_UP_DURATION = 900;
const easeOutQuart = (progress: number) => 1 - (1 - progress) ** 4;

type ActiveCounter = {
  el: HTMLSpanElement;
  from: number;
  current: number;
  target: number;
  finalText: string;
  scale: number;
  format: (value: number) => string;
  startedAt: number | null;
  lastText: string;
  onDone: (value: number) => void;
};

// Drive every mounted counter from one requestAnimationFrame loop and write `textContent`
// directly so 15–25 animated KPI tiles do not trigger 900+ React re-renders per range switch.
const activeCounters = new Set<ActiveCounter>();
let tickerFrameId = 0;

const tickCounters = (now: number) => {
  tickerFrameId = 0;
  for (const entry of activeCounters) {
    if (entry.startedAt === null) entry.startedAt = now;
    const progress = Math.min(1, (now - entry.startedAt) / COUNT_UP_DURATION);
    const nextValue =
      progress >= 1
        ? entry.target
        : Math.round(entry.from + (entry.target - entry.from) * easeOutQuart(progress));
    entry.current = nextValue;
    const nextText = progress >= 1 ? entry.finalText : entry.format(nextValue / entry.scale);
    if (nextText !== entry.lastText) {
      entry.lastText = nextText;
      entry.el.textContent = nextText;
    }
    if (progress >= 1) {
      activeCounters.delete(entry);
      entry.onDone(entry.target);
    }
  }
  if (activeCounters.size > 0) {
    tickerFrameId = requestAnimationFrame(tickCounters);
  }
};

const scheduleCounter = (entry: ActiveCounter) => {
  activeCounters.add(entry);
  if (!tickerFrameId) {
    tickerFrameId = requestAnimationFrame(tickCounters);
  }
};

const cancelCounter = (entry: ActiveCounter) => {
  activeCounters.delete(entry);
  if (activeCounters.size === 0 && tickerFrameId) {
    cancelAnimationFrame(tickerFrameId);
    tickerFrameId = 0;
  }
};

/** Reuses the dashboard count-up motion for values displayed directly in analytics cards. */
export function AnimatedMetric({ value, format, scale = 1 }: AnimatedMetricProps) {
  const numericValue = typeof value === 'number' && Number.isFinite(value) ? value : null;
  const target = numericValue === null ? 0 : Math.round(numericValue * scale);
  const elementRef = useRef<HTMLSpanElement | null>(null);
  const formatRef = useRef(format);
  const fromRef = useRef(0);
  const [visible, setVisible] = useState(false);

  useLayoutEffect(() => {
    formatRef.current = format;
  });

  useEffect(() => {
    const element = elementRef.current;
    if (!element || typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setVisible(true);
        observer.disconnect();
      },
      { threshold: 0.01 }
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const element = elementRef.current;
    if (!element) return;

    if (numericValue === null) {
      fromRef.current = 0;
      element.textContent = '—';
      return;
    }

    if (!visible) {
      fromRef.current = 0;
      element.textContent = formatRef.current(0);
      return;
    }

    const from = fromRef.current;
    const finalText = formatRef.current(numericValue);

    if (prefersReducedMotion() || from === target || typeof requestAnimationFrame !== 'function') {
      fromRef.current = target;
      element.textContent = finalText;
      return;
    }

    const initialText = formatRef.current(from / scale);
    element.textContent = initialText;

    const entry: ActiveCounter = {
      el: element,
      from,
      current: from,
      target,
      finalText,
      scale,
      format: (next) => formatRef.current(next),
      startedAt: null,
      lastText: initialText,
      onDone: (finalValue) => {
        fromRef.current = finalValue;
      },
    };
    scheduleCounter(entry);

    return () => {
      cancelCounter(entry);
      fromRef.current = entry.current;
    };
  }, [numericValue, scale, target, visible]);

  if (typeof window === 'undefined')
    return <>{numericValue === null ? '—' : format(numericValue)}</>;
  return <span ref={elementRef} />;
}
