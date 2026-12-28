import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { I18nextProvider } from 'react-i18next';
import { createInstance } from 'i18next';
import en from '@/i18n/locales/en.json';
import { resolveFlowView } from '@/features/oauth/flowView';
import {
  OpenDesignWorkspaceFooter,
  OpenDesignWorkspacePicker,
} from '@/features/oauth/components/OpenDesignWorkspacePicker';
import type { OpenDesignWorkspaceOption } from '@/services/api/oauth';

function makeI18n() {
  const i18n = createInstance();
  void i18n.init({
    lng: 'en',
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
  return i18n;
}

const sampleWorkspaces: OpenDesignWorkspaceOption[] = [
  {
    workspace_id: 'ws-opera',
    workspace_name: 'Opendesign Go - AUM : Opera',
    workspace_type: 'personal',
    is_default: true,
    eligible: true,
    funding: 'coding_plan',
    funding_check: 'available',
    tier: 'go',
    balance_usd: '-0.0024',
    already_added: true,
    windows: [
      {
        id: 'opendesign-five-hour',
        used_credits: 5704,
        limit_credits: 50000,
        remaining_percent: 88.6,
      },
      {
        id: 'opendesign-weekly',
        used_credits: 112681,
        limit_credits: 150000,
        remaining_percent: 24.9,
      },
    ],
  },
  {
    workspace_id: 'ws-payg',
    workspace_name: 'PayG Studio',
    workspace_type: 'team',
    eligible: true,
    funding: 'gateway',
    funding_check: 'available',
    balance_usd: '12.5000',
  },
];

describe('OpenDesign workspace selection popup', () => {
  test('resolveFlowView maps selecting status to select_workspace view', () => {
    expect(resolveFlowView({ status: 'selecting' })).toBe('select_workspace');
  });

  test('renders workspaces with plans, credits, wallet balances, and checked checkboxes', () => {
    const i18n = makeI18n();
    const html = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(OpenDesignWorkspacePicker, {
          email: 'owner@example.com',
          name: 'Owner',
          workspaces: sampleWorkspaces,
          selectedIds: ['ws-opera', 'ws-payg'],
          onToggle: () => {},
          onSelectAll: () => {},
        })
      )
    );
    expect(html).toContain('Opendesign Go - AUM : Opera');
    expect(html).toContain('PayG Studio');
    expect(html).toContain('Pay-as-you-go');
    expect(html).toContain('Already added');
    expect(html).toContain('89%');
    expect(html).toContain('25%');
    expect(html).toContain('44,296 / 50,000');
    expect(html).toContain('$0.00');
    expect(html).toContain('$12.50');
    expect(html).toContain('ws-opera');
    expect(html).toContain('ws-payg');
    expect(html.match(/checked=""/g)?.length).toBe(2);
  });

  test('marks deselected already-added workspaces with Will remove badge', () => {
    const i18n = makeI18n();
    const html = renderToStaticMarkup(
      createElement(
        I18nextProvider,
        { i18n },
        createElement(OpenDesignWorkspacePicker, {
          email: 'owner@example.com',
          workspaces: sampleWorkspaces,
          selectedIds: ['ws-payg'],
          onToggle: () => {},
          onSelectAll: () => {},
        })
      )
    );
    expect(html).toContain('Will remove');
    expect(html).toContain('data-removing="true"');
  });

  test('footer reflects add, update, remove, and mixed actions', () => {
    const i18n = makeI18n();
    const renderFooter = (selectedIds: string[], workspaces = sampleWorkspaces) =>
      renderToStaticMarkup(
        createElement(
          I18nextProvider,
          { i18n },
          createElement(OpenDesignWorkspaceFooter, {
            workspaces,
            selectedIds,
            onCancel: () => {},
            onConfirm: () => {},
          })
        )
      );

    expect(renderFooter(['ws-opera', 'ws-payg'])).toContain('Save 2 workspaces');
    expect(renderFooter(['ws-payg'], [sampleWorkspaces[1]])).toContain('Add 1 workspace');
    expect(renderFooter(['ws-opera'])).toContain('Update 1 workspace');
    expect(renderFooter(['ws-payg'])).toContain('Save 1, remove 1');
    const removeOnly = renderFooter([]);
    expect(removeOnly).toContain('Remove 1 workspace');
    expect(removeOnly).toContain('data-destructive="true"');
    expect(removeOnly).not.toContain('disabled=""');

    // When no workspaces are already added and none are selected, confirm is disabled.
    const disabledHtml = renderFooter([], [sampleWorkspaces[1]]);
    expect(disabledHtml).toContain('disabled=""');
  });
});
