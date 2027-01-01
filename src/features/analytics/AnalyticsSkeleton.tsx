import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { CanvasLoader } from '@/components/ui/CanvasLoader';
import { Skeleton } from '@/components/ui/Skeleton';
import type { AnalyticsPageKind } from './navigation';
import styles from './Analytics.module.scss';

/** Stands in for a page until its code and data are there. Timeline is a canvas, not cards. */
export function AnalyticsSkeleton({
  kind,
  compact = false,
}: {
  kind?: AnalyticsPageKind;
  compact?: boolean;
}) {
  const { t } = useTranslation();
  if (kind === 'timeline') return <CanvasLoader label={t('analytics.timeline.loading')} />;
  return (
    <Card>
      <div className={styles.loadingState} role="status" aria-busy="true">
        <span className={styles.srOnly}>{t('common.loading')}</span>
        <Skeleton width="42%" height={18} rounded={8} />
        {!compact && (
          <div className={styles.skeletonGrid} aria-hidden="true">
            {Array.from({ length: 4 }, (_, index) => (
              <Skeleton key={index} height={92} rounded={12} />
            ))}
          </div>
        )}
        <Skeleton width="100%" height={compact ? 40 : 180} rounded={12} />
      </div>
    </Card>
  );
}
