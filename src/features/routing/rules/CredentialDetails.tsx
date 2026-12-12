import { useTranslation } from 'react-i18next';
import { providerLabel } from '@/features/dashboard/utils';
import { cooldownReasonKey } from '@/features/authFiles/cooldowns';
import type { RoutingCredential } from '@/types/routing';
import {
  CREDENTIAL_STATE_KEYS,
  readableCredentialMessage,
  type RoutingCredentialState,
} from './logic';
import styles from './SectionRouting.module.scss';

const KEY = 'config_management.visual.sections.routing.';
const MAX_COOLDOWNS = 3;

/** Clock time plus a short relative hint, e.g. "11:09 AM (in 3 min)". */
function formatMoment(value: string, locale: string | undefined, now = Date.now()) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  const sameDay = new Date(now).toDateString() === date.toDateString();
  const clock = new Intl.DateTimeFormat(locale, {
    ...(sameDay ? {} : { month: 'short', day: 'numeric' }),
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
  const minutes = Math.round((date.getTime() - now) / 60_000);
  if (Math.abs(minutes) >= 60 * 24) return clock;
  const relative = new Intl.RelativeTimeFormat(locale, { numeric: 'auto', style: 'short' });
  const hint =
    Math.abs(minutes) < 60
      ? relative.format(minutes, 'minute')
      : relative.format(Math.round(minutes / 60), 'hour');
  return `${clock} (${hint})`;
}

/**
 * Tooltip body for a priority-tier chip: identity, routing settings and traffic
 * counts, then whatever explains an error, cooldown or disablement.
 */
export function CredentialDetails({
  credential,
  state,
}: {
  credential: RoutingCredential;
  state: RoutingCredentialState;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const detail = credential.detail;
  const message = readableCredentialMessage(detail?.statusMessage || detail?.errorMessage);
  // CPA reports some quota reasons as cooldown codes ("quota"); translate those.
  const rawQuotaReason = readableCredentialMessage(detail?.quotaReason);
  const quotaReason = /^[a-z_]+$/.test(rawQuotaReason)
    ? t(cooldownReasonKey(rawQuotaReason))
    : rawQuotaReason;
  const cooldowns = credential.cooldowns ?? [];
  const errorParts = [
    detail?.errorHttpStatus ? `HTTP ${detail.errorHttpStatus}` : '',
    detail?.errorCode ?? '',
  ].filter(Boolean);
  const hasProblem =
    state !== 'usable' ||
    Boolean(message || errorParts.length || detail?.unavailable || detail?.requiresSignIn);

  return (
    <div className={styles.credentialTip}>
      <div className={styles.credentialTipHead}>
        <span className={styles.credentialTipName}>{credential.label || credential.id}</span>
        <span className={`${styles.credentialTipState} ${styles[`credentialTipState_${state}`]}`}>
          {t(CREDENTIAL_STATE_KEYS[state])}
        </span>
      </div>
      <div className={styles.credentialTipSub}>
        {providerLabel(credential.provider, credential.provider)} ·{' '}
        {t(credential.kind === 'api-key' ? `${KEY}detail_kind_api_key` : `${KEY}detail_kind_oauth`)}
      </div>

      <dl className={styles.credentialTipList}>
        {credential.keyLabel && (
          <>
            <dt>{t(`${KEY}detail_key_label`)}</dt>
            <dd>{credential.keyLabel}</dd>
          </>
        )}
        {detail?.account && (
          <>
            <dt>{t(`${KEY}detail_account`)}</dt>
            <dd>{detail.account}</dd>
          </>
        )}
        {detail?.baseUrl && (
          <>
            <dt>{t(`${KEY}detail_endpoint`)}</dt>
            <dd>{detail.baseUrl}</dd>
          </>
        )}
        <dt>{t(`${KEY}detail_weight`)}</dt>
        <dd>
          {credential.weight}
          {credential.prefix ? ` · ${t(`${KEY}detail_prefix`)} ${credential.prefix}` : ''}
        </dd>
        {detail && (
          <>
            <dt>{t(`${KEY}detail_requests`)}</dt>
            <dd>
              {t(`${KEY}detail_requests_value`, {
                success: detail.success,
                failed: detail.failed,
              })}
            </dd>
          </>
        )}
        {detail?.lastRefresh && (
          <>
            <dt>{t(`${KEY}detail_last_refresh`)}</dt>
            <dd>{formatMoment(detail.lastRefresh, locale)}</dd>
          </>
        )}
      </dl>

      {hasProblem && (
        <div className={styles.credentialTipProblem}>
          {errorParts.length > 0 && (
            <div className={styles.credentialTipError}>
              {t(`${KEY}detail_error`)}: {errorParts.join(' · ')}
            </div>
          )}
          {message && <p className={styles.credentialTipMessage}>{message}</p>}
          {detail?.quotaExceeded && quotaReason && quotaReason !== message && (
            <p className={styles.credentialTipMessage}>
              {t(`${KEY}detail_quota`)}: {quotaReason}
            </p>
          )}
          {detail?.requiresSignIn && (
            <div className={styles.credentialTipFlag}>{t(`${KEY}detail_sign_in`)}</div>
          )}
          {detail?.unavailable && !detail.requiresSignIn && (
            <div className={styles.credentialTipFlag}>{t(`${KEY}detail_unavailable`)}</div>
          )}
          {detail?.nextRetryAfter && (
            <dl className={styles.credentialTipList}>
              <dt>{t(`${KEY}detail_retry`)}</dt>
              <dd>{formatMoment(detail.nextRetryAfter, locale)}</dd>
            </dl>
          )}
          {cooldowns.length > 0 && (
            <>
              <div className={styles.credentialTipLabel}>{t(`${KEY}detail_cooldowns`)}</div>
              <ul className={styles.credentialTipCooldowns}>
                {cooldowns.slice(0, MAX_COOLDOWNS).map((cooldown) => (
                  <li key={`${cooldown.scope}:${cooldown.modelKey ?? ''}`}>
                    <span className={styles.credentialTipModel}>
                      {cooldown.modelKey ?? t(`${KEY}detail_cooldown_credential`)}
                    </span>
                    {' — '}
                    {t(cooldownReasonKey(cooldown.reason))}
                    {cooldown.httpStatus ? ` · HTTP ${cooldown.httpStatus}` : ''}
                    {' · '}
                    {formatMoment(cooldown.retryAt, locale)}
                  </li>
                ))}
              </ul>
              {cooldowns.length > MAX_COOLDOWNS && (
                <div className={styles.credentialTipMore}>
                  {t(`${KEY}detail_more`, { extra: cooldowns.length - MAX_COOLDOWNS })}
                </div>
              )}
            </>
          )}
        </div>
      )}
      {!detail && <p className={styles.credentialTipMore}>{t(`${KEY}detail_unsupported`)}</p>}
    </div>
  );
}
