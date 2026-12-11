import { useEffect, useId, useMemo, useState } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { IconAlertTriangle, IconListTree, IconLock, IconTag } from '@/components/ui/icons';
import { ROUTING_GATE_ICONS } from '@/components/ui/routingIcons';
import { apiKeysApi } from '@/services/api/apiKeys';
import { routingApi } from '@/services/api/routing';
import { providerLabel } from '@/features/dashboard/utils';
import type { RoutingCredential } from '@/types/routing';
import type { VisualConfigValues } from '@/types/visualConfig';
import type { RoutingRuleDraft } from '@/features/config/routingRules';
import type { ConfigSectionProps } from '@/features/config/types';
import { SectionCard } from '@/features/config/components/SectionCard';
import {
  BlockSetting,
  FieldAnchor,
  SelectSetting,
  SettingList,
  TextSetting,
  ToggleSetting,
} from '@/features/config/components/fields/FieldPrimitives';
import { getValidationMessage } from '@/features/config/components/blocks/shared';
import { PriorityTiers } from './PriorityTiers';
import { RoutingRulesEditor } from './RoutingRulesEditor';
import { RoutingTracePanel } from './RoutingTracePanel';
import styles from './SectionRouting.module.scss';

const Icon = IconListTree;

type Strategy = VisualConfigValues['routingStrategy'];

/** Read-only gate checks, in the order the selection pipeline applies them. */
const GATE_CHIPS = [
  ['gate_disabled', ROUTING_GATE_ICONS.disabled],
  ['gate_cooldown', ROUTING_GATE_ICONS.cooldown],
  ['gate_quota', ROUTING_GATE_ICONS.quota],
  ['gate_reserve', ROUTING_GATE_ICONS.reserve],
  ['gate_load_limit', ROUTING_GATE_ICONS.load_limit],
  ['gate_unsupported', ROUTING_GATE_ICONS.unsupported],
  ['gate_prefix', IconTag],
  ['gate_retry', ROUTING_GATE_ICONS.retry_limit],
  ['gate_weight', ROUTING_GATE_ICONS.weight],
  ['gate_pinned', ROUTING_GATE_ICONS.pinned],
] as const;

const LEGEND = ['legend_lower_wins', 'legend_locked'] as const;

/** ASA target id for a credential: `<kind>-<provider>`, matching CPA's config values. */
const absoluteTargetId = (credential: Pick<RoutingCredential, 'kind' | 'provider'>) =>
  `${credential.kind === 'api-key' ? 'apikey' : 'oauth'}-${credential.provider.toLowerCase()}`;

type CredentialsState = {
  loading: boolean;
  error: boolean;
  homeMode: boolean;
  credentials: RoutingCredential[];
  clientTypes: string[];
};

const INITIAL_CREDENTIALS: CredentialsState = {
  loading: true,
  error: false,
  homeMode: false,
  credentials: [],
  clientTypes: [],
};

/** Routing precedence stack and dry-run panel. */
export function SectionRouting({
  values,
  validationErrors,
  disabled,
  animateIn,
  onChange,
}: ConfigSectionProps) {
  const { t } = useTranslation();
  const rulesLabelId = useId();
  const rulesErrorId = useId();
  const rulesError = getValidationMessage(t, validationErrors?.routingRules);
  const [credentials, setCredentials] = useState<CredentialsState>(INITIAL_CREDENTIALS);
  const [identityLabels, setIdentityLabels] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    routingApi
      .getRoutingCredentials()
      .then((response) => {
        if (cancelled) return;
        setCredentials({
          loading: false,
          error: false,
          homeMode: response.home_mode,
          credentials: response.credentials,
          clientTypes: response.client_types,
        });
      })
      .catch(() => {
        if (cancelled) return;
        setCredentials((current) => ({ ...current, loading: false, error: true }));
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    apiKeysApi
      .list()
      .then((response) => {
        if (cancelled) return;
        setIdentityLabels(
          response.identities
            .map((identity) => identity.label ?? '')
            .map((label) => label.trim())
            .filter(Boolean)
        );
      })
      .catch(() => {
        // Labels are a convenience; the editor still accepts free text.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const apiKeyLabels = useMemo(() => {
    const labels = [...identityLabels, ...values.apiKeyLabels]
      .map((label) => label.trim())
      .filter(Boolean);
    return [...new Set(labels)];
  }, [identityLabels, values.apiKeyLabels]);

  // Credential types present in this deployment, plus configured ones that have no credential yet.
  const absoluteTargets = useMemo(() => {
    const targets = new Map<string, string>();
    const add = (id: string) => {
      if (targets.has(id)) return;
      const [kind, ...rest] = id.split('-');
      const provider = rest.join('-');
      const kindLabel = t(
        kind === 'apikey'
          ? 'config_management.visual.sections.routing.absolute_kind_api_key'
          : 'config_management.visual.sections.routing.absolute_kind_oauth'
      );
      targets.set(id, `${providerLabel(provider, provider)} · ${kindLabel}`);
    };
    values.routingAbsoluteSessionAffinityTargets.forEach(add);
    credentials.credentials.forEach((credential) => add(absoluteTargetId(credential)));
    return [...targets].map(([id, label]) => ({ id, label }));
  }, [credentials.credentials, values.routingAbsoluteSessionAffinityTargets, t]);

  const strategyOptions: Array<{ value: Strategy; label: string }> = [
    {
      value: 'round-robin',
      label: t('config_management.visual.sections.network.strategy_round_robin'),
    },
    {
      value: 'weighted-round-robin',
      label: t('config_management.visual.sections.network.strategy_weighted_round_robin'),
    },
    {
      value: 'fill-first',
      label: t('config_management.visual.sections.network.strategy_fill_first'),
    },
    {
      value: 'greedy-soonest-recovery',
      label: t('config_management.visual.sections.network.strategy_greedy_soonest_recovery'),
    },
  ];

  const rebindOptions: Array<{ value: string; label: string }> = [
    { value: 'any', label: t('config_management.visual.sections.routing.rebind_any') },
    { value: 'quota', label: t('config_management.visual.sections.routing.rebind_quota') },
  ];
  // Preserve a value written by a newer backend instead of silently showing `any`.
  if (!rebindOptions.some((option) => option.value === values.sessionAffinityRebindOn)) {
    rebindOptions.push({
      value: values.sessionAffinityRebindOn,
      label: values.sessionAffinityRebindOn,
    });
  }

  const handleRulesChange = (routingRules: RoutingRuleDraft[]) => onChange({ routingRules });

  return (
    <div className={styles.layout}>
      <div className={styles.main}>
        <SectionCard
          icon={<Icon size={16} />}
          title={t('config_management.visual.sections.routing.title')}
          keepDescriptionVisible
          description={t('config_management.visual.sections.routing.description')}
          animateIn={animateIn}
        >
          <p className={styles.legend}>
            {LEGEND.map((key) => (
              <span key={key} className={styles.legendItem}>
                {key === 'legend_locked' ? <IconLock size={13} /> : null}
                <span>
                  <Trans
                    i18nKey={`config_management.visual.sections.routing.${key}`}
                    components={{ b: <b /> }}
                  />
                </span>
              </span>
            ))}
          </p>

          {credentials.homeMode ? (
            <div className={styles.notice} role="status">
              <IconAlertTriangle size={14} aria-hidden="true" />
              <span>{t('config_management.visual.sections.routing.home_mode_notice')}</span>
            </div>
          ) : null}

          <div className={styles.stack}>
            <div className={styles.rail} aria-hidden="true">
              <span className={styles.railCaption}>
                {t('config_management.visual.sections.routing.stack_weaker')}
              </span>
              <span className={`${styles.railCaption} ${styles.railCaptionStrong}`}>
                {t('config_management.visual.sections.routing.stack_stronger')}
              </span>
            </div>

            <div className={styles.layers}>
              {credentials.error ? (
                <p className={styles.hint}>
                  {t('config_management.visual.sections.routing.credentials_unavailable')}
                </p>
              ) : null}

              <section className={styles.baseLayer}>
                <header className={styles.baseHead}>
                  <h3 className={styles.baseTitle}>
                    {t('config_management.visual.sections.routing.strategy_title')}
                  </h3>
                  <span className={styles.lockBadge}>
                    <IconLock size={11} strokeWidth={2.4} />
                    {t('config_management.visual.sections.routing.base_lock')}
                  </span>
                </header>
                <p className={styles.baseDescription}>
                  {t('config_management.visual.sections.routing.strategy_description')}
                </p>
                <SettingList>
                  <SelectSetting
                    fieldId="routingStrategy"
                    label={t('config_management.visual.sections.routing.strategy_pick_label')}
                    keepDescriptionVisible
                    description={t('config_management.visual.sections.routing.strategy_note')}
                    value={values.routingStrategy}
                    options={strategyOptions}
                    disabled={disabled}
                    onChange={(routingStrategy) => onChange({ routingStrategy })}
                  />
                </SettingList>
              </section>

              <PriorityTiers
                credentials={credentials.credentials}
                loading={credentials.loading}
                error={credentials.error}
              />

              <FieldAnchor fieldId="routingRules">
                <div
                  className={styles.rulesGroup}
                  role="group"
                  aria-labelledby={rulesLabelId}
                  aria-describedby={rulesError ? rulesErrorId : undefined}
                  aria-invalid={rulesError ? true : undefined}
                >
                  <div id={rulesLabelId} className={styles.groupLabel}>
                    {t('config_management.visual.sections.routing.rules_title')}
                  </div>
                  <p className={styles.baseDescription}>
                    {t('config_management.visual.sections.routing.rules_description')}
                  </p>
                  {rulesError ? (
                    <p id={rulesErrorId} className={styles.error}>
                      {rulesError}
                    </p>
                  ) : null}
                  <RoutingRulesEditor
                    value={values.routingRules}
                    disabled={disabled}
                    credentials={credentials.credentials}
                    apiKeyLabels={apiKeyLabels}
                    clientTypes={credentials.clientTypes}
                    onChange={handleRulesChange}
                  />
                </div>
              </FieldAnchor>

              <section className={styles.baseLayer}>
                <header className={styles.baseHead}>
                  <h3 className={styles.baseTitle}>
                    {t('config_management.visual.sections.routing.affinity_title')}
                  </h3>
                  <span className={styles.lockBadge}>
                    <IconLock size={11} strokeWidth={2.4} />
                    {t('config_management.visual.sections.routing.base_lock')}
                  </span>
                </header>
                <p className={styles.baseDescription}>
                  {t('config_management.visual.sections.routing.affinity_description')}
                </p>
                <SettingList>
                  <ToggleSetting
                    fieldId="routingSessionAffinity"
                    label={t('config_management.visual.sections.network.session_affinity')}
                    checked={values.routingSessionAffinity}
                    disabled={disabled}
                    onChange={(routingSessionAffinity) => onChange({ routingSessionAffinity })}
                  />
                  <TextSetting
                    fieldId="routingSessionAffinityTTL"
                    size="sm"
                    label={t('config_management.visual.sections.network.session_affinity_ttl')}
                    keepDescriptionVisible
                    description={t('config_management.visual.sections.routing.affinity_ttl_hint')}
                    placeholder="1h"
                    value={values.routingSessionAffinityTTL}
                    onChange={(routingSessionAffinityTTL) =>
                      onChange({ routingSessionAffinityTTL })
                    }
                    disabled={disabled}
                  />
                  <SelectSetting
                    fieldId="sessionAffinityRebindOn"
                    label={t('config_management.visual.sections.routing.rebind_on')}
                    keepDescriptionVisible
                    description={t('config_management.visual.sections.routing.rebind_on_hint')}
                    value={values.sessionAffinityRebindOn}
                    options={rebindOptions}
                    disabled={disabled}
                    onChange={(sessionAffinityRebindOn) => onChange({ sessionAffinityRebindOn })}
                  />
                  <ToggleSetting
                    fieldId="routingSessionAffinitySubagents"
                    label={t(
                      'config_management.visual.additions.routingSessionAffinitySubagents.label'
                    )}
                    keepDescriptionVisible
                    description={t(
                      'config_management.visual.additions.routingSessionAffinitySubagents.hint'
                    )}
                    checked={values.routingSessionAffinitySubagents}
                    disabled={disabled}
                    onChange={(routingSessionAffinitySubagents) =>
                      onChange({ routingSessionAffinitySubagents })
                    }
                  />
                </SettingList>
              </section>

              <section className={styles.baseLayer}>
                <header className={styles.baseHead}>
                  <h3 className={styles.baseTitle}>
                    {t('config_management.visual.sections.routing.gate_title')}
                  </h3>
                  <span className={styles.lockBadge}>
                    <IconLock size={11} strokeWidth={2.4} />
                    {t('config_management.visual.sections.routing.base_lock')}
                  </span>
                </header>
                <p className={styles.baseDescription}>
                  {t('config_management.visual.sections.routing.gate_description')}
                </p>
                <ul className={styles.gateChips}>
                  {GATE_CHIPS.map(([chip, ChipIcon]) => (
                    <li key={chip} className={styles.gateChip}>
                      <ChipIcon size={13} />
                      {t(`config_management.visual.sections.routing.${chip}`)}
                    </li>
                  ))}
                </ul>
                <SettingList>
                  <ToggleSetting
                    fieldId="forceModelPrefix"
                    label={t('config_management.visual.sections.network.force_model_prefix')}
                    keepDescriptionVisible
                    description={t(
                      'config_management.visual.sections.network.force_model_prefix_desc'
                    )}
                    checked={values.forceModelPrefix}
                    disabled={disabled}
                    onChange={(forceModelPrefix) => onChange({ forceModelPrefix })}
                  />
                </SettingList>
              </section>

              <section className={styles.baseLayer}>
                <header className={styles.baseHead}>
                  <h3 className={styles.baseTitle}>
                    {t('config_management.visual.sections.routing.absolute_title')}
                  </h3>
                  <span className={styles.lockBadge}>
                    <IconLock size={11} strokeWidth={2.4} />
                    {t('config_management.visual.sections.routing.base_lock')}
                  </span>
                </header>
                <p className={styles.baseDescription}>
                  {t('config_management.visual.sections.routing.absolute_description')}
                </p>
                <SettingList>
                  <ToggleSetting
                    fieldId="routingAbsoluteSessionAffinity"
                    label={t('config_management.visual.sections.routing.absolute_affinity')}
                    checked={values.routingAbsoluteSessionAffinity}
                    disabled={disabled}
                    onChange={(routingAbsoluteSessionAffinity) =>
                      onChange({ routingAbsoluteSessionAffinity })
                    }
                  />
                  <BlockSetting
                    fieldId="routingAbsoluteSessionAffinityTargets"
                    label={t('config_management.visual.sections.routing.absolute_targets')}
                    keepDescriptionVisible
                    description={t(
                      'config_management.visual.sections.routing.absolute_targets_hint'
                    )}
                  >
                    <ul className={styles.gateChips}>
                      {absoluteTargets.map((target) => {
                        const selected = values.routingAbsoluteSessionAffinityTargets.includes(
                          target.id
                        );
                        return (
                          <li key={target.id}>
                            <button
                              type="button"
                              className={styles.targetChip}
                              aria-pressed={selected}
                              // The last target stays selected: an empty list means the default.
                              disabled={
                                disabled ||
                                !values.routingAbsoluteSessionAffinity ||
                                (selected &&
                                  values.routingAbsoluteSessionAffinityTargets.length === 1)
                              }
                              onClick={() =>
                                onChange({
                                  routingAbsoluteSessionAffinityTargets: selected
                                    ? values.routingAbsoluteSessionAffinityTargets.filter(
                                        (id) => id !== target.id
                                      )
                                    : [...values.routingAbsoluteSessionAffinityTargets, target.id],
                                })
                              }
                            >
                              {target.label}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  </BlockSetting>
                </SettingList>
              </section>
            </div>
          </div>
        </SectionCard>
      </div>

      <aside className={styles.aside}>
        <RoutingTracePanel
          rules={values.routingRules}
          credentials={credentials.credentials}
          clientTypes={credentials.clientTypes}
          apiKeyLabels={apiKeyLabels}
          disabled={disabled}
        />
      </aside>
    </div>
  );
}
