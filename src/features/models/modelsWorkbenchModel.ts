import type {
  InventoryCatalogModel,
  InventoryCredential,
  InventoryCredentialModel,
  InventorySystemPrompt,
  ModelInactiveReason,
  ModelOverride,
  ModelRouteKind,
  ModelsInventory,
} from '@/services/api/models';

export type ModelsFilter =
  | 'all'
  | 'advertised'
  | 'disabled'
  | 'multi_provider'
  | 'edited'
  | 'oauth'
  | 'apikey';

export interface CanvasEdge {
  id: string;
  sourceKey: string;
  targetKey: string;
  credentialId: string;
  channel: string;
  upstreamId: string;
  publicId: string;
  routeKind: ModelRouteKind;
  active: boolean;
  inactiveReason: ModelInactiveReason;
  isMultiProvider: boolean;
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
    model.matching_system_prompts.includes(key) ||
    model.matching_system_prompts.includes(rule.name)
  );
}

export function matchesModelsFilter(
  model: InventoryCatalogModel,
  filter: ModelsFilter,
  credentialsByModel?: Map<string, InventoryCredential[]>
): boolean {
  switch (filter) {
    case 'advertised':
      return model.backing_count > 0;
    case 'disabled':
      return model.excluded_count > 0 || model.status === 'unadvertised';
    case 'multi_provider':
      return model.status === 'multi_provider' || model.providers.length > 1;
    case 'edited':
      return model.edited_fields.length > 0;
    case 'oauth': {
      const creds = credentialsByModel?.get(model.id);
      return creds ? creds.some((cred) => cred.auth_kind === 'oauth') : true;
    }
    case 'apikey': {
      const creds = credentialsByModel?.get(model.id);
      return creds ? creds.some((cred) => cred.auth_kind !== 'oauth') : true;
    }
    default:
      return true;
  }
}

function buildCredentialsByModelMap(
  credentials: InventoryCredential[]
): Map<string, InventoryCredential[]> {
  const map = new Map<string, InventoryCredential[]>();
  for (const cred of credentials) {
    for (const model of cred.models) {
      const list = map.get(model.public_id);
      if (list) {
        if (!list.includes(cred)) list.push(cred);
      } else {
        map.set(model.public_id, [cred]);
      }
    }
  }
  return map;
}

export function filterCatalogModels(
  inventory: ModelsInventory,
  search: string,
  filter: ModelsFilter
): InventoryCatalogModel[] {
  const needle = search.trim().toLowerCase();
  const credsByModel =
    filter === 'oauth' || filter === 'apikey'
      ? buildCredentialsByModelMap(inventory.credentials)
      : undefined;

  return inventory.catalog_models.filter((model) => {
    if (!matchesModelsFilter(model, filter, credsByModel)) return false;
    if (!needle) return true;
    const text = [
      model.id,
      model.metadata_model_id,
      model.effective?.display_name,
      model.defaults?.display_name,
      ...model.providers,
      ...model.matching_system_prompts,
      ...model.edited_fields,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return text.includes(needle);
  });
}

export function filterCredentials(
  credentials: InventoryCredential[],
  search: string,
  filter: ModelsFilter,
  visibleCatalogIds?: Set<string>
): InventoryCredential[] {
  const needle = search.trim().toLowerCase();
  return credentials
    .filter((credential) => {
      if (filter === 'oauth' && credential.auth_kind !== 'oauth') return false;
      if (filter === 'apikey' && credential.auth_kind === 'oauth') return false;
      return true;
    })
    .map((credential) => {
      const credMatchesSearch =
        !needle ||
        [
          credential.name,
          credential.label,
          credential.display_name,
          credential.provider,
          credential.channel,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(needle);

      const filteredModels = credential.models.filter((model) => {
        if (filter === 'disabled' && model.active && !model.inactive_reason) return false;
        if (filter === 'advertised' && !model.active) return false;
        if (
          (filter === 'multi_provider' || filter === 'edited') &&
          visibleCatalogIds &&
          !visibleCatalogIds.has(model.public_id)
        ) {
          return false;
        }
        if (!needle || credMatchesSearch) return true;
        return [
          model.upstream_id,
          model.public_id,
          model.display_name,
          model.matched_rule,
          ...credential.custom_aliases.flatMap((alias) => [alias.name, alias.alias]),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase()
          .includes(needle);
      });

      return {
        ...credential,
        models: filteredModels,
      };
    })
    .filter((credential) => {
      if (credential.models.length > 0) return true;
      if (!needle && filter === 'all') return true;
      if (!needle && (filter === 'oauth' || filter === 'apikey')) return true;
      if (filter === 'disabled' && credential.disabled) return true;
      return false;
    });
}

export type ModelStatusVisualKind =
  | 'direct'
  | 'alias'
  | 'multi_provider'
  | 'cooldown'
  | 'excluded';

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

export function credentialRowKey(
  credentialId: string,
  upstreamId: string,
  publicId: string
): string {
  return `${credentialId}::${upstreamId}::${publicId}`;
}

export function buildCanvasEdges(
  credentials: InventoryCredential[],
  catalogModels: InventoryCatalogModel[]
): CanvasEdge[] {
  const catalogById = new Map<string, InventoryCatalogModel>();
  for (const model of catalogModels) {
    catalogById.set(model.id, model);
  }
  const edges: CanvasEdge[] = [];
  for (const credential of credentials) {
    for (const model of credential.models) {
      const target = catalogById.get(model.public_id);
      if (!target) continue;
      const sourceKey = credentialRowKey(credential.id, model.upstream_id, model.public_id);
      edges.push({
        id: `${sourceKey}->${target.id}`,
        sourceKey,
        targetKey: target.id,
        credentialId: credential.id,
        channel: credential.channel,
        upstreamId: model.upstream_id,
        publicId: model.public_id,
        routeKind: model.route_kind,
        active: model.active,
        inactiveReason: model.inactive_reason,
        isMultiProvider: target.status === 'multi_provider' || target.providers.length > 1,
      });
    }
  }
  return edges;
}

export function sparseOverrideDiff(
  draft: ModelOverride,
  defaults: Record<string, unknown> = {}
): ModelOverride {
  const result: ModelOverride = {};
  for (const [key, value] of Object.entries(draft)) {
    if (value === undefined || value === null) continue;
    if (typeof value === 'string' && value === '') continue;
    const defaultValue = defaults[key.replace(/-/g, '_')] ?? defaults[key];
    if (JSON.stringify(value) !== JSON.stringify(defaultValue)) {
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

export function credentialModelIsExcluded(model: InventoryCredentialModel): boolean {
  return !model.active || Boolean(model.inactive_reason);
}

export function exclusionPolicyLabel(policy: InventoryCredential['exclusion_policy']): string {
  switch (policy) {
    case 'custom_override':
      return 'Custom override';
    case 'provider_config':
      return 'Provider config';
    default:
      return 'Inherits channel';
  }
}

export function groupCredentialsByChannel(credentials: InventoryCredential[]) {
  return credentials.reduce<Record<string, InventoryCredential[]>>((groups, credential) => {
    (groups[credential.channel] ??= []).push(credential);
    return groups;
  }, {});
}
