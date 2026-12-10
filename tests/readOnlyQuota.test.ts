import { afterAll, beforeAll, afterEach, expect, spyOn, test } from 'bun:test';
import i18n from '@/i18n';
import { ANTIGRAVITY_CONFIG } from '@/features/quota/providers/antigravity/data';
import { COPILOT_CONFIG } from '@/features/quota/providers/copilot/data';
import { GOOGLE_ULTRA_CONFIG } from '@/features/quota/providers/googleUltra/data';
import { fetchPluginQuota } from '@/features/quota/providers/plugin/data';
import { apiCallApi, authFilesApi, antigravitySubscriptionApi } from '@/services/api';
import { pluginsApi } from '@/services/api/plugins';
import { apiClient } from '@/services/api/client';
import { useAuthStore } from '@/stores/useAuthStore';
import { useConfigStore } from '@/stores/useConfigStore';

const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
beforeAll(() => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  });
});
afterAll(() => {
  if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
  else Reflect.deleteProperty(globalThis, 'localStorage');
});

afterEach(() => useAuthStore.setState({ scope: null }));

test('read-only Antigravity uses sanitized project metadata and never downloads', async () => {
  useAuthStore.setState({ scope: 'read-only' });
  const download = spyOn(authFilesApi, 'downloadText');
  const request = spyOn(apiCallApi, 'request').mockResolvedValue({
    statusCode: 200,
    header: {},
    bodyText: '',
    body: { groups: [] },
  });
  const subscription = spyOn(antigravitySubscriptionApi, 'get').mockResolvedValue(null);
  try {
    await ANTIGRAVITY_CONFIG.fetchQuota(
      { name: 'ag.json', authIndex: '1', project_id: 'project' },
      i18n.t
    );
    expect(request.mock.calls[0][0].data).toBe('{"project":"project"}');
    await expect(
      ANTIGRAVITY_CONFIG.fetchQuota({ name: 'missing.json', authIndex: '2' }, i18n.t)
    ).rejects.toThrow(i18n.t('antigravity_quota.missing_project_id'));
    expect(download).not.toHaveBeenCalled();
  } finally {
    download.mockRestore();
    request.mockRestore();
    subscription.mockRestore();
  }
});

test('read-only plugin quota uses server selection without privileged plugin discovery', async () => {
  useAuthStore.setState({ scope: 'read-only' });
  const list = spyOn(pluginsApi, 'list');
  const post = spyOn(apiClient, 'post').mockResolvedValue({ groups: [] });
  try {
    await fetchPluginQuota(
      { name: 'plugin.json', authIndex: '1', quota_plugin_id: 'quota-plugin' },
      i18n.t
    );
    expect(post).toHaveBeenCalledWith('/plugins/quota-plugin/quota', { auth_index: '1' });
    await expect(
      fetchPluginQuota({ name: 'missing.json', authIndex: '2', quotaProvider: 'custom' }, i18n.t)
    ).rejects.toThrow(i18n.t('plugin_quota.plugin_not_found', { provider: 'custom' }));
    expect(list).not.toHaveBeenCalled();
    expect(post).toHaveBeenCalledTimes(1);
  } finally {
    list.mockRestore();
    post.mockRestore();
  }
});

test('read-only native Copilot quota never downloads the credential or its GitHub token', async () => {
  useAuthStore.setState({ scope: 'read-only' });
  const download = spyOn(authFilesApi, 'downloadText');
  const request = spyOn(apiClient, 'post');
  const file = { name: 'copilot-test.json', authIndex: 'test-index', type: 'copilot' };
  await expect(COPILOT_CONFIG.fetchQuota(file, i18n.t)).rejects.toThrow(
    i18n.t('copilot_quota.read_only_unavailable')
  );
  expect(download).not.toHaveBeenCalled();
  expect(request).not.toHaveBeenCalled();
  download.mockRestore();
  request.mockRestore();
});

test('read-only Google Ultra quota stops before privileged config and model requests', async () => {
  useAuthStore.setState({ scope: 'read-only' });
  const fetchConfig = spyOn(useConfigStore.getState(), 'fetchConfig').mockResolvedValue({
    googleUltraClientVersion: 'fixture',
  } as never);
  const definitions = spyOn(authFilesApi, 'getModelDefinitions').mockResolvedValue([]);
  const request = spyOn(apiCallApi, 'request');
  try {
    await expect(
      GOOGLE_ULTRA_CONFIG.fetchQuota(
        { name: 'google-ultra.json', authIndex: 'test-index', type: 'google-ultra' },
        i18n.t
      )
    ).rejects.toThrow(i18n.t('google_ultra_quota.read_only_unavailable'));
    expect(fetchConfig).not.toHaveBeenCalled();
    expect(definitions).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  } finally {
    fetchConfig.mockRestore();
    definitions.mockRestore();
    request.mockRestore();
  }
});

test('every locale defines the Google Ultra read-only limitation', () => {
  for (const lng of ['en', 'zh-CN', 'zh-TW', 'ru', 'vi', 'ko', 'tr']) {
    expect(
      i18n.exists('google_ultra_quota.read_only_unavailable', {
        lng,
        fallbackLng: false,
      })
    ).toBe(true);
  }
});
