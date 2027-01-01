import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { useHeaderActionSlot } from '@/components/layout/headerActionSlot';
import { Button } from '@/components/ui/Button';
import { CanvasControl, CanvasControls } from '@/components/ui/CanvasControls';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { LoadingSpinner } from '@/components/ui/LoadingSpinner';
import {
  IconAlertTriangle,
  IconCalendar,
  IconChevronLeft,
  IconChevronRight,
  IconChevronsRight,
  IconList,
  IconMaximize2,
  IconMinimize2,
  IconMinus,
  IconPlus,
  IconScan,
} from '@/components/ui/icons';
import { isReadOnlyScope } from '@/router/sessionAccess';
import { timelineApi } from '@/services/api/timeline';
import { useAuthStore, useNotificationStore } from '@/stores';
import {
  TIMELINE_CLASSES,
  type TimelineEvent,
  type TimelineIndex,
  type TimelineMark,
} from '@/types/timeline';
import { formatCompactNumber } from '@/utils/format';
import { TIMELINE_CLASS_META } from '../../timeline/eventClasses';
import { eventSubject, eventTitle, kindLabel } from '../../timeline/eventText';
import { createTimelineDates, isRange } from '../../timeline/timelineDates';
import {
  createTimeline,
  type TimelineCallbacks,
  type TimelineEngine,
  type TimelineHover,
  type TimelineLabels,
  type TimelineView,
} from '../../timeline/timelineEngine';
import { useAnalyticsLoad } from '../../useAnalyticsLoad';
import { TimelineEventForm } from './TimelineEventForm';
import { TimelineEventDetails, type TimelineEventState } from './TimelineEventDetails';
import { TimelineHoverTooltip } from './TimelineHoverTooltip';
import type { TimelineResultsHandle } from './TimelineResults';
import { SEARCH_AREA, TimelineSearch } from './TimelineSearch';
import { createEventCache } from './timelineEvents';
import {
  NO_TIMELINE_FILTERS,
  countFilters,
  indexFilters,
  matchesFilters,
  readTimelineFilters,
  toggleValue,
  writeTimelineFilters,
  type TimelineViewFilters,
} from './timelineFilters';
import { CLOSED_PANEL, showsList, stepBack, type TimelinePanel } from './timelinePanel';
import {
  readTimelineSearch,
  readTimelineView,
  writeTimelineSearch,
  writeTimelineView,
  type SavedTimelineView,
} from './timelineStorage';
import styles from './Timeline.module.scss';

/** A smaller difference is a browser bar, not a keyboard. */
const KEYBOARD_HEIGHT = 120;
/** Coming back to the window refreshes only when the last look is at least this old. */
const FOCUS_REFRESH_MS = 15_000;

const setText = (element: HTMLElement | null, text: string) => {
  if (element && element.textContent !== text) element.textContent = text;
};

/** Dialogs and the menus of the filters live outside the full-screen stage. */
const leaveFullscreen = () => {
  if (document.fullscreenElement) void document.exitFullscreen();
};

export function TimelinePage() {
  const { t, i18n } = useTranslation();
  const [params, setParams] = useSearchParams();
  const readOnly = isReadOnlyScope(useAuthStore((state) => state.scope));
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const headerSlot = useHeaderActionSlot();
  const dates = useMemo(() => createTimelineDates(i18n.language), [i18n.language]);

  // ---------- Filters and the focused event live in the URL ----------

  const rawSearch = params.toString();
  const [restoredSearch, setRestoredSearch] = useState(() =>
    rawSearch ? '' : readTimelineSearch()
  );
  const effectiveParams = useMemo(
    () => (rawSearch ? params : new URLSearchParams(restoredSearch)),
    [params, rawSearch, restoredSearch]
  );
  useEffect(() => {
    if (!rawSearch && restoredSearch) {
      setRestoredSearch('');
      setParams(new URLSearchParams(restoredSearch), { replace: true });
    }
  }, [rawSearch, restoredSearch, setParams]);

  // Opening an event changes the URL as well; the filters stay the same object then.
  const filterSearch = writeTimelineFilters(readTimelineFilters(effectiveParams), '').toString();
  const filters = useMemo(
    () => readTimelineFilters(new URLSearchParams(filterSearch)),
    [filterSearch]
  );
  const linkedId = effectiveParams.get('event') ?? '';
  const linkedRef = useRef(linkedId);
  const writeUrl = useCallback(
    (next: TimelineViewFilters, eventId: string) => {
      linkedRef.current = eventId;
      setRestoredSearch('');
      const serialized = writeTimelineFilters(next, eventId);
      writeTimelineSearch(serialized.toString());
      setParams(serialized, { replace: true });
    },
    [setParams]
  );
  const setFilters = useCallback(
    (next: TimelineViewFilters) => writeUrl(next, linkedRef.current),
    [writeUrl]
  );

  // ---------- Data ----------

  const queryKey = JSON.stringify(indexFilters(filters));
  const load = useAnalyticsLoad<{ index: TimelineIndex; key: string }>(
    async () => ({ index: await timelineApi.index(JSON.parse(queryKey)), key: queryKey }),
    `timeline:${queryKey}`
  );
  const index = load.data?.index;
  const now = load.lastUpdatedAt?.getTime() ?? 0;
  const { refresh } = load;
  const updatedRef = useRef(now);
  useEffect(() => {
    updatedRef.current = now;
  }, [now]);
  useEffect(() => {
    const onFocus = () => {
      if (Date.now() - updatedRef.current > FOCUS_REFRESH_MS) void refresh();
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [refresh]);

  const marks = useMemo(
    () => index?.marks.filter((mark) => matchesFilters(mark, filters)) ?? [],
    [index, filters]
  );
  const classCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const mark of index?.marks ?? [])
      if (matchesFilters(mark, { classes: [], severities: filters.severities }))
        counts.set(mark.class, (counts.get(mark.class) ?? 0) + 1);
    return counts;
  }, [index, filters.severities]);
  const [cache] = useState(createEventCache);
  const [cacheVersion, setCacheVersion] = useState(0);
  const [hovered, setHovered] = useState<TimelineHover | null>(null);
  /** Stands in for the server's answer until there is one. */
  const [openedAt] = useState(Date.now);

  // ---------- Panels ----------

  const [panel, setPanel] = useState<TimelinePanel>({ ...CLOSED_PANEL, eventId: linkedId });
  const { eventId } = panel;
  const changePanel = useCallback((change: Partial<TimelinePanel>) => {
    if (change.filtersOpen) leaveFullscreen();
    setPanel((current) => ({ ...current, ...change }));
  }, []);
  const [detail, setDetail] = useState<TimelineEventState>('loading');
  const [detailAttempt, setDetailAttempt] = useState(0);
  /** Set when details open with the keyboard or from a row that they replace. */
  const [takeFocus, setTakeFocus] = useState(false);
  const [selectedId, setSelectedId] = useState(linkedId);
  /** The filters leave events, but none of them is in the free part of the view. */
  const [outOfView, setOutOfView] = useState(false);
  const [form, setForm] = useState<{ event: TimelineEvent | null } | null>(null);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  /** Holds what the page header does while full screen hides that. */
  const [stageActions, setStageActions] = useState<HTMLElement | null>(null);

  const stageRef = useRef<HTMLElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const overviewRef = useRef<HTMLDivElement>(null);
  const iconsRef = useRef<HTMLDivElement>(null);
  const rangeRef = useRef<HTMLParagraphElement>(null);
  const countRef = useRef<HTMLSpanElement>(null);
  const noteRef = useRef<HTMLSpanElement>(null);
  const liveRef = useRef<HTMLParagraphElement>(null);
  const zoomInRef = useRef<HTMLButtonElement>(null);
  const zoomOutRef = useRef<HTMLButtonElement>(null);
  const engineRef = useRef<TimelineEngine | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const resultsRef = useRef<TimelineResultsHandle>(null);
  /** Where the focus was before it came to the search. */
  const originRef = useRef<Element | null>(null);
  /** The row whose details are open. */
  const rowRef = useRef('');

  const openEvent = (id: string, row = '') => {
    rowRef.current = row;
    setTakeFocus(row !== '' || document.activeElement?.matches(':focus-visible') === true);
    setSelectedId(id);
    writeUrl(filters, id);
    changePanel({ eventId: id, collapsed: false });
  };
  const leaveSearch = () => {
    const origin = originRef.current;
    const target = origin instanceof HTMLElement && origin.isConnected ? origin : hostRef.current;
    target?.focus({ preventScroll: true });
  };
  const closeEvent = () => {
    writeUrl(filters, '');
    changePanel({ eventId: '' });
    if (!rowRef.current || !resultsRef.current?.focus(rowRef.current)) leaveSearch();
  };

  // A link followed while the page is open: show that event as well.
  useEffect(() => {
    if (linkedId === linkedRef.current) return;
    linkedRef.current = linkedId;
    setSelectedId(linkedId);
    changePanel({ eventId: linkedId, collapsed: false });
    if (linkedId) engineRef.current?.flyTo(linkedId);
  }, [linkedId, changePanel]);

  useEffect(() => {
    if (!eventId) return;
    const known = cache.get(eventId);
    setDetail(known ?? 'loading');
    const controller = new AbortController();
    timelineApi.get(eventId, controller.signal).then(
      (event) => {
        if (controller.signal.aborted) return;
        cache.put([event], index?.revision ?? '');
        setDetail(event);
      },
      (error: Error & { status?: number }) => {
        if (controller.signal.aborted) return;
        if (error.status === 404) setDetail('missing');
        else if (!known) setDetail({ error: error.message });
      }
    );
    return () => controller.abort();
  }, [eventId, detailAttempt, cache, index?.revision]);

  // ---------- Canvas ----------

  const labels = useMemo<TimelineLabels>(() => {
    const cardTime = (mark: TimelineMark) => {
      const time = dates.moment(mark.start, mark.dateOnly);
      return mark.ongoing ? t('analytics.timeline.since', { time }) : time;
    };
    const spoken = (mark: TimelineMark, title: string) =>
      [
        title,
        t(`analytics.timeline.classes.${mark.class}`),
        mark.severity === 'info' ? '' : t(`analytics.timeline.severities.${mark.severity}`),
        cardTime(mark),
      ]
        .filter(Boolean)
        .join(', ');
    return {
      card: (mark) => {
        const event = cache.get(mark.id);
        const kind = kindLabel(t, mark.kind);
        const length =
          mark.end !== null && isRange(mark) ? `, ${dates.duration(mark.end - mark.start)}` : '';
        if (!event)
          return {
            title: kind,
            kind: '',
            time: cardTime(mark) + length,
            name: spoken(mark, kind),
          };
        // The subject alone says what it is about when the kind follows on the next line.
        const subject = event.origin === 'automatic' || !event.title ? eventSubject(t, event) : '';
        const title = subject || eventTitle(t, event);
        return {
          title,
          kind: title === kind ? '' : kind,
          time: cardTime(mark) + (title === kind ? length : ''),
          name: spoken(mark, eventTitle(t, event)),
        };
      },
      merged: ({ first, last, count, classes: amounts, critical }) => {
        const days = dates.days(first.start, last.start, first.dateOnly && last.dateOnly);
        const classes = TIMELINE_CLASSES.flatMap((name, at) =>
          amounts[at] > 0 ? [`${t(`analytics.timeline.classes.${name}`)} ${amounts[at]}`] : []
        );
        if (critical > 0)
          classes.push(`${t('analytics.timeline.severities.critical')} ${critical}`);
        return {
          dates: days,
          name: t('analytics.timeline.merged_name', {
            count,
            dates: days,
            classes: classes.join(', '),
          }),
          list: t('analytics.timeline.merged_list', { count, dates: days }),
        };
      },
      count: formatCompactNumber,
      duration: dates.roughly,
      tick: dates.tick,
      day: dates.day,
      now: t('analytics.timeline.now'),
      recorded: (sources) => {
        const names = sources.map((name) =>
          t(`analytics.timeline.sources.${name}`, { defaultValue: name })
        );
        const listed = names.length > 3 ? names.slice(0, 2) : names;
        return t(
          names.length > 3
            ? 'analytics.timeline.recorded_more'
            : 'analytics.timeline.recorded_from',
          { sources: listed.join(', '), count: names.length - listed.length }
        );
      },
    };
  }, [cache, dates, t]);

  const latestViewRef = useRef<SavedTimelineView | null>(null);
  const viewSaveTimerRef = useRef<number>(0);
  const activeFilters = countFilters(filters);
  const filtered = activeFilters > 0 || filters.classes.length > 0;
  const showView = (view: TimelineView) => {
    latestViewRef.current = { zoom: view.zoom, center: view.center, fitted: view.fitted };
    if (!viewSaveTimerRef.current) {
      viewSaveTimerRef.current = window.setTimeout(() => {
        viewSaveTimerRef.current = 0;
        if (latestViewRef.current) writeTimelineView(latestViewRef.current);
      }, 250);
    }
    setText(rangeRef.current, dates.days(view.from, view.to));
    setText(
      countRef.current,
      t('analytics.timeline.in_view', {
        count: marks.length,
        shown: view.count.toLocaleString(i18n.language),
        total: marks.length.toLocaleString(i18n.language),
      })
    );
    const waiting = view.unrecorded[view.unrecorded.length - 1];
    setText(
      noteRef.current,
      waiting?.since
        ? t('analytics.timeline.partly_recorded', { date: dates.day(waiting.since) })
        : ''
    );
    setOutOfView(filtered && view.count === 0);
    if (zoomInRef.current) zoomInRef.current.disabled = !view.canZoomIn;
    if (zoomOutRef.current) zoomOutRef.current.disabled = !view.canZoomOut;
  };

  /** Loads full events for cards, or for the event the keyboard is on. */
  const loadEvents = async (wanted: TimelineMark[]) => {
    if (!index) return;
    const places = new Map(index.marks.map((mark, at) => [mark.id, at]));
    const arrived = await cache.load(
      index.marks,
      (id) => places.get(id) ?? -1,
      wanted,
      indexFilters(filters),
      index.revision
    );
    if (arrived) {
      setCacheVersion((value) => value + 1);
      engineRef.current?.refreshCards();
    }
  };

  const callbacks: TimelineCallbacks = {
    onOpen: openEvent,
    onList: (only) => {
      rowRef.current = '';
      changePanel({ span: only, eventId: '', filtersOpen: false, collapsed: false });
    },
    onView: showView,
    onNeed: (wanted) => void loadEvents(wanted),
    onFocus: (group) => {
      const { first, count } = group;
      setSelectedId(first.id);
      // With details open, stepping goes through the events themselves.
      if (eventId && count === 1) openEvent(first.id);
      const say = () =>
        setText(liveRef.current, count === 1 ? labels.card(first).name : labels.merged(group).name);
      if (count > 1 || cache.get(first.id)) say();
      else void loadEvents([first]).then(say);
    },
    onHover: (next) => {
      setHovered(next);
      if (next && !cache.get(next.mark.id)) void loadEvents([next.mark]);
    },
  };
  // The engine lives as long as the page; it always calls the latest closures.
  const callbacksRef = useRef(callbacks);
  const labelsRef = useRef(labels);
  useEffect(() => {
    callbacksRef.current = callbacks;
  });

  useEffect(() => {
    const host = hostRef.current;
    const overview = overviewRef.current;
    const icons = iconsRef.current;
    if (!host || !overview || !icons) return;
    const engine = createTimeline({
      host,
      overview,
      icons,
      styles,
      labels: labelsRef.current,
      initialView: readTimelineView(),
      callbacks: {
        onOpen: (id) => callbacksRef.current.onOpen(id),
        onList: (only) => callbacksRef.current.onList(only),
        onView: (view) => callbacksRef.current.onView(view),
        onNeed: (wanted) => callbacksRef.current.onNeed(wanted),
        onFocus: (group) => callbacksRef.current.onFocus(group),
        onHover: (next) => callbacksRef.current.onHover?.(next),
      },
    });
    engineRef.current = engine;
    if (linkedRef.current) engine.flyTo(linkedRef.current);
    return () => {
      if (viewSaveTimerRef.current) {
        window.clearTimeout(viewSaveTimerRef.current);
        viewSaveTimerRef.current = 0;
      }
      if (latestViewRef.current) writeTimelineView(latestViewRef.current);
      engine.destroy();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    labelsRef.current = labels;
    engineRef.current?.refreshCards(labels);
  }, [labels]);

  const coverage = index?.coverage;
  useEffect(() => {
    if (coverage) engineRef.current?.setData({ marks, coverage, now, filtered });
  }, [marks, coverage, now, filtered]);

  const searchable = index !== undefined && (index.marks.length > 0 || filtered);
  const listed = showsList(panel, filters);
  const hasBody = listed || panel.filtersOpen || eventId !== '';
  useEffect(() => {
    engineRef.current?.setCovers(bodyRef.current ? [bodyRef.current] : []);
  }, [hasBody, searchable]);

  // A phone's keyboard covers the bottom of the page without making it smaller.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const measure = () => {
      const hidden = window.innerHeight - viewport.height - viewport.offsetTop;
      const keyboard = viewport.scale === 1 && hidden > KEYBOARD_HEIGHT ? hidden : 0;
      const stage = stageRef.current;
      stage?.style.setProperty('--keyboard', `${Math.round(keyboard)}px`);
      stage?.toggleAttribute('data-keyboard', keyboard > 0);
    };
    measure();
    viewport.addEventListener('resize', measure);
    viewport.addEventListener('scroll', measure);
    return () => {
      viewport.removeEventListener('resize', measure);
      viewport.removeEventListener('scroll', measure);
    };
  }, []);

  const onKey = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (document.querySelector('[aria-modal="true"]')) return;
    const target = event.target as HTMLElement;
    // On keyboards without a slash of their own, the key at its place does the same.
    const slash = event.key === '/' || (event.code === 'Slash' && !/^[\x20-\x7e]$/.test(event.key));
    if (slash && !target.closest('input, textarea, select, [contenteditable]')) {
      event.preventDefault();
      inputRef.current?.focus();
      inputRef.current?.select();
      return;
    }
    if (event.key !== 'Escape') return;
    const inside = target.closest(SEARCH_AREA) !== null;
    if (!inside && !hasBody) return;
    event.preventDefault();
    if (eventId) {
      closeEvent();
      return;
    }
    const step = stepBack(panel, filters);
    setPanel(step.panel);
    // The class chips stay as they are: they are on the canvas, not in the search.
    if (step.clear) setFilters({ ...NO_TIMELINE_FILTERS, classes: filters.classes });
    if (step.panel.collapsed) inputRef.current?.focus();
    else leaveSearch();
  };
  const onKeyRef = useRef(onKey);
  useEffect(() => {
    onKeyRef.current = onKey;
  });
  useEffect(() => {
    const listener = (event: KeyboardEvent) => onKeyRef.current(event);
    document.addEventListener('keydown', listener);
    return () => document.removeEventListener('keydown', listener);
  }, []);

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === stageRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  // ---------- Editing ----------

  const onSaved = (event: TimelineEvent) => {
    cache.put([event], '');
    setForm(null);
    setDetail(event);
    setSelectedId(event.id);
    changePanel({ eventId: event.id, collapsed: false });
    showNotification(t('analytics.timeline.form.saved'), 'success');
    writeUrl(filters, event.id);
    // It appears with the next index, and the view moves to it then.
    engineRef.current?.flyTo(event.id);
    void refresh();
  };

  const onDelete = (event: TimelineEvent) => {
    leaveFullscreen();
    showConfirmation({
      title: t('analytics.timeline.delete_title'),
      message: t('analytics.timeline.delete_message', { title: event.title }),
      confirmText: t('common.delete'),
      variant: 'danger',
      onConfirm: async () => {
        try {
          await timelineApi.remove(event.id);
        } catch (caught) {
          showNotification(
            t('analytics.timeline.delete_failed', {
              message: caught instanceof Error ? caught.message : String(caught),
            }),
            'error'
          );
          return;
        }
        cache.remove(event.id);
        engineRef.current?.setActive('');
        setSelectedId('');
        changePanel({ eventId: '' });
        writeUrl(filters, '');
        showNotification(t('analytics.timeline.deleted'), 'success');
        await refresh();
      },
    });
  };

  // ---------- Render ----------

  // An index loaded for other filters stays in view while the new one is on its way.
  const settled = load.data?.key === queryKey;
  /** Without any event at all there is no timeline; without a match there still is. */
  const nothing = index !== undefined && marks.length === 0 && !filtered;

  const addEvent = !readOnly && index && (
    <CanvasControl
      label={t('analytics.timeline.add_event')}
      aria-haspopup="dialog"
      onClick={() => {
        leaveFullscreen();
        setForm({ event: null });
      }}
    >
      <IconPlus size={18} />
    </CanvasControl>
  );

  return (
    <>
      <section
        ref={stageRef}
        className={styles.stage}
        aria-label={t('analytics.page_title_timeline')}
        data-empty={nothing || !index}
      >
        <div
          ref={hostRef}
          className={styles.host}
          role="application"
          tabIndex={nothing || !index ? -1 : 0}
          aria-label={t('analytics.timeline.canvas_label')}
          aria-describedby="timeline-keys"
        />
        <p id="timeline-keys" className={styles.srOnly}>
          {t('analytics.timeline.canvas_keys')}
        </p>
        <p ref={liveRef} className={styles.srOnly} aria-live="polite" />

        <div className={styles.hud} hidden={nothing || !index}>
          <p ref={rangeRef} className={styles.range} />
          <span ref={countRef} />
          <span ref={noteRef} className={styles.recordedNote} />
        </div>
        <p className={styles.status} role="status">
          {load.error && index
            ? t('analytics.timeline.stale', { time: dates.clock(now) })
            : index && !settled
              ? t('analytics.timeline.filtering')
              : ''}
        </p>

        <CanvasControls label={t('analytics.timeline.controls')} className={styles.controls}>
          <CanvasControl
            label={t('analytics.timeline.previous')}
            onClick={() => engineRef.current?.step(-1)}
          >
            <IconChevronLeft size={16} />
          </CanvasControl>
          <CanvasControl
            label={t('analytics.timeline.next')}
            onClick={() => engineRef.current?.step(1)}
          >
            <IconChevronRight size={16} />
          </CanvasControl>
          <CanvasControl
            ref={zoomOutRef}
            label={t('analytics.timeline.zoom_out')}
            onClick={() => engineRef.current?.zoomBy(1 / 1.8)}
          >
            <IconMinus size={16} />
          </CanvasControl>
          <CanvasControl
            ref={zoomInRef}
            label={t('analytics.timeline.zoom_in')}
            onClick={() => engineRef.current?.zoomBy(1.8)}
          >
            <IconPlus size={16} />
          </CanvasControl>
          <CanvasControl
            label={t('analytics.timeline.whole')}
            onClick={() => engineRef.current?.fit()}
          >
            <IconScan size={16} />
          </CanvasControl>
          <CanvasControl
            label={t('analytics.timeline.go_now')}
            onClick={() => engineRef.current?.goToNow()}
          >
            <IconChevronsRight size={16} />
          </CanvasControl>
          <JumpToDate
            open={jumpOpen}
            setOpen={setJumpOpen}
            onJump={(time) => engineRef.current?.goTo(time)}
          />
          {typeof document !== 'undefined' && document.fullscreenEnabled && (
            <CanvasControl
              label={t(
                fullscreen
                  ? 'analytics.timeline.exit_full_screen'
                  : 'analytics.timeline.full_screen'
              )}
              onClick={() => {
                if (document.fullscreenElement) void document.exitFullscreen();
                else void stageRef.current?.requestFullscreen?.();
              }}
            >
              {fullscreen ? <IconMinimize2 size={15} /> : <IconMaximize2 size={15} />}
            </CanvasControl>
          )}
        </CanvasControls>
        {fullscreen && (
          <div ref={setStageActions} className={styles.stageActions}>
            {addEvent}
          </div>
        )}

        {index && (
          <div
            className={styles.chips}
            role="group"
            aria-label={t('analytics.timeline.class')}
            hidden={index.marks.length === 0}
          >
            {TIMELINE_CLASSES.map((name) => {
              const { Icon, token } = TIMELINE_CLASS_META[name];
              const count = classCounts.get(name) ?? 0;
              const title = t(`analytics.timeline.classes.${name}`);
              return (
                <button
                  key={name}
                  type="button"
                  className={styles.chip}
                  aria-pressed={filters.classes.length === 0 || filters.classes.includes(name)}
                  aria-label={t('analytics.timeline.class_count', { name: title, count })}
                  title={title}
                  onClick={() =>
                    setFilters({
                      ...filters,
                      classes: toggleValue(filters.classes, name, TIMELINE_CLASSES),
                    })
                  }
                >
                  <Icon size={14} style={{ color: `var(${token})` }} />
                  <span className={styles.chipName}>{title}</span>
                  <span className={styles.chipCount}>{formatCompactNumber(count)}</span>
                </button>
              );
            })}
          </div>
        )}
        {/* Everything it does is on the keys and buttons too. */}
        <div ref={overviewRef} className={styles.overview} aria-hidden="true" />

        {index &&
          filtered &&
          settled &&
          (marks.length > 0 ? outOfView : !listed || panel.collapsed) && (
            <div className={styles.hint} role="status">
              <span>
                {t(
                  marks.length === 0
                    ? 'analytics.timeline.no_match'
                    : 'analytics.timeline.search.out_of_view'
                )}
              </span>
              {marks.length > 0 && (
                <button type="button" onClick={() => engineRef.current?.fitEvents()}>
                  {t('analytics.timeline.search.show_matches', { count: marks.length })}
                </button>
              )}
            </div>
          )}
        {searchable && (
          <TimelineSearch
            target={fullscreen ? stageActions : headerSlot}
            bodyRef={bodyRef}
            inputRef={inputRef}
            resultsRef={resultsRef}
            panel={panel}
            filters={filters}
            marks={marks}
            settled={settled}
            error={settled ? '' : load.error}
            dates={dates}
            labels={labels}
            cache={cache}
            coverage={index?.coverage ?? []}
            names={index}
            selectedId={selectedId}
            onPanel={changePanel}
            onFilters={setFilters}
            onEnter={(from) => {
              originRef.current = from;
            }}
            onNeed={(wanted) => void loadEvents(wanted)}
            onPoint={(id) => engineRef.current?.pointAt(id)}
            onSelect={(id) => {
              engineRef.current?.pointAt('');
              engineRef.current?.flyTo(id);
              openEvent(id, id);
            }}
            onZoom={(only) => engineRef.current?.zoomTo(only.start, only.end)}
            onRetry={() => void refresh()}
            details={
              <TimelineEventDetails
                key={eventId}
                state={detail}
                dates={dates}
                now={now || openedAt}
                canEdit={!readOnly}
                listed={listed}
                takeFocus={takeFocus}
                onBack={closeEvent}
                onRetry={() => setDetailAttempt((value) => value + 1)}
                onEdit={(event) => {
                  leaveFullscreen();
                  setForm({ event });
                }}
                onDelete={onDelete}
              />
            }
          />
        )}

        {(nothing || !index) && (
          <div className={styles.notice}>
            {!index && load.error ? (
              <EmptyState
                title={t('analytics.timeline.failed_title')}
                description={load.error}
                action={
                  <Button variant="secondary" size="sm" onClick={() => void refresh()}>
                    {t('common.retry')}
                  </Button>
                }
              />
            ) : !index ? (
              <span className={styles.loading} role="status">
                <LoadingSpinner size={18} />
                {t('analytics.timeline.loading')}
              </span>
            ) : (
              <EmptyState
                title={t('analytics.timeline.empty')}
                description={t('analytics.timeline.empty_hint')}
                action={
                  readOnly ? undefined : (
                    <Button size="sm" onClick={() => setForm({ event: null })}>
                      {t('analytics.timeline.add_event')}
                    </Button>
                  )
                }
              />
            )}
          </div>
        )}

        <div ref={iconsRef} hidden>
          {TIMELINE_CLASSES.map((name) => {
            const { Icon } = TIMELINE_CLASS_META[name];
            return (
              <span key={name} data-icon={name}>
                <Icon size={16} />
              </span>
            );
          })}
          <span data-icon="critical">
            <IconAlertTriangle size={16} />
          </span>
          <span data-icon="list">
            <IconList size={16} />
          </span>
        </div>
      </section>

      {headerSlot && !fullscreen && createPortal(addEvent, headerSlot)}

      {hovered && (
        <TimelineHoverTooltip
          key={`${hovered.mark.id}:${cacheVersion}`}
          hover={hovered}
          event={cache.get(hovered.mark.id)}
          dates={dates}
          now={now || openedAt}
          portalContainer={fullscreen ? document.fullscreenElement : null}
        />
      )}

      {!readOnly && index && (
        <TimelineEventForm
          open={form !== null}
          event={form?.event ?? null}
          kinds={index.kinds}
          onClose={() => setForm(null)}
          onSaved={onSaved}
        />
      )}
    </>
  );
}

function JumpToDate({
  open,
  setOpen,
  onJump,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  onJump: (time: number) => void;
}) {
  const { t } = useTranslation();
  const [date, setDate] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const time = Date.parse(`${date}T12:00`);
  useEffect(() => {
    if (!open) return;
    const onDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open, setOpen]);
  const close = () => {
    setOpen(false);
    buttonRef.current?.focus();
  };
  return (
    <div ref={rootRef} className={styles.jump}>
      <CanvasControl
        ref={buttonRef}
        label={t('analytics.timeline.jump')}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen(!open)}
      >
        <IconCalendar size={16} />
      </CanvasControl>
      {open && (
        <form
          className={styles.jumpForm}
          role="dialog"
          aria-label={t('analytics.timeline.jump')}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.preventDefault();
            close();
          }}
          onSubmit={(event) => {
            event.preventDefault();
            if (Number.isNaN(time)) return;
            onJump(time);
            close();
          }}
        >
          <Input
            type="date"
            autoFocus
            value={date}
            onChange={(event) => setDate(event.target.value)}
            aria-label={t('analytics.timeline.jump_date')}
          />
          <Button type="submit" size="sm" disabled={Number.isNaN(time)}>
            {t('analytics.timeline.jump_go')}
          </Button>
        </form>
      )}
    </div>
  );
}
