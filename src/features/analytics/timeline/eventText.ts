import type { TFunction } from 'i18next';
import type { TimelineEvent } from '@/types/timeline';

const joined = (names: string[], t: TFunction): string =>
  names.length <= 2
    ? names.join(', ')
    : t('analytics.timeline.names_more', { names: names[0], count: names.length - 1 });

export const kindLabel = (t: TFunction, kind: string): string =>
  t(`analytics.timeline.kinds.${kind.replace('.', '_')}`, { defaultValue: kind });

/** What the event is about: a model, a provider or a credential. Empty when it is CPA itself. */
export function eventSubject(t: TFunction, event: TimelineEvent): string {
  const { models, providers, credentialLabel } = event.subject;
  switch (event.class) {
    case 'market':
      return joined(models, t);
    case 'provider':
      return joined(providers, t);
    case 'cpa':
      return credentialLabel || joined(providers, t);
    default:
      return '';
  }
}

/** One line that names the event: the author's own title, or a translated one for automatic events. */
export function eventTitle(t: TFunction, event: TimelineEvent): string {
  if (event.origin !== 'automatic' && event.title) return event.title;
  const subject = eventSubject(t, event);
  const kind = kindLabel(t, event.kind);
  return subject ? t('analytics.timeline.subject_kind', { subject, kind }) : kind;
}

export const changeField = (t: TFunction, field: string): string =>
  t(`analytics.timeline.fields.${field.replace(/[^a-z0-9]+/gi, '_')}`, {
    defaultValue: field.replace(/_/g, ' '),
  });

/** What an event changed, one short line each: "Tasks: 10 → 20", or only the name of a setting. */
export const changeLines = (t: TFunction, changes: TimelineEvent['changes']): string[] =>
  changes.map(({ field, before, after }) => {
    const name = changeField(t, field);
    // Revisions are too long for a line; the event's own page has them.
    if (Math.max(before.length, after.length) > 40) return name;
    if (before && after) return `${name}: ${before} → ${after}`;
    return before || after ? `${name}: ${after ? '+' : '−'} ${after || before}` : name;
  });
