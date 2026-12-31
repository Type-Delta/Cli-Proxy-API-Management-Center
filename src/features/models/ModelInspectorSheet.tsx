import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconPlus, IconRefreshCw, IconTrash2, IconX } from '@/components/ui/icons';
import type {
  InventoryCatalogModel,
  InventoryCredential,
  InventorySystemPrompt,
  ModelOverride,
  ModelsInventory,
  OAuthModelAlias,
  PayloadModelRule,
} from '@/services/api/models';
import {
  catalogStatusVisualKind,
  credentialRowVisualKind,
  exclusionPolicyLabel,
  promptMatchesModel,
  promptRuleKey,
  resetOverrideField,
  sparseOverrideDiff,
} from './modelsWorkbenchModel';
import { ModelStatusIcon } from './ModelStatusIcon';
import styles from './ModelsPage.module.scss';

export type InspectorTab = 'routes' | 'metadata' | 'prompts';

const THINKING_LEVEL_OPTIONS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const MODALITY_PRESETS = ['text', 'image', 'audio', 'video', 'file'];
const PROTOCOL_OPTIONS = ['', 'claude', 'openai', 'responses', 'gemini'];

interface ThinkingDraft {
  levels?: string[];
  modes?: string[];
  min?: number;
  max?: number;
  'zero-allowed'?: boolean;
  'dynamic-allowed'?: boolean;
  'disable-type'?: string;
}

function asThinkingDraft(value: unknown): ThinkingDraft {
  if (!value || typeof value !== 'object') return {};
  const obj = value as Record<string, unknown>;
  const zeroAllowed =
    typeof obj['zero-allowed'] === 'boolean'
      ? obj['zero-allowed']
      : typeof obj.zero_allowed === 'boolean'
        ? obj.zero_allowed
        : undefined;
  const dynamicAllowed =
    typeof obj['dynamic-allowed'] === 'boolean'
      ? obj['dynamic-allowed']
      : typeof obj.dynamic_allowed === 'boolean'
        ? obj.dynamic_allowed
        : undefined;
  const disableType =
    typeof obj['disable-type'] === 'string'
      ? obj['disable-type']
      : typeof obj.disable_type === 'string'
        ? obj.disable_type
        : undefined;
  return {
    levels: Array.isArray(obj.levels)
      ? obj.levels.filter((item): item is string => typeof item === 'string')
      : undefined,
    modes: Array.isArray(obj.modes)
      ? obj.modes.filter((item): item is string => typeof item === 'string')
      : undefined,
    min: typeof obj.min === 'number' ? obj.min : undefined,
    max: typeof obj.max === 'number' ? obj.max : undefined,
    'zero-allowed': zeroAllowed,
    'dynamic-allowed': dynamicAllowed,
    'disable-type': disableType,
  };
}

function compactThinkingDraft(draft: ThinkingDraft): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {};
  if (draft.levels !== undefined) out.levels = draft.levels;
  if (draft.modes !== undefined) out.modes = draft.modes;
  if (draft.min !== undefined) out.min = draft.min;
  if (draft.max !== undefined) out.max = draft.max;
  if (draft['zero-allowed'] !== undefined) out['zero-allowed'] = draft['zero-allowed'];
  if (draft['dynamic-allowed'] !== undefined) out['dynamic-allowed'] = draft['dynamic-allowed'];
  if (draft['disable-type'] !== undefined) out['disable-type'] = draft['disable-type'];
  return Object.keys(out).length > 0 ? out : undefined;
}

function formatThinkingSummary(value: unknown): string {
  const t = asThinkingDraft(value);
  const parts: string[] = [];
  if (t.levels && t.levels.length > 0) parts.push(`levels: ${t.levels.join(', ')}`);
  if (t.min !== undefined || t.max !== undefined) parts.push(`budget: ${t.min ?? 0}–${t.max ?? '∞'}`);
  if (t['dynamic-allowed']) parts.push('dynamic');
  if (t['zero-allowed']) parts.push('zero-allowed');
  return parts.length > 0 ? parts.join(' · ') : 'None';
}

export function ModelInspectorSheet({
  model,
  initialTab,
  openNewPrompt,
  inventory,
  readOnly,
  onClose,
  onSaveOverride,
  onSavePrompts,
  onToggleCredentialExclusion,
  onResetCredentialExclusions,
  onToggleChannelExclusion,
  onSaveChannelAlias,
  onSaveCredentialAlias,
}: {
  model: InventoryCatalogModel | null;
  initialTab: InspectorTab;
  openNewPrompt: boolean;
  inventory: ModelsInventory;
  readOnly: boolean;
  onClose: () => void;
  onSaveOverride: (modelId: string, override: ModelOverride | null) => Promise<void>;
  onSavePrompts: (rules: InventorySystemPrompt[]) => Promise<void>;
  onToggleCredentialExclusion: (credential: InventoryCredential, modelId: string) => Promise<void>;
  onResetCredentialExclusions: (credential: InventoryCredential) => Promise<void>;
  onToggleChannelExclusion: (channel: string, modelId: string) => Promise<void>;
  onSaveChannelAlias: (channel: string, alias: OAuthModelAlias) => Promise<void>;
  onSaveCredentialAlias: (credential: InventoryCredential, alias: OAuthModelAlias) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [tab, setTab] = useState<InspectorTab>(initialTab);
  const [draft, setDraft] = useState<ModelOverride>({});
  const [editingPromptIndex, setEditingPromptIndex] = useState<number | 'new' | null>(null);
  const [promptDraft, setPromptDraft] = useState<InventorySystemPrompt | null>(null);
  const [promptModelsText, setPromptModelsText] = useState('');
  const [promptProtocol, setPromptProtocol] = useState('');
  const [promptError, setPromptError] = useState<string | null>(null);

  // Alias form state: `name` is upstream model ID, `alias` is new public alias.
  const [aliasUpstream, setAliasUpstream] = useState('');
  const [aliasPublic, setAliasPublic] = useState('');
  const [aliasDisplayName, setAliasDisplayName] = useState('');
  const [aliasFork, setAliasFork] = useState(true);
  const [aliasForceMapping, setAliasForceMapping] = useState(false);
  const [aliasScope, setAliasScope] = useState('');
  const [saving, setSaving] = useState(false);

  const matchingCredentials = useMemo(() => {
    if (!model) return [];
    return inventory.credentials.filter((credential) =>
      credential.models.some((item) => item.public_id === model.id || item.upstream_id === model.id)
    );
  }, [inventory.credentials, model]);

  const channels = useMemo(
    () =>
      [...new Set(matchingCredentials.filter((c) => c.auth_kind === 'oauth').map((c) => c.channel))],
    [matchingCredentials]
  );

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, model?.id]);

  useEffect(() => {
    if (!model) return;
    setDraft(model.override ? { ...model.override } : {});
    setAliasUpstream(model.metadata_model_id || model.id);
    setAliasPublic('');
    setAliasDisplayName('');
    setAliasFork(true);
    setAliasForceMapping(false);
    const defaultChannel = channels[0] ?? Object.keys(inventory.channel_defaults)[0] ?? '';
    setAliasScope(defaultChannel ? `channel:${defaultChannel}` : '');
    if (openNewPrompt) {
      setEditingPromptIndex('new');
      setPromptDraft({
        id: `prompt-${Date.now().toString(36)}`,
        name: `${model.id} system prompt`,
        enabled: true,
        mode: 'prepend',
        models: [{ name: model.id }],
        content: '',
      });
      setPromptModelsText(model.id);
      setPromptProtocol('');
    } else {
      setEditingPromptIndex(null);
      setPromptDraft(null);
    }
  }, [model?.id, model?.override, openNewPrompt]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!model) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [model, onClose]);

  if (!model) return null;

  const defaults = model.defaults ?? {};
  const thinkingDraft = asThinkingDraft(draft.thinking);

  const updateField = <K extends keyof ModelOverride>(field: K, value: ModelOverride[K]) =>
    setDraft((current) => ({ ...current, [field]: value }));

  const clearField = (field: keyof ModelOverride) =>
    setDraft((current) => resetOverrideField(current, field));

  const updateThinking = (patch: Partial<ThinkingDraft>) => {
    const base = draft.thinking ? asThinkingDraft(draft.thinking) : {};
    const next = compactThinkingDraft({ ...base, ...patch });
    if (!next) {
      clearField('thinking');
      return;
    }
    updateField('thinking', next);
  };

  const toggleThinkingLevel = (level: string) => {
    const current =
      draft.thinking !== undefined
        ? thinkingDraft.levels ?? []
        : asThinkingDraft(defaults.thinking).levels ?? [];
    const next = current.includes(level)
      ? current.filter((item) => item !== level)
      : [...current, level];
    updateThinking({ levels: next });
  };

  const toggleModality = (field: 'input-modalities' | 'output-modalities', modality: string) => {
    const defaultList =
      field === 'input-modalities'
        ? defaults.input_modalities ?? []
        : defaults.output_modalities ?? [];
    const current = Array.isArray(draft[field]) ? draft[field] : defaultList;
    const exists = current.some((item) => item.toLowerCase() === modality);
    const next = exists
      ? current.filter((item) => item.toLowerCase() !== modality)
      : [...current, modality];
    updateField(field, next);
  };

  const handleSaveMetadata = async () => {
    setSaving(true);
    try {
      const diff = sparseOverrideDiff(draft, defaults as Record<string, unknown>);
      await onSaveOverride(model.id, Object.keys(diff).length > 0 ? diff : null);
    } finally {
      setSaving(false);
    }
  };

  const handleSaveAliasSubmit = async () => {
    const name = aliasUpstream.trim();
    const alias = aliasPublic.trim();
    if (!name || !alias || !aliasScope) return;
    const entry: OAuthModelAlias = {
      name,
      alias,
      ...(aliasFork ? { fork: true } : {}),
      ...(aliasDisplayName.trim() ? { 'display-name': aliasDisplayName.trim() } : {}),
      ...(aliasForceMapping ? { 'force-mapping': true } : {}),
    };
    setSaving(true);
    try {
      if (aliasScope.startsWith('cred:')) {
        const credId = aliasScope.slice(5);
        const cred = matchingCredentials.find((c) => c.id === credId);
        if (cred) await onSaveCredentialAlias(cred, entry);
      } else if (aliasScope.startsWith('channel:')) {
        const channel = aliasScope.slice(8);
        await onSaveChannelAlias(channel, entry);
      }
      setAliasPublic('');
      setAliasDisplayName('');
    } finally {
      setSaving(false);
    }
  };

  const openEditPrompt = (rule: InventorySystemPrompt, index: number) => {
    setEditingPromptIndex(index);
    setPromptDraft({ ...rule, models: rule.models.map((m) => ({ ...m })) });
    setPromptModelsText(rule.models.map((m) => m.name).join('\n'));
    setPromptProtocol(rule.models[0]?.protocol ?? '');
    setPromptError(null);
  };

  const openCreatePrompt = () => {
    setEditingPromptIndex('new');
    setPromptDraft({
      id: `prompt-${Date.now().toString(36)}`,
      name: `${model.id} system prompt`,
      enabled: true,
      mode: 'prepend',
      models: [{ name: model.id }],
      content: '',
    });
    setPromptModelsText(model.id);
    setPromptProtocol('');
    setPromptError(null);
  };

  const handleSavePromptDraft = async () => {
    if (!promptDraft || !promptDraft.name.trim()) return;
    const candidateKey = (promptDraft.id?.trim() || promptDraft.name.trim()).toLowerCase();
    const duplicate = inventory.system_prompts.some((item, idx) => {
      if (editingPromptIndex !== 'new' && idx === editingPromptIndex) return false;
      return promptRuleKey(item).toLowerCase() === candidateKey;
    });
    if (duplicate) {
      setPromptError(
        t('models.duplicate_prompt_error', {
          defaultValue: 'A system prompt rule with this ID or name already exists.',
        })
      );
      return;
    }
    setPromptError(null);

    const patterns = promptModelsText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    if (patterns.length === 0) patterns.push(model.id);

    // Preserve advanced PayloadModelRule fields (from-protocol, headers, match, exist, etc.)
    // on existing model selectors instead of reconstructing bare {name, protocol} objects.
    const existingByName = new Map<string, PayloadModelRule[]>();
    for (const entry of promptDraft.models) {
      const key = entry.name.trim().toLowerCase();
      const bucket = existingByName.get(key) ?? [];
      bucket.push(entry);
      existingByName.set(key, bucket);
    }
    const originalProtocol = promptDraft.models[0]?.protocol ?? '';
    const protocolChanged = promptProtocol !== originalProtocol;

    const nextModels: PayloadModelRule[] = patterns.map((name) => {
      const bucket = existingByName.get(name.toLowerCase());
      const preserved = bucket?.shift();
      if (preserved) {
        const nextEntry: PayloadModelRule = { ...preserved, name };
        if (protocolChanged) {
          if (promptProtocol) nextEntry.protocol = promptProtocol;
          else delete nextEntry.protocol;
        }
        return nextEntry;
      }
      return {
        name,
        ...(promptProtocol ? { protocol: promptProtocol } : {}),
      };
    });

    const normalizedRule: InventorySystemPrompt = {
      ...promptDraft,
      id: promptDraft.id?.trim() || undefined,
      name: promptDraft.name.trim(),
      models: nextModels,
    };
    const nextRules =
      editingPromptIndex === 'new' || editingPromptIndex === null
        ? [...inventory.system_prompts, normalizedRule]
        : inventory.system_prompts.map((item, idx) =>
            idx === editingPromptIndex ? normalizedRule : item
          );
    setSaving(true);
    try {
      await onSavePrompts(nextRules);
      setEditingPromptIndex(null);
      setPromptDraft(null);
    } finally {
      setSaving(false);
    }
  };

  const togglePromptAttachment = async (rule: InventorySystemPrompt, index: number) => {
    const exactIndex = rule.models.findIndex(
      (entry) => entry.name.toLowerCase() === model.id.toLowerCase()
    );
    const nextModels =
      exactIndex >= 0
        ? rule.models.filter((_, i) => i !== exactIndex)
        : [...rule.models, { name: model.id }];
    // CPA requires at least one model pattern on a system-prompt rule; deleting the last pattern removes the rule.
    const nextRules =
      nextModels.length === 0
        ? inventory.system_prompts.filter((_, i) => i !== index)
        : inventory.system_prompts.map((item, i) =>
            i === index ? { ...item, models: nextModels } : item
          );
    await onSavePrompts(nextRules);
  };

  const deletePromptRule = async (index: number) => {
    await onSavePrompts(inventory.system_prompts.filter((_, i) => i !== index));
    if (editingPromptIndex === index) {
      setEditingPromptIndex(null);
      setPromptDraft(null);
    }
  };

  const webSearchState: 'default' | 'true' | 'false' =
    draft['web-search'] === undefined ? 'default' : draft['web-search'] ? 'true' : 'false';

  const portalTarget =
    typeof document !== 'undefined' ? (document.fullscreenElement ?? document.body) : null;

  const content = (
    <>
      <div className={styles.sheetBackdrop} onClick={onClose} aria-hidden="true" />
      <aside
        className={styles.drawer}
        role="dialog"
        aria-modal="false"
        aria-label={`Model inspector for ${model.id}`}
      >
        <header className={styles.drawerHeader}>
          <div className={styles.drawerTitleBlock}>
            <div className={styles.drawerTitleRow}>
              <ModelStatusIcon kind={catalogStatusVisualKind(model.status)} size={16} />
              <h2 className={styles.drawerTitle}>{model.id}</h2>
            </div>
            <div className={styles.drawerSubtitle}>
              <span className={styles.pill}>{model.status.replace('_', ' ')}</span>
              <span>
                {model.backing_count}/{model.total_count} backing
              </span>
              {model.excluded_count > 0 && (
                <span className={`${styles.badge} ${styles.disabled}`}>
                  {model.excluded_count} excluded
                </span>
              )}
              {model.edited_fields.length > 0 && (
                <span className={`${styles.badge} ${styles.editedBadge}`}>
                  {model.edited_fields.length} edited
                </span>
              )}
            </div>
          </div>
          <button
            type="button"
            className={styles.iconButton}
            onClick={onClose}
            aria-label="Close inspector"
          >
            <IconX size={18} />
          </button>
        </header>

        <div className={styles.tabs} role="tablist">
          {(
            [
              ['routes', t('models.routes', { defaultValue: 'Routes & Exclusions' })],
              ['metadata', t('models.metadata', { defaultValue: 'Metadata & Capabilities' })],
              ['prompts', t('models.prompts_rules', { defaultValue: 'System Prompts & Rules' })],
            ] as const
          ).map(([id, label]) => (
            <button
              className={styles.tab}
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className={styles.drawerBody}>
          {tab === 'routes' && (
            <div className={styles.modalStack}>
              <p className={styles.subtle}>
                Every credential exposing or excluding <code>{model.id}</code> with exact upstream
                route mapping and rule attribution.
              </p>
              {matchingCredentials.length === 0 ? (
                <div className={styles.empty}>
                  No active credential currently backs this model. It exists in{' '}
                  <code>models.overrides</code>.
                </div>
              ) : (
                matchingCredentials.map((credential) => {
                  const rows = credential.models.filter(
                    (item) => item.public_id === model.id || item.upstream_id === model.id
                  );
                  const matchedCredRule =
                    rows.find(
                      (row) =>
                        !row.active &&
                        row.inactive_reason === 'credential_excluded' &&
                        Boolean(row.matched_rule)
                    )?.matched_rule ??
                    credential.excluded_rules.find(
                      (rule) => rule.toLowerCase() === model.id.toLowerCase()
                    );
                  const targetRule = matchedCredRule ?? model.id;
                  return (
                    <div className={styles.inspectorCard} key={credential.id}>
                      <div className={styles.credentialTop}>
                        <div>
                          <div className={styles.credentialName}>
                            {credential.display_name || credential.name || credential.id}
                          </div>
                          <div className={styles.subtle}>
                            {credential.channel} ·{' '}
                            {exclusionPolicyLabel(credential.exclusion_policy)}
                          </div>
                        </div>
                        <span
                          className={`${styles.badge} ${credential.disabled ? styles.disabled : ''}`}
                        >
                          {credential.disabled
                            ? 'Disabled'
                            : credential.auth_kind === 'oauth'
                              ? 'OAuth'
                              : 'API Key'}
                        </span>
                      </div>
                      <div className={styles.routeRows}>
                        {rows.map((row) => (
                          <div
                            className={styles.routeRowDetail}
                            key={`${row.upstream_id}-${row.public_id}`}
                          >
                            <ModelStatusIcon kind={credentialRowVisualKind(row)} size={13} />
                            <code>
                              {row.upstream_id === row.public_id
                                ? row.public_id
                                : `${row.upstream_id} → ${row.public_id}`}
                            </code>
                            <span className={styles.pill}>{row.route_kind}</span>
                            <span
                              className={`${styles.subtle} ${!row.active ? styles.disabled : ''}`}
                            >
                              {row.active
                                ? row.quota_exceeded
                                  ? 'cooldown'
                                  : 'active'
                                : row.inactive_reason.replace(/_/g, ' ') || 'inactive'}
                              {row.matched_rule ? ` (${row.matched_rule})` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                      {credential.auth_kind === 'oauth' && credential.name && (
                        <div className={styles.inlineActions}>
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={readOnly}
                            onClick={() => void onToggleCredentialExclusion(credential, targetRule)}
                          >
                            {matchedCredRule
                              ? matchedCredRule.toLowerCase() !== model.id.toLowerCase()
                                ? t('models.remove_rule', {
                                    rule: matchedCredRule,
                                    defaultValue: `Remove rule "${matchedCredRule}"`,
                                  })
                                : t('models.remove_credential_exclusion', {
                                    defaultValue: 'Remove credential exclusion',
                                  })
                              : t('models.exclude_on_credential', {
                                  defaultValue: 'Exclude on this credential',
                                })}
                          </Button>
                          {credential.exclusion_policy === 'custom_override' && (
                            <Button
                              size="sm"
                              variant="ghost"
                              disabled={readOnly}
                              onClick={() => void onResetCredentialExclusions(credential)}
                            >
                              {t('models.reset_inherit_channel', {
                                defaultValue: 'Reset to inherit channel',
                              })}
                            </Button>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}

              <div className={styles.notice}>
                Setting a per-credential exclusion switches that credential to{' '}
                <strong>Custom override</strong>, replacing its channel&apos;s{' '}
                <code>oauth.excluded-models</code> list. Use{' '}
                <strong>Reset to inherit channel</strong> to revert.
              </div>

              {channels.length > 0 && (
                <section className={styles.modalSection}>
                  <h4 className={styles.sectionTitle}>
                    {t('models.channel_exclusions', { defaultValue: 'Channel-wide exclusions' })}
                  </h4>
                  {channels.map((channel) => {
                    const matchedChannelRule =
                      matchingCredentials
                        .filter((c) => c.channel === channel)
                        .flatMap((c) => c.models)
                        .find(
                          (row) =>
                            (row.public_id === model.id || row.upstream_id === model.id) &&
                            !row.active &&
                            row.inactive_reason === 'channel_excluded' &&
                            Boolean(row.matched_rule)
                        )?.matched_rule ??
                      inventory.channel_defaults[channel]?.excluded_models.find(
                        (item) => item.toLowerCase() === model.id.toLowerCase()
                      );
                    const targetChannelRule = matchedChannelRule ?? model.id;
                    return (
                      <div className={styles.channelActionRow} key={channel}>
                        <span>
                          <code>{channel}</code> channel default
                        </span>
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={readOnly}
                          onClick={() => void onToggleChannelExclusion(channel, targetChannelRule)}
                        >
                          {matchedChannelRule
                            ? matchedChannelRule.toLowerCase() !== model.id.toLowerCase()
                              ? t('models.remove_rule', {
                                  rule: matchedChannelRule,
                                  defaultValue: `Remove rule "${matchedChannelRule}"`,
                                })
                              : t('models.unexclude_in_channel', {
                                  defaultValue: 'Unexclude in channel',
                                })
                            : t('models.exclude_in_channel', {
                                defaultValue: 'Exclude in channel',
                              })}
                        </Button>
                      </div>
                    );
                  })}
                </section>
              )}

              <section className={styles.modalSection}>
                <h4 className={styles.sectionTitle}>Add alias or fork</h4>
                <div className={styles.formGrid}>
                  <div className={styles.field}>
                    <label htmlFor="inspector-alias-upstream">Upstream model (name)</label>
                    <input
                      id="inspector-alias-upstream"
                      value={aliasUpstream}
                      onChange={(event) => setAliasUpstream(event.target.value)}
                      disabled={readOnly}
                    />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="inspector-alias-public">New public alias</label>
                    <input
                      id="inspector-alias-public"
                      value={aliasPublic}
                      onChange={(event) => setAliasPublic(event.target.value)}
                      placeholder="my-model-alias"
                      disabled={readOnly}
                    />
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="inspector-alias-scope">Target scope</label>
                    <select
                      id="inspector-alias-scope"
                      value={aliasScope}
                      onChange={(event) => setAliasScope(event.target.value)}
                      disabled={readOnly}
                    >
                      {channels.map((channel) => (
                        <option key={`channel:${channel}`} value={`channel:${channel}`}>
                          Channel: {channel}
                        </option>
                      ))}
                      {matchingCredentials
                        .filter((c) => c.auth_kind === 'oauth' && c.name)
                        .map((cred) => (
                          <option key={`cred:${cred.id}`} value={`cred:${cred.id}`}>
                            Credential: {cred.display_name || cred.name}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div className={styles.field}>
                    <label htmlFor="inspector-alias-display">Display name (optional)</label>
                    <input
                      id="inspector-alias-display"
                      value={aliasDisplayName}
                      onChange={(event) => setAliasDisplayName(event.target.value)}
                      placeholder="Optional label"
                      disabled={readOnly}
                    />
                  </div>
                </div>
                <div className={styles.inlineChecks}>
                  <label className={styles.checkInline}>
                    <input
                      type="checkbox"
                      checked={aliasFork}
                      disabled={readOnly}
                      onChange={(event) => setAliasFork(event.target.checked)}
                    />
                    Fork (keep original model ID advertised)
                  </label>
                  <label className={styles.checkInline}>
                    <input
                      type="checkbox"
                      checked={aliasForceMapping}
                      disabled={readOnly}
                      onChange={(event) => setAliasForceMapping(event.target.checked)}
                    />
                    Force mapping
                  </label>
                </div>
                <div className={styles.inlineActions}>
                  <Button
                    size="sm"
                    disabled={readOnly || !aliasUpstream.trim() || !aliasPublic.trim() || !aliasScope}
                    loading={saving}
                    onClick={() => void handleSaveAliasSubmit()}
                  >
                    Save alias
                  </Button>
                </div>
              </section>
            </div>
          )}

          {tab === 'metadata' && (
            <div className={styles.modalStack}>
              <p className={styles.subtle}>
                Sparse overrides layered on live CPA catalogs (<code>models.overrides</code>).
                Resetting any field immediately falls back to the synced catalog default.
              </p>

              <div className={styles.formGrid}>
                <div className={`${styles.field} ${styles.fieldFull}`}>
                  <div className={styles.fieldLabelRow}>
                    <label htmlFor="override-display-name">
                      Display name{' '}
                      {draft['display-name'] !== undefined ? (
                        <span className={styles.edited}>Edited</span>
                      ) : (
                        <span className={styles.subtle}>Default</span>
                      )}
                    </label>
                    <button
                      type="button"
                      className={styles.resetLink}
                      disabled={readOnly || draft['display-name'] === undefined}
                      onClick={() => clearField('display-name')}
                    >
                      Reset
                    </button>
                  </div>
                  <input
                    id="override-display-name"
                    value={draft['display-name'] ?? ''}
                    placeholder={defaults.display_name || 'Catalog default'}
                    onChange={(event) => updateField('display-name', event.target.value)}
                    disabled={readOnly}
                  />
                  <span className={styles.subtle}>
                    Default: {defaults.display_name || '(none)'}
                  </span>
                </div>

                <div className={`${styles.field} ${styles.fieldFull}`}>
                  <div className={styles.fieldLabelRow}>
                    <label htmlFor="override-description">
                      Description{' '}
                      {draft.description !== undefined ? (
                        <span className={styles.edited}>Edited</span>
                      ) : (
                        <span className={styles.subtle}>Default</span>
                      )}
                    </label>
                    <button
                      type="button"
                      className={styles.resetLink}
                      disabled={readOnly || draft.description === undefined}
                      onClick={() => clearField('description')}
                    >
                      Reset
                    </button>
                  </div>
                  <textarea
                    id="override-description"
                    rows={2}
                    value={draft.description ?? ''}
                    placeholder={defaults.description || 'Catalog default'}
                    onChange={(event) => updateField('description', event.target.value)}
                    disabled={readOnly}
                  />
                  <span className={styles.subtle}>
                    Default: {defaults.description || '(none)'}
                  </span>
                </div>

                <div className={styles.field}>
                  <div className={styles.fieldLabelRow}>
                    <label htmlFor="override-max-context-length">
                      Max context length{' '}
                      {draft['max-context-length'] !== undefined ? (
                        <span className={styles.edited}>Edited</span>
                      ) : (
                        <span className={styles.subtle}>Default</span>
                      )}
                    </label>
                    <button
                      type="button"
                      className={styles.resetLink}
                      disabled={readOnly || draft['max-context-length'] === undefined}
                      onClick={() => clearField('max-context-length')}
                    >
                      Reset
                    </button>
                  </div>
                  <input
                    id="override-max-context-length"
                    type="number"
                    min={0}
                    value={draft['max-context-length'] ?? ''}
                    placeholder={
                      defaults.max_context_length ? String(defaults.max_context_length) : 'Default'
                    }
                    onChange={(event) => {
                      const raw = event.target.value.trim();
                      if (raw === '') clearField('max-context-length');
                      else if (Number.isFinite(Number(raw)))
                        updateField('max-context-length', Number(raw));
                    }}
                    disabled={readOnly}
                  />
                  <span className={styles.subtle}>
                    Default: {defaults.max_context_length?.toLocaleString() ?? '(unset)'}
                  </span>
                </div>

                <div className={styles.field}>
                  <div className={styles.fieldLabelRow}>
                    <label htmlFor="override-max-completion-tokens">
                      Max completion tokens{' '}
                      {draft['max-completion-tokens'] !== undefined ? (
                        <span className={styles.edited}>Edited</span>
                      ) : (
                        <span className={styles.subtle}>Default</span>
                      )}
                    </label>
                    <button
                      type="button"
                      className={styles.resetLink}
                      disabled={readOnly || draft['max-completion-tokens'] === undefined}
                      onClick={() => clearField('max-completion-tokens')}
                    >
                      Reset
                    </button>
                  </div>
                  <input
                    id="override-max-completion-tokens"
                    type="number"
                    min={0}
                    value={draft['max-completion-tokens'] ?? ''}
                    placeholder={
                      defaults.max_completion_tokens
                        ? String(defaults.max_completion_tokens)
                        : 'Default'
                    }
                    onChange={(event) => {
                      const raw = event.target.value.trim();
                      if (raw === '') clearField('max-completion-tokens');
                      else if (Number.isFinite(Number(raw)))
                        updateField('max-completion-tokens', Number(raw));
                    }}
                    disabled={readOnly}
                  />
                  <span className={styles.subtle}>
                    Default: {defaults.max_completion_tokens?.toLocaleString() ?? '(unset)'}
                  </span>
                </div>

                <div className={`${styles.field} ${styles.fieldFull}`}>
                  <div className={styles.fieldLabelRow}>
                    <label htmlFor="override-web-search">
                      Web search capability{' '}
                      {draft['web-search'] !== undefined ? (
                        <span className={styles.edited}>Edited</span>
                      ) : (
                        <span className={styles.subtle}>Default</span>
                      )}
                    </label>
                    <button
                      type="button"
                      className={styles.resetLink}
                      disabled={readOnly || draft['web-search'] === undefined}
                      onClick={() => clearField('web-search')}
                    >
                      Reset
                    </button>
                  </div>
                  <select
                    id="override-web-search"
                    value={webSearchState}
                    disabled={readOnly}
                    onChange={(event) => {
                      const val = event.target.value;
                      if (val === 'default') clearField('web-search');
                      else updateField('web-search', val === 'true');
                    }}
                  >
                    <option value="default">
                      Inherit default ({defaults.web_search ? 'enabled' : 'disabled'})
                    </option>
                    <option value="true">Enabled</option>
                    <option value="false">Disabled</option>
                  </select>
                </div>

                <div className={`${styles.field} ${styles.fieldFull}`}>
                  <div className={styles.fieldLabelRow}>
                    <label htmlFor="override-input-modalities">
                      Input modalities{' '}
                      {draft['input-modalities'] !== undefined ? (
                        <span className={styles.edited}>Edited</span>
                      ) : (
                        <span className={styles.subtle}>Default</span>
                      )}
                    </label>
                    <button
                      type="button"
                      className={styles.resetLink}
                      disabled={readOnly || draft['input-modalities'] === undefined}
                      onClick={() => clearField('input-modalities')}
                    >
                      Reset
                    </button>
                  </div>
                  <div className={styles.chipRow}>
                    {MODALITY_PRESETS.map((modality) => {
                      const list = draft['input-modalities'] ?? defaults.input_modalities ?? [];
                      const active = list.some((item) => item.toLowerCase() === modality);
                      return (
                        <button
                          key={modality}
                          type="button"
                          className={styles.chip}
                          aria-pressed={active}
                          disabled={readOnly}
                          onClick={() => toggleModality('input-modalities', modality)}
                        >
                          {modality}
                        </button>
                      );
                    })}
                  </div>
                  <span className={styles.subtle}>
                    Default: {defaults.input_modalities?.join(', ') || '(unset)'}
                  </span>
                </div>

                <div className={`${styles.field} ${styles.fieldFull}`}>
                  <div className={styles.fieldLabelRow}>
                    <label htmlFor="override-output-modalities">
                      Output modalities{' '}
                      {draft['output-modalities'] !== undefined ? (
                        <span className={styles.edited}>Edited</span>
                      ) : (
                        <span className={styles.subtle}>Default</span>
                      )}
                    </label>
                    <button
                      type="button"
                      className={styles.resetLink}
                      disabled={readOnly || draft['output-modalities'] === undefined}
                      onClick={() => clearField('output-modalities')}
                    >
                      Reset
                    </button>
                  </div>
                  <div className={styles.chipRow}>
                    {MODALITY_PRESETS.map((modality) => {
                      const list = draft['output-modalities'] ?? defaults.output_modalities ?? [];
                      const active = list.some((item) => item.toLowerCase() === modality);
                      return (
                        <button
                          key={modality}
                          type="button"
                          className={styles.chip}
                          aria-pressed={active}
                          disabled={readOnly}
                          onClick={() => toggleModality('output-modalities', modality)}
                        >
                          {modality}
                        </button>
                      );
                    })}
                  </div>
                  <span className={styles.subtle}>
                    Default: {defaults.output_modalities?.join(', ') || '(unset)'}
                  </span>
                </div>

                <div className={`${styles.field} ${styles.fieldFull}`}>
                  <div className={styles.fieldLabelRow}>
                    <label>
                      Thinking / Reasoning capabilities{' '}
                      {draft.thinking !== undefined ? (
                        <span className={styles.edited}>Edited</span>
                      ) : (
                        <span className={styles.subtle}>Default</span>
                      )}
                    </label>
                    <button
                      type="button"
                      className={styles.resetLink}
                      disabled={readOnly || draft.thinking === undefined}
                      onClick={() => clearField('thinking')}
                    >
                      Reset
                    </button>
                  </div>
                  <div className={styles.chipRow}>
                    {THINKING_LEVEL_OPTIONS.map((level) => {
                      const list =
                        draft.thinking !== undefined
                          ? thinkingDraft.levels ?? []
                          : asThinkingDraft(defaults.thinking).levels ?? [];
                      const active = list.includes(level);
                      return (
                        <button
                          key={level}
                          type="button"
                          className={styles.chip}
                          aria-pressed={active}
                          disabled={readOnly}
                          onClick={() => toggleThinkingLevel(level)}
                        >
                          {level}
                        </button>
                      );
                    })}
                  </div>
                  <div className={styles.formGrid} style={{ marginTop: 6 }}>
                    <input
                      type="number"
                      min={0}
                      placeholder="Min budget tokens"
                      aria-label="Thinking min budget"
                      value={thinkingDraft.min ?? ''}
                      disabled={readOnly}
                      onChange={(event) => {
                        const raw = event.target.value.trim();
                        updateThinking({ min: raw === '' ? undefined : Number(raw) });
                      }}
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Max budget tokens"
                      aria-label="Thinking max budget"
                      value={thinkingDraft.max ?? ''}
                      disabled={readOnly}
                      onChange={(event) => {
                        const raw = event.target.value.trim();
                        updateThinking({ max: raw === '' ? undefined : Number(raw) });
                      }}
                    />
                  </div>
                  <div className={styles.inlineChecks}>
                    <label className={styles.checkInline}>
                      <input
                        type="checkbox"
                        checked={Boolean(
                          thinkingDraft['dynamic-allowed'] !== undefined
                            ? thinkingDraft['dynamic-allowed']
                            : asThinkingDraft(defaults.thinking)['dynamic-allowed']
                        )}
                        disabled={readOnly}
                        onChange={(event) =>
                          updateThinking({ 'dynamic-allowed': event.target.checked })
                        }
                      />
                      Dynamic budget
                    </label>
                    <label className={styles.checkInline}>
                      <input
                        type="checkbox"
                        checked={Boolean(
                          thinkingDraft['zero-allowed'] !== undefined
                            ? thinkingDraft['zero-allowed']
                            : asThinkingDraft(defaults.thinking)['zero-allowed']
                        )}
                        disabled={readOnly}
                        onChange={(event) =>
                          updateThinking({ 'zero-allowed': event.target.checked })
                        }
                      />
                      Zero allowed
                    </label>
                  </div>
                  <span className={styles.subtle}>
                    Default: {formatThinkingSummary(defaults.thinking)}
                  </span>
                </div>

                <div className={`${styles.field} ${styles.fieldFull}`}>
                  <div className={styles.fieldLabelRow}>
                    <label htmlFor="override-codex">
                      Catalog Instructions (Codex <code>/models</code>{' '}
                      <code>base_instructions</code>){' '}
                      {draft['codex-instructions'] !== undefined ? (
                        <span className={styles.edited}>Edited</span>
                      ) : (
                        <span className={styles.subtle}>Default</span>
                      )}{' '}
                      {defaults.codex_instructions_source && (
                        <span className={styles.pill}>{defaults.codex_instructions_source}</span>
                      )}
                    </label>
                    <button
                      type="button"
                      className={styles.resetLink}
                      disabled={readOnly || draft['codex-instructions'] === undefined}
                      onClick={() => clearField('codex-instructions')}
                    >
                      Reset
                    </button>
                  </div>
                  <textarea
                    id="override-codex"
                    rows={5}
                    value={draft['codex-instructions'] ?? ''}
                    placeholder={
                      defaults.codex_instructions
                        ? `${defaults.codex_instructions.slice(0, 220)}${defaults.codex_instructions.length > 220 ? '…' : ''}`
                        : 'No Codex catalog default for this model'
                    }
                    onChange={(event) => updateField('codex-instructions', event.target.value)}
                    disabled={readOnly}
                  />
                  <span className={styles.subtle}>
                    Advertised to Codex clients in <code>/models</code>. Does not inject a
                    server-side prompt on other protocols (use Tab 3 for server-side prompt
                    modifiers).
                  </span>
                </div>
              </div>

              <div className={`${styles.sheetActions} ${styles.sheetActionsSplit}`}>
                <Button
                  variant="danger"
                  disabled={readOnly || Object.keys(draft).length === 0}
                  icon={<IconRefreshCw size={14} />}
                  onClick={() => setDraft({})}
                >
                  Reset All
                </Button>
                <Button
                  disabled={readOnly}
                  loading={saving}
                  onClick={() => void handleSaveMetadata()}
                >
                  Save metadata overrides
                </Button>
              </div>
            </div>
          )}

          {tab === 'prompts' && (
            <div className={styles.modalStack}>
              <div className={styles.sectionHeader}>
                <div>
                  <h4 className={styles.sectionTitle}>
                    Server-Side System Prompt Modifiers (requests.payload.system-prompts)
                  </h4>
                  <p className={styles.subtle}>
                    Default is passthrough (no catalog default). Rules are reusable across models
                    and inject system text before upstream dispatch.
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={readOnly}
                  icon={<IconPlus size={14} />}
                  onClick={openCreatePrompt}
                >
                  New Prompt
                </Button>
              </div>

              {inventory.system_prompts.length === 0 ? (
                <div className={styles.empty}>No system prompt modifier rules configured yet.</div>
              ) : (
                inventory.system_prompts.map((rule, index) => {
                  const matched = promptMatchesModel(rule, model);
                  const explicitlyAttached = rule.models.some(
                    (entry) => entry.name.toLowerCase() === model.id.toLowerCase()
                  );
                  return (
                    <div className={styles.inspectorCard} key={`${promptRuleKey(rule)}-${index}`}>
                      <div className={styles.credentialTop}>
                        <div>
                          <strong>{rule.name}</strong>
                          <div className={styles.subtle}>
                            {rule.mode} · {rule.enabled === false ? 'disabled' : 'enabled'} ·{' '}
                            {rule.models.map((m) => m.name).join(', ')}
                          </div>
                        </div>
                        <div className={styles.inlineActions}>
                          <Button
                            size="sm"
                            variant={matched ? 'primary' : 'secondary'}
                            disabled={readOnly}
                            onClick={() => void togglePromptAttachment(rule, index)}
                          >
                            {explicitlyAttached ? 'Detach' : matched ? 'Matched via wildcard' : 'Attach'}
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={readOnly}
                            onClick={() => openEditPrompt(rule, index)}
                          >
                            Edit
                          </Button>
                          <button
                            type="button"
                            className={styles.iconButton}
                            aria-label={`Delete ${rule.name}`}
                            disabled={readOnly}
                            onClick={() => void deletePromptRule(index)}
                          >
                            <IconTrash2 size={14} />
                          </button>
                        </div>
                      </div>
                      {rule.content && (
                        <p className={styles.promptPreview}>
                          {rule.content.slice(0, 180)}
                          {rule.content.length > 180 ? '…' : ''}
                        </p>
                      )}
                    </div>
                  );
                })
              )}

              {promptDraft && (
                <section className={styles.modalSection}>
                  <h4 className={styles.sectionTitle}>
                    {editingPromptIndex === 'new' ? 'Create system prompt rule' : 'Edit system prompt rule'}
                  </h4>
                  <div className={styles.formGrid}>
                    <div className={styles.field}>
                      <label htmlFor="prompt-name">Rule name</label>
                      <input
                        id="prompt-name"
                        value={promptDraft.name}
                        disabled={readOnly}
                        onChange={(event) =>
                          setPromptDraft({ ...promptDraft, name: event.target.value })
                        }
                      />
                    </div>
                    <div className={styles.field}>
                      <label htmlFor="prompt-mode">Injection mode</label>
                      <select
                        id="prompt-mode"
                        value={promptDraft.mode}
                        disabled={readOnly}
                        onChange={(event) =>
                          setPromptDraft({
                            ...promptDraft,
                            mode: event.target.value as InventorySystemPrompt['mode'],
                          })
                        }
                      >
                        <option value="prepend">prepend (before caller prompt)</option>
                        <option value="append">append (after caller prompt)</option>
                        <option value="replace">replace (preserves Claude billing prefix)</option>
                        <option value="default">default (only when caller sends none)</option>
                      </select>
                    </div>
                    <div className={styles.field}>
                      <label htmlFor="prompt-models">Target model patterns (one per line)</label>
                      <textarea
                        id="prompt-models"
                        rows={2}
                        value={promptModelsText}
                        disabled={readOnly}
                        onChange={(event) => setPromptModelsText(event.target.value)}
                      />
                    </div>
                    <div className={styles.field}>
                      <label htmlFor="prompt-protocol">Protocol scope (optional)</label>
                      <select
                        id="prompt-protocol"
                        value={promptProtocol}
                        disabled={readOnly}
                        onChange={(event) => setPromptProtocol(event.target.value)}
                      >
                        {PROTOCOL_OPTIONS.map((opt) => (
                          <option key={opt || 'any'} value={opt}>
                            {opt || 'Any protocol'}
                          </option>
                        ))}
                      </select>
                      <label className={styles.checkInline} style={{ marginTop: 8 }}>
                        <input
                          type="checkbox"
                          checked={promptDraft.enabled !== false}
                          disabled={readOnly}
                          onChange={(event) =>
                            setPromptDraft({ ...promptDraft, enabled: event.target.checked })
                          }
                        />
                        Rule enabled
                      </label>
                    </div>
                    <div className={`${styles.field} ${styles.fieldFull}`}>
                      <label htmlFor="prompt-content">System prompt text</label>
                      <textarea
                        id="prompt-content"
                        rows={5}
                        value={promptDraft.content}
                        disabled={readOnly}
                        onChange={(event) =>
                          setPromptDraft({ ...promptDraft, content: event.target.value })
                        }
                      />
                    </div>
                    {promptError && <div className={styles.notice}>{promptError}</div>}
                  </div>
                  <div className={styles.sheetActions}>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setEditingPromptIndex(null);
                        setPromptDraft(null);
                      }}
                    >
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      disabled={readOnly || !promptDraft.name.trim()}
                      loading={saving}
                      onClick={() => void handleSavePromptDraft()}
                    >
                      Save rule
                    </Button>
                  </div>
                </section>
              )}

              <section className={styles.modalSection}>
                <h4 className={styles.sectionTitle}>Other matching CPA rules</h4>
                <div className={styles.chipRow}>
                  {model.matching_payload_rules.length === 0 &&
                  model.matching_routing_rules.length === 0 ? (
                    <span className={styles.subtle}>
                      No additional payload or routing rules match this model.
                    </span>
                  ) : (
                    <>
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
                    </>
                  )}
                </div>
              </section>
            </div>
          )}
        </div>
      </aside>
    </>
  );

  return portalTarget ? createPortal(content, portalTarget) : content;
}
