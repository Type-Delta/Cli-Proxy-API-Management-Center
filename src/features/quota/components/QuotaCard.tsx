import {
  QuotaErrorMessage,
  QuotaVerificationLink,
} from '@/features/quota/components/QuotaErrorMessage';
import { ProviderArtwork } from '@/components/common/ProviderArtwork';
/**
 * Quota credential row: identity (provider icon + mono file name) | quota body | actions.
 *
 * - idle: the whole body is a click-to-load button (upstream reads are rate-limited, so
 *   nothing loads automatically);
 * - loading: dual ghost-row skeleton (aria-busy, with a visually hidden text equivalent);
 * - error: failure strip, itself the retry button;
 * - success: the provider Body (wearing the QuotaBody.module.scss page skin).
 * Claude observations remain visible while refreshing or after a failed read.
 */

import { useMemo, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { IconRefreshCw, IconTimer } from '@/components/ui/icons';
import type { ClaudeQuotaState, CodexQuotaState, ResolvedTheme } from '@/types';
import { getQuotaDisplayName } from '@/utils/quota/identity';
import { authFilesFocusState } from '@/features/authFiles/focusCredential';
import {
  getAuthFileIcon,
  getThemeSurfaceIconBackground,
  getTypeLabel,
  isThemeSurfaceIconProvider,
} from '@/features/authFiles/constants';
import { bindQuotaClasses } from '../types';
import { QUOTA_ADAPTERS, type QuotaCardState } from '../providers';
import type { QuotaFileEntry } from '../logic';
import { quotaReserveHitsById } from '../quotaReserve';
import { withLockedReserves } from '../windowGating';
import { useClaudeResetGrants } from '../providers/claude/ClaudeResetGrants';
import { ClaudeResetGrantDialog } from '../providers/claude/ClaudeResetGrantDialog';
import { ClaudeResetGrantDetails } from '../providers/claude/ClaudeResetGrantDetails';
import { hasClaudeUsageData } from '../providers/claude/data';
import { CodexCreditOverageDialog } from '../providers/codex/CodexCreditOverageDialog';
import { CodexCreditOverageRow } from '../providers/codex/CodexCreditOverageRow';
import { useCodexCreditOverage } from '../providers/codex/useCodexCreditOverage';
import bodyStyles from './QuotaBody.module.scss';
import styles from './QuotaCard.module.scss';

/** Full-page quota skin: QuotaBody bound to the typed contract (a missing key throws at module init). */
const quotaClasses = bindQuotaClasses(bodyStyles, 'QuotaBody.module.scss');

export type QuotaCardProps = {
  entry: QuotaFileEntry;
  quota?: QuotaCardState;
  resolvedTheme: ResolvedTheme;
  canRefresh: boolean;
  /** Read-only sessions keep refresh but hide actions that spend or reset quota. */
  readOnly?: boolean;
  resetting: boolean;
  /** Initial cascade delay; null disables entrance motion for later mounts. */
  entranceDelayMs?: number | null;
  /** Codex only: credentials in the panel sharing this account user's credit setting. */
  creditOverageSharedCount?: number;
  /** An arm/disarm write for this credential is in flight. */
  arming?: boolean;
  onRefresh: () => void;
  onReset: () => void;
  /** Claude/Codex: flips the credential's armed manual reset. */
  onToggleArm?: () => void;
};

export function QuotaCard(props: QuotaCardProps) {
  const {
    entry,
    quota,
    resolvedTheme,
    canRefresh,
    readOnly = false,
    resetting,
    entranceDelayMs,
    creditOverageSharedCount = 1,
    arming = false,
    onRefresh,
    onReset,
    onToggleArm,
  } = props;
  const { t } = useTranslation();
  const adapter = QUOTA_ADAPTERS[entry.type];
  const file = entry.file;
  const retainedClaudeUsage =
    entry.type === 'claude' && hasClaudeUsageData(quota as ClaudeQuotaState | undefined);
  const displayName = getQuotaDisplayName(file);

  // Capture the delay once at mount: a later null prop must not re-trigger this row.
  // React 19 forbids reading a ref during render.
  const [mountEntranceDelayMs] = useState<number | null>(entranceDelayMs ?? null);
  const entranceStyle =
    mountEntranceDelayMs === null
      ? undefined
      : ({ '--card-delay': `${mountEntranceDelayMs}ms` } as CSSProperties);

  const status = quota?.status ?? 'idle';
  const loading = status === 'loading';
  const claudeReset = useClaudeResetGrants(
    file,
    entry.type === 'claude' && status !== 'idle',
    !canRefresh || loading || resetting,
    quota,
    onRefresh
  );
  const providerType =
    entry.type === 'plugin'
      ? String(
          file.quotaProvider ?? file['quota_provider'] ?? file.provider ?? file.type ?? 'plugin'
        )
      : entry.type;
  const iconSrc = getAuthFileIcon(providerType, resolvedTheme);
  const typeLabel = getTypeLabel(t, providerType);

  const creditOverage = useCodexCreditOverage(
    file,
    entry.type === 'codex' ? (quota as CodexQuotaState | undefined) : undefined,
    !canRefresh || readOnly || loading || resetting
  );
  const codexAfterPlan =
    !readOnly && creditOverage.visible ? (
      <CodexCreditOverageRow
        entry={creditOverage.entry}
        classes={quotaClasses}
        disabled={creditOverage.blocked}
        name={displayName}
        onManage={creditOverage.openDialog}
      />
    ) : undefined;
  const showReset =
    !readOnly &&
    status === 'success' &&
    Boolean(adapter.resetQuota) &&
    quota !== undefined &&
    Boolean(adapter.canResetQuota?.(quota));
  const claudeResetMeta =
    entry.type === 'claude' && status === 'success' ? (
      <>
        <ClaudeResetGrantDetails grants={claudeReset.grants} classes={quotaClasses} />
        {claudeReset.message && (
          <div role="status" className={quotaClasses.codexResetCreditsError}>
            {t(`claude_reset.${claudeReset.message}`)}
          </div>
        )}
      </>
    ) : undefined;
  // Display-only: hooks above keep the stored quota so its identity still drives their effects.
  const displayQuota = useMemo(
    () => withLockedReserves(quota, file.quotaReserveState),
    [quota, file.quotaReserveState]
  );
  const armed = file.manualResetArmed === true;
  // Null while unknown (not loaded, loading, or unreadable), so only a read showing none hides Arm.
  const resetsLeft =
    entry.type === 'claude'
      ? claudeReset.resetsLeft
      : entry.type === 'codex' && status === 'success'
        ? ((quota as CodexQuotaState).rateLimitResetCreditsAvailableCount ?? null)
        : null;
  // A pending claim keeps the pill so it can be retried.
  const showClaudeReset =
    entry.type === 'claude' &&
    !readOnly &&
    status !== 'idle' &&
    (resetsLeft !== 0 || Boolean(claudeReset.pendingGrantId));
  // An armed toggle always stays so it can be disarmed.
  const showArm =
    !readOnly &&
    Boolean(onToggleArm) &&
    (entry.type === 'claude' || entry.type === 'codex') &&
    (armed || resetsLeft !== 0);
  const quotaBody = displayQuota ? (
    <adapter.Body
      quota={displayQuota}
      classes={quotaClasses}
      credential={{ displayName }}
      trailingMeta={claudeResetMeta}
      afterPlan={entry.type === 'codex' ? codexAfterPlan : undefined}
      quotaReserves={file.quotaReserves}
      quotaReserveHits={quotaReserveHitsById(file.quotaReserveState)}
    />
  ) : null;

  return (
    <article
      className={`${styles.card} ${mountEntranceDelayMs === null ? '' : styles.cardEnter}`}
      style={entranceStyle}
    >
      <div className={styles.identity}>
        <span
          className={styles.iconWrap}
          title={typeLabel}
          style={
            isThemeSurfaceIconProvider(providerType)
              ? { background: getThemeSurfaceIconBackground(resolvedTheme) }
              : undefined
          }
        >
          <ProviderArtwork provider={providerType} src={iconSrc} className={styles.icon}>
            <span className={styles.iconFallback}>{typeLabel.slice(0, 1).toUpperCase()}</span>
          </ProviderArtwork>
        </span>
        <Link
          to="/auth-files"
          state={authFilesFocusState(file)}
          className={`${styles.fileName} ${styles.fileLink}`}
          title={t('quota_management.open_in_auth_files', { name: displayName })}
        >
          {displayName}
        </Link>
      </div>

      <div className={styles.body}>
        {status === 'idle' ? (
          <button
            type="button"
            className={styles.idleBody}
            onClick={onRefresh}
            disabled={!canRefresh}
          >
            <IconRefreshCw size={15} aria-hidden="true" className={styles.idleGlyph} />
            <span className={styles.idleHint}>{t(`${adapter.i18nPrefix}.idle`)}</span>
          </button>
        ) : loading && !retainedClaudeUsage ? (
          <div className={styles.skeleton} aria-busy="true">
            <span className={styles.srOnly}>{t(`${adapter.i18nPrefix}.loading`)}</span>
            {[0, 1].map((row) => (
              <div key={row} className={styles.skeletonRow} aria-hidden="true">
                <span className={styles.skeletonLabel} />
                <span className={styles.skeletonTrack} />
              </div>
            ))}
          </div>
        ) : status === 'error' && quota ? (
          <>
            <button
              type="button"
              className={styles.errorStrip}
              onClick={onRefresh}
              disabled={!canRefresh || resetting || claudeReset.busy}
              title={t('auth_files.quota_refresh_hint')}
            >
              <span role="alert">
                <QuotaErrorMessage
                  quota={quota}
                  i18nPrefix={adapter.i18nPrefix}
                  showVerificationLink={false}
                />
              </span>
            </button>
            <QuotaVerificationLink quota={quota} className={styles.errorVerificationLink} />
          </>
        ) : quota && !retainedClaudeUsage ? (
          quotaBody
        ) : !retainedClaudeUsage ? (
          <div className={styles.idleHint}>{t(`${adapter.i18nPrefix}.idle`)}</div>
        ) : null}
        {loading && retainedClaudeUsage && (
          <div role="status" aria-busy="true" className={quotaClasses.quotaMessage}>
            {t(`${adapter.i18nPrefix}.loading`)}
          </div>
        )}
        {retainedClaudeUsage && quotaBody}
      </div>

      {(status !== 'idle' || showArm) && (
        <footer className={styles.actionRow}>
          {showClaudeReset && (
            <button
              type="button"
              className={styles.actionPill}
              disabled={claudeReset.blocked}
              onClick={claudeReset.openDialog}
              aria-haspopup="dialog"
              title={t(`claude_reset.${claudeReset.buttonLabel}`)}
            >
              <IconRefreshCw size={13} className={claudeReset.busy ? styles.spinning : undefined} />
              {t(`claude_reset.${claudeReset.buttonLabel}`)}
            </button>
          )}
          {showReset && (
            <button
              type="button"
              className={styles.actionPill}
              onClick={onReset}
              disabled={!canRefresh || loading || resetting}
              title={t('codex_quota.reset_button')}
            >
              <IconRefreshCw size={13} className={resetting ? styles.spinning : undefined} />
              {t('codex_quota.reset_button')}
            </button>
          )}
          {showArm && (
            <button
              type="button"
              className={`${styles.actionPill} ${armed ? styles.actionPillArmed : ''}`}
              onClick={onToggleArm}
              disabled={!canRefresh || arming}
              title={t(
                armed
                  ? 'quota_management.manual_reset_armed_hint'
                  : 'quota_management.manual_reset_arm_hint'
              )}
            >
              <IconTimer size={13} />
              {t(
                armed ? 'quota_management.manual_reset_armed' : 'quota_management.manual_reset_arm'
              )}
            </button>
          )}
        </footer>
      )}
      {entry.type === 'claude' && (
        <ClaudeResetGrantDialog
          open={claudeReset.open}
          grants={claudeReset.grants}
          selected={claudeReset.selected}
          canRedeemGrant={claudeReset.canRedeemGrant}
          onSelect={claudeReset.selectGrant}
          busy={claudeReset.busy}
          loading={claudeReset.loading}
          pendingGrantId={claudeReset.pendingGrantId}
          message={claudeReset.message}
          name={displayName}
          onConfirm={() => void claudeReset.confirm()}
          onClose={claudeReset.closeDialog}
        />
      )}
      {creditOverage.context && (
        <CodexCreditOverageDialog
          open={creditOverage.open}
          context={creditOverage.context}
          entry={creditOverage.entry}
          operation={creditOverage.operation}
          writeDisabled={creditOverage.writeDisabled}
          contextCurrent={creditOverage.contextCurrent}
          sharedCredentialCount={creditOverageSharedCount}
          selection={creditOverage.selection}
          pendingTarget={creditOverage.pendingTarget}
          feedback={creditOverage.feedback}
          onSelect={creditOverage.selectValue}
          onSave={() => void creditOverage.save()}
          onClose={creditOverage.closeDialog}
        />
      )}
    </article>
  );
}

/** Loading placeholder for a whole credential row; mirrors QuotaCard's identity / actions / meta + meters layout. */
export function QuotaCardSkeleton() {
  return (
    <div className={styles.card} aria-hidden="true">
      <div className={styles.identity}>
        <span className={`${styles.iconWrap} ${styles.skeletonBlock}`} />
        <span className={`${styles.skeletonBlock} ${styles.skeletonName}`} />
      </div>
      <div className={styles.actionRow}>
        <span className={`${styles.skeletonBlock} ${styles.skeletonPill}`} />
        <span className={`${styles.skeletonBlock} ${styles.skeletonPill}`} />
      </div>
      <div className={styles.body}>
        <div className={styles.skeletonMeta}>
          <span className={`${styles.skeletonBlock} ${styles.skeletonLabel}`} />
          <span className={`${styles.skeletonBlock} ${styles.skeletonLabel}`} />
        </div>
        <div className={styles.skeleton}>
          {[0, 1, 2].map((column) => (
            <div key={column} className={styles.skeletonRow}>
              <span className={styles.skeletonLabel} />
              <span className={styles.skeletonTrack} />
              <span className={`${styles.skeletonBlock} ${styles.skeletonReset}`} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
