import type { TimelineSpan } from '../../timeline/timelineEngine';
import { countFilters, type TimelineViewFilters } from './timelineFilters';

/** What the floating search panel shows, apart from the filters, which live in the URL. */
export interface TimelinePanel {
  /** List every event, without a search or a filter. */
  all: boolean;
  /** List only the events of one merged card. */
  span: TimelineSpan | null;
  filtersOpen: boolean;
  /** Only the search field and the count stay, so the canvas is free. */
  collapsed: boolean;
  /** Shown instead of the list; empty for none. */
  eventId: string;
}

export const CLOSED_PANEL: TimelinePanel = {
  all: false,
  span: null,
  filtersOpen: false,
  collapsed: false,
  eventId: '',
};

/** The class chips have their counts on the canvas, so they alone do not bring up the list. */
export const showsList = (panel: TimelinePanel, filters: TimelineViewFilters) =>
  panel.all || panel.span !== null || countFilters(filters) > 0;

/**
 * One press of Escape: from the details to the results, from the results to the bare search
 * field, and from there back to no search at all. `clear` asks to drop the filters as well.
 */
export function stepBack(
  panel: TimelinePanel,
  filters: TimelineViewFilters
): { panel: TimelinePanel; clear: boolean } {
  if (panel.eventId) return { panel: { ...panel, eventId: '' }, clear: false };
  const listed = showsList(panel, filters);
  if (listed && !panel.collapsed)
    return { panel: { ...panel, filtersOpen: false, collapsed: true }, clear: false };
  return { panel: CLOSED_PANEL, clear: listed };
}
