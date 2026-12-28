import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { TimelineMark } from '@/types/timeline';
import { TIMELINE_CLASS_META, TIMELINE_CRITICAL_TOKEN } from '../../timeline/eventClasses';
import { eventTitle, kindLabel } from '../../timeline/eventText';
import { isRange, type TimelineDates } from '../../timeline/timelineDates';
import type { TimelineLabels } from '../../timeline/timelineEngine';
import type { TimelineEventCache } from './timelineEvents';
import { DAY_ROW, EVENT_ROW, rowsInView, timelineRows } from './timelineRows';
import styles from './Timeline.module.scss';

const NEED_DELAY_MS = 120;

export interface TimelineResultsHandle {
  /** Moves the focus to a row, or to the first one. Says whether there is such a row. */
  focus: (id?: string) => boolean;
}

/**
 * The events as a list, newest first: the same ones as on the canvas, for eyes and for screen
 * readers. Only the rows in view exist; their texts load when they come into view.
 */
export function TimelineResults({
  ref,
  marks,
  listKey,
  hidden,
  selectedId,
  dates,
  labels,
  cache,
  onNeed,
  onPoint,
  onSelect,
  children,
}: {
  ref: Ref<TimelineResultsHandle>;
  /** In time order. */
  marks: TimelineMark[];
  /** A new search starts at the top; a refresh stays where the reader is. */
  listKey: string;
  hidden: boolean;
  selectedId: string;
  dates: TimelineDates;
  labels: TimelineLabels;
  cache: TimelineEventCache;
  onNeed: (marks: TimelineMark[]) => void;
  /** The row under the pointer or with the focus; empty for none. */
  onPoint: (id: string) => void;
  onSelect: (id: string) => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  useSyncExternalStore(cache.subscribe, cache.version);
  const scrollRef = useRef<HTMLDivElement>(null);
  const positionRef = useRef(0);
  const [view, setView] = useState({ top: 0, height: 600 });
  const rows = useMemo(() => timelineRows(marks, dates.dayKey), [marks, dates]);
  const [first, end] = rowsInView(rows, view.top, view.height);

  // A hidden box forgets how far it was scrolled.
  const keyRef = useRef(listKey);
  useLayoutEffect(() => {
    const box = scrollRef.current;
    if (!box || hidden) return;
    if (keyRef.current !== listKey) positionRef.current = 0;
    keyRef.current = listKey;
    box.scrollTop = positionRef.current;
    const measure = () => setView({ top: box.scrollTop, height: box.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(box);
    measure();
    return () => observer.disconnect();
  }, [hidden, listKey]);

  const onNeedRef = useRef(onNeed);
  useEffect(() => {
    onNeedRef.current = onNeed;
  });
  useEffect(() => {
    if (hidden) return;
    const timer = setTimeout(() => {
      const wanted = rows.rows.slice(first, end);
      onNeedRef.current(wanted.flatMap((row) => ('mark' in row ? [row.mark] : [])));
    }, NEED_DELAY_MS);
    return () => clearTimeout(timer);
  }, [rows, first, end, hidden]);

  /** The row that takes the focus once it is drawn. */
  const wantedRef = useRef('');
  useLayoutEffect(() => {
    if (!wantedRef.current || hidden) return;
    const row = scrollRef.current?.querySelector<HTMLElement>(
      `[data-id="${CSS.escape(wantedRef.current)}"]`
    );
    if (!row) return;
    wantedRef.current = '';
    row.focus({ preventScroll: true });
  });
  const focusEvent = (place: number) => {
    const box = scrollRef.current;
    const row = rows.eventRows[place];
    const target = rows.rows[row];
    if (!box || !target || !('mark' in target)) return false;
    wantedRef.current = target.mark.id;
    const top = rows.tops[row] - DAY_ROW;
    const bottom = rows.tops[row] + EVENT_ROW;
    const height = box.clientHeight || view.height;
    let scroll = hidden ? positionRef.current : box.scrollTop;
    if (top < scroll) scroll = Math.max(0, top);
    else if (bottom > scroll + height) scroll = bottom - height;
    positionRef.current = scroll;
    box.scrollTop = scroll;
    // A new object each time, so this renders even when nothing scrolled.
    setView({ top: scroll, height });
    return true;
  };
  useImperativeHandle(ref, () => ({
    focus: (id) =>
      focusEvent(
        id === undefined
          ? 0
          : rows.eventRows.findIndex((row) => {
              const target = rows.rows[row];
              return 'mark' in target && target.mark.id === id;
            })
      ),
  }));

  const onKeyDown = (event: KeyboardEvent) => {
    const place = Number((event.target as HTMLElement).dataset.place);
    if (!place) return;
    const next = {
      ArrowDown: place + 1,
      ArrowUp: place - 1,
      Home: 1,
      End: rows.eventRows.length,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    focusEvent(next - 1);
  };

  return (
    <div
      ref={scrollRef}
      className={styles.results}
      hidden={hidden}
      onScroll={(event) => {
        if (hidden) return;
        const box = event.currentTarget;
        positionRef.current = box.scrollTop;
        setView({ top: box.scrollTop, height: box.clientHeight });
      }}
      onKeyDown={onKeyDown}
      onPointerLeave={() => onPoint('')}
      onBlur={() => onPoint('')}
    >
      <div
        role="list"
        aria-label={t('analytics.timeline.search.results')}
        className={styles.rows}
        style={{ height: rows.tops[rows.rows.length] }}
      >
        {rows.rows.slice(first, end).map((row, offset) => {
          const style: CSSProperties = { top: rows.tops[first + offset] };
          // Every row says its date itself, so the headings are for the eye.
          if ('day' in row)
            return (
              <div key={`day-${row.day}`} className={styles.day} style={style} aria-hidden="true">
                {dates.longDay(row.day, row.dateOnly)}
              </div>
            );
          const { mark, position } = row;
          const event = cache.get(mark.id);
          const { Icon, token } = TIMELINE_CLASS_META[mark.class];
          const color = mark.severity === 'critical' ? TIMELINE_CRITICAL_TOKEN : token;
          return (
            <div
              key={mark.id}
              role="listitem"
              aria-setsize={marks.length}
              aria-posinset={position}
              className={styles.rowPlace}
              style={style}
            >
              <button
                type="button"
                className={styles.row}
                data-id={mark.id}
                data-place={position}
                data-selected={mark.id === selectedId || undefined}
                style={{ ['--event' as string]: `var(${color})` }}
                aria-label={labels.card(mark).name}
                onPointerEnter={() => onPoint(mark.id)}
                onFocus={() => onPoint(mark.id)}
                onClick={() => onSelect(mark.id)}
              >
                <span className={styles.badge}>
                  <Icon size={15} />
                </span>
                <span className={styles.rowText}>
                  <span className={styles.rowTitle}>
                    {event ? eventTitle(t, event) : kindLabel(t, mark.kind)}
                  </span>
                  <span className={styles.rowNote}>
                    {!mark.dateOnly && <span>{dates.clock(mark.start)}</span>}
                    {mark.severity !== 'info' && (
                      <span data-severity={mark.severity}>
                        {t(`analytics.timeline.severities.${mark.severity}`)}
                      </span>
                    )}
                    {mark.ongoing ? (
                      <span>{t('analytics.timeline.ongoing')}</span>
                    ) : (
                      isRange(mark) && (
                        <span>{dates.duration((mark.end ?? mark.start) - mark.start)}</span>
                      )
                    )}
                  </span>
                </span>
              </button>
            </div>
          );
        })}
      </div>
      {children}
    </div>
  );
}
