import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconPlus, IconTrash2 } from '@/components/ui/icons';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Sheet, SheetSection } from '@/components/ui/Sheet';
import type {
  InventoryCatalogModel,
  InventoryCredential,
  InventoryCredentialModel,
  InventorySystemPrompt,
  ModelOverride,
  ModelsInventory,
} from '@/services/api/models';
import { useNotificationStore } from '@/stores';
import type { AliasScope } from './AliasDialog';
import { MetadataEditor } from './MetadataEditor';
import { ModelStatusIcon } from './ModelStatusIcon';
import { PromptRules } from './PromptRules';
import {
  ALL_CHANNELS,
  catalogStatusVisualKind,
  credentialName,
  credentialRowVisualKind,
  opinionLabel,
  overrideScopes,
  readScope,
  replaceScope,
  scopeEdits,
} from './modelsWorkbenchModel';
import styles from './ModelsPage.module.scss';

export type InspectorTab = 'routes' | 'metadata' | 'prompts';

const TABS: Array<[InspectorTab, string]> = [
  ['routes', 'models.routes'],
  ['metadata', 'models.metadata'],
  ['prompts', 'models.prompts_rules'],
];

const sameId = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();

/** Everything about one public model: who serves it, what it says about itself, its prompts. */
export function ModelInspectorSheet({
  model,
  initialTab,
  inventory,
  readOnly,
  onClose,
  onSaveOverride,
  onSavePrompts,
  onToggleCredentialExclusion,
  onResetCredentialExclusions,
  onToggleChannelExclusion,
  onAddAlias,
  onRemoveAlias,
  onOpenCredential,
}: {
  model: InventoryCatalogModel | null;
  initialTab: InspectorTab;
  inventory: ModelsInventory;
  readOnly: boolean;
  onClose: () => void;
  onSaveOverride: (modelId: string, override: ModelOverride | null) => Promise<boolean>;
  onSavePrompts: (rules: InventorySystemPrompt[]) => Promise<boolean>;
  onToggleCredentialExclusion: (credential: InventoryCredential, rule: string) => Promise<unknown>;
  onResetCredentialExclusions: (credential: InventoryCredential) => Promise<unknown>;
  onToggleChannelExclusion: (channel: string, rule: string) => Promise<unknown>;
  onAddAlias: (modelId: string) => void;
  onRemoveAlias: (scope: AliasScope, name: string, alias: string) => Promise<unknown>;
  onOpenCredential: (credential: InventoryCredential) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const showConfirmation = useNotificationStore((state) => state.showConfirmation);
  const [tab, setTab] = useState(initialTab);
  const [pickedScope, setScope] = useState(ALL_CHANNELS);
  // Only scopes that were touched, so that a refresh never undoes what is being typed.
  const [drafts, setDrafts] = useState<Record<string, ModelOverride>>({});
  const [saving, setSaving] = useState(false);

  const modelId = model?.id;
  useEffect(() => {
    setDrafts({});
    setScope(ALL_CHANNELS);
  }, [modelId]);
  useEffect(() => setTab(initialTab), [modelId, initialTab]);

  if (!model) return null;

  const scopes = overrideScopes(model);
  // A channel that is gone leaves the list together with its last edit.
  const scope = scopes.includes(pickedScope) ? pickedScope : ALL_CHANNELS;
  const isUnsaved = (name: string) =>
    drafts[name] !== undefined &&
    JSON.stringify(scopeEdits(model, name, drafts[name])) !==
      JSON.stringify(readScope(model.override, name));
  const unsaved = Object.keys(drafts).filter(isUnsaved);
  const dirty = unsaved.length > 0;
  const draft = drafts[scope] ?? readScope(model.override, scope);

  const confirmClose = () =>
    !dirty ||
    saving ||
    new Promise<boolean>((resolve) =>
      showConfirmation({
        title: t('providersPage.unsavedChanges.title'),
        message: t('providersPage.unsavedChanges.message'),
        variant: 'danger',
        confirmText: t('providersPage.unsavedChanges.discard'),
        cancelText: t('providersPage.unsavedChanges.keepEditing'),
        onConfirm: () => resolve(true),
        onCancel: () => resolve(false),
      })
    );

  /** Saves the shown scope only; drafts of the others stay. */
  const save = async () => {
    setSaving(true);
    const edits = scopeEdits(model, scope, draft);
    if (await onSaveOverride(model.id, replaceScope(model.override, scope, edits)))
      setDrafts((current) =>
        Object.fromEntries(Object.entries(current).filter(([name]) => name !== scope))
      );
    setSaving(false);
  };

  return (
    <Sheet
      open
      onClose={onClose}
      confirmClose={confirmClose}
      size="md"
      viewKey={`${model.id}:${tab}`}
      title={
        <span className={styles.sheetTitle}>
          <ModelStatusIcon kind={catalogStatusVisualKind(model.status)} size={17} />
          {model.id}
        </span>
      }
      description={
        <span className={styles.sheetFacts}>
          <span className={styles.pill}>{t(`models.catalog_${model.status}`)}</span>
          {t('models.backing', { backing: model.backing_count, total: model.total_count })}
          {model.excluded_count > 0 && (
            <span className={styles.failureBadge}>
              {t('models.excluded_count', { count: model.excluded_count })}
            </span>
          )}
          {model.edited_fields.length > 0 && (
            <span className={styles.cautionBadge}>
              {t('models.edited_count', { count: model.edited_fields.length })}
            </span>
          )}
        </span>
      }
      toolbar={
        <SegmentedControl
          value={tab}
          options={TABS.map(([value, label]) => ({ value, label: t(label) }))}
          onChange={setTab}
          ariaLabel={model.id}
          role="tablist"
          variant="tabs"
          idPrefix={id}
        />
      }
      footer={
        tab === 'metadata' ? (
          <>
            <Button
              className={`${styles.footerButton} ${styles.footerStart}`}
              variant="ghost"
              disabled={readOnly || saving || Object.keys(draft).length === 0}
              onClick={() => setDrafts((current) => ({ ...current, [scope]: {} }))}
            >
              {t('models.reset_all')}
            </Button>
            <Button
              className={styles.footerButton}
              disabled={readOnly || !unsaved.includes(scope)}
              loading={saving}
              onClick={() => void save()}
            >
              {scopes.length === 0
                ? t('common.save')
                : t(scope === ALL_CHANNELS ? 'models.use_for_all' : 'models.save_for_channel')}
            </Button>
          </>
        ) : undefined
      }
    >
      <div
        className={styles.sheetStack}
        role="tabpanel"
        id={`${id}-panel-${tab}`}
        aria-labelledby={`${id}-${tab}`}
      >
        {tab === 'routes' && (
          <Routes
            model={model}
            inventory={inventory}
            readOnly={readOnly}
            onToggleCredentialExclusion={onToggleCredentialExclusion}
            onResetCredentialExclusions={onResetCredentialExclusions}
            onToggleChannelExclusion={onToggleChannelExclusion}
            onAddAlias={onAddAlias}
            onRemoveAlias={onRemoveAlias}
            // The credential sheet takes the place of this one.
            onOpenCredential={(credential) =>
              void Promise.resolve(confirmClose()).then((ok) => ok && onOpenCredential(credential))
            }
          />
        )}
        {tab === 'metadata' && (
          <MetadataEditor
            key={model.id}
            model={model}
            credentials={inventory.credentials}
            scope={scope}
            scopes={scopes}
            unsaved={unsaved}
            draft={draft}
            readOnly={readOnly || saving}
            onScope={setScope}
            onDraft={(change) =>
              setDrafts((current) => ({
                ...current,
                [scope]: change(current[scope] ?? readScope(model.override, scope)),
              }))
            }
          />
        )}
        {tab === 'prompts' && (
          <>
            <PromptRules
              key={model.id}
              model={model}
              rules={inventory.system_prompts}
              readOnly={readOnly}
              onSave={onSavePrompts}
            />
            {model.matching_payload_rules.length + model.matching_routing_rules.length > 0 && (
              <SheetSection title={t('models.other_rules')}>
                <div className={styles.chips}>
                  {model.matching_payload_rules.map((label) => (
                    <span className={styles.pill} key={`payload-${label}`}>
                      payload: {label}
                    </span>
                  ))}
                  {model.matching_routing_rules.map((label) => (
                    <span className={styles.pill} key={`routing-${label}`}>
                      routing: {label}
                    </span>
                  ))}
                </div>
              </SheetSection>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

/** Who serves the model, one section a channel. */
function Routes({
  model,
  inventory,
  readOnly,
  onToggleCredentialExclusion,
  onResetCredentialExclusions,
  onToggleChannelExclusion,
  onAddAlias,
  onRemoveAlias,
  onOpenCredential,
}: {
  model: InventoryCatalogModel;
  inventory: ModelsInventory;
  readOnly: boolean;
} & Pick<
  Parameters<typeof ModelInspectorSheet>[0],
  | 'onToggleCredentialExclusion'
  | 'onResetCredentialExclusions'
  | 'onToggleChannelExclusion'
  | 'onAddAlias'
  | 'onRemoveAlias'
  | 'onOpenCredential'
>) {
  const { t } = useTranslation();
  const channels = new Map<
    string,
    Array<{ credential: InventoryCredential; rows: InventoryCredentialModel[] }>
  >();
  for (const credential of inventory.credentials) {
    const rows = credential.models.filter(
      (row) => row.public_id === model.id || row.upstream_id === model.id
    );
    if (rows.length > 0)
      channels.set(credential.channel, [
        ...(channels.get(credential.channel) ?? []),
        { credential, rows },
      ]);
  }

  /** The rule that keeps the model out, which may be a wildcard for others as well. */
  const excludedBy = (rows: InventoryCredentialModel[], reasons: string[], rules: string[]) =>
    rows.find((row) => !row.active && reasons.includes(row.inactive_reason) && row.matched_rule)
      ?.matched_rule ??
    (rows.some((row) => row.active) ? undefined : rules.find((rule) => sameId(rule, model.id)));
  /** Rules see a model before it gets its alias, so a new one has to name the upstream model. */
  const upstreamOf = (rows: InventoryCredentialModel[]) =>
    rows.find((row) => row.active)?.upstream_id ?? model.id;
  const exclusionLabel = (rule: string | undefined, exclude: string, include: string) =>
    !rule ? t(exclude) : sameId(rule, model.id) ? t(include) : t('models.remove_rule', { rule });

  const aliasScope = (credential: InventoryCredential, row: InventoryCredentialModel) => {
    const matches = (alias: { name: string; alias: string }) =>
      sameId(alias.name, row.upstream_id) && sameId(alias.alias, row.public_id);
    if (credential.custom_aliases.some(matches))
      return { kind: 'credential' as const, credentialId: credential.id };
    return inventory.channel_defaults[credential.channel]?.model_aliases.some(matches)
      ? { kind: 'channel' as const, channel: credential.channel }
      : null;
  };

  return (
    <>
      {channels.size === 0 && <p className={styles.empty}>{t('models.no_backing')}</p>}
      {[...channels].map(([channel, members]) => {
        const oauth = members.some(({ credential }) => credential.auth_kind === 'oauth');
        const channelRule = excludedBy(
          members.flatMap(({ rows }) => rows),
          ['channel_excluded'],
          inventory.channel_defaults[channel]?.excluded_models ?? []
        );
        // One alias of the channel is on all of its credentials; say and remove it once.
        const aliases = new Map<string, { row: InventoryCredentialModel; scope: AliasScope }>();
        for (const { credential, rows } of members)
          for (const row of rows) {
            const scope = row.route_kind === 'direct' ? null : aliasScope(credential, row);
            if (scope)
              aliases.set(
                `${row.upstream_id}|${row.public_id}|${scope.kind === 'channel' ? '' : credential.id}`,
                { row, scope }
              );
          }
        return (
          <SheetSection
            key={channel}
            title={channel}
            action={
              oauth && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={readOnly}
                  onClick={() =>
                    void onToggleChannelExclusion(
                      channel,
                      channelRule ?? upstreamOf(members.flatMap(({ rows }) => rows))
                    )
                  }
                >
                  {exclusionLabel(
                    channelRule,
                    'models.exclude_in_channel',
                    'models.unexclude_in_channel'
                  )}
                </Button>
              )
            }
          >
            {[...aliases.values()].map(({ row, scope }) => (
              <div className={styles.itemHead} key={`${row.upstream_id}-${JSON.stringify(scope)}`}>
                <ModelStatusIcon kind="alias" />
                <code className={styles.itemText}>
                  {row.upstream_id} → {row.public_id}
                </code>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<IconTrash2 size={13} />}
                  disabled={readOnly}
                  onClick={() => void onRemoveAlias(scope, row.upstream_id, row.public_id)}
                >
                  {t('models.remove_alias')}
                </Button>
              </div>
            ))}
            {members.map(({ credential, rows }) => {
              const rule = excludedBy(
                rows,
                ['channel_excluded', 'credential_excluded'],
                credential.excluded_rules
              );
              const inherits = credential.exclusion_policy === 'inherits_channel';
              // An empty list means the list of the channel, so its only rule cannot be lifted here.
              const stuck = inherits && rule !== undefined && credential.excluded_rules.length < 2;
              return (
                <article className={styles.item} key={credential.id}>
                  <div className={styles.itemHead}>
                    <div className={styles.itemText}>
                      <button
                        type="button"
                        className={styles.credentialLink}
                        disabled={readOnly}
                        onClick={() => onOpenCredential(credential)}
                      >
                        {credentialName(credential)}
                      </button>
                      {rows.map((row) => (
                        <span className={styles.route} key={`${row.upstream_id}-${row.public_id}`}>
                          <ModelStatusIcon kind={credentialRowVisualKind(row)} />
                          {opinionLabel(t, {
                            credential,
                            model: row,
                            kind: credentialRowVisualKind(row),
                          })}
                        </span>
                      ))}
                    </div>
                    {credential.auth_kind === 'oauth' && credential.name && !stuck && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={readOnly}
                        // The first rule of a credential replaces the list of its channel.
                        title={inherits ? t('models.exclusion_replaces_channel') : undefined}
                        onClick={() =>
                          void onToggleCredentialExclusion(credential, rule ?? upstreamOf(rows))
                        }
                      >
                        {inherits && rule
                          ? t('models.allow_on_credential')
                          : exclusionLabel(
                              rule,
                              'models.exclude_on_credential',
                              'models.remove_credential_exclusion'
                            )}
                      </Button>
                    )}
                    {credential.exclusion_policy === 'custom_override' && credential.name && (
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={readOnly || credential.auth_kind !== 'oauth'}
                        onClick={() => void onResetCredentialExclusions(credential)}
                      >
                        {t('models.reset_inherit_channel')}
                      </Button>
                    )}
                  </div>
                </article>
              );
            })}
          </SheetSection>
        );
      })}
      <Button
        variant="secondary"
        size="sm"
        icon={<IconPlus size={14} />}
        disabled={readOnly}
        onClick={() =>
          // An alias of an alias is not possible, so it starts from the upstream model.
          onAddAlias(
            [...channels.values()].flat().flatMap(({ rows }) => rows)[0]?.upstream_id ?? model.id
          )
        }
      >
        {t('models.new_alias')}
      </Button>
    </>
  );
}
