import {
  IconBan,
  IconCheckCircle2,
  IconLayers,
  IconRoute,
  IconTimer,
} from '@/components/ui/icons';
import type { ModelStatusVisualKind } from './modelsWorkbenchModel';
import styles from './ModelsPage.module.scss';

export function ModelStatusIcon({
  kind,
  size = 13,
}: {
  kind: ModelStatusVisualKind;
  size?: number;
}) {
  switch (kind) {
    case 'excluded':
      return (
        <span className={`${styles.statusIcon} ${styles.statusIconInactive}`} aria-hidden="true">
          <IconBan size={size} />
        </span>
      );
    case 'alias':
      return (
        <span className={`${styles.statusIcon} ${styles.statusIconAlias}`} aria-hidden="true">
          <IconRoute size={size} />
        </span>
      );
    case 'multi_provider':
      return (
        <span className={`${styles.statusIcon} ${styles.statusIconQuota}`} aria-hidden="true">
          <IconLayers size={size} />
        </span>
      );
    case 'cooldown':
      return (
        <span className={`${styles.statusIcon} ${styles.statusIconQuota}`} aria-hidden="true">
          <IconTimer size={size} />
        </span>
      );
    default:
      return (
        <span className={`${styles.statusIcon} ${styles.statusIconDirect}`} aria-hidden="true">
          <IconCheckCircle2 size={size} />
        </span>
      );
  }
}
