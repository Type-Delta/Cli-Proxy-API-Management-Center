import { useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { InfoTip } from '@/components/ui/Tooltip';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table';
import { IconPlus } from '@/components/ui/icons';
import { AnalyticsCard as Card } from '@/features/analytics/components/AnalyticsCard';
import type { AnalyticsModelAlias } from '@/types';
import {
  modelAliasFromDraft,
  modelAliasMatches,
  validateModelAliasDraft,
  type ModelAliasDraft,
} from './manage/pricingValidation';
import analyticsStyles from '../Analytics.module.scss';
import styles from './Pricing.module.scss';

type KnownModel = { provider: string; model: string };

const MAX_LISTED_MATCHES = 8;

/**
 * Analytics model aliases: record model variants (e.g. `*-eco`) under one model ID so CPAUK
 * groups and prices them as one model. Unrelated to routing aliases.
 */
export function ModelAliasesCard({
  aliases,
  knownModels,
  saving,
  onSave,
}: {
  aliases: AnalyticsModelAlias[];
  knownModels: KnownModel[];
  saving: boolean;
  onSave: (aliases: AnalyticsModelAlias[]) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [editor, setEditor] = useState<{ draft: ModelAliasDraft; index?: number } | null>(null);

  const remove = async (index: number) => {
    if (!window.confirm(t('analytics.model_aliases_remove_confirm'))) return;
    await onSave(aliases.filter((_, current) => current !== index));
  };

  return (
    <Card
      title={
        <span className={styles.cardTitle}>
          {t('analytics.model_aliases_title')}
          <InfoTip
            label={t('analytics.model_aliases_title')}
            content={t('analytics.model_aliases_info')}
          />
        </span>
      }
      extra={
        <Button
          size="sm"
          onClick={() => setEditor({ draft: { provider: '', pattern: '', target: '' } })}
          disabled={saving}
        >
          <IconPlus size={16} />
          <span>{t('analytics.model_aliases_add')}</span>
        </Button>
      }
    >
      <p className={styles.lead}>{t('analytics.model_aliases_description')}</p>
      {aliases.length === 0 ? (
        <EmptyState
          title={t('analytics.model_aliases_empty')}
          description={t('analytics.model_aliases_empty_description')}
        />
      ) : (
        <Table aria-label={t('analytics.model_aliases_title')} className={styles.table}>
          <TableHeader>
            <TableRow>
              <TableHead>{t('analytics.model_aliases_col_pattern')}</TableHead>
              <TableHead>{t('analytics.model_aliases_col_target')}</TableHead>
              <TableHead>{t('analytics.pricing_col_provider')}</TableHead>
              <TableHead className={analyticsStyles.stickyAction}>
                <span className={analyticsStyles.srOnly}>{t('common.action')}</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {aliases.map((alias, index) => (
              <TableRow key={`${alias.provider ?? ''}\0${alias.pattern}`}>
                <TableCell className={styles.modelCell}>
                  <span className={styles.aliasPattern}>{alias.pattern}</span>
                </TableCell>
                <TableCell className={styles.modelCell}>
                  <span className={styles.modelId}>{alias.target}</span>
                </TableCell>
                <TableCell>
                  {alias.provider ? (
                    <span className={styles.provider} title={alias.provider}>
                      {alias.provider}
                    </span>
                  ) : (
                    <span className={styles.muted}>{t('analytics.pricing_any_provider')}</span>
                  )}
                </TableCell>
                <TableCell className={analyticsStyles.stickyAction}>
                  <div className={styles.rowActions}>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        setEditor({
                          draft: {
                            provider: alias.provider ?? '',
                            pattern: alias.pattern,
                            target: alias.target,
                          },
                          index,
                        })
                      }
                      disabled={saving}
                    >
                      {t('common.edit')}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void remove(index)}
                      disabled={saving}
                    >
                      {t('common.delete')}
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      {editor && (
        <ModelAliasEditor
          draft={editor.draft}
          editing={editor.index !== undefined}
          aliases={aliases}
          editingIndex={editor.index}
          knownModels={knownModels}
          saving={saving}
          onChange={(draft) => setEditor({ ...editor, draft })}
          onClose={() => setEditor(null)}
          onSave={async () => {
            const alias = modelAliasFromDraft(editor.draft);
            const next =
              editor.index === undefined
                ? [...aliases, alias]
                : aliases.map((current, index) => (index === editor.index ? alias : current));
            if (await onSave(next)) setEditor(null);
          }}
        />
      )}
    </Card>
  );
}

function ModelAliasEditor({
  draft,
  editing,
  aliases,
  editingIndex,
  knownModels,
  saving,
  onChange,
  onClose,
  onSave,
}: {
  draft: ModelAliasDraft;
  editing: boolean;
  aliases: AnalyticsModelAlias[];
  editingIndex?: number;
  knownModels: KnownModel[];
  saving: boolean;
  onChange: (draft: ModelAliasDraft) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  const { t } = useTranslation();
  const listId = useId();
  const [touched, setTouched] = useState(false);
  const error = validateModelAliasDraft(draft, aliases, editingIndex);
  const alias = modelAliasFromDraft(draft);
  const matches = alias.pattern ? modelAliasMatches(alias, knownModels) : [];
  const modelIds = useMemo(
    () => [...new Set(knownModels.map((known) => known.model))].sort(),
    [knownModels]
  );
  const update = (key: keyof ModelAliasDraft, value: string) =>
    onChange({ ...draft, [key]: value });
  const errorText = touched && error ? t(`analytics.model_aliases_error_${error}`) : undefined;

  return (
    <Modal
      open
      onClose={onClose}
      closeDisabled={saving}
      title={editing ? t('analytics.model_aliases_edit') : t('analytics.model_aliases_add')}
      footer={
        <div className={analyticsStyles.actions}>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={() => {
              setTouched(true);
              if (!error) onSave();
            }}
            loading={saving}
          >
            {t('common.save')}
          </Button>
        </div>
      }
    >
      <div className={styles.editor}>
        <div className={styles.editorGrid}>
          <Input
            label={t('analytics.model_aliases_col_pattern')}
            value={draft.pattern}
            onChange={(event) => update('pattern', event.target.value)}
            hint={t('analytics.model_aliases_pattern_hint')}
            placeholder="deepseek-v4.1-flash-*"
            list={listId}
            disabled={saving}
            error={error === 'wildcard_only' || error === 'duplicate' ? errorText : undefined}
          />
          <Input
            label={t('analytics.model_aliases_col_target')}
            value={draft.target}
            onChange={(event) => update('target', event.target.value)}
            hint={t('analytics.model_aliases_target_hint')}
            placeholder="deepseek-v4.1-flash"
            list={listId}
            disabled={saving}
            error={
              error && error !== 'wildcard_only' && error !== 'duplicate' ? errorText : undefined
            }
          />
        </div>
        <Input
          label={t('analytics.pricing_provider')}
          value={draft.provider}
          onChange={(event) => update('provider', event.target.value)}
          hint={t('analytics.model_aliases_provider_hint')}
          disabled={saving}
        />
        <datalist id={listId}>
          {modelIds.map((id) => (
            <option key={id} value={id} />
          ))}
        </datalist>
        {alias.pattern && (
          <p className={styles.matchPreview} role="status">
            {matches.length === 0 ? (
              t('analytics.model_aliases_no_matches')
            ) : (
              <>
                {t('analytics.model_aliases_matches', { total: matches.length })}{' '}
                {matches.slice(0, MAX_LISTED_MATCHES).map((model, index) => (
                  <span key={model}>
                    {index > 0 ? ', ' : ''}
                    <code>{model}</code>
                  </span>
                ))}
                {matches.length > MAX_LISTED_MATCHES ? ', …' : ''}
              </>
            )}
          </p>
        )}
      </div>
    </Modal>
  );
}
