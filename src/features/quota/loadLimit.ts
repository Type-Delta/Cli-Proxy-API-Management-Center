/**
 * Single adapter for credential load-limit configuration and live routing state.
 *
 * Backend field names are intentionally isolated here so the pending wire contract can be
 * renamed without touching forms or credential cards.
 */

import { isRecord } from '@/utils/helpers';

export type LoadLimitConfig = { maxConcurrent: number };
export type LoadLimitSource = 'explicit' | 'default' | '';

export type LoadLimitStatus = {
  /** Explicit credential override; zero means unlimited. */
  config: LoadLimitConfig | null;
  /** Pool in-flight count when pooled, otherwise this credential's count. */
  inFlight: number | null;
  /** This credential's own count, even when the effective budget is pooled. */
  selfInFlight: number | null;
  effectiveLimit: number | null;
  source: LoadLimitSource;
  pool: string;
};

/** OpenDesign credentials on one workspace share a budget; explicit overrides replace these. */
const OPENDESIGN_DEFAULTS: Record<string, number> = {
  go: 10,
  plus: 20,
  pro: 30,
  max: 50,
};

const OPENDESIGN_PLAN_KEYS: Record<string, string> = {
  go: 'opendesign_quota.plan_go',
  plus: 'opendesign_quota.plan_plus',
  pro: 'opendesign_quota.plan_pro',
  max: 'opendesign_quota.plan_max',
};

const parseCount = (value: unknown): number | null => {
  const count = typeof value === 'number' ? value : Number(value);
  return Number.isSafeInteger(count) && count >= 0 ? count : null;
};

/** Read a normalized config, accepting only whole-number limits from 0 upward. */
export const normalizeLoadLimit = (value: unknown): LoadLimitConfig | null => {
  if (!isRecord(value)) return null;
  const maxConcurrent = parseCount(
    value.maxConcurrent ?? value['max-concurrent'] ?? value.max_concurrent
  );
  return maxConcurrent === null ? null : { maxConcurrent };
};

/** Auth files use snake_case. */
export const readLoadLimit = (value: Record<string, unknown>): LoadLimitConfig | null =>
  normalizeLoadLimit(value.load_limit);

/** Provider configs use kebab-case on the wire and camelCase in normalized app config. */
export const readProviderLoadLimit = (value: unknown): LoadLimitConfig | null =>
  normalizeLoadLimit(value && isRecord(value) ? (value['load-limit'] ?? value.loadLimit) : null);

/** Empty means "no explicit override"; 0 stays explicit unlimited. */
export const parseLoadLimitInput = (value: unknown): number | null => {
  const raw = typeof value === 'string' && value.trim() === '' ? null : value;
  return raw == null ? null : parseCount(raw);
};

/**
 * Preserve an untouched provider field while allowing an explicit empty value to remove it.
 * Quota reserves use a similar untouched/clear distinction.
 */
export const resolveProviderLoadLimit = (
  input: number | null | undefined,
  existing?: unknown
): LoadLimitConfig | null | undefined => {
  if (input === undefined) {
    if (existing === undefined) return undefined;
    if (existing === null) return null;
    return readProviderLoadLimit(existing);
  }
  const maxConcurrent = parseLoadLimitInput(input);
  return maxConcurrent === null ? null : { maxConcurrent };
};

export type LoadLimitDraft = {
  limit: unknown;
  touched: boolean;
};

export type LoadLimitPatch = {
  load_limit?: { max_concurrent: number } | null;
};

export const readLoadLimitDraft = (value: Record<string, unknown>): LoadLimitDraft => ({
  limit: readLoadLimit(value)?.maxConcurrent ?? null,
  touched: false,
});

/** Only a touched draft changes the auth-file field; empty removes the override. */
export const buildLoadLimitPatch = (draft: LoadLimitDraft): LoadLimitPatch => {
  if (!draft.touched) return {};
  const maxConcurrent = parseLoadLimitInput(draft.limit);
  return {
    load_limit: maxConcurrent === null ? null : { max_concurrent: maxConcurrent },
  };
};

const normalizeSource = (value: unknown): LoadLimitSource => {
  const source = typeof value === 'string' ? value.trim().toLowerCase() : '';
  return source === 'explicit' || source === 'default' ? source : '';
};

export const readLoadLimitStatus = (value: Record<string, unknown>): LoadLimitStatus => ({
  config: readLoadLimit(value),
  inFlight: parseCount(value.load_in_flight),
  selfInFlight: parseCount(value.load_in_flight_self),
  effectiveLimit: parseCount(value.load_limit_effective),
  source: normalizeSource(value.load_limit_source),
  pool: typeof value.load_pool === 'string' ? value.load_pool.trim() : '',
});

export const defaultLoadLimit = (providerKey: string, tier: unknown): number | null => {
  const provider = providerKey.trim().toLowerCase();
  if (provider !== 'opendesign') return null;
  const plan = typeof tier === 'string' ? tier.trim().toLowerCase() : '';
  return OPENDESIGN_DEFAULTS[plan] ?? null;
};

export const loadLimitPlanLabelKey = (tier: unknown): string | null => {
  const plan = typeof tier === 'string' ? tier.trim().toLowerCase() : '';
  return OPENDESIGN_PLAN_KEYS[plan] ?? null;
};

/** Total credentials in a non-empty pool, including this credential. */
export const countLoadPoolMembers = (
  file: Record<string, unknown>,
  files: readonly Record<string, unknown>[]
): number => {
  const pool = typeof file.load_pool === 'string' ? file.load_pool.trim() : '';
  if (!pool) return 1;
  return files.reduce(
    (count, candidate) =>
      count +
      (typeof candidate.load_pool === 'string' && candidate.load_pool.trim() === pool ? 1 : 0),
    0
  );
};
