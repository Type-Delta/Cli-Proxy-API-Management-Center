const SEARCH_KEY = 'cpamc.timeline.search';
const VIEW_KEY = 'cpamc.timeline.view';

export interface SavedTimelineView {
  zoom: number;
  center: number;
  fitted: boolean;
}

export function readTimelineSearch(): string {
  if (typeof window === 'undefined') return '';
  try {
    return window.localStorage.getItem(SEARCH_KEY) ?? '';
  } catch {
    return '';
  }
}

export function writeTimelineSearch(search: string) {
  if (typeof window === 'undefined') return;
  try {
    if (search) window.localStorage.setItem(SEARCH_KEY, search);
    else window.localStorage.removeItem(SEARCH_KEY);
  } catch {
    // Ignore storage errors.
  }
}

export function readTimelineView(): SavedTimelineView | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(VIEW_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;
    if (typeof record.fitted !== 'boolean') return null;
    if (record.fitted) return { zoom: 0, center: 0, fitted: true };
    if (
      typeof record.zoom === 'number' &&
      Number.isFinite(record.zoom) &&
      record.zoom > 0 &&
      typeof record.center === 'number' &&
      Number.isFinite(record.center)
    ) {
      return { zoom: record.zoom, center: record.center, fitted: false };
    }
    return null;
  } catch {
    return null;
  }
}

export function writeTimelineView(view: SavedTimelineView) {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VIEW_KEY, JSON.stringify(view));
  } catch {
    // Ignore storage errors.
  }
}
