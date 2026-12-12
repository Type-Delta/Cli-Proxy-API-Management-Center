import { describe, expect, test } from 'bun:test';
import { compile } from 'sass';
import { THEME_PALETTES } from '@/utils/themeCatalog';

const css = compile(new URL('../src/styles/themes.scss', import.meta.url).pathname).css;

const SELECTORS = Array.from(
  css.matchAll(/^(?::root|\[data-(?:theme|palette)=['"]?([\w-]+)['"]?\])\s*\{/gm)
);
const BLOCKS = new Map(
  SELECTORS.map((match, index) => {
    const next = SELECTORS[index + 1];
    const start = (match.index ?? 0) + match[0].length;
    return [match[1] ?? 'root', css.slice(start, next?.index ?? css.length)] as const;
  })
);

const rawToken = (block: string, name: string) => {
  const match = block.match(new RegExp(`(?:^|\\n)\\s*${name}:\\s*([^;]+);`));
  return match?.[1].trim() ?? null;
};

const resolveToken = (theme: string, name: string): string => {
  const palette = THEME_PALETTES.find((item) => item.id === theme);
  const chain =
    theme === 'root'
      ? ['root']
      : theme === 'white'
        ? ['white', 'root']
        : theme === 'dark' || palette?.mode === 'dark'
          ? [theme, 'dark', 'root']
          : [theme, 'root'];
  for (const id of chain) {
    const value = rawToken(BLOCKS.get(id) ?? '', name);
    if (!value) continue;
    const reference = value.match(/^var\((--[\w-]+)\)$/);
    return reference ? resolveToken(theme, reference[1]) : value;
  }
  throw new Error(`themes.scss resolves no ${name} for ${theme}`);
};

const channel = (value: number) => {
  const c = value / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

const rgb = (value: string) => {
  const hex = value.match(/^#([\da-f]{6})$/i);
  if (hex) return [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16));
  const channels = value
    .match(/[\d.]+/g)
    ?.slice(0, 3)
    .map(Number);
  if (!channels || channels.length !== 3) throw new Error(`Unsupported colour ${value}`);
  return channels;
};

const luminance = (value: string) => {
  const [r, g, b] = rgb(value).map(channel);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

const contrast = (left: string, right: string) => {
  const [hi, lo] = [luminance(left) + 0.05, luminance(right) + 0.05].sort((a, b) => b - a);
  return hi / lo;
};

const PALETTE_IDS = THEME_PALETTES.map((palette) => palette.id);
const BUILT_IN = ['root', 'white', 'dark'] as const;

describe('filled accent controls', () => {
  test.each([...BUILT_IN, ...PALETTE_IDS])('%s declares solid action tokens', (theme) => {
    const block = BLOCKS.get(theme) ?? '';
    expect(rawToken(block, '--primary-solid')).not.toBeNull();
    expect(rawToken(block, '--primary-solid-hover')).not.toBeNull();
  });

  test.each([...BUILT_IN, ...PALETTE_IDS])(
    '%s keeps primary button text at 4.5:1 or better',
    (theme) => {
      for (const fill of ['--primary-solid', '--primary-solid-hover']) {
        expect(
          contrast(resolveToken(theme, '--primary-contrast'), resolveToken(theme, fill))
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  );

  test.each(PALETTE_IDS)('%s derives solid tokens from its action colours', (palette) => {
    expect(resolveToken(palette, '--primary-solid')).toBe(resolveToken(palette, '--action-bg'));
    expect(resolveToken(palette, '--primary-solid-hover')).toBe(
      resolveToken(palette, '--action-hover')
    );
  });

  test('the built-in dark theme keeps the fork warm-gray accent', () => {
    expect(resolveToken('dark', '--primary-color').toLowerCase()).toBe('#8b8680');
    expect(resolveToken('dark', '--primary-hover').toLowerCase()).toBe('#9a948e');
    expect(resolveToken('dark', '--primary-active').toLowerCase()).toBe('#a6a099');
    expect(resolveToken('dark', '--primary-contrast').toLowerCase()).toBe('#ffffff');
    expect(resolveToken('dark', '--text-primary').toLowerCase()).toBe('#f6f4f1');
    expect(resolveToken('dark', '--border-primary').toLowerCase()).toBe('#4a453f');
  });
});
