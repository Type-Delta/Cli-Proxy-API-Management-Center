/**
 * Provider bodies rendered end-to-end.
 *
 * Bodies receive their class map as a prop and import no stylesheet, so unlike
 * QuotaCard they can be rendered directly here — which is the only place the
 * "absolute plus countdown" pairing is checked as actual markup rather than as
 * a formatter's return value.
 */

import { beforeAll, describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '@/i18n';
import { CodexQuotaBody } from '@/features/quota/providers/codex/CodexQuotaBody';
import { ClaudeQuotaBody } from '@/features/quota/providers/claude/ClaudeQuotaBody';
import { KimiQuotaBody } from '@/features/quota/providers/kimi/KimiQuotaBody';
import { KiroQuotaBody } from '@/features/quota/providers/kiro/KiroQuotaBody';
import { OpenCodeGoQuotaBody } from '@/features/quota/providers/opencode-go/OpenCodeGoQuotaBody';
import { ZaiQuotaBody } from '@/features/quota/providers/zai/ZaiQuotaBody';
import { AntigravityQuotaBody } from '@/features/quota/providers/antigravity/AntigravityQuotaBody';
import { buildAntigravityQuotaWindows } from '@/features/quota/providers/antigravity/data';
import { PluginQuotaBody } from '@/features/quota/providers/plugin/PluginQuotaBody';
import { QUOTA_CLASS_KEYS, bindQuotaClasses } from '@/features/quota/types';
import { formatQuotaPercent } from '@/features/quota/quotaSummary';
import { formatInstantShort, formatResetInstant } from '@/utils/quota';
import { parseKiroQuotaPayload } from '@/services/api/kiroQuota';
import { KIRO_POWER_QUOTA_PAYLOAD } from './fixtures/kiroQuotaPayload';
import { DAY_MS, HOUR_MS } from '@/utils/time/durations';
import type {
  ClaudeQuotaState,
  CodexQuotaState,
  KimiQuotaState,
  KiroQuotaState,
  OpenCodeGoQuotaState,
  ZaiQuotaState,
  AntigravityQuotaState,
  PluginQuotaState,
} from '@/types';

const classes = bindQuotaClasses(
  Object.fromEntries(QUOTA_CLASS_KEYS.map((key) => [key, key])),
  'test-host'
);

/**
 * useNow() freezes to module-load time under renderToStaticMarkup (it reads
 * getServerSnapshot), so instants are placed relative to the real clock.
 */
const now = Date.now();

// The i18n fallback is zh-CN; pin English so the countdown assertions read.
beforeAll(async () => {
  await i18n.changeLanguage('en');
});

describe('CodexQuotaBody', () => {
  const quota: CodexQuotaState = {
    status: 'success',
    planType: 'pro',
    windows: [
      {
        id: 'primary',
        label: '5-hour limit',
        usedPercent: 38,
        resetLabel: '08-02 18:00',
        resetAtMs: now + 3 * HOUR_MS,
        periodHours: 5,
      },
    ],
    rateLimitResetCredits: [
      {
        id: 'credit-1',
        status: 'available',
        grantedAt: new Date(now - DAY_MS).toISOString(),
        expiresAt: new Date(now + 11 * DAY_MS).toISOString(),
      },
    ],
    rateLimitResetCreditsAvailableCount: 1,
  };

  test.each(['en', 'zh-CN', 'zh-TW', 'ru', 'vi', 'ko', 'tr'])(
    'renders Business Premium as a plain plan in %s',
    async (language) => {
      await i18n.changeLanguage(language);
      try {
        for (const planType of ['self_serve_business_prolite', '  SELF_SERVE_BUSINESS_PROLITE  ']) {
          const markup = renderToStaticMarkup(
            createElement(CodexQuotaBody, { quota: { ...quota, planType }, classes })
          );
          expect(markup).toContain('<span class="planMetaValue">Business Premium</span>');
          expect(markup).not.toContain('self_serve_business_prolite');
        }
      } finally {
        await i18n.changeLanguage('en');
      }
    }
  );

  test.each([
    ['promax', 'Pro 500', 'elitePlanValue'],
    ['pro', 'Pro 200', 'premiumPlanValue'],
    ['prolite', 'Pro 100', 'premiumPlanValue'],
    ['team', 'Team', 'planMetaValue'],
    ['self_serve_business_usage_based', 'self_serve_business_usage_based', 'planMetaValue'],
  ])('preserves the label and badge for %s', (planType, label, className) => {
    const markup = renderToStaticMarkup(
      createElement(CodexQuotaBody, { quota: { ...quota, planType }, classes })
    );
    expect(markup).toContain(`<span class="${className}">${label}</span>`);
  });

  test.each([
    ['en', 'Credit balance', 'Unlimited'],
    ['zh-CN', 'Credit 余额', '无限额'],
    ['zh-TW', 'Credit 餘額', '無限額'],
    ['ru', 'Остаток кредитов', 'Без ограничений'],
  ])(
    'renders account credits independently of manual resets in %s',
    async (language, label, unlimited) => {
      await i18n.changeLanguage(language);
      try {
        const balance = renderToStaticMarkup(
          createElement(CodexQuotaBody, { quota: { ...quota, creditBalance: '0' }, classes })
        );
        expect(balance).toContain(label);
        expect(balance).toContain('<span class="planMetaValue">0</span>');
        const infinite = renderToStaticMarkup(
          createElement(CodexQuotaBody, {
            quota: { ...quota, creditBalance: null, creditsUnlimited: true },
            classes,
          })
        );
        expect(infinite).toContain(label);
        expect(infinite).toContain(unlimited);
        const absent = renderToStaticMarkup(createElement(CodexQuotaBody, { quota, classes }));
        expect(absent).not.toContain(label);
      } finally {
        await i18n.changeLanguage('en');
      }
    }
  );

  test('renders a window reset as absolute plus countdown', () => {
    const markup = renderToStaticMarkup(createElement(CodexQuotaBody, { quota, classes }));

    expect(markup).toContain(formatResetInstant(now + 3 * HOUR_MS, now, 'en'));
    expect(markup).toContain('quotaResetRelative');
    expect(markup).toMatch(/3 hours/);
  });

  test('keeps the absolute reset and its countdown in one wrapping label group', () => {
    const markup = renderToStaticMarkup(createElement(CodexQuotaBody, { quota, classes }));

    // One group, not two loose siblings: the pair can stack on a narrow row, and the
    // flex gap replaces the old `·` pseudo-separator that would dangle at a line start.
    expect(markup).toContain(
      `<span class="quotaResetLabel"><span class="quotaReset">${formatResetInstant(now + 3 * HOUR_MS, now, 'en')}</span><span class="quotaResetRelative">`
    );
  });

  test('lists every manual reset credit on its own tooltip line', () => {
    const credits = [11, 4, 2].map((days, index) => ({
      id: `credit-${index}`,
      status: 'available',
      grantedAt: new Date(now - DAY_MS).toISOString(),
      expiresAt: new Date(now + days * DAY_MS).toISOString(),
    }));
    const markup = renderToStaticMarkup(
      createElement(CodexQuotaBody, {
        quota: { ...quota, rateLimitResetCredits: credits, rateLimitResetCreditsAvailableCount: 3 },
        classes,
        credential: { displayName: 'codex-pro-01' },
      })
    );

    // Three credits stack two offset rectangles behind the visible top row.
    expect(markup).toContain('data-stack-count="3"');
    // The hover detail reads as a list instead of a run-on " | " sentence.
    expect(markup).not.toContain(' | ');
    expect(markup).toMatch(/Reset 1: [^\n]+\nReset 2: [^\n]+\nReset 3: /);
    // The stack tooltip leads with an identity header, then one line per credit; the
    // header no longer repeats "Reset 1", which now only prefixes a list line.
    expect(markup).toContain('title="codex-pro-01 · Pro 200\nReset 1: ');
    expect(markup).not.toMatch(/title="codex-pro-01 · Reset 1/);
    // The reset stack already carries the count; the plan meta does not repeat it.
    expect(markup).not.toContain('Manual resets');
  });

  test('keeps a single reset credit on the one-line tooltip', () => {
    const markup = renderToStaticMarkup(
      createElement(CodexQuotaBody, {
        quota,
        classes,
        credential: { displayName: 'codex-pro-01' },
      })
    );

    expect(markup).toContain('data-stack-count="1"');
    expect(markup).not.toContain('codexResetCreditStack');
    expect(markup).toContain('title="codex-pro-01 · Reset 1 · ');
  });

  test('renders reset-credit expiry in local time with a countdown', () => {
    const markup = renderToStaticMarkup(createElement(CodexQuotaBody, { quota, classes }));

    expect(markup).toContain(formatInstantShort(now + 11 * DAY_MS));
    expect(markup).toMatch(/11 days/);
  });

  test('highlights a credit expiring within the final hour', () => {
    const creditFirst: CodexQuotaState = {
      ...quota,
      windows: [{ ...quota.windows[0], resetAtMs: now + 5 * DAY_MS }],
      rateLimitResetCredits: [
        {
          id: 'credit-1',
          status: 'available',
          grantedAt: new Date(now - DAY_MS).toISOString(),
          expiresAt: new Date(now + 30 * 60_000).toISOString(),
        },
      ],
    };
    const markup = renderToStaticMarkup(
      createElement(CodexQuotaBody, { quota: creditFirst, classes })
    );

    expect(markup).toContain('codexResetCreditRowSoon');
    expect(markup).not.toContain('quotaRowSoon');
  });

  test('highlights an id-less credit using its original array index', () => {
    const creditFirst: CodexQuotaState = {
      ...quota,
      windows: [{ ...quota.windows[0], resetAtMs: now + 5 * DAY_MS }],
      rateLimitResetCredits: [
        {
          status: 'available',
          grantedAt: new Date(now - DAY_MS).toISOString(),
          expiresAt: new Date(now + 5 * DAY_MS).toISOString(),
        },
        {
          status: 'available',
          grantedAt: new Date(now - DAY_MS).toISOString(),
          expiresAt: new Date(now + 30 * 60_000).toISOString(),
        },
      ],
      rateLimitResetCreditsAvailableCount: 2,
    };
    const markup = renderToStaticMarkup(
      createElement(CodexQuotaBody, { quota: creditFirst, classes })
    );

    expect(markup).toContain('data-stack-count="2"');
    expect(markup).toContain('codexResetCreditRowSoon');
  });

  test('makes the multi-credit stack keyboard-focusable and names its hidden resets', () => {
    const credits = [11, 4, 2].map((days, index) => ({
      id: `credit-${index}`,
      status: 'available',
      grantedAt: new Date(now - DAY_MS).toISOString(),
      expiresAt: new Date(now + days * DAY_MS).toISOString(),
    }));
    const markup = renderToStaticMarkup(
      createElement(CodexQuotaBody, {
        quota: { ...quota, rateLimitResetCredits: credits, rateLimitResetCreditsAvailableCount: 3 },
        classes,
      })
    );

    expect(markup).toContain('tabindex="0"');
    expect(markup).toMatch(/aria-label="Reset 1: [^"]+\nReset 2: [^"]+\nReset 3: /);
  });

  test('does not emphasize a reset countdown more than one hour away', () => {
    const markup = renderToStaticMarkup(createElement(CodexQuotaBody, { quota, classes }));

    expect(markup).not.toContain('quotaRowSoon');
    expect(markup).not.toContain('quotaResetRelativeSoon');
    expect(markup).not.toContain('codexResetCreditRowSoon');
  });

  test('emphasizes a reset countdown within the final hour', () => {
    const urgent: CodexQuotaState = {
      ...quota,
      windows: [{ ...quota.windows[0], resetAtMs: now + 30 * 60_000 }],
    };
    const markup = renderToStaticMarkup(createElement(CodexQuotaBody, { quota: urgent, classes }));

    expect(markup).toContain('quotaResetRelativeSoon');
  });

  test('highlights nothing once every instant is in the past', () => {
    const stale: CodexQuotaState = {
      ...quota,
      windows: [{ ...quota.windows[0], resetAtMs: now - HOUR_MS }],
      rateLimitResetCredits: [],
      rateLimitResetCreditsAvailableCount: null,
    };
    const markup = renderToStaticMarkup(createElement(CodexQuotaBody, { quota: stale, classes }));

    expect(markup).not.toContain('Soon');
  });

  test('keeps the baked label alone when the store entry predates resetAtMs', () => {
    const stale: CodexQuotaState = {
      ...quota,
      windows: [{ ...quota.windows[0], resetAtMs: undefined, periodHours: undefined }],
      rateLimitResetCredits: [],
      rateLimitResetCreditsAvailableCount: null,
    };
    const markup = renderToStaticMarkup(createElement(CodexQuotaBody, { quota: stale, classes }));

    expect(markup).toContain('08-02 18:00');
    expect(markup).not.toContain('quotaResetRelative');
  });
});

describe('KimiQuotaBody', () => {
  test('renders the concrete reset time alongside its countdown', () => {
    const resetAtMs = now + 3 * HOUR_MS;
    const quota: KimiQuotaState = {
      status: 'success',
      rows: [
        {
          id: 'summary',
          label: 'Weekly limit',
          used: 34,
          limit: 100,
          resetHint: '3h',
          resetAtMs,
          periodHours: 168,
        },
      ],
    };
    const markup = renderToStaticMarkup(createElement(KimiQuotaBody, { quota, classes }));

    expect(markup).toContain(formatResetInstant(resetAtMs, now, 'en'));
    expect(markup).toContain('quotaResetRelative');
    expect(markup).toMatch(/3 hours/);
    expect(markup).not.toContain('resets in 3h');
  });
});

describe('KiroQuotaBody', () => {
  const quota: KiroQuotaState = {
    status: 'success',
    subscription: { title: 'Kiro Pro', type: 'pro', status: 'active' },
    windows: [
      {
        id: 'included',
        resourceType: 'AGENTIC_REQUEST',
        currentUsage: 7,
        usageLimit: 10,
        currentOverages: 2,
        freeTrial: false,
        resetAtMs: now + 2 * HOUR_MS,
      },
      {
        id: 'trial',
        labelKey: 'kiro_quota.free_trial',
        resourceType: 'AGENTIC_REQUEST',
        currentUsage: 1,
        usageLimit: null,
        currentOverages: 0,
        freeTrial: true,
        resetAtMs: null,
      },
    ],
  };

  test('renders the subscription plan, request counts and countdown', () => {
    const markup = renderToStaticMarkup(
      createElement(KiroQuotaBody, {
        quota,
        classes,
        credential: { displayName: 'kiro-pro-01' },
      })
    );

    expect(markup).toContain(
      'class="planMetaLabel">Plan</span><span class="planMetaValue">Kiro Pro</span>'
    );
    expect(markup).toContain('<span class="planMetaValue">active</span>');
    expect(markup).toContain('30%');
    expect(markup).toContain('3 requests left');
    expect(markup).toContain('2 overage requests');
    expect(markup).toContain('kiro-pro-01 · Agentic requests · 3 requests left');
    expect(markup).toContain('quotaResetRelative');
    expect(markup).toMatch(/2 hours/);
  });

  test('renders precise credit windows with the summary percent format', () => {
    const parsed = parseKiroQuotaPayload(KIRO_POWER_QUOTA_PAYLOAD);
    const creditQuota: KiroQuotaState = {
      status: 'success',
      windows: parsed?.windows ?? [],
      subscription: parsed?.subscription ?? null,
    };
    const markup = renderToStaticMarkup(
      createElement(KiroQuotaBody, { quota: creditQuota, classes })
    );
    const remainingPercent = ((10000 - 9.89) / 10000) * 100;

    expect(markup).toContain('KIRO POWER');
    expect(markup).toContain('Credits');
    expect(markup).toContain('9,990.11 credits left');
    expect(markup).toContain(formatQuotaPercent(remainingPercent));
    expect(markup).toContain(`aria-valuenow="${remainingPercent}"`);
    // The bar itself is the meter: a wrapper would steal its flex slot in the row.
    expect(markup).toContain('<div class="quotaBar" role="meter" aria-label="Credits"');
    expect(markup).not.toContain('CREDIT');
    expect(markup).not.toContain('Agentic requests');
    expect(markup).not.toContain('requests left');
  });

  test('keeps the empty state inside the quota area', () => {
    const markup = renderToStaticMarkup(
      createElement(KiroQuotaBody, {
        quota: { ...quota, windows: [] },
        classes,
      })
    );

    expect(markup).toContain('quotaArea');
    expect(markup).toContain('No Kiro usage data available');
    expect(markup).not.toContain('quotaRow');
  });
});

describe('ZaiQuotaBody', () => {
  test('renders one meter per credit window with credits, plan level and countdown', () => {
    const quota: ZaiQuotaState = {
      status: 'success',
      level: 'lite',
      windows: [
        {
          id: 'zai-hour-5',
          labelKey: 'zai_quota.five_hour',
          labelParams: { number: 5 },
          used: 318,
          limit: 2000,
          remaining: 1682,
          usedPercent: 16,
          resetAtMs: now + 2 * HOUR_MS,
          periodHours: 5,
        },
        {
          id: 'zai-week-1',
          labelKey: 'zai_quota.weekly',
          used: 3235,
          limit: 10000,
          remaining: 6765,
          usedPercent: 32,
          resetAtMs: now + 4 * DAY_MS,
          periodHours: 168,
        },
      ],
    };
    const markup = renderToStaticMarkup(createElement(ZaiQuotaBody, { quota, classes }));

    // Window names follow the shared "<period> limit" wording used by every provider.
    expect(markup).toContain('5-hour limit');
    expect(markup).toContain('Weekly limit');
    expect(markup).toContain(
      'class="planMetaLabel">Plan</span><span class="planMetaValue">lite</span>'
    );
    expect(markup).not.toContain('Plan level:');
    // Remaining share of each window (100 - usedPercent).
    expect(markup).toContain('84%');
    expect(markup).toContain('68%');
    // Remaining / limit credits with locale grouping, carried by the tooltip title.
    expect(markup).toContain('title="1,682 / 2,000 credits left"');
    expect(markup).toContain('1,682');
    expect(markup).toContain('6,765');
    expect(markup).toContain('2,000');
    expect(markup).toContain('10,000');
    expect(markup).toContain('quotaResetRelative');
    expect(markup).toMatch(/2 hours/);
    expect(markup).toMatch(/4 days/);
  });

  test('shows the empty message when no windows are present', () => {
    const quota: ZaiQuotaState = { status: 'success', windows: [], level: null };
    const markup = renderToStaticMarkup(createElement(ZaiQuotaBody, { quota, classes }));
    expect(markup).toContain('No Z.AI quota data available');
  });
});

describe('OpenCodeGoQuotaBody', () => {
  test('renders the Go plan, remaining percentages, and remaining meters', () => {
    const quota: OpenCodeGoQuotaState = {
      status: 'success',
      windows: [
        {
          id: 'opencode-go-rolling',
          labelKey: 'opencode_go_quota.rolling',
          usedPercent: 64,
          resetAtMs: now + 2 * HOUR_MS,
        },
        {
          id: 'opencode-go-weekly',
          labelKey: 'opencode_go_quota.weekly',
          usedPercent: 65,
          resetAtMs: now + 4 * DAY_MS,
        },
      ],
    };
    const markup = renderToStaticMarkup(createElement(OpenCodeGoQuotaBody, { quota, classes }));

    expect(markup).toContain(
      'class="planMetaLabel">Plan</span><span class="planMetaValue">Go</span>'
    );
    expect(markup).toContain('Rolling limit');
    expect(markup).toContain('Weekly limit');
    expect(markup).toContain('36%');
    expect(markup).toContain('35%');
    expect(markup).not.toContain('% used');
    expect(markup).toContain('width:36%');
    expect(markup).toContain('width:35%');
    expect(markup).toContain('quotaResetRelative');
  });
});

describe('ClaudeQuotaBody', () => {
  test('pairs each window reset with a countdown', () => {
    const quota: ClaudeQuotaState = {
      status: 'success',
      windows: [
        {
          id: 'five_hour',
          label: '5-hour',
          usedPercent: 12,
          resetLabel: '08-02 17:00',
          resetAtMs: now + 2 * HOUR_MS,
          periodHours: 5,
        },
        {
          id: 'seven_day',
          label: '7-day',
          usedPercent: 60,
          resetLabel: '08-06 04:00',
          resetAtMs: now + 4 * DAY_MS,
          periodHours: 168,
        },
      ],
    };
    const markup = renderToStaticMarkup(createElement(ClaudeQuotaBody, { quota, classes }));

    expect(markup).toContain(formatResetInstant(now + 2 * HOUR_MS, now, 'en'));
    expect(markup).toContain(formatResetInstant(now + 4 * DAY_MS, now, 'en'));
    expect(markup).toMatch(/2 hours/);
    expect(markup).toMatch(/4 days/);
  });
});

describe('AntigravityQuotaBody', () => {
  // Shape of a real retrieveUserQuotaSummary response: the Gemini 5-hour bucket is spent,
  // which upstream says makes the weekly bucket inapplicable until it refreshes.
  const quota: AntigravityQuotaState = {
    status: 'success',
    subscription: { plan: 'ultra', tierName: null, tierId: null },
    groups: [
      {
        id: 'gemini-models',
        label: 'Gemini Models',
        description: 'Models within this group: Gemini Pro, Gemini Flash',
        buckets: [
          {
            id: 'gemini-weekly',
            label: 'Weekly Limit Remaining',
            window: 'weekly',
            remainingFraction: 0.72,
            resetAtMs: now + 6 * DAY_MS,
          },
          {
            id: 'gemini-5h',
            label: 'Five Hour Limit Remaining',
            window: '5h',
            remainingFraction: 0,
            resetAtMs: now + 6 * HOUR_MS + 23 * 60_000 + 30_000,
          },
        ],
      },
      {
        id: 'claude-and-gpt-models',
        label: 'Claude and GPT models',
        buckets: [
          {
            id: '3p-weekly',
            label: 'Weekly Limit Remaining',
            window: 'weekly',
            remainingFraction: 1,
          },
        ],
      },
    ],
  };
  quota.windows = buildAntigravityQuotaWindows(quota.groups ?? []);
  const render = (extra: Record<string, unknown> = {}) =>
    renderToStaticMarkup(
      createElement(AntigravityQuotaBody, {
        quota,
        classes,
        credential: { displayName: 'Google' },
        nowMs: now,
        ...extra,
      })
    );
  const row = (markup: string, id: string) => {
    const label = {
      'gemini-weekly': 'Weekly limit · Gemini',
      'gemini-5h': '5-hour limit · Gemini',
      '3p-weekly': 'Weekly limit · Claude &amp; GPT',
    }[id];
    const start = markup.indexOf(`<span class="quotaModel">${label}</span>`);
    expect(start).toBeGreaterThan(-1);
    return markup.slice(start, markup.indexOf('quotaBar"', start) + 200);
  };

  test('renders flat rows with percent and the shared reset label', () => {
    const markup = render();
    expect(markup).not.toContain('antigravityQuotaGroup');
    expect(markup).toContain('<span class="quotaPercent">72%</span>');
    expect(markup).toContain('<span class="quotaResetRelative">in 6h 23m</span>');
    expect(markup).toContain(
      `<span class="quotaReset">${formatResetInstant(now + 6 * DAY_MS, now, 'en')}</span>`
    );
    // A bucket without a reset instant renders no reset label at all.
    expect(row(markup, '3p-weekly')).not.toContain('quotaResetLabel');
  });

  test('spells the countdown out and lists the group models in the row tooltip', () => {
    const markup = render();
    expect(markup).toContain('in 6 hours 23 minutes');
    expect(markup).toContain('Models in this group: Gemini Pro, Gemini Flash, Gemini Argon');
  });

  test('grays out the bucket a spent sibling in the same group blocks', () => {
    const markup = render();
    expect(row(markup, 'gemini-weekly')).toContain('quotaBarFillDisabled');
    expect(row(markup, '3p-weekly')).not.toContain('quotaBarFillDisabled');
  });

  test('stripes a configured reserve on its bar', () => {
    const markup = render({ quotaReserves: { '3p-weekly': 40 } });
    expect(row(markup, '3p-weekly')).toContain('quotaBarFillReserved');
    expect(markup).toContain(i18n.t('quota_management.quota_reserve_reserved', { percent: 40 }));
  });

  test('styles the plan chip by card tier', () => {
    expect(render()).toContain('<span class="elitePlanValue">');
    const lite = { ...quota, subscription: { plan: 'ultra-lite', tierName: null, tierId: null } };
    expect(render({ quota: lite })).toContain('<span class="premiumPlanValue">');
  });
});

describe('quota group notes', () => {
  const bucket = { id: 'b1', label: 'Daily', remainingFraction: 0.6 };

  test('plugin groups carry their description the same way', () => {
    const quota: PluginQuotaState = {
      status: 'success',
      summary: [],
      groups: [
        { id: 'g1', label: 'Credits', description: 'Shared by every model', buckets: [bucket] },
      ],
    };
    const markup = renderToStaticMarkup(createElement(PluginQuotaBody, { quota, classes }));
    expect(markup).toContain(
      '<span class="antigravityQuotaGroupTitle">Credits</span><button type="button" data-info-tip=""'
    );
    expect(markup).toContain('hidden="">Shared by every model</span>');
    expect(markup).not.toContain('antigravityQuotaGroupDescription');
  });
});

describe('quota window wording', () => {
  test('every provider names its usage windows "<period> limit"', async () => {
    const en = (await Bun.file('src/i18n/locales/en.json').json()) as Record<
      string,
      Record<string, unknown>
    >;
    const windowKeys = [
      'antigravity_quota.five_hour_limit',
      'antigravity_quota.daily_limit',
      'antigravity_quota.weekly_limit',
      'antigravity_quota.monthly_limit',
      'claude_quota.five_hour',
      'claude_quota.seven_day',
      'codex_quota.primary_window',
      'codex_quota.secondary_window',
      'codex_quota.team_secondary_window',
      'copilot_quota.premium',
      'devin_quota.daily',
      'devin_quota.weekly',
      'kimi_quota.weekly_limit',
      'kimi_quota.monthly_limit',
      'meta_quota.weekly',
      'opencode_go_quota.rolling',
      'opencode_go_quota.weekly',
      'opencode_go_quota.monthly',
      'opendesign_quota.five_hour',
      'opendesign_quota.weekly',
      'xai_quota.weekly_limit',
      'zai_quota.five_hour',
      'zai_quota.weekly',
    ];
    for (const key of windowKeys) {
      const [namespace, name] = key.split('.');
      expect(`${key}: ${String(en[namespace]?.[name])}`).toMatch(/: .+ limit$/);
    }
  });
});
