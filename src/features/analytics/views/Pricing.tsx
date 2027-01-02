import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { AnalyticsCard as Card } from '@/features/analytics/components/AnalyticsCard';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { SegmentedControl } from '@/components/ui/SegmentedControl';
import { Select } from '@/components/ui/Select';
import { ToggleSwitch } from '@/components/ui/ToggleSwitch';
import { InfoTip } from '@/components/ui/Tooltip';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/Table';
import { IconPlus, IconSearch } from '@/components/ui/icons';
import { analyticsApi } from '@/services/api';
import type {
  AnalyticsJob,
  AnalyticsRepriceRequest,
  PricingMissing,
  PricingRule,
  PricingSnapshot,
  PricingUpdateRequest,
} from '@/types';
import { useNotificationStore } from '@/stores';
import { useAnalyticsFilters } from '../AnalyticsFilterContext';
import { AsyncState } from '../components/AnalyticsShared';
import {
  formatAnalyticsEnum,
  formatCost,
  formatDateTime,
  formatNumber,
} from '../components/analyticsFormatting';
import { analyticsRangeLabel } from '../query';
import { useAnalyticsLoad as useLoad } from '../useAnalyticsLoad';
import { ANALYTICS_TABLE_PAGE_SIZE, TablePagination } from '../components/TablePagination';
import { ModelAliasesCard } from './ModelAliases';
import {
  buildAllHistoryRepriceRequest,
  buildRepriceRequestFromRange,
  draftToPricingRule,
  duplicatePricingMatch,
  filterPricingRules,
  isPricingCatalogRefreshing,
  isRepriceJobRunning,
  pickLatestRepriceJob,
  pricingDraftForMissing,
  pricingOverridesForWrite,
  pricingRuleProviders,
  pricingRulesForDisplay,
  pricingRuleToDraft,
  readRepriceSummary,
  repriceRequestFromJob,
  upsertPricingOverride,
  usdDelta,
  validatePricingRuleDraft,
  type PricingRuleDraft,
  type PricingSourceFilter,
  type RepriceSummary,
} from './manage/pricingValidation';
import analyticsStyles from '../Analytics.module.scss';
import styles from './Pricing.module.scss';

type Notify = (message: string, type: 'success' | 'error' | 'info') => void;
/** Reprocess the analytics range in view, or every stored event and retained rollup. */
type RepriceScope = 'range' | 'all';
type Translate = ReturnType<typeof useTranslation>['t'];

const newRule = () => pricingDraftForMissing({ provider: '', model: '' });

const errorText = (key: string | undefined, t: Translate) =>
  key ? t(`analytics.pricing_validation_${key}`) : undefined;

const requestError = (error: unknown, t: Translate) =>
  error instanceof Error ? error.message : t('common.error');

const pageCount = (total: number) => Math.max(1, Math.ceil(total / ANALYTICS_TABLE_PAGE_SIZE));
const pageSlice = <T,>(rows: T[], page: number) =>
  rows.slice((page - 1) * ANALYTICS_TABLE_PAGE_SIZE, page * ANALYTICS_TABLE_PAGE_SIZE);

export function Pricing() {
  const { t } = useTranslation();
  const notify = useNotificationStore((state) => state.showNotification);
  const result = useLoad(() => analyticsApi.pricing(), 'pricing');
  const [editor, setEditor] = useState<PricingRuleDraft | null>(null);
  const [editingId, setEditingId] = useState<string | undefined>();
  const [saving, setSaving] = useState(false);
  const [repriceScope, setRepriceScope] = useState<RepriceScope>('range');
  const catalogRefreshAttempts = useRef(0);
  const catalogRefreshing = isPricingCatalogRefreshing(result.data?.sync_state);
  const refreshPricing = result.refresh;

  useEffect(() => {
    if (!catalogRefreshing) {
      catalogRefreshAttempts.current = 0;
      return;
    }
    if (catalogRefreshAttempts.current >= 12) return;
    catalogRefreshAttempts.current += 1;
    const timer = window.setTimeout(() => void refreshPricing(), 1000);
    return () => window.clearTimeout(timer);
  }, [catalogRefreshing, result.data, refreshPricing]);

  // Model IDs CPA knows about (catalog, overrides, unpriced usage) for alias suggestions.
  const knownModels = useMemo(() => {
    if (!result.data) return [];
    const models = pricingRulesForDisplay(result.data).flatMap((rule) =>
      rule.match.model ? [{ provider: rule.match.provider ?? '', model: rule.match.model }] : []
    );
    return models.concat(
      result.data.missing.map((row) => ({ provider: row.provider, model: row.model }))
    );
  }, [result.data]);

  const openAdd = (draft: PricingRuleDraft = newRule()) => {
    setEditingId(undefined);
    setEditor(draft);
  };
  const openEdit = (rule: PricingRule) => {
    setEditingId(rule.rule_id);
    setEditor(pricingRuleToDraft(rule));
  };

  /**
   * Writes the override list; catalog rows are never sent back to CPA. Model aliases are sent
   * only when `extra` carries them, so rule edits keep the stored aliases.
   */
  const writeOverrides = async (
    snapshot: PricingSnapshot,
    rules: PricingRule[],
    extra?: Pick<PricingUpdateRequest, 'kiro_usd_per_credit' | 'model_aliases'>,
    successMessage = t('analytics.pricing_saved')
  ) => {
    setSaving(true);
    try {
      await analyticsApi.updatePricing({
        currency_unit: snapshot.currency_unit,
        rounding: snapshot.rounding,
        rules,
        ...extra,
      });
      notify(successMessage, 'success');
      await result.refresh();
      return true;
    } catch (error) {
      notify(requestError(error, t), 'error');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const saveRule = async () => {
    if (!editor || !result.data) return;
    const overrides = pricingOverridesForWrite(result.data);
    const rule = draftToPricingRule(editor);
    if (!rule || duplicatePricingMatch(overrides, editor, editingId)) {
      notify(t('analytics.pricing_invalid'), 'error');
      return;
    }
    if (await writeOverrides(result.data, upsertPricingOverride(overrides, rule, editingId))) {
      setEditor(null);
    }
  };

  const removeRule = async (rule: PricingRule) => {
    if (!result.data || !window.confirm(t('analytics.pricing_remove_confirm'))) return;
    const overrides = pricingOverridesForWrite(result.data);
    await writeOverrides(
      result.data,
      overrides.filter((current) => current.rule_id !== rule.rule_id)
    );
  };

  return (
    <AsyncState
      loading={result.loading}
      error={result.error}
      errorStatus={result.errorStatus}
      retryAt={result.retryAt}
      onRetry={() => void result.refresh()}
    >
      {result.data && (
        <div className={analyticsStyles.detailStack}>
          {result.data.missing.length > 0 && (
            <MissingPricesCard
              missing={result.data.missing}
              onAddPrice={(missing) => openAdd(pricingDraftForMissing(missing))}
            />
          )}
          {result.data.model_aliases != null && (
            <ModelAliasesCard
              aliases={result.data.model_aliases}
              knownModels={knownModels}
              saving={saving}
              onSave={async (aliases) => {
                const saved = await writeOverrides(
                  result.data!,
                  pricingOverridesForWrite(result.data!),
                  { model_aliases: aliases },
                  t('analytics.model_aliases_saved')
                );
                // Stored usage keeps its old model until reprocessed across all history.
                if (saved) setRepriceScope('all');
                return saved;
              }}
            />
          )}
          <PricingRulesCard
            snapshot={result.data}
            refreshing={catalogRefreshing}
            saving={saving}
            onAdd={() => openAdd()}
            onEdit={openEdit}
            onRemove={(rule) => void removeRule(rule)}
          />
          <RepricePanel
            notify={notify}
            onApplied={() => void result.refresh()}
            scope={repriceScope}
            onScopeChange={setRepriceScope}
          />
          {result.data.kiro_usd_per_credit != null && (
            <KiroRateCard
              snapshot={result.data}
              saving={saving}
              notify={notify}
              onSave={(rate) =>
                writeOverrides(result.data!, pricingOverridesForWrite(result.data!), {
                  kiro_usd_per_credit: rate,
                })
              }
            />
          )}
        </div>
      )}
      <RuleEditor
        open={editor !== null}
        draft={editor}
        rules={result.data ? pricingOverridesForWrite(result.data) : []}
        editingId={editingId}
        isCatalogOverride={Boolean(
          editingId &&
          result.data &&
          !pricingOverridesForWrite(result.data).some((rule) => rule.rule_id === editingId)
        )}
        saving={saving}
        onChange={setEditor}
        onClose={() => setEditor(null)}
        onSave={() => void saveRule()}
      />
    </AsyncState>
  );
}

function SyncBadge({ state }: { state: string }) {
  const { t } = useTranslation();
  const tone =
    state === 'unavailable'
      ? 'error'
      : state === 'stale' || state === 'refreshing'
        ? 'warning'
        : 'success';
  const known = ['ready', 'refreshing', 'stale', 'unavailable'].includes(state);
  return (
    <span className={`${styles.badge} ${styles[tone]}`}>
      {t(`analytics.pricing_sync_${known ? state : 'ready'}`)}
    </span>
  );
}

function PricingRulesCard({
  snapshot,
  refreshing,
  saving,
  onAdd,
  onEdit,
  onRemove,
}: {
  snapshot: PricingSnapshot;
  refreshing: boolean;
  saving: boolean;
  onAdd: () => void;
  onEdit: (rule: PricingRule) => void;
  onRemove: (rule: PricingRule) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const [query, setQuery] = useState('');
  const [source, setSource] = useState<PricingSourceFilter>('all');
  const [provider, setProvider] = useState('');
  const [pageState, setPage] = useState(1);
  const deferredQuery = useDeferredValue(query);

  const rules = useMemo(() => pricingRulesForDisplay(snapshot), [snapshot]);
  const overrideIds = useMemo(
    () => new Set(pricingOverridesForWrite(snapshot).map((rule) => rule.rule_id)),
    [snapshot]
  );
  const providers = useMemo(() => pricingRuleProviders(rules), [rules]);
  const filtered = useMemo(
    () => filterPricingRules(rules, overrideIds, { query: deferredQuery, source, provider }),
    [rules, overrideIds, deferredQuery, source, provider]
  );
  const overrideCount = rules.filter((rule) => overrideIds.has(rule.rule_id)).length;
  const page = Math.min(pageState, pageCount(filtered.length));
  const filtersActive = query !== '' || source !== 'all' || provider !== '';
  const catalogSource = snapshot.catalog_source ?? 'models.dev';
  const catalogUpdatedAt = snapshot.catalog_updated_at ?? snapshot.updated_at;

  // A new search or filter starts from the first page.
  useEffect(() => setPage(1), [deferredQuery, source, provider]);

  const clearFilters = () => {
    setQuery('');
    setSource('all');
    setProvider('');
  };

  const title = (
    <span className={styles.cardTitle}>
      {t('analytics.pricing_rules_title')}
      <InfoTip
        label={t('analytics.pricing_rules_title')}
        content={
          <>
            {t('analytics.pricing_provenance')} {t('analytics.pricing_estimate_note')}{' '}
            {t('analytics.pricing_catalog_state', { source: catalogSource })}
          </>
        }
      />
    </span>
  );

  return (
    <Card
      title={title}
      extra={
        <Button onClick={onAdd} size="sm">
          <IconPlus size={16} />
          <span>{t('analytics.pricing_add_rule')}</span>
        </Button>
      }
    >
      <dl className={styles.meta}>
        <div>
          <dt>{t('analytics.pricing_meta_catalog')}</dt>
          <dd>
            {catalogSource} <SyncBadge state={snapshot.sync_state} />
          </dd>
        </div>
        <div>
          <dt>{t('analytics.pricing_meta_updated')}</dt>
          <dd>{catalogUpdatedAt ? formatDateTime(catalogUpdatedAt, locale) : '—'}</dd>
        </div>
        <div>
          <dt>{t('analytics.pricing_meta_cached_until')}</dt>
          <dd>
            {snapshot.catalog_expires_at
              ? formatDateTime(snapshot.catalog_expires_at, locale)
              : '—'}
          </dd>
        </div>
        <div>
          <dt>{t('analytics.pricing_meta_rounding')}</dt>
          <dd>{formatAnalyticsEnum(t, 'rounding', snapshot.rounding)}</dd>
        </div>
        <div>
          <dt>{t('analytics.pricing_meta_unpriced')}</dt>
          <dd>
            {snapshot.missing.length === 0 ? (
              <span className={`${styles.badge} ${styles.success}`}>
                {t('analytics.pricing_missing_none')}
              </span>
            ) : (
              formatNumber(snapshot.missing.length, locale)
            )}
          </dd>
        </div>
      </dl>

      {snapshot.sync_state === 'stale' && (
        <p className={styles.notice} role="status">
          {t('analytics.pricing_catalog_stale')}
        </p>
      )}
      {snapshot.sync_state === 'unavailable' && (
        <p className={`${styles.notice} ${styles.noticeError}`} role="alert">
          {t('analytics.pricing_catalog_unavailable')}
        </p>
      )}

      {rules.length === 0 ? (
        refreshing ? (
          <EmptyState
            title={t('analytics.pricing_catalog_refreshing')}
            description={t('analytics.pricing_catalog_refreshing_description')}
          />
        ) : (
          <EmptyState
            title={t('analytics.pricing_empty')}
            description={t('analytics.pricing_empty_description')}
            action={<Button onClick={onAdd}>{t('analytics.pricing_add_rule')}</Button>}
          />
        )
      ) : (
        <>
          <div className={styles.toolbar}>
            <div className={styles.search}>
              <Input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t('analytics.pricing_search_placeholder')}
                aria-label={t('analytics.pricing_search_label')}
                rightElement={<IconSearch size={16} />}
              />
            </div>
            <SegmentedControl<PricingSourceFilter>
              value={source}
              onChange={setSource}
              ariaLabel={t('analytics.pricing_filter_source')}
              options={[
                {
                  value: 'all',
                  label: t('analytics.pricing_filter_all', { count: rules.length }),
                },
                {
                  value: 'overrides',
                  label: t('analytics.pricing_filter_overrides', { count: overrideCount }),
                },
                {
                  value: 'catalog',
                  label: t('analytics.pricing_filter_catalog', {
                    count: rules.length - overrideCount,
                  }),
                },
              ]}
            />
            <div className={styles.providerFilter}>
              <Select
                value={provider}
                onChange={setProvider}
                searchable
                searchPlaceholder={t('analytics.pricing_filter_provider_search')}
                ariaLabel={t('analytics.pricing_filter_provider')}
                options={[
                  { value: '', label: t('analytics.pricing_filter_any_provider') },
                  { value: '*', label: t('analytics.pricing_any_provider') },
                  ...providers.map((value) => ({ value, label: value })),
                ]}
              />
            </div>
            <span className={styles.resultCount} aria-live="polite">
              {t('analytics.pricing_showing', {
                shown: formatNumber(filtered.length, locale),
                total: formatNumber(rules.length, locale),
              })}
            </span>
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              title={t('analytics.pricing_no_match')}
              description={t('analytics.pricing_no_match_description')}
              action={
                filtersActive ? (
                  <Button variant="secondary" onClick={clearFilters}>
                    {t('analytics.pricing_clear_filters')}
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <>
              <Table aria-label={t('analytics.pricing_rules_title')} className={styles.table}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('analytics.pricing_col_model')}</TableHead>
                    <TableHead>{t('analytics.pricing_col_provider')}</TableHead>
                    <TableHead alignRight>{t('analytics.pricing_col_input')}</TableHead>
                    <TableHead alignRight>{t('analytics.pricing_col_output')}</TableHead>
                    <TableHead alignRight>{t('analytics.pricing_col_cache')}</TableHead>
                    <TableHead>{t('analytics.pricing_col_source')}</TableHead>
                    <TableHead className={analyticsStyles.stickyAction}>
                      <span className={analyticsStyles.srOnly}>{t('common.action')}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageSlice(filtered, page).map((rule) => {
                    const isOverride = overrideIds.has(rule.rule_id);
                    return (
                      <TableRow key={rule.rule_id}>
                        <TableCell className={styles.modelCell}>
                          <span className={styles.modelId}>
                            {rule.match.model ?? rule.match.alias}
                          </span>
                          {!rule.match.model && (
                            <span className={styles.aliasTag}>{t('analytics.pricing_alias')}</span>
                          )}
                        </TableCell>
                        <TableCell>
                          {rule.match.provider ? (
                            <span className={styles.provider} title={rule.match.provider}>
                              {rule.match.provider}
                            </span>
                          ) : (
                            <span className={styles.muted}>
                              {t('analytics.pricing_any_provider')}
                            </span>
                          )}
                        </TableCell>
                        <TableCell alignRight className={styles.number}>
                          <PriceValue value={rule.input_per_million_usd} />
                        </TableCell>
                        <TableCell alignRight className={styles.number}>
                          <PriceValue value={rule.output_per_million_usd} />
                        </TableCell>
                        <TableCell alignRight className={`${styles.number} ${styles.muted}`}>
                          {rule.cache_read_multiplier ?? '1'}× ·{' '}
                          {rule.cache_creation_multiplier ?? '1'}×
                        </TableCell>
                        <TableCell>
                          <span
                            className={`${styles.badge} ${isOverride ? styles.override : ''}`}
                            title={
                              rule.updated_at
                                ? t('analytics.pricing_updated_at', {
                                    time: formatDateTime(rule.updated_at, locale),
                                  })
                                : undefined
                            }
                          >
                            {isOverride ? t('analytics.pricing_source_override') : rule.source}
                          </span>
                        </TableCell>
                        <TableCell className={analyticsStyles.stickyAction}>
                          <div className={styles.rowActions}>
                            <Button size="sm" variant="secondary" onClick={() => onEdit(rule)}>
                              {isOverride
                                ? t('common.edit')
                                : t('analytics.pricing_override_action')}
                            </Button>
                            {isOverride && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => onRemove(rule)}
                                disabled={saving}
                              >
                                {t('common.delete')}
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
              <TablePagination
                currentPage={page}
                totalItems={filtered.length}
                onPageChange={setPage}
              />
            </>
          )}
        </>
      )}
    </Card>
  );
}

function PriceValue({ value }: { value: string | null }) {
  const { t } = useTranslation();
  if (value === null)
    return <span className={styles.muted}>{t('analytics.pricing_unknown_price')}</span>;
  return <>${value}</>;
}

function MissingPricesCard({
  missing,
  onAddPrice,
}: {
  missing: PricingMissing[];
  onAddPrice: (missing: PricingMissing) => void;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  const [pageState, setPage] = useState(1);
  const page = Math.min(pageState, pageCount(missing.length));
  return (
    <Card
      title={
        <span className={styles.cardTitle}>
          {t('analytics.pricing_missing_title')}
          <span className={`${styles.badge} ${styles.warning}`}>
            {formatNumber(missing.length, locale)}
          </span>
        </span>
      }
    >
      <p className={styles.lead}>{t('analytics.pricing_missing_warning')}</p>
      <Table aria-label={t('analytics.pricing_missing_title')} className={styles.table}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('analytics.pricing_col_model')}</TableHead>
            <TableHead>{t('analytics.pricing_col_provider')}</TableHead>
            <TableHead alignRight>{t('analytics.pricing_requests')}</TableHead>
            <TableHead alignRight>{t('analytics.unpriced_tokens')}</TableHead>
            <TableHead>{t('analytics.pricing_first_seen')}</TableHead>
            <TableHead className={analyticsStyles.stickyAction}>
              <span className={analyticsStyles.srOnly}>{t('common.action')}</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pageSlice(missing, page).map((row) => (
            <TableRow key={`${row.provider}:${row.model}`}>
              <TableCell className={styles.modelCell}>
                <span className={styles.modelId}>{row.model}</span>
              </TableCell>
              <TableCell>
                <span className={styles.provider} title={row.provider}>
                  {row.provider}
                </span>
              </TableCell>
              <TableCell alignRight className={styles.number}>
                {formatNumber(row.requests, locale)}
              </TableCell>
              <TableCell alignRight className={styles.number}>
                {formatNumber(row.unpriced_tokens, locale)}
              </TableCell>
              <TableCell className={styles.muted}>
                {formatDateTime(row.first_seen, locale)}
              </TableCell>
              <TableCell className={analyticsStyles.stickyAction}>
                <div className={styles.rowActions}>
                  <Button size="sm" variant="secondary" onClick={() => onAddPrice(row)}>
                    {t('analytics.pricing_missing_add')}
                  </Button>
                </div>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <TablePagination currentPage={page} totalItems={missing.length} onPageChange={setPage} />
    </Card>
  );
}

function KiroRateCard({
  snapshot,
  saving,
  notify,
  onSave,
}: {
  snapshot: PricingSnapshot;
  saving: boolean;
  notify: Notify;
  onSave: (rate: string) => Promise<boolean>;
}) {
  const { t } = useTranslation();
  const [rate, setRate] = useState<string | null>(null);
  const save = async () => {
    const value = (rate ?? snapshot.kiro_usd_per_credit ?? '').trim();
    if (!/^\d+(?:\.\d{1,9})?$/.test(value)) {
      notify(t('analytics.kiro_rate_invalid'), 'error');
      return;
    }
    if (await onSave(value)) setRate(null);
  };
  return (
    <Card title={t('analytics.kiro_rate_title')}>
      <p className={styles.lead}>
        {t('analytics.kiro_rate_explanation')} {t('analytics.kiro_rate_reprice')}
      </p>
      <div className={styles.inlineForm}>
        <Input
          label={t('analytics.kiro_rate_label')}
          inputMode="decimal"
          value={rate ?? snapshot.kiro_usd_per_credit ?? '0.02'}
          onChange={(event) => setRate(event.target.value)}
        />
        <Button onClick={() => void save()} loading={saving} disabled={rate === null}>
          {t('common.save')}
        </Button>
      </div>
    </Card>
  );
}

function RuleEditor({
  open,
  draft,
  rules,
  editingId,
  isCatalogOverride,
  saving,
  onChange,
  onClose,
  onSave,
}: {
  open: boolean;
  draft: PricingRuleDraft | null;
  rules: PricingRule[];
  editingId?: string;
  isCatalogOverride: boolean;
  saving: boolean;
  onChange: (draft: PricingRuleDraft) => void;
  onClose: () => void;
  onSave: () => void;
}) {
  const { t } = useTranslation();
  if (!draft) return null;
  const errors = validatePricingRuleDraft(draft);
  const duplicate = duplicatePricingMatch(rules, draft, editingId);
  const update = <K extends keyof PricingRuleDraft>(key: K, value: PricingRuleDraft[K]) =>
    onChange({ ...draft, [key]: value });
  const title = isCatalogOverride
    ? t('analytics.pricing_editor_title_override')
    : editingId
      ? t('analytics.pricing_editor_title_edit')
      : t('analytics.pricing_editor_title_add');
  return (
    <Modal
      open={open}
      onClose={onClose}
      closeDisabled={saving}
      title={title}
      footer={
        <div className={analyticsStyles.actions}>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            {t('common.cancel')}
          </Button>
          <Button onClick={onSave} loading={saving}>
            {t('common.save')}
          </Button>
        </div>
      }
    >
      <div className={styles.editor}>
        {isCatalogOverride && <p className={styles.lead}>{t('analytics.pricing_override_hint')}</p>}
        <fieldset className={styles.editorSection}>
          <legend>{t('analytics.pricing_editor_match')}</legend>
          <div className={styles.editorGrid}>
            <label className={styles.selectField}>
              <span>{t('analytics.pricing_match_type')}</span>
              <Select
                value={draft.match_type}
                onChange={(value) => update('match_type', value as 'model' | 'alias')}
                options={[
                  { value: 'model', label: t('analytics.pricing_model') },
                  { value: 'alias', label: t('analytics.pricing_alias') },
                ]}
                ariaLabel={t('analytics.pricing_match_type')}
                disabled={saving}
              />
            </label>
            <Input
              label={t('analytics.pricing_match_value')}
              value={draft.match_value}
              onChange={(event) => update('match_value', event.target.value)}
              error={
                duplicate ? t('analytics.pricing_duplicate') : errorText(errors.match_value, t)
              }
              disabled={saving}
            />
          </div>
          <Input
            label={t('analytics.pricing_provider')}
            value={draft.provider}
            onChange={(event) => update('provider', event.target.value)}
            hint={t('analytics.pricing_provider_hint')}
            disabled={saving}
          />
        </fieldset>
        <fieldset className={styles.editorSection}>
          <legend>{t('analytics.pricing_editor_prices')}</legend>
          <div className={styles.editorGrid}>
            <Input
              label={t('analytics.pricing_col_input')}
              type="number"
              min="0"
              step="any"
              value={draft.input_per_million_usd}
              onChange={(event) => update('input_per_million_usd', event.target.value)}
              error={errorText(errors.input_per_million_usd, t)}
              hint={t('analytics.pricing_blank_unknown')}
              disabled={saving}
            />
            <Input
              label={t('analytics.pricing_col_output')}
              type="number"
              min="0"
              step="any"
              value={draft.output_per_million_usd}
              onChange={(event) => update('output_per_million_usd', event.target.value)}
              error={errorText(errors.output_per_million_usd, t)}
              disabled={saving}
            />
            <Input
              label={t('analytics.pricing_cache_read_multiplier')}
              type="number"
              min="0"
              step="any"
              value={draft.cache_read_multiplier}
              onChange={(event) => update('cache_read_multiplier', event.target.value)}
              error={errorText(errors.cache_read_multiplier, t)}
              disabled={saving}
            />
            <Input
              label={t('analytics.pricing_cache_creation_multiplier')}
              type="number"
              min="0"
              step="any"
              value={draft.cache_creation_multiplier}
              onChange={(event) => update('cache_creation_multiplier', event.target.value)}
              error={errorText(errors.cache_creation_multiplier, t)}
              disabled={saving}
            />
          </div>
        </fieldset>
        <fieldset className={styles.editorSection}>
          <legend>{t('analytics.pricing_editor_details')}</legend>
          <div className={styles.editorGrid}>
            <Input
              label={t('analytics.pricing_rule_id')}
              value={draft.rule_id}
              onChange={(event) => update('rule_id', event.target.value)}
              error={errorText(errors.rule_id, t)}
              disabled={Boolean(editingId) || saving}
            />
            <Input
              label={t('analytics.pricing_source')}
              value={draft.source}
              onChange={(event) => update('source', event.target.value)}
              error={errorText(errors.source, t)}
              hint={t('analytics.pricing_source_hint')}
              disabled={saving}
            />
          </div>
        </fieldset>
      </div>
    </Modal>
  );
}

const REPRICE_SYNC_INTERVAL_MS = 5000;

function RepricePanel({
  notify,
  onApplied,
  scope,
  onScopeChange,
}: {
  notify: Notify;
  onApplied: () => void;
  scope: RepriceScope;
  onScopeChange: (scope: RepriceScope) => void;
}) {
  const { t, i18n } = useTranslation();
  const { range, resolvedRange } = useAnalyticsFilters();
  const [dryRun, setDryRun] = useState(true);
  const [jobState, setJobState] = useState<{
    job: AnalyticsJob | null;
    request: AnalyticsRepriceRequest | null;
  }>({ job: null, request: null });
  const [starting, setStarting] = useState(false);
  const initializedRef = useRef(false);
  const syncSeqRef = useRef(0);
  const lastAppliedJobIdRef = useRef<string | null>(null);
  const job = jobState.job;
  const submittedRequest = jobState.request;
  const running = isRepriceJobRunning(job);

  const commitJob = useCallback((nextJob: AnalyticsJob, fallbackRequest?: AnalyticsRepriceRequest | null) => {
    const recovered = repriceRequestFromJob(nextJob);
    setJobState((current) => {
      const nextRequest =
        recovered ??
        fallbackRequest ??
        (current.job?.job_id === nextJob.job_id ? current.request : null);
      if (
        current.job &&
        current.job.job_id === nextJob.job_id &&
        current.job.state === nextJob.state &&
        current.job.progress_percent === nextJob.progress_percent &&
        current.job.checkpoint === nextJob.checkpoint &&
        current.job.finished_at === nextJob.finished_at &&
        current.request === nextRequest
      ) {
        return current;
      }
      return { job: nextJob, request: nextRequest };
    });
  }, []);

  const syncRepriceJobs = useCallback(
    async (isInitial = false) => {
      const seq = ++syncSeqRef.current;
      try {
        const jobs = await analyticsApi.repriceJobs();
        if (seq !== syncSeqRef.current) return;
        const latest = pickLatestRepriceJob(jobs);
        if (!latest) return;
        if (isInitial && latest.state === 'succeeded' && !latest.result?.dry_run) {
          lastAppliedJobIdRef.current = latest.job_id;
        }
        commitJob(latest);
      } catch {
        // Keep the current view intact if a background sync poll fails.
      }
    },
    [commitJob]
  );

  // Hydrate any running or recent reprice job on mount and poll on a single ordered loop
  // (fast while running, slower while idle) so stale responses never overwrite newer jobs
  // and remote runs never alter this user's local Preview/Apply toggle.
  useEffect(() => {
    if (!initializedRef.current) {
      initializedRef.current = true;
      void syncRepriceJobs(true);
    }
    const intervalMs = running ? 2000 : REPRICE_SYNC_INTERVAL_MS;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void syncRepriceJobs(false);
      }
    };
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void syncRepriceJobs(false);
      }
    }, intervalMs);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [running, syncRepriceJobs]);

  // A written reprice changes which models still lack a price.
  const appliedJobId = job?.state === 'succeeded' && !job.result?.dry_run ? job.job_id : null;
  useEffect(() => {
    if (appliedJobId && lastAppliedJobIdRef.current !== appliedJobId) {
      lastAppliedJobIdRef.current = appliedJobId;
      onApplied();
    }
    // onApplied is a fresh closure each render; run once per finished job.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedJobId]);

  const submit = async (request: AnalyticsRepriceRequest) => {
    const seq = ++syncSeqRef.current;
    setStarting(true);
    try {
      const started = await analyticsApi.reprice(request);
      if (seq === syncSeqRef.current) {
        commitJob(started, request);
      }
      notify(t('analytics.reprice_started'), 'info');
    } catch (error) {
      notify(requestError(error, t), 'error');
      void syncRepriceJobs(false);
    } finally {
      setStarting(false);
    }
  };

  const summary = job?.state === 'succeeded' ? readRepriceSummary(job.result) : null;
  // Applying a preview reuses its exact range, not whatever the range control shows now.
  const canApplyPreview = Boolean(
    summary?.dryRun &&
    submittedRequest &&
    (summary.changedEvents || summary.rollupChanges.length > 0)
  );
  const buildRequest = (preview: boolean) =>
    scope === 'all'
      ? buildAllHistoryRepriceRequest(preview)
      : buildRepriceRequestFromRange(resolvedRange, preview);

  /** Merging retained rollups cannot be undone, so an apply that merges asks first. */
  const applyPreview = () => {
    if (!submittedRequest || !summary) return;
    if (
      summary.rollupChanges.length > 0 &&
      !window.confirm(
        t('analytics.reprice_rollup_confirm', {
          buckets: formatNumber(summary.rollupBuckets, undefined),
        })
      )
    )
      return;
    void submit({ ...submittedRequest, dry_run: false, resume: false });
  };

  return (
    <Card title={t('analytics.reprice_title')}>
      <p className={styles.lead}>{t('analytics.reprice_description')}</p>
      <div className={styles.scopeRow}>
        <SegmentedControl<RepriceScope>
          value={scope}
          onChange={onScopeChange}
          ariaLabel={t('analytics.reprice_scope')}
          options={[
            { value: 'range', label: t('analytics.reprice_scope_range') },
            { value: 'all', label: t('analytics.reprice_scope_all') },
          ]}
        />
        <p className={styles.rangeLine}>
          {scope === 'all'
            ? t('analytics.reprice_scope_all_hint')
            : t('analytics.reprice_active_range', {
                range: analyticsRangeLabel(t, range),
                start: resolvedRange.start,
                end: resolvedRange.end,
              })}
        </p>
      </div>
      <div className={styles.repriceControls}>
        <ToggleSwitch
          checked={dryRun}
          onChange={setDryRun}
          label={t('analytics.reprice_preview_only')}
          ariaLabel={t('analytics.reprice_preview_only')}
          disabled={running}
        />
        <Button
          onClick={() => {
            // A direct apply skips the preview, so confirm the possible rollup merge.
            if (!dryRun && scope === 'all' && !window.confirm(t('analytics.reprice_all_confirm')))
              return;
            void submit(buildRequest(dryRun));
          }}
          loading={starting}
          disabled={running}
          variant={dryRun ? 'secondary' : 'primary'}
        >
          {dryRun ? t('analytics.reprice_preview') : t('analytics.reprice_apply')}
        </Button>
        {job?.checkpoint && job.state !== 'succeeded' && submittedRequest && (
          <Button
            variant="secondary"
            onClick={() => void submit({ ...submittedRequest, resume: true })}
            disabled={starting || running}
          >
            {t('analytics.reprice_resume')}
          </Button>
        )}
      </div>
      {job && (
        <div className={styles.jobStatus} role="status">
          <span>
            {t('analytics.reprice_job_status', {
              kind: formatAnalyticsEnum(t, 'job_kind', job.kind),
              state: formatAnalyticsEnum(t, 'job_state', job.state),
              progress: job.progress_percent,
            })}
          </span>
          {running && (
            <span className={styles.progress} aria-hidden="true">
              <span style={{ width: `${job.progress_percent}%` }} />
            </span>
          )}
        </div>
      )}
      {job?.state === 'succeeded' && job.result?.history_complete === false && (
        // Expected whenever the scope reaches retained history, so a notice, not an error.
        <div className={styles.notice} role="status">
          {t('analytics.reprice_retained_only', {
            cutoff: formatDateTime(
              job.result.retained_cutoff ?? job.result.effective_start ?? '',
              i18n.resolvedLanguage
            ),
          })}
        </div>
      )}
      {summary && (
        <RepriceResult
          summary={summary}
          onApply={canApplyPreview ? applyPreview : undefined}
          applying={starting}
        />
      )}
    </Card>
  );
}

function RepriceResult({
  summary,
  onApply,
  applying,
}: {
  summary: RepriceSummary;
  onApply?: () => void;
  applying: boolean;
}) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  if (summary.changedEvents === undefined || !summary.beforeCost || !summary.afterCost) {
    return (
      <p className={styles.notice} role="status">
        {t('analytics.reprice_legacy_result', { count: formatNumber(summary.matched, locale) })}
      </p>
    );
  }
  const delta = usdDelta(summary.beforeCost, summary.afterCost);
  const groups = summary.changeGroups ?? summary.changes.length;
  return (
    <section className={styles.repriceResult} aria-label={t('analytics.reprice_result_label')}>
      <h4>
        {summary.dryRun
          ? t('analytics.reprice_changes_title_preview')
          : t('analytics.reprice_changes_title_applied')}
      </h4>
      <div className={styles.stats}>
        <Stat
          label={t('analytics.reprice_summary_matched')}
          value={formatNumber(summary.matched, locale)}
        />
        <Stat
          label={
            summary.dryRun
              ? t('analytics.reprice_summary_changing')
              : t('analytics.reprice_summary_changed')
          }
          value={formatNumber(summary.changedEvents, locale)}
        />
        <Stat
          label={t('analytics.reprice_summary_before')}
          value={formatCost(summary.beforeCost, locale)}
        />
        <Stat
          label={t('analytics.reprice_summary_after')}
          value={formatCost(summary.afterCost, locale)}
        />
        <Stat label={t('analytics.reprice_summary_delta')} value={<DeltaValue value={delta} />} />
      </div>
      {summary.changes.length === 0 ? (
        summary.rollupChanges.length > 0 ? null : (
          <p className={styles.muted}>
            {summary.dryRun
              ? t('analytics.reprice_no_changes_preview')
              : t('analytics.reprice_no_changes_applied')}
          </p>
        )
      ) : (
        <>
          <Table aria-label={t('analytics.reprice_result_label')} className={styles.table}>
            <TableHeader>
              <TableRow>
                <TableHead>{t('analytics.pricing_col_model')}</TableHead>
                <TableHead>{t('analytics.reprice_col_rule')}</TableHead>
                <TableHead alignRight>{t('analytics.reprice_col_events')}</TableHead>
                <TableHead alignRight>{t('analytics.reprice_col_unpriced')}</TableHead>
                <TableHead alignRight>{t('analytics.reprice_col_before')}</TableHead>
                <TableHead alignRight>{t('analytics.reprice_col_after')}</TableHead>
                <TableHead alignRight>{t('analytics.reprice_col_delta')}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {summary.changes.map((change) => (
                <TableRow
                  key={`${change.provider}\0${change.before_model}\0${change.model}\0${change.before_rule_id}\0${change.after_rule_id}`}
                >
                  <TableCell className={styles.modelCell}>
                    {change.before_model ? (
                      <span className={styles.modelTransition}>
                        <span className={`${styles.modelId} ${styles.muted}`}>
                          {change.before_model}
                        </span>
                        <span aria-hidden="true">→</span>
                        <span className={styles.srOnly}>{t('analytics.reprice_becomes')}</span>
                        <span className={styles.modelId}>{change.model}</span>
                      </span>
                    ) : (
                      <span className={styles.modelId}>{change.model}</span>
                    )}
                    <span className={styles.subline}>{change.provider}</span>
                  </TableCell>
                  <TableCell>
                    <span className={styles.transition}>
                      <RuleLabel ruleId={change.before_rule_id} />
                      <span aria-hidden="true">→</span>
                      <span className={styles.srOnly}>{t('analytics.reprice_becomes')}</span>
                      <RuleLabel ruleId={change.after_rule_id} />
                    </span>
                  </TableCell>
                  <TableCell alignRight className={styles.number}>
                    {formatNumber(change.events, locale)}
                  </TableCell>
                  <TableCell alignRight className={styles.number}>
                    {change.before_unpriced_tokens === change.after_unpriced_tokens
                      ? formatNumber(change.after_unpriced_tokens, locale)
                      : `${formatNumber(change.before_unpriced_tokens, locale)} → ${formatNumber(
                          change.after_unpriced_tokens,
                          locale
                        )}`}
                  </TableCell>
                  <TableCell alignRight className={`${styles.number} ${styles.muted}`}>
                    {formatCost(change.before_cost_usd, locale)}
                  </TableCell>
                  <TableCell alignRight className={styles.number}>
                    {formatCost(change.after_cost_usd, locale)}
                  </TableCell>
                  <TableCell alignRight className={styles.number}>
                    <DeltaValue value={usdDelta(change.before_cost_usd, change.after_cost_usd)} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          {groups > summary.changes.length && (
            <p className={styles.muted}>
              {t('analytics.reprice_truncated', {
                shown: formatNumber(summary.changes.length, locale),
                total: formatNumber(groups, locale),
              })}
            </p>
          )}
        </>
      )}
      {summary.rollupChanges.length > 0 && <RollupMergeResult summary={summary} />}
      {onApply && (
        <div className={styles.applyRow}>
          <span className={styles.muted}>{t('analytics.reprice_apply_hint')}</span>
          <Button onClick={onApply} loading={applying}>
            {t('analytics.reprice_apply_previewed')}
          </Button>
        </div>
      )}
    </section>
  );
}

/** Retained rollups merged (or to merge) under model aliases; this cannot be undone. */
function RollupMergeResult({ summary }: { summary: RepriceSummary }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.resolvedLanguage;
  return (
    <div className={styles.rollupMerge}>
      <h5>{t('analytics.reprice_rollup_title')}</h5>
      <p className={summary.dryRun ? styles.notice : styles.muted} role="note">
        {summary.dryRun
          ? t('analytics.reprice_rollup_preview', {
              buckets: formatNumber(summary.rollupBuckets, locale),
            })
          : t('analytics.reprice_rollup_applied', {
              buckets: formatNumber(summary.rollupBuckets, locale),
            })}
      </p>
      <Table aria-label={t('analytics.reprice_rollup_title')} className={styles.table}>
        <TableHeader>
          <TableRow>
            <TableHead>{t('analytics.pricing_col_model')}</TableHead>
            <TableHead>{t('analytics.pricing_col_provider')}</TableHead>
            <TableHead alignRight>{t('analytics.reprice_col_buckets')}</TableHead>
            <TableHead alignRight>{t('analytics.reprice_col_attempts')}</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {summary.rollupChanges.map((change) => (
            <TableRow key={`${change.provider}\0${change.model}`}>
              <TableCell className={styles.modelCell}>
                <span className={styles.modelTransition}>
                  <span className={`${styles.modelId} ${styles.muted}`}>{change.model}</span>
                  <span aria-hidden="true">→</span>
                  <span className={styles.srOnly}>{t('analytics.reprice_becomes')}</span>
                  <span className={styles.modelId}>{change.target}</span>
                </span>
              </TableCell>
              <TableCell>
                <span className={styles.provider} title={change.provider}>
                  {change.provider}
                </span>
              </TableCell>
              <TableCell alignRight className={styles.number}>
                {formatNumber(change.buckets, locale)}
              </TableCell>
              <TableCell alignRight className={styles.number}>
                {formatNumber(change.attempts, locale)}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {summary.rollupGroups > summary.rollupChanges.length && (
        <p className={styles.muted}>
          {t('analytics.reprice_truncated', {
            shown: formatNumber(summary.rollupChanges.length, locale),
            total: formatNumber(summary.rollupGroups, locale),
          })}
        </p>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className={styles.stat}>
      <span className={styles.statLabel}>{label}</span>
      <span className={styles.statValue}>{value}</span>
    </div>
  );
}

function DeltaValue({ value }: { value: string }) {
  const { i18n } = useTranslation();
  const negative = value.startsWith('-');
  const zero = /^-?0(?:\.0*)?$/.test(value);
  const tone = zero ? '' : negative ? styles.decrease : styles.increase;
  const text = formatCost(value, i18n.resolvedLanguage);
  return <span className={tone}>{zero || negative ? text : `+${text}`}</span>;
}

function RuleLabel({ ruleId }: { ruleId?: string }) {
  const { t } = useTranslation();
  if (!ruleId) return <span className={styles.muted}>{t('analytics.reprice_no_rule')}</span>;
  // Catalog rule IDs are "<catalog>:<provider>:<model>"; the catalog name is enough here.
  const catalog = ruleId.match(/^([^:]+):[^:]+:/)?.[1];
  return (
    <span className={styles.ruleId} title={ruleId}>
      {catalog ?? ruleId}
    </span>
  );
}
