import { useCallback, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { useHeaderActionSlot } from '@/components/layout/headerActionSlot';
import { Button } from '@/components/ui/Button';
import { IconSlidersHorizontal } from '@/components/ui/icons';
import { Sheet } from '@/components/ui/Sheet';
import styles from '../Analytics.module.scss';

/** Phone layout for filters: a button in the floating header that opens them in a sheet. */
export function AnalyticsFilterSheet({
  activeCount,
  children,
}: {
  /** Filters in use, shown as a count on the button. */
  activeCount: number;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const headerActionSlot = useHeaderActionSlot();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const label = t('analytics.filters');
  return (
    <>
      {headerActionSlot &&
        createPortal(
          <Button
            variant="ghost"
            size="sm"
            className={styles.headerFilterButton}
            title={label}
            aria-label={activeCount > 0 ? `${label} (${activeCount})` : label}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            <IconSlidersHorizontal size={18} />
            {activeCount > 0 && (
              <span className={styles.headerFilterCount} aria-hidden="true">
                {activeCount}
              </span>
            )}
          </Button>,
          headerActionSlot
        )}
      <Sheet open={open} onClose={close} title={label} className={styles.filterSheet}>
        {children}
      </Sheet>
    </>
  );
}
