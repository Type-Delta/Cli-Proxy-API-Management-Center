import { useContext, useEffect, useState, useSyncExternalStore } from 'react';
import { capabilitiesApi } from '@/services/api/capabilities';
import { apiClient } from '@/services/api/client';
import { timelineApi } from '@/services/api/timeline';
import type { TimelineEvent, TimelineFilters, TimelineQuery } from '@/types/timeline';
import { AnalyticsShellContext } from '../AnalyticsShellContext';

const STORAGE_KEY = 'analytics-chart-events';
const CACHE_MS = 60_000;
const NO_EVENTS: readonly TimelineEvent[] = [];
const subscribers = new Set<() => void>();
const subscribePreference = (listener: () => void) => {
  subscribers.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      preference = readPreference();
      listener();
    }
  };
  window.addEventListener('storage', onStorage);
  return () => {
    subscribers.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
};
const readPreference = () => {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true;
  }
};
let preference = readPreference();
const toggle = () => {
  preference = !preference;
  try {
    localStorage.setItem(STORAGE_KEY, preference ? 'on' : 'off');
  } catch {
    // The preference still applies to other charts in this tab.
  }
  subscribers.forEach((listener) => listener());
};

type ChartEventFilters = Omit<TimelineFilters, 'start' | 'end'>;
type CacheEntry = { expires: number; promise: Promise<readonly TimelineEvent[]> };
const cache = new Map<string, CacheEntry>();
let capability: { expires: number; promise: Promise<boolean> } | undefined;
apiClient.onConnectionChange(() => {
  cache.clear();
  capability = undefined;
});

const getRevision = () => apiClient.getConnectionRevision();
const subscribeConnection = (listener: () => void) => apiClient.onConnectionChange(listener);

function getCapability() {
  if (!capability || capability.expires < Date.now()) {
    capability = {
      expires: Date.now() + CACHE_MS,
      promise: capabilitiesApi.get().then(
        (data) => data.analytics.timeline_v1 === true,
        () => false
      ),
    };
  }
  return capability.promise;
}

function readEvents(key: string): Promise<readonly TimelineEvent[]> {
  const previous = cache.get(key);
  if (previous && previous.expires > Date.now()) return previous.promise;
  for (const [cachedKey, entry] of cache) {
    if (entry.expires <= Date.now()) cache.delete(cachedKey);
  }
  const entry: CacheEntry = {
    expires: Infinity,
    promise: timelineApi.list(JSON.parse(key) as TimelineQuery).then(
      (page) => page.events,
      () => NO_EVENTS
    ),
  };
  cache.set(key, entry);
  void entry.promise.then(() => {
    entry.expires = Date.now() + CACHE_MS;
  });
  return entry.promise;
}

function queryKey(filters: ChartEventFilters, start: number, end: number) {
  // Normalize filter unions so chart order and repeated values cannot split the cache.
  const entries = Object.entries(filters)
    .filter(([, value]) => (Array.isArray(value) ? value.length > 0 : Boolean(value?.trim())))
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, value]) => [
      name,
      Array.isArray(value) ? [...new Set(value)].sort() : value.trim(),
    ]);
  return JSON.stringify({ ...Object.fromEntries(entries), start, end, limit: 500 });
}

/** Each filter object is a query; multiple objects form a union with event IDs deduplicated. */
export function useChartEvents({
  start,
  end,
  filters = {},
  enabled = true,
}: {
  start: number;
  end: number;
  filters?: ChartEventFilters | readonly ChartEventFilters[];
  enabled?: boolean;
}) {
  const visible = useSyncExternalStore(
    subscribePreference,
    () => preference,
    () => true
  );
  const revision = useSyncExternalStore(subscribeConnection, getRevision, getRevision);
  const shell = useContext(AnalyticsShellContext);
  // The shell wraps Quota too, but only loads its own capabilities on Analytics routes.
  const analytics = shell?.capabilities.data?.analytics;
  const supported = analytics ? analytics.timeline_v1 === true : undefined;
  const filterList: readonly ChartEventFilters[] = Array.isArray(filters)
    ? filters
    : [filters as ChartEventFilters];
  const query =
    enabled && Number.isFinite(start) && Number.isFinite(end) && end > start
      ? JSON.stringify([...new Set(filterList.map((item) => queryKey(item, start, end)))].sort())
      : '';
  const [result, setResult] = useState<{
    query: string;
    revision: number;
    events: readonly TimelineEvent[];
  }>();
  useEffect(() => {
    if (!query || supported === false) return;
    let current = true;
    void (async () => {
      if (!(supported ?? (await getCapability())) || !current || revision !== getRevision()) return;
      const pages = await Promise.all((JSON.parse(query) as string[]).map(readEvents));
      if (!current || revision !== getRevision()) return;
      const events = [...new Map(pages.flat().map((event) => [event.id, event])).values()].sort(
        (a, b) => a.start - b.start
      );
      setResult({ query, revision, events });
    })();
    return () => {
      current = false;
    };
  }, [query, revision, supported]);
  const matched =
    supported !== false && result?.query === query && result.revision === revision
      ? result.events
      : NO_EVENTS;
  return { events: visible ? matched : NO_EVENTS, hasEvents: matched.length > 0, visible, toggle };
}

export const CHART_INCIDENTS = ['provider.outage', 'provider.overload'];
export const CHART_CPA_DOWNTIME = ['cpa.restarted', 'cpa.unclean_stop', 'cpa.updated'];
