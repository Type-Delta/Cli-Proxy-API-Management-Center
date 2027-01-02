import { describe, expect, test } from 'bun:test';
import {
  buildLoadLimitPatch,
  countLoadPoolMembers,
  countRpmPoolMembers,
  defaultLoadLimit,
  defaultRpmLimit,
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
    const auth = { load_limit: { max_concurrent: 10, max_rpm: 2 } };
    const provider = { 'load-limit': { 'max-concurrent': 20, 'max-rpm': 5 } };

    expect(readLoadLimit(auth)).toEqual({ maxConcurrent: 10, maxRpm: 2 });
    expect(readProviderLoadLimit(provider)).toEqual({ maxConcurrent: 20, maxRpm: 5 });
    expect(normalizeLoadLimit({ max_concurrent: 0 })).toEqual({ maxConcurrent: 0 });
    expect(normalizeLoadLimit({ max_rpm: 0 })).toEqual({ maxRpm: 0 });
    expect(normalizeLoadLimit({ max_concurrent: -1 })).toBeNull();
    expect(normalizeLoadLimit({ max_rpm: -1 })).toBeNull();
    expect(normalizeLoadLimit({ maxConcurrent: 1.5 })).toBeNull();
    expect(normalizeLoadLimit({ maxConcurrent: '12', maxRpm: '3' })).toEqual({
      maxConcurrent: 12,
      maxRpm: 3,
    });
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
    const original = readLoadLimitDraft({ load_limit: { max_concurrent: 10, max_rpm: 1 } });
    expect(buildLoadLimitPatch(original)).toEqual({});

    expect(buildLoadLimitPatch({ limit: '20', rpm: '5', touched: true })).toEqual({
      load_limit: { max_concurrent: 20, max_rpm: 5 },
    });
    expect(buildLoadLimitPatch({ limit: '', rpm: '0', touched: true })).toEqual({
      load_limit: { max_rpm: 0 },
    });
    expect(buildLoadLimitPatch({ limit: 0, touched: true })).toEqual({
      load_limit: { max_concurrent: 0 },
    });
    expect(buildLoadLimitPatch({ limit: '', rpm: '', touched: true })).toEqual({ load_limit: null });
  });

  test('resolves untouched provider fields and explicit provider clears', () => {
    expect(resolveProviderLoadLimit(undefined, undefined)).toBeUndefined();
    expect(resolveProviderLoadLimit(undefined, { 'load-limit': { 'max-concurrent': 7 } })).toEqual({
      maxConcurrent: 7,
    });
    expect(resolveProviderLoadLimit(undefined, { 'load-limit': null })).toBeNull();
    expect(resolveProviderLoadLimit(null, { 'load-limit': { 'max-concurrent': 7 } })).toBeNull();
    expect(resolveProviderLoadLimit(0, undefined)).toEqual({ maxConcurrent: 0 });
    expect(resolveProviderLoadLimit(undefined, { 'load-limit': { 'max-concurrent': 7 } }, 15)).toEqual({
      maxConcurrent: 7,
      maxRpm: 15,
    });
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
      loadLimitRpm: 30,
    } as ProviderEntryFormInput;
    const config = buildProviderKeyConfig('claude', input, null) as ProviderKeyConfig;
    expect(config.loadLimit).toEqual({ maxConcurrent: 8, maxRpm: 30 });

    const cleared = buildProviderKeyConfig(
      'claude',
      { ...input, loadLimit: null, loadLimitRpm: null },
      { loadLimit: { maxConcurrent: 8, maxRpm: 30 } }
    ) as ProviderKeyConfig;
    expect(cleared.loadLimit).toBeNull();
  });

  test('maps OpenDesign tier concurrency and RPM defaults while other providers stay unlimited', () => {
    expect(defaultLoadLimit('opendesign', 'go')).toBe(10);
    expect(defaultLoadLimit('opendesign', 'plus')).toBe(20);
    expect(defaultLoadLimit('opendesign', 'pro')).toBe(30);
    expect(defaultLoadLimit('opendesign', 'max')).toBe(50);
    expect(defaultLoadLimit('opendesign', 'free')).toBeNull();
    expect(defaultLoadLimit('claude', 'max')).toBeNull();

    expect(defaultRpmLimit('opendesign', 'go')).toBe(1);
    expect(defaultRpmLimit('opendesign', 'plus')).toBeNull();
    expect(defaultRpmLimit('opendesign', 'ultra-200')).toBe(200);
    expect(defaultRpmLimit('opendesign', 'ultra_300')).toBe(350);
    expect(defaultRpmLimit('opendesign', 'ultra 400')).toBe(500);
    expect(defaultRpmLimit('claude', 'go')).toBeNull();
  });

  test('reads live status including concurrency and RPM pool counts', () => {
    const files = [
      { name: 'a', load_pool: 'workspace-a', load_rpm_pool: 'opendesign:account:u1', load_in_flight_self: 3 },
      { name: 'b', load_pool: 'workspace-a', load_rpm_pool: 'opendesign:account:u1' },
      { name: 'c', load_pool: 'workspace-a', load_rpm_pool: 'opendesign:account:u1' },
      { name: 'd', load_pool: 'workspace-b', load_rpm_pool: 'opendesign:account:u1' },
      { name: 'e', load_pool: '', load_rpm_pool: '' },
    ];
    const status = readLoadLimitStatus({
      load_limit: { max_concurrent: 20, max_rpm: 1 },
      load_in_flight: 7,
      load_in_flight_self: 3,
      load_limit_effective: 20,
      load_limit_source: 'default',
      load_pool: 'workspace-a',
      load_rpm_used: 1,
      load_rpm_used_self: 0,
      load_rpm_limit_effective: 1,
      load_rpm_limit_source: 'default',
      load_rpm_pool: 'opendesign:account:u1',
    });

    expect(status).toEqual({
      config: { maxConcurrent: 20, maxRpm: 1 },
      inFlight: 7,
      selfInFlight: 3,
      effectiveLimit: 20,
      source: 'default',
      pool: 'workspace-a',
      rpmUsed: 1,
      selfRpmUsed: 0,
      rpmEffectiveLimit: 1,
      rpmSource: 'default',
      rpmPool: 'opendesign:account:u1',
    });
    expect(countLoadPoolMembers(files[0], files)).toBe(3);
    expect(countLoadPoolMembers(files[3], files)).toBe(1);
    expect(countLoadPoolMembers(files[4], files)).toBe(1);
    expect(countRpmPoolMembers(files[0], files)).toBe(4);
    expect(countRpmPoolMembers(files[4], files)).toBe(1);
    expect(readLoadLimitStatus({}).pool).toBe('');
  });
});
