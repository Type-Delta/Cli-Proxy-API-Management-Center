import { TIMELINE_CLASSES, type TimelineMark } from '@/types/timeline';
import type { TimelineScale } from './timelineScale';

/*
 * Turns events into cards. Each card stands above or below the trunk in one of a few rows, joined
 * to it by a stem. A card may slide sideways along its stem, so cards interleave like bricks and
 * stay near the trunk. Events that cannot all have a card are merged, closest neighbours first.
 * The result depends on the events and the zoom only, never on the part of the timeline in view,
 * so panning leaves every card where it is.
 */

export const CARD_HEIGHT = 44;
export const CARD_WIDTH = 224;
/** Where the stem meets a card that has all the room it wants: the middle of its icon badge. */
export const STEM_INSET = 20;
/** The stem stays at least this far from either end of its card. */
export const STEM_MARGIN = 14;
/** Clear space between a card and the stem of another card that passes it. */
export const STEM_CLEAR = 10;
/** Clear space kept between two cards of one row. */
export const CARD_GAP = 10;
/** Closest two nodes may stand on the trunk, so their dots do not touch. */
export const NODE_GAP = 17;
/** On a vertical trunk cards share one column, so their nodes keep a card's height apart. */
export const COLUMN_GAP = CARD_HEIGHT + CARD_GAP;

/** A range of events as indexes into the marks, both inclusive. */
interface Group {
  first: number;
  last: number;
}

export interface TimelineNode extends Group {
  /** Pixel position of the first and the last event on the trunk. */
  x: number;
  x2: number;
  /** 0 above the trunk, 1 below. Always 0 on a vertical trunk. */
  side: 0 | 1;
  /** 0 is the row nearest the trunk. */
  tier: number;
  /** From the stem to the card's left edge; negative, as a card always covers its stem. */
  shift: number;
  width: number;
  critical: number;
}

/** The facts about the events that hold at every zoom. */
export interface TimelineSource {
  marks: TimelineMark[];
  /** Index of each event's start in the scale's points. */
  startPoints: Int32Array;
  /** Running event totals: one row per class, then one for critical events. */
  totals: Int32Array[];
}

export function createSource(marks: TimelineMark[], points: Float64Array): TimelineSource {
  const startPoints = new Int32Array(marks.length);
  const totals = [...TIMELINE_CLASSES, 'critical'].map(() => new Int32Array(marks.length + 1));
  const critical = totals[TIMELINE_CLASSES.length];
  let point = 0;
  marks.forEach((mark, index) => {
    while (points[point] < mark.start) point += 1;
    startPoints[index] = point;
    for (const total of totals) total[index + 1] = total[index];
    totals[TIMELINE_CLASSES.indexOf(mark.class)][index + 1] += 1;
    if (mark.severity === 'critical') critical[index + 1] += 1;
  });
  return { marks, startPoints, totals };
}

/** Events per class in a node, in the order of TIMELINE_CLASSES. */
export const classCounts = ({ totals }: TimelineSource, { first, last }: Group): number[] =>
  TIMELINE_CLASSES.map((_, index) => totals[index][last + 1] - totals[index][first]);

/** Counts from 1000 on are shortened ("1.2K"), so four characters are the most a count needs. */
const digits = (count: number) => Math.min(4, String(count).length);

/** Wide enough for the total, an icon and a count per class, the alert, and the list button. */
function mergedWidth(count: number, counts: number[], critical: number): number {
  let icons = 0;
  for (const value of counts) if (value > 0) icons += 25 + 7 * digits(value);
  if (critical > 0) icons += 25 + 7 * digits(critical);
  return Math.max(160, 24 + 10 * digits(count) + Math.max(92, icons) + 30);
}

/** Merges the closest neighbours until all nodes stand at least `gap` pixels apart. */
function separate(position: Float64Array, gap: number): Group[] {
  const groups: Group[] = [];
  // Events within a few pixels always end up together; joining them first keeps this linear.
  for (let index = 0; index < position.length; index += 1) {
    const last = groups[groups.length - 1];
    if (last && position[index] - position[last.first] < gap / 8) last.last = index;
    else groups.push({ first: index, last: index });
  }

  const next = groups.map((_, index) => index + 1);
  const previous = groups.map((_, index) => index - 1);
  const gone = new Uint8Array(groups.length);
  /** A pair that stands too close, by the length the merged node would have. */
  const heap: { cost: number; left: number; right: number; end: number }[] = [];
  const push = (left: number) => {
    const right = next[left];
    if (right >= groups.length) return;
    if (position[groups[right].first] - position[groups[left].first] >= gap) return;
    const end = groups[right].last;
    // The tiny share of `left` settles ties the same way every time.
    const cost = position[end] - position[groups[left].first] + left * 1e-7;
    const item = { cost, left, right, end };
    let slot = heap.length;
    heap.push(item);
    while (slot > 0) {
      const parent = (slot - 1) >> 1;
      if (item.cost >= heap[parent].cost) break;
      heap[slot] = heap[parent];
      slot = parent;
    }
    heap[slot] = item;
  };
  const pop = () => {
    const top = heap[0];
    const item = heap.pop();
    if (!item || heap.length === 0) return top;
    let slot = 0;
    for (;;) {
      let child = slot * 2 + 1;
      if (child >= heap.length) break;
      if (child + 1 < heap.length && heap[child + 1].cost < heap[child].cost) child += 1;
      if (heap[child].cost >= item.cost) break;
      heap[slot] = heap[child];
      slot = child;
    }
    heap[slot] = item;
    return top;
  };

  for (let index = 0; index + 1 < groups.length; index += 1) push(index);
  while (heap.length > 0) {
    const { left, right, end } = pop();
    // Skip pairs that changed since they were queued; the change queued them again.
    if (gone[left] || gone[right] || next[left] !== right || groups[right].last !== end) continue;
    groups[left].last = end;
    gone[right] = 1;
    next[left] = next[right];
    if (next[left] < groups.length) previous[next[left]] = left;
    push(left);
    if (previous[left] >= 0) push(previous[left]);
  }
  return groups.filter((_, index) => !gone[index]);
}

export interface TimelineLayoutOptions {
  /** Rows on each side of a horizontal trunk; 0 lays out a vertical trunk with one column. */
  tiers: number;
}

export function layoutTimeline(
  source: TimelineSource,
  scale: TimelineScale,
  { tiers }: TimelineLayoutOptions
): TimelineNode[] {
  const { startPoints, totals } = source;
  const position = Float64Array.from(startPoints, (point) => scale.positions[point]);
  const criticals = totals[TIMELINE_CLASSES.length];
  const groups = separate(position, tiers === 0 ? COLUMN_GAP : NODE_GAP);

  const toNode = (group: Group): TimelineNode => {
    const { first, last } = group;
    const critical = criticals[last + 1] - criticals[first];
    return {
      first,
      last,
      x: position[first],
      x2: position[last],
      side: 0,
      tier: 0,
      shift: -STEM_INSET,
      width:
        last > first
          ? mergedWidth(last - first + 1, classCounts(source, group), critical)
          : CARD_WIDTH,
      critical,
    };
  };
  if (tiers === 0) return groups.map(toNode);

  /*
   * Cards are placed in time order. A row only needs to remember where its last card ends and
   * where that card's stem stands, for both sides. The state after every placed card is kept, one
   * row of `states` each, so a merge can step back.
   */
  const size = tiers * 4;
  const endAt = (side: number, tier: number) => side * tiers + tier;
  const stemAt = (side: number, tier: number) => (2 + side) * tiers + tier;
  let states = new Float64Array(size * 64);
  // No card reaches further left than the first event's own.
  states.fill(-STEM_INSET - CARD_GAP, 0, tiers * 2);
  states.fill(-Infinity, tiers * 2, size);
  const placed: TimelineNode[] = [];
  const waiting = groups.reverse().map(toNode);

  /**
   * The best row for a node on one side: the nearest one where it fits clear of every stem. If it
   * would stand in the way of the next stem there, it goes one row farther out, so that the next
   * card can lie under it. A higher `rank` is worse: from `tiers + 1` on its stem has to run behind
   * a card, and at `NO_ROOM` nothing is free.
   */
  const NO_ROOM = tiers * 2 + 1;
  const findPlace = (node: TimelineNode, side: number, state: number, nextStem: number) => {
    const { x, width } = node;
    const slide = (least: number) =>
      Math.max(
        least,
        x - width + STEM_MARGIN,
        Math.min(x - STEM_INSET, nextStem - STEM_CLEAR - width)
      );
    /** The next card would have room in a row nearer than the one looked at. */
    let under = false;
    let blocking: { rank: number; tier: number; left: number } | null = null;
    let behind = { rank: NO_ROOM, tier: 0, left: 0 };
    for (let tier = 0; tier < tiers; tier += 1) {
      const least = states[state + endAt(side, tier)] + CARD_GAP;
      const roomBelow = under;
      under ||= Math.max(least, x + STEM_CLEAR) <= nextStem - STEM_MARGIN;
      if (least > x - STEM_MARGIN) continue;
      let clear = least;
      let open = true;
      for (let other = 0; other < tiers; other += 1) {
        // Stems of cards farther out pass this row; this card's stem passes the nearer rows.
        if (other > tier) clear = Math.max(clear, states[state + stemAt(side, other)] + STEM_CLEAR);
        if (other < tier && states[state + endAt(side, other)] + STEM_CLEAR > x) open = false;
      }
      if (open && clear <= x - STEM_MARGIN) {
        const left = slide(clear);
        const passable = left + width + STEM_CLEAR <= nextStem;
        if (passable || roomBelow) return { rank: tier, tier, left };
        blocking ??= { rank: tier + 1, tier, left };
      } else if (behind.rank === NO_ROOM) {
        behind = { rank: tiers + 1 + tier, tier, left: slide(least) };
      }
    }
    return blocking ?? behind;
  };

  while (waiting.length > 0) {
    const node = waiting[waiting.length - 1];
    const state = placed.length * size;
    if (state + size * 2 > states.length) {
      const grown = new Float64Array(states.length * 2);
      grown.set(states);
      states = grown;
    }
    // Sides mostly alternate, so the node after the next is the one whose stem comes up here.
    const nextStem = waiting[waiting.length - 3]?.x ?? Infinity;
    const turn = placed.length > 0 ? 1 - placed[placed.length - 1].side : 0;
    const wanted = findPlace(node, turn, state, nextStem);
    const other = findPlace(node, 1 - turn, state, nextStem);
    const swap = other.rank < wanted.rank;
    const { rank, tier, left } = swap ? other : wanted;
    waiting.pop();
    placed.push(node);

    if (rank < NO_ROOM) {
      node.side = (swap ? 1 - turn : turn) as 0 | 1;
      node.tier = tier;
      node.shift = left - node.x;
      states.copyWithin(state + size, state, state + size);
      states[state + size + endAt(node.side, node.tier)] = left + node.width;
      states[state + size + stemAt(node.side, node.tier)] = node.x;
      continue;
    }

    // No room. Among the nodes standing in each other's way, merge the two closest.
    let best = placed.length - 2;
    let cost = Infinity;
    for (let index = placed.length - 2; index >= 0; index -= 1) {
      const span = placed[index + 1].x2 - placed[index].x;
      if (span <= cost) {
        cost = span;
        best = index;
      }
      const { x, shift, width } = placed[index];
      if (x + shift + width + CARD_GAP <= node.x - STEM_MARGIN) break;
    }
    for (let index = placed.length - 1; index > best + 1; index -= 1) waiting.push(placed[index]);
    waiting.push(toNode({ first: placed[best].first, last: placed[best + 1].last }));
    placed.length = best;
  }
  return placed;
}
