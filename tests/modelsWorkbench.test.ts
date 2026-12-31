import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import i18n from '@/i18n';
import { ModelsPage } from '@/features/models/ModelsPage';
import { ModelInspectorSheet } from '@/features/models/ModelInspectorSheet';
import {
  buildCanvasEdges,
  exclusionPolicyLabel,
  filterCatalogModels,
  filterCredentials,
  normalizeModelsInventory,
  promptMatchesModel,
  resetOverrideField,
  sparseOverrideDiff,
} from '@/features/models/modelsWorkbenchModel';
import { isPathAllowedForScope } from '@/router/sessionAccess';
import type { ModelsInventory } from '@/services/api/models';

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

  test('filters catalog and credential search results across all filter chips', () => {
    expect(filterCatalogModels(inventory, 'codex', 'all')).toHaveLength(2);
    expect(filterCatalogModels(inventory, '', 'advertised')).toHaveLength(1);
    expect(filterCatalogModels(inventory, '', 'multi_provider')).toHaveLength(1);
    expect(filterCatalogModels(inventory, '', 'disabled')).toHaveLength(1);
    expect(filterCatalogModels(inventory, '', 'apikey')).toHaveLength(1);
    expect(filterCredentials(inventory.credentials, 'gpt-upstream', 'oauth')).toHaveLength(1);
    expect(filterCredentials(inventory.credentials, 'gpt-upstream', 'apikey')).toHaveLength(0);
  });

  test('builds canvas edges linking credential rows to catalog models', () => {
    const edges = buildCanvasEdges(inventory.credentials, inventory.catalog_models);
    expect(edges).toHaveLength(3);
    expect(edges.filter((edge) => edge.publicId === 'gpt-public')).toHaveLength(2);
    expect(edges.find((edge) => edge.publicId === 'gpt-blocked')?.active).toBe(false);
  });

  test('matches system prompt rules by id or name', () => {
    expect(promptMatchesModel(inventory.system_prompts[0], inventory.catalog_models[0])).toBe(true);
    expect(promptMatchesModel(inventory.system_prompts[0], inventory.catalog_models[1])).toBe(false);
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

  test('explains exclusion policy labels', () => {
    expect(exclusionPolicyLabel('inherits_channel')).toBe('Inherits channel');
    expect(exclusionPolicyLabel('custom_override')).toBe('Custom override');
    expect(exclusionPolicyLabel('provider_config')).toBe('Provider config');
  });

  test('allows read-only sessions to browse models', () => {
    expect(isPathAllowedForScope('/models', 'read-only')).toBe(true);
  });

  test('renders the page and inspector with SSR', () => {
    const translations = i18n.cloneInstance({ lng: 'en' });
    const page = renderToStaticMarkup(
      createElement(I18nextProvider, { i18n: translations }, createElement(ModelsPage))
    );
    expect(page).toContain('Models management');

    const inspector = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n: translations },
        createElement(ModelInspectorSheet, {
          model: inventory.catalog_models[0],
          initialTab: 'routes',
          openNewPrompt: false,
          inventory,
          readOnly: true,
          onClose: () => undefined,
          onSaveOverride: async () => undefined,
          onSavePrompts: async () => undefined,
          onToggleCredentialExclusion: async () => undefined,
          onResetCredentialExclusions: async () => undefined,
          onToggleChannelExclusion: async () => undefined,
          onSaveChannelAlias: async () => undefined,
          onSaveCredentialAlias: async () => undefined,
        })
      )
    );
    expect(inspector).toContain('Routes &amp; Exclusions');
    expect(inspector).toContain('gpt-public');

    const metadataInspector = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n: translations },
        createElement(ModelInspectorSheet, {
          model: inventory.catalog_models[0],
          initialTab: 'metadata',
          openNewPrompt: false,
          inventory,
          readOnly: false,
          onClose: () => undefined,
          onSaveOverride: async () => undefined,
          onSavePrompts: async () => undefined,
          onToggleCredentialExclusion: async () => undefined,
          onResetCredentialExclusions: async () => undefined,
          onToggleChannelExclusion: async () => undefined,
          onSaveChannelAlias: async () => undefined,
          onSaveCredentialAlias: async () => undefined,
        })
      )
    );
    expect(metadataInspector).toContain('base_instructions');
    expect(metadataInspector).toContain('Thinking / Reasoning capabilities');

    const wildcardInspector = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n: translations },
        createElement(ModelInspectorSheet, {
          model: inventory.catalog_models[1],
          initialTab: 'routes',
          openNewPrompt: false,
          inventory: {
            ...inventory,
            credentials: inventory.credentials.map((cred) =>
              cred.id === 'cred-1'
                ? {
                    ...cred,
                    exclusion_policy: 'custom_override',
                    excluded_rules: ['gpt-*'],
                    models: cred.models.map((row) =>
                      row.public_id === 'gpt-blocked'
                        ? {
                            ...row,
                            inactive_reason: 'credential_excluded',
                            matched_rule: 'gpt-*',
                          }
                        : row
                    ),
                  }
                : cred
            ),
          },
          readOnly: false,
          onClose: () => undefined,
          onSaveOverride: async () => undefined,
          onSavePrompts: async () => undefined,
          onToggleCredentialExclusion: async () => undefined,
          onResetCredentialExclusions: async () => undefined,
          onToggleChannelExclusion: async () => undefined,
          onSaveChannelAlias: async () => undefined,
          onSaveCredentialAlias: async () => undefined,
        })
      )
    );
    expect(wildcardInspector).toContain('Remove rule &quot;gpt-*&quot;');
  });
});
