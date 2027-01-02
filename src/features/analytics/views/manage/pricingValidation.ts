import type {
  AnalyticsJob,
  AnalyticsJobResult,
  AnalyticsRange as AnalyticsResolvedRange,
  AnalyticsRepriceChange,
  AnalyticsRollupModelChange,
  AnalyticsModelAlias,
  AnalyticsRepriceRequest,
  PricingRule,
  PricingSnapshot,
} from '@/types';

export type PricingRuleDraft = Omit<PricingRule, 'rule_id' | 'match' | 'updated_at'> & {
  rule_id: string;
  provider: string;
  match_type: 'model' | 'alias';
  match_value: string;
  input_per_million_usd: string;
  output_per_million_usd: string;
  cache_read_multiplier: string;
  cache_creation_multiplier: string;
};

export type PricingValidationErrors = Partial<
  Record<keyof PricingRuleDraft | 'match_value', string>
>;

const finiteNonNegative = (value: string) => {
  if (value.trim() === '') return true;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0;
};

const nanoUsdNonnegative = (value: string) => {
  if (value === '') return true;
  if (!/^\d+(?:\.\d{1,9})?$/.test(value)) return false;
  const [whole, fraction = ''] = value.split('.');
  const nanos = BigInt(whole) * 1_000_000_000n + BigInt(fraction.padEnd(9, '0'));
  return nanos <= 9_223_372_036_854_775_807n;
};

export function validatePricingRuleDraft(draft: PricingRuleDraft): PricingValidationErrors {
  const errors: PricingValidationErrors = {};
  if (!draft.rule_id.trim()) errors.rule_id = 'required';
  if (!draft.match_value.trim()) errors.match_value = 'required';
  if (!nanoUsdNonnegative(draft.input_per_million_usd))
    errors.input_per_million_usd = 'nonnegative';
  if (!nanoUsdNonnegative(draft.output_per_million_usd))
    errors.output_per_million_usd = 'nonnegative';
  if (
    (draft.input_per_million_usd.trim() === '') !==
    (draft.output_per_million_usd.trim() === '')
  ) {
    errors.input_per_million_usd = 'paired';
    errors.output_per_million_usd = 'paired';
  }
  if (!finiteNonNegative(draft.cache_read_multiplier)) errors.cache_read_multiplier = 'nonnegative';
  if (!finiteNonNegative(draft.cache_creation_multiplier))
    errors.cache_creation_multiplier = 'nonnegative';
  if (!draft.source.trim()) errors.source = 'required';
  return errors;
}

export function draftToPricingRule(draft: PricingRuleDraft): PricingRule | null {
  if (Object.keys(validatePricingRuleDraft(draft)).length > 0) return null;
  const parseNullable = (value: string) => (value.trim() ? value.trim() : null);
  return {
    rule_id: draft.rule_id.trim(),
    match: {
      ...(draft.provider.trim() ? { provider: draft.provider.trim() } : {}),
      ...(draft.match_type === 'model'
        ? { model: draft.match_value.trim() }
        : { alias: draft.match_value.trim() }),
    },
    input_per_million_usd: parseNullable(draft.input_per_million_usd),
    output_per_million_usd: parseNullable(draft.output_per_million_usd),
    cache_read_multiplier: draft.cache_read_multiplier.trim() || '1',
    cache_creation_multiplier: draft.cache_creation_multiplier.trim() || '1',
    source: draft.source.trim(),
    updated_at: null,
  };
}

export function pricingRuleToDraft(rule: PricingRule): PricingRuleDraft {
  const matchType = rule.match.model ? 'model' : 'alias';
  return {
    rule_id: rule.rule_id,
    provider: rule.match.provider ?? '',
    match_type: matchType,
    match_value: rule.match.model ?? rule.match.alias ?? '',
    input_per_million_usd: rule.input_per_million_usd ?? '',
    output_per_million_usd: rule.output_per_million_usd ?? '',
    cache_read_multiplier: rule.cache_read_multiplier ?? '1',
    cache_creation_multiplier: rule.cache_creation_multiplier ?? '1',
    source: rule.source,
  };
}

const pricingMatchKey = (rule: PricingRule) =>
  `${rule.match.provider ?? ''}:${rule.match.model ? `model:${rule.match.model}` : `alias:${rule.match.alias ?? ''}`}`;

/**
 * Returns the rules the pricing page can safely send back to CPA. Catalog rows are
 * read-only inputs; only explicit overrides belong in a PUT request.
 */
export function pricingOverridesForWrite(snapshot: PricingSnapshot): PricingRule[] {
  if (snapshot.overrides) return snapshot.overrides;
  if (snapshot.catalog) return snapshot.rules.filter((rule) => rule.source !== 'models.dev');
  return snapshot.rules.filter((rule) => rule.source !== 'models.dev');
}

/**
 * Merges discovered catalog rows with manual overrides for display. Overrides win
 * on an exact model or alias match and are kept in the row order returned by CPA.
 */
export function pricingRulesForDisplay(snapshot: PricingSnapshot): PricingRule[] {
  if (snapshot.rules.length > 0) return snapshot.rules;
  const catalog = snapshot.catalog ?? [];
  const overrides = pricingOverridesForWrite(snapshot);
  if (catalog.length === 0) return snapshot.rules;

  const overrideByMatch = new Map(overrides.map((rule) => [pricingMatchKey(rule), rule]));
  const rows = catalog.map((rule) => overrideByMatch.get(pricingMatchKey(rule)) ?? rule);
  const catalogKeys = new Set(catalog.map(pricingMatchKey));
  return rows.concat(overrides.filter((rule) => !catalogKeys.has(pricingMatchKey(rule))));
}

export function pricingOverrideRule(rule: PricingRule): PricingRule {
  return {
    ...rule,
    rule_id: rule.source === 'models.dev' ? `override-${rule.rule_id}` : rule.rule_id,
    source: 'management-api',
    updated_at: null,
  };
}

export function upsertPricingOverride(
  overrides: PricingRule[],
  rule: PricingRule,
  editingId?: string
): PricingRule[] {
  const override = pricingOverrideRule(rule);
  if (!editingId) return [...overrides, override];
  const index = overrides.findIndex((current) => current.rule_id === editingId);
  if (index < 0) return [...overrides, override];
  return overrides.map((current, currentIndex) => (currentIndex === index ? override : current));
}

export function buildRepriceRequest(
  range: '24h' | '7d' | '30d',
  dryRun: boolean,
  resume = false,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  now = new Date()
): AnalyticsRepriceRequest {
  const duration = range === '24h' ? 24 : range === '7d' ? 24 * 7 : 24 * 30;
  const end = new Date(now);
  const start = new Date(end.getTime() - duration * 60 * 60 * 1000);
  return {
    start: start.toISOString(),
    end: end.toISOString(),
    time_zone: timeZone,
    dry_run: dryRun,
    resume,
  };
}

/**
 * Build a reprice request from the analytics workspace's active range (see
 * useAnalyticsFilters/AnalyticsFilterContext) instead of a fixed 24h/7d/30d choice.
 */
export function buildRepriceRequestFromRange(
  resolvedRange: Pick<AnalyticsResolvedRange, 'start' | 'end' | 'time_zone'>,
  dryRun: boolean,
  resume = false
): AnalyticsRepriceRequest {
  return {
    start: resolvedRange.start,
    end: resolvedRange.end,
    time_zone: resolvedRange.time_zone,
    dry_run: dryRun,
    resume,
  };
}

export type PricingSyncOutcome = {
  key: string;
  fallback: string;
  type: 'success' | 'error';
};

export const isPricingCatalogRefreshing = (syncState: string | undefined) =>
  syncState === 'refreshing';

/**
 * Maps a pricing catalog refresh outcome to its notification. Kept pure and separate from
 * Pricing.tsx's sync() so a failed `refresh` (e.g. useAnalyticsLoad.refreshOrThrow rejecting)
 * can never be mapped to a success toast.
 */
export function pricingSyncOutcome(succeeded: boolean): PricingSyncOutcome {
  return succeeded
    ? {
        key: 'analytics.pricing_refresh_complete',
        fallback: 'Pricing catalog refreshed.',
        type: 'success',
      }
    : {
        key: 'analytics.pricing_refresh_failed',
        fallback: 'Could not refresh the pricing catalog. Try again.',
        type: 'error',
      };
}

export function duplicatePricingMatch(
  rules: PricingRule[],
  draft: PricingRuleDraft,
  editingId?: string
) {
  const value = draft.match_value.trim();
  return rules.some((rule) => {
    if (rule.rule_id === editingId || rule.rule_id === draft.rule_id) return false;
    if ((rule.match.provider ?? '').trim() !== draft.provider.trim()) return false;
    const match = draft.match_type === 'model' ? rule.match.model : rule.match.alias;
    return match?.trim() === value;
  });
}

export type PricingSourceFilter = 'all' | 'overrides' | 'catalog';

export type PricingRuleFilter = {
  query: string;
  source: PricingSourceFilter;
  /** Provider to keep; '' keeps every provider, '*' keeps rules without one. */
  provider: string;
};

/** Text a catalog search matches against: model or alias, provider, and rule ID. */
const pricingSearchText = (rule: PricingRule) => {
  const target = rule.match.model ?? rule.match.alias ?? '';
  const provider = rule.match.provider ?? '';
  return [target, provider, provider ? `${provider}/${target}` : '', rule.rule_id]
    .join('\n')
    .toLowerCase();
};

/**
 * Filters pricing rows for the catalog table. Every whitespace-separated query term
 * must appear somewhere in the row, so "openai mini" finds openai/gpt-4o-mini.
 */
export function filterPricingRules(
  rules: PricingRule[],
  overrideIds: ReadonlySet<string>,
  filter: PricingRuleFilter
): PricingRule[] {
  const terms = filter.query.toLowerCase().split(/\s+/).filter(Boolean);
  return rules.filter((rule) => {
    const isOverride = overrideIds.has(rule.rule_id);
    if (filter.source === 'overrides' && !isOverride) return false;
    if (filter.source === 'catalog' && isOverride) return false;
    const provider = rule.match.provider ?? '';
    if (filter.provider === '*' ? provider !== '' : filter.provider && provider !== filter.provider)
      return false;
    if (terms.length === 0) return true;
    const text = pricingSearchText(rule);
    return terms.every((term) => text.includes(term));
  });
}

/** Distinct providers named by pricing rules, sorted for a filter menu. */
export function pricingRuleProviders(rules: PricingRule[]): string[] {
  const providers = new Set<string>();
  for (const rule of rules) if (rule.match.provider) providers.add(rule.match.provider);
  return [...providers].sort((left, right) => left.localeCompare(right));
}

/** Draft for pricing a model that has usage but no price yet. */
export function pricingDraftForMissing(
  missing: { provider: string; model: string },
  now = Date.now()
): PricingRuleDraft {
  return {
    rule_id: `rule-${now}`,
    provider: missing.provider,
    match_type: 'model',
    match_value: missing.model,
    input_per_million_usd: '',
    output_per_million_usd: '',
    cache_read_multiplier: '1',
    cache_creation_multiplier: '1',
    source: 'management-api',
  };
}

export type RepriceSummary = {
  dryRun: boolean;
  matched: number;
  /** Retained rollup rows merged (or, for a dry run, to merge) by model aliases. Permanent. */
  rollupChanges: AnalyticsRollupModelChange[];
  rollupGroups: number;
  rollupBuckets: number;
  rollupsMerged: boolean;
  /** Absent when CPA predates before/after reporting. */
  changedEvents?: number;
  beforeCost?: string;
  afterCost?: string;
  changeGroups?: number;
  changes: AnalyticsRepriceChange[];
};

const finiteNumber = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const decimalString = (value: unknown) =>
  typeof value === 'string' && /^-?\d+(?:\.\d+)?$/.test(value) ? value : undefined;

function readRepriceChange(value: unknown): AnalyticsRepriceChange | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  const before = decimalString(row.before_cost_usd);
  const after = decimalString(row.after_cost_usd);
  const events = finiteNumber(row.events);
  if (typeof row.model !== 'string' || before === undefined || after === undefined || !events)
    return null;
  return {
    provider: typeof row.provider === 'string' ? row.provider : '',
    model: row.model,
    before_model:
      typeof row.before_model === 'string' && row.before_model ? row.before_model : undefined,
    before_rule_id: typeof row.before_rule_id === 'string' ? row.before_rule_id : undefined,
    after_rule_id: typeof row.after_rule_id === 'string' ? row.after_rule_id : undefined,
    events,
    before_cost_usd: before,
    after_cost_usd: after,
    before_unpriced_tokens: finiteNumber(row.before_unpriced_tokens) ?? 0,
    after_unpriced_tokens: finiteNumber(row.after_unpriced_tokens) ?? 0,
  };
}

function readRollupChange(value: unknown): AnalyticsRollupModelChange | null {
  if (!value || typeof value !== 'object') return null;
  const row = value as Record<string, unknown>;
  if (typeof row.model !== 'string' || typeof row.target !== 'string') return null;
  return {
    provider: typeof row.provider === 'string' ? row.provider : '',
    model: row.model,
    target: row.target,
    buckets: finiteNumber(row.buckets) ?? 0,
    attempts: finiteNumber(row.attempts) ?? 0,
  };
}

/** Reads the before/after report from a finished reprice job result. */
export function readRepriceSummary(result: AnalyticsJobResult | undefined): RepriceSummary | null {
  if (!result) return null;
  const matched = finiteNumber(result.matched);
  if (matched === undefined) return null;
  const changes = Array.isArray(result.changes)
    ? result.changes.map(readRepriceChange).filter((row) => row !== null)
    : [];
  const rollupChanges = Array.isArray(result.rollup_changes)
    ? result.rollup_changes.map(readRollupChange).filter((row) => row !== null)
    : [];
  return {
    dryRun: result.dry_run === true,
    matched,
    rollupChanges,
    rollupGroups: finiteNumber(result.rollup_change_groups) ?? rollupChanges.length,
    rollupBuckets: finiteNumber(result.rollup_buckets) ?? 0,
    rollupsMerged: result.rollups_merged === true,
    changedEvents: finiteNumber(result.changed_events),
    beforeCost: decimalString(result.before_cost_usd),
    afterCost: decimalString(result.after_cost_usd),
    changeGroups: finiteNumber(result.change_groups),
    changes,
  };
}

/** Exact decimal difference of two USD strings, avoiding float drift on nano amounts. */
export function usdDelta(before: string, after: string): string {
  const toNanos = (value: string) => {
    const negative = value.startsWith('-');
    const [whole, fraction = ''] = value.replace('-', '').split('.');
    const nanos =
      BigInt(whole || '0') * 1_000_000_000n + BigInt(fraction.padEnd(9, '0').slice(0, 9));
    return negative ? -nanos : nanos;
  };
  const delta = toNanos(after) - toNanos(before);
  const sign = delta < 0n ? '-' : '';
  const magnitude = delta < 0n ? -delta : delta;
  const whole = magnitude / 1_000_000_000n;
  const fraction = (magnitude % 1_000_000_000n).toString().padStart(9, '0').replace(/0+$/, '');
  return `${sign}${whole}${fraction ? `.${fraction}` : ''}`;
}

/** Reprocess every stored event and retained rollup, beyond the 400-day query range. */
export function buildAllHistoryRepriceRequest(
  dryRun: boolean,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
): AnalyticsRepriceRequest {
  return { all_history: true, time_zone: timeZone, dry_run: dryRun };
}

/**
 * Glob match where each '*' matches any run of characters and '/' has no special meaning.
 * Mirrors CPA's analytics model alias matching.
 */
export function matchModelPattern(pattern: string, value: string): boolean {
  const parts = pattern.split('*');
  if (parts.length === 1) return pattern === value;
  if (!value.startsWith(parts[0])) return false;
  let rest = value.slice(parts[0].length);
  const last = parts[parts.length - 1];
  for (const part of parts.slice(1, -1)) {
    const index = rest.indexOf(part);
    if (index < 0) return false;
    rest = rest.slice(index + part.length);
  }
  return rest.length >= last.length && rest.endsWith(last);
}

/**
 * The model CPA records for an observed model: exact patterns beat globs, provider-scoped
 * aliases beat global ones, and list order breaks ties.
 */
export function resolveModelAlias(aliases: AnalyticsModelAlias[], provider: string, model: string) {
  for (const exact of [true, false]) {
    for (const providerSpecific of [true, false]) {
      for (const alias of aliases) {
        const aliasProvider = alias.provider ?? '';
        if (alias.pattern.includes('*') === exact) continue;
        if (providerSpecific ? !aliasProvider || aliasProvider !== provider : aliasProvider)
          continue;
        if (exact ? alias.pattern === model : matchModelPattern(alias.pattern, model))
          return alias.target;
      }
    }
  }
  return model;
}

export type ModelAliasDraft = { provider: string; pattern: string; target: string };

export type ModelAliasError =
  'required' | 'wildcard_only' | 'target_pattern' | 'self' | 'duplicate' | 'chain';

export const modelAliasFromDraft = (draft: ModelAliasDraft): AnalyticsModelAlias => ({
  ...(draft.provider.trim() ? { provider: draft.provider.trim() } : {}),
  pattern: draft.pattern.trim(),
  target: draft.target.trim(),
});

/**
 * Validates a draft against the other aliases, as CPA does on save: every target must resolve
 * to itself, so one resolution is final.
 */
export function validateModelAliasDraft(
  draft: ModelAliasDraft,
  aliases: AnalyticsModelAlias[],
  editingIndex?: number
): ModelAliasError | null {
  const alias = modelAliasFromDraft(draft);
  if (!alias.pattern || !alias.target) return 'required';
  if (!alias.pattern.split('*').join('')) return 'wildcard_only';
  if (alias.target.includes('*')) return 'target_pattern';
  if (alias.pattern === alias.target) return 'self';
  const others = aliases.filter((_, index) => index !== editingIndex);
  if (
    others.some(
      (other) =>
        (other.provider ?? '') === (alias.provider ?? '') && other.pattern === alias.pattern
    )
  )
    return 'duplicate';
  const next = [...others, alias];
  const providers = ['', ...next.map((entry) => entry.provider ?? '').filter(Boolean)];
  for (const entry of next) {
    const scopes = entry.provider ? [entry.provider] : providers;
    if (scopes.some((provider) => resolveModelAlias(next, provider, entry.target) !== entry.target))
      return 'chain';
  }
  return null;
}

/** Known model IDs a pattern would record under its target, for the editor preview. */
export function modelAliasMatches(
  alias: AnalyticsModelAlias,
  known: { provider: string; model: string }[]
) {
  const matches = new Set<string>();
  for (const entry of known) {
    if (alias.provider && entry.provider !== alias.provider) continue;
    if (entry.model === alias.target) continue;
    if (
      alias.pattern.includes('*')
        ? matchModelPattern(alias.pattern, entry.model)
        : alias.pattern === entry.model
    )
      matches.add(entry.model);
  }
  return [...matches].sort((left, right) => left.localeCompare(right));
}

const TERMINAL_REPRICE_STATES = new Set<AnalyticsJob['state']>(['succeeded', 'failed', 'canceled']);

export const isRepriceJobRunning = (job: AnalyticsJob | null | undefined): boolean =>
  Boolean(job && !TERMINAL_REPRICE_STATES.has(job.state));

/**
 * Picks the reprice job to show on the Pricing page: any active job first,
 * otherwise the most recently created job returned by the server.
 */
export function pickLatestRepriceJob(jobs: readonly AnalyticsJob[]): AnalyticsJob | null {
  const repriceJobs = jobs.filter((job) => job.kind === 'reprice');
  if (repriceJobs.length === 0) return null;
  const active = repriceJobs.find((job) => isRepriceJobRunning(job));
  return active ?? repriceJobs[0] ?? null;
}

/**
 * Reconstructs the submitted reprice request from server-stored job params so
 * reloads, navigation, and other operators can apply a preview or resume.
 */
export function repriceRequestFromJob(job: AnalyticsJob | null | undefined): AnalyticsRepriceRequest | null {
  const params = job?.params;
  if (!params || typeof params !== 'object') return null;
  const dryRun = Boolean(params.dry_run);
  const resume = Boolean(params.resume);
  const timeZone =
    typeof params.time_zone === 'string' && params.time_zone.trim() ? params.time_zone : 'UTC';
  if (params.all_history === true) {
    return { all_history: true, time_zone: timeZone, dry_run: dryRun, resume };
  }
  if (typeof params.start === 'string' && params.start && typeof params.end === 'string' && params.end) {
    return {
      start: params.start,
      end: params.end,
      time_zone: timeZone,
      dry_run: dryRun,
      resume,
    };
  }
  return null;
}
