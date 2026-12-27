export const LIVE_FEED_TIMING = {
  retryMs: 1_000,
  maxBackoffMs: 10_000,
  /** CPA sends an event every second; this long without one means the stream is stuck. */
  silenceMs: 5_000,
};

export type LiveFeedTiming = typeof LIVE_FEED_TIMING;

type OpenStream<T> = (signal: AbortSignal, onEvent: (event: T) => void) => Promise<void>;

/**
 * Keeps one live stream open between `start` and `stop`. A stream that ends, fails, or stays
 * silent reconnects with backoff; a 404 means this CPA has no live feed. Each connection carries a
 * generation, so one that settles after `stop` (or after its replacement opened) is ignored.
 */
export function followLiveFeed<T>(
  open: OpenStream<T>,
  handlers: {
    /** `elapsed` is the event time since the previous event on this connection, 0 for its first. */
    onEvent: (event: T, elapsed: number) => void;
    onStale: () => void;
    onUnsupported: () => void;
  },
  timing: LiveFeedTiming = LIVE_FEED_TIMING,
  /** Events with a server clock should pass it; local-only feeds default to arrival time. */
  eventTime: (event: T) => number = () => Date.now()
) {
  let generation = 0;
  let running = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watchdog: ReturnType<typeof setTimeout> | undefined;
  let controller: AbortController | undefined;

  const schedule = (delay: number) => {
    clearTimeout(timer);
    const id = generation;
    timer = setTimeout(() => {
      if (running && id === generation) void connect();
    }, delay);
  };

  const connect = async () => {
    const id = ++generation;
    const current = new AbortController();
    controller = current;
    const arm = () => {
      clearTimeout(watchdog);
      watchdog = setTimeout(() => current.abort(), timing.silenceMs);
    };
    let previous: number | null = null;
    arm();
    try {
      await open(current.signal, (event) => {
        if (id !== generation) return;
        arm();
        failures = 0;
        const at = eventTime(event);
        handlers.onEvent(event, previous === null ? 0 : Math.max(0, at - previous));
        previous = at;
      });
      if (id !== generation) return;
      // CPA closed the stream (a restart, or this client fell behind): reconnect for a fresh full.
      handlers.onStale();
      schedule(timing.retryMs);
    } catch (error) {
      if (id !== generation) return;
      if ((error as { status?: number }).status === 404) {
        handlers.onUnsupported();
        return;
      }
      failures += 1;
      handlers.onStale();
      schedule(Math.min(timing.maxBackoffMs, timing.retryMs * 2 ** failures));
    } finally {
      if (id === generation) clearTimeout(watchdog);
    }
  };

  return {
    start() {
      if (running) return;
      running = true;
      schedule(0);
    },
    stop() {
      running = false;
      generation += 1;
      clearTimeout(timer);
      clearTimeout(watchdog);
      controller?.abort();
    },
  };
}
