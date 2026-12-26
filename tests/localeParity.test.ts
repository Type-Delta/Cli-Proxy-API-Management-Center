import { describe, expect, test } from 'bun:test';
import { LANGUAGE_ORDER } from '@/utils/constants';

type Leaves = Record<string, string>;

const PLURAL_SUFFIX = /_(zero|one|two|few|many|other)$/;

const flattenLeaves = (value: unknown, prefix = ''): Leaves => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return prefix ? { [prefix]: String(value ?? '') } : {};
  }
  return Object.entries(value).reduce<Leaves>((leaves, [key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return { ...leaves, ...flattenLeaves(child, path) };
  }, {});
};

const loadLeaves = async (locale: string) =>
  flattenLeaves(await Bun.file(`src/i18n/locales/${locale}.json`).json());

const assertNoDuplicateJsonKeys = (source: string) => {
  let index = 0;
  const whitespace = () => {
    while (/\s/.test(source[index] ?? '')) index += 1;
  };
  const parseString = () => {
    const start = index;
    index += 1;
    while (index < source.length) {
      if (source[index] === '\\') index += 2;
      else if (source[index++] === '"') return JSON.parse(source.slice(start, index)) as string;
    }
    throw new Error('unterminated JSON string');
  };
  const parseValue = (): void => {
    whitespace();
    if (source[index] === '"') {
      parseString();
      return;
    }
    if (source[index] === '{') {
      index += 1;
      const keys = new Set<string>();
      whitespace();
      while (source[index] !== '}') {
        const key = parseString();
        if (keys.has(key)) throw new Error(`duplicate key ${key}`);
        keys.add(key);
        whitespace();
        if (source[index++] !== ':') throw new Error('missing colon');
        parseValue();
        whitespace();
        if (source[index] === ',') {
          index += 1;
          whitespace();
        } else if (source[index] !== '}') throw new Error('missing object separator');
      }
      index += 1;
      return;
    }
    if (source[index] === '[') {
      index += 1;
      whitespace();
      while (source[index] !== ']') {
        parseValue();
        whitespace();
        if (source[index] === ',') {
          index += 1;
          whitespace();
        } else if (source[index] !== ']') throw new Error('missing array separator');
      }
      index += 1;
      return;
    }
    while (index < source.length && !',]}'.includes(source[index])) index += 1;
  };
  parseValue();
  whitespace();
  if (index !== source.length) throw new Error('trailing JSON data');
};

/** Groups plural variants (`key_one`, `key_few`, …) with their bare key, as i18next resolves them. */
const groupByBaseKey = (leaves: Leaves) => {
  const groups = new Map<string, Map<string, string>>();
  for (const [key, value] of Object.entries(leaves)) {
    const suffix = key.match(PLURAL_SUFFIX)?.[1] ?? '';
    const base = suffix ? key.slice(0, -suffix.length - 1) : key;
    const forms = groups.get(base) ?? new Map<string, string>();
    forms.set(suffix, value);
    groups.set(base, forms);
  }
  return groups;
};

const interpolationTokens = (values: Iterable<string>) =>
  [...new Set([...values].flatMap((value) => value.match(/\{\{[^}]+\}\}/g) ?? []))]
    .sort()
    .join('|');

const englishLeaves = await loadLeaves('en');
const english = groupByBaseKey(englishLeaves);
const locales = LANGUAGE_ORDER.filter((locale) => locale !== 'en');

describe('locale parity with English', () => {
  test('every registered language has a locale file', async () => {
    expect(LANGUAGE_ORDER).toContain('en');
    for (const locale of LANGUAGE_ORDER) {
      expect(await Bun.file(`src/i18n/locales/${locale}.json`).exists()).toBe(true);
    }
  });

  test('locale JSON has no duplicate object keys', async () => {
    for (const locale of LANGUAGE_ORDER) {
      const source = await Bun.file(`src/i18n/locales/${locale}.json`).text();
      expect(() => assertNoDuplicateJsonKeys(source)).not.toThrow();
    }
  });

  test('English has no blank messages', () => {
    const blank = [...english].filter(([, forms]) => [...forms.values()].some((v) => !v.trim()));
    expect(blank.map(([key]) => key)).toEqual([]);
  });

  for (const locale of locales) {
    test(`${locale}: same keys, nonempty text, matching interpolation and plural forms`, async () => {
      const leaves = await loadLeaves(locale);
      // Exact leaf parity: the fork keeps every plural variant in every locale, so a missing
      // `_few` or `_many` leaf is an error even where i18next would fall back.
      expect(Object.keys(leaves).sort()).toEqual(Object.keys(englishLeaves).sort());
      const leafTokenMismatches = Object.keys(englishLeaves).filter(
        (key) =>
          key in leaves &&
          interpolationTokens([leaves[key]]) !== interpolationTokens([englishLeaves[key]])
      );
      expect(leafTokenMismatches).toEqual([]);
      const translated = groupByBaseKey(leaves);
      const categories = new Intl.PluralRules(locale).resolvedOptions().pluralCategories;

      expect([...translated.keys()].filter((key) => !english.has(key))).toEqual([]);
      expect([...english.keys()].filter((key) => !translated.has(key))).toEqual([]);

      const blank: string[] = [];
      const tokenMismatches: string[] = [];
      const incompletePlurals: string[] = [];
      for (const [key, enForms] of english) {
        const forms = translated.get(key);
        if (!forms) continue;
        if ([...forms.values()].some((value) => !value.trim())) blank.push(key);
        if (interpolationTokens(forms.values()) !== interpolationTokens(enForms.values())) {
          tokenMismatches.push(key);
        }
        // i18next falls back to the bare key, so plural messages need either it or every
        // category the language's plural rules can select.
        // English plurals always carry `_one` and `_other`; a lone suffix-like key such as
        // `formula_one` or `cpa_other` is an ordinary message.
        const isPlural = enForms.has('one') && enForms.has('other');
        if (isPlural && !forms.has('') && categories.some((c) => !forms.has(c))) {
          incompletePlurals.push(key);
        }
      }
      expect(blank).toEqual([]);
      expect(tokenMismatches).toEqual([]);
      expect(incompletePlurals).toEqual([]);
    });
  }
});
