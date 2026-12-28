import { describe, expect, test } from 'bun:test';
import {
  CARD_GAP,
  COLUMN_GAP,
  NODE_GAP,
  STEM_CLEAR,
  STEM_MARGIN,
  createSource,
  layoutTimeline,
  type TimelineNode,
} from '@/features/analytics/timeline/timelineLayout';
import {
  DAY,
  GAP_LIMIT,
  createScale,
  squeeze,
  ticksBetween,
  tickStep,
  unsqueeze,
  zoomToFit,
} from '@/features/analytics/timeline/timelineScale';
import { TIMELINE_CLASSES, type TimelineMark } from '@/types/timeline';

const HOUR = 3_600_000;
const START = Date.UTC(2026, 0, 1);

/** Small seeded generator, so a failing case can be repeated. */
function random(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function marksAt(times: number[], change: Partial<TimelineMark> = {}): TimelineMark[] {
  return [...times]
    .sort((a, b) => a - b)
    .map((start, index) => ({
      id: String(index),
      start,
      end: null,
      ongoing: false,
      kind: 'cpa.updated',
      class: TIMELINE_CLASSES[index % 5],
      severity: index % 17 === 0 ? 'critical' : 'info',
      dateOnly: false,
      ...change,
    }));
}

const pointsOf = (marks: TimelineMark[]) =>
  Float64Array.from([...new Set(marks.map((mark) => mark.start))]);

function layout(marks: TimelineMark[], zoom: number, tiers: number) {
  const points = pointsOf(marks);
  const scale = createScale(points, zoom);
  return { scale, nodes: layoutTimeline(createSource(marks, points), scale, { tiers }) };
}

/** Bursts, quiet weeks and repeated times, which is what a real journal looks like. */
function randomTimes(next: () => number, count: number) {
  const times: number[] = [];
  let time = START;
  while (times.length < count) {
    time += next() < 0.15 ? next() * 40 * DAY : next() < 0.1 ? 0 : next() * 9 * HOUR;
    times.push(Math.round(time));
  }
  return times;
}

const sideOf = (nodes: TimelineNode[], side: number) => nodes.filter((node) => node.side === side);
const cardOf = ({ x, shift, width }: TimelineNode) => ({
  left: x + shift,
  right: x + shift + width,
});

/** No card touches another, and every card covers its own stem. */
function expectNoOverlap(nodes: TimelineNode[], tiers: number) {
  nodes.forEach((node, index) => {
    if (index > 0) expect(node.x - nodes[index - 1].x).toBeGreaterThanOrEqual(NODE_GAP);
    const { left, right } = cardOf(node);
    expect(node.x - left).toBeGreaterThanOrEqual(STEM_MARGIN - 1e-6);
    expect(right - node.x).toBeGreaterThanOrEqual(STEM_MARGIN - 1e-6);
    expect(node.tier).toBeLessThan(tiers);
  });
  for (const side of [0, 1])
    for (let tier = 0; tier < tiers; tier += 1) {
      const row = sideOf(nodes, side).filter((node) => node.tier === tier);
      for (let index = 1; index < row.length; index += 1)
        expect(cardOf(row[index]).left - cardOf(row[index - 1]).right).toBeGreaterThanOrEqual(
          CARD_GAP - 1e-6
        );
    }
}

/** How many times a stem has to run behind a card nearer the trunk. */
function stemsBehind(nodes: TimelineNode[]) {
  let count = 0;
  for (const side of [0, 1]) {
    const cards = sideOf(nodes, side);
    for (const node of cards)
      for (const other of cards) {
        const { left, right } = cardOf(other);
        if (other.tier < node.tier && node.x > left - STEM_CLEAR && node.x < right + STEM_CLEAR)
          count += 1;
      }
  }
  return count;
}

describe('timeline scale', () => {
  test('squeezes only what is longer than the limit, and back', () => {
    expect(squeeze(GAP_LIMIT)).toBe(GAP_LIMIT);
    expect(squeeze(GAP_LIMIT * 100)).toBeLessThan(GAP_LIMIT * 2);
    for (const pixels of [0, 5, GAP_LIMIT, 131, 900, 1e6])
      expect(Math.abs(unsqueeze(squeeze(pixels)) / (pixels || 1) - (pixels ? 1 : 0))).toBeLessThan(
        1e-9
      );
  });

  test('converts time to pixels and back everywhere, also outside the events', () => {
    const next = random(7);
    const points = pointsOf(marksAt(randomTimes(next, 200)));
    for (const zoom of [1e-8, 1e-6, 1e-4]) {
      const scale = createScale(points, zoom);
      let previous = -Infinity;
      for (let step = -20; step <= 220; step += 1) {
        const time = points[0] + ((points[199 % points.length] - points[0]) * step) / 200;
        const pixel = scale.toPixel(time);
        expect(pixel).toBeGreaterThan(previous);
        previous = pixel;
        expect(Math.abs(scale.toTime(pixel) - time) * zoom).toBeLessThan(0.01);
      }
    }
  });

  test('finds the zoom that fits a width', () => {
    const points = pointsOf(marksAt(randomTimes(random(3), 300)));
    const zoom = zoomToFit(points, 1200, 1e-13, 0.03);
    expect(Math.abs(createScale(points, zoom).size - 1200)).toBeLessThan(1);
  });

  test('ticks follow the calendar', () => {
    const from = new Date(2026, 0, 30, 5).getTime();
    const to = new Date(2026, 3, 2).getTime();
    expect(ticksBetween(from, to, 30 * DAY).map((time) => new Date(time).getMonth())).toEqual([
      1, 2, 3,
    ]);
    expect(ticksBetween(from, to, 7 * DAY).map((time) => new Date(time).getDate())).toEqual([
      1, 8, 15, 22, 1, 8, 15, 22, 1,
    ]);
    expect(tickStep(70 / DAY, 62)).toBe(DAY);
  });
});

describe('timeline layout', () => {
  test('keeps every event once, without overlaps, in a bounded number of rows', () => {
    for (let seed = 1; seed <= 40; seed += 1) {
      const next = random(seed);
      const marks = marksAt(randomTimes(next, 20 + Math.floor(next() * 400)));
      for (const zoom of [1e-9, 1e-8, 1e-7, 1e-6, 1e-5, 1e-3]) {
        const tiers = 1 + (seed % 4);
        const { nodes } = layout(marks, zoom, tiers);
        let expected = 0;
        for (const node of nodes) {
          expect(node.first).toBe(expected);
          expected = node.last + 1;
        }
        expect(expected).toBe(marks.length);
        expectNoOverlap(nodes, tiers);
      }
    }
  });

  test('interleaves cards instead of stacking them', () => {
    // Positions read from a real view that used to climb to the fifth row: six launches, a tight
    // group of five, one of seven and what follows.
    const launches = [0, 58, 179, 200, 267, 306];
    const groups = [375, 377, 379, 381, 383, 441, 443, 445, 447, 449, 451, 453, 540, 542, 640];
    const times = [...launches, ...groups].map((pixels) => START + pixels * HOUR);
    const { nodes } = layout(marksAt(times), 1 / HOUR, 3);
    expect(nodes.map((node) => node.last - node.first + 1)).toEqual([1, 1, 1, 1, 1, 1, 5, 7, 2, 1]);
    expect(Math.max(...nodes.map((node) => node.tier))).toBeLessThanOrEqual(1);
    expect(stemsBehind(nodes)).toBe(0);
    expectNoOverlap(nodes, 3);
  });

  test('an even stretch lies like bricks in two rows a side', () => {
    const times = Array.from({ length: 60 }, (_, index) => START + index * 64 * HOUR);
    const { nodes } = layout(marksAt(times), 1 / HOUR, 3);
    expect(nodes).toHaveLength(60);
    expect(Math.max(...nodes.map((node) => node.tier))).toBe(1);
    expect(stemsBehind(nodes)).toBe(0);
  });

  test('a stem runs behind a card before events are merged', () => {
    const times = Array.from({ length: 40 }, (_, index) => START + index * 42 * HOUR);
    const { nodes } = layout(marksAt(times), 1 / HOUR, 3);
    expect(nodes).toHaveLength(40);
    expect(stemsBehind(nodes)).toBeGreaterThan(0);
    expectNoOverlap(nodes, 3);
  });

  test('a vertical trunk keeps one column of cards apart', () => {
    const marks = marksAt(randomTimes(random(11), 300));
    const { nodes } = layout(marks, 2e-7, 0);
    for (let index = 1; index < nodes.length; index += 1)
      expect(nodes[index].x - nodes[index - 1].x).toBeGreaterThanOrEqual(COLUMN_GAP);
  });

  test('merges the closest neighbours, not whatever comes first', () => {
    // A lone event, then a tight pair, one row to a side. The pair is what merges.
    const times = [0, 60, 120, 124, 200].map((pixels) => START + pixels * HOUR);
    const { nodes } = layout(marksAt(times), 1 / HOUR, 1);
    expect(nodes.some((node) => node.first <= 2 && node.last >= 3)).toBe(true);
    const spans = nodes.map((node) => node.x2 - node.x);
    expect(Math.max(...spans)).toBeLessThan(130);
  });

  test('an even stretch gives even cards', () => {
    const times = Array.from({ length: 600 }, (_, index) => START + index * 4 * HOUR);
    const { nodes } = layout(marksAt(times), 1 / HOUR, 3);
    const counts = nodes.map((node) => node.last - node.first + 1);
    expect(Math.max(...counts)).toBeLessThanOrEqual(Math.min(...counts.slice(0, -1)) * 6);
  });

  test('events elsewhere do not disturb cards far away', () => {
    const near = randomTimes(random(5), 60);
    const far = near[near.length - 1] + 900 * DAY;
    const alone = layout(marksAt(near), 1e-6, 3).nodes;
    const joined = layout(marksAt([...near, far, far + HOUR]), 1e-6, 3).nodes;
    // Only the last cards know what comes after them.
    const settled = alone.length - 3;
    expect(settled).toBeGreaterThan(5);
    expect(joined.slice(0, settled)).toEqual(alone.slice(0, settled));
  });

  test('stays quick with 25,000 events', () => {
    const marks = marksAt(randomTimes(random(9), 25_000));
    const points = pointsOf(marks);
    const source = createSource(marks, points);
    const zooms = Array.from({ length: 20 }, (_, index) => 1e-9 * 2 ** index);
    const started = performance.now();
    for (const zoom of zooms) layoutTimeline(source, createScale(points, zoom), { tiers: 4 });
    const average = (performance.now() - started) / zooms.length;
    console.log(`25,000 events: ${average.toFixed(1)} ms per layout`);
    // Far above the usual few milliseconds: this catches a quadratic layout, not a slow machine.
    expect(average).toBeLessThan(250);
  });
});
