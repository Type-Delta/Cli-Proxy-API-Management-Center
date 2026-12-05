import type { AnalyticsEvent } from '@/types';

/** The event's session ID; `derived` marks an identity CPA generated because the client sent none. */
export function sessionIdentity(event: Pick<AnalyticsEvent, 'session_id' | 'session_source'>) {
  if (!event.session_id) return null;
  const derived =
    event.session_source === 'derived' ||
    (!event.session_source && /^(?:derived|ctx|lcp):/.test(event.session_id));
  return { id: event.session_id, derived };
}
