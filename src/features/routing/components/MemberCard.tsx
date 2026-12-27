import { ProviderArtwork } from '@/components/common/ProviderArtwork';
import type { DragEvent, KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { ActionMenu } from '@/components/ui/ActionMenu';
import { IconGripVertical, IconLock } from '@/components/ui/icons';
import { PROVIDER_LOGOS } from '@/features/providers/brandLogos';
import type { ProviderBrand } from '@/features/providers/types';
import { getAuthFileIcon } from '@/features/authFiles/constants';
import type { ResolvedTheme } from '@/types';
import type { RouteMember, RoutingMember, RoutingStrategy } from '@/types/routing';
import { formatRoutingDuration } from '../format';
import styles from './MemberCard.module.scss';

const FAMILY_BRANDS: Record<string, ProviderBrand> = {
  gemini: 'gemini',
  interactions: 'interactions',
  codex: 'codex',
  meta: 'meta',
  xai: 'xai',
  claude: 'claude',
  vertex: 'vertex',
  'openai-compatibility': 'openaiCompatibility',
};

function memberIcon(member: RoutingMember, theme: ResolvedTheme): string | null {
  if (member.kind === 'credential') return getAuthFileIcon(member.family, theme);
  const logo = PROVIDER_LOGOS[FAMILY_BRANDS[member.family]];
  if (!logo) return null;
  return theme === 'dark' && logo.darkSrc ? logo.darkSrc : logo.src;
}

export interface MemberCardProps {
  member: RoutingMember;
  route: RouteMember | undefined;
  strategy: RoutingStrategy;
  weights: readonly (number | null)[];
  cooldownSeconds: number;
  theme: ResolvedTheme;
  canMoveUp: boolean;
  canMoveDown: boolean;
  dragging: boolean;
  onDragStart: (key: string) => void;
  onDragEnd: () => void;
  onStep: (key: string, direction: 'up' | 'down') => void;
  onEditWeights: (key: string) => void;
}

export function MemberCard({
  member,
  route,
  strategy,
  weights,
  cooldownSeconds,
  theme,
  canMoveUp,
  canMoveDown,
  dragging,
  onDragStart,
  onDragEnd,
  onStep,
  onEditWeights,
}: MemberCardProps) {
  const { t } = useTranslation();
  const icon = memberIcon(member, theme);
  const state = route?.state;

  const handleHandleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === 'ArrowUp' && canMoveUp) {
      event.preventDefault();
      onStep(member.key, 'up');
    } else if (event.key === 'ArrowDown' && canMoveDown) {
      event.preventDefault();
      onStep(member.key, 'down');
    }
  };

  const handleDragStart = (event: DragEvent<HTMLDivElement>) => {
    if (member.locked) {
      event.preventDefault();
      return;
    }
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', member.key);
    onDragStart(member.key);
  };

  const kindLabel =
    member.kind === 'credential'
      ? t('routing.kind_oauth')
      : member.kind === 'compat'
        ? t('routing.kind_compat_keys', { count: member.keyCount })
        : t('routing.kind_api_key');

  // Disabled is configuration, reliable for every member. Cooldown and availability are runtime
  // state CPA exposes only for credentials, so an enabled config API key says it has none. That
  // note lives in the card's title (and the entry InfoTip): repeating it on every card is only noise.
  const showNoRuntimeState = member.kind !== 'credential' && !member.disabled;

  let chip: string | null = null;
  if (state === 'disabled') chip = t('routing.state_disabled');
  else if (state === 'cooling') {
    chip = t('routing.state_cooling', { time: formatRoutingDuration(t, cooldownSeconds) });
  } else if (state === 'blocked') chip = t('routing.state_blocked');
  else if (state === 'unknown') chip = t('routing.state_unknown');
  else if (state === 'excluded') chip = t('routing.state_excluded');

  const singleWeight = member.weights.length === 1 ? weights[0] : null;
  const showWeight =
    strategy === 'weighted-round-robin' &&
    singleWeight !== null &&
    singleWeight !== undefined &&
    state !== 'excluded';
  const muted = state === 'disabled' || state === 'ineligible';

  const className = [
    styles.card,
    route?.share !== null && route?.share !== undefined ? styles.serving : '',
    muted ? styles.muted : '',
    dragging ? styles.dragging : '',
    member.locked ? styles.locked : '',
  ]
    .filter(Boolean)
    .join(' ');

  const tooltip = [
    member.name,
    member.detail,
    state === 'ineligible' ? t('routing.state_ineligible') : '',
    showNoRuntimeState ? t('routing.no_runtime_state') : '',
  ]
    .filter(Boolean)
    .join('\n');

  return (
    <div
      className={className}
      draggable={!member.locked}
      onDragStart={handleDragStart}
      onDragEnd={onDragEnd}
      title={tooltip}
      data-member-key={member.key}
      data-state={state}
    >
      {member.locked ? (
        <span
          className={styles.handle}
          role="img"
          aria-label={t('routing.locked')}
          title={t('routing.locked')}
        >
          <IconLock size={13} />
        </span>
      ) : (
        <button
          type="button"
          className={styles.handle}
          aria-label={t('routing.drag_handle', { name: member.name })}
          onKeyDown={handleHandleKeyDown}
        >
          <IconGripVertical size={14} />
        </button>
      )}

      <span className={styles.icon} aria-hidden="true">
        <ProviderArtwork
          provider={member.kind === 'credential' ? member.family : undefined}
          src={icon}
        >
          <span>{member.name.charAt(0).toUpperCase()}</span>
        </ProviderArtwork>
      </span>

      <span className={styles.body}>
        <span className={styles.name}>{member.name}</span>
        <span className={styles.kind}>
          {kindLabel}
          {showWeight ? (
            <span className={styles.weight}>
              {' · '}
              {t('routing.weight_badge', { weight: singleWeight })}
            </span>
          ) : null}
        </span>
      </span>

      {route?.share !== null && route?.share !== undefined ? (
        <span className={styles.share}>{t('routing.share', { share: route.share })}</span>
      ) : null}
      {chip ? <span className={styles.chip}>{chip}</span> : null}

      <ActionMenu
        label={t('routing.member_actions', { name: member.name })}
        note={member.locked ? t('routing.locked') : undefined}
        items={[
          {
            label: t('routing.move_up'),
            disabled: member.locked || !canMoveUp,
            onSelect: () => onStep(member.key, 'up'),
          },
          {
            label: t('routing.move_down'),
            disabled: member.locked || !canMoveDown,
            onSelect: () => onStep(member.key, 'down'),
          },
          ...(member.weights.length > 0
            ? [
                {
                  label: t('routing.edit_weight'),
                  disabled: member.locked,
                  onSelect: () => onEditWeights(member.key),
                },
              ]
            : []),
        ]}
      />
    </div>
  );
}
