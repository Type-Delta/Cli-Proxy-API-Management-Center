import type { ComponentType } from 'react';
import {
  IconBan,
  IconCheckCircle2,
  IconCircleDashed,
  IconLayers,
  IconRoute,
  IconSplit,
  IconTimer,
} from '@/components/ui/icons';
import { STATUS_COLORS, type ModelStatusVisualKind } from './modelsWorkbenchModel';
import styles from './ModelsPage.module.scss';

const ICONS: Record<ModelStatusVisualKind, ComponentType<{ size?: number }>> = {
  direct: IconCheckCircle2,
  alias: IconRoute,
  cooldown: IconTimer,
  excluded: IconBan,
  missing: IconCircleDashed,
  mixed: IconSplit,
  multi_provider: IconLayers,
};

export function ModelStatusIcon({
  kind,
  size = 13,
}: {
  kind: ModelStatusVisualKind;
  size?: number;
}) {
  const Icon = ICONS[kind];
  return (
    <span className={styles.statusIcon} style={{ color: STATUS_COLORS[kind] }} aria-hidden="true">
      <Icon size={size} />
    </span>
  );
}
