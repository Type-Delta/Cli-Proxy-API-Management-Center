import { useEffect, useRef } from 'react';
import { followLiveFeed } from '@/hooks/useFollowLiveFeed';
import { benchmarksApi } from '@/services/api';
import { useAuthStore } from '@/stores';
import type { BenchmarkEvent, BenchmarkStreamMessage } from '@/types';

const STREAM_TIMING = {
  retryMs: 1_000,
  maxBackoffMs: 10_000,
  silenceMs: 40_000,
};
const COALESCE_MS = 3_000;

export const benchmarkEventNeedsResultsRefresh = (event: BenchmarkEvent) =>
  event.kind === 'task_finished' || event.kind === 'run_ended';

/**
 * Results follow the same benchmark stream as Setup. Only terminal task/run events refetch the
 * result payload; bursts are merged into one request at least three seconds apart. The first
 * `reset` frame is not a change because the page load already fetched the same snapshot. A later
 * one follows a reconnect or a hidden tab, where finished tasks may have been missed.
 */
export function useBenchmarkResultsRefresh(refresh: () => Promise<void>) {
  const apiBase = useAuthStore((state) => state.apiBase);
  const managementKey = useAuthStore((state) => state.managementKey);
  const session = `${apiBase}\n${managementKey}`;
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastRefreshRef = useRef(0);

  useEffect(() => {
    let mounted = true;
    let connected = false;
    const queue = () => {
      if (timerRef.current !== undefined) return;
      const wait = Math.max(0, COALESCE_MS - (Date.now() - lastRefreshRef.current));
      timerRef.current = setTimeout(() => {
        timerRef.current = undefined;
        if (!mounted) return;
        lastRefreshRef.current = Date.now();
        void refresh();
      }, wait);
    };
    const open = (signal: AbortSignal, onMessage: (message: BenchmarkStreamMessage) => void) =>
      benchmarksApi.stream(signal, onMessage);
    const stream = followLiveFeed(
      open,
      {
        onEvent: (message) => {
          if (!mounted || message.type !== 'events') return;
          if (message.reset) {
            if (connected) queue();
            connected = true;
            return;
          }
          if (message.events.some(benchmarkEventNeedsResultsRefresh)) queue();
        },
        onStale: () => {},
        onUnsupported: () => {},
      },
      STREAM_TIMING
    );
    const onVisibility = () => {
      if (document.hidden) stream.stop();
      else stream.start();
    };
    document.addEventListener('visibilitychange', onVisibility);
    if (!document.hidden) stream.start();
    return () => {
      mounted = false;
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
      stream.stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refresh, session]);
}
