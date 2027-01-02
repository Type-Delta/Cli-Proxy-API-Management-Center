export type ProviderPolicyField = 'disable-cooling' | 'request-retry' | 'request-scoped-errors';

export interface RequestScopedErrorRule {
  status?: number;
  match?: string[];
  matchRegex?: string[];
  action?: 'stop' | 'stop-and-cooldown' | 'continue' | 'continue-and-cooldown';
}

export interface ConnectionPool {
  enabled?: boolean;
  idleConnTimeout?: string;
  maxIdleConnsPerHost?: number;
}

export interface NativeKeyOptions {
  connectionPool?: ConnectionPool;
  nativeToolSearch?: boolean;
  interactions?: boolean;
  openapi?: boolean;
  openapiLocation?: string;
}

export interface ProviderBehaviorOptions {
  alphaSearch?: boolean;
  disableCodexCloaking?: boolean;
  rebuildMidSystemMessage?: boolean;
  supportPromptCacheKey?: boolean;
  instructionRoleWrapper?: boolean;
}

export interface ProviderRuntimePolicy {
  requestRetry?: number;
  requestScopedErrors?: RequestScopedErrorRule[];
  /** Explicit form intent: remove the local override, preserving an untouched null. */
  inheritFields?: ProviderPolicyField[];
}

/** Persisted v8 identity. Never derive a group from its endpoint or credential. */
export interface ProviderSource {
  groups?: unknown[];
  groupIndex: number;
  keyIndex?: number;
  group: Record<string, unknown>;
}

/**
 * AI provider types.
 * Based on the original src/modules/ai-providers.js.
 */

export interface ModelAlias {
  /** Persisted model position; null marks a new form row. Never sent to the backend. */
  sourceIndex?: number | null;
  name: string;
  alias?: string;
  priority?: number;
  image?: boolean;
  displayName?: string;
  maxContextLength?: number;
  openapi?: boolean;
  forceMapping?: boolean;
  isCompat?: boolean;
  supportConfigurationUpdate?: boolean;
  inputModalities?: string[];
  outputModalities?: string[];
  useMaxCompletionTokens?: boolean;
  thinking?: Record<string, unknown>;
}

export interface LoadLimitConfig {
  /** Zero is an explicit unlimited override. */
  maxConcurrent?: number;
  /** Requests per minute cap; zero is an explicit unlimited override. */
  maxRpm?: number;
}

export interface QuotaReserveConfig {
  quotaReserves?: Record<string, number>;
  quotaReserveBypassKeys?: string[];
}

export interface ApiKeyEntry {
  sourceIndex?: number;
  apiKey: string;
  proxyUrl?: string;
  weight?: number;
  authIndex?: string;
  label?: string;
}

export interface CloakConfig {
  mode?: string;
  strictMode?: boolean;
  sensitiveWords?: string[];
  sensitiveWordsReplace?: Record<string, string>;
  sensitivePatternsReplace?: { pattern: string; replacement: string }[];
  cacheUserId?: boolean;
}

export interface GeminiKeyConfig
  extends
    ProviderRuntimePolicy,
    Pick<NativeKeyOptions, 'connectionPool'>,
    QuotaReserveConfig,
    LoadLimitConfig {
  source?: ProviderSource;
  apiKey: string;
  label?: string;
  priority?: number;
  weight?: number;
  prefix?: string;
  baseUrl?: string;
  proxyUrl?: string;
  models?: ModelAlias[];
  headers?: Record<string, string>;
  excludedModels?: string[];
  disableCooling?: boolean;
  authIndex?: string;
  pricingCatalog?: string;
  usageProbe?: '' | 'zai' | 'opencode-go';
  loadLimit?: LoadLimitConfig | null;
}

export interface ProviderKeyConfig
  extends
    ProviderRuntimePolicy,
    NativeKeyOptions,
    ProviderBehaviorOptions,
    QuotaReserveConfig,
    LoadLimitConfig {
  source?: ProviderSource;
  apiKey: string;
  label?: string;
  priority?: number;
  weight?: number;
  prefix?: string;
  baseUrl?: string;
  websockets?: boolean;
  proxyUrl?: string;
  headers?: Record<string, string>;
  models?: ModelAlias[];
  excludedModels?: string[];
  disableCooling?: boolean;
  cloak?: CloakConfig;
  fingerprintProfile?: string;
  authIndex?: string;
  pricingCatalog?: string;
  usageProbe?: '' | 'zai' | 'opencode-go';
  loadLimit?: LoadLimitConfig | null;
}

export interface OpenAIProviderConfig
  extends ProviderRuntimePolicy, ProviderBehaviorOptions, QuotaReserveConfig, LoadLimitConfig {
  source?: ProviderSource;
  name: string;
  prefix?: string;
  baseUrl: string;
  apiKeyEntries: ApiKeyEntry[];
  pricingCatalog?: string;
  usageProbe?: '' | 'zai' | 'opencode-go';
  loadLimit?: LoadLimitConfig | null;
  disabled?: boolean;
  headers?: Record<string, string>;
  models?: ModelAlias[];
  priority?: number;
  disableCooling?: boolean;
  authIndex?: string;
  /** Original index in the backend openai-compatibility array. */
  sourceIndex?: number;
  [key: string]: unknown;
}
