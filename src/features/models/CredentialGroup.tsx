import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CanvasControl } from '@/components/ui/CanvasControls';
import {
  IconChevronDown,
  IconChevronRight,
  IconEyeOff,
  IconSlidersHorizontal,
} from '@/components/ui/icons';
import { Tooltip } from '@/components/ui/Tooltip';
import type { InventoryCredential, InventoryCredentialModel } from '@/services/api/models';
import { ModelStatusIcon } from './ModelStatusIcon';
import {
  credentialName,
  credentialRowKey,
  credentialRowVisualKind,
  type ChannelGroup,
  type ChannelRoute,
  type ModelStatusVisualKind,
} from './modelsWorkbenchModel';
import { RouteOpinions } from './RouteOpinions';
import styles from './ModelsPage.module.scss';

const SUMMARY_NAMES = 2;

export type CanvasHover =
  | { kind: 'model'; id: string }
  | { kind: 'credential'; id: string }
  | { kind: 'row'; id: string }
  | { kind: 'prompt'; index: number };

/**
 * A channel on the canvas. Closed, each model is one row for all of its credentials; open, every
 * credential has rows of its own. Models that nobody in the channel serves stay folded away.
 */
export function CredentialGroup({
  group,
  expanded,
  showIdle,
  readOnly,
  highlighted,
  registerRow,
  onToggle,
  onHover,
  onOpenModel,
  onOpenCredential,
  onOpenDefaults,
}: {
  group: ChannelGroup;
  expanded: boolean;
  /** Starts with the unserved models in view, e.g. because a filter asks for them. */
  showIdle: boolean;
  readOnly: boolean;
  /** Rows and credentials on the traced route; null while nothing is traced. */
  highlighted: { rows: Set<string>; credentials: Set<string> } | null;
  registerRow: (id: string, element: HTMLElement | null) => void;
  onToggle: () => void;
  onHover: (target: CanvasHover | null) => void;
  onOpenModel: (id: string) => void;
  onOpenCredential: (credential: InventoryCredential) => void;
  onOpenDefaults: () => void;
}) {
  const { t } = useTranslation();
  const [idleOpen, setIdleOpen] = useState(false);
  const [disabledOpen, setDisabledOpen] = useState(false);
  const { channel, enabled, disabled, routes } = group;
  const served = routes.filter((route) => !route.idle);
  const idle = routes.filter((route) => route.idle);
  const withIdle = idleOpen || showIdle;
  const visible = withIdle ? [...served, ...idle] : served;
  const oauth = [...enabled, ...disabled].some((credential) => credential.auth_kind === 'oauth');

  const credentialButton = (credential: InventoryCredential) => (
    <button
      key={credential.id}
      type="button"
      className={styles.credentialLink}
      disabled={readOnly}
      title={t('models.open_credential', { name: credentialName(credential) })}
      onMouseEnter={() => onHover({ kind: 'credential', id: credential.id })}
      onMouseLeave={() => onHover(null)}
      onClick={() => onOpenCredential(credential)}
    >
      {credentialName(credential)}
    </button>
  );

  const row = (
    id: string,
    kind: ModelStatusVisualKind,
    upstreamId: string,
    publicId: string,
    route: ChannelRoute
  ) => {
    const active = highlighted?.rows.has(id) ?? false;
    const button = (
      <button
        key={id}
        type="button"
        ref={(element) => registerRow(id, element)}
        className={styles.modelRow}
        data-kind={kind}
        data-highlighted={active || undefined}
        data-dimmed={(highlighted !== null && !active) || undefined}
        onMouseEnter={() => onHover({ kind: 'row', id })}
        onMouseLeave={() => onHover(null)}
        onClick={() => onOpenModel(publicId)}
      >
        <ModelStatusIcon kind={kind} />
        <span className={styles.modelId}>
          {upstreamId !== publicId && <span className={styles.upstream}>{upstreamId} → </span>}
          {publicId}
        </span>
        {kind === 'mixed' && (
          <span className="visually-hidden">{t('models.credentials_disagree')}</span>
        )}
      </button>
    );
    return kind === 'direct' || kind === 'alias' ? (
      button
    ) : (
      <Tooltip key={id} content={<RouteOpinions route={route} />}>
        {button}
      </Tooltip>
    );
  };

  const credentialRow = (
    credential: InventoryCredential,
    model: InventoryCredentialModel,
    route: ChannelRoute
  ) =>
    row(
      credentialRowKey(credential.id, model),
      credentialRowVisualKind(model),
      model.upstream_id,
      model.public_id,
      route
    );

  return (
    <section className={styles.group} aria-label={channel}>
      <header className={styles.groupHeader}>
        <button
          type="button"
          className={styles.groupToggle}
          aria-expanded={expanded}
          title={t(expanded ? 'models.merge_credentials' : 'models.split_credentials')}
          onClick={onToggle}
        >
          {expanded ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          <strong>{channel}</strong>
          <span>{t('models.served_count', { count: served.length })}</span>
        </button>
        {oauth && (
          <CanvasControl
            label={t('models.channel_defaults')}
            className={styles.groupAction}
            disabled={readOnly}
            onClick={onOpenDefaults}
          >
            <IconSlidersHorizontal size={14} />
          </CanvasControl>
        )}
      </header>

      {!expanded && enabled.length > 0 && (
        <p className={styles.credentialSummary}>
          {enabled
            .slice(0, enabled.length === SUMMARY_NAMES + 1 ? undefined : SUMMARY_NAMES)
            .map(credentialButton)}
          {enabled.length > SUMMARY_NAMES + 1 && (
            <button type="button" className={styles.credentialLink} onClick={onToggle}>
              {t('models.more_count', { count: enabled.length - SUMMARY_NAMES })}
            </button>
          )}
        </p>
      )}

      {expanded ? (
        enabled.map((credential) => (
          <div key={credential.id} className={styles.credential}>
            <div
              className={styles.credentialHead}
              data-dimmed={
                (highlighted !== null && !highlighted.credentials.has(credential.id)) || undefined
              }
            >
              {credentialButton(credential)}
              {credential.exclusion_policy === 'custom_override' && (
                <span className={styles.pill}>{t('models.policy_custom_override')}</span>
              )}
              {credential.status === 'error' && (
                <span className={styles.cautionBadge} title={credential.status_message}>
                  {credential.status_message || credential.status}
                </span>
              )}
            </div>
            {visible.map((route) => {
              const model = route.opinions.find(
                (opinion) => opinion.credential.id === credential.id
              )?.model;
              return model && (model.active || withIdle)
                ? credentialRow(credential, model, route)
                : null;
            })}
          </div>
        ))
      ) : (
        <div className={styles.modelRows}>
          {visible.map((route) =>
            row(route.key, route.kind, route.upstreamId, route.publicId, route)
          )}
        </div>
      )}

      {(idle.length > 0 || disabled.length > 0) && (
        <footer className={styles.groupFooter}>
          {idle.length > 0 && !showIdle && (
            <button
              type="button"
              className={styles.foldButton}
              aria-expanded={idleOpen}
              onClick={() => setIdleOpen(!idleOpen)}
            >
              <IconEyeOff size={12} />
              {t(idleOpen ? 'models.hide_unserved' : 'models.show_unserved', {
                count: idle.length,
              })}
            </button>
          )}
          {disabled.length > 0 && (
            <button
              type="button"
              className={styles.foldButton}
              data-stacked={(disabled.length > 1 && !disabledOpen) || undefined}
              aria-expanded={disabledOpen}
              onClick={() => setDisabledOpen(!disabledOpen)}
            >
              {t('models.disabled_credentials', { count: disabled.length })}
            </button>
          )}
          {disabledOpen && (
            <p className={styles.credentialSummary}>{disabled.map(credentialButton)}</p>
          )}
        </footer>
      )}
    </section>
  );
}
