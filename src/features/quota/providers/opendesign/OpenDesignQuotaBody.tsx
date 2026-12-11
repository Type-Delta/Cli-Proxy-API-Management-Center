/** OpenDesign quota render body: fixed five-hour/weekly meters plus plan and wallet metadata. */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { OpenDesignQuotaState } from '@/types';
import { buildResetDisplay } from '@/utils/quota';
import { useNow } from '@/hooks/useNow';
import { QuotaMeter } from '../../components/QuotaMeter';
import { QuotaResetLabel } from '../../components/QuotaResetLabel';
import { collectQuotaRowInstants, pickUrgentRowId } from '../../resetSchedule';
import { quotaWindowTitle } from '../../windowGating';
import { quotaReserveTooltip } from '../../quotaReserve';
import { buildQuotaRowTitle, type QuotaBodyProps } from '../../types';

const formatCredits = (value: number | null): string =>
  value === null ? '--' : new Intl.NumberFormat(undefined).format(value);

const formatBalance = (value: number | null): string =>
  value === null
    ? '--'
    : new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD' }).format(value);

export function OpenDesignQuotaBody({
  quota,
  classes,
  credential,
  quotaReserves,
  quotaReserveHits,
}: QuotaBodyProps<OpenDesignQuotaState>) {
  const { t, i18n } = useTranslation();
  const now = useNow();
  const soonestRowId = useMemo(
    () => pickUrgentRowId(collectQuotaRowInstants('opendesign', quota), now),
    [quota, now]
  );
  const windows = quota.windows ?? [];
  const tier = quota.tier;
  const plan = tier ? t(`opendesign_quota.plan_${tier}`) : t('opendesign_quota.plan_unknown');

  if (!quota.planEligible || windows.length === 0) {
    return (
      <div className={classes.quotaArea}>
        <div className={classes.quotaMessage}>{t('opendesign_quota.no_plan')}</div>
      </div>
    );
  }

  return (
    <>
      <div className={classes.metaColumn}>
        <div className={classes.planMeta}>
          <span className={classes.planMetaItem}>
            <span className={classes.planMetaLabel}>{t('opendesign_quota.plan_label')}</span>
            <span className={classes.planMetaValue}>{plan}</span>
          </span>
          <span className={classes.planMetaItem}>
            <span className={classes.planMetaLabel}>{t('opendesign_quota.wallet_label')}</span>
            <span className={classes.planMetaValue}>{formatBalance(quota.balanceUsd ?? null)}</span>
          </span>
        </div>
      </div>
      <div className={classes.quotaArea}>
        {windows.map((row, index) => {
          const used = row.usedPercent;
          const remaining = used === null ? null : Math.max(0, Math.min(100, 100 - used));
          const percentLabel = remaining === null ? '--' : `${Math.round(remaining)}%`;
          const creditsLabel = t('opendesign_quota.remaining_credits', {
            remaining: formatCredits(row.remaining),
            limit: formatCredits(row.limit),
          });
          const resetDisplay = buildResetDisplay(null, row.resetAtMs, now, i18n.resolvedLanguage);
          const soon = row.id === soonestRowId;

          return (
            <div
              key={row.id}
              className={classes.quotaRow}
              title={buildQuotaRowTitle(credential, {
                label: t(row.labelKey),
                remaining: percentLabel,
                resetAbsolute: resetDisplay?.absolute,
                resetRelative: resetDisplay?.relativeFull,
                resetAtMs: row.resetAtMs,
                plan,
                hint: [
                  creditsLabel,
                  quotaWindowTitle(t, {
                    soon,
                    disabled: row.disabled,
                    reserveLocked: row.reserveLocked,
                  }),
                ]
                  .filter(Boolean)
                  .join(' · '),
                reserve: quotaReserveTooltip(
                  t,
                  quotaReserves?.[row.id],
                  quotaReserveHits?.[row.id],
                  i18n.resolvedLanguage
                ),
              })}
            >
              <div className={classes.quotaRowHeader}>
                <span className={classes.quotaModel}>{t(row.labelKey)}</span>
                <div className={classes.quotaMeta}>
                  <span className={classes.quotaPercent} title={creditsLabel}>
                    {percentLabel}
                  </span>
                  {resetDisplay && (
                    <QuotaResetLabel display={resetDisplay} classes={classes} soon={soon} />
                  )}
                </div>
              </div>
              <QuotaMeter
                percent={remaining}
                classes={classes}
                index={index}
                disabled={row.disabled}
                reservePercent={quotaReserves?.[row.id]}
              />
            </div>
          );
        })}
      </div>
    </>
  );
}
