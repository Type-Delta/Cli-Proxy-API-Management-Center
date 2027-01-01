import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n';
import { ModelsPage } from '@/features/models/ModelsPage';
import { ModelInspectorSheet } from '@/features/models/ModelInspectorSheet';
import {
  ALL_CHANNELS,
  applyPatterns,
  buildCanvasEdges,
  groupOpinions,
  normalizeModelsInventory,
  opinionLabel,
  optionDissenters,
  overrideScopes,
  promptMatchesModel,
  readField,
  readScope,
  replaceScope,
  resetOverrideField,
  selectInventory,
  scopeEdits,
  sparseOverrideDiff,
  STATUS_COLORS,
  summarizeNames,
  toggleModelsFilter,
  type ModelsFilter,
  type ModelStatusVisualKind,
} from '@/features/models/modelsWorkbenchModel';
import { isPathAllowedForScope } from '@/router/sessionAccess';
import type {
  InventoryCatalogModel,
  InventoryCredential,
  ModelInactiveReason,
  ModelsInventory,
} from '@/services/api/models';
import { MemoryRouter } from 'react-router-dom';

const inventory: ModelsInventory = {
  observed_at: '2026-12-31T00:00:00Z',
  catalogs: {
    catalog: { source: '', status: 'default' },
    codex_catalog: { source: 'bundled.json', status: 'custom' },
    codex_prompt: { source: '', status: 'default' },
    devin_catalog: { source: '', status: 'disabled' },
  },
  channel_defaults: {
    codex: { excluded_models: [], model_aliases: [], settings: [] },
  },
  credentials: [
    {
      id: 'cred-1',
      auth_index: 'idx-1',
      name: 'ops.json',
      display_name: 'Ops Codex',
      provider: 'codex',
      channel: 'codex',
      auth_kind: 'oauth',
      disabled: false,
      exclusion_policy: 'inherits_channel',
      excluded_rules: [],
      custom_aliases: [],
      models: [
        {
          upstream_id: 'gpt-upstream',
          public_id: 'gpt-public',
          route_kind: 'direct',
          active: true,
          inactive_reason: '',
          force_mapping: false,
        },
        {
          upstream_id: 'gpt-blocked',
          public_id: 'gpt-blocked',
          route_kind: 'direct',
          active: false,
          inactive_reason: 'channel_excluded',
          matched_rule: 'gpt-blocked',
          force_mapping: false,
        },
      ],
    },
    {
      id: 'cred-2',
      auth_index: 'idx-2',
      name: 'api-key-claude',
      provider: 'claude',
      channel: 'claude',
      auth_kind: 'apikey',
      disabled: false,
      exclusion_policy: 'provider_config',
      excluded_rules: [],
      custom_aliases: [],
      models: [
        {
          upstream_id: 'gpt-public',
          public_id: 'gpt-public',
          route_kind: 'direct',
          active: true,
          inactive_reason: '',
          force_mapping: false,
        },
      ],
    },
  ],
  catalog_models: [
    {
      id: 'gpt-public',
      status: 'multi_provider',
      backing_count: 2,
      total_count: 2,
      excluded_count: 0,
      providers: ['claude', 'codex'],
      defaults: {
        display_name: 'GPT Public',
        max_context_length: 2048,
        web_search: true,
        codex_instructions: 'Default Codex base prompt',
        codex_instructions_source: 'official',
      },
      override: null,
      edited_fields: [],
      matching_system_prompts: ['sp-1'],
      matching_payload_rules: ['default[0]'],
      matching_routing_rules: ['route-1'],
    },
    {
      id: 'gpt-blocked',
      status: 'unadvertised',
      backing_count: 0,
      total_count: 1,
      excluded_count: 1,
      providers: ['codex'],
      override: null,
      edited_fields: [],
      matching_system_prompts: [],
      matching_payload_rules: [],
      matching_routing_rules: [],
    },
  ],
  system_prompts: [
    {
      id: 'sp-1',
      name: 'Policy Prompt',
      enabled: true,
      mode: 'prepend',
      models: [{ name: 'gpt-*' }],
      content: 'Always verify.',
    },
  ],
};

describe('models workbench logic', () => {
  test('normalizes malformed inventory into safe empty collections', () => {
    const normalized = normalizeModelsInventory({
      catalogs: { catalog: { source: 'x', status: 'custom' } },
    });
    expect(normalized.catalogs.catalog.source).toBe('x');
    expect(normalized.credentials).toEqual([]);
    expect(normalized.catalog_models).toEqual([]);
  });

  const ids = (search: string, ...filters: ModelsFilter[]) =>
    selectInventory(inventory, search, filters).models.map((model) => model.id);

  test('filters can be combined and narrow each other down', () => {
    expect(ids('')).toEqual(['gpt-public', 'gpt-blocked']);
    expect(ids('', 'advertised')).toEqual(['gpt-public']);
    expect(ids('', 'disabled')).toEqual(['gpt-blocked']);
    expect(ids('', 'advertised', 'multi_provider')).toEqual(['gpt-public']);
    expect(ids('', 'advertised', 'disabled')).toEqual([]);
    // Either kind of credential is every credential.
    expect(ids('', 'apikey')).toEqual(['gpt-public']);
    expect(ids('', 'oauth', 'apikey')).toEqual(ids(''));
    expect(toggleModelsFilter(toggleModelsFilter([], 'edited'), 'oauth')).toEqual([
      'edited',
      'oauth',
    ]);
    expect(toggleModelsFilter(['edited', 'oauth'], 'edited')).toEqual(['oauth']);
  });

  test('search finds models by upstream name and through a credential', () => {
    expect(ids('gpt-upstream')).toEqual(['gpt-public']);
    const { models, groups } = selectInventory(inventory, 'ops codex', []);
    expect(models).toHaveLength(2);
    expect(groups.map((group) => group.channel)).toEqual(['codex']);
  });

  const credential = (
    id: string,
    models: Array<Partial<InventoryCredential['models'][number]>>,
    change: Partial<InventoryCredential> = {}
  ): InventoryCredential => ({
    ...inventory.credentials[0],
    id,
    name: `${id}.json`,
    display_name: id,
    models: models.map((model) => ({
      upstream_id: 'm',
      public_id: 'm',
      route_kind: 'direct',
      active: true,
      inactive_reason: '',
      force_mapping: false,
      ...model,
    })),
    ...change,
  });
  const catalogOf = (...names: string[]): InventoryCatalogModel[] =>
    names.map((id) => ({ ...inventory.catalog_models[0], id }));
  const groupsOf = (credentials: InventoryCredential[], ...names: string[]) =>
    selectInventory({ ...inventory, credentials, catalog_models: catalogOf(...names) }, '', [])
      .groups;

  test('merges the credentials of a channel into one row per model', () => {
    const [group] = groupsOf(
      [
        credential('a', [{}, { public_id: 'same', upstream_id: 'same' }]),
        credential('b', [
          { active: false, inactive_reason: 'credential_excluded', matched_rule: 'm*' },
          { public_id: 'same', upstream_id: 'same' },
        ]),
        credential('c', [{}, { public_id: 'same', upstream_id: 'same' }]),
        credential('off', [], { disabled: true }),
        // Not registered yet, so it cannot disagree with anyone.
        credential('new', []),
      ],
      'm',
      'same'
    );
    expect(group.routes.map((route) => [route.publicId, route.kind])).toEqual([
      ['m', 'mixed'],
      ['same', 'direct'],
    ]);
    expect(group.disabled.map((item) => item.id)).toEqual(['off']);
    expect(
      groupOpinions(group.routes[0].opinions).map(({ opinion, names }) => [opinion.kind, names])
    ).toEqual([
      ['direct', ['a', 'c']],
      ['excluded', ['b']],
    ]);
  });

  test('a credential that does not offer the model is a different opinion', () => {
    const [group] = groupsOf(
      [credential('a', [{}]), credential('b', [{ public_id: 'x', upstream_id: 'x' }])],
      'm',
      'x'
    );
    expect(group.routes[0].kind).toBe('mixed');
    expect(group.routes[0].opinions[1]).toMatchObject({ kind: 'missing', model: null });
  });

  test('a line has the color of its own route, whatever else serves the model', () => {
    const groups = groupsOf(
      [
        credential('cecilia', [{ quota_exceeded: true }]),
        credential('layla', [{}]),
        credential('airi', [{ upstream_id: 'm-1214', route_kind: 'alias' }], {
          channel: 'opendesign',
        }),
      ],
      'm'
    );
    const lines = (...expanded: string[]) =>
      buildCanvasEdges(groups, new Set(expanded)).map((edge) => [edge.credentialIds, edge.kind]);
    expect(lines()).toEqual([
      [['cecilia', 'layla'], 'mixed'],
      [['airi'], 'alias'],
    ]);
    expect(lines('codex')).toEqual([
      [['cecilia'], 'cooldown'],
      [['layla'], 'direct'],
      [['airi'], 'alias'],
    ]);
  });

  const reported: InventoryCatalogModel = {
    ...inventory.catalog_models[0],
    defaults: { max_context_length: 1_048_576, thinking: { levels: ['low', 'high'] } },
    metadata_sources: [
      {
        channel: 'opencode',
        upstream_id: 'm',
        credential_ids: ['a'],
        metadata: { max_context_length: 1_048_576, thinking: { levels: ['HIGH', 'low'] } },
      },
      {
        channel: 'opendesign',
        upstream_id: 'm-1214',
        credential_ids: ['b', 'c'],
        metadata: { max_context_length: 1_048_000, input_modalities: ['text', 'image'] },
      },
    ],
  };

  test('reads what sources report and where they disagree', () => {
    expect(readField(reported, 'max_context_length')).toMatchObject({
      value: 1_048_576,
      conflict: true,
      borrowed: false,
    });
    // The catalog says nothing, so the one source that does fills the gap.
    expect(readField(reported, 'input_modalities')).toMatchObject({
      value: ['text', 'image'],
      conflict: false,
      borrowed: true,
    });
    // The same levels in another order and case are the same answer.
    expect(readField(reported, 'thinking')).toMatchObject({ conflict: false, borrowed: false });
    expect(readField({ ...reported, metadata_sources: undefined }, 'description')).toMatchObject({
      value: undefined,
      conflict: false,
      borrowed: false,
    });
    const { reports } = readField(reported, 'input_modalities');
    expect(optionDissenters(reports, ['text'], 'image').map((item) => item.channel)).toEqual([
      'opendesign',
    ]);
    expect(optionDissenters(reports, ['text'], 'text')).toEqual([]);
  });

  test('reads, edits and replaces the override of a single channel', () => {
    const sources = reported.metadata_sources!.map((source) => ({
      ...source,
      inherited: { ...source.metadata, max_completion_tokens: 500 },
    }));
    const model: InventoryCatalogModel = {
      ...reported,
      metadata_sources: [...sources, { ...sources[1], metadata: { max_context_length: 7 } }],
      override: { 'max-completion-tokens': 500, channels: { gone: { 'web-search': true } } },
    };
    // A channel that serves the model no more keeps its edits, so it has to stay reachable.
    expect(overrideScopes(model)).toEqual(['gone', 'opencode', 'opendesign']);
    expect(overrideScopes({ ...reported, override: null })).toEqual([]);
    const single = { ...model, metadata_sources: sources.slice(0, 1) };
    expect(overrideScopes({ ...single, override: null })).toEqual([]);
    expect(overrideScopes(single)).toEqual(['gone', 'opencode']);

    expect(readField(model, 'max_completion_tokens', 'opencode')).toMatchObject({
      value: 500,
      conflict: false,
    });
    // Credentials of one channel can disagree as well.
    expect(readField(model, 'max_context_length', 'opencode').conflict).toBe(false);
    expect(readField(model, 'max_context_length', 'opendesign').conflict).toBe(true);

    const draft = { 'max-completion-tokens': 500, 'max-context-length': 9 };
    const edits = scopeEdits(model, 'opencode', draft);
    expect(edits).toEqual({ 'max-context-length': 9 });
    const stored = replaceScope(model.override, 'opencode', edits);
    expect(stored).toEqual({
      'max-completion-tokens': 500,
      channels: { gone: { 'web-search': true }, opencode: { 'max-context-length': 9 } },
    });
    expect(readScope(stored, 'opencode')).toEqual(edits);
    expect(readScope(stored, ALL_CHANNELS)).toEqual({ 'max-completion-tokens': 500 });
    expect(replaceScope(stored, ALL_CHANNELS, {})).toEqual({ channels: stored!.channels });
    expect(replaceScope({ channels: { gone: draft } }, 'gone', {})).toBeNull();
  });

  test('matches system prompt rules by id or name', () => {
    expect(promptMatchesModel(inventory.system_prompts[0], inventory.catalog_models[0])).toBe(true);
    expect(promptMatchesModel(inventory.system_prompts[0], inventory.catalog_models[1])).toBe(
      false
    );
  });

  test('saves sparse overrides preserving false/zero and resets one field', () => {
    expect(
      sparseOverrideDiff(
        { 'display-name': 'GPT', 'max-context-length': 0, 'web-search': false },
        { display_name: 'GPT', max_context_length: 2048, web_search: true }
      )
    ).toEqual({ 'max-context-length': 0, 'web-search': false });
    expect(resetOverrideField({ description: 'x', 'web-search': true }, 'description')).toEqual({
      'web-search': true,
    });
  });

  test('an override that repeats the default survives where it settles a disagreement', () => {
    const draft = { 'max-context-length': 2048, 'web-search': true };
    const defaults = { max_context_length: 2048, web_search: true };
    expect(sparseOverrideDiff(draft, defaults)).toEqual({});
    expect(sparseOverrideDiff(draft, defaults, (field) => field === 'web-search')).toEqual({
      'web-search': true,
    });
  });

  test('editing the models of a prompt rule keeps the rest of their selectors', () => {
    const rule = {
      name: 'r',
      mode: 'prepend' as const,
      content: '',
      models: [{ name: 'gpt-*', protocol: 'openai', headers: { a: 'b' } }, { name: 'old' }],
    };
    expect(applyPatterns(rule, ['GPT-*', 'new'], 'openai')).toEqual([
      { name: 'GPT-*', protocol: 'openai', headers: { a: 'b' } },
      { name: 'new', protocol: 'openai' },
    ]);
    expect(applyPatterns(rule, ['gpt-*'], '')).toEqual([{ name: 'gpt-*', headers: { a: 'b' } }]);
  });

  test('allows read-only sessions to browse models', () => {
    expect(isPathAllowedForScope('/models', 'read-only')).toBe(true);
  });

  const render = (element: ReturnType<typeof createElement>) =>
    renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n: i18n.cloneInstance({ lng: 'en' }) },
        createElement(MemoryRouter, null, element)
      )
    );
  const inspect = (
    model: InventoryCatalogModel,
    initialTab: 'routes' | 'metadata',
    change: Partial<ModelsInventory> = {}
  ) =>
    render(
      createElement(ModelInspectorSheet, {
        model,
        initialTab,
        inventory: { ...inventory, ...change },
        readOnly: false,
        onClose: () => undefined,
        onSaveOverride: async () => true,
        onSavePrompts: async () => true,
        onToggleCredentialExclusion: async () => undefined,
        onResetCredentialExclusions: async () => undefined,
        onToggleChannelExclusion: async () => undefined,
        onAddAlias: () => undefined,
        onRemoveAlias: async () => undefined,
        onOpenCredential: () => undefined,
      })
    );

  test('renders the page', () => {
    expect(render(createElement(ModelsPage))).toContain('Credentials by channel');
  });

  test('the inspector shows defaults as editable text, the whole prompt included', () => {
    const prompt = `Start\n${'line\n'.repeat(200)}end of prompt`;
    const markup = inspect(
      {
        ...reported,
        defaults: { ...reported.defaults, codex_instructions: prompt },
      },
      'metadata'
    );
    expect(markup).toContain('value="1048576"');
    expect(markup).toContain('end of prompt</textarea>');
    expect(markup).toContain('Sources report different values');
    expect(markup).toMatch(/aria-pressed="true"[^>]*>image</);
  });

  test('every status and reason has a text', () => {
    const t = i18n.cloneInstance({ lng: 'en' }).t;
    const model = { ...inventory.credentials[0].models[0], matched_rule: 'm*' };
    const label = (kind: ModelStatusVisualKind, reason: ModelInactiveReason = '') =>
      opinionLabel(t, {
        credential: inventory.credentials[0],
        model: { ...model, inactive_reason: reason },
        kind,
      });
    const labels = [
      ...(Object.keys(STATUS_COLORS) as ModelStatusVisualKind[]).map((kind) => label(kind)),
      ...(
        [
          'channel_excluded',
          'credential_excluded',
          'replaced_by_alias',
          'credential_disabled',
          'filtered',
        ] as const
      ).map((reason) => label('excluded', reason)),
      summarizeNames(t, ['a', 'b', 'c', 'd'], 2),
    ];
    expect(labels.filter((text) => text.startsWith('models.'))).toEqual([]);
    expect(labels).toContain('Excluded by channel rule m*');
    expect(labels.at(-1)).toBe('a, b, and 2 more');
  });

  test('the inspector names the rule that excludes a model', () => {
    const blocked = {
      credentials: inventory.credentials.map((item) => ({
        ...item,
        exclusion_policy: 'custom_override' as const,
        excluded_rules: ['gpt-b*'],
        models: item.models.map((row) =>
          row.active
            ? row
            : { ...row, inactive_reason: 'credential_excluded' as const, matched_rule: 'gpt-b*' }
        ),
      })),
    };
    expect(inspect(inventory.catalog_models[1], 'routes', blocked)).toContain(
      'Remove rule &quot;gpt-b*&quot;'
    );
  });
});
