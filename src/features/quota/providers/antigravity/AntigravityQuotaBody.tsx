/**
 * Antigravity quota body: the plan chip and one level bar per bucket, laid out like the
 * Claude/Codex rows (`5-hour limit · Gemini models`). Buckets in one group gate each other,
 * and reserves stripe or lock the bars the same way as on the other providers.
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { AntigravityQuotaState, AntigravityQuotaSubscription } from '@/types';
import { buildResetDisplay } from '@/utils/quota';
import { useNow } from '@/hooks/useNow';
import { QuotaMeter } from '../../components/QuotaMeter';
import { QuotaResetLabel } from '../../components/QuotaResetLabel';
import { planValueClassForTier, resolveAntigravityCardTier } from '../../cardTier';
import { collectQuotaRowInstants, pickUrgentRowId } from '../../resetSchedule';
import { quotaWindowTitle } from '../../windowGating';
import { quotaReserveTooltip } from '../../quotaReserve';
import { buildQuotaRowTitle, type QuotaBodyProps } from '../../types';
import { antigravityWindowLabel, resolveAntigravityGroupModels } from './labels';

const getAntigravityPlanLabel = (
  subscription: AntigravityQuotaSubscription | null | undefined,
  t: TFunction
): string | null => {
  if (!subscription) return null;
  if (subscription.plan === 'free') return t('antigravity_subscription.plan_free');
  if (subscription.plan === 'pro') return t('antigravity_subscription.plan_pro');
  if (subscription.plan === 'ultra') return t('antigravity_subscription.plan_ultra');
  if (subscription.plan === 'ultra-lite') return t('antigravity_subscription.plan_ultra_lite');
  return (
    subscription.tierName ||
    subscription.tierId ||
    (subscription.plan === 'unknown' ? t('antigravity_subscription.plan_unknown') : null)
  );
};

export function AntigravityQuotaBody({
  quota,
  classes,
  credential,
  quotaReserves,
  quotaReserveHits,
  nowMs,
}: QuotaBodyProps<AntigravityQuotaState> & { nowMs?: number }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  // Countdowns run on the upstream clock so they agree with the reset Google reports.
  const tick = useNow(nowMs === undefined);
  const now = (nowMs ?? tick) + (quota.serverTimeOffsetMs ?? 0);
  const soonestRowId = useMemo(
    () => pickUrgentRowId(collectQuotaRowInstants('antigravity', quota), now),
    [quota, now]
  );
  // Derived in buildSuccessState so withLockedReserves and the summary see the same rows.
  const windows = quota.windows ?? [];
  const planLabel = getAntigravityPlanLabel(quota.subscription, t);
  const planValueClass = planValueClassForTier(
    resolveAntigravityCardTier(quota.subscription?.plan),
    classes
  );

  return (
    <>
      {planLabel && (
        <div className={classes.metaColumn}>
          <div className={classes.planMeta}>
            <span className={classes.planMetaItem} data-quota-plan="">
              <span className={classes.planMetaLabel}>{t('antigravity_quota.plan_label')}</span>
              <span className={planValueClass}>{planLabel}</span>
            </span>
          </div>
        </div>
      )}
      <div className={classes.quotaArea}>
        {windows.length === 0 ? (
          <div className={classes.quotaMessage}>{t('antigravity_quota.empty_models')}</div>
        ) : (
          windows.map((window, index) => {
            const remaining = 100 - window.usedPercent;
            const percentLabel = `${Math.round(remaining)}%`;
            const windowLabel = antigravityWindowLabel(t, window);
            const resetDisplay = buildResetDisplay(null, window.resetAtMs, now, locale);
            const models = resolveAntigravityGroupModels(
              window.groupLabel,
              window.groupDescription
            );
            const soon = window.id === soonestRowId;

            return (
              <div
                key={window.id}
                className={classes.quotaRow}
                title={buildQuotaRowTitle(credential, {
                  label: windowLabel,
                  remaining: percentLabel,
                  resetAbsolute: resetDisplay?.absolute,
                  resetRelative: resetDisplay?.relativeFull,
                  resetAtMs: window.resetAtMs,
                  plan: planLabel,
                  hint: [
                    quotaWindowTitle(t, {
                      soon,
                      disabled: window.disabled,
                      reserveLocked: window.reserveLocked,
                    }),
                    models
                      ? t('antigravity_quota.group_models_description', {
                          models: models.join(', '),
                        })
                      : window.groupDescription,
                  ]
                    .filter(Boolean)
                    .join(' · '),
                  reserve: quotaReserveTooltip(
                    t,
                    quotaReserves?.[window.id],
                    quotaReserveHits?.[window.id],
                    locale
                  ),
                })}
              >
                <div className={classes.quotaRowHeader}>
                  <span className={classes.quotaModel}>{windowLabel}</span>
                  <div className={classes.quotaMeta}>
                    <span className={classes.quotaPercent}>{percentLabel}</span>
                    {resetDisplay && (
                      <QuotaResetLabel display={resetDisplay} classes={classes} soon={soon} />
                    )}
                  </div>
                </div>
                <QuotaMeter
                  percent={remaining}
                  classes={classes}
                  index={index}
                  disabled={window.disabled}
                  reservePercent={quotaReserves?.[window.id]}
                />
              </div>
            );
          })
        )}
      </div>
    </>
  );
}
