import type { TFunction } from 'i18next';
import type {
  InventoryCatalogModel,
  InventoryCredential,
  InventoryCredentialModel,
  InventoryMetadata,
  InventoryMetadataSource,
  InventorySystemPrompt,
  ModelOverride,
  ModelsInventory,
  PayloadModelRule,
} from '@/services/api/models';

export type ModelsFilter =
  'advertised' | 'disabled' | 'multi_provider' | 'edited' | 'oauth' | 'apikey';

export type ModelStatusVisualKind =
  'direct' | 'alias' | 'multi_provider' | 'cooldown' | 'excluded' | 'missing' | 'mixed';

/** Icons and canvas lines take their colors from here, so that they always agree. */
export const STATUS_COLORS: Record<ModelStatusVisualKind, string> = {
  direct: 'var(--viz-success)',
  alias: 'var(--viz-neutral)',
  cooldown: 'var(--amber-color)',
  excluded: 'var(--viz-failure)',
  missing: 'var(--text-tertiary)',
  mixed: 'var(--amber-color)',
  multi_provider: 'var(--viz-cat-3)',
};

/** What one credential makes of a model; `model` is null when it does not list it. */
export interface RouteOpinion {
  credential: InventoryCredential;
  model: InventoryCredentialModel | null;
  kind: ModelStatusVisualKind;
}

/** A model as a whole channel sees it: one row, however many credentials there are. */
export interface ChannelRoute {
  key: string;
  publicId: string;
  upstreamId: string;
  /** `mixed` when the credentials do not agree. */
  kind: ModelStatusVisualKind;
  /** No credential serves it. */
  idle: boolean;
  opinions: RouteOpinion[];
}

export interface ChannelGroup {
  channel: string;
  enabled: InventoryCredential[];
  disabled: InventoryCredential[];
  routes: ChannelRoute[];
}

export interface CanvasEdge {
  /** Also the key of the row that it starts from. */
  id: string;
  publicId: string;
  credentialIds: string[];
  kind: ModelStatusVisualKind;
}

const emptyInventory: ModelsInventory = {
  observed_at: '',
  catalogs: {
    catalog: { source: '', status: 'default' },
    codex_catalog: { source: '', status: 'default' },
    codex_prompt: { source: '', status: 'default' },
    devin_catalog: { source: '', status: 'default' },
  },
  channel_defaults: {},
  credentials: [],
  catalog_models: [],
  system_prompts: [],
};

export function normalizeModelsInventory(value: unknown): ModelsInventory {
  if (!value || typeof value !== 'object') return emptyInventory;
  const source = value as Partial<ModelsInventory>;
  return {
    ...emptyInventory,
    ...source,
    catalogs: { ...emptyInventory.catalogs, ...(source.catalogs ?? {}) },
    channel_defaults: source.channel_defaults ?? {},
    credentials: Array.isArray(source.credentials) ? source.credentials : [],
    catalog_models: Array.isArray(source.catalog_models) ? source.catalog_models : [],
    system_prompts: Array.isArray(source.system_prompts) ? source.system_prompts : [],
  };
}

export function promptRuleKey(rule: InventorySystemPrompt): string {
  return (rule.id && rule.id.trim()) || rule.name;
}

export function promptMatchesModel(
  rule: InventorySystemPrompt,
  model: InventoryCatalogModel
): boolean {
  const key = promptRuleKey(rule);
  return (
    model.matching_system_prompts.includes(key) || model.matching_system_prompts.includes(rule.name)
  );
}

/** Keeps what a selector says beyond its name and protocol when only those are edited. */
export function applyPatterns(
  rule: InventorySystemPrompt,
  names: readonly string[],
  protocol: string
): PayloadModelRule[] {
  const rest = [...rule.models];
  const protocolChanged = protocol !== (rule.models[0]?.protocol ?? '');
  return names.map((name) => {
    const at = rest.findIndex(
      (entry) => entry.name.trim().toLowerCase() === name.trim().toLowerCase()
    );
    if (at < 0) return protocol ? { name, protocol } : { name };
    const entry: PayloadModelRule = { ...rest.splice(at, 1)[0], name };
    if (protocolChanged) {
      if (protocol) entry.protocol = protocol;
      else delete entry.protocol;
    }
    return entry;
  });
}

const isOAuth = (credential: InventoryCredential) => credential.auth_kind === 'oauth';

/** OAuth and API key together mean either of them, which is no restriction at all. */
function matchesCredentialType(credential: InventoryCredential, filters: readonly ModelsFilter[]) {
  const oauth = filters.includes('oauth');
  const apikey = filters.includes('apikey');
  return oauth === apikey || (isOAuth(credential) ? oauth : apikey);
}

/** Filters about the model narrow each other down: "advertised" and "edited" shows both at once. */
function matchesModelFilters(model: InventoryCatalogModel, filters: readonly ModelsFilter[]) {
  return filters.every((filter) => {
    switch (filter) {
      case 'advertised':
        return model.backing_count > 0;
      case 'disabled':
        return model.excluded_count > 0 || model.status === 'unadvertised';
      case 'multi_provider':
        return model.status === 'multi_provider' || model.providers.length > 1;
      case 'edited':
        return model.edited_fields.length > 0;
      default:
        return true;
    }
  });
}

export function toggleModelsFilter(filters: readonly ModelsFilter[], filter: ModelsFilter) {
  return filters.includes(filter)
    ? filters.filter((item) => item !== filter)
    : [...filters, filter];
}

const textMatches = (needle: string, parts: Array<string | undefined>) =>
  parts.some((part) => part?.toLowerCase().includes(needle));

export function credentialRowVisualKind(model: {
  active: boolean;
  route_kind: string;
  quota_exceeded?: boolean;
  inactive_reason?: string;
}): ModelStatusVisualKind {
  if (!model.active || model.inactive_reason) return 'excluded';
  if (model.quota_exceeded) return 'cooldown';
  if (model.route_kind !== 'direct') return 'alias';
  return 'direct';
}

export function catalogStatusVisualKind(
  status: InventoryCatalogModel['status']
): ModelStatusVisualKind {
  switch (status) {
    case 'unadvertised':
      return 'excluded';
    case 'multi_provider':
      return 'multi_provider';
    case 'alias':
      return 'alias';
    default:
      return 'direct';
  }
}

export const credentialName = (credential: InventoryCredential) =>
  credential.display_name || credential.name || credential.id;

export function credentialRowKey(credentialId: string, model: InventoryCredentialModel): string {
  return `${credentialId}::${model.upstream_id}::${model.public_id}`;
}

function channelRoutes(channel: string, enabled: InventoryCredential[]): ChannelRoute[] {
  // A credential without any models has not registered yet; it has no opinion on them either.
  const voters = enabled.filter((credential) => credential.models.length > 0);
  const byId = new Map<string, Map<InventoryCredential, InventoryCredentialModel>>();
  for (const credential of voters)
    for (const model of credential.models) {
      const known = byId.get(model.public_id) ?? new Map();
      if (!known.get(credential)?.active) known.set(credential, model);
      byId.set(model.public_id, known);
    }
  return [...byId]
    .map(([publicId, models]): ChannelRoute => {
      const opinions = voters.map((credential): RouteOpinion => {
        const model = models.get(credential) ?? null;
        return { credential, model, kind: model ? credentialRowVisualKind(model) : 'missing' };
      });
      const kinds = new Set(opinions.map((opinion) => opinion.kind));
      const listed = [...models.values()];
      return {
        key: `${channel}::${publicId}`,
        publicId,
        upstreamId: (listed.find((model) => model.active) ?? listed[0]).upstream_id,
        kind: kinds.size === 1 ? opinions[0].kind : 'mixed',
        idle: !listed.some((model) => model.active),
        opinions,
      };
    })
    .sort((left, right) => left.publicId.localeCompare(right.publicId));
}

/**
 * The catalog and the credential groups for a search and filters. The search finds models by
 * their own text or through a credential; a group that is found by name shows only the
 * credentials with that name.
 */
export function selectInventory(
  inventory: ModelsInventory,
  search: string,
  filters: readonly ModelsFilter[]
): { models: InventoryCatalogModel[]; groups: ChannelGroup[] } {
  const needle = search.trim().toLowerCase();
  const credentials = inventory.credentials.filter((item) => matchesCredentialType(item, filters));
  const found = new Set(
    credentials.filter(
      (item) =>
        needle !== '' &&
        textMatches(needle, [item.name, item.label, item.display_name, item.provider, item.channel])
    )
  );

  const backing = new Map<string, { upstream: string[]; found: boolean }>();
  for (const credential of credentials)
    for (const model of credential.models) {
      const entry = backing.get(model.public_id) ?? { upstream: [], found: false };
      entry.upstream.push(model.upstream_id);
      entry.found ||= found.has(credential);
      backing.set(model.public_id, entry);
    }

  const typed = filters.includes('oauth') !== filters.includes('apikey');
  const foundByText = new Set<string>();
  const models = inventory.catalog_models.filter((model) => {
    const entry = backing.get(model.id);
    if ((typed && !entry) || !matchesModelFilters(model, filters)) return false;
    if (!needle) return true;
    const byText = textMatches(needle, [
      model.id,
      model.metadata_model_id,
      model.effective?.display_name,
      model.defaults?.display_name,
      ...(entry?.upstream ?? []),
      ...model.matching_system_prompts,
      ...model.edited_fields,
    ]);
    if (byText) foundByText.add(model.id);
    return byText || entry?.found === true;
  });
  const visible = new Set(models.map((model) => model.id));

  const byChannel = new Map<string, InventoryCredential[]>();
  for (const credential of credentials)
    byChannel.set(credential.channel, [...(byChannel.get(credential.channel) ?? []), credential]);
  const groups = [...byChannel].flatMap(([channel, members]): ChannelGroup[] => {
    const named = members.filter((item) => found.has(item));
    const shown = named.length > 0 ? named : members;
    const enabled = shown.filter((item) => !item.disabled);
    const routes = channelRoutes(channel, enabled).filter(
      (route) =>
        visible.has(route.publicId) &&
        (!needle || named.length > 0 || foundByText.has(route.publicId))
    );
    if (routes.length === 0 && named.length === 0 && (needle || filters.length > 0)) return [];
    return [{ channel, enabled, disabled: shown.filter((item) => item.disabled), routes }];
  });
  return { models, groups };
}

/** One line for each row that is on the canvas: a channel's, or a credential's when it is open. */
export function buildCanvasEdges(
  groups: readonly ChannelGroup[],
  expanded: ReadonlySet<string>
): CanvasEdge[] {
  return groups.flatMap((group) =>
    group.routes.flatMap((route): CanvasEdge[] =>
      expanded.has(group.channel)
        ? route.opinions.flatMap(({ credential, model, kind }) =>
            model
              ? [
                  {
                    id: credentialRowKey(credential.id, model),
                    publicId: route.publicId,
                    credentialIds: [credential.id],
                    kind,
                  },
                ]
              : []
          )
        : [
            {
              id: route.key,
              publicId: route.publicId,
              credentialIds: route.opinions.flatMap(({ credential, model }) =>
                model ? [credential.id] : []
              ),
              kind: route.kind,
            },
          ]
    )
  );
}

/** Opinions that are the same, with everyone who holds them; the most common one comes first. */
export function groupOpinions(opinions: readonly RouteOpinion[]) {
  const groups = new Map<string, { opinion: RouteOpinion; names: string[] }>();
  for (const opinion of opinions) {
    const { kind, model } = opinion;
    const key = [kind, model?.inactive_reason, model?.matched_rule, model?.upstream_id].join('|');
    const group = groups.get(key) ?? { opinion, names: [] };
    group.names.push(credentialName(opinion.credential));
    groups.set(key, group);
  }
  return [...groups.values()].sort((left, right) => right.names.length - left.names.length);
}

const SHOWN_NAMES = 4;

/** "A, B and 6 more" */
export function summarizeNames(t: TFunction, names: readonly string[], shown = SHOWN_NAMES) {
  // Cutting off a single name would not save anything.
  if (names.length <= shown + 1) return names.join(', ');
  return t('models.names_more', {
    names: names.slice(0, shown).join(', '),
    count: names.length - shown,
  });
}

export function opinionLabel(t: TFunction, { kind, model }: RouteOpinion): string {
  const rule = model?.matched_rule ?? '';
  if (kind === 'excluded') {
    const reason = model?.inactive_reason || 'filtered';
    return t(`models.reason_${reason}`, { rule });
  }
  if (kind === 'alias') return t('models.status_alias_of', { model: model?.upstream_id });
  return t(`models.status_${kind}`);
}

// ---------- Metadata that channels report ----------

/** The scope of edits that apply to every channel; any other scope is the name of one. */
export const ALL_CHANNELS = '';

/**
 * Channels that can have an override of their own, including ones that still have a stored one.
 * Empty where a single channel serves the model, because all channels are the same one then.
 */
export function overrideScopes(model: InventoryCatalogModel): string[] {
  const offered = (model.metadata_sources ?? [])
    .filter((source) => source.inherited)
    .map((source) => source.channel);
  const stored = Object.keys(model.override?.channels ?? {});
  const scopes = [...new Set([...offered, ...stored])].sort();
  return scopes.length > 1 || stored.length > 0 ? scopes : [];
}

/** The stored edits of one scope. */
export function readScope(override: ModelOverride | null, scope: string): ModelOverride {
  if (scope !== ALL_CHANNELS) return override?.channels?.[scope] ?? {};
  const shared = { ...override };
  delete shared.channels;
  return shared;
}

/** The stored override with the edits of one scope replaced; null once nothing is left of it. */
export function replaceScope(
  override: ModelOverride | null,
  scope: string,
  edits: ModelOverride
): ModelOverride | null {
  const channels = { ...override?.channels };
  if (scope !== ALL_CHANNELS) {
    if (Object.keys(edits).length > 0) channels[scope] = edits;
    else delete channels[scope];
  }
  const shared = scope === ALL_CHANNELS ? edits : readScope(override, ALL_CHANNELS);
  const next = Object.keys(channels).length > 0 ? { ...shared, channels } : shared;
  return Object.keys(next).length > 0 ? next : null;
}

/** Edits of a scope without the ones that only repeat what would apply anyway. */
export function scopeEdits(
  model: InventoryCatalogModel,
  scope: string,
  draft: ModelOverride
): ModelOverride {
  const defaults: Record<string, unknown> = scope === ALL_CHANNELS ? { ...model.defaults } : {};
  if (scope !== ALL_CHANNELS)
    for (const key of Object.keys(draft)) {
      const field = key.replace(/-/g, '_');
      defaults[field] = readField(model, field as MetadataField, scope).value;
    }
  return sparseOverrideDiff(draft, defaults, (field) => {
    const report = readField(model, field.replace(/-/g, '_') as MetadataField, scope);
    // Where sources disagree or only one of them answers, repeating the default settles it.
    return report.conflict || report.borrowed;
  });
}

export type MetadataField = Exclude<
  keyof InventoryMetadata,
  'codex_instructions' | 'codex_instructions_source'
>;

export interface FieldReport {
  /** Undefined for sources that do not say. */
  value: unknown;
  sources: InventoryMetadataSource[];
}

/** The order and the case of lists carry no meaning, so they are not a second opinion. */
const comparable = (value: unknown): string =>
  JSON.stringify(value, (_, item: unknown) =>
    Array.isArray(item)
      ? item.map((entry) => (typeof entry === 'string' ? entry.toLowerCase() : entry)).sort()
      : item
  ) ?? '';

const isUnset = (value: unknown) =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);

/**
 * The value that stands for all sources together, and what each of them says. The catalog default
 * wins; a field that it leaves open takes the first answer of a source (`borrowed`). For a single
 * channel the value is what it uses without an override of its own.
 */
export function readField(
  model: InventoryCatalogModel,
  field: MetadataField,
  scope = ALL_CHANNELS
) {
  const reports: FieldReport[] = [];
  const sources = (model.metadata_sources ?? []).filter(
    (source) => scope === ALL_CHANNELS || source.channel === scope
  );
  for (const source of sources) {
    const raw = source.metadata[field];
    const value = isUnset(raw) ? undefined : raw;
    const known = reports.find((report) => comparable(report.value) === comparable(value));
    if (known) known.sources.push(source);
    else reports.push({ value, sources: [source] });
  }
  const own =
    scope === ALL_CHANNELS
      ? model.defaults?.[field]
      : sources.map((source) => source.inherited?.[field]).find((value) => !isUnset(value));
  const answers = reports.filter((report) => report.value !== undefined);
  const borrowed = isUnset(own) && answers.length > 0;
  const value = borrowed ? answers[0].value : isUnset(own) ? undefined : own;
  return {
    value,
    reports,
    borrowed,
    conflict:
      scope === ALL_CHANNELS
        ? answers.some((report) => comparable(report.value) !== comparable(value))
        : answers.length > 1,
  };
}

/** Sources that offer a list option which the shown value leaves out, or the other way round. */
export function optionDissenters(
  reports: readonly FieldReport[],
  shown: readonly string[],
  option: string,
  read: (value: unknown) => readonly string[] = (value) => (value as string[] | undefined) ?? []
): InventoryMetadataSource[] {
  const has = (list: readonly string[]) => list.some((item) => item.toLowerCase() === option);
  const active = has(shown);
  return reports
    .filter((report) => report.value !== undefined && has(read(report.value)) !== active)
    .flatMap((report) => report.sources);
}

/** Overrides that only repeat the default are dropped, unless `keep` says that they settle one. */
export function sparseOverrideDiff(
  draft: ModelOverride,
  defaults: Record<string, unknown> = {},
  keep: (field: keyof ModelOverride) => boolean = () => false
): ModelOverride {
  const result: ModelOverride = {};
  for (const [key, value] of Object.entries(draft)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value === '') continue;
    const defaultValue = defaults[key.replace(/-/g, '_')] ?? defaults[key];
    if (
      JSON.stringify(value) !== JSON.stringify(defaultValue) ||
      keep(key as keyof ModelOverride)
    ) {
      (result as Record<string, unknown>)[key] = value;
    }
  }
  return result;
}

export function resetOverrideField(override: ModelOverride | null, field: keyof ModelOverride) {
  const next = { ...(override ?? {}) };
  delete next[field];
  return next;
}
