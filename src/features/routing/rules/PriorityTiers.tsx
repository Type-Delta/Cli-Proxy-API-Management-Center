import { useTranslation } from 'react-i18next';
import { IconLock } from '@/components/ui/icons';
import { Tooltip } from '@/components/ui/Tooltip';
import { Link } from 'react-router-dom';
import { providerLabel } from '@/features/dashboard/utils';
import type { RoutingCredential } from '@/types/routing';
import { CredentialDetails } from './CredentialDetails';
import { CREDENTIAL_STATE_KEYS, groupPriorityTiers, routingCredentialState } from './logic';
import styles from './SectionRouting.module.scss';

export function PriorityTiers({
  credentials,
  loading,
  error,
}: {
  credentials: RoutingCredential[];
  loading: boolean;
  error: boolean;
}) {
  const { t } = useTranslation();
  const key = 'config_management.visual.sections.routing.';

  return (
    <section className={styles.baseLayer}>
      <header className={styles.baseHead}>
        <h3 className={styles.baseTitle}>{t(`${key}priority_title`)}</h3>
        <span className={styles.lockBadge}>
          <IconLock size={11} strokeWidth={2.4} />
          {t(`${key}base_lock`)}
        </span>
        <Link className={styles.headerAction} to="/routing/tiers">
          {t(`${key}edit_tiers`)}
        </Link>
      </header>
      <p className={styles.baseDescription}>{t(`${key}priority_description`)}</p>
      {loading || error || !credentials.length ? (
        <p className={styles.hint} role="status">
          {t(
            error
              ? `${key}credentials_unavailable`
              : loading
                ? 'routing.loading'
                : 'routing.empty_title'
          )}
        </p>
      ) : (
        <div className={styles.tiers}>
          {groupPriorityTiers(credentials).map(({ priority, members }, index) => (
            <div key={priority} className={styles.tier}>
              <div className={styles.tierLabel}>
                <span className={styles.tierName}>
                  {t(index === 0 ? 'routing.tier_primary' : 'routing.tier_backup', { index })}
                </span>
                <span className={styles.tierMeta}>{t('routing.tier_priority', { priority })}</span>
              </div>
              <ul className={styles.gateChips}>
                {members.map((credential) => {
                  const state = routingCredentialState(credential);
                  const stateText = t(CREDENTIAL_STATE_KEYS[state]);
                  return (
                    <li key={credential.id}>
                      {/* A button so keyboard focus and touch taps reach the same details as hover. */}
                      <Tooltip
                        content={<CredentialDetails credential={credential} state={state} />}
                        delay={150}
                        pinOnClick
                      >
                        <button
                          type="button"
                          className={`${styles.gateChip} ${styles.tierChip} ${
                            state === 'disabled' ? styles.tierChipDisabled : ''
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`${styles.tierDot} ${styles[`tierDot_${state}`]}`}
                          />
                          <span className={styles.tierChipLabel}>
                            <span className={styles.srOnly}>{stateText}: </span>
                            {providerLabel(credential.provider, credential.provider)} ·{' '}
                            {credential.label || credential.id}
                          </span>
                          {credential.disabled ? (
                            <span className={styles.tierChipBadge}>{t(`${key}gate_disabled`)}</span>
                          ) : null}
                        </button>
                      </Tooltip>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
