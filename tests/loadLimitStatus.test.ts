import { beforeAll, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '@/i18n';
import {
  LoadLimitStatus,
  LoadLimitStatusFromFile,
} from '@/features/authFiles/components/LoadLimitStatus';
import type { LoadLimitStatus as LoadLimitStatusData } from '@/features/quota/loadLimit';

const status = (overrides: Partial<LoadLimitStatusData> = {}): LoadLimitStatusData => ({
  config: { maxConcurrent: 10 },
  inFlight: 7,
  selfInFlight: 3,
  effectiveLimit: 10,
  source: 'default',
  pool: 'workspace-a',
  rpmUsed: null,
  selfRpmUsed: null,
  rpmEffectiveLimit: null,
  rpmSource: '',
  rpmPool: '',
  ...overrides,
});

beforeAll(async () => {
  await i18n.changeLanguage('en');
});

describe('LoadLimitStatus', () => {
  test('renders effective pool usage, automatic tier, and peer count', () => {
    const markup = renderToStaticMarkup(
      createElement(LoadLimitStatus, {
        file: { type: 'opendesign', provider: 'opendesign', tier: 'plus' },
        status: status(),
        poolMemberCount: 3,
      })
    );

    expect(markup).toContain('7 / 10 in use');
    expect(markup).toContain('Auto · Go Plus');
    expect(markup).toContain('shared with 2 other credentials');
    expect(markup).toContain('This concurrency budget is shared with 2 other credentials');
    expect(markup).toContain('This credential: 3 in use');
  });

  test('uses the singular form for one pool peer', () => {
    const markup = renderToStaticMarkup(
      createElement(LoadLimitStatus, {
        file: { type: 'opendesign', provider: 'opendesign', tier: 'go' },
        status: status(),
        poolMemberCount: 2,
      })
    );

    expect(markup).toContain('shared with 1 other credential<');
    expect(markup).toContain('shared with 1 other credential in the workspace');
  });

  test('renders unlimited live usage without pooled or automatic badges', () => {
    const markup = renderToStaticMarkup(
      createElement(LoadLimitStatus, {
        file: { type: 'claude' },
        status: status({
          inFlight: 4,
          selfInFlight: 4,
          effectiveLimit: null,
          source: 'explicit',
          pool: '',
        }),
        poolMemberCount: 1,
      })
    );

    expect(markup).toContain('4 in use · unlimited');
    expect(markup).not.toContain('Auto ·');
    expect(markup).not.toContain('shared with');
  });

  test('list view does not count the credential itself as a pool peer', () => {
    const only = {
      name: 'only.json',
      type: 'opendesign',
      tier: 'go',
      load_pool: 'opendesign:ws-1',
      load_in_flight: 0,
      load_limit_effective: 10,
      load_limit_source: 'default',
    };
    const single = renderToStaticMarkup(
      createElement(LoadLimitStatusFromFile, { file: only, files: [only] })
    );
    expect(single).toContain('0 / 10 in use');
    expect(single).not.toContain('shared with');

    const peer = { ...only, name: 'peer.json' };
    const pair = renderToStaticMarkup(
      createElement(LoadLimitStatusFromFile, { file: only, files: [only, peer] })
    );
    expect(pair).toContain('shared with 1 other credential<');
  });

  test('renders account-shared RPM usage for OpenDesign Go workspaces', () => {
    const ws1 = {
      name: 'ws1.json',
      type: 'opendesign',
      tier: 'go',
      load_pool: 'opendesign:ws-1',
      load_in_flight: 0,
      load_limit_effective: 10,
      load_limit_source: 'default',
      load_rpm_pool: 'opendesign:account:user-1',
      load_rpm_used: 1,
      load_rpm_used_self: 0,
      load_rpm_limit_effective: 1,
      load_rpm_limit_source: 'default',
    };
    const ws2 = { ...ws1, name: 'ws2.json', load_pool: 'opendesign:ws-2' };
    const markup = renderToStaticMarkup(
      createElement(LoadLimitStatusFromFile, { file: ws1, files: [ws1, ws2] })
    );

    expect(markup).toContain('0 / 10 in use');
    expect(markup).toContain('1 / 1 RPM');
    expect(markup).toContain('RPM shared with 1 other credential');
    expect(markup).toContain('This credential: 0 RPM');
  });
});
