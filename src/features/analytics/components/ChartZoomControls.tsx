import { useEffect } from 'react';
import type { EChartsType } from 'echarts/core';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconMinus, IconPlus, IconRefreshCw } from '@/components/ui/icons';
import { bindChartZoomInteractions, resetChartZoom, scaleChartZoom } from './chartZoom';
import styles from './ChartZoomControls.module.scss';

export function ChartZoomControls({ chart }: { chart: EChartsType | null }) {
  const { t } = useTranslation();
  useEffect(() => {
    if (!chart) return;
    return bindChartZoomInteractions(chart);
  }, [chart]);
  return (
    <div className={styles.controls} role="group" aria-label={t('analytics.benchmarks.chart_zoom')}>
      <Button
        className={styles.button}
        variant="ghost"
        size="sm"
        type="button"
        icon={<IconPlus size={14} />}
        aria-label={t('analytics.benchmarks.zoom_in')}
        title={t('analytics.benchmarks.zoom_in')}
        disabled={!chart}
        onClick={() => chart && scaleChartZoom(chart, 0.8)}
      />
      <Button
        className={styles.button}
        variant="ghost"
        size="sm"
        type="button"
        icon={<IconMinus size={14} />}
        aria-label={t('analytics.benchmarks.zoom_out')}
        title={t('analytics.benchmarks.zoom_out')}
        disabled={!chart}
        onClick={() => chart && scaleChartZoom(chart, 1.25)}
      />
      <Button
        className={styles.button}
        variant="ghost"
        size="sm"
        type="button"
        icon={<IconRefreshCw size={14} />}
        aria-label={t('analytics.benchmarks.zoom_reset')}
        title={t('analytics.benchmarks.zoom_reset')}
        disabled={!chart}
        onClick={() => chart && resetChartZoom(chart)}
      />
    </div>
  );
}
