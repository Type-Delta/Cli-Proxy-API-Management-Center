import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { CanvasControl } from '@/components/ui/CanvasControls';
import { Input } from '@/components/ui/Input';
import { IconPencil, IconPlus, IconTrash2 } from '@/components/ui/icons';
import { Select } from '@/components/ui/Select';
import { SheetSection } from '@/components/ui/Sheet';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import type { InventoryCatalogModel, InventorySystemPrompt } from '@/services/api/models';
import { applyPatterns, promptMatchesModel, promptRuleKey } from './modelsWorkbenchModel';
import styles from './ModelsPage.module.scss';

const PROTOCOLS = ['', 'claude', 'openai', 'responses', 'gemini'];
const MODES: InventorySystemPrompt['mode'][] = ['prepend', 'append', 'replace', 'default'];

interface RuleForm {
  /** Place of the edited rule; null for a new one. */
  index: number | null;
  rule: InventorySystemPrompt;
  patterns: string;
  protocol: string;
}

const openForm = (
  rules: readonly InventorySystemPrompt[],
  index: number | null,
  modelId: string
): RuleForm => {
  const known = index === null ? undefined : rules[index];
  const rule: InventorySystemPrompt = known ?? {
    id: `prompt-${Date.now().toString(36)}`,
    name: '',
    enabled: true,
    mode: 'prepend',
    models: modelId ? [{ name: modelId }] : [],
    content: '',
  };
  return {
    index: known ? index : null,
    rule,
    patterns: rule.models.map((entry) => entry.name).join('\n'),
    protocol: rule.models[0]?.protocol ?? '',
  };
};

/** The system prompt rules of CPA. With a `model` it also says which of them apply to that. */
export function PromptRules({
  model = null,
  rules,
  readOnly,
  initialRule = null,
  onSave,
}: {
  model?: InventoryCatalogModel | null;
  rules: InventorySystemPrompt[];
  readOnly: boolean;
  /** Opens with the form of this rule, or of a new one. */
  initialRule?: number | 'new' | null;
  /** Resolves to false when nothing was saved. */
  onSave: (rules: InventorySystemPrompt[]) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const modelId = model?.id ?? '';
  const [form, setForm] = useState<RuleForm | null>(() =>
    initialRule === null
      ? null
      : openForm(rules, initialRule === 'new' ? null : initialRule, modelId)
  );
  const [saving, setSaving] = useState(false);

  const names = (form?.patterns ?? '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  const key = form ? promptRuleKey({ ...form.rule, name: form.rule.name.trim() }) : '';
  const duplicate =
    form !== null &&
    form.rule.name.trim() !== '' &&
    rules.some(
      (rule, at) => at !== form.index && promptRuleKey(rule).toLowerCase() === key.toLowerCase()
    );
  const change = (patch: Partial<InventorySystemPrompt>) =>
    setForm((current) => current && { ...current, rule: { ...current.rule, ...patch } });

  const save = async () => {
    if (!form) return;
    const rule: InventorySystemPrompt = {
      ...form.rule,
      id: form.rule.id?.trim() || undefined,
      name: form.rule.name.trim(),
      models: applyPatterns(form.rule, names, form.protocol),
    };
    setSaving(true);
    const saved = await onSave(
      form.index === null
        ? [...rules, rule]
        : rules.map((item, at) => (at === form.index ? rule : item))
    );
    setSaving(false);
    if (saved) setForm(null);
  };

  const toggleAttached = (rule: InventorySystemPrompt, index: number, attached: boolean) => {
    const models = attached
      ? rule.models.filter((entry) => entry.name.toLowerCase() !== modelId.toLowerCase())
      : [...rule.models, { name: modelId }];
    // CPA wants at least one model on a rule, so removing the last one removes the rule.
    return onSave(
      models.length === 0
        ? rules.filter((_, at) => at !== index)
        : rules.map((item, at) => (at === index ? { ...item, models } : item))
    );
  };

  if (form)
    return (
      <SheetSection title={t(form.index === null ? 'models.new_prompt' : 'models.edit_prompt')}>
        <div className={styles.formGrid}>
          <Input
            label={t('models.prompt_name')}
            value={form.rule.name}
            autoFocus
            disabled={readOnly}
            error={duplicate ? t('models.duplicate_prompt_error') : undefined}
            onChange={(event) => change({ name: event.target.value })}
          />
          <div className="form-group">
            <label id="prompt-mode">{t('models.prompt_mode')}</label>
            <Select
              ariaLabelledBy="prompt-mode"
              value={form.rule.mode}
              disabled={readOnly}
              options={MODES.map((mode) => ({
                value: mode,
                label: mode,
                description: t(`models.prompt_mode_${mode}`),
              }))}
              dropdownMinWidth={320}
              onChange={(mode) => change({ mode: mode as InventorySystemPrompt['mode'] })}
            />
          </div>
          <div className="form-group">
            <label htmlFor="prompt-models">{t('models.prompt_patterns')}</label>
            <textarea
              id="prompt-models"
              className={`input ${styles.code}`}
              rows={3}
              value={form.patterns}
              placeholder="gpt-5*"
              disabled={readOnly}
              onChange={(event) => setForm({ ...form, patterns: event.target.value })}
            />
          </div>
          <div className="form-group">
            <label id="prompt-protocol">{t('models.prompt_protocol')}</label>
            <Select
              ariaLabelledBy="prompt-protocol"
              value={form.protocol}
              disabled={readOnly}
              options={PROTOCOLS.map((value) => ({
                value,
                label: value || t('models.prompt_any_protocol'),
              }))}
              onChange={(protocol) => setForm({ ...form, protocol })}
            />
          </div>
        </div>
        <div className="form-group">
          <label htmlFor="prompt-content">{t('models.prompt_content')}</label>
          <textarea
            id="prompt-content"
            className={`input ${styles.code}`}
            rows={10}
            value={form.rule.content}
            disabled={readOnly}
            onChange={(event) => change({ content: event.target.value })}
          />
        </div>
        <ToggleSwitch
          checked={form.rule.enabled !== false}
          label={t('models.prompt_enabled')}
          disabled={readOnly}
          onChange={(enabled) => change({ enabled })}
        />
        <div className={styles.actions}>
          <Button size="sm" variant="secondary" onClick={() => setForm(null)}>
            {t('common.cancel')}
          </Button>
          <Button
            size="sm"
            disabled={readOnly || !form.rule.name.trim() || names.length === 0 || duplicate}
            loading={saving}
            onClick={() => void save()}
          >
            {t('common.save')}
          </Button>
        </div>
      </SheetSection>
    );

  return (
    <SheetSection
      title={t('models.prompts')}
      hint={t('models.prompts_hint')}
      action={
        <Button
          size="sm"
          variant="secondary"
          disabled={readOnly}
          icon={<IconPlus size={14} />}
          onClick={() => setForm(openForm(rules, null, modelId))}
        >
          {t('models.new_prompt')}
        </Button>
      }
    >
      {rules.length === 0 && <p className={styles.empty}>{t('models.no_prompts')}</p>}
      {rules.map((rule, index) => {
        const attached = rule.models.some(
          (entry) => entry.name.toLowerCase() === modelId.toLowerCase()
        );
        const matched = model !== null && promptMatchesModel(rule, model);
        return (
          <article className={styles.item} key={`${promptRuleKey(rule)}-${index}`}>
            <div className={styles.itemHead}>
              <div className={styles.itemText}>
                <strong>{rule.name}</strong>
                <span>
                  {[
                    rule.mode,
                    ...(rule.enabled === false ? [t('models.prompt_disabled')] : []),
                    rule.models.map((entry) => entry.name).join(', '),
                  ].join(' · ')}
                </span>
              </div>
              {model &&
                (matched && !attached ? (
                  <span className={styles.pill}>{t('models.prompt_by_wildcard')}</span>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={readOnly}
                    onClick={() => void toggleAttached(rule, index, attached)}
                  >
                    {t(attached ? 'models.prompt_detach' : 'models.prompt_attach')}
                  </Button>
                ))}
              <CanvasControl
                label={`${t('common.edit')}: ${rule.name}`}
                disabled={readOnly}
                onClick={() => setForm(openForm(rules, index, modelId))}
              >
                <IconPencil size={14} />
              </CanvasControl>
              <CanvasControl
                label={`${t('common.delete')}: ${rule.name}`}
                disabled={readOnly}
                onClick={() => void onSave(rules.filter((_, at) => at !== index))}
              >
                <IconTrash2 size={14} />
              </CanvasControl>
            </div>
            {rule.content && <p className={styles.promptPreview}>{rule.content}</p>}
          </article>
        );
      })}
    </SheetSection>
  );
}
