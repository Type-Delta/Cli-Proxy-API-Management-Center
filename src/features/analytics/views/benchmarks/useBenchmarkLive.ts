import { useCallback, useEffect, useRef, useState } from 'react';
import { followLiveFeed } from '@/hooks/useFollowLiveFeed';
import { benchmarksApi } from '@/services/api';
import { useAuthStore } from '@/stores';
import type {
  BenchmarkEvent,
  BenchmarkResourceSample,
  BenchmarkStatus,
  BenchmarkStreamMessage,
} from '@/types';
import { useAnalyticsLoadRegistration } from '../../analyticsRefreshState';

const STREAM_TIMING = {
  retryMs: 1_000,
  maxBackoffMs: 10_000,
  /** The benchmark stream pings every 15 seconds. */
  silenceMs: 40_000,
};
const WINDOW_MS = 60 * 60_000;
const MAX_EVENTS = 100;

export type BenchmarkConnection = 'loading' | 'live' | 'reconnecting' | 'unsupported';

type BenchmarkLiveState = {
  session: string;
  status: BenchmarkStatus | null;
  samples: BenchmarkResourceSample[];
  events: BenchmarkEvent[];
  connection: BenchmarkConnection;
  loading: boolean;
  error: string;
  lastUpdatedAt: Date | null;
};

const trimSamples = (samples: BenchmarkResourceSample[]) => {
  const cutoff = Date.now() - WINDOW_MS;
  return samples.filter((sample) => {
    const at = Date.parse(sample.at);
    return Number.isFinite(at) && at >= cutoff;
  });
};

const mergeEvents = (events: BenchmarkEvent[]) => {
  const unique = new Map<number, BenchmarkEvent>();
  for (const event of events) unique.set(event.id, event);
  return [...unique.values()]
    .sort((left, right) => Date.parse(right.at) - Date.parse(left.at) || right.id - left.id)
    .slice(0, MAX_EVENTS);
};

/**
 * Keeps the benchmark status, resource samples, and activity events live while the page is visible.
 * The status endpoint is read once for first paint and as a manual/automatic fallback only when the
 * stream reports 404. A healthy stream never triggers background status polling.
 */
export function useBenchmarkLive(enabled = true) {
  const apiBase = useAuthStore((state) => state.apiBase);
  const managementKey = useAuthStore((state) => state.managementKey);
  const session = `${apiBase}\n${managementKey}`;
  const { coordinator, kind } = useAnalyticsLoadRegistration();
  const [live, setLive] = useState<BenchmarkLiveState>({
    session,
    status: null,
    samples: [],
    events: [],
    connection: 'loading',
    loading: true,
    error: '',
    lastUpdatedAt: null,
  });
  const streamStatusRef = useRef(false);

  // A different CPA or management key must never show the previous session's run for a frame.
  if (live.session !== session) {
    setLive({
      session,
      status: null,
      samples: [],
      events: [],
      connection: 'loading',
      loading: true,
      error: '',
      lastUpdatedAt: null,
    });
  }

  const applyStatus = useCallback(
    (status: BenchmarkStatus) => {
      const updatedAt = new Date();
      setLive((previous) => ({
        ...previous,
        status,
        loading: false,
        error: '',
        lastUpdatedAt: updatedAt,
      }));
      if (coordinator && kind) coordinator.markUpdated(kind, updatedAt);
    },
    [coordinator, kind]
  );

  const refresh = useCallback(async () => {
    const requestedSession = session;
    try {
      const status = await benchmarksApi.status();
      const updatedAt = new Date();
      setLive((previous) =>
        previous.session === requestedSession
          ? {
              ...previous,
              status,
              loading: false,
              error: '',
              lastUpdatedAt: updatedAt,
            }
          : previous
      );
      if (coordinator && kind) coordinator.markUpdated(kind, updatedAt);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Request failed';
      setLive((previous) =>
        previous.session === requestedSession
          ? { ...previous, loading: false, error: message }
          : previous
      );
      throw caught;
    }
  }, [coordinator, kind, session]);

  // First paint does not wait for the stream. A status frame that beats this request wins.
  useEffect(() => {
    streamStatusRef.current = false;
    let current = true;
    setLive((previous) => ({ ...previous, loading: true, error: '' }));
    void benchmarksApi
      .status()
      .then((status) => {
        if (!current || streamStatusRef.current) return;
        const updatedAt = new Date();
        setLive((previous) =>
          previous.session === session
            ? {
                ...previous,
                status,
                loading: false,
                error: '',
                lastUpdatedAt: updatedAt,
              }
            : previous
        );
        if (coordinator && kind) coordinator.markUpdated(kind, updatedAt);
      })
      .catch((caught: unknown) => {
        if (!current) return;
        const message = caught instanceof Error ? caught.message : 'Request failed';
        setLive((previous) =>
          previous.session === session && !streamStatusRef.current
            ? { ...previous, loading: false, error: message }
            : previous
        );
      });
    return () => {
      current = false;
    };
  }, [coordinator, kind, session]);

  // The shell's manual refresh is always useful when the stream is unavailable. While a healthy
  // stream is current it already owns the status, so an extra HTTP poll would only race it.
  useEffect(() => {
    if (!coordinator || !kind) return;
    const token = Symbol('benchmark-live-refresh');
    return coordinator.register(kind, token, async () => {
      if (live.connection !== 'unsupported') return;
      await refresh();
    });
  }, [coordinator, kind, live.connection, refresh]);

  useEffect(() => {
    if (!enabled) return;
    let mounted = true;
    const currentSession = session;
    const open = async (
      signal: AbortSignal,
      onMessage: (message: BenchmarkStreamMessage) => void
    ) => {
      if (mounted) {
        // Full status, samples, and events follow. Clearing the incremental lists here means a
        // reconnect can never join old and new windows with a line or duplicate an event.
        setLive((previous) =>
          previous.session === currentSession
            ? { ...previous, samples: [], events: [], connection: 'reconnecting' }
            : previous
        );
      }
      await benchmarksApi.stream(signal, onMessage);
    };
    const stream = followLiveFeed(
      open,
      {
        onEvent: (message) => {
          if (!mounted) return;
          if (message.type === 'ping') {
            setLive((previous) =>
              previous.session === currentSession
                ? { ...previous, connection: 'live', error: '' }
                : previous
            );
            return;
          }
          if (message.type === 'status') {
            streamStatusRef.current = true;
            const updatedAt = new Date();
            setLive((previous) =>
              previous.session === currentSession
                ? {
                    ...previous,
                    status: message.status,
                    connection: 'live',
                    loading: false,
                    error: '',
                    lastUpdatedAt: updatedAt,
                  }
                : previous
            );
            if (coordinator && kind) coordinator.markUpdated(kind, updatedAt);
            return;
          }
          if (message.type === 'samples') {
            setLive((previous) => {
              if (previous.session !== currentSession) return previous;
              const samples = message.reset
                ? trimSamples(message.samples)
                : trimSamples([...previous.samples, ...message.samples]);
              return { ...previous, samples: samples.slice(-720), connection: 'live' };
            });
            return;
          }
          setLive((previous) => {
            if (previous.session !== currentSession) return previous;
            return {
              ...previous,
              events: mergeEvents(
                message.reset ? message.events : [...previous.events, ...message.events]
              ),
              connection: 'live',
            };
          });
        },
        onStale: () => {
          if (!mounted) return;
          setLive((previous) =>
            previous.session === currentSession
              ? { ...previous, connection: 'reconnecting' }
              : previous
          );
        },
        onUnsupported: () => {
          if (!mounted) return;
          setLive((previous) =>
            previous.session === currentSession
              ? { ...previous, connection: 'unsupported', error: '' }
              : previous
          );
        },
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
      stream.stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [coordinator, enabled, kind, session]);

  return {
    status: live.session === session ? live.status : null,
    samples: live.session === session ? live.samples : [],
    events: live.session === session ? live.events : [],
    connection: live.session === session ? live.connection : ('loading' as const),
    loading: live.session === session ? live.loading : true,
    error: live.session === session ? live.error : '',
    lastUpdatedAt: live.session === session ? live.lastUpdatedAt : null,
    applyStatus,
    refresh,
  };
}
