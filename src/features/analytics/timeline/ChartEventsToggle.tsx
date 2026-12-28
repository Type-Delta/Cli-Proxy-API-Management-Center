import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import type { useChartEvents } from './useChartEvents';

export function ChartEventsToggle({
  hasEvents,
  visible,
  toggle,
}: Pick<ReturnType<typeof useChartEvents>, 'hasEvents' | 'visible' | 'toggle'>) {
  const { t } = useTranslation();
  if (!hasEvents) return null;
  return (
    <Button
      variant={visible ? 'secondary' : 'ghost'}
      size="sm"
      aria-pressed={visible}
      onClick={toggle}
    >
      {t('analytics.timeline.markers.events', { defaultValue: 'Events' })}
    </Button>
  );
}
