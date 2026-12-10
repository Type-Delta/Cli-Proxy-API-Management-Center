/**
 * Per-card quota actions: refresh, Codex reset credits, and the armed manual reset toggle.
 * Port the old QuotaSection lifecycle: confirmation, reset re-entry guard,
 * generation-guarded commits, and success/failure notifications. Config is now the adapter.
 */

import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  captureQuotaCacheGeneration,
  commitIfQuotaCacheCurrent,
  useNotificationStore,
} from '@/stores';
import { authFilesApi } from '@/services/api';
import { apiClient } from '@/services/api/client';
import { confirmResetCredit } from '../providers/codex/confirmResetCredit';
import type { AuthFileItem } from '@/types';
import { getStatusFromError } from '@/utils/quota';
import { getQuotaCacheKey } from '@/utils/quota/identity';
import { enrichQuotaInBackground } from '../quotaEnrichment';
import { getQuotaMap, getQuotaSetter, type QuotaAdapter, type QuotaCardState } from '../providers';

const getQuotaState = (adapter: QuotaAdapter, file: AuthFileItem): QuotaCardState | undefined =>
  getQuotaMap(adapter)[getQuotaCacheKey(file)];

export function useQuotaActions(disableControls: boolean) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const [resettingQuotaName, setResettingQuotaName] = useState<string | null>(null);

  const refreshQuota = useCallback(
    async (file: AuthFileItem, adapter: QuotaAdapter) => {
      if (disableControls || file.disabled) return;
      const cacheKey = getQuotaCacheKey(file);
      if (resettingQuotaName === cacheKey) return;
      if (getQuotaState(adapter, file)?.status === 'loading') return;
      const cacheGeneration = captureQuotaCacheGeneration(file.name);
      const setQuota = getQuotaSetter(adapter);

      setQuota((prev) => ({
        ...prev,
        [cacheKey]: adapter.buildLoadingState(),
      }));

      try {
        const data = await adapter.fetchQuota(file, t);
        commitIfQuotaCacheCurrent(cacheGeneration, () => {
          const successState = adapter.buildSuccessState(data);
          setQuota((prev) => ({
            ...prev,
            [cacheKey]: successState,
          }));
          void enrichQuotaInBackground(adapter, file, data, successState, t);
          showNotification(t('auth_files.quota_refresh_success', { name: file.name }), 'success');
        });
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : t('common.unknown_error');
        const status = getStatusFromError(err);
        commitIfQuotaCacheCurrent(cacheGeneration, () => {
          setQuota((prev) => ({
            ...prev,
            [cacheKey]: adapter.buildErrorState(message, status, err),
          }));
          showNotification(
            t('auth_files.quota_refresh_failed', { name: file.name, message }),
            'error'
          );
        });
      }
    },
    [disableControls, resettingQuotaName, showNotification, t]
  );

  /** `onSettled` runs after a confirmed reset finishes, whatever its outcome. */
  const resetQuota = useCallback(
    (file: AuthFileItem, adapter: QuotaAdapter, onSettled?: () => void) => {
      const resetQuotaFn = adapter.resetQuota;
      if (!resetQuotaFn) return;
      if (disableControls || file.disabled) return;
      const cacheKey = getQuotaCacheKey(file);
      const quota = getQuotaState(adapter, file);
      if (quota?.status === 'loading' || resettingQuotaName === cacheKey) return;

      confirmResetCredit(file, quota, t, async (creditId) => {
        // A refresh or credential invalidation can replace the list while the picker is open.
        if (getQuotaState(adapter, file) !== quota) {
          showNotification(t('codex_quota.reset_credit_unavailable'), 'warning');
          return;
        }
        const cacheGeneration = captureQuotaCacheGeneration(file.name);
        const setQuota = getQuotaSetter(adapter);
        setResettingQuotaName(cacheKey);
        try {
          const state = await resetQuotaFn(file, t, creditId);
          commitIfQuotaCacheCurrent(cacheGeneration, () => {
            setQuota((prev) => ({
              ...prev,
              [cacheKey]: state,
            }));
            if (state.status === 'error') {
              showNotification(state.error ?? t('common.unknown_error'), 'warning');
            } else {
              showNotification(t('codex_quota.reset_success', { name: file.name }), 'success');
            }
          });
        } catch (err: unknown) {
          const message = err instanceof Error ? err.message : t('common.unknown_error');
          commitIfQuotaCacheCurrent(cacheGeneration, () => {
            showNotification(t('codex_quota.reset_failed', { name: file.name, message }), 'error');
          });
        } finally {
          setResettingQuotaName((current) => (current === cacheKey ? null : current));
          onSettled?.();
        }
      });
    },
    [disableControls, resettingQuotaName, showNotification, t]
  );

  const [armingQuotaName, setArmingQuotaName] = useState<string | null>(null);

  /** Flips a Claude/Codex armed manual reset; resolves to the stored state, or null on failure. */
  const toggleManualResetArm = useCallback(
    async (file: AuthFileItem): Promise<boolean | null> => {
      if (disableControls) return null;
      const armed = file.manualResetArmed !== true;
      const revision = apiClient.getConnectionRevision();
      setArmingQuotaName(file.name);
      try {
        await authFilesApi.patchFields(file.name, { manual_reset_armed: armed ? true : null });
        // A replacement connection lists its own credentials; never patch them from here.
        if (revision !== apiClient.getConnectionRevision()) return null;
        showNotification(
          t(
            armed
              ? 'quota_management.manual_reset_arm_success'
              : 'quota_management.manual_reset_disarm_success',
            { name: file.name }
          ),
          'success'
        );
        return armed;
      } catch (err: unknown) {
        if (revision !== apiClient.getConnectionRevision()) return null;
        const message = err instanceof Error ? err.message : t('common.unknown_error');
        showNotification(
          t('quota_management.manual_reset_arm_failed', { name: file.name, message }),
          'error'
        );
        return null;
      } finally {
        setArmingQuotaName((current) => (current === file.name ? null : current));
      }
    },
    [disableControls, showNotification, t]
  );

  return { resettingQuotaName, armingQuotaName, refreshQuota, resetQuota, toggleManualResetArm };
}
