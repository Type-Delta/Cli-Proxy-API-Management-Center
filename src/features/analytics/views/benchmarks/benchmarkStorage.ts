import { useEffect, useRef } from 'react';
import {
  RESULT_RANGES,
  type ResultRange,
  type TargetMetric,
} from './benchmarkModel';

export type BenchmarkTabKind = 'benchmark-results' | 'benchmark-setup' | 'benchmark-logs';

const TAB_KEY = 'cpamc.benchmarks.tab';
const RESULTS_KEY = 'cpamc.benchmarks.results';
const LOGS_KEY = 'cpamc.benchmarks.logs';
const SCROLL_KEY_PREFIX = 'cpamc.benchmarks.scroll.';

const VALID_TABS: readonly BenchmarkTabKind[] = [
  'benchmark-results',
  'benchmark-setup',
  'benchmark-logs',
];
const VALID_METRICS: readonly TargetMetric[] = ['cost', 'time', 'output', 'tokens'];
const VALID_RESULTS = new Set([
  '',
  'pass',
  'fail',
  'invalid',
  'skipped',
  'running',
  'stopped',
  'retried',
  'flagged',
]);

function readJson(key: string): Record<string, unknown> | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota or privacy mode should never break navigation.
  }
}

export function readBenchmarkTab(): BenchmarkTabKind | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = window.localStorage.getItem(TAB_KEY);
    return VALID_TABS.includes(value as BenchmarkTabKind) ? (value as BenchmarkTabKind) : null;
  } catch {
    return null;
  }
}

export function writeBenchmarkTab(tab: BenchmarkTabKind) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(TAB_KEY, tab);
  } catch {
    // Ignore storage errors.
  }
}

export type MatrixView = 'runs' | 'models';

export interface BenchmarkResultsState {
  range: ResultRange;
  selected: string[];
  efforts: string[];
  showPublic: boolean;
  tradeoff: TargetMetric;
  logScale: boolean;
  pareto: boolean;
  trend: TargetMetric;
  matrixView: MatrixView;
  matrixTarget: string;
  matrixRun: string;
  matrixShowEarlier: boolean;
}

export function readBenchmarkResultsState(): BenchmarkResultsState {
  const saved = readJson(RESULTS_KEY);
  const range =
    typeof saved?.range === 'string' && RESULT_RANGES.includes(saved.range as ResultRange)
      ? (saved.range as ResultRange)
      : '90';
  const selected = Array.isArray(saved?.selected)
    ? saved.selected.filter((item): item is string => typeof item === 'string')
    : [];
  const efforts = Array.isArray(saved?.efforts)
    ? saved.efforts.filter((item): item is string => typeof item === 'string')
    : [];
  const showPublic = typeof saved?.showPublic === 'boolean' ? saved.showPublic : true;
  const tradeoff =
    typeof saved?.tradeoff === 'string' && VALID_METRICS.includes(saved.tradeoff as TargetMetric)
      ? (saved.tradeoff as TargetMetric)
      : 'cost';
  const logScale = typeof saved?.logScale === 'boolean' ? saved.logScale : true;
  const pareto = typeof saved?.pareto === 'boolean' ? saved.pareto : false;
  const trend =
    typeof saved?.trend === 'string' && VALID_METRICS.includes(saved.trend as TargetMetric)
      ? (saved.trend as TargetMetric)
      : 'output';
  const matrixView: MatrixView = saved?.matrixView === 'models' ? 'models' : 'runs';
  const matrixTarget = typeof saved?.matrixTarget === 'string' ? saved.matrixTarget : '';
  const matrixRun = typeof saved?.matrixRun === 'string' ? saved.matrixRun : '';
  const matrixShowEarlier =
    typeof saved?.matrixShowEarlier === 'boolean' ? saved.matrixShowEarlier : false;
  return {
    range,
    selected,
    efforts,
    showPublic,
    tradeoff,
    logScale,
    pareto,
    trend,
    matrixView,
    matrixTarget,
    matrixRun,
    matrixShowEarlier,
  };
}

export function writeBenchmarkResultsState(state: BenchmarkResultsState) {
  writeJson(RESULTS_KEY, state);
}

export interface BenchmarkLogsState {
  page: number;
  setId: string;
  targetId: string;
  result: string;
}

export function readBenchmarkLogsState(): BenchmarkLogsState {
  const saved = readJson(LOGS_KEY);
  const page =
    typeof saved?.page === 'number' && Number.isInteger(saved.page) && saved.page >= 1
      ? saved.page
      : 1;
  const setId = typeof saved?.setId === 'string' ? saved.setId : '';
  const targetId = typeof saved?.targetId === 'string' ? saved.targetId : '';
  const result =
    typeof saved?.result === 'string' && VALID_RESULTS.has(saved.result) ? saved.result : '';
  return { page, setId, targetId, result };
}

export function writeBenchmarkLogsState(state: BenchmarkLogsState) {
  writeJson(LOGS_KEY, state);
}

function scrollHost(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.content');
}

function currentScrollY(): number {
  const host = scrollHost();
  return Math.max(host?.scrollTop ?? 0, window.scrollY || 0);
}

function applyScrollY(top: number) {
  const host = scrollHost();
  if (host && host.scrollHeight > host.clientHeight) {
    host.scrollTop = top;
  } else {
    window.scrollTo({ top, behavior: 'auto' });
  }
}

/** Remembers the active Benchmarks sub-tab and its scroll position across tab switches and reloads. */
export function useBenchmarkTabPersistence(tab: BenchmarkTabKind, ready: boolean) {
  const restoredRef = useRef(false);
  const canSaveRef = useRef(false);
  const lastScrollYRef = useRef<number | null>(null);

  useEffect(() => {
    writeBenchmarkTab(tab);
  }, [tab]);

  useEffect(() => {
    const key = SCROLL_KEY_PREFIX + tab;
    let raf = 0;
    const save = () => {
      raf = 0;
      const y = Math.round(currentScrollY());
      if (!canSaveRef.current && y <= 0) return;
      canSaveRef.current = true;
      lastScrollYRef.current = y;
      writeJson(key, { y });
    };
    const onScroll = () => {
      if (!raf) raf = window.requestAnimationFrame(save);
    };
    const host = scrollHost();
    host?.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (raf) window.cancelAnimationFrame(raf);
      host?.removeEventListener('scroll', onScroll);
      window.removeEventListener('scroll', onScroll);
      if (canSaveRef.current) {
        writeJson(key, { y: lastScrollYRef.current ?? Math.round(currentScrollY()) });
      }
    };
  }, [tab]);

  useEffect(() => {
    if (!ready || restoredRef.current) return;
    restoredRef.current = true;
    const saved = readJson(SCROLL_KEY_PREFIX + tab);
    const y = typeof saved?.y === 'number' && Number.isFinite(saved.y) && saved.y > 0 ? saved.y : 0;
    if (!y) {
      canSaveRef.current = true;
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      applyScrollY(y);
      lastScrollYRef.current = y;
      canSaveRef.current = true;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [ready, tab]);
}
