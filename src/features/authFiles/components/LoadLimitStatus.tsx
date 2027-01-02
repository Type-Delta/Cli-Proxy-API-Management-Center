import { useTranslation } from 'react-i18next';
import {
  countLoadPoolMembers,
  countRpmPoolMembers,
  loadLimitPlanLabelKey,
  readLoadLimitStatus,
  type LoadLimitStatus as LoadLimitStatusData,
} from '@/features/quota/loadLimit';
import styles from './LoadLimitStatus.module.scss';

export type LoadLimitStatusProps = {
  file: { type?: unknown; provider?: unknown; tier?: unknown };
  status: LoadLimitStatusData;
  /** Total credentials in the concurrency pool, including this credential; defaults to one. */
  poolMemberCount?: number;
  /** Total credentials in the RPM pool, including this credential; defaults to one. */
  rpmPoolMemberCount?: number;
};

/** Compact live in-flight/RPM limit row, including shared-pool details in its tooltip. */
export function LoadLimitStatus({
  file,
  status,
  poolMemberCount = 1,
  rpmPoolMemberCount = 1,
}: LoadLimitStatusProps) {
  const { t } = useTranslation();
  const hasPool = status.pool !== '' && poolMemberCount > 1;
  const hasRpmPool = status.rpmPool !== '' && rpmPoolMemberCount > 1;
  const hasRpmLimit = status.rpmEffectiveLimit !== null && status.rpmEffectiveLimit > 0;
  const showRpm = hasRpmLimit || (status.rpmUsed !== null && status.rpmUsed > 0);
  const isDefault = status.source === 'default' || (showRpm && status.rpmSource === 'default');
  const planKey = loadLimitPlanLabelKey(file.tier);
  const usage =
    status.effectiveLimit === null || status.effectiveLimit <= 0
      ? t('auth_files.load_limit_unlimited_usage', { inFlight: status.inFlight ?? 0 })
      : t('auth_files.load_limit_usage', {
          inFlight: status.inFlight ?? 0,
          limit: status.effectiveLimit,
        });
  const rpmUsage = showRpm
    ? hasRpmLimit
      ? t('auth_files.load_rpm_usage', {
          used: status.rpmUsed ?? 0,
          limit: status.rpmEffectiveLimit ?? 0,
        })
      : t('auth_files.load_rpm_unlimited_usage', { used: status.rpmUsed ?? 0 })
    : null;
  const peers = Math.max(0, poolMemberCount - 1);
  const rpmPeers = Math.max(0, rpmPoolMemberCount - 1);
  const tooltipParts = [t('auth_files.load_limit_tooltip')];
  if (hasPool) {
    tooltipParts.push(t('auth_files.load_limit_shared_tooltip', { count: peers }));
  }
  if (hasPool && status.selfInFlight !== null) {
    tooltipParts.push(t('auth_files.load_limit_self_tooltip', { count: status.selfInFlight }));
  }
  if (showRpm) {
    tooltipParts.push(t('auth_files.load_rpm_tooltip'));
    if (hasRpmPool) {
      tooltipParts.push(t('auth_files.load_rpm_shared_tooltip', { count: rpmPeers }));
    }
    if (hasRpmPool && status.selfRpmUsed !== null) {
      tooltipParts.push(t('auth_files.load_rpm_self_tooltip', { count: status.selfRpmUsed }));
    }
  }

  return (
    <div
      className={styles.row}
      data-pool-member-count={poolMemberCount}
      data-pool={status.pool}
      data-rpm-pool-member-count={rpmPoolMemberCount}
      data-rpm-pool={status.rpmPool}
      title={tooltipParts.join(' · ')}
    >
      <span className={styles.usage}>{usage}</span>
      {rpmUsage && <span className={styles.usage}>{rpmUsage}</span>}
      {isDefault && (
        <span className={`${styles.badge} ${styles.badgeAuto}`}>
          {planKey
            ? t('auth_files.load_limit_auto_plan', { plan: t(planKey) })
            : t('auth_files.load_limit_auto')}
        </span>
      )}
      {hasPool && (
        <span className={styles.badge}>{t('auth_files.load_limit_shared', { count: peers })}</span>
      )}
      {showRpm && hasRpmPool && (!hasPool || status.rpmPool !== status.pool) && (
        <span className={styles.badge}>
          {t('auth_files.load_rpm_shared', { count: rpmPeers })}
        </span>
      )}
    </div>
  );
}

export type LoadLimitStatusFromFileProps = {
  file: Record<string, unknown>;
  files: readonly Record<string, unknown>[];
};

/** List-view convenience wrapper keeps pool accounting beside the status rendering. */
export function LoadLimitStatusFromFile({ file, files }: LoadLimitStatusFromFileProps) {
  return (
    <LoadLimitStatus
      file={file}
      status={readLoadLimitStatus(file)}
      poolMemberCount={countLoadPoolMembers(file, files)}
      rpmPoolMemberCount={countRpmPoolMembers(file, files)}
    />
  );
}
