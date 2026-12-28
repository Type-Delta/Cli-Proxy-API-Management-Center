import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { Tooltip } from '@/components/ui/Tooltip';
import type { TimelineEvent } from '@/types/timeline';
import { formatDateTime, formatDateTimeRange } from '../components/analyticsFormatting';
import { TIMELINE_CLASS_META, TIMELINE_CRITICAL_TOKEN } from './eventClasses';
import { changeLines, eventTitle } from './eventText';
import { timelineEventHref, type ChartEventMarkers, type ChartMarkerLayout } from './chartMarkers';
import styles from './ChartMarkerLayer.module.scss';

const colorOf = (event: TimelineEvent) =>
  `var(${event.severity === 'critical' ? TIMELINE_CRITICAL_TOKEN : TIMELINE_CLASS_META[event.class].token})`;

export function ChartMarkerLines({ layout }: { layout: NonNullable<ChartMarkerLayout> }) {
  const colors = new Map<string, typeof layout.bands>();
  for (const band of layout.bands) {
    const color = colorOf(band.event);
    const bands = colors.get(color);
    if (bands) bands.push(band);
    else colors.set(color, [band]);
  }
  return (
    <svg className={styles.lines} aria-hidden="true">
      {[...colors].map(([color, bands]) => (
        <g key={color} fill={color} opacity={0.09}>
          {bands.map(({ left, right, event }) => (
            <rect
              key={event.id}
              x={left}
              y={layout.y}
              width={right - left}
              height={layout.height}
            />
          ))}
        </g>
      ))}
      {layout.clusters.map(({ x, primary, events }) => (
        <line
          key={primary.id}
          x1={x}
          x2={x}
          y1={layout.y}
          y2={layout.y + layout.height}
          stroke={colorOf(primary)}
          strokeOpacity={0.31}
          vectorEffect="non-scaling-stroke"
          // A range already has a band. Keep one guide for single points and mixed clusters.
          visibility={
            events.every((event) => event.ongoing || (event.end ?? event.start) > event.start)
              ? 'hidden'
              : undefined
          }
        />
      ))}
    </svg>
  );
}

type PresentedEvent = {
  id: string;
  title: string;
  time: string;
  color: string;
  changes?: string[];
};
const MAX_CHANGES = 4;

/** Title and time are React text nodes, including titles supplied by event authors. */
export function ChartMarkerDetails({ events, more }: { events: PresentedEvent[]; more?: string }) {
  const { t } = useTranslation();
  return (
    <div className={styles.details} data-chart-event-tooltip="">
      {events.map(({ id, title, time, color, changes = [] }) => (
        <div key={id} className={styles.detail}>
          <i aria-hidden="true" style={{ backgroundColor: color }} />
          <div>
            <strong>{title}</strong>
            <small>{time}</small>
            {changes.slice(0, MAX_CHANGES).map((change) => (
              <span key={change}>{change}</span>
            ))}
            {changes.length > MAX_CHANGES && (
              <small>
                {t('analytics.timeline.markers.more', { count: changes.length - MAX_CHANGES })}
              </small>
            )}
          </div>
        </div>
      ))}
      {more && <small>{more}</small>}
    </div>
  );
}

export function ChartMarkerHandles({
  layout,
  timeZone,
  labelClearance = 0,
  onEnter,
}: {
  layout: NonNullable<ChartMarkerLayout>;
  timeZone?: string;
  labelClearance?: number;
  onEnter: () => void;
}) {
  const { t, i18n } = useTranslation();
  const touch = useRef(false);
  const locale = i18n.resolvedLanguage;
  const timeOf = ({ start, end, ongoing, precision }: TimelineEvent) => {
    const range = (from: number, to: number) =>
      formatDateTimeRange(from, to, locale, timeZone, precision === 'day');
    return ongoing
      ? t('analytics.timeline.markers.ongoing', { start: range(start, start) })
      : range(start, Math.max(start, end ?? start));
  };
  return (
    <div className={styles.handles}>
      {layout.clusters.map(({ x, events, primary }) => {
        const title = eventTitle(t, primary);
        const ordered = [primary, ...events.filter((event) => event !== primary)];
        return (
          <Tooltip
            key={primary.id}
            delay={0}
            pinOnClick
            content={
              <ChartMarkerDetails
                events={ordered.slice(0, 6).map((event) => ({
                  id: event.id,
                  title: eventTitle(t, event),
                  time: timeOf(event),
                  color: colorOf(event),
                  changes: changeLines(t, event.changes),
                }))}
                more={
                  events.length > 6
                    ? t('analytics.timeline.markers.more', {
                        defaultValue: 'and {{count}} more',
                        count: events.length - 6,
                      })
                    : undefined
                }
              />
            }
          >
            <a
              className={styles.handle}
              data-timeline-marker=""
              href={timelineEventHref(primary.id)}
              style={{
                left: Math.min(layout.chartWidth - 14, Math.max(14, x)),
                top: Math.max(0, layout.y - 22 - labelClearance),
              }}
              aria-label={
                events.length === 1
                  ? title
                  : t('analytics.timeline.markers.cluster', {
                      defaultValue: '{{count}} events, including {{title}}',
                      count: events.length,
                      title,
                    })
              }
              onPointerEnter={onEnter}
              onFocus={onEnter}
              onPointerDown={(event) => {
                touch.current = event.pointerType === 'touch';
              }}
              onClick={(event) => {
                if (
                  event.detail > 0 &&
                  touch.current &&
                  !event.currentTarget.hasAttribute('aria-describedby')
                ) {
                  event.preventDefault();
                }
              }}
            >
              <span className={styles.badge} style={{ borderColor: colorOf(primary) }}>
                <i style={{ backgroundColor: colorOf(primary) }} />
                {events.length > 1 && <span>{events.length}</span>}
              </span>
            </a>
          </Tooltip>
        );
      })}
    </div>
  );
}

export function ChartEventAlternative({ events, timeZone }: Omit<ChartEventMarkers, 'axis'>) {
  const { t, i18n } = useTranslation();
  return (
    <ul aria-label={t('analytics.timeline.markers.events', { defaultValue: 'Events' })}>
      {events.map((event) => (
        <li key={event.id}>
          {eventTitle(t, event)} · {formatDateTime(event.start, i18n.resolvedLanguage, timeZone)}
        </li>
      ))}
    </ul>
  );
}
