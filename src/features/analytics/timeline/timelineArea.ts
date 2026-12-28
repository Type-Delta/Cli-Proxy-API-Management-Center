/*
 * Panels float over the canvas. These functions work out which stretch along the trunk they leave
 * free, so that whatever the page shows on request lands where it can be seen.
 */

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Pixels covered at the start and the end of the view, along the trunk. */
export interface Covered {
  start: number;
  end: number;
}

/** Clear space between a panel and what is placed beside it. */
const GAP = 12;
/** A panel that only touches the cards' edge does not cover them. */
const TOUCH = 6;
/** With less than this left there is no free side to aim for. */
const LEAST_FREE = 90;

/**
 * What `panels` cover of `host`. `band` is where cards are, across the trunk: a panel beside that
 * band covers nothing. A panel counts for the end of the view it is nearer to. On a vertical trunk
 * that is always the bottom: a keyboard can push the panel up, but nothing below it can be seen.
 */
export function coveredEdges(host: Box, panels: Box[], band: Covered, vertical: boolean): Covered {
  const covered = { start: 0, end: 0 };
  const [from, to] = vertical ? [host.top, host.bottom] : [host.left, host.right];
  const origin = vertical ? host.left : host.top;
  for (const panel of panels) {
    const [start, end] = vertical ? [panel.top, panel.bottom] : [panel.left, panel.right];
    const [near, far] = vertical ? [panel.left, panel.right] : [panel.top, panel.bottom];
    if (end <= start || end <= from || start >= to) continue;
    if (far - TOUCH <= origin + band.start || near + TOUCH >= origin + band.end) continue;
    if (vertical || start + end > from + to) covered.end = Math.max(covered.end, to - start + GAP);
    else covered.start = Math.max(covered.start, end - from + GAP);
  }
  return to - from - covered.start - covered.end < LEAST_FREE ? { start: 0, end: 0 } : covered;
}

/** How far something at `start`, `size` long, has to move to lie inside `from` to `to`. */
export function moveInside(start: number, size: number, from: number, to: number): number {
  if (start < from || size > to - from) return from - start;
  return start + size > to ? to - size - start : 0;
}
