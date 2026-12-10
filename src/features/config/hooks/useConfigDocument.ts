// Two-phase save: read before preview, then read again on confirm; re-preview if the server changed.
// Visual mode submits only v8 field differences; source mode saves the whole YAML document.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { parse as parseYaml } from 'yaml';
import { useConfigStore, useNotificationStore } from '@/stores';
import { configFileApi } from '@/services/api/configFile';
import { normalizeYamlLineEndings } from '@/utils/yaml';
import {
  parseConfigDocument,
  serializeConfigHead,
  splitConfigStream,
  validateConfigStream,
} from '@/services/api/configYaml';
import { configDraftErrorMessage } from '../configDraftError';
import { readConfigBoolean } from '../visualConfigBoolean';
import { InvalidOAuthRuleError } from '../visualOAuthErrorRules';
import { apiClient } from '@/services/api/client';
import { isRecord } from '@/utils/helpers';
import {
  applyConfigPatch,
  buildConfigPatch,
  ConfigDraftConflictError,
  hasConfigPatchChanges,
  rebaseConfigDraft,
  type ConfigPatchPlan,
} from '@/services/api/configPatch';
import type { ConfigEditorMode } from '../constants';

/**
 * Turns a failed config save into toast text. Known Management API codes get a translated
 * explanation; anything else shows the server's message (e.g. the YAML parser error and line).
 */
export function configSaveErrorMessage(err: unknown, t: TFunction): string {
  if (err instanceof ConfigDraftConflictError || err instanceof InvalidOAuthRuleError) {
    return configDraftErrorMessage(t, err);
  }
  const apiCode = isRecord(err) ? err.apiCode : undefined;
  if (apiCode === 'precondition_failed') return t('config_management.server_changed_on_save');
  const field = isRecord(err) && isRecord(err.details) ? err.details.field : undefined;
  if (apiCode === 'read_only_field' && typeof field === 'string') {
    return t('config_management.read_only_field', { field: field.split('/').join('.') });
  }
  return err instanceof Error ? err.message : '';
}

export function readCommercialModeFromYaml(yamlContent: string): boolean {
  try {
    const parsed = parseYaml(splitConfigStream(yamlContent).first);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return false;
    const server: unknown = (parsed as Record<string, unknown>).server;
    if (!server || typeof server !== 'object' || Array.isArray(server)) return false;
    return readConfigBoolean((server as Record<string, unknown>)['commercial-mode'], false);
  } catch {
    return false;
  }
}

export function hasTrustedProxiesChange(beforeYaml: string, afterYaml: string): boolean {
  const read = (yaml: string): string[] => {
    try {
      const parsed: unknown = parseYaml(splitConfigStream(yaml).first);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
      const server: unknown = (parsed as Record<string, unknown>).server;
      if (!server || typeof server !== 'object' || Array.isArray(server)) return [];
      const value: unknown = (server as Record<string, unknown>)['trusted-proxies'];
      return Array.isArray(value)
        ? [...new Set(value.filter((entry): entry is string => typeof entry === 'string'))].sort()
        : [];
    } catch {
      return [];
    }
  };
  return JSON.stringify(read(beforeYaml)) !== JSON.stringify(read(afterYaml));
}

function normalizeYamlForVisualDiff(yamlContent: string): string {
  const normalizedYaml = normalizeYamlLineEndings(yamlContent);
  try {
    const { first, tail } = splitConfigStream(normalizedYaml);
    return serializeConfigHead(parseConfigDocument(first), first) + tail;
  } catch {
    return normalizedYaml;
  }
}

export type UseConfigDocumentArgs = {
  /** Current editor mode, formerly activeTab. */
  mode: ConfigEditorMode;
  visualDirty: boolean;
  visualParseError: string | null;
  loadVisualValuesFromYaml: (yaml: string) => { ok: true } | { ok: false; error: string };
  rebaseVisualValuesFromYaml: (
    serverYaml: string,
    draftYaml: string
  ) => { ok: true } | { ok: false; error: string };
  applyVisualChangesToYaml: (yaml: string) => string;
};

/** A user-edited source document replaces the failed visual baseline; validate it at preview. */
export function blockingVisualParseError(
  mode: ConfigEditorMode,
  sourceDirty: boolean,
  visualParseError: string | null
) {
  return mode === 'source' && sourceDirty ? null : visualParseError;
}

export function buildConfigSaveDraft(
  latestServerYaml: string,
  sourceDraftYaml: string,
  sourceDirty: boolean,
  mode: ConfigEditorMode,
  applyVisualChanges: (yaml: string) => string
): string {
  if (sourceDirty) {
    if (mode !== 'source') {
      throw new Error('Unsaved source edits must be saved or discarded before visual editing');
    }
    // Validate the text being previewed (and later PUT), not the possibly broken server file.
    validateConfigStream(sourceDraftYaml);
    // CodeMirror emits LF regardless of the loaded file's line endings. Restore a uniformly
    // CRLF file without parsing YAML or changing the final newline.
    if (
      latestServerYaml.includes('\r\n') &&
      !/[\r\n]/.test(latestServerYaml.replace(/\r\n/g, ''))
    ) {
      return sourceDraftYaml.replace(/\r?\n/g, '\r\n');
    }
    return sourceDraftYaml;
  }
  return applyVisualChanges(latestServerYaml);
}

/**
 * A mode round trip without source edits must not reload visual values, because that clears
 * field-level dirty state and changes the concurrent-merge policy. A failed YAML parse still
 * retries, so switching modes cannot bypass the error.
 */
export function shouldReloadVisualDraft(sourceDirty: boolean, visualParseError: string | null) {
  return sourceDirty || visualParseError !== null;
}

/** Confirm against the last read, never retry a rejected full-document write. */
export async function confirmSourceDraft(
  previewYaml: string,
  previewEtag: string | null,
  draft: string,
  isCurrent: () => boolean,
  invalidatePreview: () => void,
  client = apiClient.captureConnection(isCurrent)
) {
  const { yaml, etag, encoding } = await configFileApi.fetchConfigYamlSnapshot(client);
  if (!isCurrent()) return null;
  if (yaml !== previewYaml || etag !== previewEtag) return { yaml, etag, review: true };
  try {
    // Interactive source saves need the reviewed strong ETag. The older baseline fallback
    // re-reads before an unconditional PUT, which could cross from connection A to B.
    await configFileApi.saveConfigYaml(draft, etag, encoding, client);
    return { yaml, etag, review: false };
  } catch (error) {
    if (!error || typeof error !== 'object' || !('status' in error) || error.status !== 412) {
      throw error;
    }
    if (!isCurrent()) return null;
    // If readback fails, the next Save must start a new preview, not reuse this one.
    invalidatePreview();
    return { ...(await configFileApi.fetchConfigYamlSnapshot(client)), review: true };
  }
}

export function useConfigDocument({
  mode,
  visualDirty,
  visualParseError,
  loadVisualValuesFromYaml,
  rebaseVisualValuesFromYaml,
  applyVisualChangesToYaml,
}: UseConfigDocumentArgs) {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);

  const [content, setContent] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [recoveryRequired, setRecoveryRequired] = useState(false);
  // Localize a generic read failure at render time, not inside the load effect.
  const [loadError, setLoadError] = useState<Error | null>(null);
  const error = loadError ? loadError.message || t('notification.refresh_failed') : '';
  // Tracks real edits in the source editor; syncing visual fields into content does not set it.
  const [sourceDirty, setSourceDirty] = useState(false);
  const [diffModalOpen, setDiffModalOpen] = useState(false);
  const [serverYaml, setServerYaml] = useState('');
  const [mergedYaml, setMergedYaml] = useState('');
  const [previewServerYaml, setPreviewServerYaml] = useState('');
  const [previewMode, setPreviewMode] = useState<ConfigEditorMode>('visual');
  const [previewPlan, setPreviewPlan] = useState<ConfigPatchPlan | null>(null);
  const previewEtag = useRef<string | null>(null);
  const previewRevision = useRef<number | null>(null);
  const operationId = useRef(0);

  // Ignore old reads/completions after unmount, another load, or an ABA connection switch.
  const beginOperation = useCallback(() => {
    const id = ++operationId.current;
    const revision = apiClient.getConnectionRevision();
    return {
      revision,
      isCurrent: () => id === operationId.current && revision === apiClient.getConnectionRevision(),
    };
  }, []);

  const isDirty = sourceDirty || visualDirty;

  const loadConfig = useCallback(async () => {
    const operation = beginOperation();
    setLoading(true);
    setLoadError(null);
    try {
      const data = await configFileApi.fetchConfigYaml();
      if (!operation.isCurrent()) return;
      setContent(data);
      setRecoveryRequired(false);
      setSourceDirty(false);
      setDiffModalOpen(false);
      setServerYaml(data);
      setMergedYaml(data);
      setPreviewServerYaml(data);
      loadVisualValuesFromYaml(data);
    } catch (err: unknown) {
      if (!operation.isCurrent()) return;
      setLoadError(err instanceof Error ? err : new Error());
    } finally {
      if (operation.isCurrent()) setLoading(false);
    }
  }, [beginOperation, loadVisualValuesFromYaml]);

  useEffect(() => {
    void loadConfig();
    return () => {
      operationId.current += 1;
    };
  }, [loadConfig]);

  // After a partial mutation the current server, not the original load, must become the
  // dirty baseline. Retain the intended edits while also adopting untouched concurrent values.
  const recoverVisualDraft = useCallback(
    (latestYaml: string) => {
      // The server may already contain the list mutations. Replaying old visual IDs
      // against that new order would apply deletions/reorders twice and lose conditions.
      const draftYaml = rebaseConfigDraft(previewServerYaml, mergedYaml, latestYaml);
      const result = rebaseVisualValuesFromYaml(latestYaml, draftYaml);
      if (!result.ok) throw new Error(result.error);
      setContent(latestYaml);
      setPreviewServerYaml(latestYaml);
      setServerYaml(latestYaml);
      setMergedYaml(draftYaml);
      setRecoveryRequired(false);
      return draftYaml;
    },
    [mergedYaml, previewServerYaml, rebaseVisualValuesFromYaml]
  );

  /**
   * Call after a write that bypasses this save flow (the API-key endpoints). The server's YAML
   * becomes the baseline, so the written field is not reported as unsaved; other visual edits
   * stay dirty on top of it.
   */
  const adoptServerChange = useCallback(async () => {
    const revision = apiClient.getConnectionRevision();
    const latestYaml = await configFileApi.fetchConfigYaml();
    if (revision !== apiClient.getConnectionRevision()) return;
    let draftYaml = latestYaml;
    if (visualDirty) {
      draftYaml = applyVisualChangesToYaml(latestYaml);
      const result = rebaseVisualValuesFromYaml(latestYaml, draftYaml);
      if (!result.ok) throw new Error(result.error);
    } else {
      loadVisualValuesFromYaml(latestYaml);
    }
    setContent(latestYaml);
    setServerYaml(latestYaml);
    setMergedYaml(draftYaml);
    setPreviewServerYaml(latestYaml);
  }, [applyVisualChangesToYaml, loadVisualValuesFromYaml, rebaseVisualValuesFromYaml, visualDirty]);

  const handleConfirmSave = useCallback(async () => {
    if (!diffModalOpen || saving) return;
    const operation = beginOperation();
    if (previewRevision.current !== operation.revision) return;
    let visualWriteAttempted = false;
    setSaving(true);
    try {
      const confirmed =
        previewMode === 'source'
          ? await confirmSourceDraft(
              previewServerYaml,
              previewEtag.current,
              mergedYaml,
              operation.isCurrent,
              () => setDiffModalOpen(false)
            )
          : { ...(await configFileApi.fetchConfigYamlSnapshot()), review: false };
      if (!confirmed || !operation.isCurrent()) return;
      previewEtag.current = confirmed.etag;
      const latestServerYaml = confirmed.yaml;
      if (confirmed.review || latestServerYaml !== previewServerYaml) {
        const nextMergedYaml = !sourceDirty
          ? applyVisualChangesToYaml(latestServerYaml)
          : mergedYaml;
        const nextPlan =
          previewMode === 'visual' ? buildConfigPatch(latestServerYaml, nextMergedYaml) : null;
        setPreviewPlan(nextPlan);
        const nextServerYaml = !sourceDirty
          ? normalizeYamlForVisualDiff(latestServerYaml)
          : latestServerYaml;

        setPreviewServerYaml(latestServerYaml);
        setServerYaml(nextServerYaml);
        setMergedYaml(nextMergedYaml);

        if (nextPlan ? !hasConfigPatchChanges(nextPlan) : nextServerYaml === nextMergedYaml) {
          setSourceDirty(false);
          setDiffModalOpen(false);
          setContent(latestServerYaml);
          loadVisualValuesFromYaml(latestServerYaml);
          showNotification(t('config_management.diff.no_changes'), 'info');
        } else {
          setDiffModalOpen(true);
        }
        return;
      }

      const previousCommercialMode = readCommercialModeFromYaml(latestServerYaml);
      const nextCommercialMode = readCommercialModeFromYaml(mergedYaml);
      const commercialModeChanged = previousCommercialMode !== nextCommercialMode;
      const trustedProxiesChanged = hasTrustedProxiesChange(latestServerYaml, mergedYaml);

      if (previewMode === 'visual') {
        if (!previewPlan) return;
        visualWriteAttempted = true;
        await applyConfigPatch(previewPlan, operation.revision);
      }
      if (!operation.isCurrent()) return;
      useConfigStore.getState().clearCache();
      const latestContent = await configFileApi.fetchConfigYaml();
      if (!operation.isCurrent()) return;
      setSourceDirty(false);
      setRecoveryRequired(false);
      setDiffModalOpen(false);
      setContent(latestContent);
      setServerYaml(latestContent);
      setMergedYaml(latestContent);
      setPreviewServerYaml(latestContent);
      loadVisualValuesFromYaml(latestContent);

      // Keep the global config store in sync so sidebar / other pages reflect YAML changes immediately.
      try {
        useConfigStore.getState().clearCache();
        await useConfigStore.getState().fetchConfig(true);
      } catch (refreshError: unknown) {
        if (!operation.isCurrent()) return;
        const message =
          refreshError instanceof Error
            ? refreshError.message
            : typeof refreshError === 'string'
              ? refreshError
              : '';
        showNotification(
          `${t('notification.refresh_failed')}${message ? `: ${message}` : ''}`,
          'error'
        );
      }

      if (!operation.isCurrent()) return;
      showNotification(t('config_management.save_success'), 'success');
      if (commercialModeChanged) {
        showNotification(t('notification.commercial_mode_restart_required'), 'warning');
      }
      if (trustedProxiesChanged) {
        showNotification(t('notification.trusted_proxies_restart_required'), 'warning');
      }
    } catch (err: unknown) {
      if (!operation.isCurrent()) return;
      const message = configSaveErrorMessage(err, t);
      if (visualWriteAttempted) {
        // v8 field mutations are not a transaction. Never roll back with a full document.
        // Re-read immediately so changing an already-applied value back remains a dirty edit.
        setDiffModalOpen(false);
        setRecoveryRequired(true);
        useConfigStore.getState().clearCache();
        showNotification(`${t('config_management.precise_save_incomplete')}: ${message}`, 'error');
        try {
          const latestYaml = await configFileApi.fetchConfigYaml();
          if (!operation.isCurrent()) return;
          recoverVisualDraft(latestYaml);
          if (
            readCommercialModeFromYaml(previewServerYaml) !== readCommercialModeFromYaml(latestYaml)
          ) {
            showNotification(t('notification.commercial_mode_restart_required'), 'warning');
          }
          if (hasTrustedProxiesChange(previewServerYaml, latestYaml)) {
            showNotification(t('notification.trusted_proxies_restart_required'), 'warning');
          }
        } catch (recoveryError) {
          if (!operation.isCurrent()) return;
          // Until readback succeeds, freeze editing against the stale baseline. Saving retries
          // recovery; reloading can explicitly replace the draft from the server.
          showNotification(
            recoveryError instanceof ConfigDraftConflictError
              ? t(`config_management.${recoveryError.reason}`, {
                  path: recoveryError.path.join('.'),
                })
              : t('config_management.precise_save_recovery_required'),
            'error'
          );
        }
        if (!operation.isCurrent()) return;
        try {
          await useConfigStore.getState().fetchConfig(true);
        } catch {
          // Keep the primary mutation/readback error; the cache is already invalidated.
        }
      } else {
        showNotification(message, 'error');
      }
    } finally {
      if (operation.isCurrent()) setSaving(false);
    }
  }, [
    applyVisualChangesToYaml,
    beginOperation,
    diffModalOpen,
    saving,
    loadVisualValuesFromYaml,
    mergedYaml,
    previewMode,
    previewPlan,
    recoverVisualDraft,
    sourceDirty,
    previewServerYaml,
    showNotification,
    t,
  ]);

  const handleSave = useCallback(async () => {
    if (saving || diffModalOpen) return;
    if (mode === 'visual' && sourceDirty) {
      showNotification(t('config_management.source_changes_before_visual'), 'warning');
      return;
    }
    if (blockingVisualParseError(mode, sourceDirty, visualParseError)) {
      showNotification(t('config_management.visual_mode_save_blocked'), 'error');
      return;
    }

    const operation = beginOperation();
    setSaving(true);
    try {
      const { yaml: latestServerYaml, etag } = await configFileApi.fetchConfigYamlSnapshot();
      if (!operation.isCurrent()) return;
      if (mode === 'visual' || !sourceDirty) {
        try {
          validateConfigStream(latestServerYaml);
        } catch (error) {
          showNotification(
            t('config_management.visual_mode_latest_yaml_invalid', {
              message:
                error instanceof Error
                  ? error.message
                  : t('config_management.visual_mode_save_blocked'),
            }),
            'error'
          );
          return;
        }
      }

      // Generated source merges visual edits onto fresh YAML; actual source edits bypass
      // YAML serialization. The visible mode determines the wire protocol, not edit origin.
      const nextMergedYaml = recoveryRequired
        ? recoverVisualDraft(latestServerYaml)
        : buildConfigSaveDraft(
            latestServerYaml,
            content,
            sourceDirty,
            mode,
            applyVisualChangesToYaml
          );

      // In visual-origin saves, applyVisualChangesToYaml re-serializes YAML via parseDocument → toString,
      // which may reformat comments/whitespace. Normalize the server YAML through the same pipeline
      // so the diff only shows actual value changes, not cosmetic reformatting.
      let diffOriginal = latestServerYaml;
      if (!sourceDirty) {
        diffOriginal = normalizeYamlForVisualDiff(latestServerYaml);
      }

      const nextPlan =
        mode === 'visual' ? buildConfigPatch(latestServerYaml, nextMergedYaml) : null;
      if (nextPlan ? !hasConfigPatchChanges(nextPlan) : diffOriginal === nextMergedYaml) {
        setSourceDirty(false);
        setContent(latestServerYaml);
        setServerYaml(latestServerYaml);
        setMergedYaml(nextMergedYaml);
        setPreviewServerYaml(latestServerYaml);
        loadVisualValuesFromYaml(latestServerYaml);
        showNotification(t('config_management.diff.no_changes'), 'info');
        return;
      }

      setServerYaml(diffOriginal);
      setMergedYaml(nextMergedYaml);
      setPreviewServerYaml(latestServerYaml);
      setPreviewMode(mode);
      setPreviewPlan(nextPlan);
      previewEtag.current = etag;
      previewRevision.current = operation.revision;
      setDiffModalOpen(true);
    } catch (err: unknown) {
      if (!operation.isCurrent()) return;
      const message = configSaveErrorMessage(err, t);
      showNotification(`${t('notification.save_failed')}: ${message}`, 'error');
    } finally {
      if (operation.isCurrent()) setSaving(false);
    }
  }, [
    applyVisualChangesToYaml,
    beginOperation,
    diffModalOpen,
    saving,
    content,
    sourceDirty,
    recoveryRequired,
    recoverVisualDraft,
    loadVisualValuesFromYaml,
    mode,
    showNotification,
    t,
    visualParseError,
  ]);

  /** Visual-to-source sync materializes current field values without counting as a source edit. */
  const syncContentFromVisual = useCallback((value: string) => {
    setContent(value);
  }, []);

  /** Source editor onChange: store content and record a real source draft. */
  const handleChange = useCallback((value: string) => {
    setContent(value);
    setSourceDirty(true);
  }, []);

  const handleReload = useCallback(() => {
    if (saving) return;
    if (!isDirty) {
      void loadConfig();
      return;
    }

    showConfirmation({
      title: t('common.unsaved_changes_title'),
      message: t('config_management.reload_confirm_message'),
      confirmText: t('config_management.reload'),
      cancelText: t('common.cancel'),
      variant: 'danger',
      onConfirm: async () => {
        await loadConfig();
      },
    });
  }, [isDirty, saving, loadConfig, showConfirmation, t]);

  /** Restore the last successfully loaded server YAML without another request. */
  const handleDiscard = useCallback(() => {
    if (!isDirty) return;
    if (recoveryRequired) {
      handleReload();
      return;
    }

    showConfirmation({
      title: t('common.unsaved_changes_title'),
      message: t('config_management.discard_confirm_message'),
      confirmText: t('config_management.actions.discard'),
      cancelText: t('common.cancel'),
      variant: 'danger',
      onConfirm: () => {
        setContent(previewServerYaml);
        setSourceDirty(false);
        setDiffModalOpen(false);
        setServerYaml(previewServerYaml);
        setMergedYaml(previewServerYaml);
        loadVisualValuesFromYaml(previewServerYaml);
      },
    });
  }, [
    handleReload,
    isDirty,
    loadVisualValuesFromYaml,
    previewServerYaml,
    recoveryRequired,
    showConfirmation,
    t,
  ]);

  const closeDiff = useCallback(() => setDiffModalOpen(false), []);

  return {
    content,
    syncContentFromVisual,
    loading,
    saving,
    recoveryRequired,
    error,
    sourceDirty,
    isDirty,
    diffModalOpen,
    serverYaml,
    mergedYaml,
    loadConfig,
    adoptServerChange,
    handleSave,
    handleConfirmSave,
    handleChange,
    handleReload,
    handleDiscard,
    closeDiff,
  };
}
