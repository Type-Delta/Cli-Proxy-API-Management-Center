import {
  TIMELINE_CLASSES,
  type TimelineClass,
  type TimelineFilters,
  type TimelineMark,
  type TimelineSeverity,
} from '@/types/timeline';

export const TIMELINE_SEVERITIES = ['info', 'warning', 'critical'] as const;

/** Filters of the whole page. An empty list means everything. */
export interface TimelineViewFilters {
  search: string;
  classes: TimelineClass[];
  severities: TimelineSeverity[];
  providers: string[];
  models: string[];
}

export const NO_TIMELINE_FILTERS: TimelineViewFilters = {
  search: '',
  classes: [],
  severities: [],
  providers: [],
  models: [],
};

export function readTimelineFilters(params: URLSearchParams): TimelineViewFilters {
  const all = (name: string) => [...new Set(params.getAll(name).filter(Boolean))].slice(0, 50);
  return {
    search: (params.get('q') ?? '').slice(0, 200),
    classes: TIMELINE_CLASSES.filter((name) => all('class').includes(name)),
    severities: TIMELINE_SEVERITIES.filter((name) => all('severity').includes(name)),
    providers: all('provider'),
    models: all('model'),
  };
}

export function writeTimelineFilters(filters: TimelineViewFilters, eventId: string) {
  const params = new URLSearchParams();
  if (filters.search.trim()) params.set('q', filters.search.trim());
  for (const value of filters.classes) params.append('class', value);
  for (const value of filters.severities) params.append('severity', value);
  for (const value of filters.providers) params.append('provider', value);
  for (const value of filters.models) params.append('model', value);
  if (eventId) params.set('event', eventId);
  return params;
}

/** The part CPA must apply; classes and severities are in the index already. */
export const indexFilters = (filters: TimelineViewFilters): TimelineFilters => ({
  search: filters.search,
  providers: filters.providers,
  models: filters.models,
});

export const listFilters = (filters: TimelineViewFilters): TimelineFilters => ({
  ...indexFilters(filters),
  classes: filters.classes,
  severities: filters.severities,
});

/** How many filters are on, without the classes: their chips are always in sight. */
export const countFilters = (filters: TimelineViewFilters) =>
  Number(Boolean(filters.search.trim())) +
  filters.severities.length +
  filters.providers.length +
  filters.models.length;

export const matchesFilters = (
  mark: TimelineMark,
  { classes, severities }: Pick<TimelineViewFilters, 'classes' | 'severities'>
) =>
  (classes.length === 0 || classes.includes(mark.class)) &&
  (severities.length === 0 || severities.includes(mark.severity));

/** Turns one value on or off. With all of them on, nothing is filtered. */
export function toggleValue<T extends string>(selected: T[], value: T, all: readonly T[]): T[] {
  const active = selected.length === 0 ? all : selected;
  const next = all.filter((item) => active.includes(item) !== (item === value));
  return next.length === all.length ? [] : next;
}
