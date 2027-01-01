import { prefersReducedMotion } from '@/hooks/motion';
import { WIDE, eachDot, landscape, lettering, pickBiomes } from './timelineBraille';
import {
  cutPeriods,
  periodNumber,
  periodStart,
  periodUnit,
  type Period,
  type PeriodUnit,
} from './timelinePeriods';
import type { TimelineScale } from './timelineScale';

/*
 * The Timeline's background: a biome of braille dots for each day, month or year in view, with its
 * name in giant type. The zoom picks the unit. A biome lies exactly on its stretch of the trunk;
 * its name stays in view for as long as it does.
 *
 * Art is painted once into pictures, and a frame only places those.
 */

export interface PeriodText {
  /** "14", "DEC" or "2026". */
  name: string;
  /** What the name leaves out: "MON, DEC 2026" or "2026". */
  rest: string;
}

export interface BackdropView {
  scale: TimelineScale;
  camera: number;
  width: number;
  height: number;
  /** Where the overview strip begins; names are cut off there. */
  floor: number;
  /** From where the overlays at the top end down to the cards nearest the trunk. */
  top: number;
  cards: number;
  /** Names keep to this stretch of the trunk: the biomes at its ends go on outside it. */
  first: number;
  last: number;
  /** Across a vertical trunk, names begin where the cards do. */
  column: number;
  ratio: number;
  vertical: boolean;
}

const FADE_MS = 260;
/** This share of a letter's height is cut off at the bottom. */
const CROP = 0.13;
const MARGIN = 24;
/** A braille character in pixels, two by four dots with a little more room around them. */
const CELL = { width: 7, height: 13.5 };
const PITCH = 3.25;
const DOT = 2;
const PICTURES = 40;
/** Finer screens would only make the pictures larger: a dot is two pixels wide without that. */
const MOST_RATIO = 2;
const INK = { land: 0.5, name: 0.95, body: 0.1, rest: 0.9 };

export function createBackdrop(
  canvas: HTMLCanvasElement,
  textOf: (time: number, unit: PeriodUnit) => PeriodText
) {
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D;
  let points: TimelineScale['points'] = Float64Array.of(0);
  const starts = new Map<PeriodUnit, Float64Array>();
  const cuts = new Map<PeriodUnit, { scale: TimelineScale; periods: Period[]; biomes: number[] }>();
  /** Painted art by what it shows, the most recently used last. */
  const pictures = new Map<string, HTMLCanvasElement>();
  const texts = new Map<string, PeriodText>();
  const sampler = document.createElement('canvas').getContext('2d', {
    willReadFrequently: true,
  }) as CanvasRenderingContext2D;
  let ink = '';
  let font = 'sans-serif';
  let mono = 'monospace';
  let ratio = 1;
  let unit: PeriodUnit | null = null;
  let leaving: PeriodUnit | null = null;
  let changedAt = 0;

  function periodsOf(of: PeriodUnit, scale: TimelineScale) {
    const known = cuts.get(of);
    if (known?.scale === scale) return known;
    if (points !== scale.points) {
      points = scale.points;
      starts.clear();
    }
    const first = starts.get(of) ?? points.map((time) => periodStart(time, of));
    starts.set(of, first);
    const periods = cutPeriods(points, scale.positions, first, scale.zoom);
    const biomes = pickBiomes(periods.map((period) => periodNumber(period.start, of)));
    const cut = { scale, periods, biomes };
    cuts.set(of, cut);
    return cut;
  }

  /** The picture of some rows of braille, painted when it is first asked for. */
  function picture(key: string, rows: () => string[]): HTMLCanvasElement {
    const known = pictures.get(key);
    if (known) {
      pictures.delete(key);
      pictures.set(key, known);
      return known;
    }
    const text = rows();
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round((text[0]?.length ?? 0) * CELL.width * ratio));
    canvas.height = Math.max(1, Math.round(text.length * CELL.height * ratio));
    const brush = canvas.getContext('2d') as CanvasRenderingContext2D;
    brush.scale(ratio, ratio);
    brush.fillStyle = ink;
    brush.beginPath();
    eachDot(text, (x, y) =>
      brush.roundRect(
        (x >> 1) * CELL.width + (x & 1) * PITCH + 0.5,
        (y >> 2) * CELL.height + (y & 3) * PITCH + 0.5,
        ...[DOT, DOT, DOT / 2]
      )
    );
    brush.fill();
    pictures.set(key, canvas);
    if (pictures.size > PICTURES) pictures.delete(pictures.keys().next().value ?? '');
    return canvas;
  }

  function place(art: HTMLCanvasElement, x: number, y: number, alpha: number) {
    pen.globalAlpha = alpha;
    pen.drawImage(art, x, y, art.width / ratio, art.height / ratio);
  }

  /** The giant name in braille, from which dots its letters cover. */
  function nameRows(name: string, size: number, base: number, columns: number, rows: number) {
    const [wide, tall] = [columns * 2, rows * 4];
    sampler.canvas.width = wide;
    sampler.canvas.height = tall;
    sampler.scale(2 / CELL.width, 4 / CELL.height);
    sampler.font = `800 ${size}px ${font}`;
    sampler.textBaseline = 'alphabetic';
    sampler.fillText(name, 0, base);
    const { data } = sampler.getImageData(0, 0, wide, tall);
    return lettering(columns, rows, (x, y) => data[(y * wide + x) * 4 + 3] / 255);
  }

  /** `from` to `to` is the room for the name; `left` to `bottom` is what is in view of it. */
  function drawName(
    text: PeriodText,
    [from, to]: [number, number],
    { left, top, bottom }: { left: number; top: number; bottom: number },
    view: BackdropView,
    alpha: number
  ) {
    const { vertical } = view;
    const floor = vertical ? bottom : view.floor;
    const room = Math.min(to - from, vertical ? to - from : view.width);
    const margin = Math.min(MARGIN, room * 0.08);
    pen.textAlign = 'left';
    pen.textBaseline = 'alphabetic';
    pen.font = `800 100px ${font}`;
    const measured = pen.measureText(text.name);
    const ascent = measured.actualBoundingBoxAscent / 100;
    // Steps, so that a name is not painted anew for every frame of a zoom.
    const size =
      Math.floor(
        Math.min(
          ((room - margin * 2) / measured.width) * 100,
          ((floor - top) * (vertical ? 0.66 : 0.44)) / ascent
        ) / 4
      ) * 4;
    if (size < 24) return;
    const at = (wide: number) =>
      Math.max(from + margin, Math.min(Math.max(from, left) + margin, to - wide - margin));
    const wide = (measured.width * size) / 100;
    const tall = ascent * size;
    const head = floor + tall * CROP - tall;
    const x = at(wide) - size * 0.06;
    // The biome keeps clear of the letters, or the dots of both would run together.
    pen.globalCompositeOperation = 'destination-out';
    pen.globalAlpha = alpha;
    pen.font = `800 ${size}px ${font}`;
    pen.lineWidth = CELL.width * 2;
    pen.lineJoin = 'round';
    pen.fillText(text.name, x, head + tall);
    pen.strokeText(text.name, x, head + tall);
    pen.globalCompositeOperation = 'source-over';
    const art = picture(`name/${text.name}/${size}`, () =>
      nameRows(
        ...([text.name, size, tall] as const),
        Math.ceil(wide / CELL.width) + 1,
        Math.ceil((floor - head) / CELL.height)
      )
    );
    // A faint solid body makes the letters readable at a glance.
    pen.globalAlpha = alpha * INK.body;
    pen.fillStyle = ink;
    pen.save();
    pen.beginPath();
    pen.rect(x, 0, wide + size, floor);
    pen.clip();
    pen.fillText(text.name, x, head + tall);
    pen.restore();
    place(art, x, head, alpha * INK.name);
    if (!text.rest) return;
    pen.font = `700 100px ${mono}`;
    const length = pen.measureText(text.rest).width / 100;
    // Above the cards, or right above the name where cards leave no such room.
    const small = Math.min(vertical ? size * 0.16 : 24, (room - margin * 2) / length);
    // A phone on its side has no such room either; the date at the top has to do there.
    if (small < 8 || (!vertical && view.top + small >= view.cards)) return;
    const line = vertical ? head - small * 0.5 : view.top + small;
    const start = at(length * small);
    pen.clearRect(start - 5, line - small * 0.9, length * small + 10, small * 1.2);
    pen.font = `700 ${small}px ${mono}`;
    pen.globalAlpha = alpha * INK.rest;
    pen.fillStyle = ink;
    pen.fillText(text.rest, start, line);
  }

  function drawUnit(of: PeriodUnit, view: BackdropView, alpha: number) {
    const { scale, camera, width, height, vertical } = view;
    const length = vertical ? height : width;
    const rows = Math.ceil(height / CELL.height);
    const wide = (WIDE / 2) * CELL.width;
    const { periods, biomes } = periodsOf(of, scale);
    for (let index = 0; index < periods.length; index += 1) {
      const period = periods[index];
      // The first one has no start in time; it begins outside the view at any camera position.
      const from = Math.max(period.from, view.first - length) - camera;
      const to = period.to - camera;
      if (to <= 0) continue;
      if (from >= length) break;
      const [start, end] = [Math.max(from, 0), Math.min(to, length)];
      const shown = vertical
        ? { left: 0, right: width, top: start, bottom: end }
        : { left: start, right: end, top: 0, bottom: height };

      pen.save();
      pen.beginPath();
      pen.rect(shown.left, shown.top, shown.right - shown.left, shown.bottom - shown.top);
      pen.clip();
      const biome = biomes[index];
      const art = picture(`land/${biome}/${rows}`, () => landscape(biome, rows));
      // It stands on the bottom of the view, or of its own stretch of a vertical trunk.
      const top = shown.bottom - rows * CELL.height;
      const first = vertical ? 0 : from + Math.floor((start - from) / wide) * wide;
      for (let x = first; x < shown.right; x += wide) place(art, x, top, alpha * INK.land);
      const reach: [number, number] = vertical
        ? [view.column, width]
        : [Math.max(period.from, view.first) - camera, Math.min(period.to, view.last) - camera];
      drawName(describe(period.start, of), reach, shown, view, alpha);
      pen.restore();
    }
    pen.globalAlpha = 1;
  }

  function describe(time: number, of: PeriodUnit): PeriodText {
    const key = `${of}${time}`;
    const known = texts.get(key) ?? textOf(time, of);
    texts.set(key, known);
    return known;
  }

  return {
    setStyle(next: { ink: string; font: string; mono: string }) {
      ({ ink, font, mono } = next);
      pictures.clear();
    },
    /** The language changed. */
    forgetTexts: () => texts.clear(),
    clear: () => pen.clearRect(0, 0, canvas.width, canvas.height),
    /** Draws the view and returns whether one unit is still fading into the next. */
    draw(view: BackdropView, time: number): boolean {
      const next = periodUnit(view.scale.zoom);
      if (next !== unit) {
        leaving = prefersReducedMotion() ? null : unit;
        unit = next;
        changedAt = time;
      }
      const left = leaving ? 1 - (time - changedAt) / FADE_MS : 0;
      if (left <= 0) leaving = null;
      const { width, height } = view;
      const sharp = Math.min(view.ratio, MOST_RATIO);
      if (sharp !== ratio) pictures.clear();
      ratio = sharp;
      pen.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
      pen.clearRect(0, 0, width, height);
      drawUnit(unit, view, 1);
      if (leaving) drawUnit(leaving, view, Math.min(1, left));
      return leaving !== null;
    },
  };
}
