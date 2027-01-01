import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import type { ModelsInventory, OAuthModelAlias } from '@/services/api/models';
import { ModelStatusIcon } from './ModelStatusIcon';
import { credentialName } from './modelsWorkbenchModel';
import styles from './ModelsPage.module.scss';

export type AliasScope =
  { kind: 'channel'; channel: string } | { kind: 'credential'; credentialId: string };

/**
 * Publishes a model of a channel or a credential under another name. An alias belongs to who
 * serves the model rather than to the model itself, so there is one dialog for all of them.
 */
export function AliasDialog({
  inventory,
  initialModel,
  onClose,
  onSave,
}: {
  inventory: ModelsInventory;
  /** The model to start with, when opened from one. */
  initialModel: string;
  onClose: () => void;
  onSave: (scope: AliasScope, alias: OAuthModelAlias) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [source, setSource] = useState(initialModel);
  const [scopeValue, setScopeValue] = useState('');
  const [alias, setAlias] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [keepOriginal, setKeepOriginal] = useState(true);
  const [forceMapping, setForceMapping] = useState(false);
  const [saving, setSaving] = useState(false);

  const oauth = useMemo(
    () => inventory.credentials.filter((item) => item.auth_kind === 'oauth' && !item.disabled),
    [inventory.credentials]
  );
  const sources = useMemo(() => {
    const channels = new Map<string, Set<string>>();
    for (const credential of oauth)
      for (const { upstream_id } of credential.models)
        channels.set(
          upstream_id,
          (channels.get(upstream_id) ?? new Set<string>()).add(credential.channel)
        );
    return [...channels]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([id, names]) => ({ value: id, label: id, description: [...names].join(', ') }));
  }, [oauth]);

  const offering = oauth.filter((item) =>
    item.models.some((model) => model.upstream_id === source)
  );
  const scopes = [
    ...[...new Set(offering.map((item) => item.channel))].map((channel) => ({
      value: `channel:${channel}`,
      label: channel,
      description: t('models.alias_scope_channel'),
    })),
    ...offering
      .filter((item) => item.name)
      .map((item) => ({
        value: `credential:${item.id}`,
        label: credentialName(item),
        description: t('models.alias_scope_credential', { channel: item.channel }),
      })),
  ];
  // Until someone picks another one, the first channel that has the model.
  const scope = scopes.find((item) => item.value === scopeValue) ?? scopes[0];
  const publicId = alias.trim();
  const taken = inventory.catalog_models.some(
    (model) => model.id === publicId && model.backing_count > 0
  );
  const same = publicId !== '' && publicId === source;

  const save = async () => {
    if (!scope) return;
    setSaving(true);
    const at = scope.value.indexOf(':');
    const id = scope.value.slice(at + 1);
    const saved = await onSave(
      scope.value.startsWith('channel:')
        ? { kind: 'channel', channel: id }
        : { kind: 'credential', credentialId: id },
      {
        name: source,
        alias: publicId,
        ...(keepOriginal ? { fork: true } : {}),
        ...(displayName.trim() ? { 'display-name': displayName.trim() } : {}),
        ...(forceMapping ? { 'force-mapping': true } : {}),
      }
    );
    setSaving(false);
    if (saved) onClose();
  };

  return (
    <Modal
      open
      title={t('models.new_alias')}
      onClose={onClose}
      width={560}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            disabled={!scope || !publicId || same}
            loading={saving}
            onClick={() => void save()}
          >
            {t('models.save_alias')}
          </Button>
        </>
      }
    >
      <div className={styles.aliasForm}>
        <div className={styles.aliasPair}>
          <div className="form-group">
            <label id="alias-source">{t('models.alias_source')}</label>
            <Select
              ariaLabelledBy="alias-source"
              value={source}
              options={sources}
              searchable
              placeholder={t('models.alias_source_placeholder')}
              searchPlaceholder={t('models.alias_source_placeholder')}
              emptyLabel={t('models.no_models')}
              dropdownMinWidth={360}
              onChange={setSource}
            />
          </div>
          <span className={styles.aliasArrow}>
            <ModelStatusIcon kind="alias" size={18} />
          </span>
          <Input
            label={t('models.alias_public')}
            value={alias}
            placeholder="my-model"
            spellCheck={false}
            error={same ? t('models.alias_same') : undefined}
            onChange={(event) => setAlias(event.target.value)}
          />
        </div>

        <div className="form-group">
          <label id="alias-scope">{t('models.alias_scope')}</label>
          <Select
            ariaLabelledBy="alias-scope"
            value={scope?.value ?? ''}
            options={scopes}
            disabled={scopes.length === 0}
            placeholder={t('models.alias_scope_empty')}
            onChange={setScopeValue}
          />
        </div>
        <Input
          label={t('models.alias_display_name')}
          value={displayName}
          onChange={(event) => setDisplayName(event.target.value)}
        />
        <ToggleSwitch
          checked={keepOriginal}
          label={t('models.alias_keep_original')}
          onChange={setKeepOriginal}
        />
        <ToggleSwitch
          checked={forceMapping}
          label={t('models.alias_force_mapping')}
          onChange={setForceMapping}
        />

        {scope && publicId && !same && (
          <p className={styles.aliasResult} role="status">
            {t(keepOriginal ? 'models.alias_result_fork' : 'models.alias_result_replace', {
              scope: scope.label,
              source,
              alias: publicId,
            })}
            {taken && ` ${t('models.alias_result_shared', { alias: publicId })}`}
          </p>
        )}
      </div>
    </Modal>
  );
}
