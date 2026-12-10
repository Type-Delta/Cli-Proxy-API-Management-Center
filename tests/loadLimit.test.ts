import { describe, expect, test } from 'bun:test';
import {
  buildLoadLimitPatch,
  countLoadPoolMembers,
  defaultLoadLimit,
  normalizeLoadLimit,
  parseLoadLimitInput,
  readLoadLimit,
  readLoadLimitDraft,
  readLoadLimitStatus,
  readProviderLoadLimit,
  resolveProviderLoadLimit,
} from '@/features/quota/loadLimit';
import { buildProviderKeyConfig } from '@/features/providers/useProviderWorkbench';
import type { ProviderEntryFormInput } from '@/features/providers/types';
import type { ProviderKeyConfig } from '@/types';

describe('load limit adapter', () => {
  test('normalizes the auth-file and provider wire objects', () => {
    const auth = { load_limit: { max_concurrent: 10 } };
    const provider = { 'load-limit': { 'max-concurrent': 20 } };

    expect(readLoadLimit(auth)).toEqual({ maxConcurrent: 10 });
    expect(readProviderLoadLimit(provider)).toEqual({ maxConcurrent: 20 });
    expect(normalizeLoadLimit({ max_concurrent: 0 })).toEqual({ maxConcurrent: 0 });
    expect(normalizeLoadLimit({ max_concurrent: -1 })).toBeNull();
    expect(normalizeLoadLimit({ maxConcurrent: 1.5 })).toBeNull();
    expect(normalizeLoadLimit({ maxConcurrent: '12' })).toEqual({ maxConcurrent: 12 });
    expect(normalizeLoadLimit('10')).toBeNull();
  });

  test('parses empty as no override while preserving explicit zero', () => {
    expect(parseLoadLimitInput('')).toBeNull();
    expect(parseLoadLimitInput(null)).toBeNull();
    expect(parseLoadLimitInput('0')).toBe(0);
    expect(parseLoadLimitInput(20)).toBe(20);
    expect(parseLoadLimitInput('2.5')).toBeNull();
    expect(parseLoadLimitInput(-1)).toBeNull();
  });

  test('writes auth-file patches only after an edit and clears with null', () => {
    const original = readLoadLimitDraft({ load_limit: { max_concurrent: 10 } });
    expect(buildLoadLimitPatch(original)).toEqual({});

    expect(buildLoadLimitPatch({ limit: '20', touched: true })).toEqual({
      load_limit: { max_concurrent: 20 },
    });
    expect(buildLoadLimitPatch({ limit: 0, touched: true })).toEqual({
      load_limit: { max_concurrent: 0 },
    });
    expect(buildLoadLimitPatch({ limit: '', touched: true })).toEqual({ load_limit: null });
  });

  test('resolves untouched provider fields and explicit provider clears', () => {
    expect(resolveProviderLoadLimit(undefined, undefined)).toBeUndefined();
    expect(resolveProviderLoadLimit(undefined, { 'load-limit': { 'max-concurrent': 7 } })).toEqual({
      maxConcurrent: 7,
    });
    expect(resolveProviderLoadLimit(undefined, { 'load-limit': null })).toBeNull();
    expect(resolveProviderLoadLimit(null, { 'load-limit': { 'max-concurrent': 7 } })).toBeNull();
    expect(resolveProviderLoadLimit(0, undefined)).toEqual({ maxConcurrent: 0 });
  });

  test('builds provider key config with the single wire-shape adapter', () => {
    const input = {
      apiKey: 'test-key',
      label: '',
      baseUrl: '',
      proxyUrl: '',
      prefix: '',
      headers: [],
      models: [],
      excludedModelsText: '',
      loadLimit: 8,
    } as ProviderEntryFormInput;
    const config = buildProviderKeyConfig('claude', input, null) as ProviderKeyConfig;
    expect(config.loadLimit).toEqual({ maxConcurrent: 8 });

    const cleared = buildProviderKeyConfig(
      'claude',
      { ...input, loadLimit: null },
      { loadLimit: { maxConcurrent: 8 } }
    ) as ProviderKeyConfig;
    expect(cleared.loadLimit).toBeNull();
  });

  test('maps OpenDesign tier defaults while other providers stay unlimited', () => {
    expect(defaultLoadLimit('opendesign', 'go')).toBe(10);
    expect(defaultLoadLimit('opendesign', 'plus')).toBe(20);
    expect(defaultLoadLimit('opendesign', 'pro')).toBe(30);
    expect(defaultLoadLimit('opendesign', 'max')).toBe(50);
    expect(defaultLoadLimit('opendesign', 'free')).toBeNull();
    expect(defaultLoadLimit('claude', 'max')).toBeNull();
  });

  test('reads live status including this-credential and pool counts', () => {
    const files = [
      { name: 'a', load_pool: 'workspace-a', load_in_flight_self: 3 },
      { name: 'b', load_pool: 'workspace-a' },
      { name: 'c', load_pool: 'workspace-a' },
      { name: 'd', load_pool: 'workspace-b' },
      { name: 'e', load_pool: '' },
    ];
    const status = readLoadLimitStatus({
      load_limit: { max_concurrent: 20 },
      load_in_flight: 7,
      load_in_flight_self: 3,
      load_limit_effective: 20,
      load_limit_source: 'default',
      load_pool: 'workspace-a',
    });

    expect(status).toEqual({
      config: { maxConcurrent: 20 },
      inFlight: 7,
      selfInFlight: 3,
      effectiveLimit: 20,
      source: 'default',
      pool: 'workspace-a',
    });
    expect(countLoadPoolMembers(files[0], files)).toBe(3);
    expect(countLoadPoolMembers(files[3], files)).toBe(1);
    expect(countLoadPoolMembers(files[4], files)).toBe(1);
    expect(readLoadLimitStatus({}).pool).toBe('');
  });
});
