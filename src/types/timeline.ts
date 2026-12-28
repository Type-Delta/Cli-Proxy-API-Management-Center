export const TIMELINE_CLASSES = ['market', 'benchmark', 'provider', 'cpa', 'other'] as const;
export type TimelineClass = (typeof TIMELINE_CLASSES)[number];
export type TimelineSeverity = 'info' | 'warning' | 'critical';
export type TimelineOrigin = 'automatic' | 'manual' | 'published';
/** `day` is known by date only; `noticed` happened at an unknown time before `start`. */
export type TimelinePrecision = 'exact' | 'day' | 'noticed';

export interface TimelineKind {
  /** `class.name`, for example `market.model_launched`. */
  kind: string;
  class: TimelineClass;
  /** An administrator can add events of this kind. */
  manual: boolean;
}

export interface TimelineSubject {
  providers: string[];
  models: string[];
  credentialId: string;
  credentialLabel: string;
  /** The benchmark run the event belongs to. */
  runId: string;
}

export interface TimelineChange {
  field: string;
  before: string;
  after: string;
}

export interface TimelineLink {
  label: string;
  url: string;
}

export interface TimelineEvent {
  id: string;
  class: TimelineClass;
  kind: string;
  /** Epoch milliseconds. */
  start: number;
  /** Null for a point in time and while `ongoing`. */
  end: number | null;
  ongoing: boolean;
  precision: TimelinePrecision;
  severity: TimelineSeverity;
  /** Written by the author for manual and published events; plain English otherwise. */
  title: string;
  details: string;
  origin: TimelineOrigin;
  subject: TimelineSubject;
  changes: TimelineChange[];
  links: TimelineLink[];
  stats: Record<string, number>;
  updatedAt: number | null;
}

/** The light form of every event, enough to place and merge them without loading details. */
export interface TimelineMark {
  id: string;
  start: number;
  end: number | null;
  ongoing: boolean;
  kind: string;
  class: TimelineClass;
  severity: TimelineSeverity;
  /** Known by its UTC date only; `start` is midnight UTC. */
  dateOnly: boolean;
}

export interface TimelineCoverage {
  source: string;
  since: number | null;
  available: boolean;
}

export interface TimelineIndex {
  revision: string;
  kinds: TimelineKind[];
  coverage: TimelineCoverage[];
  total: number;
  /** Sorted by start. */
  marks: TimelineMark[];
  /** Every subject on record, whatever the filters. */
  providers: string[];
  models: string[];
}

export interface TimelineFilters {
  start?: number;
  end?: number;
  classes?: TimelineClass[];
  kinds?: string[];
  severities?: TimelineSeverity[];
  origins?: TimelineOrigin[];
  providers?: string[];
  models?: string[];
  search?: string;
}

export interface TimelineQuery extends TimelineFilters {
  order?: 'asc' | 'desc';
  limit?: number;
  cursor?: string;
}

export interface TimelinePage {
  events: TimelineEvent[];
  nextCursor: string;
  total: number;
  revision: string;
}

export interface TimelineEventInput {
  kind: string;
  start: number;
  end: number | null;
  ongoing: boolean;
  precision: 'exact' | 'day';
  severity: TimelineSeverity;
  title: string;
  details: string;
  subject: { providers: string[]; models: string[] };
  links: TimelineLink[];
}
