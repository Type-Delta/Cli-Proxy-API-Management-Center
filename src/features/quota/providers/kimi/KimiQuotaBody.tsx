/**
 * Kimi quota body: official plan name and usage-window meters.
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { KimiQuotaState } from '@/types';
import { buildResetDisplay, formatKimiResetHint } from '@/utils/quota';
import { useNow } from '@/hooks/useNow';
import { planValueClassForTier, resolveKimiCardTier } from '../../cardTier';
import { QuotaMeter } from '../../components/QuotaMeter';
import { QuotaResetLabel } from '../../components/QuotaResetLabel';
import { collectQuotaRowInstants, pickUrgentRowId } from '../../resetSchedule';
import { buildQuotaRowTitle, type QuotaBodyProps } from '../../types';

export function KimiQuotaBody({ quota, classes, credential }: QuotaBodyProps<KimiQuotaState>) {
  const { t, i18n } = useTranslation();
  // Ahead of the early return below — hooks cannot be conditional.
  const now = useNow();
  const soonestRowId = useMemo(
    () => pickUrgentRowId(collectQuotaRowInstants('kimi', quota), now),
    [quota, now]
  );
  const rows = quota.rows ?? [];

  return (
    <>
      <div className={classes.metaColumn}>
        <div className={classes.planMeta}>
          <span className={classes.planMetaItem} data-quota-plan="">
            <span className={classes.planMetaLabel}>{t('kimi_quota.plan_label')}</span>
            <span className={planValueClassForTier(resolveKimiCardTier(quota.planName), classes)}>
              {quota.planName || t('kimi_quota.plan_unknown')}
            </span>
          </span>
        </div>
      </div>
      <div className={classes.quotaArea}>
        {rows.length === 0 && (
          <div className={classes.quotaMessage}>{t('kimi_quota.empty_data')}</div>
        )}
        {rows.map((row, index) => {
          const limit = row.limit;
          const used = row.used;
          const remaining =
            limit > 0
              ? Math.max(0, Math.min(100, Math.round(((limit - used) / limit) * 100)))
              : used > 0
                ? 0
                : null;
          const percentLabel = remaining === null ? '--' : `${remaining}%`;
          const rowLabel = row.labelKey
            ? t(row.labelKey, (row.labelParams ?? {}) as Record<string, string | number>)
            : (row.label ?? '');
          const resetDisplay = buildResetDisplay(
            row.resetAtMs == null ? formatKimiResetHint(t, row.resetHint) : null,
            row.resetAtMs,
            now,
            i18n.resolvedLanguage
          );
          const soon = row.id === soonestRowId;

          return (
            <div
              key={row.id}
              className={classes.quotaRow}
              title={buildQuotaRowTitle(credential, {
                label: rowLabel,
                remaining: percentLabel,
                resetAbsolute: resetDisplay?.absolute,
                resetRelative: resetDisplay?.relativeFull,
                resetAtMs: row.resetAtMs,
                hint: soon ? t('quota_management.soonest_row_hint') : undefined,
              })}
            >
              <div className={classes.quotaRowHeader}>
                <span className={classes.quotaModel}>{rowLabel}</span>
                <div className={classes.quotaMeta}>
                  <span className={classes.quotaPercent}>{percentLabel}</span>
                  {resetDisplay && (
                    <QuotaResetLabel display={resetDisplay} classes={classes} soon={soon} />
                  )}
                </div>
              </div>
              <QuotaMeter percent={remaining} classes={classes} index={index} />
            </div>
          );
        })}
      </div>
    </>
  );
}
