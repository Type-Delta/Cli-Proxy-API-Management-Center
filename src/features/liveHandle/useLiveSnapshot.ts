import { useEffect, useState } from 'react';
import { useAuthStore } from '@/stores';
import { liveRequestsApi, type LiveRequest, type LiveSnapshot } from '@/services/api/liveRequests';
import { followLiveFeed, LIVE_FEED_TIMING, type LiveFeedTiming } from '@/hooks/useFollowLiveFeed';
import { applyLiveEvent } from './liveHandleModel';

export { followLiveFeed } from '@/hooks/useFollowLiveFeed';

const TIMING: LiveFeedTiming = LIVE_FEED_TIMING;

/** Smoothing for the header's output rate so it drifts instead of jumping. */
const RATE_SMOOTHING = 0.35;

export type LiveStatus = 'loading' | 'live' | 'stale' | 'unsupported';

export interface LiveFeed {
  status: LiveStatus;
  snapshot: LiveSnapshot | null;
  /** Output bytes per second across visible requests, smoothed. */
  rate: number;
  /** Local time of the last event. */
  updatedAt: number | null;
}

const EMPTY_FEED: LiveFeed = { status: 'loading', snapshot: null, rate: 0, updatedAt: null };

/**
 * Follows CPA's live stream while the page is visible and not paused. The stream starts with a
 * full snapshot and then carries only changes, which are merged into a local copy here; totals
 * and the feed are derived on the client. A new connection or management key starts from empty.
 */
export function useLiveSnapshot(paused: boolean): LiveFeed {
  const apiBase = useAuthStore((state) => state.apiBase);
  const managementKey = useAuthStore((state) => state.managementKey);
  const session = `${apiBase}\n${managementKey}`;
  const [feed, setFeed] = useState<LiveFeed & { session: string }>({ ...EMPTY_FEED, session });

  // Reset during render when the session changes so stale data never shows for a frame.
  if (feed.session !== session) setFeed({ ...EMPTY_FEED, session });

  useEffect(() => {
    if (paused) return;
    const requests = new Map<string, LiveRequest>();
    const stale = () => setFeed((previous) => ({ ...previous, status: 'stale', rate: 0 }));
    const live = followLiveFeed(
      liveRequestsApi.stream,
      {
        onEvent: (event, elapsed) => {
          const grown = applyLiveEvent(requests, event);
          const snapshot: LiveSnapshot = {
            serverTime: event.serverTime,
            retentionSeconds: event.retentionSeconds,
            truncated: event.truncated,
            requests: [...requests.values()].sort((a, b) => a.receivedAt - b.receivedAt),
          };
          setFeed((previous) => {
            // The first event of a connection only sets the rate baseline.
            const instant = elapsed > 0 ? (grown * 1000) / elapsed : 0;
            const rate =
              elapsed > 0 ? previous.rate + (instant - previous.rate) * RATE_SMOOTHING : 0;
            return { session, status: 'live', snapshot, rate, updatedAt: Date.now() };
          });
        },
        onStale: stale,
        onUnsupported: () => setFeed((previous) => ({ ...previous, status: 'unsupported' })),
      },
      TIMING,
      (event) => event.serverTime
    );

    const onVisibility = () => (document.hidden ? live.stop() : live.start());
    document.addEventListener('visibilitychange', onVisibility);
    if (!document.hidden) live.start();
    return () => {
      live.stop();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [paused, session]);

  return feed;
}
