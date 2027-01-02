import type { RoutingTrace } from './routing';

export type AnalyticsState =
  'disabled' | 'starting' | 'ready' | 'degraded' | 'circuit_open' | 'stopping';

export type QueueSnapshot = {
  capacity: number;
  depth: number;
  dropped: number;
  max_bytes: number;
};

export type AnalyticsCapabilities = {
  api_schema_versions: number[];
  event_schema_version: number;
  supported: boolean;
  enabled: boolean;
  available: boolean;
  degraded: boolean;
  state: AnalyticsState;
  storage_driver: string;
  storage_scope: string;
  key_id_algorithm: string;
  structured_keys: boolean;
  shared_enforcement: boolean;
  management_query_v1: boolean;
  viewer_v1: boolean;
  /** Absent on servers without the benchmark service. */
  benchmarks_v1?: boolean;
  /** Absent on servers without the event timeline. */
  timeline_v1?: boolean;
  queue: QueueSnapshot;
  last_successful_write_at: string | null;
};

export type ManagementCapabilities = {
  management_api_version: number;
  analytics: AnalyticsCapabilities;
  api_keys: import('./apiKeys').ApiKeyCapabilities;
};

export type LegacyImportStatus = {
  state: string;
  counts?: Record<string, number>;
  reason?: string;
};

export type TelemetryHealth = {
  legacy_import?: LegacyImportStatus;
  backlog_files: number;
  last_error?: string;
};

export type AnalyticsHealth = {
  legacy_import?: LegacyImportStatus;
  state: AnalyticsState;
  category?: string;
  field?: string;
  message?: string;
  queue: QueueSnapshot;
  last_successful_write_at: string | null;
  last_panic_category?: string;
  last_panic_at?: string;
  restart_count: number;
  restart_window_seconds: number;
  rejected_events: number;
  truncated_fields: number;
  abandoned_events: number;
  retention_cutoff?: string;
  /** Set when the store refused to open because its retained zone differs. */
  zone_mismatch?: { stored: string; configured: string };
};

export type TokenQuality = 'exact' | 'estimated' | 'missing';

export type TokenUsage = {
  input: number;
  output: number;
  reasoning: number;
  cached: number;
  cache_read: number;
  cache_creation: number;
  total: number;
  accounting_schema: string;
  quality: TokenQuality;
};

export type AnalyticsRange = { start: string; end: string; time_zone: string };

export type AnalyticsMeta = {
  schema_version: number;
  range: AnalyticsRange;
  degraded: boolean;
  dropped_events: number;
  last_successful_write_at: string | null;
  next_cursor?: string;
};

export type AnalyticsProcessingTime = {
  e2e_ms: number | null;
  ttft_ms: number | null;
  generation_ms: number | null;
  latency_ms: number | null;
  provider_latency_ms: number | null;
  sample_count: number;
  ttft_sample_count: number;
  generation_sample_count: number;
  latency_sample_count: number;
  provider_latency_sample_count: number;
  partial: boolean;
};

export type AnalyticsSummary = {
  meta: AnalyticsMeta;
  proxy_requests: number;
  upstream_attempts: number;
  tokens: TokenUsage;
  known_cost_usd: string;
  unpriced_tokens: number;
  succeeded: number;
  failed: number;
  health_failed?: number;
  success_rate: string | null;
  requests_per_minute: string;
  tokens_per_minute: string;
  cache_read_rate: string | null;
  range_days: string;
  avg_requests_per_day: string;
  avg_tokens_per_day: string;
  avg_known_cost_usd_per_day: string;
  price_coverage_complete: boolean;
  processing_time?: AnalyticsProcessingTime;
};

export type TimeseriesPoint = {
  start: string;
  end: string;
  proxy_requests: number;
  upstream_attempts: number;
  tokens: TokenUsage;
  known_cost_usd: string;
  unpriced_tokens: number;
  cache_read_rate?: string | null;
  generation_time_ms?: number | null;
  generation_sample_count?: number;
};

export type AnalyticsTimeseries = { meta: AnalyticsMeta; points: TimeseriesPoint[] };
export type AnalyticsTimeseriesResponse = Omit<AnalyticsTimeseries, 'points'> & {
  points: TimeseriesPoint[] | null;
};

export type DimensionRow = {
  value: string;
  proxy_requests: number;
  upstream_attempts: number;
  tokens: TokenUsage;
  known_cost_usd: string;
  unpriced_tokens: number;
  /**
   * Admin-only display name resolved from currently loaded credentials. Only the `credential`
   * dimension carries these; every other dimension groups by a value that is already readable.
   */
  credential_label?: string | null;
  /** Admin-only credential file name, resolved the same way as `credential_label`. */
  credential_filename?: string | null;
};

export type AnalyticsDimensionPage = {
  meta: AnalyticsMeta;
  dimension: string;
  rows: DimensionRow[];
};
export type AnalyticsDimensionPageResponse = Omit<AnalyticsDimensionPage, 'rows'> & {
  rows: DimensionRow[] | null;
};

export type AnalyticsArrivalBasis = 'visible_deltas' | 'wire_deltas';

/**
 * Qualified output arrival rate. The server emits this object on every real read; an absent object
 * means the reader predates CPA's arrival timing and only carries the legacy aliases below.
 */
export type AnalyticsThroughput = {
  status: 'observed' | 'unavailable';
  method: 'arrival_window_v1';
  /** Present only when status is `observed`. */
  tokens_per_second?: number;
  basis?: AnalyticsArrivalBasis;
  token_quality?: TokenQuality;
  /** Frozen unavailability code, empty when observed. */
  reason?: string;
};

/**
 * Fallback arrival-rate estimate derived from earlier comparable requests. The server omits this
 * object when the request itself has a measured arrival window, so it never competes with an
 * observation. Quantiles describe historical measurements, not confidence or future outcomes.
 */
export type AnalyticsThroughputEstimate = {
  status: 'estimated' | 'unavailable';
  method: 'cohort_median_v1';
  /** Present only when status is `estimated`. */
  tokens_per_second?: number;
  /** Empirical P10/P90 of comparable historical arrival rates, never a confidence interval. */
  historical_p10?: number;
  historical_p90?: number;
  training_samples: number;
  validation_samples: number;
  /** Validation errors and coverage are fractions, not percentages. */
  validation_median_ape?: number;
  validation_p90_ape?: number;
  validation_range_coverage?: number;
  relative_spread?: number;
  history_start?: string;
  history_end?: string;
  as_of: string;
  /** Frozen unavailability code; empty when estimated. */
  reason?: string;
};

/**
 * Durable diagnostic evidence behind the arrival rate. Offsets are measured from dispatch on
 * CPA's monotonic clock; the window spans the first through last substantive source-read batch.
 */
export type AnalyticsOutputTiming = {
  version: 1;
  protocol: string;
  source: string;
  status: 'observed' | 'unavailable';
  reason?: string;
  first_arrival_ns?: number;
  last_arrival_ns?: number;
  arrival_count?: number;
  window_tokens?: number;
  token_quality?: TokenQuality;
  coverage?: AnalyticsArrivalBasis;
  /** Optional bounded-collector evidence, kept for diagnostics and exports. */
  first_batch_bytes?: number;
  total_bytes?: number;
  largest_batch_bytes?: number;
  max_interarrival_ns?: number;
};

export type AnalyticsPricingComponent = {
  tokens: number;
  rate_per_million_usd: string;
  cost_usd: string;
};

export type AnalyticsEvent = {
  schema_version: number;
  attempt_id: string;
  proxy_request_id: string;
  request_id_quality: 'observed' | 'synthetic';
  key_id: string;
  requested_at: string;
  provider: string;
  executor_type: string;
  model: string;
  /** Observed model when an analytics model alias recorded the event under `model`. */
  model_original?: string | null;
  requested_alias: string | null;
  endpoint_class: string;
  auth_type: string | null;
  credential_id: string | null;
  /** Optional admin-only filename resolved from currently loaded credentials. */
  credential_filename?: string | null;
  credential_label?: string | null;
  credential_id_algorithm: string | null;
  outcome?: 'succeeded' | 'failed' | 'canceled';
  failure_hop?: 'client_to_cpa' | 'cpa_to_provider' | 'provider_to_cpa' | 'cpa_to_client' | null;
  cancellation_source?: 'client' | 'internal' | 'unknown' | null;
  succeeded: boolean;
  upstream_status_code: number | null;
  error_class: string | null;
  latency_ms: number;
  /** Strict CPA measurement from upstream dispatch to the first substantive token. */
  first_token_latency_ms?: number | null;
  /** Provider acknowledgement from dispatch to headers or the first request-specific frame. */
  provider_latency_ms?: number | null;
  /** CPA receipt to the first provider dispatch, including CPA routing work. */
  routing_time_ms?: number | null;
  time_to_first_token_ms: number | null;
  generation_time_ms?: number | null;
  /** Qualified arrival-window throughput. Always present on CPA versions with arrival timing. */
  throughput?: AnalyticsThroughput | null;
  /** Fallback estimate for unmeasured requests; absent when this request was measured. */
  throughput_estimate?: AnalyticsThroughputEstimate | null;
  /** Whole-attempt output tokens divided by total duration; distinct from the arrival rate. */
  effective_output_tokens_per_second?: number | null;
  /** Raw measurement evidence; omitted for legacy rows and older CPA versions. */
  output_timing?: AnalyticsOutputTiming | null;
  /** Legacy alias of throughput.tokens_per_second, qualified arrival only. */
  tokens_per_second?: number | null;
  /** Legacy flag: true when the matched window numerator used CPA's local tokenizer. */
  speed_estimated?: boolean | null;
  service_tier_requested: string | null;
  service_tier_used: string | null;
  /** Provider stream or transport used for the attempt, when CPA recorded it. */
  stream?: boolean | null;
  /** Canonical request hint; the provider is not guaranteed to have applied it. */
  reasoning_effort?: string | null;
  generated: boolean;
  tokens: TokenUsage;
  known_cost_usd?: string;
  unpriced_tokens?: number;
  price_rule_id?: string;
  price_source?: string;
  provider_credits?: string | null;
  price_usd_per_credit?: string | null;
  session_id?: string | null;
  session_source?: string | null;
  session_captured?: boolean;
  pricing_breakdown?: {
    input: AnalyticsPricingComponent;
    output: AnalyticsPricingComponent;
    cache_read: AnalyticsPricingComponent;
    cache_write: AnalyticsPricingComponent;
    service_tier?: string;
    input_tier_multiplier: string | null;
    output_tier_multiplier: string | null;
  } | null;
  import_batch_id?: string;
  source?: string;
  /** Selection evidence for CPA routing schema v1; absent on events recorded before it. */
  routing_trace?: RoutingTrace | null;
  // Hop instrumentation added by CPA schema v1 (additive, all nullable). Events recorded before
  // the upgrade carry none of these, so every consumer must treat them as "not recorded".
  client_method?: string | null;
  client_path?: string | null;
  received_at?: string | null;
  upstream_method?: string | null;
  upstream_url?: string | null;
  upstream_sent_at?: string | null;
  upstream_usage_raw?: unknown;
  upstream_error_body?: string | null;
  proxy_status_code?: number | null;
  proxy_error?: string | null;
  responded_at?: string | null;
};

export type AnalyticsEventPage = {
  meta: AnalyticsMeta;
  total_count: number;
  events: AnalyticsEvent[];
};
export type AnalyticsEventPageResponse = Omit<AnalyticsEventPage, 'events'> & {
  events: AnalyticsEvent[] | null;
};

export type AnalyticsKey = {
  key_id: string;
  short_key_id: string;
  label?: string;
  status: 'configured' | 'rotated' | 'deleted' | 'historical' | 'identity_conflict';
  config_indexes?: number[];
  first_activity_at: string | null;
  last_activity_at: string | null;
  total_tokens: number;
  known_cost_usd: string;
  unpriced_tokens: number;
  lifetime_first_activity_at: string | null;
  lifetime_last_activity_at: string | null;
  requests?: number;
  top_model?: string | null;
  top_model_tokens?: number;
  top_cost_model?: string | null;
  top_cost_model_usd?: string;
  generation_time_ms?: number | null;
  generation_sample_count?: number;
};

export type AnalyticsKeyPage = { meta: AnalyticsMeta; keys: AnalyticsKey[] };
export type AnalyticsKeyPageResponse = Omit<AnalyticsKeyPage, 'keys'> & {
  keys: AnalyticsKey[] | null;
};

export type LeaderboardRow = {
  rank: number;
  key_id: string;
  short_key_id: string;
  label?: string;
  proxy_requests: number;
  upstream_attempts: number;
  tokens: TokenUsage;
  known_cost_usd: string;
  unpriced_tokens: number;
  percent_of_total: string;
};

export type AnalyticsLeaderboard = {
  meta: AnalyticsMeta;
  sort_by: 'tokens' | 'cost';
  rows: LeaderboardRow[];
};
export type AnalyticsLeaderboardResponse = Omit<AnalyticsLeaderboard, 'rows'> & {
  rows: LeaderboardRow[] | null;
};

/**
 * Model Leaderboard (operation 'model_leaderboard'): four CPAUK-computed awards over a fixed
 * rolling week, global across keys and providers. Ranks are 1-based and contiguous; ranks 1-3
 * form the podium and 4-6 the runners-up. Fields beyond rank/model/value are metric-specific.
 */
export type AnalyticsModelLeaderboardMetric =
  'most_used' | 'most_reliable' | 'speed' | 'most_talkative' | 'marathon';

export type AnalyticsModelLeaderboardRow = {
  rank: number;
  model: string;
  value: number;
  providers?: number;
  attempts?: number;
  failed?: number;
  health_failed?: number;
  samples?: number;
  reasoning_share?: number;
  key_id?: string;
};

export type AnalyticsModelLeaderboardAward = {
  metric: AnalyticsModelLeaderboardMetric;
  rows: AnalyticsModelLeaderboardRow[];
};

export type AnalyticsModelLeaderboard = {
  start: string;
  end: string;
  awards: AnalyticsModelLeaderboardAward[];
};

/**
 * Wire form of the leaderboard query. The viewer resolves its range picker to explicit bounds,
 * and the operation rejects keys, filters, cursors, and sorting.
 */
export type AnalyticsModelLeaderboardQuery = {
  schema_version: 2;
  operation: 'model_leaderboard';
  start: string;
  end: string;
  time_zone: string;
};

export type ActivityWindow = 'day' | 'week' | 'month' | 'year';
export type ActivityGrain = '5m' | '1h' | '1d';

export type ActivityBucket = {
  start: string;
  end: string;
  requests: number;
  succeeded: number;
  failed: number;
  health_failed?: number;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  reasoning_tokens: number;
  total_tokens: number;
  known_cost_usd: string;
  unpriced_tokens?: number;
};

export type AnalyticsActivity = {
  meta: AnalyticsMeta;
  grain: ActivityGrain;
  zone: string;
  buckets: ActivityBucket[];
};
export type AnalyticsActivityResponse = Omit<AnalyticsActivity, 'buckets'> & {
  buckets: ActivityBucket[] | null;
};

export type AnalysisSectionMeta = { partial: boolean };

export type AnalysisSeriesByCategory = {
  meta: AnalysisSectionMeta;
  buckets: ActivityBucket[] | null;
};

export type AnalysisModel = {
  model: string;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  reasoning_tokens: number;
  total_tokens: number;
  known_cost_usd: string;
  unpriced_tokens?: number;
  generation_time_ms?: number | null;
  generation_sample_count?: number;
};

export type AnalysisModelBucket = { start: string; models: AnalysisModel[] | null };

export type AnalysisModelByTime = {
  meta: AnalysisSectionMeta;
  models: AnalysisModel[] | null;
  buckets: AnalysisModelBucket[] | null;
};

export type AnalysisLatencySample = {
  requested_at: string;
  ttft_ms: number | null;
  latency_ms: number;
  model: string;
  succeeded: boolean;
};

export type AnalysisTimingMetric = {
  p95_ms: number | null;
  max_ms: number | null;
  median_ms: number | null;
  total_ms: number | null;
  sample_count: number;
  source: string;
};

export type AnalysisTimingMetrics = Record<
  'e2e' | 'ttft' | 'generation' | 'latency' | 'provider_latency',
  AnalysisTimingMetric
>;

export type AnalysisLatency = {
  meta: AnalysisSectionMeta;
  samples: AnalysisLatencySample[] | null;
  unsupported_reason?: string;
  p95_ttft_ms: number | null;
  p95_latency_ms: number | null;
  max_ttft_ms: number | null;
  max_latency_ms: number | null;
  sample_count: number;
  sampled: boolean;
  metrics?: AnalysisTimingMetrics;
};

export type AnalysisModelCost = {
  model: string;
  uncached_input_usd: string;
  cache_read_usd: string;
  cache_creation_usd: string;
  output_usd: string;
  credit_based_usd?: string;
  total_usd: string;
};

export type AnalysisCostComponents = {
  meta: AnalysisSectionMeta;
  uncached_input_usd: string;
  cache_read_usd: string;
  cache_creation_usd: string;
  output_usd: string;
  credit_based_usd?: string;
  blended_usd_per_million: string;
  models?: AnalysisModelCost[] | null;
};

export type AnalysisMatrixCell = {
  key_id: string;
  model: string;
  requests: number;
  input_tokens: number;
  output_tokens: number;
  cached_tokens: number;
  cache_read_tokens: number;
  cache_creation_tokens: number;
  reasoning_tokens: number;
  total_tokens: number;
  known_cost_usd: string;
  generation_time_ms?: number | null;
  generation_sample_count?: number;
};

export type AnalysisKeyModelMatrix = {
  meta: AnalysisSectionMeta;
  keys: string[] | null;
  models: string[] | null;
  cells: AnalysisMatrixCell[] | null;
};

export type AnalyticsAnalysis = {
  meta: AnalyticsMeta;
  series_by_category: AnalysisSeriesByCategory | null;
  model_by_time: AnalysisModelByTime | null;
  latency: AnalysisLatency | null;
  cost_components: AnalysisCostComponents | null;
  key_model_matrix: AnalysisKeyModelMatrix | null;
};

export type RequestHealthBucket = {
  start: string;
  attempts: number;
  succeeded: number;
  failures: Record<string, number>;
};

export type RequestHealthForecast = {
  start: string;
  failure_rate: number;
  low: number;
  high: number;
  by_class: Record<string, number>;
};

export type RequestHealthSeries = {
  model: string | null;
  attempts: number;
  health_failed: number;
  buckets: RequestHealthBucket[] | null;
  forecast?: RequestHealthForecast[] | null;
  forecast_status?: 'ok' | 'insufficient_data';
};

export type RequestHealthResponse = {
  meta: AnalyticsMeta;
  start: string;
  end: string;
  grain: 'hour' | 'day';
  classes: string[];
  series: RequestHealthSeries[] | null;
};

export type AnalyticsOperation =
  | 'summary'
  | 'timeseries'
  | 'dimensions'
  | 'events'
  | 'leaderboard'
  | 'activity'
  | 'analysis'
  | 'model_cost_series'
  | 'model_leaderboard'
  | 'request_health';

export type AnalyticsFilters = {
  session_id?: string[];
  provider?: string[];
  model?: string[];
  credential_id?: string[];
  endpoint_class?: string[];
  auth_type?: string[];
  service_tier?: string[];
  success?: boolean;
  error_class?: string[];
  status_code?: number[];
  token_quality?: TokenQuality[];
  generated?: boolean;
  result?: 'success' | 'failure';
  outcome?: 'succeeded' | 'failed' | 'canceled';
  source?: string[];
};

export type AnalyticsNamedRange =
  | { preset: 'today' | 'yesterday' | 'this_week' | 'this_month'; time_zone: string }
  | { preset: 'last_n_hours' | 'last_n_days'; n: number; time_zone: string }
  | { preset: 'custom'; start: string; end: string; time_zone: string };

type AnalyticsQueryFields = {
  key_ids?: string[];
  filters?: AnalyticsFilters;
  cursor?: string;
  page_size?: number;
  bucket_width?: '1m' | '5m' | '15m' | '30m' | '1h' | '1d' | '1w';
  dimension?: string;
  sort_by?: 'tokens' | 'cost';
  window?: ActivityWindow;
  grain?: 'hour' | 'day';
  models?: number;
  forecast_hours?: number;
};

export type AnalyticsQuery = {
  schema_version: 1 | 2;
  operation: AnalyticsOperation;
  start?: string;
  end?: string;
  time_zone?: string;
  range?: AnalyticsNamedRange;
} & AnalyticsQueryFields;

export type AnalyticsV1Query = AnalyticsQuery & {
  schema_version: 1;
  start: string;
  end: string;
  time_zone: string;
  range?: never;
};

export type AnalyticsV2NamedRangeQuery = AnalyticsQuery & {
  schema_version: 2;
  range: AnalyticsNamedRange;
  start?: never;
  end?: never;
  time_zone?: never;
};

export type AnalyticsActivityQuery = AnalyticsQuery & {
  schema_version: 2;
  operation: 'activity';
  window: ActivityWindow;
};

export type AnalyticsAnalysisQuery = AnalyticsQuery & {
  schema_version: 2;
  operation: 'analysis';
};

export type AnalyticsKeyCatalogRange = AnalyticsRange & { page_size?: number };
export type AnalyticsHeaderHop =
  'client_to_cpa' | 'cpa_to_client' | 'cpa_to_provider' | 'provider_to_cpa';

export interface AnalyticsHeaderDetail {
  blocks: {
    attempt_index?: number;
    started_at: string;
    method: string;
    url: string;
    headers: Record<string, string[]>;
  }[];
}

export type AnalyticsEventDetailQuery = AnalyticsRange & {
  filters?: Omit<AnalyticsFilters, 'credential_id'>;
};

export type PricingRule = {
  rule_id: string;
  match: { provider?: string; model?: string; alias?: string };
  input_per_million_usd: string | null;
  output_per_million_usd: string | null;
  cache_read_multiplier?: string;
  cache_creation_multiplier?: string;
  source: string;
  updated_at: string | null;
};

/**
 * Analytics model alias: models matching `pattern` (an exact ID, or `*` globs) are recorded and
 * priced as `target`. Unrelated to routing aliases.
 */
export type AnalyticsModelAlias = {
  provider?: string;
  pattern: string;
  target: string;
};

export type PricingMissing = {
  provider: string;
  model: string;
  first_seen: string;
  requests: number;
  unpriced_tokens: number;
};

export type PricingCatalogProvider = {
  id: string;
  name: string;
};

export type PricingCatalogProvidersResponse = {
  providers: PricingCatalogProvider[] | null;
  catalog_updated_at: string | null;
};

export type PricingSnapshot = {
  currency_unit: string;
  rounding: string;
  kiro_usd_per_credit?: string;
  rules: PricingRule[];
  /** Absent on CPA versions without analytics model aliases. */
  model_aliases?: AnalyticsModelAlias[] | null;
  /** Effective rules returned for display. Newer CPA versions also expose the inputs separately. */
  overrides?: PricingRule[] | null;
  catalog?: PricingRule[] | null;
  catalog_source?: string | null;
  catalog_updated_at?: string | null;
  catalog_expires_at?: string | null;
  missing: PricingMissing[];
  sync_state: string;
  updated_at: string | null;
};
export type PricingSnapshotResponse = Omit<PricingSnapshot, 'rules' | 'missing'> & {
  rules: PricingRule[] | null;
  missing: PricingMissing[] | null;
};

export type PricingUpdateRequest = {
  currency_unit: string;
  rounding: string;
  kiro_usd_per_credit?: string;
  rules: PricingRule[];
  /** Omit to keep the stored aliases; an empty list removes them. */
  model_aliases?: AnalyticsModelAlias[];
};

export type ProviderQuota = {
  limit: number | null;
  used: number | null;
  remaining: number | null;
  resets_at: string | null;
  windows?: ProviderQuotaWindow[] | null;
};

export type ProviderQuotaWindow = {
  label: string;
  limit: number | null;
  used: number | null;
  remaining: number | null;
  percent: number | null;
  resets_at: string | null;
};

export type ProviderCredential = {
  credential_id: string;
  display_name?: string;
  provider: string;
  auth_type: string;
  status: string;
  requests: number;
  failed: number;
  last_error_class: string | null;
  last_error_at: string | null;
  quota: ProviderQuota | null;
  observed_at: string;
};

export type ProviderStatus = {
  provider: string;
  credentials: number;
  credential_rows?: ProviderCredential[];
  available_credentials: number;
  unavailable_credentials: number;
  last_observed_at?: string;
};

export type AnalyticsProvidersResponse = {
  providers: ProviderStatus[] | null;
  storage_scope: string;
  durable?: boolean;
};

export type QuotaStatus = {
  provider: string;
  credentials: number;
  quota_exceeded: number;
  next_reset_at: string | null;
  last_observed_at?: string;
  observation_scoped: boolean;
  credential_rows?: ProviderCredential[];
};

export type AnalyticsQuotasResponse = {
  quotas: QuotaStatus[] | null;
  shared_enforcement: boolean;
  /** True when the rows come from durable analytics storage. */
  durable?: boolean;
};

export type ViewerCreateResponse = {
  id: string;
  credential: string;
  allowed_views: string[];
  expires_at: string;
  label?: string;
};

export type ViewerMetadata = {
  id: string;
  key_id: string;
  allowed_views: string[];
  expires_at: string;
  label?: string;
  created_at: string;
};

export type AnalyticsErrorDetail = { field?: string; reason: string };

export type AnalyticsError = {
  code:
    | 'analytics_disabled'
    | 'analytics_unavailable'
    | 'analytics_maintenance'
    | 'analytics_invalid_query'
    | 'analytics_export_too_large'
    | 'analytics_throttled'
    | 'analytics_internal'
    | 'analytics_backup_invalid'
    | 'structured_api_keys_required';
  message: string;
  request_id?: string;
  details?: AnalyticsErrorDetail[];
  /** RFC3339 retention cutoff on retention-related query rejections. */
  retention_cutoff?: string;
};

/** One provider/model/rule-transition group a reprice would change (dry run) or changed. */
export type AnalyticsRepriceChange = {
  provider: string;
  model: string;
  /** Set when a model alias changes the event's model; `model` is the result. */
  before_model?: string;
  before_rule_id?: string;
  after_rule_id?: string;
  events: number;
  before_cost_usd: string;
  after_cost_usd: string;
  before_unpriced_tokens: number;
  after_unpriced_tokens: number;
};

export type AnalyticsJobResult = Record<string, unknown> & {
  effective_start?: string;
  retained_cutoff?: string;
  history_complete?: boolean;
};

export type AnalyticsJob = {
  job_id: string;
  kind: string;
  state: 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled';
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  progress_percent: number;
  phase?: string;
  checkpoint?: string;
  params?: Record<string, unknown>;
  result?: AnalyticsJobResult;
  error?: AnalyticsError;
  cancelable: boolean;
};

export type AnalyticsBackupRestoreRequest = { path: string; manifest: string };

export type AnalyticsImportRequest = {
  path: string;
  backup_path?: string;
  dry_run: boolean;
  resume: boolean;
  batch_id?: string;
  chunk_size?: number;
};

export type AnalyticsRepriceRequest =
  | { range: AnalyticsNamedRange; dry_run: boolean; resume?: boolean }
  | { start: string; end: string; time_zone: string; dry_run: boolean; resume?: boolean }
  | { all_history: true; time_zone: string; dry_run: boolean; resume?: boolean };

/** Retained rollup rows a reprocess merges (or would merge) under a model alias. Permanent. */
export type AnalyticsRollupModelChange = {
  provider: string;
  model: string;
  target: string;
  buckets: number;
  attempts: number;
};

/** Components use uncached input, cache read, cache write, output order. */
export type ModelCostSeriesTier = {
  provider: string;
  serviceTier: string;
  inputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  outputTokens: number;
  totalTokens: number;
  cost: number;
  rates: (number | null)[];
  costs: (number | null)[];
  creditCost: number;
  inputMultiplier: number | null;
  outputMultiplier: number | null;
};
export type ModelCostSeries = {
  meta: AnalyticsMeta;
  model: string;
  partial: boolean;
  buckets: { start: string; tiers: ModelCostSeriesTier[] }[];
};
export type ModelCostSeriesQuery = AnalyticsQuery & {
  schema_version: 2;
  operation: 'model_cost_series';
};
