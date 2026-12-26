/**
 * Auth-file types.
 */

import type { RecentRequestBucket } from '@/utils/recentRequests';

export type AuthFileType =
  | 'qwen'
  | 'kimi'
  | 'gemini'
  | 'aistudio'
  | 'claude'
  | 'codex'
  | 'devin'
  | 'kiro'
  | 'meta'
  | 'copilot'
  | 'antigravity'
  | 'google-ultra'
  | 'xai'
  | 'opendesign'
  | 'iflow'
  | 'vertex'
  | 'empty'
  | 'unknown';

export interface AuthFileCooldown {
  scope: 'model' | 'credential';
  modelKey?: string;
  reason: string;
  retryAt: string;
  remainingSeconds: number;
  backoffLevel?: number;
  httpStatus?: number;
}

export interface AuthFileQuotaReserveHit {
  barId: string;
  reservePercent: number;
  remainingPercent: number | null;
  resetAtMs: number | null;
}

export interface AuthFileQuotaReserveState {
  untilMs?: number | null;
  hits: AuthFileQuotaReserveHit[];
  checkedAtMs?: number | null;
  /** False when no configured client key is on the bypass list; absent from older backends. */
  bypassable?: boolean;
}

export interface AuthFileCooldownSnapshot {
  /** Server observation time, not the start of the cooldown. */
  observedAt?: string;
  /** Local receipt time anchors relative timers without relying on synchronized clocks. */
  receivedAtMs: number;
  /** null = runtime state unknown; [] = known, with no active timers. */
  records: AuthFileCooldown[] | null;
}

/** The backend's sign-in verdict for a credential; unknown fields stay undefined. */
export interface CredentialRecovery {
  requiresSignIn?: boolean;
  /** `next_action`; `sign_in` accompanies requiresSignIn. */
  action?: string;
  /** `renewal_state`; only `expired_sign_in_required` changes the wording. */
  renewal?: string;
}

export interface AuthFileItem {
  recovery?: CredentialRecovery;
  name: string;
  /** Friendly OAuth credential label returned by the backend as display_name. */
  displayName?: string;
  /** User-set credential label; empty/absent when only the file name is available. */
  label?: string;
  /** Usage probe identifier returned by the backend. */
  usageProbe?: string;
  /** Minimum remaining percent by quota bar ID. */
  quotaReserves?: Record<string, number>;
  /** Client key IDs that bypass these reserves. */
  quotaReserveBypassKeys?: string[];
  /** Present only while the credential is currently reserved. */
  quotaReserveState?: AuthFileQuotaReserveState;
  /** Claude/Codex: CPA spends one manual reset when this credential gets blocked. */
  manualResetArmed?: boolean;
  /** Pricing catalog provider identifier returned by the backend. */
  pricingCatalog?: string;
  siwcBindSupported?: boolean;
  useSiwc?: boolean;
  siwcBound?: boolean;
  siwcStatus?: 'off' | 'valid' | 'invalid';
  siwcExpiresAt?: string;
  type?: AuthFileType | string;
  provider?: string;
  /**
   * Account email supplied by the file scanner or credential registry.
   * Never display or search account/account_type: API-key credentials may expose
   * the API key itself through those fields.
   */
  email?: string;
  /** GCP / Vertex project ID, used when account email is absent. */
  projectId?: string;
  size?: number;
  authIndex?: string | number | null;
  /** Generic plugin quota capability advertised by CPA's auth-files API. */
  supportsQuota?: boolean;
  quotaProvider?: string;
  /** Backend-selected quota plugin; authoritative when supplied by v8 credentials. */
  quotaPluginId?: string;
  /** Generic concurrent-request routing limit; null/zero means unlimited. */
  loadLimit?: { maxConcurrent?: number } | null;
  loadInFlight?: number | null;
  loadInFlightSelf?: number | null;
  loadLimitEffective?: number | null;
  loadLimitSource?: 'explicit' | 'default' | '';
  /** Credentials sharing this non-empty pool share one concurrency budget. */
  loadPool?: string;
  runtimeOnly?: boolean | string;
  disabled?: boolean;
  unavailable?: boolean;
  status?: string;
  statusMessage?: string;
  lastRefresh?: string | number;
  modified?: number;
  priority?: number;
  weight?: number;
  note?: string;
  success?: unknown;
  failed?: unknown;
  healthFailed?: number;
  /** Cumulative success/failure counts normalized by the API boundary. */
  successCount?: number;
  failureCount?: number;
  recent_requests?: RecentRequestBucket[];
  recentRequests?: RecentRequestBucket[];
  /** Absent on older servers. Never interpreted as credential health. */
  cooldownSnapshot?: AuthFileCooldownSnapshot;
  [key: string]: unknown;
}

export interface AuthFilesResponse {
  files: AuthFileItem[];
  total?: number;
  observed_at?: unknown;
  observedAt?: string;
}
