/**
 * Quota provider data-layer contract.
 *
 * Provider modules only fetch data and construct state: they import neither React nor SCSS, so
 * bun:test can consume them directly. Rendering lives in the matching *QuotaBody component.
 */

import type { TFunction } from 'i18next';
import type {
  AntigravityQuotaState,
  AuthFileItem,
  ClaudeQuotaState,
  CodexQuotaState,
  DevinQuotaState,
  KiroQuotaState,
  KimiQuotaState,
  OpenCodeGoQuotaState,
  CopilotQuotaState,
  GoogleUltraQuotaState,
  MetaQuotaState,
  OpenDesignQuotaState,
  PluginQuotaState,
  XaiQuotaState,
  ZaiQuotaState,
} from '@/types';

export type QuotaUpdater<T> = T | ((prev: T) => T);

export interface QuotaFetchOptions {
  forceRefresh?: boolean;
}

export type QuotaProviderType =
  | 'antigravity'
  | 'claude'
  | 'codex'
  | 'devin'
  | 'kiro'
  | 'kimi'
  | 'google-ultra'
  | 'meta'
  | 'opencode-go'
  | 'opendesign'
  | 'plugin'
  | 'xai'
  | 'zai'
  | 'copilot';

/** Structural contract for useQuotaStore, consumed by storeSelector/storeSetter. */
export interface QuotaStore {
  antigravityQuota: Record<string, AntigravityQuotaState>;
  claudeQuota: Record<string, ClaudeQuotaState>;
  codexQuota: Record<string, CodexQuotaState>;
  devinQuota: Record<string, DevinQuotaState>;
  kimiQuota: Record<string, KimiQuotaState>;
  kiroQuota: Record<string, KiroQuotaState>;
  opencodeGoQuota: Record<string, OpenCodeGoQuotaState>;
  opendesignQuota: Record<string, OpenDesignQuotaState>;
  copilotQuota: Record<string, CopilotQuotaState>;
  googleUltraQuota: Record<string, GoogleUltraQuotaState>;
  metaQuota: Record<string, MetaQuotaState>;
  pluginQuota: Record<string, PluginQuotaState>;
  xaiQuota: Record<string, XaiQuotaState>;
  zaiQuota: Record<string, ZaiQuotaState>;
  setAntigravityQuota: (updater: QuotaUpdater<Record<string, AntigravityQuotaState>>) => void;
  setClaudeQuota: (updater: QuotaUpdater<Record<string, ClaudeQuotaState>>) => void;
  setCodexQuota: (updater: QuotaUpdater<Record<string, CodexQuotaState>>) => void;
  setDevinQuota: (updater: QuotaUpdater<Record<string, DevinQuotaState>>) => void;
  setKimiQuota: (updater: QuotaUpdater<Record<string, KimiQuotaState>>) => void;
  setKiroQuota: (updater: QuotaUpdater<Record<string, KiroQuotaState>>) => void;
  setOpenCodeGoQuota: (updater: QuotaUpdater<Record<string, OpenCodeGoQuotaState>>) => void;
  setOpendesignQuota: (updater: QuotaUpdater<Record<string, OpenDesignQuotaState>>) => void;
  setCopilotQuota: (updater: QuotaUpdater<Record<string, CopilotQuotaState>>) => void;
  setGoogleUltraQuota: (updater: QuotaUpdater<Record<string, GoogleUltraQuotaState>>) => void;
  setMetaQuota: (updater: QuotaUpdater<Record<string, MetaQuotaState>>) => void;
  setPluginQuota: (updater: QuotaUpdater<Record<string, PluginQuotaState>>) => void;
  setXaiQuota: (updater: QuotaUpdater<Record<string, XaiQuotaState>>) => void;
  setZaiQuota: (updater: QuotaUpdater<Record<string, ZaiQuotaState>>) => void;
  clearQuotaCache: () => void;
}

export interface QuotaProviderData<TState, TData> {
  type: QuotaProviderType;
  i18nPrefix: string;
  filterFn: (file: AuthFileItem) => boolean;
  fetchQuota: (file: AuthFileItem, t: TFunction, options?: QuotaFetchOptions) => Promise<TData>;
  /** Optional details loaded only after the primary quota has been committed. */
  enrichQuota?: (file: AuthFileItem, data: TData, t: TFunction) => Promise<TData>;
  resetQuota?: (file: AuthFileItem, t: TFunction, creditId: string) => Promise<TState>;
  canResetQuota?: (quota: TState) => boolean;
  storeSelector: (state: QuotaStore) => Record<string, TState>;
  storeSetter: keyof QuotaStore;
  buildLoadingState: () => TState;
  buildSuccessState: (data: TData) => TState;
  buildErrorState: (message: string, status?: number, cause?: unknown) => TState;
}
