/**
 * 可用模型获取
 */

import axios from 'axios';
import { apiClient } from './client';
import { normalizeModelList } from '@/utils/models';
import { normalizeApiBase } from '@/utils/connection';
import { REQUEST_TIMEOUT_MS } from '@/utils/constants';
import { apiCallApi, getApiCallErrorMessage } from './apiCall';
import { isRecord } from '@/utils/helpers';

export type ModelCatalogStatus = 'default' | 'custom' | 'disabled';
export type ModelRouteKind = 'direct' | 'alias' | 'fork' | 'prefix';
export type ModelInactiveReason =
  | ''
  | 'channel_excluded'
  | 'credential_excluded'
  | 'replaced_by_alias'
  | 'credential_disabled'
  | 'filtered';
/** What channels can differ in, so each of them can have an override of its own. */
export type CapabilityOverride = {
  'max-context-length'?: number;
  'max-completion-tokens'?: number;
  thinking?: Record<string, unknown>;
  'input-modalities'?: string[];
  'output-modalities'?: string[];
  'web-search'?: boolean;
};
export type ModelOverride = CapabilityOverride & {
  'display-name'?: string;
  description?: string;
  'codex-instructions'?: string;
  /** By channel; these win over the fields above. */
  channels?: Record<string, CapabilityOverride>;
};
export type InventoryMetadata = {
  display_name?: string;
  description?: string;
  max_context_length?: number;
  max_completion_tokens?: number;
  thinking?: Record<string, unknown>;
  input_modalities?: string[];
  output_modalities?: string[];
  web_search?: boolean;
  codex_instructions?: string;
  codex_instructions_source?: string;
};
export type OAuthModelAlias = {
  name: string;
  alias: string;
  fork?: boolean;
  'display-name'?: string;
  'force-mapping'?: boolean;
  openapi?: Record<string, unknown>;
  [key: string]: unknown;
};
export type OAuthModelSetting = {
  name: string;
  alias?: string;
  'max-context-length'?: number;
  openapi?: Record<string, unknown>;
  [key: string]: unknown;
};
export type InventoryChannelDefaults = {
  excluded_models: string[];
  model_aliases: OAuthModelAlias[];
  settings: OAuthModelSetting[];
};
export type InventoryCredentialModel = {
  upstream_id: string;
  public_id: string;
  route_kind: ModelRouteKind;
  active: boolean;
  inactive_reason: ModelInactiveReason;
  matched_rule?: string;
  force_mapping: boolean;
  display_name?: string;
  quota_exceeded?: boolean;
};
export type InventoryCredential = {
  id: string;
  auth_index: string;
  name?: string;
  display_name?: string;
  label?: string;
  provider: string;
  channel: string;
  auth_kind: 'oauth' | 'apikey' | string;
  disabled: boolean;
  status?: string;
  status_message?: string;
  prefix?: string;
  priority?: number;
  weight?: number;
  exclusion_policy: 'inherits_channel' | 'custom_override' | 'provider_config';
  excluded_rules: string[];
  custom_aliases: OAuthModelAlias[];
  models: InventoryCredentialModel[];
};
/** What credentials of one channel report for a model before overrides; channels can disagree. */
export type InventoryMetadataSource = {
  channel: string;
  upstream_id: string;
  credential_ids: string[];
  metadata: InventoryMetadata;
  /** What the channel uses without an override of its own. Missing from a CPA that has none. */
  inherited?: InventoryMetadata;
};
export type InventoryCatalogModel = {
  id: string;
  metadata_model_id?: string;
  status: 'advertised' | 'multi_provider' | 'alias' | 'unadvertised';
  backing_count: number;
  total_count: number;
  excluded_count: number;
  providers: string[];
  defaults?: InventoryMetadata;
  /** Missing from a CPA that predates it. */
  metadata_sources?: InventoryMetadataSource[];
  override: ModelOverride | null;
  effective?: InventoryMetadata;
  edited_fields: string[];
  matching_system_prompts: string[];
  matching_payload_rules: string[];
  matching_routing_rules: string[];
};
export type PayloadModelRule = {
  name: string;
  protocol?: string;
  'from-protocol'?: string;
  headers?: Record<string, string>;
  match?: Array<Record<string, unknown>>;
  'not-match'?: Array<Record<string, unknown>>;
  exist?: string[];
  'not-exist'?: string[];
  [key: string]: unknown;
};
export type InventorySystemPrompt = {
  id?: string;
  name: string;
  enabled?: boolean;
  models: PayloadModelRule[];
  mode: 'prepend' | 'append' | 'replace' | 'default';
  content: string;
};
export type ModelsInventory = {
  observed_at: string;
  catalogs: Record<
    'catalog' | 'codex_catalog' | 'codex_prompt' | 'devin_catalog',
    { source: string; status: ModelCatalogStatus }
  >;
  channel_defaults: Record<string, InventoryChannelDefaults>;
  credentials: InventoryCredential[];
  catalog_models: InventoryCatalogModel[];
  system_prompts: InventorySystemPrompt[];
};

const DEFAULT_CLAUDE_BASE_URL = 'https://api.anthropic.com';
const DEFAULT_GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com';
const DEFAULT_ANTHROPIC_VERSION = '2023-06-01';
const CLAUDE_MODELS_IN_FLIGHT = new Map<string, Promise<ReturnType<typeof normalizeModelList>>>();
const GEMINI_MODELS_IN_FLIGHT = new Map<string, Promise<ReturnType<typeof normalizeModelList>>>();

const buildRequestSignature = (
  url: string,
  headers: Record<string, string>,
  authIndex?: string,
  proxyUrl?: string
) => {
  const headerSignature = Object.entries(headers)
    .sort(([a], [b]) => a.toLowerCase().localeCompare(b.toLowerCase()))
    .map(([key, value]) => `${key}:${value}`)
    .join('|');
  return JSON.stringify([
    apiClient.getConnectionRevision(),
    url,
    headerSignature,
    authIndex,
    proxyUrl,
  ]);
};

const buildModelsEndpoint = (baseUrl: string): string => {
  const normalized = normalizeApiBase(baseUrl);
  if (!normalized) return '';
  const trimmed = normalized.replace(/\/+$/g, '');
  if (/\/models$/i.test(trimmed)) return trimmed;
  return `${trimmed}/models`;
};

const buildV1ModelsEndpoint = (baseUrl: string): string => {
  const normalized = normalizeApiBase(baseUrl);
  if (!normalized) return '';
  const trimmed = normalized.replace(/\/+$/g, '');
  if (/\/v1\/models$/i.test(trimmed)) return trimmed;
  if (/\/v1$/i.test(trimmed)) return `${trimmed}/models`;
  return `${trimmed}/v1/models`;
};

const buildClaudeModelsEndpoint = (baseUrl: string): string => {
  const normalized = normalizeApiBase(baseUrl);
  const fallback = normalized || DEFAULT_CLAUDE_BASE_URL;
  let trimmed = fallback.replace(/\/+$/g, '');
  trimmed = trimmed.replace(/\/v1\/models$/i, '');
  trimmed = trimmed.replace(/\/v1(?:\/.*)?$/i, '');
  return `${trimmed}/v1/models`;
};

const buildGeminiModelsEndpoint = (baseUrl: string): string => {
  const normalized = normalizeApiBase(baseUrl);
  const fallback = normalized || DEFAULT_GEMINI_BASE_URL;
  let trimmed = fallback.replace(/\/+$/g, '');
  trimmed = trimmed.replace(/\/v1beta\/models$/i, '');
  trimmed = trimmed.replace(/\/v1beta(?:\/.*)?$/i, '');
  return `${trimmed}/v1beta/models`;
};

const stripGeminiModelResourceName = (value: string): string => {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';
  return trimmed.replace(/^\/?models\//i, '');
};

const hasHeader = (headers: Record<string, string>, name: string) => {
  const target = name.toLowerCase();
  return Object.keys(headers).some((key) => key.toLowerCase() === target);
};

const resolveBearerTokenFromAuthorization = (headers: Record<string, string>): string => {
  const entry = Object.entries(headers).find(([key]) => key.toLowerCase() === 'authorization');
  if (!entry) return '';
  const value = String(entry[1] ?? '').trim();
  if (!value) return '';
  const match = value.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || '';
};

const isNotFoundError = (error: unknown): boolean => {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { status?: number; response?: { status?: number } };
  return candidate.status === 404 || candidate.response?.status === 404;
};

const getConfigMapOrEmpty = async (
  client: typeof apiClient,
  path: string
): Promise<Record<string, unknown>> => {
  try {
    const data = await client.get<unknown>(path);
    return isRecord(data) ? { ...data } : {};
  } catch (error) {
    if (isNotFoundError(error)) return {};
    throw error;
  }
};

const deleteIgnoreNotFound = async (client: typeof apiClient, path: string): Promise<void> => {
  try {
    await client.delete(path);
  } catch (error) {
    if (isNotFoundError(error)) return;
    throw error;
  }
};

const updateOAuthChannelMap = async (
  client: typeof apiClient,
  channel: string,
  updates: Partial<{
    'excluded-models': string[];
    'model-alias': OAuthModelAlias[];
    settings: OAuthModelSetting[];
  }>
): Promise<void> => {
  const oauth = await getConfigMapOrEmpty(client, '/config/oauth');
  for (const [sectionKey, nextValue] of Object.entries(updates)) {
    if (nextValue === undefined) continue;
    const currentSection = isRecord(oauth[sectionKey])
      ? { ...(oauth[sectionKey] as Record<string, unknown>) }
      : {};
    if (nextValue.length === 0) {
      delete currentSection[channel];
    } else {
      currentSection[channel] = nextValue;
    }
    if (Object.keys(currentSection).length === 0) {
      delete oauth[sectionKey];
    } else {
      oauth[sectionKey] = currentSection;
    }
  }
  if (Object.keys(oauth).length === 0) {
    await deleteIgnoreNotFound(client, '/config/oauth');
    return;
  }
  await client.put('/config/oauth', oauth);
};

export const modelsApi = {
  async getInventory(isCurrent?: () => boolean): Promise<ModelsInventory> {
    const client = isCurrent ? apiClient.captureConnection(isCurrent) : apiClient;
    return client.get<ModelsInventory>('/models/inventory');
  },

  /**
   * Replaces the override of one model. It starts from the configuration, because the inventory
   * also shows the override of an upstream model on its aliases.
   */
  async saveOverride(modelId: string, override: ModelOverride | null): Promise<void> {
    const client = apiClient.captureConnection();
    const overrides = await getConfigMapOrEmpty(client, '/config/models/overrides');
    if (override) overrides[modelId] = override;
    else delete overrides[modelId];
    if (Object.keys(overrides).length === 0) {
      await deleteIgnoreNotFound(client, '/config/models/overrides');
      return;
    }
    await client.put('/config/models/overrides', overrides);
  },

  async saveSystemPrompts(rules: InventorySystemPrompt[]): Promise<void> {
    const client = apiClient.captureConnection();
    if (rules.length === 0) {
      await deleteIgnoreNotFound(client, '/config/requests/payload/system-prompts');
      return;
    }
    await client.put('/config/requests/payload/system-prompts', rules);
  },

  async saveCatalogSources(
    values: Partial<Record<'catalog' | 'codex-catalog' | 'codex-prompt' | 'devin-catalog', string>>
  ): Promise<void> {
    const client = apiClient.captureConnection();
    const models = await getConfigMapOrEmpty(client, '/config/models');
    for (const field of ['catalog', 'codex-catalog', 'codex-prompt', 'devin-catalog'] as const) {
      if (!(field in values)) continue;
      const trimmed = (values[field] ?? '').trim();
      if (trimmed) models[field] = trimmed;
      else delete models[field];
    }
    if (Object.keys(models).length === 0) {
      await deleteIgnoreNotFound(client, '/config/models');
      return;
    }
    await client.put('/config/models', models);
  },

  async saveCatalogSource(
    field: 'catalog' | 'codex-catalog' | 'codex-prompt' | 'devin-catalog',
    source: string
  ) {
    await this.saveCatalogSources({ [field]: source });
  },

  async saveChannelExcludedModels(channel: string, excludedModels: string[]): Promise<void> {
    const client = apiClient.captureConnection();
    await updateOAuthChannelMap(client, channel, { 'excluded-models': excludedModels });
  },

  async saveChannelModelAliases(channel: string, aliases: OAuthModelAlias[]): Promise<void> {
    const client = apiClient.captureConnection();
    await updateOAuthChannelMap(client, channel, { 'model-alias': aliases });
  },

  async saveChannelSettings(
    channel: string,
    settings: InventoryChannelDefaults['settings']
  ): Promise<void> {
    const client = apiClient.captureConnection();
    await updateOAuthChannelMap(client, channel, { settings });
  },

  async saveChannelDefaults(channel: string, defaults: InventoryChannelDefaults): Promise<void> {
    const client = apiClient.captureConnection();
    await updateOAuthChannelMap(client, channel, {
      'excluded-models': defaults.excluded_models,
      'model-alias': defaults.model_aliases,
      settings: defaults.settings,
    });
  },

  async saveCredentialExclusions(name: string, excludedModels: string[] | null): Promise<void> {
    const client = apiClient.captureConnection();
    await client.patch('/credentials/fields', { name, excluded_models: excludedModels });
  },

  async saveCredentialAliases(name: string, aliases: OAuthModelAlias[] | null): Promise<void> {
    const client = apiClient.captureConnection();
    await client.patch('/credentials/fields', { name, model_aliases: aliases });
  },
  /** Refresh the global backend catalogs, not auth-file credentials. */
  async refreshCatalog(isCurrent?: () => boolean): Promise<{ changedProviders: string[] }> {
    const client = isCurrent ? apiClient.captureConnection(isCurrent) : apiClient;
    const response = await client.post<{ changed_providers: string[] | null }>('/models/refresh');
    return { changedProviders: response.changed_providers ?? [] };
  },

  /**
   * Fetch available models from /v1/models endpoint (for system info page)
   */
  async fetchModels(baseUrl: string, apiKey?: string, headers: Record<string, string> = {}) {
    const endpoint = buildV1ModelsEndpoint(baseUrl);
    if (!endpoint) {
      throw new Error('Invalid base url');
    }

    const resolvedHeaders = { ...headers };
    if (apiKey && !hasHeader(resolvedHeaders, 'authorization')) {
      resolvedHeaders.Authorization = `Bearer ${apiKey}`;
    }

    const response = await axios.get(endpoint, {
      timeout: REQUEST_TIMEOUT_MS,
      headers: Object.keys(resolvedHeaders).length ? resolvedHeaders : undefined,
    });
    const payload = response.data?.data ?? response.data?.models ?? response.data;
    if (!Array.isArray(payload)) {
      throw new TypeError('Expected a model list from /v1/models');
    }
    return normalizeModelList(payload, { dedupe: true });
  },

  /**
   * Fetch models from /v1/models endpoint via api-call.
   * Useful when the configured baseUrl is the upstream host root (e.g. https://api.example.com).
   */
  async fetchV1ModelsViaApiCall(
    baseUrl: string,
    apiKey?: string,
    headers: Record<string, string> = {},
    authIndex?: string,
    proxyUrl?: string
  ) {
    const endpoint = buildV1ModelsEndpoint(baseUrl);
    if (!endpoint) {
      throw new Error('Invalid base url');
    }

    const trimmedAuthIndex = authIndex?.trim() || undefined;
    const resolvedHeaders = { ...headers };
    if (apiKey && !hasHeader(resolvedHeaders, 'authorization')) {
      resolvedHeaders.Authorization = `Bearer ${apiKey}`;
    } else if (trimmedAuthIndex && !hasHeader(resolvedHeaders, 'authorization')) {
      resolvedHeaders.Authorization = 'Bearer $TOKEN$';
    }

    const result = await apiCallApi.request({
      authIndex: trimmedAuthIndex,
      proxy_url: proxyUrl?.trim() || undefined,
      method: 'GET',
      url: endpoint,
      header: Object.keys(resolvedHeaders).length ? resolvedHeaders : undefined,
    });

    if (result.statusCode < 200 || result.statusCode >= 300) {
      throw new Error(getApiCallErrorMessage(result));
    }

    const payload = result.body ?? result.bodyText;
    return normalizeModelList(payload, { dedupe: true });
  },

  /**
   * Fetch models from /models endpoint via api-call (for OpenAI provider discovery)
   */
  async fetchModelsViaApiCall(
    baseUrl: string,
    apiKey?: string,
    headers: Record<string, string> = {},
    authIndex?: string,
    proxyUrl?: string
  ) {
    const endpoint = buildModelsEndpoint(baseUrl);
    if (!endpoint) {
      throw new Error('Invalid base url');
    }

    const trimmedAuthIndex = authIndex?.trim() || undefined;
    const resolvedHeaders = { ...headers };
    if (apiKey && !hasHeader(resolvedHeaders, 'authorization')) {
      resolvedHeaders.Authorization = `Bearer ${apiKey}`;
    } else if (trimmedAuthIndex && !hasHeader(resolvedHeaders, 'authorization')) {
      resolvedHeaders.Authorization = 'Bearer $TOKEN$';
    }

    const result = await apiCallApi.request({
      authIndex: trimmedAuthIndex,
      proxy_url: proxyUrl?.trim() || undefined,
      method: 'GET',
      url: endpoint,
      header: Object.keys(resolvedHeaders).length ? resolvedHeaders : undefined,
    });

    if (result.statusCode < 200 || result.statusCode >= 300) {
      throw new Error(getApiCallErrorMessage(result));
    }

    const payload = result.body ?? result.bodyText;
    return normalizeModelList(payload, { dedupe: true });
  },

  /**
   * Fetch Claude models from /v1/models via api-call.
   * Anthropic requires `x-api-key` and `anthropic-version` headers.
   */
  async fetchClaudeModelsViaApiCall(
    baseUrl: string,
    apiKey?: string,
    headers: Record<string, string> = {},
    authIndex?: string,
    proxyUrl?: string
  ) {
    const endpoint = buildClaudeModelsEndpoint(baseUrl);
    if (!endpoint) {
      throw new Error('Invalid base url');
    }

    const trimmedAuthIndex = authIndex?.trim() || undefined;
    const resolvedHeaders = { ...headers };
    let resolvedApiKey = String(apiKey ?? '').trim();
    if (!resolvedApiKey && !hasHeader(resolvedHeaders, 'x-api-key')) {
      resolvedApiKey = resolveBearerTokenFromAuthorization(resolvedHeaders);
    }

    if (resolvedApiKey && !hasHeader(resolvedHeaders, 'x-api-key')) {
      resolvedHeaders['x-api-key'] = resolvedApiKey;
    } else if (trimmedAuthIndex && !hasHeader(resolvedHeaders, 'x-api-key')) {
      resolvedHeaders['x-api-key'] = '$TOKEN$';
    }
    if (!hasHeader(resolvedHeaders, 'anthropic-version')) {
      resolvedHeaders['anthropic-version'] = DEFAULT_ANTHROPIC_VERSION;
    }

    const signature = buildRequestSignature(
      endpoint,
      resolvedHeaders,
      trimmedAuthIndex,
      proxyUrl?.trim() || undefined
    );
    const existing = CLAUDE_MODELS_IN_FLIGHT.get(signature);
    if (existing) return existing;

    const request = (async () => {
      const result = await apiCallApi.request({
        authIndex: trimmedAuthIndex,
        proxy_url: proxyUrl?.trim() || undefined,
        method: 'GET',
        url: endpoint,
        header: Object.keys(resolvedHeaders).length ? resolvedHeaders : undefined,
      });

      if (result.statusCode < 200 || result.statusCode >= 300) {
        throw new Error(getApiCallErrorMessage(result));
      }

      const payload = result.body ?? result.bodyText;
      return normalizeModelList(payload, { dedupe: true });
    })();

    CLAUDE_MODELS_IN_FLIGHT.set(signature, request);
    try {
      return await request;
    } finally {
      CLAUDE_MODELS_IN_FLIGHT.delete(signature);
    }
  },

  /**
   * Fetch Gemini models from /v1beta/models via api-call.
   * Gemini API accepts API key via query param or `x-goog-api-key` header.
   */
  async fetchGeminiModelsViaApiCall(
    baseUrl: string,
    apiKey?: string,
    headers: Record<string, string> = {},
    authIndex?: string,
    proxyUrl?: string
  ) {
    const endpoint = buildGeminiModelsEndpoint(baseUrl);
    if (!endpoint) {
      throw new Error('Invalid base url');
    }

    const trimmedAuthIndex = authIndex?.trim() || undefined;
    const resolvedHeaders = { ...headers };
    const resolvedApiKey = String(apiKey ?? '').trim();
    if (resolvedApiKey && !hasHeader(resolvedHeaders, 'x-goog-api-key')) {
      resolvedHeaders['x-goog-api-key'] = resolvedApiKey;
    } else if (trimmedAuthIndex && !hasHeader(resolvedHeaders, 'x-goog-api-key')) {
      resolvedHeaders['x-goog-api-key'] = '$TOKEN$';
    }

    const signature = buildRequestSignature(
      endpoint,
      resolvedHeaders,
      trimmedAuthIndex,
      proxyUrl?.trim() || undefined
    );
    const revision = apiClient.getConnectionRevision();
    const existing = GEMINI_MODELS_IN_FLIGHT.get(signature);
    if (existing) return existing;

    const request = (async () => {
      const seen = new Set<string>();
      const collected: ReturnType<typeof normalizeModelList> = [];
      let pageToken = '';

      for (let page = 0; page < 20; page += 1) {
        const url = new URL(endpoint);
        if (pageToken) {
          url.searchParams.set('pageToken', pageToken);
        }

        const result = await apiCallApi.request({
          authIndex: trimmedAuthIndex,
          proxy_url: proxyUrl?.trim() || undefined,
          method: 'GET',
          url: url.toString(),
          header: Object.keys(resolvedHeaders).length ? resolvedHeaders : undefined,
        });
        if (revision !== apiClient.getConnectionRevision()) {
          throw new DOMException('The management connection changed.', 'AbortError');
        }

        if (result.statusCode < 200 || result.statusCode >= 300) {
          throw new Error(getApiCallErrorMessage(result));
        }

        const payload = result.body ?? result.bodyText;
        const normalized = normalizeModelList(payload, { dedupe: false });
        normalized.forEach((model) => {
          const name = stripGeminiModelResourceName(model.name);
          const key = (name || '').toLowerCase();
          if (!key || seen.has(key)) return;
          seen.add(key);
          const resolved = { ...model, name };
          if (resolved.alias && resolved.alias.trim() === name) {
            resolved.alias = undefined;
          }
          if (resolved.displayName?.trim() === name) {
            resolved.displayName = undefined;
          }
          collected.push(resolved);
        });

        const nextToken =
          isRecord(payload) && typeof payload.nextPageToken === 'string'
            ? payload.nextPageToken
            : '';
        if (!nextToken) {
          break;
        }
        pageToken = nextToken;
      }

      return collected;
    })();

    GEMINI_MODELS_IN_FLIGHT.set(signature, request);
    try {
      return await request;
    } finally {
      GEMINI_MODELS_IN_FLIGHT.delete(signature);
    }
  },
};
