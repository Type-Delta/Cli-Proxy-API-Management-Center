import { useTranslation } from 'react-i18next';
import {
  countLoadPoolMembers,
  loadLimitPlanLabelKey,
  readLoadLimitStatus,
  type LoadLimitStatus as LoadLimitStatusData,
} from '@/features/quota/loadLimit';
import styles from './LoadLimitStatus.module.scss';

export type LoadLimitStatusProps = {
  file: { type?: unknown; provider?: unknown; tier?: unknown };
  status: LoadLimitStatusData;
  /** Total credentials in the pool, including this credential; defaults to one. */
  poolMemberCount?: number;
};

/** Compact live in-flight/limit row, including the shared-pool explanation in its tooltip. */
export function LoadLimitStatus({ file, status, poolMemberCount = 1 }: LoadLimitStatusProps) {
  const { t } = useTranslation();
  const hasPool = status.pool !== '' && poolMemberCount > 1;
  const isDefault = status.source === 'default';
  const planKey = loadLimitPlanLabelKey(file.tier);
  const usage =
    status.effectiveLimit === null
      ? t('auth_files.load_limit_unlimited_usage', { inFlight: status.inFlight ?? 0 })
      : t('auth_files.load_limit_usage', {
          inFlight: status.inFlight ?? 0,
          limit: status.effectiveLimit,
        });
  const peers = Math.max(0, poolMemberCount - 1);
  const tooltipParts = [t('auth_files.load_limit_tooltip')];
  if (hasPool) {
    tooltipParts.push(t('auth_files.load_limit_shared_tooltip', { count: peers }));
  }
  if (hasPool && status.selfInFlight !== null) {
    tooltipParts.push(t('auth_files.load_limit_self_tooltip', { count: status.selfInFlight }));
  }

  return (
    <div
      className={styles.row}
      data-pool-member-count={poolMemberCount}
      data-pool={status.pool}
      title={tooltipParts.join(' · ')}
    >
      <span className={styles.usage}>{usage}</span>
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
    />
  );
}
