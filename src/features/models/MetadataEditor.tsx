import { useId, useState, type ReactNode } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import { IconInfo, IconSplit } from '@/components/ui/icons';
import { Select } from '@/components/ui/Select';
import { SheetSection } from '@/components/ui/Sheet';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { Tooltip } from '@/components/ui/Tooltip';
import type {
  CapabilityOverride,
  InventoryCatalogModel,
  InventoryCredential,
  InventoryMetadataSource,
  ModelOverride,
} from '@/services/api/models';
import {
  ALL_CHANNELS,
  credentialName,
  optionDissenters,
  readField,
  readScope,
  resetOverrideField,
  summarizeNames,
  type MetadataField,
} from './modelsWorkbenchModel';
import styles from './ModelsPage.module.scss';

const THINKING_LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
const MODALITIES = ['text', 'image', 'audio', 'video', 'file'];

interface Thinking {
  levels?: string[];
  min?: number;
  max?: number;
  'zero-allowed'?: boolean;
  'dynamic-allowed'?: boolean;
  [key: string]: unknown;
}

/** The inventory spells these keys with underscores and the configuration with dashes. */
const readThinking = (value: unknown): Thinking =>
  value && typeof value === 'object'
    ? Object.fromEntries(
        Object.entries(value).flatMap(([key, item]) =>
          item === undefined || item === null ? [] : [[key.replace(/_/g, '-'), item]]
        )
      )
    : {};

const levelsOf = (value: unknown) => readThinking(value).levels ?? [];

function describeThinking(t: TFunction, value: unknown): string {
  const thinking = readThinking(value);
  return [
    thinking.levels?.join(', '),
    thinking.min !== undefined || thinking.max !== undefined
      ? `${(thinking.min ?? 0).toLocaleString()} – ${thinking.max?.toLocaleString() ?? '∞'}`
      : '',
    thinking['dynamic-allowed'] ? t('models.thinking_dynamic') : '',
    thinking['zero-allowed'] ? t('models.thinking_zero') : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

function describeValue(t: TFunction, field: MetadataField, value: unknown): string {
  if (value === undefined) return t('models.not_reported');
  if (field === 'thinking') return describeThinking(t, value) || t('models.not_reported');
  if (Array.isArray(value)) return value.join(', ').toLowerCase();
  if (typeof value === 'boolean') return t(value ? 'models.enabled' : 'models.disabled');
  return typeof value === 'number' ? value.toLocaleString() : String(value);
}

/**
 * Text that shows its default as real, editable text. An empty field falls back to the default,
 * but only when the focus leaves, so that it can be cleared and typed anew.
 */
function TextField({
  value,
  fallback,
  multiline = 0,
  numeric = false,
  onChange,
  ...rest
}: {
  value: string | undefined;
  fallback: string;
  /** Rows of a text area. */
  multiline?: number;
  numeric?: boolean;
  /** Undefined once the text is empty or the default again. */
  onChange: (value: string | undefined) => void;
  id?: string;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  'aria-label'?: string;
  'aria-describedby'?: string;
}) {
  const [typed, setTyped] = useState<string | null>(null);
  const props = {
    ...rest,
    className: `input ${rest.className ?? ''}`,
    value: typed ?? value ?? fallback,
    spellCheck: false,
    onChange: (event: { target: { value: string } }) => {
      const next = event.target.value;
      setTyped(next);
      onChange(next === '' || next === fallback ? undefined : next);
    },
    onBlur: () => setTyped(null),
  };
  return multiline > 0 ? (
    <textarea {...props} rows={multiline} />
  ) : (
    <input {...props} type={numeric ? 'number' : 'text'} min={numeric ? 0 : undefined} />
  );
}

/**
 * Metadata overrides of a model, for all channels or for the one that is picked. Credentials can
 * disagree about a model: each field then says so and lists the answers.
 */
export function MetadataEditor({
  model,
  credentials,
  scope,
  scopes,
  unsaved,
  draft,
  readOnly,
  onScope,
  onDraft,
}: {
  model: InventoryCatalogModel;
  credentials: readonly InventoryCredential[];
  scope: string;
  /** Channels that can have an override of their own. */
  scopes: readonly string[];
  /** Scopes with edits that are not saved yet. */
  unsaved: readonly string[];
  /** The edits of the shown scope. */
  draft: ModelOverride;
  readOnly: boolean;
  onScope: (scope: string) => void;
  onDraft: (change: (draft: ModelOverride) => ModelOverride) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const shared = scope === ALL_CHANNELS;

  const namesOf = (item: InventoryMetadataSource) =>
    item.credential_ids.map((credentialId) => {
      const credential = credentials.find((entry) => entry.id === credentialId);
      return credential ? credentialName(credential) : credentialId;
    });

  const set = <K extends keyof ModelOverride>(field: K, value: ModelOverride[K] | undefined) =>
    onDraft((current) =>
      value === undefined ? resetOverrideField(current, field) : { ...current, [field]: value }
    );

  /** What the controls of a field show: the override of this scope on what applies without it. */
  const read = <K extends keyof ModelOverride>(field: K) => {
    const key = field.replace(/-/g, '_') as MetadataField;
    const report = readField(model, key, scope);
    const fallback = report.value as ModelOverride[K] | undefined;
    const override = draft[field];
    return { key, report, fallback, override, shown: override ?? fallback };
  };

  const fieldRow = (
    field: keyof ModelOverride,
    label: string,
    control: ReactNode,
    options: { htmlFor?: string; wide?: boolean } = {}
  ) => {
    const { key, report, fallback, override } = read(field);
    const disputed = report.conflict || report.borrowed;
    const title = t(report.conflict ? 'models.sources_disagree' : 'models.value_borrowed');
    const exceptions = shared
      ? Object.entries(model.override?.channels ?? {}).flatMap(([channel, edits]) => {
          const value = edits[field as keyof CapabilityOverride];
          return value === undefined ? [] : [`${channel}: ${describeValue(t, key, value)}`];
        })
      : [];
    return (
      <div
        className={styles.field}
        data-wide={options.wide || undefined}
        role={options.htmlFor ? undefined : 'group'}
        aria-labelledby={options.htmlFor ? undefined : `${id}-${field}-label`}
      >
        <div className={styles.fieldHead}>
          <label id={`${id}-${field}-label`} htmlFor={options.htmlFor}>
            {label}
          </label>
          {disputed && (
            <Tooltip
              pinOnClick
              content={
                <div className={styles.opinions}>
                  <span>{title}</span>
                  <ul>
                    {report.reports.map(({ value, sources: holders }) => (
                      <li key={holders[0].channel + holders[0].credential_ids[0]}>
                        <div>
                          <strong>{describeValue(t, key, value)}</strong>
                          {holders.map((holder) => (
                            <span key={holder.channel + holder.credential_ids[0]}>
                              {holder.channel}: {summarizeNames(t, namesOf(holder), 2)}
                            </span>
                          ))}
                        </div>
                      </li>
                    ))}
                  </ul>
                  <span>
                    {t('models.default_in_use', { value: describeValue(t, key, report.value) })}
                  </span>
                </div>
              }
            >
              <button
                type="button"
                className={styles.opinionButton}
                data-conflict={report.conflict || undefined}
                aria-label={`${label}: ${title}`}
              >
                {report.conflict ? <IconSplit size={13} /> : <IconInfo size={13} />}
              </button>
            </Tooltip>
          )}
          {override !== undefined && (
            <span className={styles.cautionBadge}>{t('models.edited')}</span>
          )}
          <span className={styles.fieldAction}>
            {override !== undefined && !readOnly && (
              <button type="button" className={styles.link} onClick={() => set(field, undefined)}>
                {t('models.reset')}
              </button>
            )}
          </span>
        </div>
        {control}
        {override !== undefined && field !== 'codex-instructions' && (
          <span className={styles.subtle}>
            {t('models.default_value', { value: describeValue(t, key, fallback) })}
          </span>
        )}
        {exceptions.length > 0 && (
          <span className={styles.subtle}>
            {t('models.channel_values', { values: exceptions.join(' · ') })}
          </span>
        )}
      </div>
    );
  };

  const textField = (
    field: 'display-name' | 'description',
    label: string,
    multiline = 0,
    wide = true
  ) => {
    const { fallback, override } = read(field);
    return fieldRow(
      field,
      label,
      <TextField
        id={`${id}-${field}`}
        value={override}
        fallback={fallback ?? ''}
        placeholder={t('models.not_reported')}
        multiline={multiline}
        disabled={readOnly}
        onChange={(value) => set(field, value)}
      />,
      { htmlFor: `${id}-${field}`, wide }
    );
  };

  const numberField = (field: 'max-context-length' | 'max-completion-tokens', label: string) => {
    const { fallback, override } = read(field);
    return fieldRow(
      field,
      label,
      <TextField
        id={`${id}-${field}`}
        numeric
        value={override?.toString()}
        fallback={fallback?.toString() ?? ''}
        placeholder={t('models.not_reported')}
        disabled={readOnly}
        onChange={(value) => set(field, value === undefined ? undefined : Number(value))}
      />,
      { htmlFor: `${id}-${field}` }
    );
  };

  const optionChips = (
    field: 'input-modalities' | 'output-modalities' | 'thinking',
    options: readonly string[],
    shown: readonly string[],
    onToggle: (next: string[]) => void,
    readOptions?: (value: unknown) => readonly string[]
  ) => {
    const known = shown.map((item) => item.toLowerCase());
    const { report } = read(field);
    return (
      <div className={styles.chips}>
        {/* Options that only a source knows about must not get lost. */}
        {[...new Set([...options, ...known])].map((option) => {
          const active = known.includes(option);
          const dissenters = optionDissenters(report.reports, shown, option, readOptions);
          const note =
            dissenters.length > 0
              ? t(active ? 'models.option_denied_by' : 'models.option_offered_by', {
                  names: [...new Set(dissenters.map((item) => item.channel))].join(', '),
                })
              : undefined;
          return (
            <button
              key={option}
              type="button"
              className={styles.chip}
              aria-pressed={active}
              disabled={readOnly}
              title={note}
              onClick={() =>
                onToggle(active ? known.filter((item) => item !== option) : [...known, option])
              }
            >
              {option}
              {note && <IconSplit size={11} />}
            </button>
          );
        })}
      </div>
    );
  };

  const modalityField = (field: 'input-modalities' | 'output-modalities', label: string) =>
    fieldRow(
      field,
      label,
      optionChips(field, MODALITIES, read(field).shown ?? [], (next) => set(field, next)),
      { wide: true }
    );

  const thinking = read('thinking');
  const thinkingDefault = readThinking(thinking.fallback);
  const thinkingDraft = readThinking(thinking.override);
  const shownThinking = { ...thinkingDefault, ...thinkingDraft };
  const setThinking = (patch: Partial<Thinking>) => {
    const next = Object.fromEntries(
      Object.entries({ ...thinkingDraft, ...patch }).filter(([, value]) => value !== undefined)
    );
    set('thinking', Object.keys(next).length > 0 ? next : undefined);
  };

  const webSearch = read('web-search');
  const prompt = model.defaults?.codex_instructions ?? '';

  return (
    <>
      {scopes.length > 0 && (
        <div className={styles.scopePicker}>
          <label id={`${id}-scope`}>{t('models.scope_label')}</label>
          <Select
            ariaLabelledBy={`${id}-scope`}
            value={scope}
            onChange={onScope}
            options={[ALL_CHANNELS, ...scopes].map((name) => {
              const edits = Object.keys(readScope(model.override, name)).length;
              return {
                value: name,
                label: name || t('models.all_channels'),
                badge: unsaved.includes(name)
                  ? t('models.unsaved')
                  : edits > 0
                    ? t('models.edited_count', { count: edits })
                    : undefined,
              };
            })}
          />
          <p className={styles.subtle}>
            {t(shared ? 'models.all_channels_hint' : 'models.channel_hint')}
          </p>
        </div>
      )}

      {shared && (
        <SheetSection title={t('models.section_identity')}>
          <div className={styles.formGrid}>
            {textField('display-name', t('models.display_name'))}
            {textField('description', t('models.description'), 2)}
          </div>
        </SheetSection>
      )}

      <SheetSection title={t('models.section_capabilities')}>
        <div className={styles.formGrid}>
          {numberField('max-context-length', t('models.max_context'))}
          {numberField('max-completion-tokens', t('models.max_output'))}
          {modalityField('input-modalities', t('models.input_modalities'))}
          {modalityField('output-modalities', t('models.output_modalities'))}
          {fieldRow(
            'web-search',
            t('models.web_search'),
            <ToggleSwitch
              checked={webSearch.shown === true}
              label={t(webSearch.shown ? 'models.enabled' : 'models.disabled')}
              ariaLabel={t('models.web_search')}
              disabled={readOnly}
              onChange={(value) =>
                set('web-search', value === (webSearch.fallback === true) ? undefined : value)
              }
            />,
            { wide: true }
          )}
        </div>
      </SheetSection>

      <SheetSection title={t('models.section_thinking')}>
        <div className={styles.formGrid}>
          {fieldRow(
            'thinking',
            t('models.thinking_levels'),
            <>
              {optionChips(
                'thinking',
                THINKING_LEVELS,
                shownThinking.levels ?? [],
                // In the usual order, whichever one was pressed last.
                (levels) =>
                  setThinking({
                    levels: [
                      ...THINKING_LEVELS.filter((level) => levels.includes(level)),
                      ...levels.filter((level) => !THINKING_LEVELS.includes(level)),
                    ],
                  }),
                levelsOf
              )}
              <div className={styles.formGrid}>
                {(['min', 'max'] as const).map((edge) => (
                  <TextField
                    key={edge}
                    numeric
                    aria-label={t(`models.thinking_${edge}`)}
                    placeholder={t(`models.thinking_${edge}`)}
                    value={thinkingDraft[edge]?.toString()}
                    fallback={thinkingDefault[edge]?.toString() ?? ''}
                    disabled={readOnly}
                    onChange={(value) =>
                      setThinking({ [edge]: value === undefined ? undefined : Number(value) })
                    }
                  />
                ))}
              </div>
              <div className={styles.toggles}>
                {(['dynamic', 'zero'] as const).map((name) => {
                  const key = `${name}-allowed` as const;
                  return (
                    <ToggleSwitch
                      key={name}
                      checked={shownThinking[key] === true}
                      label={t(`models.thinking_${name}`)}
                      disabled={readOnly}
                      onChange={(value) =>
                        setThinking({
                          [key]: value === (thinkingDefault[key] === true) ? undefined : value,
                        })
                      }
                    />
                  );
                })}
              </div>
            </>,
            { wide: true }
          )}
        </div>
      </SheetSection>

      {shared && (
        <SheetSection
          title={t('models.codex_instructions')}
          hint={t('models.codex_instructions_hint')}
          action={
            model.defaults?.codex_instructions_source && (
              <span className={styles.pill}>{model.defaults.codex_instructions_source}</span>
            )
          }
        >
          {fieldRow(
            'codex-instructions',
            'base_instructions',
            <TextField
              id={`${id}-codex`}
              className={styles.code}
              multiline={16}
              value={draft['codex-instructions']}
              fallback={prompt}
              placeholder={t('models.codex_instructions_empty')}
              disabled={readOnly}
              onChange={(value) => set('codex-instructions', value)}
            />,
            { htmlFor: `${id}-codex`, wide: true }
          )}
        </SheetSection>
      )}
    </>
  );
}
