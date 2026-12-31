import type { ComponentType } from 'react';
import {
  IconCode,
  IconKey,
  IconNetwork,
  IconSatellite,
  IconScrollText,
  IconShield,
  IconSlidersHorizontal,
  type IconProps,
} from '@/components/ui/icons';
import type { VisualConfigFieldPath } from '@/types/visualConfig';
import type { VisualSectionId } from './searchIndex';

/** Configuration editor mode: visual form or YAML source. */
export type ConfigEditorMode = 'visual' | 'source';

/** Top tabs: Common, which replaces simple mode, plus six canonical sections. */
export type ConfigTabId = 'common' | VisualSectionId;

export const CONFIG_SECTION_IDS = [
  'connectivity',
  'network',
  'logging',
  'streaming',
  'advanced',
  'payload',
] as const satisfies readonly VisualSectionId[];

export const CONFIG_TAB_IDS: readonly ConfigTabId[] = ['common', ...CONFIG_SECTION_IDS];

/** Section numbers 01 through 06. Common is an alias view and has no number. */
export const SECTION_INDEX_LABELS: Record<VisualSectionId, string> = {
  connectivity: '01',
  network: '02',
  logging: '03',
  streaming: '04',
  advanced: '05',
  payload: '06',
};

export const CONFIG_TAB_ICONS: Record<ConfigTabId, ComponentType<IconProps>> = {
  common: IconSlidersHorizontal,
  connectivity: IconKey,
  network: IconNetwork,
  logging: IconScrollText,
  streaming: IconSatellite,
  advanced: IconShield,
  payload: IconCode,
};

/** Common fields share their renderers with their canonical sections. */
export const COMMON_FIELD_IDS = [
  'host',
  'port',
  'apiKeys',
  'proxyUrl',
  'debug',
  'loggingToFile',
  'analyticsEnabled',
  'analyticsPath',
  'analyticsQueueCapacity',
  'analyticsBatchSize',
  'analyticsFlushInterval',
  'analyticsHotRetentionDays',
  'analyticsCircuitFailureThreshold',
  'analyticsMaxStorageBytes',
  'analyticsMinFreeBytes',
  'analyticsStorageTimeZone',
  'analyticsStoreCredentialId',
  'analyticsViewerTrustedProxyCidrs',
  'analyticsViewerAllowLoopbackHttp',
  'clickhouseDsn',
  'clickhouseDatabase',
  'clickhouseTelemetryRetentionDays',
  'clickhouseAgentQueryEnabled',
  'clickhouseAgentQueryMaxExecutionTime',
  'clickhouseAgentQueryMaxResultRows',
  'clickhouseAgentQueryMaxMemoryBytes',
] as const;

/**
 * Validation field paths owned by each section, used for tab error badges.
 * Payload validation uses hasPayloadValidationErrors instead of field paths.
 */
export const SECTION_VALIDATION_FIELDS: Record<VisualSectionId, readonly VisualConfigFieldPath[]> =
  {
    connectivity: [
      'port',
      'serverId',
      'trustedProxies',
      'discoveryServiceType',
      'maxRequestBodyBytes',
    ],
    network: [
      'tlsHandshakeTimeoutSeconds',
      'requestRetry',
      'maxRetryCredentials',
      'maxRetryInterval',
      'authAutoRefreshWorkers',
      'transientErrorCooldownSeconds',
      'videoResultAuthCacheTTL',
    ],
    logging: [
      'errorLogsMaxFiles',
      'logsMaxTotalSizeMb',
      'redisUsageQueueRetentionSeconds',
      'analyticsPath',
      'analyticsQueueCapacity',
      'analyticsBatchSize',
      'analyticsFlushInterval',
      'analyticsHotRetentionDays',
      'analyticsCircuitFailureThreshold',
      'analyticsMaxStorageBytes',
      'analyticsMinFreeBytes',
      'analyticsStorageTimeZone',
      'analyticsViewerTrustedProxyCidrs',
      'clickhouseDsn',
      'clickhouseDatabase',
      'clickhouseTelemetryRetentionDays',
      'clickhouseAgentQueryEnabled',
      'clickhouseAgentQueryMaxExecutionTime',
      'clickhouseAgentQueryMaxResultRows',
      'clickhouseAgentQueryMaxMemoryBytes',
    ],
    streaming: [
      'streaming.keepaliveSeconds',
      'streaming.bootstrapRetries',
      'streaming.nonstreamKeepaliveInterval',
    ],
    advanced: [
      'modelCatalog',
      'codexModelCatalog',
      'codexModelPrompt',
      'devinModelCatalog',
      'claudeHeaderTimezone',
      'codexStreamBootstrapTimeout',
      'antigravityConnectionPoolIdleTimeout',
      'antigravityConnectionPoolMaxIdleConnsPerHost',
      'codexLiveMediaRelayMaxSessions',
      'codexLiveMediaRelayPublicIP',
      'codexLiveMediaRelayUDPPortMin',
      'codexLiveMediaRelayUDPPortMax',
      'oauthErrorRules',
      'codexLiveMediaRelayICEServers',
    ],
    payload: [],
  };

/**
 * Maps field IDs to useVisualConfig dirty-field keys. Streaming uses dotted leaf paths.
 * tests/configFieldParity.test.ts keeps this map, the search index, and rendered JSX in sync.
 */
export const FIELD_VALUE_KEYS: Record<string, readonly string[]> = {
  routingSessionAffinityRebindOn: ['routingSessionAffinityRebindOn'],
  routingSessionAffinityRebindOnModels: ['routingSessionAffinityRebindOnModels'],
  maxRequestBodyBytes: ['maxRequestBodyBytes'],
  tlsHandshakeTimeoutSeconds: ['tlsHandshakeTimeoutSeconds'],
  sendKeepaliveBeforeFt: ['sendKeepaliveBeforeFt'],
  modelCatalog: ['modelCatalog'],
  codexModelCatalog: ['codexModelCatalog'],
  codexModelPrompt: ['codexModelPrompt'],
  googleUltraClientId: ['googleUltraClientId'],
  googleUltraClientSecret: ['googleUltraClientSecret'],
  googleUltraClientVersion: ['googleUltraClientVersion'],
  devinModelCatalog: ['devinModelCatalog'],
  saveCooldownStatus: ['saveCooldownStatus'],
  transientErrorCooldownSeconds: ['transientErrorCooldownSeconds'],
  videoResultAuthCacheTTL: ['videoResultAuthCacheTTL'],
  claudeHeaderTimezone: ['claudeHeaderTimezone'],
  claudeModelLevelCooling: ['claudeModelLevelCooling'],
  claudeDisableCloakMode: ['claudeDisableCloakMode'],
  claudeCodeDisableCloakingModelList: ['claudeCodeDisableCloakingModelList'],
  codexDisableCloaking: ['codexDisableCloaking'],
  codexModelLevelCooling: ['codexModelLevelCooling'],
  codexStreamBootstrapBuffering: ['codexStreamBootstrapBuffering'],
  codexStreamBootstrapTimeout: ['codexStreamBootstrapTimeout'],
  codexOptimizeMultiAgentV2: ['codexOptimizeMultiAgentV2'],
  codexOrphanDelegationCompatibility: ['codexOrphanDelegationCompatibility'],
  codexResponseSteering: ['codexResponseSteering'],
  codexAssumeRequestedServiceTier: ['codexAssumeRequestedServiceTier'],
  antigravityConnectionPoolEnabled: ['antigravityConnectionPoolEnabled'],
  antigravityConnectionPoolIdleTimeout: ['antigravityConnectionPoolIdleTimeout'],
  antigravityConnectionPoolMaxIdleConnsPerHost: ['antigravityConnectionPoolMaxIdleConnsPerHost'],
  xaiInjectXSearch: ['xaiInjectXSearch'],
  codexLiveMediaRelayEnabled: ['codexLiveMediaRelayEnabled'],
  codexLiveMediaRelayMaxSessions: ['codexLiveMediaRelayMaxSessions'],
  codexLiveMediaRelayDisablePrivateRemoteIPs: ['codexLiveMediaRelayDisablePrivateRemoteIPs'],
  codexLiveMediaRelayPublicIP: ['codexLiveMediaRelayPublicIP'],
  codexLiveMediaRelayUDPPortMin: ['codexLiveMediaRelayUDPPortMin'],
  codexLiveMediaRelayUDPPortMax: ['codexLiveMediaRelayUDPPortMax'],
  codexLiveMediaRelayICEServers: ['codexLiveMediaRelayICEServers'],

  // ── connectivity ──────────────────────────────────────────────────────────
  githubToken: ['githubToken'],
  serverId: ['serverId'],
  oauthErrorRules: ['oauthErrorRules'],
  trustedProxies: ['trustedProxies'],
  discoveryEnabled: ['discoveryEnabled'],
  discoveryServiceName: ['discoveryServiceName'],
  discoveryServiceType: ['discoveryServiceType'],
  discoverySubtypes: ['discoverySubtypes'],
  discoveryInterfacesInclude: ['discoveryInterfacesInclude'],
  discoveryInterfacesExclude: ['discoveryInterfacesExclude'],
  discoveryAuthRequired: ['discoveryAuthRequired'],
  host: ['host'],
  port: ['port'],
  authDir: ['authDir'],
  apiKeys: ['apiKeysText', 'apiKeyLabels'],
  tlsEnable: ['tlsEnable'],
  tlsCert: ['tlsCert'],
  tlsKey: ['tlsKey'],
  rmAllowRemote: ['rmAllowRemote'],
  rmDisableControlPanel: ['rmDisableControlPanel'],
  rmDisableAutoUpdatePanel: ['rmDisableAutoUpdatePanel'],
  rmSecretKey: ['rmSecretKey'],
  rmPanelRepo: ['rmPanelRepo'],
  // ── network ───────────────────────────────────────────────────────────────
  proxyUrl: ['proxyUrl'],
  requestRetry: ['requestRetry'],
  maxRetryCredentials: ['maxRetryCredentials'],
  maxRetryInterval: ['maxRetryInterval'],
  authAutoRefreshWorkers: ['authAutoRefreshWorkers'],
  disableImageGeneration: ['disableImageGeneration'],
  gptImage2BaseModel: ['gptImage2BaseModel'],
  passthroughHeaders: ['passthroughHeaders'],
  disableCooling: ['disableCooling'],
  wsAuth: ['wsAuth'],
  // ── logging ───────────────────────────────────────────────────────────────
  debug: ['debug'],
  commercialMode: ['commercialMode'],
  loggingToFile: ['loggingToFile'],
  logsMaxTotalSizeMb: ['logsMaxTotalSizeMb'],
  errorLogsMaxFiles: ['errorLogsMaxFiles'],
  redisUsageQueueRetentionSeconds: ['redisUsageQueueRetentionSeconds'],
  usageStatisticsEnabled: ['usageStatisticsEnabled'],
  analyticsEnabled: ['analyticsEnabled'],
  analyticsPath: ['analyticsPath'],
  analyticsQueueCapacity: ['analyticsQueueCapacity'],
  analyticsBatchSize: ['analyticsBatchSize'],
  analyticsFlushInterval: ['analyticsFlushInterval'],
  analyticsHotRetentionDays: ['analyticsHotRetentionDays'],
  analyticsCircuitFailureThreshold: ['analyticsCircuitFailureThreshold'],
  analyticsMaxStorageBytes: ['analyticsMaxStorageBytes'],
  analyticsMinFreeBytes: ['analyticsMinFreeBytes'],
  analyticsStorageTimeZone: ['analyticsStorageTimeZone'],
  analyticsStoreCredentialId: ['analyticsStoreCredentialId'],
  analyticsViewerTrustedProxyCidrs: ['analyticsViewerTrustedProxyCidrs'],
  analyticsViewerAllowLoopbackHttp: ['analyticsViewerAllowLoopbackHttp'],
  clickhouseDsn: ['clickhouseDsn'],
  clickhouseDatabase: ['clickhouseDatabase'],
  clickhouseTelemetryRetentionDays: ['clickhouseTelemetryRetentionDays'],
  clickhouseAgentQueryEnabled: ['clickhouseAgentQueryEnabled'],
  clickhouseAgentQueryMaxExecutionTime: ['clickhouseAgentQueryMaxExecutionTime'],
  clickhouseAgentQueryMaxResultRows: ['clickhouseAgentQueryMaxResultRows'],
  clickhouseAgentQueryMaxMemoryBytes: ['clickhouseAgentQueryMaxMemoryBytes'],
  // ── streaming ─────────────────────────────────────────────────────────────
  streamingKeepaliveSeconds: ['streaming.keepaliveSeconds'],
  streamingBootstrapRetries: ['streaming.bootstrapRetries'],
  streamingNonstreamKeepalive: ['streaming.nonstreamKeepaliveInterval'],
  // ── advanced ──────────────────────────────────────────────────────────────
  quotaAntigravityCredits: ['quotaAntigravityCredits'],
  antigravityOauthSafeguard: ['antigravityOauthSafeguard'],
  antigravityOauthSafeguardCapture: [],
  antigravityOauthSafeguardAllowGeminiSdk: ['antigravityOauthSafeguardAllowGeminiSdk'],
  antigravityOauthSafeguardClientIdentities: ['antigravityOauthSafeguardClientIdentities'],
  pluginsEnabled: ['pluginsEnabled'],
  pluginStoreSources: ['pluginStoreSources'],
  pluginStoreAuth: ['pluginStoreAuth'],
  antigravitySensitiveWordsReplace: ['antigravitySensitiveWordsReplace'],
  antigravitySensitivePatternsReplace: ['antigravitySensitivePatternsReplace'],
  devinSensitiveWordsReplace: ['devinSensitiveWordsReplace'],
  devinSensitivePatternsReplace: ['devinSensitivePatternsReplace'],
  antigravitySensitiveWords: ['antigravitySensitiveWords'],
  devinSensitiveWords: ['devinSensitiveWords'],
  antigravitySignatureCacheEnabled: ['antigravitySignatureCacheEnabled'],
  antigravitySignatureBypassStrict: ['antigravitySignatureBypassStrict'],
  claudeHeaderUserAgent: ['claudeHeaderUserAgent'],
  claudeHeaderPackageVersion: ['claudeHeaderPackageVersion'],
  claudeHeaderRuntimeVersion: ['claudeHeaderRuntimeVersion'],
  claudeHeaderOs: ['claudeHeaderOs'],
  claudeHeaderArch: ['claudeHeaderArch'],
  claudeHeaderTimeout: ['claudeHeaderTimeout'],
  claudeHeaderStabilizeDeviceProfile: ['claudeHeaderStabilizeDeviceProfile'],
  claudeHeaderOauthSafeguard: ['claudeHeaderOauthSafeguard'],
  claudeOauthSafeguardCapture: [],
  claudeHeaderOauthSafeguardClientIdentities: ['claudeHeaderOauthSafeguardClientIdentities'],
  codexHeaderUserAgent: ['codexHeaderUserAgent'],
  codexHeaderBetaFeatures: ['codexHeaderBetaFeatures'],
  // ── payload ───────────────────────────────────────────────────────────────
  payloadDefaultRules: ['payloadDefaultRules'],
  payloadDefaultRawRules: ['payloadDefaultRawRules'],
  payloadOverrideRules: ['payloadOverrideRules'],
  payloadOverrideRawRules: ['payloadOverrideRawRules'],
  payloadFilterRules: ['payloadFilterRules'],
  payloadReplaceRules: ['payloadReplaceRules'],
};

/** Shared DOM IDs keep each tab and tabpanel ARIA relationship aligned. */
export const configTabDomId = (id: ConfigTabId) => `config-tab-${id}`;
export const configPanelDomId = (id: ConfigTabId) => `config-panel-${id}`;

/** localStorage keys for the editor mode and active section. */
export const CONFIG_MODE_STORAGE_KEY = 'config-management:tab';
export const CONFIG_SECTION_STORAGE_KEY = 'config-management:section';
/** Removed simple/full mode key, cleared on mount for migration. */
export const LEGACY_EDITOR_MODE_STORAGE_KEY = 'config-management:editor-mode';
