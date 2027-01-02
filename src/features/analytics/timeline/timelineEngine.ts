import { prefersReducedMotion } from '@/hooks/motion';
import {
  TIMELINE_CLASSES,
  type TimelineClass,
  type TimelineCoverage,
  type TimelineMark,
} from '@/types/timeline';
import { ANALYTICS_THEME_ATTRIBUTES } from '../components/chartTheme';
import { coveredEdges, moveInside, type Covered } from './timelineArea';
import { TIMELINE_CLASS_META, TIMELINE_CRITICAL_TOKEN } from './eventClasses';
import { createBackdrop, type PeriodText } from './timelineBackdrop';
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  classCounts,
  createSource,
  layoutTimeline,
  type TimelineNode,
  type TimelineSource,
} from './timelineLayout';
import type { PeriodUnit } from './timelinePeriods';
import {
  DAY,
  GAP_LIMIT,
  GAP_MARKED,
  countUpTo,
  createScale,
  ticksBetween,
  tickStep,
  zoomToFit,
  type TimelineScale,
} from './timelineScale';

/*
 * The Timeline canvas: one trunk from the first event to the last, with a card per event or per
 * group of merged events. The trunk, stems, dates and range bars are drawn on a canvas; the cards
 * are real buttons, reused as they scroll in and out. The engine owns the camera, the gestures
 * and its own frame loop; React owns everything around it and never renders per frame.
 *
 * Positions run "along" the trunk (x, or y on phones, where the trunk is vertical) and "across"
 * it. The camera is the along position at the start edge of the view.
 */

export interface TimelineCardText {
  title: string;
  /** What kind of event it is, when the title does not say it already. */
  kind: string;
  time: string;
  /** Accessible name. */
  name: string;
}

/** The events of one card. */
export interface TimelineGroup {
  first: TimelineMark;
  last: TimelineMark;
  count: number;
  /** In the order of TIMELINE_CLASSES. */
  classes: number[];
  critical: number;
}

export interface TimelineLabels {
  card: (mark: TimelineMark) => TimelineCardText;
  merged: (group: TimelineGroup) => { dates: string; name: string; list: string };
  count: (value: number) => string;
  duration: (ms: number) => string;
  /** Text of a date tick; `major` ticks start a new month, year or day. */
  tick: (time: number, step: number) => { text: string; major: boolean };
  day: (time: number, dateOnly?: boolean) => string;
  /** What the background writes on a day, month or year. */
  period: (time: number, unit: PeriodUnit) => PeriodText;
  now: string;
  recorded: (sources: string[]) => string;
}

export interface TimelineView {
  from: number;
  to: number;
  zoom: number;
  center: number;
  fitted: boolean;
  /** Events in view, where no panel covers them. */
  count: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  /** Sources that had not started recording at some time in view. */
  unrecorded: TimelineCoverage[];
}

export interface TimelineHover {
  mark: TimelineMark;
  rect: DOMRect;
}

export interface TimelineCallbacks {
  onOpen: (id: string) => void;
  /** Show these events as a list. `apart` is false when zooming cannot separate them. */
  onList: (span: TimelineSpan) => void;
  /** Runs while the view moves; it must not render React. */
  onView: (view: TimelineView) => void;
  /** Events shown on a card of their own, once the view has settled for a moment. */
  onNeed: (marks: TimelineMark[]) => void;
  /** The event or group the keyboard moved to. */
  onFocus: (group: TimelineGroup) => void;
  /** Pointer entered or left a single-event card. */
  onHover?: (hover: TimelineHover | null) => void;
}

export interface TimelineSpan {
  start: number;
  end: number;
  /** Both ends are UTC days. */
  dateOnly: boolean;
  count: number;
  apart: boolean;
}

export interface TimelineData {
  marks: TimelineMark[];
  /** Only some events are given. The trunk keeps the length it had with all of them. */
  filtered: boolean;
  coverage: TimelineCoverage[];
  now: number;
}

const MAX_CARD_WIDTH = 440;
/** Rows on each side of a horizontal trunk; tall screens have room for one more. */
const MAX_TIERS = 3;
const TALL = 800;
const ROW = CARD_HEIGHT + 10;
/** Room between the trunk and the first row: range bars above, dates below. */
const TRUNK_CLEAR = 40;
/** On a vertical trunk: the date column to its left and the stems to its right. */
const DATE_COLUMN = 66;
const COLUMN_START = DATE_COLUMN + 38;
const EDGE = 12;
/** One second is at most this many pixels, so events seconds apart can still be told apart. */
const MAX_ZOOM = 30 / 1000;
const LANES = 3;
const LANE = 7;
const DRAG_SLOP = 4;
const FLIGHT_MS = 440;
const NEED_DELAY_MS = 120;
const REGROUP_MS = 90;
const RESIZE_SETTLE_MS = 120;
const FILLS_PER_FRAME = 8;
/** Labels need this much room; ticks are chosen so that neighbours keep it. */
const TICK_ROOM = { horizontal: 72, vertical: 44 };
/** Backfilled from published dates, so they have no moment at which recording started. */
const BACKFILLED_SOURCES = ['market', 'published'];

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);

/** Icon and colour token of each count on a merged card. */
const CHIPS = [
  ...TIMELINE_CLASSES.map((name) => [name, TIMELINE_CLASS_META[name].token] as const),
  ['critical', TIMELINE_CRITICAL_TOKEN] as const,
];

interface Card {
  root: HTMLDivElement;
  main: HTMLButtonElement;
  merged: boolean;
  /** What it shows, so an unchanged card costs no DOM write. */
  content: string;
  /** The events it was filled for, as `first-last`; empty when its texts may have changed. */
  filled: string;
  place: string;
  node: TimelineNode;
}

interface Range {
  mark: number;
  startPoint: number;
  endPoint: number;
}

interface Flight {
  time: number;
  /** Where `time` sits in the view, at the start and at the end. */
  fromAt: number;
  toAt: number;
  fromZoom: number;
  toZoom: number;
  started: number;
  /** Shows the whole timeline when it lands. */
  whole: boolean;
}

export function createTimeline({
  host,
  overview,
  icons,
  styles,
  labels: initialLabels,
  callbacks,
  initialView,
}: {
  host: HTMLElement;
  overview: HTMLElement;
  /** Holds one `[data-icon]` element per class, plus "critical" and "list", to copy. */
  icons: HTMLElement;
  styles: Record<string, string>;
  labels: TimelineLabels;
  callbacks: TimelineCallbacks;
  initialView?: { zoom: number; center: number; fitted: boolean } | null;
}) {
  let labels = initialLabels;
  let pendingInitialView = initialView ?? null;

  const el = <K extends keyof HTMLElementTagNameMap>(
    tag: K,
    className: string,
    parent?: Element
  ) => {
    const element = document.createElement(tag);
    element.className = className;
    parent?.appendChild(element);
    return element;
  };
  const icon = (name: string) => {
    const found = icons.querySelector(`[data-icon="${name}"] > svg`);
    return found ? [found.cloneNode(true)] : [];
  };

  const scenery = el('canvas', styles.trunk, host);
  const canvas = el('canvas', styles.trunk, host);
  for (const element of [scenery, canvas]) element.setAttribute('aria-hidden', 'true');
  const backdrop = createBackdrop(scenery, (time, unit) => labels.period(time, unit));
  const layer = el('div', styles.cards, host);
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D;
  const strip = el('canvas', styles.overviewCanvas, overview);
  const brush = el('div', styles.brush, overview);
  const probe = el('span', styles.probe, host);

  // ---------- Data and layout ----------

  let marks: TimelineMark[] = [];
  /** Times where every event is known by its date only. */
  let dateOnly = new Set<number>();
  let coverage: { since: number; sources: TimelineCoverage[] }[] = [];
  let now = Date.now();
  let points = Float64Array.of(now);
  let starts = new Float64Array(0);
  let source: TimelineSource = createSource([], points);
  let ranges: Range[] = [];
  let scale: TimelineScale = createScale(points, 1e-7);
  let nodes: TimelineNode[] = [];
  let nodeStarts = new Float64Array(0);
  /** Points after which a stretch of time is squeezed enough to be drawn as a break. */
  let gaps: number[] = [];
  let bars: { from: number; to: number; lane: number; mark: TimelineMark }[] = [];
  /** Furthest end among the bars so far, to find the ones that reach into view. */
  let barReach = new Float64Array(0);
  let overviewScale = scale;
  const indexOf = new Map<string, number>();

  let width = 0;
  let height = 0;
  let lastOverviewWidth = 0;
  let lastOverviewHeight = 0;
  let top = 0;
  let bottom = 0;
  /** Where the overview strip begins. */
  let floor = 0;
  let vertical = false;
  let tiers = 1;
  let trunk = 0;
  let ratio = 1;
  let camera = 0;
  let fitZoom = 1e-9;
  let ready = false;
  let resizing = false;
  let resizeSettleTimer = 0;
  /** When the cards are next regrouped; 0 while their groups fit the zoom. */
  let regroupAt = 0;
  let prepared: TimelineNode[] | null = null;
  let preparedZoom = 0;
  let activeId = '';
  /** The event a list row points at. */
  let pointedId = '';
  /** First and last time of the whole timeline, also while a filter hides events. */
  let domain: [number, number] | null = null;
  let covers: Element[] = [];
  let covered: Covered = { start: 0, end: 0 };
  /** An event asked for before the index arrived. */
  let wanted = '';

  const length = () => (vertical ? height : width);
  /** The part of the view that no panel covers. */
  const free = () => ({ from: covered.start, to: length() - covered.end });
  const freeAt = (share: number) => {
    const { from, to } = free();
    return from + (to - from) * share;
  };
  const padding = () => {
    // Above a phone's keyboard hardly more than one card fits, so the margins give way.
    const room = free().to - free().from;
    const [start, end] = vertical
      ? [Math.min(40, room * 0.25), Math.min(72, room * 0.3)]
      : [48, CARD_WIDTH + 24];
    return { start: covered.start + start, end: covered.end + end };
  };
  const contentEnd = () => Math.max(scale.size, scale.toPixel(now));

  function measure() {
    width = host.clientWidth;
    height = host.clientHeight;
    lastOverviewWidth = overview.clientWidth;
    lastOverviewHeight = overview.clientHeight;
    ratio = Math.min(window.devicePixelRatio || 1, 3);
    const style = getComputedStyle(host);
    top = parseFloat(style.getPropertyValue('--stage-top')) || 0;
    bottom = parseFloat(style.getPropertyValue('--stage-bottom')) || 0;
    floor = height - (parseFloat(style.getPropertyValue('--stage-strip')) || 0);
    vertical = style.getPropertyValue('--stage-vertical').trim() === '1';
    const room = height - top - bottom - (coverage.length > 0 && !vertical ? 32 : 0);
    tiers = vertical
      ? 0
      : clamp(
          Math.floor((room / 2 - TRUNK_CLEAR + 10) / ROW),
          1,
          room < TALL ? MAX_TIERS : MAX_TIERS + 1
        );
    trunk = vertical ? DATE_COLUMN : Math.round(top + room / 2);
    const nextVertical = String(vertical);
    if (host.dataset.vertical !== nextVertical) host.dataset.vertical = nextVertical;
    measureCovers();
  }

  function syncCanvasSize(element: HTMLCanvasElement, targetWidth: number, targetHeight: number) {
    if (element.width !== targetWidth) element.width = targetWidth;
    if (element.height !== targetHeight) element.height = targetHeight;
  }

  function measureCovers() {
    const reach = TRUNK_CLEAR + tiers * ROW;
    const band = vertical ? { start: 0, end: width } : { start: trunk - reach, end: trunk + reach };
    covered = coveredEdges(
      host.getBoundingClientRect(),
      covers.map((panel) => panel.getBoundingClientRect()),
      band,
      vertical
    );
  }

  function findFit() {
    const { start, end } = padding();
    fitZoom = zoomToFit(
      points,
      Math.max(vertical ? 40 : 120, length() - start - end),
      1e-13,
      MAX_ZOOM
    );
  }

  /** Moves everything to the current zoom without regrouping the cards. */
  function reposition() {
    scale = createScale(points, scale.zoom);
    const place = (mark: number) => scale.positions[source.startPoints[mark]];
    for (const node of nodes) {
      node.x = place(node.first);
      node.x2 = place(node.last);
    }
    nodeStarts = Float64Array.from(nodes, (node) => node.x);
    gaps = [];
    const least = GAP_MARKED / scale.zoom;
    for (let index = 0; index + 1 < points.length; index += 1)
      if (points[index + 1] - points[index] > least) gaps.push(index);
    bars = [];
    const lanes: number[] = [];
    for (const range of ranges) {
      const from = scale.positions[range.startPoint];
      const to = scale.positions[range.endPoint];
      const mark = marks[range.mark];
      if (to - from < 7 && !mark.ongoing) continue;
      let lane = 0;
      while (lane < LANES - 1 && lanes[lane] > from - 5) lane += 1;
      lanes[lane] = Math.max(lanes[lane] ?? 0, to);
      bars.push({ from, to, lane, mark });
    }
    let reach = -Infinity;
    barReach = Float64Array.from(bars, (bar) => (reach = Math.max(reach, bar.to)));
  }

  function relayout() {
    scale = createScale(points, scale.zoom);
    nodes = layoutTimeline(source, scale, { tiers });
    regroupAt = 0;
    prepared = null;
    changed = true;
    reposition();
  }

  /**
   * While the zoom moves, cards only slide; they are regrouped a few times a second and once
   * more when it stops. The new groups are worked out in one frame and shown in the next.
   */
  function regroup(time: number) {
    if (prepared) {
      nodes = prepared;
      prepared = null;
      changed = true;
      reposition();
      if (preparedZoom === scale.zoom) regroupAt = 0;
      else regroupAt = time + REGROUP_MS;
    } else if (regroupAt > 0 && time >= regroupAt) {
      prepared = layoutTimeline(source, scale, { tiers });
      preparedZoom = scale.zoom;
    }
  }

  function limitCamera() {
    const { start, end } = padding();
    const slack = Math.max(0, length() * 0.35 - start);
    const last = contentEnd() + end - length();
    camera = clamp(camera, -start - slack, Math.max(-start - slack, last + slack));
  }

  const atFit = () => scale.zoom <= fitZoom * 1.001;
  /** Zoomed out and not panned, or on the way there: this view follows the room there is. */
  const showsAll = () =>
    !ready || (flight ? flight.whole : atFit() && Math.abs(camera + padding().start) < 2);
  /** A panel that closes can leave the view wider than the whole timeline needs. */
  const limitZoom = (zoom: number) => clamp(zoom, Math.min(fitZoom, scale.zoom), MAX_ZOOM);

  /** Shows `time` at `at` pixels into the view. */
  function setView(zoom: number, time: number, at: number) {
    const next = limitZoom(zoom);
    if (next !== scale.zoom) {
      scale.zoom = next;
      reposition();
      regroupAt ||= performance.now() + REGROUP_MS;
    }
    camera = scale.toPixel(time) - at;
    limitCamera();
  }

  function fitNow() {
    setView(fitZoom, points[0], padding().start);
  }

  // ---------- Colours ----------

  const colors = {
    page: '',
    card: '',
    line: '',
    text: '',
    strong: '',
    trunk: '',
    trunkStrong: '',
    critical: '',
    accent: '',
    classes: {} as Record<TimelineClass, string>,
  };
  let font = 'sans-serif';
  const coverageTextWidth = new Map<string, number>();

  /** Canvas cannot resolve CSS variables, so an element resolves each one. */
  function readColors() {
    const read = (value: string) => {
      probe.style.color = value;
      return getComputedStyle(probe).color;
    };
    colors.page = read('var(--bg-secondary)');
    colors.card = read('var(--floating-surface)');
    colors.line = read('var(--border-primary)');
    colors.text = read('var(--text-secondary)');
    colors.strong = read('var(--text-primary)');
    colors.trunk = read('var(--timeline-trunk)');
    colors.trunkStrong = read('var(--timeline-trunk-strong)');
    colors.critical = read(`var(${TIMELINE_CRITICAL_TOKEN})`);
    colors.accent = read('var(--primary-color)');
    for (const name of TIMELINE_CLASSES)
      colors.classes[name] = read(`var(${TIMELINE_CLASS_META[name].token})`);
    font = getComputedStyle(host).fontFamily;
    coverageTextWidth.clear();
    backdrop.setStyle({
      ink: colors.accent,
      font,
      mono: getComputedStyle(host).getPropertyValue('--timeline-mono') || 'monospace',
    });
  }

  const markColor = (mark: TimelineMark) =>
    mark.severity === 'critical' ? colors.critical : colors.classes[mark.class];
  const nodeColor = (node: TimelineNode) =>
    node.critical > 0
      ? colors.critical
      : node.first === node.last
        ? markColor(marks[node.first])
        : colors.trunkStrong;

  // ---------- Drawing ----------

  /** Cards ease to a new row or shift, so they can be followed while zooming regroups them. */
  const shown = new Map<string, { row: number; shift: number }>();

  const rowOf = (node: TimelineNode) =>
    node.side === 0
      ? trunk - TRUNK_CLEAR - node.tier * ROW - CARD_HEIGHT
      : trunk + TRUNK_CLEAR + node.tier * ROW;

  function line(from: number, to: number, across: number, color: string, weight: number) {
    pen.beginPath();
    if (vertical) {
      pen.moveTo(across, from);
      pen.lineTo(across, to);
    } else {
      pen.moveTo(from, across);
      pen.lineTo(to, across);
    }
    pen.strokeStyle = color;
    pen.lineWidth = weight;
    pen.stroke();
  }

  function pill(text: string, x: number, y: number) {
    pen.font = `600 11px ${font}`;
    const w = pen.measureText(text).width + 16;
    pen.beginPath();
    pen.roundRect(x - w / 2, y - 10, w, 20, 10);
    pen.fillStyle = colors.card;
    pen.fill();
    pen.strokeStyle = colors.line;
    pen.lineWidth = 1;
    pen.stroke();
    pen.fillStyle = colors.text;
    pen.textAlign = 'center';
    pen.fillText(text, x, y + 0.5);
  }

  /** The nodes with a card in view, as a range of indexes. */
  function visibleNodes(): [number, number] {
    // A card can reach this far from its stem, to either side.
    const before = vertical ? CARD_HEIGHT : MAX_CARD_WIDTH;
    const after = before;
    let first = countUpTo(nodeStarts, camera - before);
    // A merged node can start before the view and still have its stretch of trunk in it.
    if (first > 0 && nodes[first - 1].x2 > camera) first -= 1;
    return [first, countUpTo(nodeStarts, camera + length() + after)];
  }

  /** The first break that ends inside the view or after it. */
  const firstGap = () => {
    const seen = Math.max(0, countUpTo(scale.positions, camera) - 1);
    return countUpTo(gaps, seen - 1);
  };

  function drawTrunk(from: number, to: number) {
    const at = (position: number) => clamp(position - camera, -40, length() + 40);
    const end = scale.toPixel(now);
    const recorded = coverage.length > 0 ? clamp(scale.toPixel(coverage[0].since), 0, end) : 0;
    pen.lineCap = 'round';
    // Thin before anything was recorded: there, an empty stretch says nothing.
    if (recorded > camera) line(at(0), at(recorded), trunk, colors.trunk, 2.5);
    if (end > camera && recorded < camera + length())
      line(at(recorded), at(end), trunk, colors.trunk, 6);
    if (scale.size > end) {
      pen.setLineDash([2, 8]);
      line(at(end) + 8, at(scale.size), trunk, colors.trunk, 3);
      pen.setLineDash([]);
    }
    for (let index = from; index < to; index += 1) {
      const node = nodes[index];
      if (node.x2 - node.x > 6) line(at(node.x), at(node.x2), trunk, colors.trunkStrong, 6);
    }

    // Shortened stretches: the trunk breaks into dots and names the time it skips.
    const { points: times, positions } = scale;
    for (let gap = firstGap(); gap < gaps.length; gap += 1) {
      const index = gaps[gap];
      const start = positions[index] - camera;
      if (start > length()) break;
      const skipped = times[index + 1] - times[index];
      const stop = positions[index + 1] - camera;
      const a = start + 26;
      const b = stop - 26;
      pen.lineCap = 'butt';
      // Cut out, so that the background shows in the break.
      pen.globalCompositeOperation = 'destination-out';
      line(a, b, trunk, '#000', 12);
      pen.globalCompositeOperation = 'source-over';
      for (const cut of [a, b]) {
        pen.beginPath();
        if (vertical) {
          pen.moveTo(trunk - 7, cut + 3);
          pen.lineTo(trunk + 7, cut - 3);
        } else {
          pen.moveTo(cut - 3, trunk + 7);
          pen.lineTo(cut + 3, trunk - 7);
        }
        pen.strokeStyle = colors.trunk;
        pen.lineWidth = 2;
        pen.stroke();
      }
      pen.lineCap = 'round';
      pen.setLineDash([0.1, 7]);
      line(a + 9, b - 6, trunk, colors.trunk, 3.5);
      pen.setLineDash([]);
      const middle = (a + b) / 2;
      const text = labels.duration(skipped);
      if (vertical) pill(text, trunk, middle);
      else pill(text, middle, trunk);
    }
  }

  function drawBars() {
    const view = length();
    pen.lineCap = 'round';
    for (let index = countUpTo(barReach, camera); index < bars.length; index += 1) {
      const { from, to, lane, mark } = bars[index];
      if (from > camera + view) break;
      if (to < camera) continue;
      const across = trunk + (vertical ? 1 : -1) * (10 + lane * LANE);
      const a = Math.max(from - camera, -10) + 2.5;
      const b = Math.min(to - camera, view + 10) - 2.5;
      const color = markColor(mark);
      if (!mark.ongoing) {
        line(a, Math.max(a, b), across, color, 4.5);
        continue;
      }
      // Still going on: the bar fades out past now instead of ending there.
      const tail = to - camera + 26;
      const fade = vertical
        ? pen.createLinearGradient(0, tail - 34, 0, tail)
        : pen.createLinearGradient(tail - 34, 0, tail, 0);
      fade.addColorStop(0, color);
      fade.addColorStop(1, 'transparent');
      pen.save();
      line(a, Math.max(a, Math.min(tail - 34, view + 10)), across, color, 4.5);
      pen.lineCap = 'butt';
      pen.beginPath();
      if (vertical) {
        pen.moveTo(across, tail - 34);
        pen.lineTo(across, tail);
      } else {
        pen.moveTo(tail - 34, across);
        pen.lineTo(tail, across);
      }
      pen.strokeStyle = fade;
      pen.stroke();
      pen.restore();
    }
  }

  /** Clears the way for a line of text and dims the background under it. */
  function plate(x: number, y: number, w: number) {
    pen.clearRect(x, y, w, 15);
    pen.globalAlpha = 0.8;
    pen.fillStyle = colors.page;
    pen.beginPath();
    pen.roundRect(x, y, w, 15, 5);
    pen.fill();
    pen.globalAlpha = 1;
  }

  /** Writes a date beside the trunk where it is clear of stems. Says whether it did. */
  function drawDate(text: string, position: number, major: boolean, from: number, to: number) {
    pen.font = `${major ? 650 : 400} 11px ${font}`;
    pen.fillStyle = major ? colors.strong : colors.text;
    if (vertical) {
      pen.textAlign = 'right';
      // A day with its year is a little too long for the column.
      pen.fillText(text, trunk - 14, position, trunk - 18);
      return true;
    }
    const w = pen.measureText(text).width;
    // Under the trunk, centred on its tick or else just right of it.
    for (const start of [position - w / 2, position + 5]) {
      let clear = true;
      for (let index = from; clear && index < to; index += 1) {
        if (nodes[index].side === 0) continue;
        const stem = nodes[index].x - camera;
        clear = stem < start - 5 || stem > start + w + 5;
      }
      if (!clear) continue;
      pen.textAlign = 'left';
      const ink = pen.fillStyle;
      plate(start - 4, trunk + 16, w + 8);
      pen.fillStyle = ink;
      pen.fillText(text, start, trunk + 24);
      return true;
    }
    return false;
  }

  function drawDates(first: number, last: number) {
    const { points: times, positions, zoom } = scale;
    const room = vertical ? TICK_ROOM.vertical : TICK_ROOM.horizontal;
    const step = tickStep(zoom, room);
    const nowAt = scale.toPixel(now);
    const tick = (position: number) => {
      pen.beginPath();
      const at = position - camera;
      if (vertical) {
        pen.moveTo(trunk - 10, at);
        pen.lineTo(trunk - 5, at);
      } else {
        pen.moveTo(at, trunk + 5);
        pen.lineTo(at, trunk + 12);
      }
      pen.strokeStyle = colors.trunk;
      pen.lineWidth = 1.5;
      pen.stroke();
    };
    // Between two breaks the ticks follow the calendar. After a break the next event's own date
    // is written, and ticks keep clear of it.
    const end = camera + length();
    let gap = firstGap();
    let from = Math.max(times[0], scale.toTime(camera - room));
    let resumed = -Infinity;
    if (gap > 0 && positions[gaps[gap - 1] + 1] > camera - room)
      resumed = positions[gaps[gap - 1] + 1];
    for (;;) {
      const index = gaps[gap] ?? times.length - 1;
      for (const time of ticksBetween(from, Math.min(times[index], scale.toTime(end)), step)) {
        const position = scale.toPixel(time);
        if (position - resumed < room || Math.abs(position - nowAt) < room) continue;
        tick(position);
        const { text, major } = labels.tick(time, step);
        drawDate(text, position - camera, major, first, last);
      }
      if (gap >= gaps.length || positions[index] > end) break;
      from = times[index + 1];
      resumed = positions[index + 1];
      gap += 1;
      if (Math.abs(resumed - nowAt) < room) continue;
      const day = labels.day(from, dateOnly.has(from));
      const sameDay = day === labels.day(times[index], dateOnly.has(times[index]));
      drawDate(sameDay ? labels.tick(from, 1000).text : day, resumed - camera, false, first, last);
    }

    const at = nowAt - camera;
    if (at > -40 && at < length() + 40) {
      pen.beginPath();
      if (vertical) pen.rect(trunk - 11, at - 1, 22, 2);
      else pen.rect(at - 1, trunk - 11, 2, 22);
      pen.fillStyle = colors.strong;
      pen.fill();
      if (!drawDate(labels.now, at, true, first, last)) {
        pen.textAlign = 'left';
        pen.fillText(labels.now, at + 8, trunk);
      }
    }
  }

  function drawCoverage() {
    if (vertical || coverage.length === 0) return;
    const base = height - bottom - 8;
    const rows: [number, number][][] = [[], []];
    const texts: { text: string; x: number; y: number; w: number }[] = [];
    pen.font = `400 11px ${font}`;
    for (let index = 0; index < coverage.length; index += 1) {
      const position = scale.toPixel(coverage[index].since);
      // Sources that started at nearly the same place share one line.
      const names = coverage[index].sources.map((item) => item.source);
      while (
        index + 1 < coverage.length &&
        scale.toPixel(coverage[index + 1].since) - position < 8
      ) {
        index += 1;
        names.push(...coverage[index].sources.map((item) => item.source));
      }
      const at = position - camera;
      if (at > width) break;
      const text = labels.recorded(names);
      let w = coverageTextWidth.get(text);
      if (w === undefined) {
        w = pen.measureText(text).width;
        coverageTextWidth.set(text, w);
      }
      // The text goes to the right of its line, to the left where the view or a
      // panel ends it, and across it
      // where neither side has the room.
      const edge = at < free().to ? free().to : width;
      const fits = edge - EDGE - w;
      const start = at + 6 <= fits ? at + 6 : at - 6 - w >= EDGE ? at - 6 - w : fits;
      const row = rows.findIndex((used) =>
        used.every(([from, to]) => start > to + 12 || start + w < from - 12)
      );
      // Without room for its text the line would only raise a question.
      if (row < 0 || at < -w - 20) continue;
      rows[row].push([start, start + w]);
      texts.push({ text, x: start, y: base - row * 16, w });
      const y = base - row * 16;
      pen.setLineDash([3, 4]);
      pen.lineCap = 'butt';
      pen.beginPath();
      pen.moveTo(at, trunk + 6);
      pen.lineTo(at, y + 5);
      pen.strokeStyle = colors.trunk;
      pen.lineWidth = 1.25;
      pen.stroke();
      pen.setLineDash([]);
    }
    // After all lines, so that none of them runs through a text.
    pen.textAlign = 'left';
    for (const { text, x, y, w } of texts) {
      plate(x - 5, y - 8, w + 10);
      pen.fillStyle = colors.text;
      pen.fillText(text, x, y);
    }
  }

  function drawNodes(from: number, to: number) {
    pen.lineCap = 'butt';
    for (let index = from; index < to; index += 1) {
      const node = nodes[index];
      const at = node.x - camera;
      const color = nodeColor(node);
      pen.beginPath();
      if (vertical) {
        pen.moveTo(trunk, at);
        pen.lineTo(COLUMN_START, at);
      } else {
        const row = shown.get(marks[node.first].id)?.row ?? rowOf(node);
        pen.moveTo(at, trunk);
        pen.lineTo(at, row < trunk ? row + CARD_HEIGHT : row);
      }
      pen.strokeStyle = color;
      pen.lineWidth = 2;
      pen.stroke();
    }
    for (let index = from; index < to; index += 1) {
      const node = nodes[index];
      const at = node.x - camera;
      const color = nodeColor(node);
      const x = vertical ? trunk : at;
      const y = vertical ? at : trunk;
      const merged = node.first !== node.last;
      if (holds(node, activeId) || holds(node, pointedId)) {
        pen.beginPath();
        pen.arc(x, y, 12, 0, Math.PI * 2);
        pen.globalAlpha = 0.25;
        pen.fillStyle = color;
        pen.fill();
        pen.globalAlpha = 1;
      }
      pen.beginPath();
      pen.arc(x, y, merged ? 7 : 5.5, 0, Math.PI * 2);
      pen.fillStyle = colors.page;
      pen.fill();
      pen.strokeStyle = color;
      pen.lineWidth = 3;
      pen.stroke();
    }
  }

  const holds = (node: TimelineNode, id: string) => {
    const index = indexOf.get(id);
    return index !== undefined && index >= node.first && index <= node.last;
  };

  const groupOf = (node: TimelineNode): TimelineGroup => ({
    first: marks[node.first],
    last: marks[node.last],
    count: node.last - node.first + 1,
    classes: classCounts(source, node),
    critical: node.critical,
  });

  // ---------- Cards ----------

  const cards = new Map<string, Card>();
  const spare: Record<'single' | 'merged', Card[]> = { single: [], merged: [] };
  const cardOf = new WeakMap<Element, Card>();
  /** Cards sit at positions relative to this, to keep the numbers small on long timelines. */
  let origin = 0;

  function createCard(merged: boolean, node: TimelineNode): Card {
    const root = el('div', merged ? `${styles.card} ${styles.merged}` : styles.card);
    const main = el('button', styles.cardMain, root);
    main.type = 'button';
    el('span', merged ? styles.count : styles.badge, main);
    const text = el('span', styles.cardText, main);
    el('span', merged ? styles.classes : styles.title, text);
    const note = el('span', styles.note, text);
    el('span', styles.kind, note);
    el('span', styles.time, note);
    if (merged) {
      const list = el('button', styles.cardList, root);
      list.type = 'button';
      list.append(...icon('list'));
      // One chip per class and one for critical events; the ones without events stay hidden.
      for (const [name, token] of CHIPS) {
        const chip = el('span', styles.classCount, text.firstElementChild ?? text);
        chip.style.setProperty('--event', `var(${token})`);
        chip.append(...icon(name), el('span', ''));
      }
    }
    const card = { root, main, merged, content: '', filled: '', place: '', node };
    cardOf.set(root, card);
    return card;
  }

  function fillCard(card: Card) {
    const { node } = card;
    const [lead, text] = card.main.children;
    const [head, note] = text.children;
    const [kind, time] = note.children;
    if (card.merged) {
      const group = groupOf(node);
      const content = labels.merged(group);
      const signature = [content.name, content.dates, group.critical, ...group.classes].join('|');
      if (signature === card.content) return;
      card.content = signature;
      lead.textContent = labels.count(group.count);
      const amounts = [...group.classes, group.critical];
      amounts.forEach((count, index) => {
        const chip = head.children[index] as HTMLElement;
        chip.hidden = count === 0;
        if (count > 0 && chip.lastElementChild)
          chip.lastElementChild.textContent = labels.count(count);
      });
      (head as HTMLElement).dataset.crowded = String(amounts.filter(Boolean).length > 4);
      time.textContent = content.dates;
      card.main.setAttribute('aria-label', content.name);
      const list = card.root.lastElementChild as HTMLElement;
      list.setAttribute('aria-label', content.list);
      list.title = content.list;
      card.root.dataset.critical = String(node.critical > 0);
      return;
    }
    const mark = marks[node.first];
    const content = labels.card(mark);
    const signature = [content.name, content.title, content.time, mark.severity, mark.class].join(
      '|'
    );
    if (signature === card.content) return;
    card.content = signature;
    lead.replaceChildren(...icon(mark.class));
    head.textContent = content.title;
    kind.textContent = content.kind;
    time.textContent = content.time;
    card.main.setAttribute('aria-label', content.name);
    card.root.dataset.critical = String(mark.severity === 'critical');
    card.root.style.setProperty(
      '--event',
      `var(${mark.severity === 'critical' ? TIMELINE_CRITICAL_TOKEN : TIMELINE_CLASS_META[mark.class].token})`
    );
  }

  /**
   * Computes which cards are in view and advances their eased row/shift positions in pure JS
   * (no DOM writes) so canvas drawing can read updated stem positions before touching the DOM.
   */
  function prepareCards(
    from: number,
    to: number,
    ease: number
  ): { inView: Map<string, TimelineNode>; moving: boolean } {
    const inView = new Map<string, TimelineNode>();
    for (let index = from; index < to; index += 1) {
      const node = nodes[index];
      const left = node.x - camera + (vertical ? -CARD_HEIGHT / 2 : node.shift);
      const shows = left < length() && left + (vertical ? CARD_HEIGHT : node.width) > 0;
      if (shows) inView.set(marks[node.first].id, node);
    }
    for (const [key, card] of cards) {
      const node = inView.get(key);
      if (node && card.merged === (node.first !== node.last)) continue;
      shown.delete(key);
    }
    let moving = false;
    for (const [key, node] of inView) {
      const goal = { row: vertical ? 0 : rowOf(node), shift: vertical ? 0 : node.shift };
      const at = shown.get(key) ?? { ...goal };
      shown.set(key, at);
      for (const axis of ['row', 'shift'] as const) {
        const rest = goal[axis] - at[axis];
        at[axis] = Math.abs(rest) < 0.5 ? goal[axis] : at[axis] + rest * ease;
        if (at[axis] !== goal[axis]) moving = true;
      }
    }
    return { inView, moving };
  }

  /** Puts a card on every node in view, in time order, and returns whether any fill was deferred. */
  function commitCards(inView: Map<string, TimelineNode>): boolean {
    if (Math.abs(camera - origin) > 4000) {
      origin = Math.round(camera);
      for (const card of cards.values()) card.place = '';
    }
    /** Cards whose node left the view or became the other sort of card. */
    const free = new Set<Element>();
    for (const [key, card] of cards) {
      const node = inView.get(key);
      if (node && card.merged === (node.first !== node.last)) continue;
      if (card.root.contains(document.activeElement)) host.focus({ preventScroll: true });
      free.add(card.root);
      cards.delete(key);
    }

    let deferred = false;
    /** Regrouped cards get their new texts over a few frames while the zoom still moves. */
    let budget = regroupAt > 0 ? FILLS_PER_FRAME : Infinity;
    let next = layer.firstElementChild;
    for (const [key, node] of inView) {
      const merged = node.first !== node.last;
      let card = cards.get(key);
      if (!card) {
        // Zooming regroups many cards per frame. One that is free at this very place in the order
        // is filled anew where it is, which costs far less than taking it out and putting it back.
        const here = next && free.has(next) ? cardOf.get(next) : undefined;
        card =
          here?.merged === merged
            ? here
            : (spare[merged ? 'merged' : 'single'].pop() ?? createCard(merged, node));
        free.delete(card.root);
        card.place = '';
        card.filled = '';
        cards.set(key, card);
      } else {
        while (next && next !== card.root && free.has(next)) next = next.nextElementSibling;
      }
      card.node = node;
      if (next === card.root) next = next.nextElementSibling;
      else layer.insertBefore(card.root, next);
      const events = `${node.first}-${node.last}`;
      if (card.filled !== events && (budget > 0 || card.filled === '')) {
        fillCard(card);
        card.filled = events;
        budget -= 1;
      } else if (card.filled !== events) deferred = true;

      const at = shown.get(key) ?? {
        row: vertical ? 0 : rowOf(node),
        shift: vertical ? 0 : node.shift,
      };
      const x = vertical ? COLUMN_START : Math.round(node.x + at.shift - origin);
      const y = vertical ? Math.round(node.x - origin) - CARD_HEIGHT / 2 : Math.round(at.row);
      const w = vertical ? width - COLUMN_START - EDGE - (merged ? 5 : 0) : node.width;
      const active = holds(node, activeId);
      const pointed = holds(node, pointedId);
      const place = `${x} ${y} ${w} ${active} ${pointed}`;
      if (place === card.place) continue;
      card.place = place;
      card.root.style.transform = `translate(${x}px, ${y}px)`;
      card.root.style.width = `${w}px`;
      card.root.dataset.active = String(active);
      card.root.dataset.pointed = String(pointed);
    }
    for (const root of free) {
      root.remove();
      const card = cardOf.get(root);
      const list = card && spare[card.merged ? 'merged' : 'single'];
      if (list && list.length < 40) list.push(card);
    }
    const shift = Math.round((origin - camera) * ratio) / ratio;
    layer.style.transform = vertical ? `translate(0, ${shift}px)` : `translate(${shift}px, 0)`;
    return deferred;
  }

  // ---------- Overview ----------

  const overviewSpan = () => overviewScale.size + 24;

  function drawOverview() {
    const w = overview.clientWidth;
    const h = overview.clientHeight;
    lastOverviewWidth = w;
    lastOverviewHeight = h;
    strip.width = Math.round(w * ratio);
    strip.height = Math.round(h * ratio);
    const ink = strip.getContext('2d');
    if (!ink || w === 0) return;
    ink.scale(ratio, ratio);
    overviewScale = createScale(points, zoomToFit(points, Math.max(40, w - 24), 1e-13, MAX_ZOOM));
    const at = (time: number) => ((overviewScale.toPixel(time) + 12) / overviewSpan()) * w;
    const columns = Math.max(1, Math.floor(w / 5));
    const amounts = Array.from({ length: columns }, () => new Array<number>(6).fill(0));
    for (const mark of marks) {
      const column = clamp(Math.floor((at(mark.start) / w) * columns), 0, columns - 1);
      amounts[column][mark.severity === 'critical' ? 5 : TIMELINE_CLASSES.indexOf(mark.class)] += 1;
    }
    const sums = amounts.map((row) => row.reduce((sum, value) => sum + value, 0));
    const most = Math.max(1, ...sums);
    const floor = h - 17;
    amounts.forEach((row, column) => {
      let y = floor;
      // A square root keeps single events visible beside a burst of hundreds.
      const unit = ((floor - 7) * Math.sqrt(sums[column] / most)) / (sums[column] || 1);
      row.forEach((value, index) => {
        if (value === 0) return;
        const size = Math.max(2, value * unit);
        ink.fillStyle = index === 5 ? colors.critical : colors.classes[TIMELINE_CLASSES[index]];
        ink.fillRect(column * 5 + 1, y - size, 3.5, size);
        y -= size + 0.5;
      });
    });
    ink.font = `400 10px ${font}`;
    ink.textBaseline = 'middle';
    ink.fillStyle = colors.text;
    let free = 6;
    const step = tickStep(overviewScale.zoom, 30);
    for (const time of ticksBetween(
      points[0],
      points[points.length - 1],
      Math.max(step, 30 * DAY)
    )) {
      const { text } = labels.tick(time, 30 * DAY);
      const x = at(time);
      const size = ink.measureText(text).width;
      if (x < free || x + size > w - 6) continue;
      ink.fillText(text, x, h - 9);
      free = x + size + 10;
    }
  }

  function placeBrush() {
    const w = lastOverviewWidth || overview.clientWidth;
    if (w <= 0) return;
    const at = (pixel: number) =>
      ((overviewScale.toPixel(scale.toTime(pixel)) + 12) / overviewSpan()) * w;
    const start = clamp(at(camera), 0, w - 10);
    const size = clamp(at(camera + length()) - start, 12, w - start);
    brush.style.transform = `translateX(${start}px)`;
    brush.style.width = `${size}px`;
  }

  // ---------- Frame loop ----------

  let frame = 0;
  let last = 0;
  /** Different cards may be in view, so their events may need loading. */
  let changed = true;
  let speed = 0;
  let flight: Flight | null = null;
  let wheel: { zoom: number; time: number; at: number } | null = null;
  let needTimer = 0;

  const invalidate = () => {
    if (!frame) frame = requestAnimationFrame(tick);
  };

  function tick(time: number) {
    frame = 0;
    if (!ready || width === 0 || height === 0) return;
    const delta = last ? Math.min(50, time - last) : 16;
    let running = false;

    if (flight) {
      const progress = clamp((time - flight.started) / FLIGHT_MS, 0, 1);
      const t = easeInOut(progress);
      const { fromZoom, toZoom, fromAt, toAt } = flight;
      setView(fromZoom * (toZoom / fromZoom) ** t, flight.time, fromAt + (toAt - fromAt) * t);
      if (progress === 1) flight = null;
      running = true;
    } else if (wheel) {
      const { zoom, time: under, at } = wheel;
      const share = 1 - Math.exp(-delta / 45);
      const next = scale.zoom * (zoom / scale.zoom) ** share;
      const close = Math.abs(Math.log(zoom / next)) < 0.004;
      setView(close ? zoom : next, under, at);
      if (close) wheel = null;
      running = true;
    } else if (speed !== 0) {
      camera -= speed * delta;
      speed *= Math.exp(-delta / 325);
      if (Math.abs(speed) < 0.02) speed = 0;
      limitCamera();
      running = true;
    }

    if (regroupAt > 0) {
      regroup(time);
      running = true;
    }
    const settled = changed;
    changed = false;
    const [from, to] = visibleNodes();
    const preparedCards = prepareCards(
      from,
      to,
      prefersReducedMotion() || resizing ? 1 : 1 - Math.exp(-delta / 55)
    );

    const pixelWidth = Math.round(width * ratio);
    const pixelHeight = Math.round(height * ratio);
    syncCanvasSize(scenery, pixelWidth, pixelHeight);
    syncCanvasSize(canvas, pixelWidth, pixelHeight);

    // Draw all canvases before mutating card/brush DOM styles so setting ctx.font never triggers
    // a synchronous style recalculation mid-frame.
    const fading = backdrop.draw(
      {
        ...{ scale, camera, width, height, top, floor, ratio, vertical, resizing },
        first: -padding().start,
        last: contentEnd() + padding().end,
        cards: trunk - TRUNK_CLEAR - CARD_HEIGHT,
        column: COLUMN_START,
      },
      time
    );
    pen.setTransform(ratio, 0, 0, ratio, 0, 0);
    pen.clearRect(0, 0, width, height);
    pen.textBaseline = 'middle';
    drawCoverage();
    drawTrunk(from, to);
    drawBars();
    drawNodes(from, to);
    drawDates(from, to);

    const moving = commitCards(preparedCards.inView) || preparedCards.moving;
    placeBrush();
    reportView();
    if (settled || running) askForEvents();

    last = running || moving ? time : 0;
    if (running || moving || fading) invalidate();
  }

  function reportView() {
    const area = free();
    const from = Math.max(scale.toTime(camera + area.from), points[0]);
    const to = Math.min(scale.toTime(camera + area.to), points[points.length - 1]);
    callbacks.onView({
      from,
      to: Math.max(from, to),
      zoom: scale.zoom,
      center: scale.toTime(camera + freeAt(0.5)),
      fitted: showsAll(),
      count: countUpTo(starts, to) - countUpTo(starts, from - 1),
      canZoomIn: scale.zoom < MAX_ZOOM * 0.999,
      canZoomOut: !atFit(),
      unrecorded: coverage.flatMap((item) => (item.since > from ? item.sources : [])),
    });
  }

  function askForEvents() {
    window.clearTimeout(needTimer);
    needTimer = window.setTimeout(() => {
      const [from, to] = visibleNodes();
      const singles = nodes.slice(from, to).filter((node) => node.first === node.last);
      callbacks.onNeed(singles.map((node) => marks[node.first]));
    }, NEED_DELAY_MS);
  }

  // ---------- Movement ----------

  function stop() {
    speed = 0;
    flight = null;
    wheel = null;
  }

  function fly(zoom: number, time: number, at: number, whole = false) {
    stop();
    const target = limitZoom(zoom);
    if (prefersReducedMotion()) {
      setView(target, time, at);
      relayout();
      invalidate();
      return;
    }
    flight = {
      time,
      fromAt: scale.toPixel(time) - camera,
      toAt: at,
      fromZoom: scale.zoom,
      toZoom: target,
      started: performance.now(),
      whole,
    };
    invalidate();
  }

  const nodeIndex = (mark: number) =>
    countUpTo(nodeStarts, scale.positions[source.startPoints[mark]]) - 1;

  const fit = () => fly(fitZoom, points[0], padding().start, true);

  /** The closest view that has every event in it. */
  function fitEvents() {
    if (marks.length === 0) return;
    const first = marks[0].start;
    const last = marks[marks.length - 1].start;
    if (first === last) {
      fly(scale.zoom, first, freeAt(0.4));
      return;
    }
    const { start, end } = padding();
    const stretch = points.slice(countUpTo(points, first) - 1, countUpTo(points, last));
    const zoom = zoomToFit(
      stretch,
      Math.max(vertical ? 40 : 120, length() - start - end),
      1e-13,
      MAX_ZOOM
    );
    fly(zoom, first, start);
  }

  function setActive(id: string) {
    activeId = id;
    wanted = '';
    invalidate();
  }

  /** Zooms in on a stretch until it fills the view or its events stand apart. */
  function zoomTo(first: number, end: number): boolean {
    const from = countUpTo(points, first) - 1;
    const to = countUpTo(points, end);
    const stretch = points.slice(Math.max(0, from), to);
    const { from: left, to: right } = free();
    const goal = (right - left) * 0.55;
    if (stretch.length < 2) return false;
    let zoom = scale.zoom;
    let size = createScale(stretch, zoom).size;
    let gained = 1;
    // Stop as well once everything in it is squeezed: more zoom would only add empty trunk.
    while (zoom < MAX_ZOOM && size < goal && (gained > 0.06 || size < GAP_LIMIT)) {
      zoom = Math.min(MAX_ZOOM, zoom * 1.3);
      const next = createScale(stretch, zoom).size;
      gained = next / Math.max(1, size) - 1;
      size = next;
    }
    if (zoom <= scale.zoom * 1.05 || size < 12) return false;
    const middle = (left + right - (vertical ? 0 : CARD_WIDTH * 0.6) - size) / 2;
    fly(zoom, first, Math.max(padding().start, middle));
    return true;
  }

  function openNode(node: TimelineNode) {
    const first = marks[node.first];
    if (node.first === node.last) {
      setActive(first.id);
      callbacks.onOpen(first.id);
      return;
    }
    if (!zoomTo(first.start, marks[node.last].start)) listNode(node, false);
  }

  function listNode(node: TimelineNode, apart = true) {
    const [first, last] = [marks[node.first], marks[node.last]];
    const { start } = first;
    const end = last.start;
    callbacks.onList({
      start,
      end,
      dateOnly: first.dateOnly && last.dateOnly,
      count: node.last - node.first + 1,
      apart: apart && end > start && scale.zoom < MAX_ZOOM * 0.99,
    });
  }

  function focusNode(node: TimelineNode | undefined) {
    if (!node) return;
    setActive(marks[node.first].id);
    const at = node.x - camera;
    const before = vertical ? CARD_HEIGHT / 2 : -node.shift;
    const size = vertical ? CARD_HEIGHT : node.width;
    const { from, to } = free();
    if (moveInside(at - before, size, from + EDGE, to - EDGE) !== 0)
      fly(scale.zoom, marks[node.first].start, freeAt(0.4));
    callbacks.onFocus(groupOf(node));
  }

  /** Moves to the next card, or to the one nearest the middle when none is active. */
  function step(direction: 1 | -1) {
    if (nodes.length === 0) return;
    const index = indexOf.get(activeId);
    if (index === undefined) {
      const after = countUpTo(nodeStarts, camera + freeAt(0.5));
      focusNode(nodes[clamp(direction > 0 ? after : after - 1, 0, nodes.length - 1)]);
      return;
    }
    focusNode(nodes[clamp(nodeIndex(index) + direction, 0, nodes.length - 1)]);
  }

  function zoomBy(factor: number, at?: number) {
    const index = indexOf.get(activeId);
    const active = index === undefined ? -1 : scale.positions[source.startPoints[index]] - camera;
    const { from, to } = free();
    const place = at ?? (active > from && active < to ? active : freeAt(0.5));
    const base = flight ? flight.toZoom : scale.zoom;
    fly(base * factor, scale.toTime(camera + place), place);
  }

  function goTo(time: number) {
    // At the widest zoom everything is in view already, so come closer.
    const zoom = atFit() ? Math.max(scale.zoom, length() / (30 * DAY)) : scale.zoom;
    fly(zoom, time, freeAt(time >= now ? (vertical ? 0.8 : 0.65) : 0.4));
  }

  function flyTo(id: string): boolean {
    const index = indexOf.get(id);
    if (index === undefined) {
      wanted = id;
      return false;
    }
    setActive(id);
    const point = source.startPoints[index];
    const near = Math.min(
      point > 0 ? points[point] - points[point - 1] : Infinity,
      point + 1 < points.length ? points[point + 1] - points[point] : Infinity
    );
    // Close enough that its nearest neighbour no longer merges with it.
    fly(Math.max(scale.zoom, 118 / near), points[point], freeAt(0.4));
    return true;
  }

  // ---------- Gestures ----------

  type Gesture =
    | { kind: 'pan'; id: number; start: number; camera: number; live: boolean }
    | { kind: 'pinch'; distance: number; zoom: number; time: number };
  let gesture: Gesture | null = null;
  const pointers = new Map<number, { x: number; y: number }>();
  let trail: { at: number; time: number }[] = [];
  let swallowClick = false;
  let lastTap = { time: 0, x: 0, y: 0 };
  let lastWheel = { time: 0, pans: false };

  const local = (event: { clientX: number; clientY: number }) => {
    const box = host.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  };
  const along = (point: { x: number; y: number }) => (vertical ? point.y : point.x);

  function onPointerDown(event: PointerEvent) {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    swallowClick = speed !== 0;
    stop();
    const point = local(event);
    pointers.set(event.pointerId, point);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      for (const id of pointers.keys()) host.setPointerCapture(id);
      gesture = {
        kind: 'pinch',
        distance: Math.max(24, Math.hypot(a.x - b.x, a.y - b.y)),
        zoom: scale.zoom,
        time: scale.toTime(camera + (along(a) + along(b)) / 2),
      };
      return;
    }
    if (pointers.size > 2) return;
    gesture = { kind: 'pan', id: event.pointerId, start: along(point), camera, live: false };
    trail = [{ at: along(point), time: event.timeStamp }];
  }

  function onPointerMove(event: PointerEvent) {
    if (!pointers.has(event.pointerId)) return;
    const point = local(event);
    const before = pointers.get(event.pointerId);
    pointers.set(event.pointerId, point);
    if (!gesture) return;
    if (gesture.kind === 'pinch') {
      const [a, b] = [...pointers.values()];
      if (!b) return;
      const spread = Math.max(24, Math.hypot(a.x - b.x, a.y - b.y));
      setView(gesture.zoom * (spread / gesture.distance), gesture.time, (along(a) + along(b)) / 2);
      invalidate();
      return;
    }
    if (event.pointerId !== gesture.id || !before) return;
    const moved = along(point) - gesture.start;
    if (!gesture.live) {
      if (Math.abs(moved) < DRAG_SLOP) return;
      gesture.live = true;
      // Captured only once it is a drag, so a plain click still reaches the card under it.
      host.setPointerCapture(event.pointerId);
      host.dataset.dragging = 'true';
    }
    camera = gesture.camera - moved;
    limitCamera();
    trail.push({ at: along(point), time: event.timeStamp });
    while (trail.length > 2 && event.timeStamp - trail[0].time > 90) trail.shift();
    invalidate();
  }

  function onPointerUp(event: PointerEvent) {
    const point = pointers.get(event.pointerId);
    if (!point || !pointers.delete(event.pointerId)) return;
    const ended = gesture;
    if (ended?.kind === 'pinch') {
      // The finger that stays down does not start a pan halfway through.
      swallowClick = true;
      if (pointers.size === 0) gesture = null;
      askForEvents();
      return;
    }
    if (!ended || ended.id !== event.pointerId) return;
    gesture = null;
    delete host.dataset.dragging;
    if (ended.live) {
      swallowClick = true;
      const oldest = trail[0];
      const newest = trail[trail.length - 1];
      const elapsed = newest.time - oldest.time;
      if (!prefersReducedMotion() && elapsed > 0 && event.timeStamp - newest.time < 60)
        speed = clamp((newest.at - oldest.at) / elapsed, -6, 6);
      askForEvents();
      invalidate();
      return;
    }
    if (event.type === 'pointercancel' || (event.target as Element).closest?.('button')) return;
    const again =
      event.timeStamp - lastTap.time < 320 &&
      Math.hypot(point.x - lastTap.x, point.y - lastTap.y) < 28;
    lastTap = again ? { time: 0, x: 0, y: 0 } : { time: event.timeStamp, ...point };
    if (again) zoomBy(2.5, along(point));
  }

  function onWheel(event: WheelEvent) {
    event.preventDefault();
    const pinch = event.ctrlKey || event.metaKey;
    const sideways = event.shiftKey || Math.abs(event.deltaX) > Math.abs(event.deltaY);
    // Whole notches come from a mouse wheel; a trackpad sends small steps.
    const notches = (event as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0;
    const mouse = event.deltaMode === 1 || (notches !== 0 && notches % 120 === 0);
    // Scrolling along the trunk pans and across it zooms, for as long as one swipe lasts.
    const pans =
      event.timeStamp - lastWheel.time < 180 ? lastWheel.pans : sideways || (vertical && !mouse);
    lastWheel = { time: event.timeStamp, pans };
    const unit = event.deltaMode === 1 ? 33 : 1;
    if (!pinch && pans) {
      stop();
      camera +=
        (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * unit;
      limitCamera();
      askForEvents();
      invalidate();
      return;
    }
    const at = along(local(event));
    const base = wheel?.zoom ?? scale.zoom;
    const zoom = clamp(
      base * Math.exp(-event.deltaY * unit * (pinch ? 0.01 : 0.0026)),
      fitZoom,
      MAX_ZOOM
    );
    const time = scale.toTime(camera + at);
    stop();
    if (pinch || prefersReducedMotion()) setView(zoom, time, at);
    else wheel = { zoom, time, at };
    askForEvents();
    invalidate();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // Letters move with the keyboard layout, so digits and signs are matched by place as well.
    const is = (keys: string[], codes: string[]) =>
      keys.includes(event.key) || codes.includes(event.code);
    if (is(['ArrowRight', ...(vertical ? ['ArrowDown'] : [])], [])) step(1);
    else if (is(['ArrowLeft', ...(vertical ? ['ArrowUp'] : [])], [])) step(-1);
    else if (is(['+', '='], ['Equal', 'NumpadAdd'])) zoomBy(1.8);
    else if (is(['-', '_'], ['Minus', 'NumpadSubtract'])) zoomBy(1 / 1.8);
    else if (is(['0'], ['Digit0', 'Numpad0'])) fit();
    else if (event.key === 'Home') focusNode(nodes[0]);
    else if (event.key === 'End') focusNode(nodes[nodes.length - 1]);
    else if (event.key === 'Enter' && event.target === host) {
      const index = indexOf.get(activeId);
      if (index === undefined) return;
      openNode(nodes[nodeIndex(index)]);
    } else return;
    event.preventDefault();
    // Moving with the keys speaks through the live region, from one steady place.
    if (event.target !== host) host.focus({ preventScroll: true });
  }

  function onClick(event: MouseEvent) {
    if (swallowClick) {
      swallowClick = false;
      if (event.detail > 0) return;
    }
    const root = (event.target as Element).closest?.(`.${styles.card}`);
    const card = root && cardOf.get(root);
    if (!card) return;
    if ((event.target as Element).closest(`.${styles.cardList}`)) listNode(card.node);
    else openNode(card.node);
  }

  /** Tabbing to a card at the edge brings it into view. */
  function onFocusIn(event: FocusEvent) {
    const root = (event.target as Element).closest?.(`.${styles.card}`);
    const card = root && cardOf.get(root);
    if (!card || gesture || !(event.target as Element).matches(':focus-visible')) return;
    const start = card.node.x - camera - (vertical ? CARD_HEIGHT / 2 : -card.node.shift);
    const size = vertical ? CARD_HEIGHT : card.node.width;
    const { from, to } = free();
    const move = moveInside(start, size, from + EDGE, to - EDGE);
    if (move !== 0) fly(scale.zoom, marks[card.node.first].start, card.node.x - camera + move);
  }

  let brushGrip: number | null = null;
  function onOverview(event: PointerEvent) {
    const box = overview.getBoundingClientRect();
    const x = event.clientX - box.left;
    if (event.type === 'pointerdown') {
      stop();
      overview.setPointerCapture(event.pointerId);
      const held = brush.getBoundingClientRect();
      const inside = event.clientX >= held.left && event.clientX <= held.right;
      brushGrip = inside && held.width < box.width * 0.95 ? x - (held.left - box.left) : null;
      if (brushGrip !== null) return;
    } else if (!overview.hasPointerCapture(event.pointerId)) return;
    const pixel = (value: number) => (value / box.width) * overviewSpan() - 12;
    if (brushGrip === null) {
      camera = scale.toPixel(overviewScale.toTime(pixel(x))) - freeAt(0.5);
    } else {
      camera = scale.toPixel(overviewScale.toTime(pixel(x - brushGrip)));
    }
    limitCamera();
    askForEvents();
    invalidate();
  }

  let hoveredCard: Card | null = null;
  function clearHover() {
    if (!hoveredCard) return;
    hoveredCard = null;
    callbacks.onHover?.(null);
  }
  function onLayerPointerOver(event: PointerEvent) {
    if (event.pointerType === 'touch' || gesture) return;
    const main = (event.target as Element).closest?.(`.${styles.cardMain}`);
    const root = main?.closest?.(`.${styles.card}`);
    const card = root && cardOf.get(root);
    if (!card || card.merged) {
      clearHover();
      return;
    }
    if (card === hoveredCard) return;
    hoveredCard = card;
    const mark = marks[card.node.first];
    if (mark) callbacks.onHover?.({ mark, rect: card.root.getBoundingClientRect() });
  }
  function onLayerPointerOut(event: PointerEvent) {
    if (!hoveredCard) return;
    const next = event.relatedTarget as Element | null;
    if (next && hoveredCard.main.contains(next)) return;
    clearHover();
  }

  const listeners = new AbortController();
  const { signal } = listeners;
  host.addEventListener(
    'pointerdown',
    (event) => {
      clearHover();
      onPointerDown(event);
    },
    { signal }
  );
  host.addEventListener('pointermove', onPointerMove, { signal });
  host.addEventListener('pointerup', onPointerUp, { signal });
  host.addEventListener('pointercancel', onPointerUp, { signal });
  host.addEventListener(
    'wheel',
    (event) => {
      clearHover();
      onWheel(event);
    },
    { passive: false, signal }
  );
  host.addEventListener('keydown', onKeyDown, { signal });
  host.addEventListener(
    'click',
    (event) => {
      clearHover();
      onClick(event);
    },
    { signal }
  );
  host.addEventListener('focusin', onFocusIn, { signal });
  layer.addEventListener('pointerover', onLayerPointerOver, { signal });
  layer.addEventListener('pointerout', onLayerPointerOut, { signal });
  layer.addEventListener('pointerleave', clearHover, { signal });
  // Browsers scroll a clipped box to show focus; the camera does that here.
  host.addEventListener('scroll', () => host.scrollTo(0, 0), { signal });
  overview.addEventListener('pointerdown', onOverview, { signal });
  overview.addEventListener('pointermove', onOverview, { signal });

  function resize() {
    const nextWidth = host.clientWidth;
    const nextHeight = host.clientHeight;
    if (nextWidth === 0 || nextHeight === 0) return;
    const nextOverviewWidth = overview.clientWidth;
    const nextOverviewHeight = overview.clientHeight;
    const hostChanged = nextWidth !== width || nextHeight !== height;
    const overviewChanged =
      nextOverviewWidth !== lastOverviewWidth || nextOverviewHeight !== lastOverviewHeight;
    if (!hostChanged && !overviewChanged) return;

    const hadSize = width > 0 && height > 0;
    const prevVertical = vertical;
    const prevTiers = tiers;
    const prevTrunk = trunk;
    const fitted = showsAll();
    const middle = ready ? scale.toTime(camera + freeAt(0.5)) : 0;
    measure();
    if (hostChanged) {
      findFit();
      scale = createScale(points, Math.max(scale.zoom, fitZoom));
      if (vertical !== prevVertical || tiers !== prevTiers || trunk !== prevTrunk) {
        for (const card of cards.values()) card.place = '';
        shown.clear();
      }
      if (fitted) fitNow();
      else setView(scale.zoom, middle, freeAt(0.5));
      relayout();
    }
    if (domain) ready = true;

    if (hadSize) {
      resizing = true;
      window.clearTimeout(resizeSettleTimer);
      resizeSettleTimer = window.setTimeout(() => {
        resizeSettleTimer = 0;
        resizing = false;
        drawOverview();
        invalidate();
      }, RESIZE_SETTLE_MS);
    } else {
      drawOverview();
    }

    if (ready) {
      // Paint synchronously inside ResizeObserver so resizing the canvas backing store never
      // leaves a transparent frame before the browser paints.
      if (frame) {
        cancelAnimationFrame(frame);
        frame = 0;
      }
      tick(performance.now());
    }
  }

  function makeRoom() {
    if (width === 0) return;
    const whole = showsAll();
    const before = covered;
    measureCovers();
    if (before.start === covered.start && before.end === covered.end) return;
    findFit();
    if (whole && ready) fit();
    else invalidate();
  }

  const coverSizes = new ResizeObserver(makeRoom);
  const observer = new ResizeObserver(resize);
  observer.observe(host);
  observer.observe(overview);
  const themes = new MutationObserver(() => {
    readColors();
    drawOverview();
    invalidate();
  });
  themes.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ANALYTICS_THEME_ATTRIBUTES,
  });
  readColors();

  return {
    /** Replaces the events. The view stays at the time it shows, even with no event left there. */
    setData(data: TimelineData) {
      const fitted = showsAll();
      const middle = ready ? scale.toTime(camera + freeAt(0.5)) : 0;
      ({ marks, now } = data);
      for (const card of cards.values()) card.filled = '';
      const last = marks[marks.length - 1]?.start;
      if (!data.filtered) domain = last === undefined ? null : [marks[0].start, last];
      else if (last !== undefined)
        domain = [
          Math.min(domain?.[0] ?? Infinity, marks[0].start),
          Math.max(domain?.[1] ?? -Infinity, last),
        ];
      const times: number[] = [now, ...(domain ?? [])];
      indexOf.clear();
      marks.forEach((mark, index) => {
        indexOf.set(mark.id, index);
        times.push(mark.start);
        if (mark.end !== null && mark.end > mark.start) times.push(mark.end);
      });
      dateOnly = new Set(marks.filter((mark) => mark.dateOnly).map((mark) => mark.start));
      for (const mark of marks) if (!mark.dateOnly) dateOnly.delete(mark.start);
      const sorted = Float64Array.from(times).sort();
      points = sorted.filter((time, index) => index === 0 || time !== sorted[index - 1]);
      starts = Float64Array.from(marks, (mark) => mark.start);
      source = createSource(marks, points);
      ranges = marks.flatMap((mark, index): Range[] => {
        const end = mark.ongoing ? now : mark.end;
        if (end === null || end <= mark.start) return [];
        return [
          {
            mark: index,
            startPoint: source.startPoints[index],
            endPoint: countUpTo(points, end) - 1,
          },
        ];
      });
      const bySince = new Map<number, TimelineCoverage[]>();
      for (const item of data.coverage) {
        if (item.since === null || BACKFILLED_SOURCES.includes(item.source)) continue;
        if (item.since <= points[0]) continue;
        bySince.set(item.since, [...(bySince.get(item.since) ?? []), item]);
      }
      coverage = [...bySince]
        .sort(([a], [b]) => a - b)
        .map(([since, sources]) => ({ since, sources }));
      ready = domain !== null;
      if (!ready || host.clientWidth === 0) {
        for (const card of cards.values()) card.root.remove();
        cards.clear();
        shown.clear();
        pen.clearRect(0, 0, width, height);
        backdrop.clear();
        nodes = [];
        nodeStarts = new Float64Array(0);
        return;
      }
      measure();
      findFit();
      scale = createScale(points, scale.zoom);
      if (pendingInitialView) {
        const saved = pendingInitialView;
        pendingInitialView = null;
        if (saved.fitted) fitNow();
        else setView(limitZoom(saved.zoom), saved.center, freeAt(0.5));
      } else if (fitted) {
        fitNow();
      } else {
        setView(scale.zoom, middle, freeAt(0.5));
      }
      relayout();
      drawOverview();
      if (wanted) flyTo(wanted);
      invalidate();
    },
    /** Texts changed: a language, or events that finished loading. */
    refreshCards(next?: TimelineLabels) {
      if (next) {
        labels = next;
        coverageTextWidth.clear();
        backdrop.forgetTexts();
        for (const card of cards.values()) card.content = '';
        drawOverview();
      }
      for (const card of cards.values()) card.filled = '';
      changed = true;
      invalidate();
    },
    setActive,
    flyTo,
    goTo,
    goToNow: () => goTo(now),
    /** Points at an event without selecting it. */
    pointAt(id: string) {
      if (id === pointedId) return;
      pointedId = id;
      invalidate();
    },
    /** The panels that float over the canvas. The whole view makes room for them. */
    setCovers(next: Element[]) {
      covers = next;
      coverSizes.disconnect();
      for (const panel of next) coverSizes.observe(panel);
      makeRoom();
    },
    fit,
    fitEvents,
    step,
    zoomBy,
    zoomTo,
    destroy() {
      cancelAnimationFrame(frame);
      window.clearTimeout(needTimer);
      window.clearTimeout(resizeSettleTimer);
      backdrop.destroy();
      listeners.abort();
      observer.disconnect();
      coverSizes.disconnect();
      themes.disconnect();
      for (const element of [scenery, canvas, layer, strip, brush, probe]) element.remove();
    },
  };
}

export type TimelineEngine = ReturnType<typeof createTimeline>;
