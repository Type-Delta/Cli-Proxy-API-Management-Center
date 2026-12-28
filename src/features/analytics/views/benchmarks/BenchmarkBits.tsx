import type { BenchmarkAssessment } from '@/types';
import { useTranslation } from 'react-i18next';
import { IconAlertTriangle } from '@/components/ui/icons';
import { Tooltip } from '@/components/ui/Tooltip';
import { resolveModelLogo } from '../leaderboard/mascots';
import { formatRate } from './benchmarkCharts';
import { passRate, suiteName, type ModelSummary } from './benchmarkModel';
import styles from './Benchmarks.module.scss';

export function ModelLogo({ model, size = 18 }: { model: string; size?: number }) {
  const logo = resolveModelLogo(model);
  if (!logo) return <span className={styles.logoFallback} style={{ width: size, height: size }} />;
  return (
    <>
      <img
        src={logo.src}
        width={size}
        height={size}
        alt=""
        className={logo.darkSrc ? styles.logoLight : undefined}
      />
      {logo.darkSrc && (
        <img src={logo.darkSrc} width={size} height={size} alt="" className={styles.logoDark} />
      )}
    </>
  );
}

const ASSESSMENT_CLASS: Record<BenchmarkAssessment['status'], string> = {
  collecting: styles.badgeNeutral,
  normal: styles.badgeGood,
  watch: styles.badgeWarn,
  drop: styles.badgeBad,
};

/** Shows a model's most serious status; the tooltip lists the efforts that have it. */
export function AssessmentBadge({ summary }: { summary: ModelSummary }) {
  const { t } = useTranslation();
  const { status, statusEfforts, effortCount, benching, outdated } = summary;
  if (benching) {
    return (
      <Tooltip
        pinOnClick
        content={
          <span className={styles.badgeTip}>
            {t('analytics.benchmarks.status_benching_hint', {
              efforts: benching.finishedEfforts,
              effortTotal: benching.effortCount,
              tasks: benching.finishedTasks,
              taskTotal: benching.totalTasks,
            })}
          </span>
        }
      >
        <span className={`${styles.badge} ${styles.badgeWarn}`} tabIndex={0}>
          <IconAlertTriangle size={12} aria-hidden />
          {t('analytics.benchmarks.status_benching')}
        </span>
      </Tooltip>
    );
  }
  if (outdated) {
    return (
      <span
        className={`${styles.badge} ${styles.badgeNeutral}`}
        title={t('analytics.benchmarks.status_outdated_hint', {
          setup: t('analytics.benchmarks.setup_name', {
            suite: suiteName(outdated),
            n: outdated.task_count,
          }),
        })}
      >
        {t('analytics.benchmarks.status_outdated')}
      </span>
    );
  }
  const detail = statusEfforts
    .flatMap(({ target, assessment }) => {
      const { baseline, recent, sets_needed: needed } = assessment;
      const text =
        status === 'collecting'
          ? t('analytics.benchmarks.status_collecting_hint', { n: needed ?? 0 })
          : baseline && recent
            ? t('analytics.benchmarks.status_hint', {
                recent: formatRate(passRate(recent)),
                baseline: formatRate(passRate(baseline)),
              })
            : null;
      return text ? [`${target.effort}: ${text}`] : [];
    })
    .join('\n');
  const label = status === 'drop' && statusEfforts.length < effortCount ? 'partial_drop' : status;
  return (
    <span className={`${styles.badge} ${ASSESSMENT_CLASS[status]}`} title={detail || undefined}>
      {t(`analytics.benchmarks.status_${label}`)}
    </span>
  );
}
