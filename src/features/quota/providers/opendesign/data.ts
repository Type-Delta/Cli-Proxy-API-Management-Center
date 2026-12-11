/**
 * OpenDesign quota data layer. React-free / SCSS-free so bun tests can consume it directly.
 *
 * The backend management api-call fetches the control-plane billing preflight with the
 * credential's control key and workspace header; this module turns decimal-string credits into
 * fixed five-hour and weekly remaining-percentage rows.
 */

import type { TFunction } from 'i18next';
import type {
  AuthFileItem,
  OpenDesignQuotaPayload,
  OpenDesignQuotaState,
  OpenDesignQuotaWindow,
} from '@/types';
import { apiCallApi, getApiCallErrorMessage } from '@/services/api';
import {
  createStatusError,
  isDisabledAuthFile,
  normalizeNumberValue,
  normalizeStringValue,
  resolveAuthProvider,
  resolveResetMs,
} from '@/utils/quota';
import { normalizeAuthIndex } from '@/utils/authIndex';
import { gateQuotaWindows } from '../../windowGating';
import type { QuotaFetchOptions, QuotaProviderData } from '../types';

export const OPENDESIGN_API_BASE = 'https://amr-api.open-design.ai/api/v1';

export const OPENDESIGN_REQUEST_HEADERS: Record<string, string> = {
  Authorization: 'Bearer $TOKEN$',
  Accept: 'application/json',
};

const FIVE_HOUR_SECONDS = 18_000;
const WEEKLY_SECONDS = 604_800;

/** Credits arrive as non-negative decimal strings; garbage never becomes zero. */
export function parseCreditCount(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const credits = Number(text);
  return Number.isFinite(credits) ? credits : null;
}

/** Parse a decimal-dollar wallet balance without silently accepting malformed amounts. */
export function parseBalanceUsd(value: unknown): number | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!/^\d+(?:\.\d+)?$/.test(text)) return null;
  const balance = Number(text);
  return Number.isFinite(balance) ? balance : null;
}

const normalizeTier = (value: unknown): 'go' | 'plus' | 'pro' | 'max' | null => {
  const tier = normalizeStringValue(value)?.toLowerCase();
  return tier === 'go' || tier === 'plus' || tier === 'pro' || tier === 'max' ? tier : null;
};

/** True for a native OpenDesign OAuth credential. */
export const isOpendesignAuthFile = (file: AuthFileItem): boolean =>
  resolveAuthProvider(file) === 'opendesign';

const workspaceIdOf = (file: AuthFileItem): string | null =>
  normalizeStringValue(file['workspace_id'] ?? file.workspaceId);

/** Narrow an unknown api-call body, accepting the same JSON string shape as other probes. */
export function parseOpenDesignQuotaPayload(raw: unknown): OpenDesignQuotaPayload | null {
  let value: unknown = raw;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return null;
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  return value as OpenDesignQuotaPayload;
}

/**
 * Build the five-hour and weekly rows by explicit duration, regardless of array order.
 * A malformed or negative credit field skips that window; unknown durations are ignored.
 */
export function buildOpenDesignQuotaWindows(
  payload: OpenDesignQuotaPayload
): OpenDesignQuotaWindow[] {
  const plan = payload.codingPlan;
  const rawWindows = Array.isArray(plan?.windows) ? plan.windows : [];
  const windowsByDuration = new Map<number, OpenDesignQuotaWindow>();

  rawWindows.forEach((rawWindow) => {
    const duration = normalizeNumberValue(rawWindow.durationSeconds);
    const key =
      duration === FIVE_HOUR_SECONDS
        ? FIVE_HOUR_SECONDS
        : duration === WEEKLY_SECONDS
          ? WEEKLY_SECONDS
          : null;
    if (key === null || windowsByDuration.has(key)) return;

    const used = parseCreditCount(rawWindow.usedCredits);
    const limit = parseCreditCount(rawWindow.limitCredits);
    if (used === null || limit === null || limit <= 0) return;

    const id = key === FIVE_HOUR_SECONDS ? 'opendesign-five-hour' : 'opendesign-weekly';
    const usedPercent = Math.max(0, Math.min(100, (Math.min(used, limit) / limit) * 100));
    windowsByDuration.set(key, {
      id,
      labelKey:
        key === FIVE_HOUR_SECONDS ? 'opendesign_quota.five_hour' : 'opendesign_quota.weekly',
      used,
      limit,
      remaining: Math.max(0, limit - Math.min(used, limit)),
      usedPercent,
      resetAtMs: resolveResetMs([rawWindow.resetsAt]),
      periodHours: key === FIVE_HOUR_SECONDS ? 5 : 7 * 24,
    });
  });

  const windows = [...windowsByDuration.values()].sort((left, right) =>
    left.id.localeCompare(right.id)
  );
  const ids = windows.map((window) => window.id);
  return gateQuotaWindows(windows, [{ blockers: ids, members: ids }]);
}

/** Authoritative plan tier, or null for free/unknown accounts. */
export function extractOpenDesignTier(payload: OpenDesignQuotaPayload): string | null {
  return normalizeTier(payload.codingPlan?.tier);
}

const quotaUrl = (workspaceId: string) =>
  `${OPENDESIGN_API_BASE}/workspaces/${encodeURIComponent(workspaceId)}/billing/preflight`;

const fetchOpenDesignQuota = async (
  file: AuthFileItem,
  t: TFunction,
  options?: QuotaFetchOptions
): Promise<{
  windows: OpenDesignQuotaWindow[];
  tier: string | null;
  balanceUsd: number | null;
}> => {
  const rawAuthIndex = file['auth_index'] ?? file.authIndex;
  const authIndex = normalizeAuthIndex(rawAuthIndex);
  if (!authIndex) throw new Error(t('opendesign_quota.missing_auth_index'));

  const workspaceId = workspaceIdOf(file);
  if (!workspaceId) throw new Error(t('opendesign_quota.missing_workspace_id'));

  const result = await apiCallApi.request({
    authIndex,
    method: 'GET',
    url: quotaUrl(workspaceId),
    header: { ...OPENDESIGN_REQUEST_HEADERS, 'x-vela-workspace-id': workspaceId },
    force_refresh: options?.forceRefresh || undefined,
  });
  if (result.statusCode < 200 || result.statusCode >= 300) {
    throw createStatusError(getApiCallErrorMessage(result), result.statusCode);
  }

  const payload = parseOpenDesignQuotaPayload(result.body ?? result.bodyText);
  if (!payload) throw new Error(t('opendesign_quota.empty_data'));
  if (normalizeStringValue(payload.workspaceId) !== workspaceId) {
    throw new Error(t('opendesign_quota.workspace_mismatch'));
  }

  return {
    windows: buildOpenDesignQuotaWindows(payload),
    tier: extractOpenDesignTier(payload),
    balanceUsd: parseBalanceUsd(payload.balanceUsd),
  };
};

export const OPENDESIGN_CONFIG: QuotaProviderData<
  OpenDesignQuotaState,
  { windows: OpenDesignQuotaWindow[]; tier: string | null; balanceUsd: number | null }
> = {
  type: 'opendesign',
  i18nPrefix: 'opendesign_quota',
  filterFn: (file) => isOpendesignAuthFile(file) && !isDisabledAuthFile(file),
  fetchQuota: fetchOpenDesignQuota,
  storeSelector: (state) => state.opendesignQuota,
  storeSetter: 'setOpendesignQuota',
  buildLoadingState: () => ({
    status: 'loading',
    windows: [],
    planEligible: false,
    tier: null,
    balanceUsd: null,
  }),
  buildSuccessState: ({ windows, tier, balanceUsd }) => ({
    status: 'success',
    windows,
    planEligible: windows.length > 0,
    tier,
    balanceUsd,
  }),
  buildErrorState: (message, status) => ({
    status: 'error',
    windows: [],
    planEligible: false,
    tier: null,
    balanceUsd: null,
    error: message,
    errorStatus: status,
  }),
};
