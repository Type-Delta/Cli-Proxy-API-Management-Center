import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Select';
import {
  IconChevronDown,
  IconChevronUp,
  IconList,
  IconPlus,
  IconSearch,
  IconSlidersHorizontal,
  IconX,
} from '@/components/ui/icons';
import {
  TIMELINE_CLASSES,
  type TimelineCoverage,
  type TimelineIndex,
  type TimelineMark,
} from '@/types/timeline';
import type { TimelineDates } from '../../timeline/timelineDates';
import type { TimelineLabels, TimelineSpan } from '../../timeline/timelineEngine';
import { TimelineResults, type TimelineResultsHandle } from './TimelineResults';
import type { TimelineEventCache } from './timelineEvents';
import {
  NO_TIMELINE_FILTERS,
  TIMELINE_SEVERITIES,
  countFilters,
  toggleValue,
  type TimelineViewFilters,
} from './timelineFilters';
import { showsList, type TimelinePanel } from './timelinePanel';
import styles from './Timeline.module.scss';

const SEARCH_DELAY_MS = 250;

/** Names to offer as filters; missing until the first answer. */
type TimelineNames = Pick<TimelineIndex, 'providers' | 'models'> | undefined;

/**
 * The floating search: a field on the canvas and, below it, the matching events or one event's
 * details. It never blocks the timeline, which shows the same matches.
 */
export function TimelineSearch({
  barRef,
  bodyRef,
  inputRef,
  resultsRef,
  panel,
  filters,
  marks,
  settled,
  error,
  dates,
  labels,
  cache,
  coverage,
  names,
  details,
  selectedId,
  onPanel,
  onFilters,
  onEnter,
  onNeed,
  onPoint,
  onSelect,
  onZoom,
  onRetry,
}: {
  barRef: Ref<HTMLDivElement>;
  bodyRef: Ref<HTMLDivElement>;
  inputRef: RefObject<HTMLInputElement | null>;
  resultsRef: RefObject<TimelineResultsHandle | null>;
  panel: TimelinePanel;
  filters: TimelineViewFilters;
  /** The events on the canvas. */
  marks: TimelineMark[];
  /** False while they still belong to the search before. */
  settled: boolean;
  error: string;
  dates: TimelineDates;
  labels: TimelineLabels;
  cache: TimelineEventCache;
  coverage: TimelineCoverage[];
  names: TimelineNames;
  details: ReactNode;
  selectedId: string;
  onPanel: (change: Partial<TimelinePanel>) => void;
  onFilters: (filters: TimelineViewFilters) => void;
  /** The focus came in from this element. */
  onEnter: (from: Element | null) => void;
  onNeed: (marks: TimelineMark[]) => void;
  onPoint: (id: string) => void;
  onSelect: (id: string) => void;
  onZoom: (span: TimelineSpan) => void;
  onRetry: () => void;
}) {
  const { t } = useTranslation();
  const listButtonRef = useRef<HTMLButtonElement>(null);
  const [draft, setDraft] = useState(filters.search);
  // The field follows the filter when it changes elsewhere, such as "Clear filters".
  const [seenSearch, setSeenSearch] = useState(filters.search);
  if (seenSearch !== filters.search) {
    setSeenSearch(filters.search);
    if (draft.trim() !== filters.search) setDraft(filters.search);
  }
  useEffect(() => {
    if (draft.trim() === filters.search) return;
    const timer = setTimeout(() => {
      onFilters({ ...filters, search: draft.trim() });
      onPanel({ collapsed: false, eventId: '' });
    }, SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
  }, [draft, filters, onFilters, onPanel]);

  const { span, filtersOpen, collapsed, eventId } = panel;
  const active = countFilters(filters) + (filters.classes.length > 0 ? 1 : 0);
  const listed = showsList(panel, filters);
  const open = !collapsed && !eventId;
  const listOpen = listed && open;
  const events = span
    ? marks.filter((mark) => mark.start >= span.start && mark.start <= span.end)
    : marks;
  const total = t('analytics.timeline.search.count', { count: events.length });

  const change = (next: TimelineViewFilters) => {
    onFilters(next);
    // Chosen in here, a filter always comes with its results.
    onPanel({ all: true });
  };

  return (
    <div
      className={styles.search}
      role="search"
      aria-label={t('analytics.timeline.search.label')}
      onFocus={(event: FocusEvent<HTMLDivElement>) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onEnter(event.relatedTarget);
      }}
    >
      <div ref={barRef} className={styles.searchBar}>
        <IconSearch size={16} />
        <input
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          spellCheck={false}
          value={draft}
          placeholder={t('analytics.timeline.search.placeholder')}
          aria-label={t('analytics.timeline.search.placeholder')}
          aria-keyshortcuts="/"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' && resultsRef.current?.focus()) event.preventDefault();
            // Puts a phone's keyboard away, which leaves room for the results.
            if (event.key === 'Enter') event.currentTarget.blur();
          }}
        />
        {draft && (
          <button
            type="button"
            className={styles.control}
            aria-label={t('analytics.timeline.search.clear')}
            title={t('analytics.timeline.search.clear')}
            onClick={() => {
              setDraft('');
              onFilters({ ...filters, search: '' });
              inputRef.current?.focus();
            }}
          >
            <IconX size={15} />
          </button>
        )}
        <button
          type="button"
          className={styles.control}
          aria-expanded={filtersOpen && open}
          aria-label={
            active > 0
              ? t('analytics.timeline.filters_active', { count: active })
              : t('analytics.timeline.filters')
          }
          title={t('analytics.timeline.filters')}
          onClick={() =>
            onPanel({ filtersOpen: !(filtersOpen && open), collapsed: false, eventId: '' })
          }
        >
          <span className={styles.toolIcon} data-active={active > 0 || undefined}>
            <IconSlidersHorizontal size={16} />
          </span>
        </button>
        <button
          ref={listButtonRef}
          type="button"
          className={styles.control}
          aria-expanded={listOpen}
          aria-label={t('analytics.timeline.search.all')}
          title={t('analytics.timeline.search.all')}
          onClick={() => {
            if (!listOpen) onPanel({ all: panel.all || !listed, collapsed: false, eventId: '' });
            else if (countFilters(filters) > 0) onPanel({ collapsed: true });
            else onPanel({ all: false, span: null });
          }}
        >
          <IconList size={16} />
        </button>
      </div>

      <p className={styles.srOnly} role="status">
        {listed && settled ? total : ''}
      </p>

      {(listed || filtersOpen || eventId) && (
        <div ref={bodyRef} className={styles.panel} data-collapsed={collapsed || undefined}>
          {eventId && !collapsed && details}
          {!eventId && filtersOpen && open && (
            <Filters
              filters={filters}
              names={names}
              active={active}
              onFilters={change}
              onPanel={onPanel}
            />
          )}
          {!eventId && listed && (
            <div className={styles.panelHead}>
              <span className={styles.total}>
                {settled || error ? total : t('analytics.timeline.filtering')}
              </span>
              {span && (
                <span className={styles.spanChip}>
                  {dates.days(span.start, span.end, span.dateOnly)}
                  <button
                    type="button"
                    aria-label={t('analytics.timeline.search.any_date')}
                    title={t('analytics.timeline.search.any_date')}
                    onClick={() => {
                      onPanel({ span: null, all: true });
                      inputRef.current?.focus();
                    }}
                  >
                    <IconX size={13} />
                  </button>
                </span>
              )}
              <span className={styles.headActions}>
                {span?.apart && open && (
                  <button
                    type="button"
                    className={styles.control}
                    aria-label={t('analytics.timeline.zoom_in_here')}
                    title={t('analytics.timeline.zoom_in_here')}
                    onClick={() => onZoom(span)}
                  >
                    <IconPlus size={15} />
                  </button>
                )}
                <button
                  type="button"
                  className={styles.control}
                  aria-expanded={!collapsed}
                  aria-label={t(
                    collapsed
                      ? 'analytics.timeline.search.expand'
                      : 'analytics.timeline.search.collapse'
                  )}
                  title={t(
                    collapsed
                      ? 'analytics.timeline.search.expand'
                      : 'analytics.timeline.search.collapse'
                  )}
                  onClick={() => {
                    onPanel({ collapsed: !collapsed });
                    // On a phone this button goes away with the list.
                    if (!collapsed) listButtonRef.current?.focus();
                  }}
                >
                  {collapsed ? <IconChevronDown size={16} /> : <IconChevronUp size={16} />}
                </button>
              </span>
            </div>
          )}
          {error && listOpen && (
            <div className={`error-box ${styles.listError}`} role="alert">
              <span>{t('analytics.timeline.load_failed', { message: error })}</span>
              <Button size="sm" variant="secondary" onClick={onRetry}>
                {t('common.retry')}
              </Button>
            </div>
          )}
          {listed && settled && events.length === 0 && open && (
            <div className={styles.none}>
              <span>
                {t(active > 0 ? 'analytics.timeline.no_match' : 'analytics.timeline.empty')}
              </span>
              {active > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    onFilters(NO_TIMELINE_FILTERS);
                    inputRef.current?.focus();
                  }}
                >
                  {t('analytics.timeline.clear_filters')}
                </Button>
              )}
            </div>
          )}
          {listed && (
            <TimelineResults
              ref={resultsRef}
              marks={events}
              listKey={JSON.stringify([filters, span])}
              hidden={!open || events.length === 0}
              selectedId={selectedId}
              dates={dates}
              labels={labels}
              cache={cache}
              onNeed={onNeed}
              onPoint={onPoint}
              onSelect={onSelect}
            >
              {active === 0 && !span && <Coverage coverage={coverage} dates={dates} />}
            </TimelineResults>
          )}
        </div>
      )}
    </div>
  );
}

function Coverage({ coverage, dates }: { coverage: TimelineCoverage[]; dates: TimelineDates }) {
  const { t } = useTranslation();
  const since = coverage.flatMap((item) => (item.since ? [{ ...item, since: item.since }] : []));
  if (since.length === 0) return null;
  return (
    <section className={styles.coverage}>
      <h3>{t('analytics.timeline.coverage_title')}</h3>
      <p>{t('analytics.timeline.coverage_hint')}</p>
      <dl>
        {since.map((item) => (
          <div key={item.source}>
            <dt>{t(`analytics.timeline.sources.${item.source}`, { defaultValue: item.source })}</dt>
            <dd>{dates.moment(item.since, item.source === 'published')}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

function Filters({
  filters,
  names,
  active,
  onFilters,
  onPanel,
}: {
  filters: TimelineViewFilters;
  names: TimelineNames;
  active: number;
  onFilters: (filters: TimelineViewFilters) => void;
  onPanel: (change: Partial<TimelinePanel>) => void;
}) {
  const { t } = useTranslation();

  return (
    <div className={styles.filters}>
      <Toggles
        label={t('analytics.timeline.class')}
        values={TIMELINE_CLASSES}
        selected={filters.classes}
        name={(value) => t(`analytics.timeline.classes.${value}`)}
        onChange={(classes) => onFilters({ ...filters, classes })}
      />
      <Toggles
        label={t('analytics.timeline.severity')}
        values={TIMELINE_SEVERITIES}
        selected={filters.severities}
        name={(value) => t(`analytics.timeline.severities.${value}`)}
        onChange={(severities) => onFilters({ ...filters, severities })}
      />
      {(['providers', 'models'] as const).map((field) => (
        <div key={field} className={styles.filterField}>
          <span>{t(`analytics.timeline.${field}`)}</span>
          <Select
            mode="multiple"
            size="sm"
            value={filters[field]}
            onChange={(value) => onFilters({ ...filters, [field]: value })}
            options={[...new Set([...filters[field], ...(names?.[field] ?? [])])].map((value) => ({
              value,
              label: value,
            }))}
            loading={!names}
            allOptionLabel={t(`analytics.timeline.any_${field}`)}
            placeholder={t(`analytics.timeline.any_${field}`)}
            searchPlaceholder={t('analytics.timeline.search.find_name')}
            emptyLabel={t('analytics.timeline.search.no_names')}
            ariaLabel={t(`analytics.timeline.${field}`)}
          />
        </div>
      ))}
      {active > 0 && (
        <Button
          size="sm"
          variant="ghost"
          icon={<IconX size={14} />}
          onClick={() => {
            onFilters(NO_TIMELINE_FILTERS);
            onPanel({ all: false });
          }}
        >
          {t('analytics.timeline.clear_filters')}
        </Button>
      )}
    </div>
  );
}

function Toggles<T extends string>({
  label,
  values,
  selected,
  name,
  onChange,
}: {
  label: string;
  values: readonly T[];
  selected: T[];
  name: (value: T) => string;
  onChange: (selected: T[]) => void;
}) {
  return (
    <div className={styles.filterField} role="group" aria-label={label}>
      <span aria-hidden="true">{label}</span>
      <div className={styles.toggles}>
        {values.map((value) => (
          <button
            key={value}
            type="button"
            className={styles.toggle}
            aria-pressed={selected.length === 0 || selected.includes(value)}
            onClick={() => onChange(toggleValue(selected, value, values))}
          >
            {name(value)}
          </button>
        ))}
      </div>
    </div>
  );
}
