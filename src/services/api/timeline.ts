import {
  TIMELINE_CLASSES,
  type TimelineClass,
  type TimelineEvent,
  type TimelineEventInput,
  type TimelineFilters,
  type TimelineIndex,
  type TimelineKind,
  type TimelineMark,
  type TimelinePage,
  type TimelineQuery,
  type TimelineSeverity,
} from '@/types/timeline';
import { isRecord } from '@/utils/helpers';
import { apiClient } from './client';

const BASE = '/analytics/timeline';
const SEVERITIES: TimelineSeverity[] = ['info', 'warning', 'critical'];

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const number = (value: unknown): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : 0;
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const texts = (value: unknown): string[] =>
  list(value).filter((item): item is string => typeof item === 'string' && item !== '');
const time = (value: unknown): number | null => {
  const parsed = typeof value === 'string' ? Date.parse(value) : NaN;
  return Number.isNaN(parsed) ? null : parsed;
};
const record = (value: unknown): Record<string, unknown> => (isRecord(value) ? value : {});

/** Kinds this panel does not know yet still belong to a class, named before the dot. */
const classOf = (kind: string): TimelineClass =>
  TIMELINE_CLASSES.find((name) => name === kind.split('.')[0]) ?? 'other';

function normalizeEvent(raw: unknown): TimelineEvent | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  const kind = text(raw.kind);
  const start = time(raw.start);
  if (!id || !kind || start === null) return null;
  const subject = record(raw.subject);
  const ongoing = raw.ongoing === true;
  return {
    id,
    kind,
    class: classOf(kind),
    start,
    end: ongoing ? null : time(raw.end),
    ongoing,
    precision: raw.precision === 'day' || raw.precision === 'noticed' ? raw.precision : 'exact',
    severity: SEVERITIES.find((item) => item === raw.severity) ?? 'info',
    title: text(raw.title),
    details: text(raw.details),
    origin: raw.origin === 'manual' || raw.origin === 'published' ? raw.origin : 'automatic',
    subject: {
      providers: texts(subject.providers),
      models: texts(subject.models),
      credentialId: text(subject.credential_id),
      credentialLabel: text(subject.credential_label),
      runId: text(subject.run_id),
    },
    changes: list(raw.changes)
      .map(record)
      .filter((item) => text(item.field))
      .map((item) => ({
        field: text(item.field),
        before: text(item.before),
        after: text(item.after),
      })),
    links: list(raw.links)
      .map(record)
      .filter((item) => /^https?:\/\//i.test(text(item.url)))
      .map((item) => ({ label: text(item.label) || text(item.url), url: text(item.url) })),
    stats: Object.fromEntries(
      Object.entries(record(raw.stats)).filter(
        (entry): entry is [string, number] => typeof entry[1] === 'number'
      )
    ),
    updatedAt: time(raw.updated_at),
  };
}

function requireEvent(raw: unknown): TimelineEvent {
  const event = normalizeEvent(raw);
  if (!event) throw new Error('Invalid timeline event response');
  return event;
}

export function normalizeTimelineIndex(raw: unknown): TimelineIndex {
  if (!isRecord(raw) || !isRecord(raw.marks)) throw new Error('Invalid timeline response');
  const kinds = list(raw.kinds)
    .map(record)
    .map((item): TimelineKind => ({
      kind: text(item.kind),
      class: classOf(text(item.kind)),
      manual: item.manual === true,
    }));
  const columns = raw.marks;
  const ids = list(columns.id);
  const starts = list(columns.start_ms);
  const ends = list(columns.end_ms);
  const kindIndexes = list(columns.kind);
  const severities = list(columns.severity);
  const dateOnly = list(columns.date_only);
  const marks = ids.flatMap((id, index): TimelineMark[] => {
    const kind = kinds[number(kindIndexes[index])];
    if (typeof id !== 'string' || !kind) return [];
    const end = number(ends[index]);
    return [
      {
        id,
        start: number(starts[index]),
        end: end > 0 ? end : null,
        ongoing: end < 0,
        kind: kind.kind,
        class: kind.class,
        severity: SEVERITIES[number(severities[index])] ?? 'info',
        dateOnly: dateOnly[index] === true,
      },
    ];
  });
  return {
    revision: text(raw.revision),
    kinds,
    coverage: list(raw.coverage)
      .map(record)
      .map((item) => ({
        source: text(item.source),
        since: time(item.since),
        available: item.available === true,
      })),
    total: number(raw.total),
    marks,
    providers: texts(raw.providers),
    models: texts(raw.models),
  };
}

function searchParams(query: TimelineQuery): string {
  const params = new URLSearchParams();
  const each = (name: string, values?: string[]) =>
    values?.forEach((value) => params.append(name, value));
  if (query.start !== undefined) params.set('start', new Date(query.start).toISOString());
  if (query.end !== undefined) params.set('end', new Date(query.end).toISOString());
  each('class', query.classes);
  each('kind', query.kinds);
  each('severity', query.severities);
  each('origin', query.origins);
  each('provider', query.providers);
  each('model', query.models);
  if (query.search?.trim()) params.set('q', query.search.trim());
  if (query.order) params.set('order', query.order);
  if (query.limit) params.set('limit', String(query.limit));
  if (query.cursor) params.set('cursor', query.cursor);
  const encoded = params.toString();
  return encoded ? `?${encoded}` : '';
}

const requestBody = (input: TimelineEventInput) => ({
  ...input,
  start: new Date(input.start).toISOString(),
  end: input.end === null ? null : new Date(input.end).toISOString(),
});

const eventPath = (id: string) => `${BASE}/events/${encodeURIComponent(id)}`;

export const timelineApi = {
  /** Every matching event in its light form. */
  index: async (filters: TimelineFilters = {}, signal?: AbortSignal): Promise<TimelineIndex> =>
    normalizeTimelineIndex(
      await apiClient.get<unknown>(`${BASE}/index${searchParams(filters)}`, { signal })
    ),
  /** A page of full events. */
  list: async (query: TimelineQuery = {}, signal?: AbortSignal): Promise<TimelinePage> => {
    const raw = record(await apiClient.get<unknown>(`${BASE}${searchParams(query)}`, { signal }));
    return {
      events: list(raw.events)
        .map(normalizeEvent)
        .filter((event): event is TimelineEvent => event !== null),
      nextCursor: text(raw.next_cursor),
      total: number(raw.total),
      revision: text(raw.revision),
    };
  },
  get: async (id: string, signal?: AbortSignal) =>
    requireEvent(await apiClient.get<unknown>(eventPath(id), { signal })),
  create: async (input: TimelineEventInput) =>
    requireEvent(await apiClient.post<unknown>(`${BASE}/events`, requestBody(input))),
  update: async (id: string, input: TimelineEventInput) =>
    requireEvent(await apiClient.put<unknown>(eventPath(id), requestBody(input))),
  remove: async (id: string) => {
    await apiClient.delete(eventPath(id));
  },
};
