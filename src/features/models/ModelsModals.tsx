import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { IconPlus, IconTrash2 } from '@/components/ui/icons';
import type {
  InventoryChannelDefaults,
  ModelsInventory,
  OAuthModelAlias,
} from '@/services/api/models';
import styles from './ModelsPage.module.scss';

type ChannelSetting = InventoryChannelDefaults['settings'][number];

const CATALOG_SOURCE_META = [
  {
    key: 'catalog',
    inventoryKey: 'catalog',
    label: 'models.catalog',
    hint: 'Primary model definitions catalog (models.json).',
  },
  {
    key: 'codex-catalog',
    inventoryKey: 'codex_catalog',
    label: 'models.codex-catalog',
    hint: 'Codex client templates catalog (codex_client_models.json).',
  },
  {
    key: 'codex-prompt',
    inventoryKey: 'codex_prompt',
    label: 'models.codex-prompt',
    hint: 'Codex client release instructions source (codex_prompt.md / GitHub releases).',
  },
  {
    key: 'devin-catalog',
    inventoryKey: 'devin_catalog',
    label: 'models.devin-catalog',
    hint: 'Devin catalog definitions (devin_models.json).',
  },
] as const;

export function ChannelDefaultsModal({
  channel,
  inventory,
  open,
  readOnly,
  onClose,
  onSave,
}: {
  channel: string | null;
  inventory: ModelsInventory;
  open: boolean;
  readOnly: boolean;
  onClose: () => void;
  onSave: (channel: string, defaults: InventoryChannelDefaults) => Promise<void>;
}) {
  const { t } = useTranslation();
  const defaults = channel ? inventory.channel_defaults[channel] : undefined;
  const [excludedText, setExcludedText] = useState('');
  const [aliases, setAliases] = useState<OAuthModelAlias[]>([]);
  const [settings, setSettings] = useState<ChannelSetting[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setExcludedText(defaults?.excluded_models.join('\n') ?? '');
    setAliases(defaults?.model_aliases.map((item) => ({ ...item })) ?? []);
    setSettings(defaults?.settings.map((item) => ({ ...item })) ?? []);
  }, [defaults, open]);

  const handleSave = async () => {
    if (!channel || readOnly) return;
    setSaving(true);
    try {
      const cleanedExcluded = excludedText
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean);
      const cleanedAliases: OAuthModelAlias[] = aliases
        .map((item) => {
          const next: OAuthModelAlias = { ...item, name: item.name.trim(), alias: item.alias.trim() };
          if (item.fork) next.fork = true;
          else delete next.fork;
          const displayName = item['display-name']?.trim();
          if (displayName) next['display-name'] = displayName;
          else delete next['display-name'];
          if (item['force-mapping']) next['force-mapping'] = true;
          else delete next['force-mapping'];
          return next;
        })
        .filter((item) => item.name && item.alias);
      const cleanedSettings: ChannelSetting[] = settings
        .map((item) => {
          const next: ChannelSetting = { ...item, name: item.name.trim() };
          const alias = item.alias?.trim();
          if (alias) next.alias = alias;
          else delete next.alias;
          if (item['max-context-length'] && item['max-context-length'] > 0) {
            next['max-context-length'] = item['max-context-length'];
          } else {
            delete next['max-context-length'];
          }
          return next;
        })
        .filter(
          (item) =>
            Boolean(item.name) &&
            (Boolean(item.alias) || Boolean(item['max-context-length']) || item.openapi !== undefined)
        );

      await onSave(channel, {
        excluded_models: cleanedExcluded,
        model_aliases: cleanedAliases,
        settings: cleanedSettings,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={`${t('models.channel_defaults', { defaultValue: 'Channel defaults' })}${channel ? ` · ${channel}` : ''}`}
      onClose={onClose}
      width="min(760px, 95vw)"
    >
      <div className={styles.modalStack}>
        <section className={styles.modalSection}>
          <div className={styles.sectionHeader}>
            <div>
              <h4 className={styles.sectionTitle}>Excluded models (oauth.excluded-models)</h4>
              <p className={styles.subtle}>
                One model ID or wildcard pattern per line (for example <code>gpt-4*</code>). Applies
                to every OAuth credential in this channel unless it defines a custom override.
              </p>
            </div>
          </div>
          <div className={styles.field}>
            <textarea
              id="channel-excluded"
              value={excludedText}
              onChange={(event) => setExcludedText(event.target.value)}
              disabled={readOnly}
              placeholder="claude-3-5-haiku-*"
              rows={4}
            />
          </div>
        </section>

        <section className={styles.modalSection}>
          <div className={styles.sectionHeader}>
            <div>
              <h4 className={styles.sectionTitle}>Model aliases &amp; forks (oauth.model-alias)</h4>
              <p className={styles.subtle}>
                Map upstream model IDs to public aliases. Enable Fork to keep the original ID
                advertised alongside the alias.
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={readOnly}
              icon={<IconPlus size={14} />}
              onClick={() => setAliases((current) => [...current, { name: '', alias: '' }])}
            >
              Add alias
            </Button>
          </div>
          {aliases.length === 0 ? (
            <p className={styles.subtle}>No channel aliases configured.</p>
          ) : (
            <div className={styles.structuredList}>
              {aliases.map((entry, index) => (
                <div className={styles.structuredRow} key={index}>
                  <input
                    aria-label="Upstream model name"
                    placeholder="Upstream model (name)"
                    value={entry.name}
                    disabled={readOnly}
                    onChange={(event) =>
                      setAliases((current) =>
                        current.map((item, i) =>
                          i === index ? { ...item, name: event.target.value } : item
                        )
                      )
                    }
                  />
                  <input
                    aria-label="Public alias"
                    placeholder="Public alias"
                    value={entry.alias}
                    disabled={readOnly}
                    onChange={(event) =>
                      setAliases((current) =>
                        current.map((item, i) =>
                          i === index ? { ...item, alias: event.target.value } : item
                        )
                      )
                    }
                  />
                  <input
                    aria-label="Display name"
                    placeholder="Display name (optional)"
                    value={entry['display-name'] ?? ''}
                    disabled={readOnly}
                    onChange={(event) =>
                      setAliases((current) =>
                        current.map((item, i) =>
                          i === index ? { ...item, 'display-name': event.target.value } : item
                        )
                      )
                    }
                  />
                  <label className={styles.checkInline}>
                    <input
                      type="checkbox"
                      checked={Boolean(entry.fork)}
                      disabled={readOnly}
                      onChange={(event) =>
                        setAliases((current) =>
                          current.map((item, i) =>
                            i === index ? { ...item, fork: event.target.checked } : item
                          )
                        )
                      }
                    />
                    Fork
                  </label>
                  <label className={styles.checkInline}>
                    <input
                      type="checkbox"
                      checked={Boolean(entry['force-mapping'])}
                      disabled={readOnly}
                      onChange={(event) =>
                        setAliases((current) =>
                          current.map((item, i) =>
                            i === index
                              ? { ...item, 'force-mapping': event.target.checked }
                              : item
                          )
                        )
                      }
                    />
                    Force
                  </label>
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="Remove alias"
                    disabled={readOnly}
                    onClick={() =>
                      setAliases((current) => current.filter((_, i) => i !== index))
                    }
                  >
                    <IconTrash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className={styles.modalSection}>
          <div className={styles.sectionHeader}>
            <div>
              <h4 className={styles.sectionTitle}>Channel settings (oauth.settings)</h4>
              <p className={styles.subtle}>
                Override context window limits per model or alias for this OAuth channel.
              </p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={readOnly}
              icon={<IconPlus size={14} />}
              onClick={() => setSettings((current) => [...current, { name: '' }])}
            >
              Add setting
            </Button>
          </div>
          {settings.length === 0 ? (
            <p className={styles.subtle}>No channel settings configured.</p>
          ) : (
            <div className={styles.structuredList}>
              {settings.map((entry, index) => (
                <div className={styles.structuredRowCompact} key={index}>
                  <input
                    aria-label="Setting model name"
                    placeholder="Model name"
                    value={entry.name}
                    disabled={readOnly}
                    onChange={(event) =>
                      setSettings((current) =>
                        current.map((item, i) =>
                          i === index ? { ...item, name: event.target.value } : item
                        )
                      )
                    }
                  />
                  <input
                    aria-label="Setting alias"
                    placeholder="Alias (optional)"
                    value={entry.alias ?? ''}
                    disabled={readOnly}
                    onChange={(event) =>
                      setSettings((current) =>
                        current.map((item, i) =>
                          i === index ? { ...item, alias: event.target.value } : item
                        )
                      )
                    }
                  />
                  <input
                    aria-label="Max context length"
                    type="number"
                    min={0}
                    placeholder="max-context-length"
                    value={entry['max-context-length'] ?? ''}
                    disabled={readOnly}
                    onChange={(event) => {
                      const raw = event.target.value.trim();
                      const parsed = raw === '' ? undefined : Number(raw);
                      setSettings((current) =>
                        current.map((item, i) =>
                          i === index
                            ? {
                                ...item,
                                'max-context-length':
                                  parsed !== undefined && Number.isFinite(parsed)
                                    ? parsed
                                    : undefined,
                              }
                            : item
                        )
                      );
                    }}
                  />
                  <button
                    type="button"
                    className={styles.iconButton}
                    aria-label="Remove setting"
                    disabled={readOnly}
                    onClick={() =>
                      setSettings((current) => current.filter((_, i) => i !== index))
                    }
                  >
                    <IconTrash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      <div className={styles.sheetActions}>
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel', { defaultValue: 'Cancel' })}
        </Button>
        <Button disabled={readOnly || !channel} loading={saving} onClick={() => void handleSave()}>
          {t('models.save_channel_defaults', { defaultValue: 'Save channel defaults' })}
        </Button>
      </div>
    </Modal>
  );
}

export function CatalogSourcesModal({
  inventory,
  open,
  readOnly,
  onClose,
  onSave,
}: {
  inventory: ModelsInventory;
  open: boolean;
  readOnly: boolean;
  onClose: () => void;
  onSave: (values: Record<string, string>, syncAfter: boolean) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [values, setValues] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setValues({
      catalog: inventory.catalogs.catalog.source,
      'codex-catalog': inventory.catalogs.codex_catalog.source,
      'codex-prompt': inventory.catalogs.codex_prompt.source,
      'devin-catalog': inventory.catalogs.devin_catalog.source,
    });
  }, [inventory, open]);

  const submit = async (syncAfter: boolean) => {
    setSaving(true);
    try {
      await onSave(values, syncAfter);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={t('models.catalog_sources', { defaultValue: 'Catalog sources' })}
      onClose={onClose}
      width={660}
    >
      <div className={styles.formGrid}>
        {CATALOG_SOURCE_META.map((item) => {
          const status = inventory.catalogs[item.inventoryKey]?.status ?? 'default';
          return (
            <div className={`${styles.field} ${styles.fieldFull}`} key={item.key}>
              <label htmlFor={`catalog-${item.key}`} className={styles.fieldLabelRow}>
                <span>{item.label}</span>
                <span className={styles.pill}>{status}</span>
              </label>
              <input
                id={`catalog-${item.key}`}
                value={values[item.key] ?? ''}
                onChange={(event) =>
                  setValues((current) => ({ ...current, [item.key]: event.target.value }))
                }
                disabled={readOnly}
                placeholder={t('models.default_catalog_placeholder', {
                  defaultValue: 'Default (embedded / official remote)',
                })}
              />
              <span className={styles.subtle}>{item.hint}</span>
            </div>
          );
        })}
      </div>
      <p className={styles.subtle} style={{ marginTop: 12 }}>
        {t('models.catalog_sources_hint', {
          defaultValue:
            "Leave a field empty to inherit CPA's bundled/official default, or enter an http(s) URL or absolute file path. Sparse models.overrides stay layered on top when catalogs update.",
        })}
      </p>
      <div className={styles.sheetActions}>
        <Button variant="secondary" onClick={onClose}>
          {t('common.cancel', { defaultValue: 'Cancel' })}
        </Button>
        <Button
          variant="secondary"
          disabled={readOnly}
          loading={saving}
          onClick={() => void submit(false)}
        >
          {t('common.save', { defaultValue: 'Save' })}
        </Button>
        <Button disabled={readOnly} loading={saving} onClick={() => void submit(true)}>
          {t('models.save_and_update_catalog', { defaultValue: 'Save & Update Catalog' })}
        </Button>
      </div>
    </Modal>
  );
}
