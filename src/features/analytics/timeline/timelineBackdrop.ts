import { prefersReducedMotion } from '@/hooks/motion';
import { BIOMES, WIDE, eachLandscapeDot, eachLetteringDot, pickBiomes } from './timelineBraille';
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
  /** While the host is actively resizing, reuse cached art instead of regenerating per pixel. */
  resizing?: boolean;
}

const FADE_MS = 260;
/** This share of a letter's height is cut off at the bottom. */
const CROP = 0.13;
const MARGIN = 24;
/** A braille character in pixels, two by four dots with a little more room around them. */
const CELL = { width: 7, height: 13.5 };
const PITCH = 3.25;
const DOT = 2;
const NAME_PICTURES = 40;
const LANDSCAPE_PICTURES = BIOMES.length * 4;
/** Padding around a cached name cutout mask to accommodate its `CELL.width * 2` round stroke. */
const MASK_PAD = Math.ceil(CELL.width * 2);
/** Finer screens would only make the pictures larger: a dot is two pixels wide without that. */
const MOST_RATIO = 2;
const INK = { land: 0.5, name: 0.95, body: 0.1, rest: 0.9 };

interface DotStamp {
  dx: Int8Array;
  dy: Int8Array;
  rgba: Uint32Array;
  length: number;
}

interface NameSprite {
  art: HTMLCanvasElement;
  mask: HTMLCanvasElement;
  /** CSS-pixel width and height of the braille dots canvas (excluding mask padding). */
  width: number;
  height: number;
}

export function createBackdrop(
  canvas: HTMLCanvasElement,
  textOf: (time: number, unit: PeriodUnit) => PeriodText
) {
  const pen = canvas.getContext('2d') as CanvasRenderingContext2D;
  let points: TimelineScale['points'] = Float64Array.of(0);
  const starts = new Map<PeriodUnit, Float64Array>();
  const cuts = new Map<PeriodUnit, { scale: TimelineScale; periods: Period[]; biomes: number[] }>();
  /** Biomes and period names live in separate caches so resizing names never evicts biomes. */
  const landscapes = new Map<string, HTMLCanvasElement>();
  const latestLand = new Map<number, HTMLCanvasElement>();
  const names = new Map<string, NameSprite>();
  const latestName = new Map<string, NameSprite>();
  const nameMetrics = new Map<string, { width: number; ascent: number }>();
  const restMetrics = new Map<string, number>();
  const texts = new Map<string, PeriodText>();
  const sampler = document.createElement('canvas').getContext('2d', {
    willReadFrequently: true,
  }) as CanvasRenderingContext2D;
  let ink = '';
  let font = 'sans-serif';
  let mono = 'monospace';
  let ratio = 1;
  let stamps: DotStamp[] | null = null;
  let stampKey = '';
  let unit: PeriodUnit | null = null;
  let leaving: PeriodUnit | null = null;
  let changedAt = 0;
  let warmRows = 0;
  let warmIndex = 0;
  let warmHandle: { kind: 'idle' | 'timeout'; id: number } | null = null;
  let destroyed = false;

  function cancelWarm() {
    if (!warmHandle) return;
    if (warmHandle.kind === 'idle' && typeof window.cancelIdleCallback === 'function') {
      window.cancelIdleCallback(warmHandle.id);
    } else {
      window.clearTimeout(warmHandle.id);
    }
    warmHandle = null;
  }

  function clearPictures() {
    cancelWarm();
    landscapes.clear();
    latestLand.clear();
    names.clear();
    latestName.clear();
    stamps = null;
    stampKey = '';
    warmRows = 0;
    warmIndex = 0;
  }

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

  /**
   * Pre-renders 16 quarter-pixel subpixel variants of a single braille dot once per theme/DPR.
   * Because dots are separated by at least 1.25 CSS px, their pixel footprints never overlap and
   * can be stamped directly into a single ImageData buffer instead of building 25k roundRect paths.
   */
  function getStamps(): DotStamp[] | null {
    const key = `${ink}|${ratio}`;
    if (stamps && stampKey === key) return stamps;
    if (typeof document === 'undefined' || !ink) return null;
    const size = Math.ceil(DOT * ratio) + 3;
    const scratch = document.createElement('canvas');
    scratch.width = size;
    scratch.height = size;
    const ctx = scratch.getContext('2d', { willReadFrequently: true });
    if (!ctx || typeof ctx.getImageData !== 'function' || typeof ctx.roundRect !== 'function') {
      return null;
    }
    const table: DotStamp[] = new Array(16);
    for (let oy = 0; oy < 4; oy += 1) {
      for (let ox = 0; ox < 4; ox += 1) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, size, size);
        ctx.scale(ratio, ratio);
        ctx.fillStyle = ink;
        ctx.beginPath();
        ctx.roundRect((1 + ox / 4) / ratio, (1 + oy / 4) / ratio, DOT, DOT, DOT / 2);
        ctx.fill();
        const { data } = ctx.getImageData(0, 0, size, size);
        const u32 = new Uint32Array(data.buffer, data.byteOffset, size * size);
        const dxList: number[] = [];
        const dyList: number[] = [];
        const rgbaList: number[] = [];
        for (let py = 0; py < size; py += 1) {
          for (let px = 0; px < size; px += 1) {
            const idx = py * size + px;
            if (data[idx * 4 + 3] !== 0) {
              dxList.push(px);
              dyList.push(py);
              rgbaList.push(u32[idx]);
            }
          }
        }
        table[(oy << 2) | ox] = {
          dx: Int8Array.from(dxList),
          dy: Int8Array.from(dyList),
          rgba: Uint32Array.from(rgbaList),
          length: rgbaList.length,
        };
      }
    }
    stamps = table;
    stampKey = key;
    return table;
  }

  function paintDots(
    columns: number,
    rows: number,
    visit: (raise: (x: number, y: number) => void) => void
  ): HTMLCanvasElement {
    const art = document.createElement('canvas');
    const pixelWidth = Math.max(1, Math.round(columns * CELL.width * ratio));
    const pixelHeight = Math.max(1, Math.round(rows * CELL.height * ratio));
    art.width = pixelWidth;
    art.height = pixelHeight;
    const brush = art.getContext('2d') as CanvasRenderingContext2D;
    const dotStamps = getStamps();
    if (
      dotStamps &&
      typeof brush.createImageData === 'function' &&
      typeof brush.putImageData === 'function'
    ) {
      const image = brush.createImageData(pixelWidth, pixelHeight);
      const pixels = new Uint32Array(image.data.buffer);
      const cellW = CELL.width * ratio;
      const cellH = CELL.height * ratio;
      const pitchR = PITCH * ratio;
      const halfR = 0.5 * ratio;
      visit((x, y) => {
        const qx = Math.round(((x >> 1) * cellW + (x & 1) * pitchR + halfR) * 4);
        const qy = Math.round(((y >> 2) * cellH + (y & 3) * pitchR + halfR) * 4);
        const ix = (qx >> 2) - 1;
        const iy = (qy >> 2) - 1;
        const stamp = dotStamps[((qy & 3) << 2) | (qx & 3)];
        const { dx, dy, rgba, length } = stamp;
        for (let i = 0; i < length; i += 1) {
          const tx = ix + dx[i];
          const ty = iy + dy[i];
          if (tx >= 0 && tx < pixelWidth && ty >= 0 && ty < pixelHeight) {
            pixels[ty * pixelWidth + tx] = rgba[i];
          }
        }
      });
      brush.putImageData(image, 0, 0);
      return art;
    }
    brush.scale(ratio, ratio);
    brush.fillStyle = ink;
    brush.beginPath();
    visit((x, y) =>
      brush.roundRect(
        (x >> 1) * CELL.width + (x & 1) * PITCH + 0.5,
        (y >> 2) * CELL.height + (y & 3) * PITCH + 0.5,
        ...[DOT, DOT, DOT / 2]
      )
    );
    brush.fill();
    return art;
  }

  function landscapeArt(
    biome: number,
    rows: number,
    resizing: boolean
  ): { art: HTMLCanvasElement; scaled: boolean } {
    const key = `${biome}/${rows}`;
    const known = landscapes.get(key);
    if (known) {
      landscapes.delete(key);
      landscapes.set(key, known);
      return { art: known, scaled: false };
    }
    if (resizing) {
      const fallback = latestLand.get(biome);
      if (fallback) return { art: fallback, scaled: true };
    }
    const art = paintDots(WIDE / 2, rows, (raise) => eachLandscapeDot(biome, rows, raise));
    landscapes.set(key, art);
    latestLand.set(biome, art);
    if (landscapes.size > LANDSCAPE_PICTURES) {
      const oldest = landscapes.keys().next().value;
      if (oldest !== undefined) landscapes.delete(oldest);
    }
    return { art, scaled: false };
  }

  function nameArt(
    name: string,
    size: number,
    base: number,
    columns: number,
    rows: number,
    clipHeight: number,
    resizing: boolean
  ): { sprite: NameSprite; scaled: boolean } {
    const key = `${name}/${size}`;
    const known = names.get(key);
    if (known) {
      names.delete(key);
      names.set(key, known);
      return { sprite: known, scaled: false };
    }
    if (resizing) {
      const fallback = latestName.get(name);
      if (fallback) return { sprite: fallback, scaled: true };
    }
    const [wide, tall] = [columns * 2, rows * 4];
    sampler.canvas.width = wide;
    sampler.canvas.height = tall;
    sampler.scale(2 / CELL.width, 4 / CELL.height);
    sampler.font = `800 ${size}px ${font}`;
    sampler.textBaseline = 'alphabetic';
    sampler.fillText(name, 0, base);
    const { data } = sampler.getImageData(0, 0, wide, tall);
    const art = paintDots(columns, rows, (raise) =>
      eachLetteringDot(columns, rows, (x, y) => data[(y * wide + x) * 4 + 3] / 255, raise)
    );
    const cssWidth = columns * CELL.width;
    const cssHeight = rows * CELL.height;
    // Composite the faint solid letter body behind the braille dots once so drawName never
    // rasterizes 200px+ vector glyphs on every frame.
    const artCtx = art.getContext('2d');
    if (artCtx) {
      artCtx.save();
      artCtx.scale(ratio, ratio);
      artCtx.globalCompositeOperation = 'destination-over';
      artCtx.globalAlpha = INK.body / INK.name;
      artCtx.fillStyle = ink;
      artCtx.beginPath();
      artCtx.rect(0, 0, cssWidth + size, Math.max(0, clipHeight));
      artCtx.clip();
      artCtx.font = `800 ${size}px ${font}`;
      artCtx.textAlign = 'left';
      artCtx.textBaseline = 'alphabetic';
      artCtx.fillText(name, 0, base);
      artCtx.restore();
    }
    // Pre-render the stroked cutout mask once so panning and resizing only blit cached bitmaps.
    const mask = document.createElement('canvas');
    mask.width = Math.max(1, Math.round((cssWidth + MASK_PAD * 2) * ratio));
    mask.height = Math.max(1, Math.round((cssHeight + MASK_PAD * 2) * ratio));
    const maskCtx = mask.getContext('2d');
    if (maskCtx) {
      maskCtx.scale(ratio, ratio);
      maskCtx.translate(MASK_PAD, MASK_PAD);
      maskCtx.font = `800 ${size}px ${font}`;
      maskCtx.textAlign = 'left';
      maskCtx.textBaseline = 'alphabetic';
      maskCtx.lineWidth = CELL.width * 2;
      maskCtx.lineJoin = 'round';
      maskCtx.fillStyle = '#000';
      maskCtx.strokeStyle = '#000';
      maskCtx.fillText(name, 0, base);
      maskCtx.strokeText(name, 0, base);
    }
    const sprite: NameSprite = { art, mask, width: cssWidth, height: cssHeight };
    names.set(key, sprite);
    latestName.set(name, sprite);
    if (names.size > NAME_PICTURES) {
      const oldest = names.keys().next().value;
      if (oldest !== undefined) names.delete(oldest);
    }
    return { sprite, scaled: false };
  }

  /** Pre-renders unseen biomes during idle slices so horizontal panning hits warm cache. */
  function scheduleWarm(rows: number) {
    if (destroyed || rows <= 0 || !ink) return;
    if (warmRows !== rows) {
      cancelWarm();
      warmRows = rows;
      warmIndex = 0;
    }
    while (warmIndex < BIOMES.length && landscapes.has(`${warmIndex}/${warmRows}`)) {
      warmIndex += 1;
    }
    if (warmIndex >= BIOMES.length || warmHandle !== null) return;
    const targetRows = warmRows;
    const step = () => {
      warmHandle = null;
      if (destroyed || warmRows !== targetRows || !ink) return;
      while (warmIndex < BIOMES.length && landscapes.has(`${warmIndex}/${targetRows}`)) {
        warmIndex += 1;
      }
      if (warmIndex >= BIOMES.length) return;
      landscapeArt(warmIndex, targetRows, false);
      warmIndex += 1;
      scheduleWarm(targetRows);
    };
    if (typeof window !== 'undefined' && typeof window.requestIdleCallback === 'function') {
      warmHandle = { kind: 'idle', id: window.requestIdleCallback(step, { timeout: 500 }) };
    } else if (typeof window !== 'undefined') {
      warmHandle = { kind: 'timeout', id: window.setTimeout(step, 32) };
    }
  }

  function place(
    art: HTMLCanvasElement,
    x: number,
    y: number,
    alpha: number,
    drawWidth?: number,
    drawHeight?: number
  ) {
    pen.globalAlpha = alpha;
    pen.drawImage(art, x, y, drawWidth ?? art.width / ratio, drawHeight ?? art.height / ratio);
  }

  function measureName(name: string) {
    const cached = nameMetrics.get(name);
    if (cached) return cached;
    pen.font = `800 100px ${font}`;
    const measured = pen.measureText(name);
    const result = { width: measured.width, ascent: measured.actualBoundingBoxAscent / 100 };
    nameMetrics.set(name, result);
    return result;
  }

  function measureRest(rest: string) {
    const cached = restMetrics.get(rest);
    if (cached !== undefined) return cached;
    pen.font = `700 100px ${mono}`;
    const result = pen.measureText(rest).width / 100;
    restMetrics.set(rest, result);
    return result;
  }

  /** `from` to `to` is the room for the name; `left` to `bottom` is what is in view of it. */
  function drawName(
    text: PeriodText,
    [from, to]: [number, number],
    { left, top, bottom }: { left: number; top: number; bottom: number },
    view: BackdropView,
    alpha: number
  ) {
    const { vertical, resizing = false } = view;
    const floor = vertical ? bottom : view.floor;
    const room = Math.min(to - from, vertical ? to - from : view.width);
    const margin = Math.min(MARGIN, room * 0.08);
    pen.textAlign = 'left';
    pen.textBaseline = 'alphabetic';
    const measured = measureName(text.name);
    const ascent = measured.ascent;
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
    const columns = Math.ceil(wide / CELL.width) + 1;
    const rows = Math.ceil((floor - head) / CELL.height);
    const targetWidth = columns * CELL.width;
    const targetHeight = rows * CELL.height;
    const { sprite, scaled } = nameArt(
      text.name,
      size,
      tall,
      columns,
      rows,
      floor - head,
      resizing
    );
    // The biome keeps clear of the letters, or the dots of both would run together.
    pen.globalCompositeOperation = 'destination-out';
    if (scaled) {
      const padX = (MASK_PAD * targetWidth) / Math.max(1, sprite.width);
      const padY = (MASK_PAD * targetHeight) / Math.max(1, sprite.height);
      place(
        sprite.mask,
        x - padX,
        head - padY,
        alpha,
        targetWidth + padX * 2,
        targetHeight + padY * 2
      );
    } else {
      place(sprite.mask, x - MASK_PAD, head - MASK_PAD, alpha);
    }
    pen.globalCompositeOperation = 'source-over';
    if (scaled) {
      place(sprite.art, x, head, alpha * INK.name, targetWidth, targetHeight);
    } else {
      place(sprite.art, x, head, alpha * INK.name);
    }
    if (!text.rest) return;
    const length = measureRest(text.rest);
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
    const { scale, camera, width, height, vertical, resizing = false } = view;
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
      const { art, scaled } = landscapeArt(biome, rows, resizing);
      // It stands on the bottom of the view, or of its own stretch of a vertical trunk.
      const landHeight = rows * CELL.height;
      const top = shown.bottom - landHeight;
      const first = vertical ? 0 : from + Math.floor((start - from) / wide) * wide;
      for (let x = first; x < shown.right; x += wide) {
        if (scaled) place(art, x, top, alpha * INK.land, wide, landHeight);
        else place(art, x, top, alpha * INK.land);
      }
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
      if (next.ink === ink && next.font === font && next.mono === mono) return;
      ({ ink, font, mono } = next);
      nameMetrics.clear();
      restMetrics.clear();
      clearPictures();
    },
    /** The language changed. */
    forgetTexts: () => texts.clear(),
    clear: () => pen.clearRect(0, 0, canvas.width, canvas.height),
    destroy() {
      destroyed = true;
      cancelWarm();
    },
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
      if (sharp !== ratio) clearPictures();
      ratio = sharp;
      pen.setTransform(view.ratio, 0, 0, view.ratio, 0, 0);
      pen.clearRect(0, 0, width, height);
      drawUnit(unit, view, 1);
      if (leaving) drawUnit(leaving, view, Math.min(1, left));
      if (view.resizing) cancelWarm();
      else scheduleWarm(Math.ceil(height / CELL.height));
      return leaving !== null;
    },
  };
}
