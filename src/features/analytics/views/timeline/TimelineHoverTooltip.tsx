import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { TimelineEvent, TimelineMark } from '@/types/timeline';
import { TIMELINE_CLASS_META, TIMELINE_CRITICAL_TOKEN } from '../../timeline/eventClasses';
import { changeLines, eventTitle, kindLabel } from '../../timeline/eventText';
import type { TimelineDates } from '../../timeline/timelineDates';
import type { TimelineHover } from '../../timeline/timelineEngine';
import styles from './Timeline.module.scss';

const MARGIN = 10;
const GAP = 8;
const MAX_CHANGES = 3;
const MAX_ITEMS = 4;

function summarizeList(values: readonly string[]): string {
  if (values.length <= MAX_ITEMS) return values.join(', ');
  return `${values.slice(0, MAX_ITEMS).join(', ')} +${values.length - MAX_ITEMS}`;
}

export function TimelineHoverTooltip({
  hover,
  event,
  dates,
  now,
  portalContainer,
}: {
  hover: TimelineHover;
  event: TimelineEvent | undefined;
  dates: TimelineDates;
  now: number;
  portalContainer?: HTMLElement | null;
}) {
  const { t, i18n } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: hover.rect.left,
    top: hover.rect.bottom + GAP,
    ready: false,
  });

  const mark: TimelineMark = hover.mark;
  const { Icon, token } = TIMELINE_CLASS_META[mark.class];
  const color = mark.severity === 'critical' ? TIMELINE_CRITICAL_TOKEN : token;
  const title = event ? eventTitle(t, event) : kindLabel(t, mark.kind);
  const kind = kindLabel(t, mark.kind);
  const precision = event?.precision ?? (mark.dateOnly ? 'day' : 'exact');
  const when = (time: number) =>
    precision === 'day' ? dates.longDay(time, true) : dates.exact(time);
  const end = mark.ongoing ? now : mark.end;
  const timeText = mark.ongoing
    ? `${when(mark.start)} · ${
        mark.start > now
          ? t('analytics.timeline.detail.open_end')
          : t('analytics.timeline.detail.ongoing_for', {
              duration: dates.duration(now - mark.start),
            })
      }`
    : end !== null && end > mark.start
      ? `${when(mark.start)} → ${when(end)} (${dates.duration(end - mark.start)})`
      : when(mark.start);

  const models = event?.subject.models ?? [];
  const providers = event?.subject.providers ?? [];
  const credential = event?.subject.credentialLabel ?? '';
  const changes = event ? changeLines(t, event.changes) : [];
  const statEntries = event?.stats ? Object.entries(event.stats) : [];
  const formatStat = (name: string, value: number) =>
    new Intl.NumberFormat(i18n.language, {
      ...(name.endsWith('_rate') && { style: 'percent' as const }),
      maximumFractionDigits: name.endsWith('_rate') ? 1 : 2,
    }).format(value);

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const { width, height } = box.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = hover.rect.left + hover.rect.width / 2 - width / 2;
    left = Math.max(MARGIN, Math.min(vw - width - MARGIN, left));
    let top = hover.rect.top - height - GAP;
    if (top < MARGIN) {
      top = hover.rect.bottom + GAP;
    }
    top = Math.max(MARGIN, Math.min(vh - height - MARGIN, top));
    setPos({ left: Math.round(left), top: Math.round(top), ready: true });
  }, [hover, event]);

  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      className={styles.hoverTooltip}
      style={{
        left: pos.left,
        top: pos.top,
        opacity: pos.ready ? 1 : 0,
      }}
    >
      <div className={styles.hoverEyebrow} style={{ color: `var(${color})` }}>
        <Icon size={14} />
        <span>{t(`analytics.timeline.classes.${mark.class}`)}</span>
        {mark.severity !== 'info' && (
          <span className={styles.hoverSeverity} data-severity={mark.severity}>
            {t(`analytics.timeline.severities.${mark.severity}`)}
          </span>
        )}
      </div>
      <div className={styles.hoverTitle}>{title}</div>
      {kind !== title && <div className={styles.hoverKind}>{kind}</div>}
      <div className={styles.hoverTime}>{timeText}</div>
      {event?.details && <p className={styles.hoverSummary}>{event.details}</p>}
      {(models.length > 0 || providers.length > 0 || credential || statEntries.length > 0) && (
        <dl className={styles.hoverFacts}>
          {models.length > 0 && (
            <div>
              <dt>{t('analytics.timeline.models')}</dt>
              <dd>{summarizeList(models)}</dd>
            </div>
          )}
          {providers.length > 0 && (
            <div>
              <dt>{t('analytics.timeline.providers')}</dt>
              <dd>{summarizeList(providers)}</dd>
            </div>
          )}
          {credential && (
            <div>
              <dt>{t('analytics.timeline.detail.credential')}</dt>
              <dd>{credential}</dd>
            </div>
          )}
          {statEntries.slice(0, 3).map(([name, value]) => (
            <div key={name}>
              <dt>
                {t(`analytics.timeline.stats.${name}`, {
                  defaultValue: name.replace(/_/g, ' '),
                })}
              </dt>
              <dd>{formatStat(name, value)}</dd>
            </div>
          ))}
        </dl>
      )}
      {changes.length > 0 && (
        <ul className={styles.hoverChanges}>
          {changes.slice(0, MAX_CHANGES).map((line) => (
            <li key={line}>{line}</li>
          ))}
          {changes.length > MAX_CHANGES && (
            <li className={styles.hoverMore}>
              {t('analytics.timeline.markers.more', { count: changes.length - MAX_CHANGES })}
            </li>
          )}
        </ul>
      )}
    </div>,
    portalContainer ?? document.body
  );
}
