import { timelineApi } from '@/services/api/timeline';
import type { TimelineEvent, TimelineFilters, TimelineMark } from '@/types/timeline';

/** One request covers at most this many events, wanted or not. */
const WINDOW_EVENTS = 300;
const WINDOW_PAGES = 3;

/**
 * Splits the wanted events into time windows. `marks` are all events in time order, so a window
 * that would drag in many others is split instead.
 */
export function eventWindows(wanted: number[], limit = WINDOW_EVENTS): [number, number][] {
  const windows: [number, number][] = [];
  for (const index of [...wanted].sort((a, b) => a - b)) {
    const current = windows[windows.length - 1];
    if (current && index - current[0] < limit) current[1] = index;
    else windows.push([index, index]);
  }
  return windows;
}

/** Full events by ID, each remembered with the revision it was read at. */
export function createEventCache() {
  const events = new Map<string, { event: TimelineEvent; revision: string }>();
  const pending = new Set<string>();
  let version = 0;
  const listeners = new Set<() => void>();
  const changed = () => {
    version += 1;
    for (const listener of listeners) listener();
  };

  return {
    get: (id: string) => events.get(id)?.event,
    /** For React: a number that changes whenever an event arrives or goes. */
    version: () => version,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    put(loaded: TimelineEvent[], revision: string) {
      for (const event of loaded) events.set(event.id, { event, revision });
      changed();
    },
    remove(id: string) {
      events.delete(id);
      changed();
    },
    /** Loads what is missing or older than `revision`. Resolves to whether anything arrived. */
    async load(
      marks: TimelineMark[],
      indexOf: (id: string) => number,
      wanted: TimelineMark[],
      filters: TimelineFilters,
      revision: string
    ): Promise<boolean> {
      const missing = wanted.filter(
        ({ id }) => events.get(id)?.revision !== revision && !pending.has(id)
      );
      if (missing.length === 0) return false;
      for (const { id } of missing) pending.add(id);
      try {
        const windows = eventWindows(missing.map(({ id }) => indexOf(id)).filter((at) => at >= 0));
        const results = await Promise.allSettled(
          windows.map(async ([from, to]) => {
            const open = new Set(
              missing
                .map(({ id }) => id)
                .filter((id) => {
                  const at = indexOf(id);
                  return at >= from && at <= to;
                })
            );
            let cursor = '';
            // Long events that began earlier also overlap the window, so it can take a few pages.
            for (let page = 0; page < WINDOW_PAGES && open.size > 0; page += 1) {
              const loaded = await timelineApi.list({
                ...filters,
                start: marks[from].start,
                end: marks[to].start,
                order: 'asc',
                limit: 500,
                cursor,
              });
              for (const event of loaded.events) {
                events.set(event.id, { event, revision });
                open.delete(event.id);
              }
              cursor = loaded.nextCursor;
              if (!cursor) break;
            }
          })
        );
        const arrived = results.some(({ status }) => status === 'fulfilled');
        if (arrived) changed();
        return arrived;
      } finally {
        for (const { id } of missing) pending.delete(id);
      }
    },
  };
}

export type TimelineEventCache = ReturnType<typeof createEventCache>;
