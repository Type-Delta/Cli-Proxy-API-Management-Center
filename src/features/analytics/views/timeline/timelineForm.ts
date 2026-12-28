import type { TimelineEvent, TimelineEventInput, TimelineSeverity } from '@/types/timeline';
import { localDate, localTime } from '../../timeline/timelineDates';

export const TITLE_LIMIT = 200;
export const DETAILS_LIMIT = 4000;

export interface TimelineForm {
  kind: string;
  title: string;
  date: string;
  /** Empty when only the day is known. */
  time: string;
  ending: 'point' | 'end' | 'ongoing';
  endDate: string;
  endTime: string;
  severity: TimelineSeverity;
  /** Comma separated. */
  models: string;
  providers: string;
  linkUrl: string;
  linkLabel: string;
  details: string;
}

export type TimelineFormField = keyof TimelineForm;
/** Translation keys under `analytics.timeline.form.errors`. */
export type TimelineFormErrors = Partial<Record<TimelineFormField, string>>;

export const emptyTimelineForm = (kind: string, now = new Date()): TimelineForm => ({
  kind,
  title: '',
  date: localDate(now),
  time: localTime(now),
  ending: 'point',
  endDate: '',
  endTime: '',
  severity: 'info',
  models: '',
  providers: '',
  linkUrl: '',
  linkLabel: '',
  details: '',
});

/** A date-only event is stored at midnight UTC, so its day is read in UTC as well. */
export function timelineFormFrom(event: TimelineEvent): TimelineForm {
  const part = (time: number) =>
    event.precision === 'day' && time % 86_400_000 === 0
      ? { date: new Date(time).toISOString().slice(0, 10), time: '' }
      : { date: localDate(new Date(time)), time: localTime(new Date(time)) };
  const start = part(event.start);
  const end = event.end === null ? { date: '', time: '' } : part(event.end);
  const link = event.links[0];
  return {
    kind: event.kind,
    title: event.title,
    ...start,
    ending: event.ongoing ? 'ongoing' : event.end === null ? 'point' : 'end',
    endDate: end.date,
    endTime: end.time,
    severity: event.severity,
    models: event.subject.models.join(', '),
    providers: event.subject.providers.join(', '),
    linkUrl: link?.url ?? '',
    linkLabel: link && link.label !== link.url ? link.label : '',
    details: event.details,
  };
}

const names = (value: string) => [
  ...new Set(
    value
      .split(',')
      .map((name) => name.trim())
      .filter(Boolean)
  ),
];

const isWebAddress = (value: string) => {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.hostname !== '';
  } catch {
    return false;
  }
};

/** Checks what CPA checks. `edited` keeps the links the form does not show. */
export function readTimelineForm(
  form: TimelineForm,
  edited?: TimelineEvent,
  now = new Date()
): { input: TimelineEventInput } | { errors: TimelineFormErrors } {
  const errors: TimelineFormErrors = {};
  const title = form.title.trim();
  // Counted in characters, not UTF-16 units, as CPA does.
  if (!title) errors.title = 'title_missing';
  else if ([...title].length > TITLE_LIMIT) errors.title = 'title_long';
  if ([...form.details].length > DETAILS_LIMIT) errors.details = 'details_long';
  if (!form.kind) errors.kind = 'kind_missing';

  // Unchanged times keep their seconds, which the inputs do not show.
  const before = edited && timelineFormFrom(edited);
  const start =
    edited && before?.date === form.date && before.time === form.time
      ? edited.start
      : Date.parse(form.time ? `${form.date}T${form.time}` : `${form.date}T00:00:00Z`);
  const limit = new Date(now);
  limit.setFullYear(limit.getFullYear() + 1);
  if (!form.date || Number.isNaN(start)) errors.date = 'date_missing';
  else if (start > limit.getTime()) errors.date = 'date_far';

  let end: number | null = null;
  if (form.ending === 'end') {
    if (edited?.end && before?.endDate === form.endDate && before.endTime === form.endTime)
      end = edited.end;
    else if (form.endTime) end = Date.parse(`${form.endDate}T${form.endTime}`);
    // Without a clock time the event lasts through its last day.
    else end = Date.parse(form.time ? `${form.endDate}T23:59` : `${form.endDate}T00:00:00Z`);
    if (!form.endDate || Number.isNaN(end)) errors.endDate = 'end_missing';
    else if (end < start) errors.endDate = 'end_early';
  }

  const linkUrl = form.linkUrl.trim();
  if (linkUrl && !isWebAddress(linkUrl)) errors.linkUrl = 'link_invalid';
  if (Object.keys(errors).length > 0) return { errors };
  return {
    input: {
      kind: form.kind,
      start,
      end,
      ongoing: form.ending === 'ongoing',
      precision: form.time ? 'exact' : 'day',
      severity: form.severity,
      title,
      details: form.details.trim(),
      subject: { providers: names(form.providers), models: names(form.models) },
      links: [
        ...(linkUrl ? [{ label: form.linkLabel.trim() || linkUrl, url: linkUrl }] : []),
        ...(edited?.links.slice(1) ?? []),
      ],
    },
  };
}
