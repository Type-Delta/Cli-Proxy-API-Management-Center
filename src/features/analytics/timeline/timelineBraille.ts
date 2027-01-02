import { hash2, valueNoise } from '@/pages/login/dotMatrixField';

/*
 * The art behind the Timeline, in braille: two by four dots to a character, all in one ink. Shade
 * is how many dots of an ordered pattern are raised. Every period gets a biome of its own, and
 * where one pattern ends and another begins is where the day, month or year does.
 *
 * A biome says how bright a dot is, from 0 to 1. `x` and `y` count dots; the picture is `tall`
 * dots high and continues at its left edge after `WIDE`, so that it can repeat. Each has a ground
 * and an air of its own, so that neighbours differ at every height.
 */

/** Dots after which a biome repeats. Every width below divides it. */
export const WIDE = 384;

type Biome = (tall: number) => (x: number, y: number) => number;

/** Shapes that do not change with the height are worked out once per column. */
const perColumn = (value: (x: number) => number) =>
  Float32Array.from({ length: WIDE }, (_, x) => value(x));

/** A whole number of waves, so that the ends meet. */
const wave = (x: number, turns: number, phase = 0) =>
  Math.sin(((x * Math.PI * 2) / WIDE) * turns + phase);

const noise = (x: number, y: number, size: number, seed: number) =>
  valueNoise(x / size, y / size, seed, WIDE / size);

/** Curved crests, each lit at its top, and sand in the wind. */
const dunes: Biome = (tall) => {
  const crests = [
    [0.86, 0.035, 2, 1],
    [0.74, 0.05, 3, 4],
    [0.62, 0.045, 2, 2.6],
  ].map(([base, rise, turns, phase]) =>
    perColumn((x) => tall * (base - rise * (wave(x, turns, phase) + wave(x, turns * 2, phase) / 3)))
  );
  return (x, y) => {
    for (const crest of crests) {
      const depth = y - crest[x];
      if (depth >= 0) return depth < 1 ? 1 : 0.66 - depth / (tall * 0.2);
    }
    return y % 9 === 0 && noise(x, y * 7, 24, 3) > 0.44 ? 0.8 : 0;
  };
};

/** Rows of pointed trees under an even mist. */
const pines: Biome = (tall) => {
  const trees = [
    [32, 1.02, 0.34, 0.66],
    [24, 0.9, 0.29, 0.4],
    [16, 0.78, 0.2, 0.22],
  ].map(([step, base, height, light]) => ({
    ...{ step, light },
    top: perColumn(
      (x) => tall * (base - height * (0.62 + 0.38 * hash2(Math.floor(x / step), step, 5)))
    ),
  }));
  return (x, y) => {
    for (const { step, light, top } of trees) {
      const depth = y - top[x];
      if (depth < 0) continue;
      const across = x % step;
      // Branches: every tier is narrow at its top and wide at its foot.
      const tier = step * 0.55;
      const reach = Math.min(step * 0.46, depth * 0.2 + ((depth % tier) / tier) * step * 0.2);
      if (Math.abs(across - step / 2 + 0.5) <= reach)
        return light + (across < step / 2 ? 0.16 : 0) - depth / (tall * 1.1);
    }
    return y % 8 === 0 && (x + y / 2) % 8 === 0 ? 0.8 : 0;
  };
};

/** Long swells under slanting rain. */
const sea: Biome = (tall) => (x, y) => {
  const surface = y - tall * 0.56;
  if (surface < 0) {
    // Each streak is a few dots of one slanted column.
    const streak = (x + (y >> 1)) % WIDE;
    return streak % 6 === 0 && hash2(streak, (y + streak * 5) >> 4, 8) < 0.34 ? 0.75 : 0;
  }
  // Swells lie farther apart the nearer they are.
  const row = Math.floor(Math.sqrt(surface * 2.6));
  const crest = (row * row) / 2.6 + 2.2 * wave(x, 9, row * 2.4) + 1.2 * wave(x, 16, row);
  return Math.abs(surface - crest) < 0.9 && noise(x, row * 31, 12, 9) > 0.3 ? 0.9 : 0;
};

/** Bare mountains with a lit and a dark side, under falling snow. */
const peaks: Biome = (tall) => {
  const ranges = [
    [96, 0.98, 0.44, 0.6],
    [64, 0.86, 0.38, 0.3],
  ].map(([step, base, rise, light]) => {
    const count = WIDE / step;
    // The mountain that stands highest over a column: its outline, and its middle.
    const mountains = Array.from({ length: count + 2 }, (_, index) => {
      const key = (index + count - 1) % count;
      return {
        middle: (index - 0.5 + (hash2(key, step, 2) - 0.5) * 0.5) * step,
        top: tall * (base - rise * (0.6 + 0.4 * hash2(key, step, 6))),
      };
    });
    const highest = Array.from({ length: WIDE }, (_, x) =>
      mountains
        .map(({ middle, top }) => ({ middle, line: top + Math.abs(x - middle) * 1.45 }))
        .reduce((best, next) => (next.line < best.line ? next : best))
    );
    return {
      light,
      line: perColumn((x) => highest[x].line + (noise(x, 0, 6, step) - 0.5) * 7),
      middle: perColumn((x) => highest[x].middle),
    };
  });
  return (x, y) => {
    for (const { light, line, middle } of ranges) {
      const depth = y - line[x];
      if (depth < 0) continue;
      if (depth < 1.4) return 1;
      const lit = x < middle[x] + (hash2(y >> 2, 0, 4) - 0.5) * 12;
      return (lit ? light : light * 0.25) - depth / (tall * 0.8);
    }
    return hash2(x, y, 33) < 0.026 ? 0.85 : 0;
  };
};

/** The drifting clouds of the login page. */
const clouds: Biome = () => (x, y) =>
  (noise(x, y, 48, 12) * 0.62 + noise(x, y, 16, 13) * 0.38 - 0.42) * 1.7;

/** The height lines of a map. */
const contours: Biome = (tall) => {
  const level = new Int16Array(WIDE * (tall + 1));
  for (let y = 0; y <= tall; y += 1)
    for (let x = 0; x < WIDE; x += 1)
      level[y * WIDE + x] = (noise(x, y, 64, 17) * 0.8 + noise(x, y, 32, 18) * 0.2) * 14;
  return (x, y) => {
    const here = level[y * WIDE + x];
    const beside = level[y * WIDE + ((x + 1) % WIDE)];
    if (here === beside && here === level[(y + 1) * WIDE + x]) return 0;
    return here % 4 === 0 ? 1 : 0.62;
  };
};

/** Upright stalks of every height. */
const reeds: Biome = (tall) => {
  const top = perColumn(
    (x) => tall * (0.86 - 0.74 * hash2(x >> 2, 1, 40) ** 1.3 - 0.12 * noise(x, 0, 48, 41))
  );
  return (x, y) => {
    const depth = y - top[x];
    if (x % 4 !== 0 || depth < 0) return 0;
    return depth < 7 ? 1 : 0.7 - (depth / tall) * 0.8;
  };
};

/** Neighbours differ most in kind: curves, points, patches, level lines, uprights and so on. */
export const BIOMES: Biome[] = [dunes, pines, clouds, sea, peaks, contours, reeds];

/** Ordered dithering: precomputed thresholds of an 8 by 8 Bayer matrix. */
const BAYER_8X8 = Float32Array.from({ length: 64 }, (_, index) => {
  const x = index & 7;
  const y = index >> 3;
  let value = 0;
  for (let bit = 0; bit < 3; bit += 1) {
    const a = (x >> bit) & 1;
    const b = (y >> bit) & 1;
    value = value * 4 + ((a ^ b) * 2 + b);
  }
  return (value + 0.5) / 64;
});

const threshold = (x: number, y: number): number => BAYER_8X8[((y & 7) << 3) | (x & 7)];

/** The bit of each dot in a braille character, by row and column. */
const DOTS = [
  [0x01, 0x08],
  [0x02, 0x10],
  [0x04, 0x20],
  [0x40, 0x80],
];

/** Rows of braille for a field of `columns` by `rows` characters. */
export function braille(
  columns: number,
  rows: number,
  bright: (x: number, y: number) => number
): string[] {
  return Array.from({ length: rows }, (_, row) => {
    let text = '';
    for (let column = 0; column < columns; column += 1) {
      let bits = 0;
      for (let y = 0; y < 4; y += 1)
        for (let x = 0; x < 2; x += 1)
          if (bright(column * 2 + x, row * 4 + y) > threshold(column * 2 + x, row * 4 + y))
            bits |= DOTS[y][x];
      text += String.fromCharCode(0x2800 + bits);
    }
    return text;
  });
}

/** Calls `raise` for every dot of a braille text. */
export function eachDot(rows: string[], raise: (x: number, y: number) => void) {
  rows.forEach((text, row) => {
    for (let column = 0; column < text.length; column += 1) {
      const bits = text.charCodeAt(column) - 0x2800;
      if (bits === 0) continue;
      for (let y = 0; y < 4; y += 1)
        for (let x = 0; x < 2; x += 1) if (bits & DOTS[y][x]) raise(column * 2 + x, row * 4 + y);
    }
  });
}

/** Streams raised dots of one biome directly, avoiding intermediate braille string packing. */
export function eachLandscapeDot(
  biome: number,
  rows: number,
  raise: (x: number, y: number) => void
) {
  const tall = rows * 4;
  if (tall <= 0) return;
  const bright = BIOMES[biome](tall);
  for (let y = 0; y < tall; y += 1) {
    const clear = Math.min(1, Math.max(0, (y / tall - 0.08) * 7));
    if (clear === 0) continue;
    const rowOffset = (y & 7) << 3;
    if (clear === 1) {
      for (let x = 0; x < WIDE; x += 1) {
        if (bright(x, y) > BAYER_8X8[rowOffset | (x & 7)]) raise(x, y);
      }
    } else {
      for (let x = 0; x < WIDE; x += 1) {
        if (bright(x, y) * clear > BAYER_8X8[rowOffset | (x & 7)]) raise(x, y);
      }
    }
  }
}

/** Streams raised dots of giant lettering directly without intermediate braille string packing. */
export function eachLetteringDot(
  columns: number,
  rows: number,
  cover: (x: number, y: number) => number,
  raise: (x: number, y: number) => void
) {
  const wide = columns * 2;
  const tall = rows * 4;
  if (wide <= 0 || tall <= 0) return;
  for (let y = 0; y < tall; y += 1) {
    const shade = 1.02 - (y / tall) * 0.5;
    const rowOffset = (y & 7) << 3;
    for (let x = 0; x < wide; x += 1) {
      if (shade > BAYER_8X8[rowOffset | (x & 7)] && cover(x, y) >= 0.5) raise(x, y);
    }
  }
}

/** One biome, empty at the top where the page has its controls. */
export function landscape(biome: number, rows: number): string[] {
  const tall = rows * 4;
  const bright = BIOMES[biome](tall);
  return braille(WIDE / 2, rows, (x, y) => {
    const clear = Math.min(1, Math.max(0, (y / tall - 0.08) * 7));
    return clear === 0 ? 0 : bright(x, y) * clear;
  });
}

/** Giant type: `cover` says how much of a dot the letters fill. It gets lighter downwards. */
export const lettering = (
  columns: number,
  rows: number,
  cover: (x: number, y: number) => number
): string[] =>
  braille(columns, rows, (x, y) => (cover(x, y) < 0.5 ? 0 : 1.02 - (y / (rows * 4)) * 0.5));

/**
 * The biome of each period, from its place in the calendar. Where a stretch without events would
 * bring two of the same together, the later one takes the next, or nothing would part them.
 */
export function pickBiomes(numbers: number[]): number[] {
  const count = BIOMES.length;
  let before = -1;
  return numbers.map((number) => {
    const own = ((number % count) + count) % count;
    before = own === before ? (own + 1) % count : own;
    return before;
  });
}
