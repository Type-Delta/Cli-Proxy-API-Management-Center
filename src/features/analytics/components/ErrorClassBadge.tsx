import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import {
  IconAppWindow,
  IconCircleDashed,
  IconCloud,
  IconHistory,
  IconServer,
  type IconProps,
} from '@/components/ui/icons';
import {
  errorClassCategoryLabel,
  errorClassColor,
  errorClassExplanation,
  errorClassInfo,
  errorClassLabel,
  errorSubclassLabel,
} from '../errorClass';
import styles from './ErrorClassBadge.module.scss';

const ICONS: Record<string, ComponentType<IconProps>> = {
  client: IconAppWindow,
  cpa: IconServer,
  provider: IconCloud,
  cached: IconHistory,
};

/** Stands in for the category name, so it carries that name for assistive tech. */
export function ErrorClassIcon({ category, size = 14 }: { category: string; size?: number }) {
  const { t } = useTranslation();
  const Icon = ICONS[category] ?? IconCircleDashed;
  return (
    <Icon
      size={size}
      role="img"
      aria-hidden={undefined}
      aria-label={errorClassCategoryLabel(category, t)}
      style={{ flex: 'none', color: errorClassColor(category) }}
    />
  );
}

export function ErrorClassBadge({
  value,
  explain = true,
}: {
  value: string | null | undefined;
  /** Off where the explanation is already on the page. */
  explain?: boolean;
}) {
  const { t } = useTranslation();
  const info = errorClassInfo(value);
  if (!info) return <span>—</span>;
  return (
    <span
      className={styles.badge}
      title={
        explain ? `${errorClassLabel(value, t)}: ${errorClassExplanation(value, t)}` : undefined
      }
    >
      <ErrorClassIcon category={info.category} />
      <span>{errorSubclassLabel(value, t)}</span>
    </span>
  );
}
