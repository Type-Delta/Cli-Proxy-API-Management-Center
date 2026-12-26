import { useCallback, useEffect, useMemo, useState } from 'react';
import { authFilesApi } from '@/services/api';
import { useAuthStore, useConfigStore, useModelsStore, useOverviewStore } from '@/stores';
import { useRuntime } from '@/stores/sessionRuntime';
import { isReadOnlyScope } from '@/router/sessionAccess';
import type { ManagementOverview } from '@/services/api/overview';
import { useApiKeysForModels } from '@/hooks/useApiKeysForModels';
import {
  useProviderRecentRequests,
  type ProviderRecentRequests,
} from '@/components/providers/hooks/useProviderRecentRequests';
import { normalizeRecentRequestUsageEntry } from '@/utils/recentRequests';
import { healthSuccessPercent } from '@/features/analytics/healthRate';
import { mergeTrafficSamples, type TrafficSample } from '../trafficBuckets';
import type { Config } from '@/types';
import type { AuthFileItem } from '@/types/authFile';
import {
  TRAFFIC_BUCKET_MINUTES,
  type CredentialHealth,
  type DashboardCounts,
  type ProviderTraffic,
  type TrafficWindow,
} from '../types';

const EMPTY_TRAFFIC: TrafficWindow = {
  buckets: [],
  totalSuccess: 0,
  totalFailure: 0,
  total: 0,
  successRate: null,
  peakTotal: 0,
  peakIndex: -1,
  windowMinutes: 0,
};

/** `api-key-usage` keys look like `<baseUrl>|<apiKey>`; return the part after the first pipe. */
const apiKeyFromCompositeKey = (compositeKey: string): string => {
  const separatorIndex = compositeKey.indexOf('|');
  return separatorIndex < 0 ? '' : compositeKey.slice(separatorIndex + 1).trim();
};

const providerIdOfAuthFile = (file: AuthFileItem): string => {
  const candidate = String(file.type ?? file.provider ?? '')
    .trim()
    .toLowerCase();
  return candidate && candidate !== 'empty' ? candidate : 'unknown';
};

const buildTrafficWindow = (bucketGroups: TrafficSample[]): TrafficWindow => {
  const buckets = mergeTrafficSamples(bucketGroups);
  if (buckets.length === 0) {
    return EMPTY_TRAFFIC;
  }

  let totalSuccess = 0;
  let totalFailure = 0;
  let totalHealthFailure = 0;
  let peakTotal = 0;
  let peakIndex = -1;

  buckets.forEach((bucket, index) => {
    const bucketTotal = bucket.success + bucket.failed;
    totalSuccess += bucket.success;
    totalFailure += bucket.failed;
    totalHealthFailure += bucket.health_failed ?? bucket.failed;
    if (bucketTotal > peakTotal) {
      peakTotal = bucketTotal;
      peakIndex = index;
    }
  });

  const total = totalSuccess + totalFailure;

  return {
    buckets,
    totalSuccess,
    totalFailure,
    healthFailed: totalHealthFailure,
    total,
    successRate: healthSuccessPercent(totalSuccess, totalFailure, totalHealthFailure),
    peakTotal,
    peakIndex,
    windowMinutes: buckets.length * TRAFFIC_BUCKET_MINUTES,
  };
};

interface ProviderAccumulator {
  credentials: number;
  success: number;
  failure: number;
  healthFailure: number;
  bucketGroups: TrafficSample[];
}

const createAccumulator = (): ProviderAccumulator => ({
  credentials: 0,
  success: 0,
  failure: 0,
  healthFailure: 0,
  bucketGroups: [],
});

/** Read-only counts come from the overview; the model list needs a client key, so it is unknown. */
export const readOnlyDashboardCounts = (
  overview: ManagementOverview | null,
  authFiles: AuthFileItem[] | null
): DashboardCounts => ({
  managementKeys: overview ? overview.counts.apiKeys : null,
  providerKeys: overview ? overview.counts.providerKeys : null,
  credentials: authFiles ? authFiles.length : null,
  models: null,
});

export const getProviderKeyCounts = (config: Config) => ({
  gemini: config.geminiApiKeys?.length ?? 0,
  interactions: config.interactionsApiKeys?.length ?? 0,
  codex: config.codexApiKeys?.length ?? 0,
  meta: config.metaApiKeys?.length ?? 0,
  xai: config.xaiApiKeys?.length ?? 0,
  claude: config.claudeApiKeys?.length ?? 0,
  vertex: config.vertexApiKeys?.length ?? 0,
  openai:
    config.openaiCompatibility?.reduce((sum, provider) => sum + provider.apiKeyEntries.length, 0) ??
    0,
});

/**
 * Merges api-key-usage (inline API-key credentials) and credential-list traffic per provider.
 * Both sources report API-key credentials, so those are counted from api-key-usage only.
 */
export function aggregateDashboardTraffic(
  usageByProvider: ProviderRecentRequests,
  authFiles: AuthFileItem[] | null,
  readOnly: boolean,
  usageSampledAt = 0,
  authSampledAt = 0
): { traffic: TrafficWindow; providers: ProviderTraffic[] } {
  const accumulators = new Map<string, ProviderAccumulator>();
  const allBucketGroups: TrafficSample[] = [];
  const apiKeysFromUsage = new Set<string>();

  const accumulatorFor = (providerId: string): ProviderAccumulator => {
    const existing = accumulators.get(providerId);
    if (existing) return existing;
    const created = createAccumulator();
    accumulators.set(providerId, created);
    return created;
  };

  usageByProvider.forEach((entriesByKey, providerId) => {
    const accumulator = accumulatorFor(providerId);
    entriesByKey.forEach((entry, compositeKey) => {
      // Read-only identities are opaque numbered keys, not `<baseUrl>|<apiKey>` composites.
      const apiKey = readOnly ? '' : apiKeyFromCompositeKey(compositeKey);
      if (apiKey) {
        apiKeysFromUsage.add(apiKey);
      }
      accumulator.credentials += 1;
      accumulator.success += entry.success;
      accumulator.failure += entry.failed;
      accumulator.healthFailure +=
        entry.healthFailed ??
        entry.recentRequests.reduce(
          (sum, bucket) => sum + (bucket.health_failed ?? bucket.failed),
          0
        );
      if (entry.recentRequests.length > 0) {
        const sample = { buckets: entry.recentRequests, sampledAt: usageSampledAt };
        accumulator.bucketGroups.push(sample);
        allBucketGroups.push(sample);
      }
    });
  });

  (authFiles ?? []).forEach((file) => {
    const accountType = String(file.account_type ?? '')
      .trim()
      .toLowerCase();
    const account = String(file.account ?? '').trim();
    // Skip credentials already counted by api-key-usage, which reports every API-key credential.
    // Read-only listings omit `account` for API keys, so they cannot be matched individually.
    if (accountType === 'api_key' && (readOnly || (account && apiKeysFromUsage.has(account)))) {
      return;
    }

    const accumulator = accumulatorFor(providerIdOfAuthFile(file));
    const entry = normalizeRecentRequestUsageEntry(file);
    accumulator.credentials += 1;
    accumulator.success += entry.success;
    accumulator.failure += entry.failed;
    accumulator.healthFailure +=
      entry.healthFailed ??
      entry.recentRequests.reduce(
        (sum, bucket) => sum + (bucket.health_failed ?? bucket.failed),
        0
      );
    if (entry.recentRequests.length > 0) {
      const sample = { buckets: entry.recentRequests, sampledAt: authSampledAt };
      accumulator.bucketGroups.push(sample);
      allBucketGroups.push(sample);
    }
  });

  const providerRows: ProviderTraffic[] = Array.from(accumulators.entries())
    .map(([id, accumulator]) => {
      const total = accumulator.success + accumulator.failure;
      return {
        id,
        credentials: accumulator.credentials,
        success: accumulator.success,
        failure: accumulator.failure,
        healthFailed: accumulator.healthFailure,
        total,
        successRate: healthSuccessPercent(
          accumulator.success,
          accumulator.failure,
          accumulator.healthFailure
        ),
        buckets: mergeTrafficSamples(accumulator.bucketGroups),
      };
    })
    .sort((a, b) => b.total - a.total || b.credentials - a.credentials || a.id.localeCompare(b.id));

  return {
    traffic: buildTrafficWindow(allBucketGroups),
    providers: providerRows,
  };
}

/**
 * Collects everything the dashboard needs.
 *
 * Traffic has two independent sources: `api-key-usage` for inline API keys and
 * `auth-files` for file or runtime credentials. Their account fields can overlap for
 * plugin credentials, so the aggregation deduplicates by `account_type` and `account`.
 */
export function useDashboardOverview() {
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const apiBase = useAuthStore((state) => state.apiBase);
  const readOnly = isReadOnlyScope(useAuthStore((state) => state.scope));
  const config = useConfigStore((state) => state.config);
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const overview = useOverviewStore((state) => state.overview);
  const fetchOverview = useOverviewStore((state) => state.fetchOverview);
  const runtime = useRuntime();
  // Read-only sessions read the secret-free overview instead of the full config.
  const fetchSettings = readOnly ? fetchOverview : fetchConfig;

  const models = useModelsStore((state) => state.models);
  const modelsLoading = useModelsStore((state) => state.loading);
  const modelsError = useModelsStore((state) => state.error);
  const fetchModelsFromStore = useModelsStore((state) => state.fetchModels);

  const connected = connectionStatus === 'connected';
  const resolveApiKeysForModels = useApiKeysForModels();

  const {
    usageByProvider,
    sampledAt: usageSampledAt,
    refreshRecentRequests,
  } = useProviderRecentRequests({
    enabled: connected,
  });

  const [authSample, setAuthSample] = useState<{ files: AuthFileItem[]; sampledAt: number } | null>(
    null
  );
  const authFiles = authSample?.files ?? null;

  const loadAuthFiles = useCallback(async () => {
    if (!connected) return;
    try {
      const response = await authFilesApi.list();
      setAuthSample({ files: response.files, sampledAt: Date.now() });
    } catch {
      setAuthSample(null);
    }
  }, [connected]);

  // `/models` needs a client API key, which read-only sessions cannot read.
  const loadModels = useCallback(async () => {
    if (!connected || !apiBase || readOnly) return;
    try {
      await fetchModelsFromStore(apiBase, async () => (await resolveApiKeysForModels())[0]);
    } catch {
      // A failed model list should not block the rest of the dashboard.
    }
  }, [connected, apiBase, readOnly, resolveApiKeysForModels, fetchModelsFromStore]);

  useEffect(() => {
    if (!connected) return;
    void fetchSettings().catch(() => undefined);
    void loadAuthFiles();
    void loadModels();
  }, [connected, fetchSettings, loadAuthFiles, loadModels]);

  const refresh = useCallback(async () => {
    if (!connected) return;
    await Promise.allSettled([
      fetchSettings(true),
      loadAuthFiles(),
      loadModels(),
      refreshRecentRequests(),
    ]);
  }, [connected, fetchSettings, loadAuthFiles, loadModels, refreshRecentRequests]);

  const providerKeyCounts = useMemo(
    () =>
      readOnly ? (overview?.providerKeyCounts ?? null) : config && getProviderKeyCounts(config),
    [readOnly, overview, config]
  );

  const { traffic, providers } = useMemo(
    () =>
      aggregateDashboardTraffic(
        usageByProvider,
        authFiles,
        readOnly,
        usageSampledAt,
        authSample?.sampledAt ?? 0
      ),
    [usageByProvider, authFiles, readOnly, usageSampledAt, authSample?.sampledAt]
  );

  const credentials = useMemo<CredentialHealth | null>(() => {
    if (!authFiles) return null;

    let disabled = 0;
    let unavailable = 0;
    const countsByType = new Map<string, number>();

    authFiles.forEach((file) => {
      if (file.disabled) {
        disabled += 1;
      } else if (file.unavailable) {
        unavailable += 1;
      }
      const type = providerIdOfAuthFile(file);
      countsByType.set(type, (countsByType.get(type) ?? 0) + 1);
    });

    return {
      total: authFiles.length,
      active: authFiles.length - disabled - unavailable,
      disabled,
      unavailable,
      byType: Array.from(countsByType.entries())
        .map(([type, count]) => ({ type, count }))
        .sort((a, b) => b.count - a.count || a.type.localeCompare(b.type)),
    };
  }, [authFiles]);

  const counts = useMemo<DashboardCounts>(
    () =>
      readOnly
        ? readOnlyDashboardCounts(overview, authFiles)
        : {
            managementKeys: config ? (config.apiKeys?.length ?? 0) : null,
            providerKeys: providerKeyCounts
              ? Object.values(providerKeyCounts).reduce((sum, count) => sum + count, 0)
              : null,
            credentials: authFiles ? authFiles.length : null,
            models: modelsLoading || modelsError ? null : models.length,
          },
    [
      readOnly,
      overview,
      config,
      providerKeyCounts,
      authFiles,
      models.length,
      modelsLoading,
      modelsError,
    ]
  );

  return {
    connectionStatus,
    connected,
    readOnly,
    runtime,
    counts,
    providerKeyCounts,
    traffic,
    providers,
    credentials,
    refresh,
  };
}
