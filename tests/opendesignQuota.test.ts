import { afterEach, describe, expect, test } from 'bun:test';
import type { TFunction } from 'i18next';
import {
  OPENDESIGN_CONFIG,
  buildOpenDesignQuotaWindows,
  extractOpenDesignTier,
  isOpendesignAuthFile,
  parseBalanceUsd,
  parseCreditCount,
  parseOpenDesignQuotaPayload,
} from '@/features/quota/providers/opendesign/data';
import type { AuthFileItem } from '@/types';
import { apiCallApi, type ApiCallRequest, type ApiCallResult } from '@/services/api';

const originalApiCallRequest = apiCallApi.request;

afterEach(() => {
  apiCallApi.request = originalApiCallRequest;
});

const WORKSPACE = 'workspace-123';
const PAYLOAD = {
  workspaceId: WORKSPACE,
  balanceUsd: '1.2000',
  codingPlan: {
    eligible: true,
    tier: 'plus',
    windows: [
      {
        durationSeconds: 604800,
        usedCredits: '300000',
        limitCredits: '1500000',
        remainingCredits: '1200000',
        resetsAt: '2026-12-16T16:57:14.000Z',
      },
      {
        durationSeconds: 42,
        usedCredits: '1',
        limitCredits: '10',
        remainingCredits: '9',
        resetsAt: '2026-12-10T08:00:00.000Z',
      },
      {
        durationSeconds: 18000,
        usedCredits: '2292',
        limitCredits: '50000',
        remainingCredits: '47708',
        resetsAt: '2026-12-10T07:57:14.000Z',
      },
    ],
  },
};

describe('OpenDesign quota parser', () => {
  test('maps windows by duration and derives remaining percentages from used/limit', () => {
    const windows = buildOpenDesignQuotaWindows(PAYLOAD);

    expect(windows.map((window) => [window.id, window.usedPercent])).toEqual([
      ['opendesign-five-hour', 4.584],
      ['opendesign-weekly', 20],
    ]);
    expect(windows.map((window) => [window.periodHours, window.remaining])).toEqual([
      [5, 47708],
      [168, 1200000],
    ]);
    expect(windows.every((window) => window.disabled !== true)).toBeTrue();
  });

  test('disables every shared-pool window when one is exhausted', () => {
    const windows = buildOpenDesignQuotaWindows({
      workspaceId: WORKSPACE,
      codingPlan: {
        eligible: true,
        tier: 'go',
        windows: [
          { durationSeconds: 18000, usedCredits: '50000', limitCredits: '50000' },
          { durationSeconds: 604800, usedCredits: '1', limitCredits: '1500000' },
        ],
      },
    });

    expect(windows.map((window) => ({ id: window.id, disabled: window.disabled }))).toEqual([
      { id: 'opendesign-five-hour', disabled: true },
      { id: 'opendesign-weekly', disabled: true },
    ]);
  });

  test('accepts decimal-string credits and skips malformed windows', () => {
    expect(parseCreditCount('47708')).toBe(47708);
    expect(parseCreditCount('47708.0')).toBe(47708);
    expect(parseCreditCount('12.50')).toBe(12.5);
    expect(parseCreditCount('1.')).toBeNull();
    expect(parseCreditCount('1e3')).toBeNull();
    expect(parseCreditCount('-1')).toBeNull();
    expect(parseCreditCount(47708)).toBeNull();
    expect(parseCreditCount('')).toBeNull();

    const windows = buildOpenDesignQuotaWindows({
      workspaceId: WORKSPACE,
      codingPlan: {
        eligible: true,
        tier: 'go',
        windows: [
          { durationSeconds: 18000, usedCredits: '1.5.0', limitCredits: '50000' },
          { durationSeconds: 604800, usedCredits: '1', limitCredits: '0' },
          { durationSeconds: 18000, usedCredits: '1', limitCredits: '50' },
        ],
      },
    });

    expect(windows).toHaveLength(1);
    expect(windows[0]).toMatchObject({
      id: 'opendesign-five-hour',
      usedPercent: 2,
      limit: 50,
    });
  });

  test('extracts a recognized tier and strict wallet balance', () => {
    expect(extractOpenDesignTier(PAYLOAD)).toBe('plus');
    expect(extractOpenDesignTier({ codingPlan: { tier: 'free' } })).toBeNull();
    expect(parseBalanceUsd('1.20')).toBe(1.2);
    expect(parseBalanceUsd('$1.20')).toBeNull();
    expect(parseBalanceUsd(1.2)).toBeNull();
  });

  test('parses raw JSON strings but rejects non-object payloads', () => {
    expect(parseOpenDesignQuotaPayload(JSON.stringify(PAYLOAD))).not.toBeNull();
    expect(parseOpenDesignQuotaPayload('not json')).toBeNull();
    expect(parseOpenDesignQuotaPayload([])).toBeNull();
  });

  test('matches native OpenDesign credentials only and rejects disabled ones', () => {
    const file = { name: 'opendesign.json', type: 'opendesign' } as AuthFileItem;
    expect(isOpendesignAuthFile(file)).toBeTrue();
    expect(isOpendesignAuthFile({ name: 'other.json', type: 'zai' } as AuthFileItem)).toBeFalse();
    expect(OPENDESIGN_CONFIG.filterFn(file)).toBeTrue();
    expect(OPENDESIGN_CONFIG.filterFn({ ...file, disabled: true })).toBeFalse();
  });

  test('requests the workspace-scoped preflight and rejects a mismatched workspace', async () => {
    const requests: ApiCallRequest[] = [];
    apiCallApi.request = async (request) => {
      requests.push(request);
      return {
        statusCode: 200,
        header: {},
        bodyText: JSON.stringify(PAYLOAD),
        body: PAYLOAD,
      } as ApiCallResult;
    };

    await OPENDESIGN_CONFIG.fetchQuota(
      {
        name: 'opendesign.json',
        type: 'opendesign',
        auth_index: 'opendesign-auth-index',
        workspace_id: WORKSPACE,
      } as AuthFileItem,
      ((key: string) => key) as TFunction,
      { forceRefresh: true }
    );

    expect(requests[0]?.url).toBe(
      `https://amr-api.open-design.ai/api/v1/workspaces/${WORKSPACE}/billing/preflight`
    );
    expect(requests[0]?.header).toEqual({
      Authorization: 'Bearer $TOKEN$',
      Accept: 'application/json',
      'x-vela-workspace-id': WORKSPACE,
    });
    expect(requests[0]?.force_refresh).toBe(true);

    apiCallApi.request = async () =>
      ({
        statusCode: 200,
        header: {},
        bodyText: JSON.stringify({ ...PAYLOAD, workspaceId: 'different-workspace' }),
        body: null,
      }) as ApiCallResult;

    await expect(
      OPENDESIGN_CONFIG.fetchQuota(
        {
          name: 'opendesign.json',
          type: 'opendesign',
          auth_index: 'opendesign-auth-index',
          workspace_id: WORKSPACE,
        } as AuthFileItem,
        ((key: string) => key) as TFunction
      )
    ).rejects.toThrow('opendesign_quota.workspace_mismatch');
  });

  test('reports an ineligible plan as success without quota rows', async () => {
    apiCallApi.request = async () =>
      ({
        statusCode: 200,
        header: {},
        bodyText: JSON.stringify({
          workspaceId: WORKSPACE,
          codingPlan: { eligible: false, tier: 'free', windows: [] },
        }),
        body: null,
      }) as ApiCallResult;

    const data = await OPENDESIGN_CONFIG.fetchQuota(
      {
        name: 'opendesign.json',
        type: 'opendesign',
        auth_index: 'opendesign-auth-index',
        workspace_id: WORKSPACE,
      } as AuthFileItem,
      ((key: string) => key) as TFunction
    );
    const state = OPENDESIGN_CONFIG.buildSuccessState(data);

    expect(state).toMatchObject({
      status: 'success',
      windows: [],
      planEligible: false,
      tier: null,
    });
  });
});
