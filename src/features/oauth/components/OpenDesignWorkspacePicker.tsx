import { useTranslation } from 'react-i18next';
import { IconCheck, IconLoader2 } from '@/components/ui/icons';
import type {
  OpenDesignWorkspaceOption,
  OpenDesignWorkspaceWindow,
} from '@/services/api/oauth';
import styles from './OpenDesignWorkspacePicker.module.scss';

export interface OpenDesignWorkspacePickerProps {
  email?: string;
  name?: string;
  workspaces: OpenDesignWorkspaceOption[];
  selectedIds: string[];
  submitting?: boolean;
  error?: string;
  onToggle: (workspaceId: string) => void;
  onSelectAll: (selected: boolean) => void;
}

export interface OpenDesignWorkspaceFooterProps {
  workspaces: OpenDesignWorkspaceOption[];
  selectedIds: string[];
  submitting?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

const numberFormat = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

function formatCredits(value: number): string {
  return numberFormat.format(Math.max(0, Math.round(value)));
}

function formatUsd(raw?: string): string | null {
  if (!raw) return null;
  const parsed = Number.parseFloat(raw);
  if (!Number.isFinite(parsed)) return null;
  const normalized = Math.abs(parsed) < 0.005 ? 0 : parsed;
  if (normalized < 0) return `-$${Math.abs(normalized).toFixed(2)}`;
  return `$${normalized.toFixed(2)}`;
}

function windowLabel(
  win: OpenDesignWorkspaceWindow,
  t: ReturnType<typeof useTranslation>['t']
): string {
  if (win.id === 'opendesign-five-hour') return t('opendesign_quota.five_hour');
  if (win.id === 'opendesign-weekly') return t('opendesign_quota.weekly');
  return win.id;
}

function summarizeWorkspaceSelection(
  workspaces: OpenDesignWorkspaceOption[],
  selectedIds: string[]
) {
  const selectedSet = new Set(selectedIds);
  let addCount = 0;
  let keepCount = 0;
  let removeCount = 0;
  for (const ws of workspaces) {
    const selected = selectedSet.has(ws.workspace_id);
    if (selected) {
      if (ws.already_added) keepCount += 1;
      else addCount += 1;
    } else if (ws.already_added) {
      removeCount += 1;
    }
  }
  return {
    addCount,
    keepCount,
    selectedCount: addCount + keepCount,
    removeCount,
  };
}

export function OpenDesignWorkspacePicker({
  email,
  name,
  workspaces,
  selectedIds,
  submitting,
  error,
  onToggle,
  onSelectAll,
}: OpenDesignWorkspacePickerProps) {
  const { t } = useTranslation();
  const selectedSet = new Set(selectedIds);
  const allSelected = workspaces.length > 0 && selectedIds.length === workspaces.length;

  return (
    <div className={styles.root}>
      <div className={styles.headerRow}>
        <div className={styles.accountBlock}>
          <div className={styles.title}>{t('auth_login.opendesign_select_workspace_title')}</div>
          <p className={styles.subtitle}>
            {email
              ? t('auth_login.opendesign_select_workspace_account', {
                  account: name ? `${name} (${email})` : email,
                })
              : t('auth_login.opendesign_select_workspace_hint')}
          </p>
        </div>
        {workspaces.length > 1 && (
          <button
            type="button"
            className={styles.selectAllBtn}
            disabled={submitting}
            onClick={() => onSelectAll(!allSelected)}
          >
            {allSelected
              ? t('auth_login.opendesign_deselect_all')
              : t('auth_login.opendesign_select_all')}
          </button>
        )}
      </div>

      {error && (
        <div className={styles.alert} role="alert">
          {error}
        </div>
      )}

      <div
        className={styles.list}
        role="group"
        aria-label={t('auth_login.opendesign_select_workspace_title')}
      >
        {workspaces.map((ws) => {
          const checked = selectedSet.has(ws.workspace_id);
          const willRemove = Boolean(ws.already_added && !checked);
          const tierKey = ws.tier?.trim().toLowerCase() ?? '';
          const planLabel = tierKey
            ? t(`opendesign_quota.plan_${tierKey}`, { defaultValue: tierKey.toUpperCase() })
            : t('auth_login.opendesign_plan_payg');
          const usd = formatUsd(ws.balance_usd);
          const windows = ws.windows ?? [];

          return (
            <label
              key={ws.workspace_id}
              className={styles.card}
              data-selected={checked ? 'true' : 'false'}
              data-removing={willRemove ? 'true' : 'false'}
            >
              <input
                type="checkbox"
                className={styles.checkboxInput}
                checked={checked}
                disabled={submitting}
                onChange={() => onToggle(ws.workspace_id)}
              />
              <span className={styles.checkboxBox} aria-hidden="true">
                {checked && <IconCheck size={12} />}
              </span>
              <span className={styles.cardBody}>
                <span className={styles.cardTop}>
                  <span className={styles.nameGroup}>
                    <span className={styles.wsName}>{ws.workspace_name || ws.workspace_id}</span>
                    {ws.workspace_type && (
                      <span className={styles.metaBadge}>
                        {ws.workspace_type === 'personal'
                          ? t('auth_login.opendesign_workspace_personal')
                          : t('auth_login.opendesign_workspace_team')}
                      </span>
                    )}
                    {ws.is_default && (
                      <span className={styles.metaBadge}>
                        {t('auth_login.opendesign_workspace_default')}
                      </span>
                    )}
                    {ws.already_added && checked && (
                      <span className={styles.addedBadge}>
                        {t('auth_login.opendesign_workspace_already_added')}
                      </span>
                    )}
                    {willRemove && (
                      <span className={styles.removeBadge}>
                        {t('auth_login.opendesign_workspace_will_remove')}
                      </span>
                    )}
                  </span>
                  <span className={styles.planPill} data-tier={tierKey || 'payg'}>
                    {planLabel}
                  </span>
                </span>

                {(windows.length > 0 || usd !== null) && (
                  <span className={styles.metrics}>
                    {windows.map((win) => {
                      const remaining = Math.max(0, win.limit_credits - win.used_credits);
                      const pct = Math.max(0, Math.min(100, win.remaining_percent));
                      const percentLabel = `${Math.round(pct)}%`;
                      const creditsTitle = t('opendesign_quota.remaining_credits', {
                        remaining: formatCredits(remaining),
                        limit: formatCredits(win.limit_credits),
                      });
                      return (
                        <span key={win.id} className={styles.metricItem} title={creditsTitle}>
                          <span className={styles.metricHead}>
                            <span className={styles.metricLabel}>{windowLabel(win, t)}</span>
                            <span className={styles.metricValue}>{percentLabel}</span>
                          </span>
                          <span className={styles.barTrack} aria-hidden="true">
                            <span
                              className={styles.barFill}
                              style={{ width: `${pct.toFixed(1)}%` }}
                              data-low={pct <= 20 ? 'true' : 'false'}
                            />
                          </span>
                        </span>
                      );
                    })}
                    {usd !== null && (
                      <span className={styles.walletRow}>
                        <span className={styles.metricLabel}>
                          {t('opendesign_quota.wallet_label')}
                        </span>
                        <span className={styles.metricValue}>{usd}</span>
                      </span>
                    )}
                  </span>
                )}

                <span className={styles.wsId}>{ws.workspace_id}</span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

export function OpenDesignWorkspaceFooter({
  workspaces,
  selectedIds,
  submitting,
  onCancel,
  onConfirm,
}: OpenDesignWorkspaceFooterProps) {
  const { t } = useTranslation();
  const { addCount, keepCount, selectedCount, removeCount } = summarizeWorkspaceSelection(
    workspaces,
    selectedIds
  );
  const canConfirm = selectedCount > 0 || removeCount > 0;
  const destructiveOnly = selectedCount === 0 && removeCount > 0;

  let confirmLabel: string;
  if (destructiveOnly) {
    confirmLabel = t('auth_login.opendesign_remove_workspaces', { count: removeCount });
  } else if (removeCount > 0) {
    confirmLabel = t('auth_login.opendesign_save_and_remove_workspaces', {
      save: selectedCount,
      remove: removeCount,
    });
  } else if (addCount === 0 && keepCount > 0) {
    confirmLabel = t('auth_login.opendesign_update_workspaces', { count: keepCount });
  } else if (addCount > 0 && keepCount > 0) {
    confirmLabel = t('auth_login.opendesign_save_workspaces', { count: selectedCount });
  } else {
    confirmLabel = t('auth_login.opendesign_add_workspaces', { count: selectedCount });
  }

  return (
    <div className={styles.footer}>
      <button type="button" className={styles.cancelBtn} onClick={onCancel} disabled={submitting}>
        {t('common.cancel')}
      </button>
      <button
        type="button"
        className={styles.confirmBtn}
        data-destructive={destructiveOnly ? 'true' : 'false'}
        onClick={onConfirm}
        disabled={submitting || !canConfirm}
      >
        {submitting && <IconLoader2 size={14} className={styles.spinning} aria-hidden="true" />}
        {confirmLabel}
      </button>
    </div>
  );
}
