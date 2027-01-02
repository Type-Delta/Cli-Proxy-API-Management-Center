# Cli-Proxy-API-Management-Center Fork

<!-- In-synced fork: maintained with the `syncfork` skill. -->

This fork is the management panel that the Type-Delta CLIProxyAPI fork (CPA) ships. It adds the CPAUK analytics workspace, labeled and limited API-key management, quota summaries and history, and configuration screens for CPA's fork-only features. It started from upstream commit `d249ff008e0bc2803deb23fb3e2c62418a1e8d17`.

## Divergence Log

Each behavior where this fork differs from upstream has one entry here. If you change code in this repository, check if this log needs an update.

The rules:

- Update the entry that owns the behavior you changed, or add an entry with the next unused ID. One entry covers one behavior, not one commit.
- Describe the current behavior, why the fork needs it, and how it composes with upstream's related behavior. When the behavior changes, rewrite the entry. Do not append a changelog; git and the Merge History hold history.
- Under **Implementation evidence**, list the key source files and tests. Under **Recorded validation**, list the checks that proved the current behavior.
- Set **Last updated** to today's date on every entry you touch.
- Never reuse an ID. Retire an entry only with the user's explicit approval: delete it and name the retired ID in the next Merge History entry.
- When an ID conflicts from merges, renumber the IDs as needed.
- A change that does not alter how the fork differs from upstream (formatting, or an edit to this file) needs no entry.

### DL002 — Revisioned structured API-key management

CPAMC reads legacy string keys and structured key objects without coercing objects to strings. Row edits preserve unknown entry and limit fields, use the configuration index plus revision on supported CPA versions, and block structured limit writes on older versions. Raw keys remain available to administrators but start concealed. Reveal and raw-copy actions are per row, revealed state clears when the route or authenticated connection changes, and full SHA-256 key IDs remain internal until the administrator explicitly copies one. The visible identity uses the shortest collision-safe even-length prefix starting at 12 characters. The existing configuration page now shows request and token caps, reset cadence, current consumption, and confirmed counter reset.

The API-key revision applies only to `/api-keys` routes. An interactive
source-mode save requires the reviewed strong `ETag`, sends `If-Match`, and uses
the connection that produced the reviewed snapshot for both confirmation and the
write. A changed read or `412 precondition_failed` returns to review instead of
retrying the write. The separate older-server compatibility path,
`saveConfigYamlAgainstBaseline`, re-reads the document, verifies the reviewed YAML
baseline, and omits `If-Match` only when that server provides no ETag. Failed
config saves turn `precondition_failed` and `read_only_field` (naming the field as
a YAML path) into translated explanations. Any other failure shows CPA's own
message, including the YAML parser's line for a syntax error. Upstream's
blocked-save reasons (concurrent list change, unsafe YAML structure,
comment-losing sensitive-word list, invalid OAuth error rule) use upstream's
translated messages through the same path.

Visual saves write `access.api-keys` through two paths. A list that already holds structured entries, or an edit that sets a label, uses the fork merge, which keeps labels, limits and unknown entry fields by index. A plain string list uses upstream's writer, which keeps quotes, comments, tags, anchors and aliases. Visual edits parse the line-ending-normalized document and now block the save on a YAML parse error instead of returning the unchanged text.

Compatibility tests cover legacy and structured fixtures, unknown-field preservation, duplicate full IDs, and colliding display prefixes.

**Implementation evidence:** `src/services/api/apiKeys.ts`, `src/features/config/components/blocks/ApiKeysCardEditor.tsx`, `src/features/config/hooks/useConfigDocument.ts`, `src/services/api/configFile.ts`. Tests: `tests/apiKeyContracts.test.ts`, `tests/apiKeyTable.test.ts`, `tests/configSaveLifecycle.test.ts`, `tests/visualConfigV8.test.ts`, `tests/configDocumentConcurrency.test.ts`, `tests/managementV8Api.test.ts`. `src/types/apiKeys.ts`, `src/services/api/apiKeys.ts`, `src/services/api/capabilities.ts`, `src/services/api/transformers.ts`, `src/hooks/useVisualConfig.ts`, `src/features/config/components/blocks/ApiKeysCardEditor.tsx`.

**Recorded validation:** `tests/configDocumentConcurrency.test.ts` covers reviewed-ETag
source writes, connection ownership, mismatches, and rejected writes without a
retry. `tests/managementV8Api.test.ts` covers strong-validator rejection and the
separate baseline-fenced compatibility path. `tests/visualConfigV8.test.ts` covers
structured entries keeping labels and limits beside upstream's string-key tests.

**Last updated:** 2026-12-11

### DL003 — Isolated analytics workspace

CPAMC keeps the existing dashboard and shell and adds a capability-gated Analytics workspace with eight lazy, route-contained pages: Overview, Analysis, Keys, Events, Pricing, Providers and quotas, Shared views, and Maintenance. The sidebar has one Analytics entry; the workspace tab strip groups Usage and Manage pages. The former Leaderboard route redirects to Keys, where rank-by tokens or cost absorbs its local ranking. Applicable reads use the versioned POST query contract. Full key IDs remain in memory and request bodies, catalog cursors use `X-Analytics-Cursor`, multi-key filters stop at 100 keys, and the client normalizes nullable empty Go collections before rendering. The key catalog covers the bounded 10,000-key lifecycle maximum.

Keys use backend token or known-cost ranking, opaque cursor pagination, stable backend ties, and explicit unpriced-token disclosure. Short collision-safe key references may appear in hash URL state; full hashes stay in request bodies and in-memory values only. Shared-view credentials appear only in one-time fragment links, are removed from history before decoding or exchange, and are never stored in browser storage. Failed credential exchanges stop the loading state and show the localized error. The durable viewer list exposes only labels, expiry, and revocation controls in the UI. Maintenance uses pollable jobs and the preview, batch ID, backup, and confirmed purge sequence. All four supported locales include the new routes and states.

**Implementation evidence:** `src/features/analytics/**`, `src/services/api/analytics.ts`, `src/types/analytics.ts`, `src/components/layout/MainLayout.tsx`, `src/router/MainRoutes.tsx`, `src/App.tsx`.

**Recorded validation:** On 2026-08-31:

- `bunx bun@1.3.14 install --frozen-lockfile`
- `bunx bun@1.3.14 run verify`
- Result: 436 tests passed, ESLint passed, TypeScript compilation passed, and the Vite single-file production build passed.
- An isolated Chrome DevTools Protocol run against a live local CPA exercised all nine routes at 1440 by 900 and Overview, Keys, Leaderboard, Shared views, and Maintenance at 390 by 844. It found no body overflow, unreachable non-scrollable controls, positive-tabindex ordering, API alerts, or runtime exceptions after the nullable-collection fix.

**Last updated:** 2026-09-03

### DL004 — Analytics configuration and navigation clarity

The eight Analytics workspace tabs use distinct vendored Lucide icons, while the sidebar exposes one Analytics entry. The Config Panel Common tab exposes every durable analytics setting through the same typed controls used by Logging and Diagnostics. The visual YAML adapter loads and writes the complete nested `analytics` contract, changes only dirty fields, and preserves unknown YAML fields.

Frontend validation matches CPA's queue, batch, duration, retention, circuit, signed 64-bit storage, and trusted proxy CIDR constraints. Storage byte values retain full `int64` precision. Path help identifies `identity.key` and `viewers.json` as companion files beside the SQLite database. CRLF input is normalized before YAML parsing and diff normalization so serialized comments cannot retain stray carriage returns or gain visible blank lines on Windows.

InfoTips carry routine help, while irreversible, security, restart and scope notes remain visible. The shared YAML editor preserves analytics fields beside payload replacement and sensitive-pattern settings.

**Implementation evidence:** `src/hooks/useVisualConfig.ts`, `src/features/config/components/sections/AnalyticsSettingsFields.tsx`. Tests: `tests/visualConfigAnalytics.test.ts`, `tests/configFieldParity.test.ts`. `src/components/layout/MainLayout.tsx`, `src/components/ui/icons.tsx`, `src/features/config/**`, `src/hooks/useVisualConfig.ts`, `src/types/visualConfig.ts`, `src/utils/yaml.ts`, `src/i18n/locales/**`, `tests/visualConfigAnalytics.test.ts`.

**Recorded validation:** On 2026-11-18, Analytics controls and dirty-field AST writes retain validation, int64 precision, unknown siblings and CRLF handling. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

- `bunx bun@1.3.14 run verify`
- Result: 441 tests passed, ESLint passed, TypeScript compilation passed, and the Vite single-file production build passed.
- An isolated raw Chrome DevTools Protocol run against a live local CPA checked the Common panel at 1440 by 900 and 390 by 844. All 12 analytics controls rendered, all nine Analytics links used SVG icons with no fallback dots, invalid CIDRs showed an error, a real `analytics.enabled` save and reload succeeded, and the run found no horizontal overflow or runtime exceptions.

**Last updated:** 2026-11-18

### DL005 — Analytics navigation and key-filter parity

Every Analytics route uses one routed tab bar with the same underline, bottom rule, icon sizing, interaction states, horizontal scrolling, and desktop/mobile content rhythm as the Config Panel tabs. Analytics page order, its eight vendored Lucide icons, and its Usage and Manage groups come from one registry shared with the single Analytics sidebar entry. The Config Panel also keeps a visible 20 px desktop and 16 px mobile gap between the Common and Durable Analytics cards.

The Analytics key scope is a searchable multi-select dropdown. An empty selection continues to mean all keys and omits `key_ids` from query bodies; explicit selections retain full key hashes only in memory and request bodies, stop at 100 keys, and show friendly labels alongside collision-safe short hashes. Short references may be represented in hash URL state without exposing full hashes. Selection applies without closing the menu, search covers labels, short hashes, and lifecycle status, and the Keys catalog no longer duplicates that search field. The control includes keyboard navigation, listbox semantics, loading, retry, empty, and no-match states. It caps the rendered option window at 200 while search continues to cover the full catalog. The Keys catalog also keeps the short hash visible when a friendly label exists.

**Implementation evidence:** `src/features/analytics/**`, `src/components/layout/MainLayout.tsx`, `src/features/config/ConfigPage.module.scss`, `src/i18n/locales/**`, `tests/analyticsContracts.test.ts`.

**Recorded validation:** On 2026-09-02:

- `bunx bun@1.3.14 run verify`
- Result: 447 tests passed, ESLint passed, TypeScript compilation passed, and the Vite single-file production build passed.
- Isolated raw Chrome DevTools Protocol runs against the Docker Compose stack verified the nine icon tabs, active underline and bottom rule, 20 px desktop and 16 px mobile tab-to-body spacing, searchable two-key selection, menu persistence, all-keys reset, two-stage Escape behavior, internal-only full hashes, viewport-contained menus, and no page overflow or runtime exceptions. The multi-key interaction used a synthetic three-key catalog response inside the isolated browser context; all other application traffic used the live CPA stack.

**Last updated:** 2026-09-03

### DL006 — Analytics control and state consistency

Analytics uses the shared Select component for every single- and multi-select control. Time range and API-key filters now share the same 40 px trigger and label typography, while the searchable multi-select retains full key IDs only as internal values and announces its current selection. Labeled keys remain collision-safe in filters, Keys, Shared views, and Maintenance by pairing the label with the short hash. Analytics buttons, dropdowns, and single-line inputs use a scoped 40 px control height; textareas and the existing ToggleSwitch keep their native dimensions.

Analytics stores the time range, selected keys, and Keys sort in hash URL state, without browser storage. Overview, Analysis, Keys, and Events share the range and key filter; Events adds its own provider, model, source, and result filters. Short collision-safe references may appear in that URL state, while full hashes remain body-only. Fork-owned Analytics loading paths use the shared Skeleton component with an accessible loading status, and Maintenance uses the existing ToggleSwitch for dry-run mode.

**Implementation evidence:** `src/components/ui/Select.*`, `src/features/analytics/**`, `src/components/layout/MainLayout.tsx`, `src/router/MainRoutes.tsx`, `tests/analyticsContracts.test.ts`.

**Recorded validation:** On 2026-09-02:

- `bunx bun@1.3.14 run verify`
- Result: 455 tests passed, ESLint passed, TypeScript compilation passed, and the Vite single-file production build passed.
- An isolated raw Chrome DevTools Protocol run against the Docker Compose stack exercised all nine Analytics routes at desktop and mobile sizes. All 33 visible buttons, dropdowns, and single-line inputs measured 40 px; no native selects, horizontal overflow, visible text loaders, or runtime exceptions remained. Delayed requests exposed Skeleton states, shared filters retained 30 days and two selected keys across routes, and the Leaderboard request omitted `key_ids`.

**Last updated:** 2026-09-03

### DL007 — Persistent Analytics shell and portal loading

Analytics keeps its module label, readiness badge, page-specific title and subtitle, and routed tab bar outside lazy route content. The active route body, including Suspense, capability, query-loading, unavailable, and error states, renders through one in-page portal host below the tabs. A host-owned Skeleton covers handoffs where rapid navigation advances the URL before the keyed page transition creates its next current layer, so the content slot never becomes empty or collapses. Outgoing and stacked transition layers cannot portal stale content, while a token registry prevents an outgoing cleanup from hiding a newer payload. The visible state badge uses the localized page state label.

The Analytics provider keeps one `PageTransition` instance mounted across Analytics and non-Analytics routes. Capability reads are enabled only while Analytics is active, and request generations prevent an older same-key response from replacing a newer result after refresh or leave and re-entry. The ready badge mirrors the Dashboard live badge geometry, typography, color, and pulse, appears immediately after “CPA Usage Keeper” above the title, and preserves the same geometry without animation for degraded and reduced-motion states.

**Implementation evidence:** `src/components/layout/MainLayout.tsx`, `src/router/MainRoutes.tsx`, `src/features/analytics/**`, `tests/analyticsContracts.test.ts`.

**Recorded validation:** On 2026-09-02:

- `bunx bun@1.3.14 run verify`
- Result: 462 tests passed, ESLint passed, TypeScript compilation passed, and the Vite single-file production build passed.
- The Impeccable UI detector returned no findings for the changed layout, Analytics, and routing files.
- An isolated raw Chrome DevTools Protocol run against the Docker Compose stack paused lazy capability and Analytics requests while switching Overview, Analysis, and Keys. The same shell, header, title, tabs, content host, and global page-transition nodes survived loading and route changes; header, tab, and host top coordinates remained exactly 82 px, 199 px, and 257.1875 px. A 60 ms Analysis-to-Keys double switch produced 78 samples with a minimum 222.546875 px content height and 29 host-Skeleton handoff samples. A newer ready capability response remained authoritative after an older disabled response completed late. Desktop, degraded, and 320 CSS-pixel Russian reduced-motion runs reported no overflow, runtime exceptions, or console errors.

**Last updated:** 2026-09-03

### DL008 — CPAUK-fidelity Analytics rebuild

Analytics now follows CPAUK's information model while using CPAMC's existing Card, Table, EmptyState, Skeleton, Select, and Dashboard SVG chart idioms. Overview has CPAUK-style KPIs, sparklines, daily averages, and activity heatmaps. Analysis has independently loaded cards for time series, models, latency, distributions, cost, efficiency, and key-by-model data. Keys combines ranking with range-aware drilldown. Events has dimension filters, row detail, export, total and loaded counts, and selectable persisted columns. Pricing, Providers and quotas, Shared views, and Maintenance are rebuilt as management pages, and Viewer shows the scoped usage journey.

Schema-v2 requests support named and custom ranges. Hash URL state carries shareable ranges, sort, and collision-safe short key references; query cursors freeze the resolved filter state. Full key hashes remain in request bodies only. The login flow restores Analytics deep links.

**Implementation evidence:** `src/features/analytics/**`, `src/services/api/analytics.ts`, `src/types/analytics.ts`, `src/components/common/{PageTransition.tsx,pageTransitionState.ts}`, `src/components/layout/MainLayout.tsx`, `src/router/MainRoutes.tsx`, `src/pages/LoginPage.tsx`, `src/i18n/locales/**`.

**Recorded validation:** On 2026-09-03:

- `bun run verify`
- Result: 495 tests passed, ESLint passed, TypeScript compilation passed, and the Vite single-file production build passed.
- The Impeccable UI detector returned no findings for the changed Analytics, shell, and routing files.
- Independent raw Chrome DevTools Protocol verification rendered all eight pages at 1440 by 900 and 390 by 844 in light and dark themes. It found no document overflow, unnamed controls, raw key or full-hash leaks, raw server enum tokens, console exceptions, or ordinary-navigation request failures. Deep-link login restore, cross-tab URL state, rapid route recovery, and same-route range updates passed.
- A seeded seven-day `Asia/Kolkata` Analysis run verified both 168-bucket time-series charts at their start, midpoint, and end. Each chart's 168 interaction targets measured exactly 40 px wide and aligned with its bucket centers to within 0.000244 px.

**Last updated:** 2026-09-03

### DL009 — Analytics accessibility, state-aware charts, and URL-carried filters

Overview KPI tiles are grouped as accessible sets with roving-tabindex heatmap grids, summarized chart `aria-label`s, and cost/error KPI tones that follow semantic status rather than raw color. The activity heatmap uses a neutral ramp with contrast-switching value labels and marks the selected range as its own query zone instead of relying on color alone. Analysis latency charts use log10 axes with mobile-sized latency tiles and a bounded "browse slowest samples" list; the key/model heatmap caps visible columns and reports how many are shown. Analysis cards load independently per section so one failed section does not block the rest, and each has its own retry. Route-level errors now retry in place instead of forcing a full reload. Events filters, the activity window, and the distribution tab persist to URL state so a shared link reproduces the same view; dimension pages follow the pointer instead of a fixed layout. Keys defaults to cost-descending sort, and Keys/Events fall back to mobile card lists below the table breakpoint. Pricing catalog sync now surfaces a real failure toast instead of assuming success, and reprice runs against the analytics workspace's active range (shown and explained in the Pricing view) instead of a fixed 24h/7d/30d choice. The Viewer route reuses the same KPI tile treatment as the authenticated pages. Fifty new `analytics.*` translation keys covering these views, including a new `analytics.maintenance.*` group for the Maintenance page's job, backup, restore, and purge copy, were added to all four locale files (`en`, `ru`, `zh-CN`, `zh-TW`) with matching key sets.

**Implementation evidence:** `src/features/analytics/**`, `src/i18n/locales/**`.

**Recorded validation:** On 2026-09-03:

- `bun run verify`
- Result: 521 tests passed, ESLint passed, TypeScript compilation passed, and the Vite single-file production build passed.

Fork baseline validation on 2026-08-31, before DL002 and DL003:

- `bunx bun@1.3.14 install --frozen-lockfile`
- `bunx bun@1.3.14 run verify`
- Result: 424 tests passed, ESLint passed, TypeScript compilation passed, and the Vite single-file production build passed.

**Last updated:** 2026-09-03

### DL010 — Round-4 analytics correctness — request dedupe, shared heatmap readout, viewer expiry, and locale fixes

Round 4 follows the round-3 critique (`ANALYTICS_CRITIQUE.md`, R3-1…R3-14). Concurrent identical `POST /analytics/query` calls are now deduplicated at the transport on the serialized body, so a StrictMode Analysis mount issues five requests instead of twenty; `Retry-After` is read from 429 responses and every Retry button counts down before re-enabling instead of re-firing into the throttle. Heatmaps expose an inline live region in `ActivityHeatmaps.tsx` (`role=status`, never `aria-hidden`) driven by pointer, pointerdown and focus, and the token ramp uses a new dataviz-neutral `--viz-neutral` token instead of the shell chrome grey. Latency chart captions sit in reserved gutters and all chart ticks are 11 px. The viewer page renders the shared-view link expiry and the 30-minute session expiry as two dated sentences. Events rows are the keyboard target (one roving stop per table instead of one per badge), four never-populated columns were removed from the picker, and a retained-range failure names the retention cutoff. `AnalyticsTabs` is a real `tablist` with Arrow/Home/End navigation. Providers counters are labelled "Observed" with an explanation, and every Maintenance input has an accessible name. Latin technical acronyms (`TTFT`, `RPM`, `TPM`) were previously transliterated in `zh-CN`, `zh-TW`, and `ru`; they now stay Latin in every locale with glosses confined to `*_description` keys. `analytics.overview.window_*`, 32 `analytics.job_result.*` keys, and `analytics.enums.{source,service_tier,endpoint}.*` were added and wired through `formatAnalyticsEnum`; seven unreferenced keys were pruned; all four locales carry the same 564 `analytics.*` keys. A new `analytics.storage-time-zone` Config field validates against `Intl.supportedValuesOf('timeZone')` (guarded) and warns that changing it after retention requires an analytics reset.

**Implementation evidence:** `src/services/api/analytics.ts`, `src/features/analytics/views/overview/ActivityHeatmaps.tsx`. Tests: `tests/analyticsTransportDedupe.test.ts`, `tests/analyticsViewerExpiry.test.ts`, `tests/analyticsRetryWiring.test.ts`. `src/services/api/analytics.ts`, `src/services/api/client.ts`, `src/features/analytics/useAnalyticsLoad.ts`, `src/features/analytics/components/AnalyticsShared.tsx`, `src/features/analytics/views/overview/ActivityHeatmaps.tsx`, `src/features/analytics/components/{analyticsErrorCopy,analyticsFormatting}.ts`, `src/features/analytics/AnalyticsTabs.tsx`, `src/features/analytics/ViewerPage.tsx`, `src/features/analytics/views/{Events,Providers,Maintenance,Overview}.tsx`, `src/features/analytics/views/{overview,analysis,events,viewer}/**`, `src/styles/themes.scss`, `src/i18n/locales/**`, `src/features/config/components/sections/AnalyticsSettingsFields.tsx`, `src/hooks/useVisualConfig.ts`, `src/types/visualConfig.ts`, `src/features/config/constants.ts`, `src/features/config/searchIndex.ts`.

**Recorded validation:** On 2026-09-03:

- `bunx tsc --noEmit`: 0 errors.
- `bun test`: 550 pass, 0 fail, 1986 expect() calls, 81 files.
- `bunx eslint` on the changed TS/TSX files above: 0 errors, 0 warnings.
- `bun run verify`: 550 tests passed, ESLint passed, TypeScript compilation passed, and the Vite single-file production build passed.

- `bunx tsc --noEmit`: 0 errors.
- `bun test`: 550 pass, 0 fail, 1986 expect() calls, 81 files.
- `bunx eslint` on the changed TS/TSX files above: 0 errors, 0 warnings.
- `bun run verify`: 550 tests passed, ESLint passed, TypeScript compilation passed, and the Vite single-file production build passed.

**Last updated:** 2026-11-18

### DL011 — Round-5 analytics UI hardening — chart palettes, Retry-After wiring, viewer origin, locale-independent tests

CPAMC's analytics workspace picked up eight related fixes in the same round.

Chart series now draw from two dedicated CSS custom-property ramps in `themes.scss` instead of reusing the semantic status colors: a ten-hue nominal palette (`--viz-cat-1..10`, plus an achromatic `--viz-cat-other` for a capped ranking's "everything else" band and a `--viz-line-cost` overlay stroke) for categorical series such as per-model breakdowns, and a five-step ordinal ramp (`--viz-health-1..5`) whose contrast against `--bg-primary` increases monotonically so a stronger color always reads as healthier. Both ramps are re-banded per theme (light/white/dark) to hold a minimum neighbor and background contrast ratio; `tests/analyticsPalette.test.ts` parses the literal hex values out of the stylesheet and asserts the WCAG contrast floors directly, since `color-mix()` has no evaluator outside a browser.

Retry-After metadata (`errorStatus`, `retryAt`) now flows from every owned analytics load hook through to `AsyncState`, which disables its retry button and shows a countdown while a 429's deadline is still in the future, instead of allowing an immediate re-request that would just be rejected again.

The Events table replaced its always-empty keyboard-affordance action column with a `<caption>` (`analytics.events_row_hint`) that states row selection is available; on narrow viewports a filter summary chip (`analytics.events_filter_summary`, `analytics.events_filter_button`) scrolls the filter card into view instead of duplicating the filter form inline.

The Analysis view groups its cards into two labeled `<section>` landmarks, Consumption (token usage, cost breakdown, usage distribution) and Behaviour (model efficiency, top models, latency diagnostics), each with an `aria-labelledby` heading instead of one flat list of cards.

`fetchViewerJSON` resolves viewer requests against the configured API base (`apiClient.getApiBase()`) rather than a hardcoded same-origin path, and chooses `same-origin` vs. `include` credentials by comparing the resolved URL's origin to `window.location.origin`, so a shared-view link opens correctly when CPAMC and CPA are served from different origins (paired with DL011's server-side allowlist).

The analytics storage time zone field accepts the literal value `Local` without attempting `Intl.DateTimeFormat` validation, and trims the value before persisting it, so the config UI doesn't reject the sentinel or save trailing whitespace as part of an IANA zone name. Its option list puts `UTC` first exactly once: Firefox and WebKit already include `UTC` in `Intl.supportedValuesOf('timeZone')` while Chromium omits it, and prepending it unconditionally gave those engines a duplicate React key (`tests/analyticsTimezoneOptions.test.ts`).

`AsyncState` now retains previously rendered content through a subsequent loading pass (tracked via a `hasRenderedContent` flag) instead of reverting to `initial-loading`, so changing the analytics range no longer blanks a chart while the new range's data streams in.

Several analytics test files call `i18n.changeLanguage('en')` in `beforeAll` because rendered assertions were comparing English literals; without it, the tests only passed under the runtime's default English locale and broke under `LANG=zh_CN.UTF-8`.

Finally, the four CPAMC locale files gained the enum-label groups `analytics.enums.provider`, `.executor`, `.auth_type`, and `.error_class` (empty groups previously fell back to the raw Go value or a naive humanized string), completed `analytics.enums.job_kind` with the maintenance controller's actual operation names (`restore`, `purge_key`, `rollback_import`, `import_cpauk`, `retention`, `repair`, `reprice`, `start_new_identity_epoch`), and dropped the stale `import`/`purge` job-kind entries that controller no longer emits, plus the `en`/`ru`/`zh-CN`/`zh-TW` translations for all of the above.

**Implementation evidence:** `src/styles/themes.scss`, `src/features/analytics/components/AnalyticsShared.tsx`, `src/features/analytics/components/analyticsFormatting.ts`, `src/features/analytics/views/Analysis.tsx`, `src/features/analytics/views/Events.tsx`, `src/features/analytics/views/events/{EventDetailSheet.tsx,Events.module.scss}`, `src/features/analytics/views/viewer/viewerApi.ts`, `src/services/api/client.ts` (`ApiClient.getApiBase`), `src/hooks/useVisualConfig.ts` (`getAnalyticsTimeZoneError`, `analyticsStorageTimeZone` trim), and `src/i18n/locales/{en,ru,zh-CN,zh-TW}.json`.

**Recorded validation:** `bun run verify` (577 tests, lint, `tsc && vite build`) passes, including new `tests/analyticsPalette.test.ts` (contrast-ratio assertions per theme), `tests/analyticsRetryWiring.test.ts` (retry disabled under an active `Retry-After`), and `tests/analyticsViewerSecurity.test.ts` (`buildViewerURL` resolves against a configured non-default API origin; `viewerCredentialsMode` picks `same-origin` vs. `include`), plus the updated `tests/analyticsOverview.test.ts` (stale content survives a range-change load) and `tests/visualConfigAnalytics.test.ts` (`Local` sentinel accepted and trimmed). `LANG=zh_CN.UTF-8 LC_ALL=zh_CN.UTF-8 bun test` passes the same 577 tests, confirming the locale-independent assertions. A key-set scan (`analytics.*` in each locale JSON) confirms all four files carry the identical 608-key set after the additions.

**Last updated:** 2026-11-11

### DL012 — Round-6 analytics chart engine, navigation, and locale round-trip

Round 6 replaced the analytics workspace's charting stack and information architecture in one pass.

Charts moved from bespoke SVG/CSS to ECharts, imported modularly through `echarts/core` rather than the full `echarts` package: `AnalyticsChart.tsx` pulls only `BarChart`, `HeatmapChart`, `LineChart`, and `ScatterChart` from `echarts/charts`, the specific `TooltipComponent`/`GridComponent`/etc. it needs from `echarts/components`, and registers `CanvasRenderer` from `echarts/renderers`, so the production bundle only pays for the chart types and renderer actually used while avoiding multi-thousand-node SVG DOM churn during 30-to-365-day chart animations. Before pushing options to ECharts, `AnalyticsChart.tsx` resolves any `var(--...)` custom-property color strings via a copy-on-write walker backed by a per-theme document-style cache so Canvas 2D inherits the exact same `--viz-*` and tone-accent CSS variables across light, white, and dark themes without mutating class instances such as `graphic.LinearGradient`. `AnalyticsChart` also shares a single ref-counted lazy tooltip portal across portaled charts, passes `replaceMerge: ['series', 'graphic']` on `mergeUpdates` so dataset updates and 60 fps radar frames reuse ZRender's `TooltipHTMLContent` instead of recreating its 8-marker projection matrix, gates `echarts.init`/`setOption` with an `IntersectionObserver` (`120px` vertical margin) so off-screen Analysis charts defer initialization until scrolled near, and supports GPU-composited CSS canvas reveals (`reveal="wipe"` / `reveal="fade"` via alternating `data-chart-reveal` keyframes on `:global(canvas)` with `animation: false` in ECharts, respecting `prefers-reduced-motion: reduce`) used on Overview sparklines, `TokenUsageChart`, `TopModelsChart`, `RequestHealthChart`, `UsageDistribution`, `KeyModelHeatmap`, and the `LatencyDiagnostics` scatter plot. `AnimatedMetric.tsx` drives all mounted KPI counters from a single shared `requestAnimationFrame` ticker writing `textContent` directly rather than per-counter React state updates; `analyticsFormatting.ts` caches `Intl.NumberFormat`, `Intl.DateTimeFormat`, and `Intl.RelativeTimeFormat` instances; `ActivityHeatmaps.tsx` keeps stable per-day keys (avoiding 730-node remounts when the ripple starts), delegates cell pointer events onto the grid container, and memoizes year bucket derivations and `Intl.DateTimeFormat` instances; `LatencyDiagnostics.tsx` isolates its 60 fps radar `requestAnimationFrame` loop into `LatencyTimingRadar` so the scatter plot is not re-rendered on each radar frame; and `KeyModelHeatmap.tsx` measures container width in `useLayoutEffect` with indexed row lookups so dense heatmaps render in a single pass. Every axis-trigger chart shares one `snapAxisPointer` (`chartTheme.ts`: `{ type: 'line', snap: true }`) so the tooltip cursor locks to the nearest data point instead of following the raw mouse position.

The overview page's activity heatmaps (`views/overview/ActivityHeatmaps.tsx`) render a full year as GitHub-contribution-style day cells rather than the round-4 week/month bar summary, backed by a paired month table (`analytics.overview.token_month_table` / `health_month_table`) that gives the same data in a screen-reader-friendly grid; `analytics.overview.year_summary` reports the total/busiest/quietest day inline so the heatmap has a text equivalent.

Date range selection moved into a shared `DateRangePicker` component (`src/components/ui/DateRangePicker/index.tsx`) with a redesigned preset list (`past_hour`, `past_6_hours`, `past_24_hours`, `past_7_days`, `past_30_days`, `past_90_days`, `past_year`, `prev_week`, `prev_month`, `this_year`, `prev_year`, plus a `custom_range` calendar with `previous_month`/`next_month` paging), replacing the round-≤5 flat `range_24h`/`range_7d`/`range_30d`/`range_rolling_*`/`range_custom_*` key set.

Analytics navigation split into two pages instead of one tab strip: `nav.analytics_usage` ("Usage" — the overview/analysis/keys/events surfaces day-to-day operators want) and `nav.analytics_management` ("Analytics Management" — pricing, providers, and maintenance), each with its own `nav_meta.*` description and `analytics.page_title_*` heading, under a single `nav_groups.analytics` sidebar group. `AnalyticsShell.tsx` and `Analysis.tsx` both adopted the new shared `RefreshButton` and `Eyebrow` components in place of the ad hoc refresh icon-buttons and section-label `<span>`s each view previously implemented on its own. The overview KPI cards (`views/overview/OverviewKpis.tsx`) gained a per-metric `icon` (`METRIC_ICONS.{requests,tokens,rpm,tpm,cache_rate,cost}`) rendered next to each figure. The Keys table gained a sticky right-hand action column (`.actionHeader`/`.actionCell` in `KeysView.module.scss`, `position: sticky; right: 0`, shadowed to read over scrolled content) and sortable column headers (`keyRanking.ts`'s `sortKeyRanking`/`KeySortDirection`, driven by `KeysView.tsx`'s `columnSort`/`direction` state) so a wide table stays navigable and orderable without losing the action buttons off-screen.

Following up on R5-1 from `ANALYTICS_CRITIQUE.md`, opening a shared analytics view whose API origin differs from the current page's now shows a one-time consent prompt (`analytics.viewer_consent_title`/`_body`/`_continue`/`_cancel`) naming the remote origin before `fetchViewerJSON` is allowed to contact it, on top of the round-5 server-side cross-origin allowlist — a compromised or copy-pasted viewer link can no longer silently exfiltrate to an attacker-controlled analytics endpoint without the user seeing and approving the origin first.

The four CPAMC locale files were re-synced for the round: the four `analytics.range.*`/`analytics.range_previous_month`/`analytics.range_next_month` DateRangePicker keys, the five `analytics.overview.activity_year_description`/`year_summary`/`month`/`token_month_table`/`health_month_table` heatmap keys, the four `analytics.viewer_consent_*` keys, four `analytics.analysis.*` chart-summary keys (`chart_total`, `cost_chart_summary`, `distribution_chart_summary`, `heatmap_chart_summary`), and the seven navigation keys above were added with `en`/`ru`/`zh-CN`/`zh-TW` translations; the bare `analytics.range` string collided with the new nested `analytics.range.*` object (i18next resource keys can't be both a leaf and a parent), so it was renamed to `analytics.range_label` with its two call sites in `AnalyticsShared.tsx` updated to match. 58 keys/objects that no longer had any call site were pruned, including `analytics.groups.*`, the round-≤5 flat range presets, `analytics.overview.window_*` and `activity_description`, `analytics.page_meta.*`, `analytics.state_*` (superseded by `analytics.state_labels.*`), and `nav.analytics`/`nav_meta.analytics` (superseded by the `_usage`/`_management` split). All four locale files carry the identical 575-key `analytics.*` set, the identical 13-key `nav.*` set, and the identical 13-key `nav_meta.*` set after the round.

**Implementation evidence:** `src/features/analytics/components/{AnalyticsChart,AnimatedMetric,AnalyticsShared}.tsx`, `src/features/analytics/components/AnalyticsChart.module.scss`, `src/features/analytics/components/chartTheme.ts`, `src/features/analytics/components/analyticsFormatting.ts`, `src/features/analytics/views/overview/{ActivityHeatmaps,OverviewKpis}.tsx`, `src/features/analytics/views/overview/overviewModel.ts`, `src/features/analytics/views/analysis/**`, `src/features/analytics/views/keys/keyRanking.ts`, `src/features/analytics/views/{KeysView,Analysis}.tsx` and `KeysView.module.scss`, `src/features/analytics/AnalyticsShell.tsx`, `src/components/ui/{DateRangePicker/index.tsx,RefreshButton.tsx,Eyebrow.tsx}`, `src/features/analytics/query.ts`, `src/features/analytics/views/viewer/viewerApi.ts`, `src/styles/themes.scss`, `package.json` (`echarts`), and `src/i18n/locales/{en,ru,zh-CN,zh-TW}.json`; tests: `tests/analyticsChart.test.ts`, `tests/analyticsOverview.test.ts`, `tests/analyticsAnalysis.test.ts`, `tests/analyticsViewerSecurity.test.ts`.

**Recorded validation:** `bun run verify` passes 4,171 tests (0 fail, 9 skip), ESLint, and `tsc && vite build`. On 2027-01-03 against live production data (30d/90d Overview and 30d/90d/365d Analysis), Pass 1 (`CanvasRenderer` + cached formatters + radar isolation) and Pass 2 (compositor CSS reveals on static canvas renders, shared lazy tooltip portal, `mergeUpdates` `replaceMerge`, viewport-gated chart init, shared `AnimatedMetric` ticker, and stable `ActivityHeatmaps` keys) improved Chromium Overview 7d→30d from 31.4 FPS (200 ms max frame, 105 canvas draws, 56 ZRender projection rebuilds) to 51.9–57.7 FPS (50.1 ms max frame, 7 canvas draws, 0 rebuilds; 4× CPU max frame 800 ms → 266–300 ms) and Analysis 7d→30d from 41.4 FPS (416.7 ms max frame, 6,645 `fillText` calls) to 59.6 FPS (49.9 ms max frame, 1 canvas draw, 17 `fillText` calls; 30d→90d 59.3 FPS / 66.7 ms max frame; 4× CPU 23.9 FPS / 1,616.6 ms max frame → 47.9 FPS / 249.9 ms max frame), with all 8 Analysis charts initializing cleanly on scroll (52.4 FPS, 8/8 non-blank canvases). Cross-browser verification against live prod data confirmed 0 console/page errors, working portaled tooltips, dark/light re-theming, and smooth transitions in Firefox (Overview 57.9 FPS / 83.5 ms max frame, Analysis 56.2 FPS / 116.7 ms max frame) and Linux WebKit (Overview 60.5 FPS / 50 ms max frame, Analysis 60.4 FPS / 121 ms max frame).

**Last updated:** 2027-01-03

### DL013 — Stable overview hover and Sunday-first activity cells

Overview sparklines keep explicit CSS-variable colors during ECharts emphasis, preventing hover from clearing the line and area. Their cursor stays default because they have no click action. KPI sparkline options request body-level placement, while `AnalyticsChart` adapts that request into a shared, ref-counted fixed portal clipped to the viewport. When a port does not supply a custom position, the adapter places the panel 20px above and right of the pointer, translates the viewport-clamped point back to chart-local coordinates for ECharts, and preserves custom positions. This keeps the panel outside the card's rounded `overflow: hidden` boundary without letting a hidden stale tooltip coordinate create page overflow after a resize.

The activity calendars use a CSS grid with Sunday in the first row. Grid cells and legend swatches share the same 12 × 12px border-box size, rounded corners, and color classes, with 3px gaps. Monday, Wednesday, and Friday labels mark their rows while Sunday remains first. Weekday and month labels follow the app locale. Transparent 15 × 15px cell hitboxes meet across the 3px gutters, keeping hover active between neighboring 12px squares. Hover outlines the cell and immediately shows a styled day-detail tooltip through a body portal, outside the scrolling card. The tooltip sits above and to the right of the pointer, clamped inside the viewport. Its persistent panel uses the ECharts 400ms transform and 200ms opacity transitions, disabled for reduced motion. It dismisses on pointer exit, scroll, resize, or Escape. The monthly text alternative and live readout remain available. On narrow screens, each calendar shows the most recent whole week columns that fit beside the fixed weekday labels. A ResizeObserver adjusts the visible window as card width changes; the newest date stays visible without horizontal scrolling. Wider cards reveal older weeks, up to the full year. Yearly totals and the accessible monthly table retain the complete activity range.

**Implementation evidence:** `src/features/analytics/views/overview/overviewModel.ts`, `src/features/analytics/views/overview/{OverviewKpis.tsx,ActivityHeatmaps.tsx,Overview.module.scss}`, `src/features/analytics/components/{AnalyticsChart.tsx,AnalyticsChart.module.scss}`; tests: `tests/analyticsOverview.test.ts`.

**Recorded validation:** `bun run verify` passes all 626 tests, lint, TypeScript compilation, and the production build. Chrome CDP checks against the running dev server and its mock data at 1440 × 900 and 390 × 844 confirm KPI tooltip panels are visible at desktop and mobile probe points, preserve the existing ECharts motion and placement, and do not add page overflow. The resize regression check records the prior 1,219px scroll width after a desktop hover and 382px after the fix at a 390px viewport. The same checks confirm visible sparklines on hover, default computed cursors, all rendered cells at 12 × 12px, Sunday-first placement, fixed weekday labels beside the responsive date window, and visible hover tooltips and cell outlines on both calendars. Pointer probes in horizontal and vertical gutters reproduce missing tooltips before the hitbox fix and pass afterward. The calendar test covers unsorted dates, missing days, and year boundaries.

**Last updated:** 2026-09-05

### DL014 — Free KPI tooltip positioning

The KPI option removes `confine: true`, which had constrained a 64px tooltip to the 32px sparkline canvas and placed it over the graph. The adapter supplies a typed default position callback only for portaled tooltips without a custom position. It uses the document client width and height so scrollbar space is excluded from the viewport bounds. It clamps the desired viewport coordinates, then converts them through the chart host rectangle back to the coordinates ECharts expects before it translates them into the fixed portal. The portal's `overflow: clip` remains in place for stale coordinates after resize. Heatmap options and behavior are unchanged.

**Implementation evidence:** `src/features/analytics/components/{AnalyticsChart.tsx,AnalyticsChart.module.scss}`, `src/features/analytics/views/overview/{overviewModel.ts,OverviewKpis.tsx}`; tests: `tests/analyticsOverview.test.ts`.

**Recorded validation:** Targeted Bun tests and TypeScript checks pass. The CDP mock check covers desktop/mobile left, middle, and right probes, viewport containment, no console errors, and no document overflow after resize. Full results are in `free-tooltip.md`.

Responsive calendar verification (2026-09-05): isolated Chrome CDP at 1440 × 900 shows the full 365-day range in each heatmap. At 390 × 844, each shows the latest 18 week columns, including the newest day, with no horizontal grid or page overflow. Resizing back restores the full year. Independent review confirmed the fixed weekday labels, month labels, square cells, touching hitboxes, and day tooltips.

**Last updated:** 2026-09-05

### DL015 — Global analytics refresh and scoped sidebar selection

Analytics Usage and Analytics Management register their active-page refresh coordinator with the existing global header refresh hook. The floating header button refreshes capabilities/readiness, the key catalog, and the active analytics tab; the duplicate shell refresh buttons are removed. Coordinator refreshes propagate request failures to the existing header error notification while preserving local error/retry state. Automatic loads remain nonthrowing, and an in-flight guard prevents duplicate analytics refresh batches. Loaded views stay mounted while capabilities refresh, avoiding a second automatic request batch after refresh completion. Existing status, last-updated text, retry handling, and page loading behavior remain. The analytics shell unregisters its header callback outside analytics routes.

Analytics sidebar group matching now first checks that the current path belongs to `/analytics`. This prevents the page mapper's Usage fallback from marking Usage active on unrelated routes such as AI Providers. Existing analytics aliases and history navigation retain the correct Usage or Management highlight.

**Implementation evidence:** `src/features/analytics/{AnalyticsShell.tsx,analyticsRefreshState.ts,useAnalyticsLoad.ts}`, `src/hooks/useHeaderRefresh.ts`, `src/components/layout/MainLayout.tsx`, `src/features/analytics/navigation.ts`; tests: `tests/analyticsRefresh.test.ts`, `tests/analyticsContracts.test.ts`.

**Recorded validation:** `bun run verify` passes 630 tests, lint, TypeScript, and production build; Go compile passes. Isolated Chrome CDP checks show the global button refreshes Usage queries or Management pricing, refreshes no hidden analytics data on AI Providers, and leaves only the current sidebar route active across aliases and browser history. Failure injection confirms the header shows a failure notification without success, preserves local error state, and restores Unavailable analytics to Ready after capabilities recover. Independent final review records one key read and three query POSTs per Usage refresh, with no duplicate remount batch, runtime exception, or unhandled rejection.

**Last updated:** 2026-09-05

### DL016 — Attempt history pages and analytics entrance motion

Attempt history renders at most 50 records per page using the shared Pagination control. Cursor fetches load later pages on demand, and range/filter changes or a global refresh reset the page. Export continues to cover the selected filtered dataset; the Export menu is wide enough for its labels. Button accepts a separate decorative icon slot, used by the Columns control to align its icon with the label.

Analytics workspaces use the dashboard-style entrance timing. ECharts defers its initial frame until the route layer is visible and replays entrance motion when the active tab returns, including charts mounted after loading skeletons. Activity heatmaps reveal cells in a radial wave from the visible grid's top-left, first empty and then colored by a second wave starting 150ms later. The waves overlap. Reduced motion shows the settled chart/grid state, and normal hover or responsive resizing does not restart the heatmap entrance.

The four requested Overview heading/description translation keys are present in English, Russian, Simplified Chinese, and Traditional Chinese. English follows each existing `t()` default. Pagination controls are localized in all four languages.

**Implementation evidence:** `src/features/analytics/views/Events.tsx`, `src/features/analytics/views/events/eventPagination.ts`, `src/components/ui/{Pagination.tsx,Button.tsx}`, `src/features/analytics/components/AnalyticsChart.tsx`, `src/features/analytics/views/overview/{ActivityHeatmaps.tsx,Overview.module.scss}`; tests: `tests/analyticsEventPagination.test.ts`.

**Recorded validation:** `bun run verify` passes 632 tests, lint, TypeScript, and the production build; Go compile and both repository diff checks pass. Isolated Chrome CDP checks cover desktop and 390px mobile pagination, full filtered export, untruncated menu labels, centered control icons, visible chart entrances, overlapping heatmap waves, and reduced-motion behavior. Pending heatmap cells remain hidden until the entrance starts to prevent a colored flash.

Independent final QA passed: page 2 → global refresh → page 1 → Next loads page 2 correctly; empty results hide pagination. A live heatmap timeline confirms pending cells remain invisible before the empty wave, the color wave overlaps it, and cells settle to their final colors.

**Last updated:** 2026-09-05

### DL017 — Keys ranking without duplicated detail views

The Keys tab contains only its sortable ranking/catalog table and mobile cards. Removed the embedded per-key Overview, Analysis, recent events, their requests, and the View details action column/buttons. Shared key filters still scope the dedicated Overview, Analysis, and Attempt history tabs. Removed unused detail styles and the obsolete action-column test.

**Implementation evidence:** `src/features/analytics/views/KeysView.tsx`, `src/features/analytics/views/keys/{keyRanking.ts,KeysView.module.scss}`; tests: `tests/analyticsKeysView.test.ts`.

**Recorded validation:** 631 tests, lint, TypeScript, production build, Go compile, and diff checks pass. Isolated Chrome CDP at 1440px and 390px confirms populated rankings, no detail sections/buttons, and no horizontal page overflow.

**Last updated:** 2026-09-05

### DL018 — Provider logos in Event filters

The Events provider dropdown and selected value display existing provider brand logos. Select options accept optional icons. The themed logo renderer is the standalone `ProviderLogo` with its own `ProviderLogo.module.scss`; upstream removed the provider category list that used to own those styles, so Events is now its only caller. Analytics provider aliases resolve to their matching brand; Antigravity uses its existing OAuth asset. Unknown custom providers retain their text labels.

**Implementation evidence:** `src/features/analytics/views/Events.tsx`, `src/components/ui/{Select.tsx,Select.module.scss}`, `src/features/providers/components/{ProviderLogo.tsx,ProviderLogo.module.scss}`.

**Recorded validation:** On 2026-11-26, the upstream sync at `3866a168` passes pinned Bun 1.4.3 `bun run verify` (tests, ESLint, TypeScript and the production build). The logo renderer compiles from its own stylesheet. Isolated Chrome CDP at 1440px/light and 390px/dark confirms every mock provider option has one visible, loaded logo. Frontend tests, lint, TypeScript, production build, Go compile, and diff checks pass.

**Last updated:** 2026-11-26

### DL019 — Preserve ECharts entrance on initial page load

AnalyticsChart skips ResizeObserver callbacks when the chart already matches its host dimensions. The observer sends an initial notification after registration; calling ECharts resize for that unchanged geometry cancelled the initial entrance animation. Actual size changes still resize the chart.

**Implementation evidence:** `src/features/analytics/components/AnalyticsChart.tsx`.

**Recorded validation:** An isolated Chrome CDP reload trace reproduced one rendered frame per sparkline before the fix and 52–53 frames afterward. At 390px all six SVG widths match their 292px hosts. Frontend verification passes 631 tests, lint, TypeScript, and build; Go compile and diff checks pass.

**Last updated:** 2026-09-05

### DL020 — Analytics card scroll reveals

Analytics view cards reuse the dashboard useRevealOnScroll hook through AnalyticsCard. Each card rises 24px and fades in over 450ms on first entering the viewport; reduced motion leaves cards visible. The shared Card accepts a DOM ref so the reveal adds no layout wrapper. Event detail sheets retain their existing entrance.

**Implementation evidence:** `src/features/analytics/components/AnalyticsCard.tsx`, `src/hooks/motion.ts`, `src/components/ui/Card.tsx`.

**Recorded validation:** Isolated Chrome CDP at 1440px and 390px confirms offscreen cards start transparent, reveal on scroll, and settle at opacity 1 with no transform. Reduced-motion emulation leaves zero hidden cards. All 631 tests, lint, TypeScript, production build, Go compile, and diff checks pass.

**Last updated:** 2026-09-05

### DL021 — Single analytics entrance after tab changes

Removed the superseded workspace-wide fade now that analytics cards reveal individually. The workspace animation started around 390ms into the cards' 450ms entrance on tab switches, causing the visible second fade. Card scroll reveals, route transitions, ECharts activation, and the heatmap ripple remain.

**Implementation evidence:** `src/features/analytics/{AnalyticsPage.tsx,Analytics.module.scss}`.

**Recorded validation:** Isolated Chrome CDP reproduced overlapping card/workspace starts before the fix and no workspace animation afterward. Desktop and 390px mobile scroll reveals still settle at opacity 1 with no transform. All 631 tests, lint, TypeScript, production build, Go compile, and diff checks pass.

**Last updated:** 2026-09-05

### DL022 — Coordinated analytics palettes

Categorical chart colors use consistent blue, emerald, violet, amber, and cyan roles with separate light/dark lightness and chroma. The palette is authored in OKLCH in Sass, gamut-mapped and rounded to legacy RGB during compilation so ECharts/ZRender gradients and animation need no runtime converter. Cost overlays and success/failure markers have separate readable colors. All three stacked-bar builders use card-colored 1px boundaries, keeping adjacent bands distinguishable without forcing alternating near-black and pastel fills.

Overview activity has its own blue volume ramp for light/white surfaces and clearer coral/amber/emerald health levels. Dark Token Activity, dark Request Health, and the Key × Model matrix ramp remain exactly unchanged. Palette tests compile real Sass, check perceptual category distances, graphical/text contrast, ordered volume ramps and empty cells, verify raw emitted values with ZRender, and pin preserved scales.

**Implementation evidence:** `src/styles/themes.scss`, `src/features/analytics/components/chartTheme.ts`, `src/features/analytics/views/analysis/{analysisModel.ts,useAnalysisPalette.ts}`; tests: `tests/analyticsPalette.test.ts`.

**Recorded validation:** `bun run verify` passes 644 tests, lint, TypeScript, and production build; Go compile and repository diff checks pass. Isolated Chrome CDP comparisons cover all Analysis cards and Overview heatmaps across light, white, and dark themes; mobile light/dark routes have no horizontal page overflow. Fresh independent review passes, including preservation and raw RGB compatibility.

**Last updated:** 2026-09-05

### DL023 — Analytics table controls and Quick Stats timing

Analytics Management uses the Lucide notebook-pen sidebar icon. Pricing rules and missing prices, provider summaries and credentials, and shared views render pages of at most 50 entries. Tables with actions keep the rightmost Action column visible while scrolling horizontally. Shared TablePagination provides localized page and row counts.

Model Cost Efficiency replaces the former efficiency list with a 10-row table containing model name, observed requests, token volume, and known price per million tokens. Each column is sortable. A case-insensitive substring search sits beside the card title and resets pagination. Existing cost calculation is reused, and labels are translated in all four locales.

Quick Stats sparklines run 15% faster: initial duration 870ms and update duration 435ms. Their initial starts are staggered by 70ms in DOM/display order so left-to-right, top-to-bottom entrances overlap. Reduced-motion and responsive resizing behavior remain.

**Implementation evidence:** `src/features/analytics/views/{Pricing.tsx,Providers.tsx,SharedViews.tsx}`, `src/features/analytics/components/TablePagination.tsx`, `src/features/analytics/views/analysis/{modelCostEfficiency.ts,CostInsights.tsx}`, `src/features/analytics/views/overview/OverviewKpis.tsx`, `src/components/ui/Table/Table.module.scss`; tests: `tests/analyticsTablePagination.test.ts`, `tests/analyticsAnalysis.test.ts`.

**Recorded validation:** `bun run verify` passes 646 tests, lint, TypeScript, and production build; Go compile and both diff checks pass. Live CDP checks confirm the Model Cost Efficiency 10-row limit, case-insensitive search, numeric sorting, mobile layout, and staggered Quick Stats frames. After the dev backend temporarily rate-limited fresh logins, isolated browser read fixtures verified all five management tables with 51 rows: 50 on page 1 and 1 on page 2, with mobile Action columns pinned within 0.5px of the scroll edge. Synchronous page clamps and a regression test prevent stale rows/ranges after a collection shrinks. Fresh independent review passes.

**Last updated:** 2026-09-05

### DL024 — Labeled API-key editor contract alignment

The API-key editor supports optional exact UTF-8 labels while keeping stable key IDs for identity and
operations. Display rows resolve their original server-side indexes, so blank or malformed entries do
not shift edit, delete, identity, or usage-limit actions. Label-only updates omit an unchanged limits
field. When a visible limit changes, the editor starts from the existing limits object and preserves
unknown extension fields. The API client retains null contract slots and the model-key hook filters them
only at its string boundary.

**Implementation evidence:** `src/features/config/components/blocks/apiKeyEditorUtils.ts`, `src/services/api/apiKeys.ts`. Tests: `tests/apiKeyContracts.test.ts`. `src/features/config/components/blocks/{ApiKeysCardEditor.tsx,apiKeyEditorUtils.ts,Blocks.module.scss}`, `src/utils/keyIdentity.ts`, `src/services/api/apiKeys.ts`, `src/types/apiKeys.ts`, `src/hooks/{useVisualConfig.ts,useApiKeysForModels.ts}`; tests: `tests/apiKeyContracts.test.ts`.

**Recorded validation:** On 2026-11-18, Original config indexes, exact labels, unchanged-limit omission and unknown limit-field preservation remain. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

**Last updated:** 2026-11-18

### DL025 — Searchable pricing catalog, manual overrides, and reprice preview

Pricing keeps discovered `models.dev` rows separate from manual overrides. Editing a discovered row
creates a management override, and removing an override sends only the remaining overrides so the
discovered rate returns. Provider-scoped model and alias matches remain distinct from global matches.

The page leads with a Missing prices card when usage has no matching price; each row's "Add price"
opens the editor prefilled with that provider and model. The rules card shows catalog source, sync
state, update and expiry times, rounding, and the unpriced-model count as one compact summary, with
the provenance and lazy-cache explanation behind an InfoTip. A toolbar searches model, alias,
provider, `provider/model`, and rule ID (every whitespace-separated term must match), filters by
source (all, overrides, catalog) and provider, and reports the visible count. Rows show the model ID
in monospace with the provider in its own muted column, so the two are not read as one string.

Reprice defaults to a preview. CPA reports, for dry runs and applied runs, the changed event count,
total cost before and after, and the largest provider/model/rule-transition groups. The panel shows
these as summary tiles and a before/after table with exact nano-USD differences, and offers "Apply
these changes" for the previewed range. An older CPA that reports only a matched count gets a short
upgrade note. An applied reprice reloads the pricing snapshot so Missing prices reflects new costs.

The first asynchronous catalog response is shown as a loading state and triggers at most twelve
one-second refreshes while `sync_state` is `refreshing`; polling stops after readiness, failure,
unmount, or the bounded attempt limit.

**Implementation evidence:** `src/features/analytics/views/{Pricing.tsx,Pricing.module.scss}`, `src/features/analytics/views/manage/pricingValidation.ts`, `src/types/analytics.ts`, `src/i18n/locales/**`; CPA `internal/cpauk/backend/reprice_diff.go`; tests: `tests/analyticsPricing.test.ts`.

**Recorded validation:** `bun test tests/analyticsPricing.test.ts`, locale parity, TypeScript, ESLint and the production build pass. At 390 px the page has no horizontal overflow, model IDs keep a 180 px column inside the horizontally scrolling table, and the catalog summary uses two columns. Against a local CPA with ClickHouse analytics and 559 catalog rules, the search "openai mini" returned 9 rows; "Add price" on an unpriced model saved a provider-scoped override; the preview reported 6 changing events and +$0.0018, applying wrote those costs, and a second preview reported no changes.

**Last updated:** 2026-12-11

### DL026 — Compact latency tiles and animated analysis metrics

Latency tiles use tighter spacing and larger values. The Sampled badge shares the label row and
aligns to the card's right edge. Mobile latency summary values are larger too.

Analysis card metrics reuse the dashboard's count-up hook through `AnimatedMetric`. Counters begin
when visible, preserve exact final values and locale formatting, and honor reduced motion. Coverage
includes cost totals and category amounts/shares, blended rate, latency summary values and sample
count, and Top Models totals/shares. ECharts, tooltips, model-efficiency tables, sample-browser rows,
and rank ordinals keep their existing rendering.

**Implementation evidence:** `src/features/analytics/views/analysis/{LatencyDiagnostics.tsx,CostInsights.tsx,Analysis.module.scss}`, `src/features/analytics/components/AnimatedMetric.tsx`; tests: `tests/analyticsAnalysis.test.ts`.

**Recorded validation:** `bun run verify` passed 651 tests, lint, TypeScript, and the production build.
Isolated Chrome CDP checks at desktop and 390px verified intermediate count-up frames on scroll,
exact final costs, percentages, durations and counts, and reduced motion without intermediate counts.
Latency values render at 22px on desktop and 20px on mobile with no horizontal page overflow.
A browser-only sampled-response fixture verified that the Sampled badge shares the label line and
aligns to its right edge; the override was removed after checking.

**Last updated:** 2026-09-07

### DL027 — Reject invalid management capabilities responses

The capabilities adapter rejects HTML and incomplete response objects before analytics consumes
them. A dev server's SPA fallback previously returned HTML with HTTP 200, which the client accepted
as capabilities and then crashed while reading `analytics.supported`. Invalid responses now use the
existing load-error path and explain that the API server URL must point to the management API.
The HTTP 404 fallback for older servers remains unchanged. A regression test covers the HTML response.
The diagnostic is translated into all four supported locales. Chrome CDP verified the default
same-origin login and populated Analysis route, plus a browser-intercepted HTML response producing
the diagnostic without an exception. The temporary development server forwards `/v0` and `/v1` to
the mock backend, so its default login address now serves the actual management API.

**Implementation evidence:** `src/services/api/capabilities.ts`, `src/features/analytics/AnalyticsPage.tsx`, `src/i18n/locales/**`; tests: `tests/analyticsCapabilities.test.ts`.

**Recorded validation:** `bun run verify` passed 652 tests, lint, TypeScript, and the production build; the CPA
compile check also passed.

**Last updated:** 2026-09-07

### DL028 — Animated overview and activity summaries

Overview KPI values, numeric details, daily averages, and the Token Activity and Request Health
summary strips reuse `AnimatedMetric`. The component lives under `features/analytics/components`
and is shared with Analysis. Values count up when visible and preserve their existing final
formatting, missing-value display, and reduced-motion behavior. Heatmap cells, tooltips, tables,
and descriptive range text retain their existing rendering. KPI sparkline entrance duration is
541ms; its update duration remains unchanged.

**Implementation evidence:** `src/features/analytics/components/AnimatedMetric.tsx`, `src/features/analytics/views/overview/{OverviewKpis.tsx,ActivityHeatmaps.tsx,overviewModel.ts,Overview.module.scss}`; tests: `tests/analyticsOverview.test.ts`.

**Recorded validation:** Chrome CDP checks at 1440px desktop and 390px mobile verified count-up frames, offscreen activation,
exact final costs/rates/averages, and reduced motion with no page overflow or console errors.
Fractional metrics use finer counter precision: RPM visibly counted from zero through 0.063 and
0.072 to 0.073, while request counts remained integers.

**Last updated:** 2026-09-07

### DL029 — Filter Usage Distribution by token category

The Usage Distribution legend uses keyboard-accessible toggle buttons with pressed states. Hidden
categories are muted and contribute zero to the stacked bars; bar-end labels show the visible sum,
rounded down so a bar never claims an axis value it does not reach, including zero when every
category is off. Selections persist across distribution dimension tabs.
Filtered tooltips show selected category counts and distinguish Displayed tokens from the full
Total tokens. Original cost, requests, and overall token share remain available for context.
Axis labels fit within their left gutter and truncate long names with ellipses instead of clipping
their prefixes.

**Implementation evidence:** `src/features/analytics/views/analysis/{UsageDistribution.tsx,analysisModel.ts,Analysis.module.scss}`, `src/features/analytics/components/analyticsFormatting.ts`; tests: `tests/analyticsAnalysis.test.ts`, `tests/analyticsContracts.test.ts`.

**Recorded validation:** `bun run verify` passed 654 tests, lint, TypeScript, and the production
build. Chrome CDP verified mouse, keyboard and mobile touch toggles, filtered tooltip totals, hiding
the last category, all-off/re-enable behavior, and selection retention across dimension tabs.

**Last updated:** 2026-10-30

### DL030 — Readable analytics chart labels and token breakdowns

Usage Distribution and Key × Model Heatmap axes display a configured key label or fall back to the
short key ID. Tooltips retain the label and short ID together. Usage Distribution adds a wrapping
color legend and tooltip counts for input, output, cache read, cache creation, and reasoning tokens.
The counts use the same mutually exclusive categories as the stacked bars and reuse existing
translations and palette colors.

Heatmap model headers truncate with ellipses within their column width instead of hiding overlapping
names. Width follows the chart container, including after analytics data loads and when it resizes.
Cell tooltips retain the full model name.

**Implementation evidence:** `src/features/analytics/views/analysis/{UsageDistribution.tsx,KeyModelHeatmap.tsx,analysisModel.ts,Analysis.module.scss}`; tests: `tests/analyticsAnalysis.test.ts`.

**Recorded validation:** `bun run verify` passed 651 tests, lint, TypeScript, and the production build. The CPA
server compile check and both repository diff checks passed.
Isolated Chrome CDP checks on 2026-09-07 verified desktop and 390px mobile layouts against the copied
main-worktree mock data, including a cold mobile login. Named keys showed labels on axes and both
identifiers in tooltips; unnamed keys retained short IDs. All selected model headers stayed visible,
the legend wrapped without horizontal overflow, and tooltip category counts matched the bars.

**Last updated:** 2026-09-07

### DL031 — One-minute analytics refresh

A shared one-minute refresh coordinator updates visible analytics, respects Retry-After, skips
hidden documents, and avoids overlapping refreshes. Queries resolve rolling ranges at request time.
Current chart data and selections remain while refreshing. In-flight request deduplication is scoped
to the active query generation so StrictMode and filter changes cannot leave a stale loading state.

**Implementation evidence:** `src/features/analytics/{analyticsRefreshState.ts,useAnalyticsLoad.ts,AnalyticsShell.tsx,AnalyticsFilterProvider.tsx,query.ts}`; tests: `tests/analyticsRefresh.test.ts`.

**Recorded validation:** Nine refresh and shell tests pass. Isolated browser checks reproduced and verified
StrictMode completion, newest-filter responses, and same-query refresh deduplication.

**Last updated:** 2026-09-08

### DL032 — Cost and timing radar analytics

Cost Breakdown and Usage Distribution share a row at the existing desktop breakpoint. The cost
radar uses a four-axis diamond, category-colored gradients that fade toward the center, and
clockwise staggered growth with synchronized currency labels. Totals and category details remain.
Latency Diagnostics pairs its scatter plot with a timing radar. A shared segmented control selects
p95, maximum, or median for both charts without replacing their ECharts instances. Missing timing
stays unavailable and renders as partial spokes instead of invented zero values. All timing axes
share one millisecond scale. Model efficiency includes each cost component and its dimmed share;
numeric column headers align with values. Token-chart tooltips distinguish dashed requests from
solid cost lines. The key-model heatmap switches between tokens, cost, and observed generation time.

**Implementation evidence:** `src/features/analytics/views/analysis/{CostRadar.tsx,LatencyDiagnostics.tsx,KeyModelHeatmap.tsx,CostInsights.tsx,analysisModel.ts,Analysis.module.scss}`, `src/features/analytics/components/AnalyticsSegmented.tsx`, `src/types/analytics.ts`; tests: `tests/analyticsAnalysis.test.ts`.

**Recorded validation:** `bun run verify` passed 670 tests, ESLint, TypeScript, and the production build.
Isolated Chrome CDP checks at 1440px and 390px verified colored gradients, staggered currency
values, unclipped mobile timing labels, persistent chart instances across modes, explicit unavailable
heatmap cells, and dashed/solid tooltip markers. Full timing data was checked using a browser-only
fixture; the normal historical mock dataset correctly leaves missing timing unavailable.

**Last updated:** 2026-09-08

### DL033 — Processing totals, comparisons, and lifetime key activity

Quick Stats includes accumulated processing time beside the narrower Daily Average card. Its
breakdown distinguishes missing observations from measured zero and explains coverage in upstream
attempts. Each metric has at least seven range-specific comparisons, with estimates, constants,
and substituted calculations available on hover, keyboard focus, or touch. All four locales are
included. Accumulated durations use readable time units.
The key catalog adds the top model and its token count, observed generation time, and requests.
Config indexes precede lifetime first/last activity at the right edge. Dates show relative time and
a full date in the client browser's timezone. Configured keys show Active for activity in the last
five minutes and Idle otherwise. Column help and mobile cards describe the same metrics.

**Implementation evidence:** `src/features/analytics/views/overview/{OverviewKpis.tsx,comparisonModel.ts,ComparisonNote.tsx,Overview.module.scss}`, `src/features/analytics/views/KeysView.tsx`, `src/features/analytics/views/keys/keyRanking.ts`; tests: `tests/analyticsOverview.test.ts`, `tests/analyticsKeysView.test.ts`.

**Recorded validation:** `bun run verify` passed 670 tests, ESLint, TypeScript, and the production build.
Isolated Chrome CDP checked desktop/mobile Overview and Keys, whole-phrase hover, first-tap
tooltips constrained to the mobile viewport, the two-column Daily Average layout, and lifetime
dates in America/New_York. There was no page overflow or console error. A full one-minute
refresh cycle fetched the visible queries without replacing chart instances or mode selections.

**Last updated:** 2026-09-08

### DL034 — Shared segmented controls, table sorting, and custom tooltips

Auth Files and analytics use one SegmentedControl extracted from the Auth Files toolbar, retaining
its pill shape, active styling, and problem-state color. SortableTableHead now lives with the shared
Table component. Numeric headers place the arrow before their label and text headers place it after;
the key catalog uses the same styled control instead of unstyled native buttons.
A root TooltipProvider converts native title hints into custom panels using the ECharts tooltip
tokens. It supports dynamically updated and removed hints, viewport placement, keyboard focus,
Escape dismissal, and touch. Title-only icon controls retain accessible names. Existing custom
panels use the same colors, border, radius, and padding. Touch release does not dismiss a tapped hint.

Explicit Tooltip/InfoTip triggers and automatic title promotion share one open-tooltip coordinator in `activeTooltip.ts` and one skin using the fork ECharts tooltip tokens. Opening either trigger closes the other panel. Both use a 320px maximum width; automatic dynamic-title synchronization, focus, Escape and touch behavior remain available.

**Implementation evidence:** `src/components/ui/SegmentedControl.tsx`, `src/components/ui/SegmentedControl.module.scss`, `src/components/ui/Table/{SortableTableHead.tsx,SortableTableHead.module.scss}`, `src/components/ui/Tooltip/{index.ts,Tooltip.tsx,TooltipProvider.tsx,activeTooltip.ts,Tooltip.module.scss,TooltipProvider.module.scss}`, `src/App.tsx`, `src/features/analytics/views/KeysView.tsx`; tests: `tests/analyticsKeysView.test.ts`, `tests/tooltipProvider.test.ts`.

**Recorded validation:** Cross-trigger regression `tests/tooltipProvider.test.ts` verifies one open explicit/automatic panel and shared styling. After the coordinator repair, 3,539 tests, lint and the production build pass.

**Last updated:** 2026-11-18

### DL035 — Full-width metric trends and compact processing totals

Quick Stats trends extend to the card's left, right, and bottom edges, retaining their content gap
and using a taller plotting area. Processing time uses the metric-card hierarchy with accumulated
E2E as its primary value and ECharts timing bars below. It precedes Daily average, which spans two
columns; both cards fill their tracks and share a height. Coverage stays in the comparison tooltip.
The separate How we compare section is removed, and relevant scale assumptions appear with the
comparison that uses them. Existing worktree spacing edits are retained.

**Implementation evidence:** `src/features/analytics/views/overview/{OverviewKpis.tsx,Overview.module.scss,comparisonModel.ts,overviewModel.ts,ComparisonNote.tsx}`; tests: `tests/analyticsOverview.test.ts`.

**Recorded validation:** The 673-test full verification passes. Desktop browser measurements confirm both
summary cards fill their tracks, with widths of about 369 and 749 pixels and equal 306-pixel heights
at a 1440-pixel viewport. The KPI plots meet the card edges, and comparison explanations remain
available through hover, keyboard focus, and touch. All four locales include the relevant scales.

**Last updated:** 2026-09-08

### DL036 — Compact analysis cards and visible radar animation

Cost Breakdown places totals and its category list beside the radar when the card has enough
internal width, with a smaller blended-rate gap. Container sizing preserves the existing viewport
breakpoint and avoids overflow at intermediate widths. Cost Breakdown and Usage Distribution fill
the same row height. Both radars use more noticeable clockwise axis delays; currency values follow
the cost geometry. Latency animation begins when visible, honors reduced motion, and correctly
starts after an empty range becomes populated. Every latency summary metric has a short custom
measurement explanation. Every model-efficiency column sorts through the shared table header.
Refresh states retain their spinner without dimming cards or covering charts with a translucent fill.

**Implementation evidence:** `src/features/analytics/views/analysis/{CostInsights.tsx,CostRadar.tsx,LatencyDiagnostics.tsx,modelCostEfficiency.ts,Analysis.module.scss}`, `src/features/analytics/components/AnalyticsChart.tsx`, `src/features/analytics/views/analysis/UsageDistribution.tsx`, `src/features/analytics/AnalyticsShell.tsx`; tests: `tests/analyticsAnalysis.test.ts`.

**Recorded validation:** `bun run verify` passes 673 tests, lint, TypeScript, and production build. Browser checks
at 390, 1024, and 1440 pixels show no page overflow; paired analysis cards have equal heights.
All added cost sorts reorder displayed rows. Focus opens the latency metric explanations. An isolated
actual-component probe changes empty timing data to populated data and verifies both chart hosts
appear with final 10-second E2E and 1-second TTFT values. Radar order and all cost sort keys have
focused regression coverage.

Usage Distribution displays the eight highest-token items in each dimension. Token shares retain
the denominator of all returned rows, so limiting the visible list does not inflate percentages.

Full-width metric trends clip their contents to the card’s inherited bottom corner radii,
preventing chart fills from extending beyond the rounded card edge.

Processing Time keeps its accumulated E2E value, comparison, and timing details without a chart.
Removed the unused bar-chart helper and styles. Validation: `bun run verify` passes 672 tests,
lint, TypeScript, and build; desktop and mobile browser checks show the summary without chart
hosts or page overflow.

Manual header refresh restores the previous 58% content opacity while automatic refresh keeps
cards fully visible. The analytics status shows a spinner and Refreshing text during refresh
instead of reverting to a skeleton. Initial capability loading retains its placeholder.
Browser checks at desktop and mobile widths confirm manual opacity 0.58 and automatic opacity 1;
mobile checks also confirm the Refreshing status without a skeleton for both triggers.

Latency radar geometry uses a shared log10 millisecond scale across all axes and modes.
Values at or below 1 ms map to the center; missing values remain unavailable. Tooltips and
partial-radar numeric labels retain the original duration values.

Fable supplied replacement TPM comparisons for tweets, days of talking, and English Wikipedias
per day, plus a cache déjà vu comparison. Formula tooltips and all four locales match the new
references. The Super Bowl cost band starts at 25 million USD. Usage Distribution and
Key × Model Heatmap use underlined tab controls
with keyboard navigation and labelled panels; other segmented controls retain their appearance.
Validation: 673 tests, lint, TypeScript, and production build pass. Isolated browser checks at
1440 and 390 pixels confirm both tablists switch with arrow keys, focus the selected tab,
reference the active panel, and introduce no page overflow or console errors.

Usage Distribution replays its 600 ms bar entry animation when its dimension changes. The chart
instance stays mounted and reduced-motion preferences suppress the replay. Validation: 673 tests,
lint, TypeScript, and build pass; browser sampling confirms changing animation frames and an
unchanged ECharts instance after switching modes, with no console errors.

Key usage catalog cells align vertically at their centers. Active key badges use the success
color and deleted keys use the error color. Every key status has a localized explanatory
custom tooltip, and the Status column tooltip describes configuration, recent use, and history.

Keys places Last activity before First activity in the desktop table and mobile cards.
Each header, sort action, and lifetime timestamp remains associated with its activity field.
Validation: all 2,126 tests, ESLint, TypeScript, and the production build pass. Desktop and
mobile Chrome CDP checks confirm the order, matching timestamp values, working sorts in both
directions, and no page overflow or browser errors.

Usage Distribution now retains all dimension series and switches their visibility through a
hidden legend using merged ECharts updates. Stable category labels prevent unrelated renders
from replacing options. The chart reserves the largest dimension's height so resize does not
cancel the transition. This supersedes the dimension-triggered clear-and-replay behavior above.
Browser frame sampling confirms a continuous transition and the same ECharts instance.

The near-total cache comparison and tooltip use the EUV lithography analogy in all four locales,
matching the comparison model fallback.

Usage replaces the generic car comparison with three bands: Ford Mustang GT from 48,000 to
250,000 USD, Porsche 911 GT3 RS from 250,000 to 520,000 USD, and Lamborghini Aventador SVJ
from 520,000 to 1 million USD, with exclusive upper bounds. Their comparison prices are
48,000, 250,000, and 520,000 USD. Explanations in all six locales disclose the model year and
US MSRP basis: the [2025 Mustang GT starts at 46,560 USD](https://www.ford.com/build-price/mustang/2025/choose-model),
the [2025 GT3 RS at 241,300 USD](https://newsroom.porsche.com/en_US/2024/products/porsche-new-911-world-premiere-hybrid-36337.html),
and the [2019 Aventador SVJ launched at 517,770 USD](https://preview.thenewsmarket.com/Previews/lamb/DocumentAssets/518301.pdf).
The Aventador comparison uses its historical launch price.

Below the car bands, the generic laptop comparison is replaced by five named purchases:
iPhone 17 Pro 256GB from 1,000 to 4,000 USD, Apple Vision Pro from 4,000 to 10,000 USD,
Rolex Submariner from 10,000 to 17,000 USD, NVIDIA RTX PRO 6000 Blackwell from 17,000 to
37,000 USD, and Tesla Model 3 RWD from 37,000 to 48,000 USD, with exclusive upper bounds.
The divisors match the bands' lower bounds. All six locales disclose the dated source prices
behind these illustrative benchmarks: the [iPhone's 2025 US launch price of 1,099 USD](https://www.apple.com/newsroom/2025/09/apple-unveils-iphone-17-pro-and-iphone-17-pro-max/),
the [256GB M5 Vision Pro's 2025 US launch price of 3,499 USD](https://www.apple.com/newsroom/2025/10/apple-vision-pro-upgraded-with-the-m5-chip-and-dual-knit-band/),
the [steel Submariner reference 124060 at 10,050 USD](https://www.rolex.com/en-us/watches/submariner/m124060-0001),
the [RTX PRO 6000 Blackwell Workstation Edition at 16,000 USD](https://marketplace.nvidia.com/en-us/enterprise/laptops-workstations/nvidia-rtx-pro-6000-blackwell-workstation-edition/),
and the [Model 3 RWD vehicle price of 36,990 USD before destination and order fees](https://www.tesla.com/en_US/model3/design).
The last three prices were checked in October 2026. The Mustang band's 48,000 USD boundary
is preserved.

The preceding 200 USD to 1,000 USD band compares LEGO DeLorean sets instead of AI subscription
months. It uses the [LEGO Back to the Future Time Machine set 10300 at 199.99 USD](https://www.lego.com/en-us/product/back-to-the-future-time-machine-10300),
checked in October 2026, rounded to 200 USD per set. All six locales include the set and price
explanation; the formula remains `d / 200 USD` with a count of sets.

The generic private-jet comparison is replaced by Gravity Jet Suits from 1 million to
2.5 million USD, Princess F55 yachts from 2.5 million to 15 million USD, and estimated F1-car
builds from 15 million to 25 million USD, with exclusive upper bounds. Their divisors are
500,000 USD, 2.5 million USD, and 15 million USD. The jet-suit benchmark rounds the
[historical 2018 price of about 440,000 USD](https://time.com/collections/best-inventions-2018/5454241/gravity-jet-suit/).
The yacht benchmark rounds [HMY's asking price of 2,499,000 USD for a 2022 Princess F55](https://www.hmy.com/yachts-for-sale/50-to-59-feet?hmy_page=2&page=3),
checked in October 2026; it is a pre-owned listing, not a new-yacht MSRP.

The F1 tooltip shows a partial breakdown of [published 2024 estimates](https://www.themanual.com/auto/how-much-does-a-formula-1-car-cost/):
hybrid power unit 10.3 to 10.6 million USD, chassis 600,000 to 650,000 USD, gearbox
350,000 USD, front and rear wings 250,000 USD, and steering wheel 50,000 USD. The 15 million
USD total is an illustrative benchmark; the selected parts are not a complete bill, and
research, development, and season operations are excluded. All six locales disclose this
scope, and tooltip explanations preserve line breaks for the breakdown.

Super Bowl airtime covers only 25 million to 30 million USD. Three military-aircraft bands
follow: AH-64E Apache from 30 million to 40 million USD, MQ-9A Reaper from 40 million to
60 million USD, and F/A-18E/F Super Hornet from 60 million to 70 million USD, with exclusive
upper bounds. Their divisors are 35 million, 50 million, and 67 million USD respectively.
All six locales disclose the price basis: the [DoD FY2022 Apache unit estimate of 35.69 million USD](https://prhome.defense.gov/Portals/52/Documents/MRA_Docs/RI/FY23%20National%20Guard%20and%20Reserve%20Equipment%20Report%20with%20cover.pdf),
the [2026 CRS report quoting up to 50 million USD for a Reaper depending on its sensors](https://www.everycrsreport.com/reports/IF13318.html),
and the [Navy Super Hornet unit cost of 67.4 million USD in FY2021 dollars](https://www.navair.navy.mil/product/FA-18EF-Super-Hornet).
The Reaper comparison explicitly uses an upper-end, sensor-heavy example. The Falcon 9 band
still begins at 70 million USD.

Processing-time comparisons shorten the work-week band to 14 through 88 Earth days. Mercury
years cover 88 through 210 Earth days, followed by one-way Mars trips from 210 Earth days
through one Julian Earth year, with exclusive upper bounds. A Mercury year uses 88 Earth days
or 7,603,200 seconds, following [NASA's orbital-period description](https://science.nasa.gov/Mercury/).
A Mars trip uses 210 Earth days or 18,144,000 seconds, a rounded seven-month benchmark based
on the [NASA Perseverance cruise](https://science.nasa.gov/resource/nasas-perseverance-rover-lands-successfully-on-mars/).
All six locales explain the favorable launch window and trajectory dependence; the benchmark
uses a representative cruise duration. Earth-year and career comparisons retain their scales.

Comparison explanations choose the space above or below their trigger and scroll when needed
to stay within the viewport. Pointer, focus, and touch state control visibility, so Escape
dismisses a panel while its trigger remains focused. F1 explanations preserve line breaks.

`bun run verify` with Bun 1.3.14 passes all 2,126 tests, ESLint, TypeScript, and
the production build. Regressions cover the cost and processing boundaries, formulas, all
six locales, F1 breakdown, and Reaper price qualification. Chrome CDP verifies 48 production
UI cases with sample API responses at 1440 and 390 pixels, including the F1 breakdown in all
six languages, with no clipped copy, viewport overflow, or browser errors. Focus, Escape
dismissal after the fade transition, and touch explanations pass. A pre-existing Claude
usage-rendering test now pins its fixture clock so its reset label stays deterministic.

**Last updated:** 2026-10-26

### DL037 — Per-hop event detail sheet with request-path timeline and timing graph

The analytics event detail sheet keeps every field the previous sheet showed and adds the four
CPA hops. `src/types/analytics.ts` gains nullable, additive fields for the client request
(`client_method`, `client_path`, `received_at`), the upstream request (`upstream_method`,
`upstream_url`, `upstream_sent_at`), the provider response (`upstream_status_code` on success,
`upstream_usage_raw`, `upstream_error_body`), and the CPA response (`proxy_status_code`,
`proxy_error`, `responded_at`). Every field may be null for events recorded before the upgrade.

`eventDiagnostics.ts` holds the React- and i18n-free derivations. `buildEventTimeline` marks the
failure point across Client, CPA, Provider, CPA: a failure before dispatch fails the CPA
node, a provider error status fails the Provider node, and a broken relay after a usable upstream
response fails the return CPA node. Steps after the failure are `skipped`; steps CPA never recorded
stay `unknown` rather than being guessed. `buildEventTiming` derives Routing, Provider, and
Generation on one latency scale plus a Total, leaving unrecorded segments null instead of
back-filling. A minimal JSON tokenizer highlights the stored provider usage node read-only, and raw
provider error and CPA error bodies render in collapsible copyable blocks.

The sheet stays utilitarian and dense: a status strip, a four-node request-path timeline with
green complete, red failed, grey never reached, and dashed unknown states, a timing bar graph with
a provider status pill and an inline "N tokens - X tok/s" generation label, four hop sections as
two-column definition lists with the failed hop flagged and expanded, and the existing tokens and
cost rows. Timeline nodes are keyboard focusable and reuse the shared tooltip that promotes the
`title` attribute, so hover and focus both surface a timestamp and one-line summary. The timeline
wraps to vertical on mobile. All new strings resolve through i18n with defaults in English, Russian,
Simplified Chinese, and Traditional Chinese.

Header diagnostics add four collapsed accordions for Client → CPA, CPA → Provider,
Provider → CPA, and CPA → Client. Full-access sessions fetch each header set on expansion
or hover/focus prefetch, with pending-read deduplication, retry, and connection-change cleanup.
Prefetch leaves the accordion collapsed and header values absent from the DOM. Header lines
are syntax-highlighted with the raw-JSON token colors (name, separator, value), while the copy
action still yields plain `Name: value` text. Copyable headers preserve repeated values and
CPA's credential masking; upstream blocks identify
dispatches by index, URL, and time and explicitly cover all HTTP dispatches for the proxy
request. WebSocket request information is omitted, and missing captures show an empty state.
All seven locales include the labels and states. `EventHeaders.tsx` reuses the shared
Collapsible; interaction regressions live in `tests/analyticsEventHeaders.test.ts`.

Header validation: Bun 1.4.3 `bun run verify` passes 3,172 tests, ESLint, TypeScript, and the
production single-file build. Highlighted header blocks were inspected against a live CPA in light
and dark themes at 1440px. Browser checks at 1440×1050 and 390×844 confirm no eager reads,
four collapsed hover prefetches without rendered values, hover/open deduplication, repeated
values, masked credentials, keyboard focus/Enter, and no viewport overflow or page errors.
A real CPA HTTP request through a test upstream and ClickHouse returns all four header sets
with request logging off; SQL confirms header-only retention and zero request/response body bytes.

**Implementation evidence:** `src/features/analytics/views/events/EventDetailSheet.tsx`, `src/features/analytics/views/events/EventDetailParts.tsx`, `src/features/analytics/views/events/EventTimeline.tsx`, `src/features/analytics/views/events/EventTimingGraph.tsx`, `src/features/analytics/views/events/eventDiagnostics.ts`, `src/features/analytics/views/events/EventDetail.module.scss`, `src/types/analytics.ts`, `src/i18n/locales/{en,ru,zh-CN,zh-TW}.json`, `tests/analyticsEventDiagnostics.test.ts`.

**Recorded validation:** `bun run verify` passes 689 tests, lint, TypeScript, and the production build.
`analyticsEventDiagnostics.test.ts` covers success with every field, a provider 429, a CPA-side
failure without `upstream_sent_at`, a mid-stream failure after a 200, and a legacy event with no
new fields, plus the timing and raw-payload helpers. Isolated CDP browser checks at 1440x900 and
390x844 in light and dark, with event-detail fixtures injected through the Fetch domain over a
legacy backend, confirm the failed provider node, the timing pill and muted "not recorded" rows,
the all-green success path with the generation label, keyboard-focus tooltips, and no overflow or
overlap.

Event detail follow-up: the timeline ends at CPA, where the recorded response status and timestamp
are shown, including error statuses after an earlier failure. There is no inferred client delivery
node. Fact grids clip the first row divider at their top edge across responsive column counts and
full-width facts, avoiding a second line below section headings.

Follow-up validation: 689 tests, lint, TypeScript, and the production build pass. Isolated Chrome
CDP checks against the dev server on port 18527 at 1440x900 and 390x844 in light and dark themes
confirm four timeline nodes, CPA status 200/429 on the final node, the first fact-row divider
clipped, and no horizontal overflow. The CPA server compile check also passes.

Audit corrections: event details read CPA's `upstream_usage_raw` field directly. Timing totals
prefer the recorded arrival-to-response span, including routing, and fall back to attempt latency
for legacy events. Regression coverage checks the API field name and routing-inclusive total.

Audit-fix validation: `bun run verify` passes 691 tests, lint, TypeScript, and the production
build. Isolated Chrome CDP checks at 1440x900 and 390x844 confirm the raw provider payload
renders and a 3.47-second arrival-to-response span displays as 3.5 seconds, rather than the
3.29-second attempt latency. Neither viewport has horizontal overflow. CPA compiles.

**Last updated:** 2026-11-18

### DL038 — Observed timing descriptions and zero-request chart behavior

CPAUK's latency metrics now describe locally measured dispatch-to-first-substantive-token and
dispatch-to-response intervals. The latter ends at HTTP response headers or the first application
response frame on supported WebSocket transports, including network and provider waiting time.
The hints in all four locales distinguish these observations from provider-reported timestamps.
Existing TTFT behavior is unchanged; unobserved historical measurements remain unavailable.

Key × Model Heatmap intersections with no requests display zero, including generation time.
Populated cells retain the existing handling of missing measurements and known costs.
The Cost Breakdown radar uses a shifted log10 USD scale with a positive floor below the smallest
positive amount. Zero remains at the center, and tooltips continue to show raw USD amounts and
percentages. Cost and Latency Diagnostics radar tooltip titles both end with `(log10)`.

**Implementation evidence:** `src/features/analytics/views/analysis/analysisModel.ts`, `src/features/analytics/views/analysis/{KeyModelHeatmap.tsx,CostRadar.tsx,LatencyDiagnostics.tsx}`, `src/i18n/locales/**`; tests: `tests/analyticsAnalysis.test.ts`.

**Recorded validation:** `bun run verify` passes 710 tests, lint, TypeScript, and production build; the scoped
Impeccable detector reports no findings. Independent Chrome CDP checks at desktop and 390px
mobile verify no-request cells show 0 tokens/0 ms, requested missing generation stays Unavailable,
sub-dollar costs occupy equal log-decade intervals, and both radar tooltips contain `(log10)`.
The existing dev UI displays all timing values from a newly built isolated CPA backend after an
actual streamed request, without console errors or horizontal overflow. QA stopped its temporary
backend/mock and disposed only its isolated browser contexts.

**Last updated:** 2026-09-09

### DL039 — Separate event timing phases

The event detail timing chart separates Routing, Provider ACK, Waiting, and Generation.
Routing uses CPA's measured `routing_time_ms` before the first provider dispatch. Provider ACK
uses `provider_latency_ms`, from the current dispatch to response headers or the first request
response frame. Waiting subtracts ACK from local `first_token_latency_ms`, and Generation uses
the first-to-last substantive-token duration. Current dispatch timestamps position provider
phases, leaving retry intervals unassigned rather than attributing them to routing.

Focusable phase tooltips in all four locales explain the boundaries. Waiting refers to CPA's
local first-token interval as TTFT; queueing, prefill and cache work are possible contributors,
not separately observed stages. No provider-reported duration replaces the local timeline.
Missing or inconsistent observations do not create fabricated bars, and zero generation duration
does not produce infinite throughput.

**Implementation evidence:** `src/features/analytics/views/events/{eventDiagnostics.ts,EventTimingGraph.tsx,EventDetailSheet.tsx,EventDetail.module.scss}`, `src/i18n/locales/**`; tests: `tests/analyticsEventDiagnostics.test.ts`.

**Recorded validation:** 714 frontend tests, lint, TypeScript, and production build pass. Independent Chrome
CDP verification at 1440x1050 and 390x844 uses an event from a fresh CPA instance and real local
stream: Routing 0 ms, Provider ACK 121 ms, Waiting 260 ms, Generation 80 ms. Mouse, keyboard
focus and touch show the explanations with the final TTFT wording. Missing-position fixtures
retain measured durations and omit only bars; neither viewport has overflow or console errors.
QA disposed its browser contexts and stopped its temporary servers.

**Last updated:** 2026-09-09

### DL040 — Credential filenames in event details

The event detail Credential field uses the authenticated API's `credential_filename`
when available, matching the filename users manage in Auth Files. Missing or deleted
credentials retain the shortened ID fallback. No extra credential catalog request is made.

**Implementation evidence:** `src/features/analytics/views/events/EventDetailSheet.tsx`, `src/types/analytics.ts`; tests: `tests/analyticsEventDiagnostics.test.ts`.

**Recorded validation:** `bun run verify` passes 715 tests, lint, TypeScript, and the production
build. Isolated desktop/mobile Chrome CDP fixtures verify the filename and a roughly
39 KiB raw generation payload without horizontal page overflow.

**Last updated:** 2026-09-09

### DL041 — Event detail latency boundaries

The event detail sheet now shows three distinct latency measurements: strict `Latency` from
provider dispatch to CPA's first substantive token (`first_token_latency_ms`), `Provider latency`
from dispatch to provider acknowledgement (`provider_latency_ms`), and the existing `E2E latency`
from the recorded request start through the response (`latency_ms`). The new measurements reuse
the localized Analytics labels and boundary definitions. Missing values show the localized
unavailable text, while measured zero values remain visible as `0 ms`.

**Implementation evidence:** `src/features/analytics/views/events/{EventDetailSheet.tsx,EventDetailParts.tsx}`, `src/features/analytics/views/analysis/analysisModel.ts`, `src/types/analytics.ts`, `src/i18n/locales/**`; tests: `tests/analyticsEventDiagnostics.test.ts`, `tests/analyticsAnalysis.test.ts`.

**Recorded validation:** `bun run verify` passes 718 tests, lint, TypeScript, and the production build.
Focused SSR coverage includes zero and missing measurements. Isolated Chrome CDP checks at
1440x1050 and 390x844 show the three labels and live values without horizontal overflow or
browser errors; the new fact tooltips expose their dispatch boundary definitions.

The token breakdown also shows localized `Unclassified` tokens using the authoritative total
minus normalized input and output counts, clamped at zero. This preserves total-only and Claude
style partial usage without repairing historical events.

**Last updated:** 2026-09-09

### DL042 — Shared event throughput calculation

Event tables and detail timing charts render one CPA-derived throughput. A recorded generation
interval below eight percent of the pre-generation wait is not physically reachable, so CPA
publishes `output tokens / (provider_latency_ms + wait + generation_time_ms - median provider
latency)` for those events instead, where the wait is the first-token latency minus the
acknowledgement and the median is that credential's own provider acknowledgement over the trailing
day. The estimate stays unavailable without a usable acknowledgement, a credential baseline, or a
positive span; events that keep a plausible generation interval report their measured rate.

The panel no longer derives throughput itself. It renders `tokens_per_second`, marks
`speed_estimated` with the compact localized `EST` badge, and shows `Unavailable` when the server
publishes no rate, so the table and the detail chart cannot disagree. A server that predates the
field publishes nothing and the column stays unavailable instead of falling back to a local guess.

**Implementation evidence:** `src/features/analytics/views/events/{eventDiagnostics.ts,EventTimingGraph.tsx,EventDetailSheet.tsx}`, `src/features/analytics/views/Events.tsx`, `src/types/analytics.ts`; tests: `tests/analyticsEvents.test.ts`, `tests/analyticsEventDiagnostics.test.ts`.

**Recorded validation:** Focused speed tests cover the measured rate, the estimate label, a null rate, and
servers that publish no field, and the event diagnostics tests render the published estimate.
`bun run verify` passes the full suite, lint, TypeScript, and the production build.

**Last updated:** 2026-09-16

### DL043 — Credential labels, catalog-bound pricing, and Z.AI usage windows

Provider forms accept an optional `label` on every API-key entry (Claude, Codex, Gemini,
Interactions, xAI, Vertex, and OpenAI-compatible key entries). The OpenAI-compatible form adds a
searchable `Pricing catalog` select populated from the persisted models.dev provider list served by
`GET /v8/management/analytics/pricing/catalog-providers`, cached once per session so no request is
made per keystroke, and a `Usage probe` select (None or Z.ai). Upstream's brand tabs and connection cards
carry the label: a labelled resource card leads with it (unnamed key resources use it as the title,
named ones put it before the masked key), the detail view lists it as a field and before each masked
OpenAI-compatible key, native connection cards list each labelled key as `label · masked key` (three at most, then a
count), and native key rows show it before the masked key and edit it in each key's own settings
panel. Provider search matches labels for both resource cards and native connection members. Labels are key-level; native group defaults never carry them.

Analytics credential rows lead with the backend `display_name`, keeping the short hashed identity
as a tooltip and as muted secondary text in the detail table. When a credential row carries
`quota.windows`, the Quota cell renders one compact meter per window with its label and reset time.
The event detail Credential field prefers `credential_label`, then `credential_filename`, then the
shortened ID.

The Quota page gains a Z.AI tab. Auth-file entries with `usage_probe: zai` are polled through
`/api-call` against the Z.ai monitor endpoint and rendered as one meter per credit window
(five-hour and weekly) with plan level and reset countdowns; the remaining-credits text lives in the shared tooltip on the percentage so narrow cards do not overflow. Quota cards use
`display_name` as their title. Auth Files cards lead with a user-set label and the details sheet
offers a "Rename / set label" field. The label is part of the sheet's draft: it marks the sheet dirty,
appears in the JSON preview, and is sent as `label` in the same `/credentials/fields` patch as the
other fields when the footer Save is pressed. The sheet's footer buttons use the provider sheet's
32px, 13px/500 footer metrics.

The upstream Routing board also leads with a custom credential label, using `display_name` when supplied and retaining the raw file name for writes. Email, project and file-name fallbacks remain; secret-bearing account fields are never displayed.

**Implementation evidence:** `src/features/providers/sheets/forms/BaseProviderForm.tsx`, `src/features/quota/providers/zai/ZaiQuotaBody.tsx`. Tests: `tests/providerFormCapabilities.test.ts`, `tests/zaiQuota.test.ts`, `tests/routingBoard.test.ts`. `src/features/providers/sheets/forms/{BaseProviderForm.tsx,ApiKeyEntriesEditor.tsx}`, `src/features/providers/pricingCatalogCache.ts`, `src/features/providers/components/{ResourceCard.tsx,ConnectionCard.tsx}`, `src/features/providers/{connectionCardSummary.ts,resourceView.ts}`, `src/features/providers/sheets/ResourceDetailView.tsx`, `src/features/providers/useProviderWorkbench.ts`, `src/features/analytics/views/Providers.tsx`, `src/features/quota/providers/zai/{ZaiQuotaBody.tsx,data.ts}`, `src/features/authFiles/components/AuthFileDetailsSheet.tsx`; `src/services/api/routing.ts`; tests: `tests/providerFormCapabilities.test.ts`, `tests/zaiQuota.test.ts`, `tests/routingBoard.test.ts`, `tests/connectionEditor.test.ts`, `tests/nativeWorkbenchPresentation.test.ts`.

**Recorded validation:** On 2026-11-26, the upstream sync at `3866a168` passes pinned Bun 1.4.3 `bun run verify` (tests, ESLint, TypeScript and the production build). `tests/connectionEditor.test.ts` covers labels, pricing catalogs and usage probes on edited and new native members; `tests/nativeWorkbenchPresentation.test.ts` renders a labelled member on the real native brand panel and finds it by label. On 2026-11-18, Credential labels, pricing catalog, Z.AI usage, draft label save and routing display names remain. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

On 2026-11-17, a local CPA build with a dummy credential verifies that editing only the label enables the footer Save, previews the label, persists it with one fields patch, closes the sheet and updates the card title. The footer buttons measure 32px, matching the provider sheet.

**Last updated:** 2026-11-26

### DL044 — Provider selectors and OpenCode Go usage

Every API-key provider form now exposes the optional `Pricing catalog` selector instead of limiting
it to OpenAI-compatible providers: Claude, Codex, Gemini, Interactions, xAI, and Vertex. The same
forms expose `Usage probe` with the Z.AI and OpenCode Go choices. Multi-protocol sponsor forms stay
unchanged because their configuration is composed from the same underlying API-key sections. In
upstream's native connection editor both selectors sit in a Pricing & usage section of each key's
settings panel, because CPA treats them as key fields; the shared group form omits them.
OpenAI-compatible providers keep them in the provider form.

The Quota page adds an OpenCode Go tab. Credentials with `usage_probe: opencode-go` call
`https://opencode.ai/zen/go/v1/usage` through the existing management API-call path and render
rolling, weekly, and monthly usage meters with reset countdowns. The card uses the shared OAuth
usage-card plan style with the literal `Go` plan value; Z.AI now uses the same `Plan` label and bold
tier value instead of the older inline `Plan level:` text.

**Implementation evidence:** `src/features/providers/descriptors.ts`, `src/features/quota/providers/opencode-go/data.ts`. Tests: `tests/opencodeGoQuota.test.ts`, `tests/providerFormCapabilities.test.ts`. `src/features/providers/sheets/forms/BaseProviderForm.tsx`, `src/features/providers/descriptors.ts`, `src/features/quota/providers/opencode-go/{OpenCodeGoQuotaBody.tsx,data.ts}`, `src/features/quota/providers/index.ts`; tests: `tests/opencodeGoQuota.test.ts`, `tests/providerFormCapabilities.test.ts`.

**Recorded validation:** On 2026-11-26, the upstream sync at `3866a168` passes pinned Bun 1.4.3 `bun run verify` (tests, ESLint, TypeScript and the production build). On 2026-11-18, Catalog/probe controls still cover API-key families and OpenCode Go retains its real usage URL and plan rendering. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

**Last updated:** 2026-11-26

### DL045 — Top Models share areas and output-window lines

The Usage page's Analysis tab draws Top Models token and price modes as 100% stacked areas.
Each bucket shows the models' relative contributions, including the folded Other models band.
All three modes explicitly disable smoothing and connect observations with straight segments.
Tooltips retain actual token or USD amounts and their total; empty buckets remain zero. Stable
model colors, ranking order, and ranking hover/focus highlighting apply to both fills and outlines.

Output window uses overlapping, unstacked lines on one duration axis. Values remain observed
per-bucket averages, missing observations leave gaps, and the tooltip omits a total. The mobile
layout allows the chart and ranking to shrink when switching from a desktop viewport.

**Implementation evidence:** `src/features/analytics/views/analysis/{TimeSeriesCharts.tsx,analysisModel.ts,Analysis.module.scss}`, `src/features/analytics/views/Analysis.tsx`; tests: `tests/analyticsAnalysis.test.ts`.

**Recorded validation:** On 2026-10-27: the full frontend verification passes 2,138 tests, lint, TypeScript, and
the single-file production build. Regression coverage checks per-bucket normalization, zero
buckets, raw tooltip amounts, Other models, highlight opacity, and unstacked timing gaps.
Browser checks using synthetic analytics responses cover all three modes at 1440x1000 and
390x844, actual amount tooltips, keyboard highlighting, and desktop-to-mobile resizing with no
clipped chart or ranking, page overflow, or runtime errors.

**Last updated:** 2026-10-27

### DL046 — Log10 latency radar test coverage

The latency radar has run on a log10 millisecond axis since DL038, but its test still asserted the
linear axis that commit `2bb3c54` introduced and commit `83fe7be` reverted. The test asserts the
log10 indicator maxima, the log10 vertex values, and the `(log10)` tooltip title again, so it goes
red if the radar returns to a linear axis. The axis-offset and partial-polygon checks are unchanged.

**Implementation evidence:** `src/features/analytics/views/analysis/{LatencyDiagnostics.tsx,analysisModel.ts}`; tests: `tests/analyticsAnalysis.test.ts`.

**Recorded validation:** `bun run verify` passes 753 tests, lint (the pre-existing `Select.tsx` warning only),
TypeScript, and the production build.

**Last updated:** 2026-09-22

### DL047 — Model cost pricing is isolated per row

Model Cost Efficiency calculates the price-per-million cell from each model's own token coverage.
A wholly unpriced model no longer marks every other model as partially priced or removes its
calculated cell. The table excludes wholly unpriced models, keeps partially priced models with
their localized qualifier, and falls back to the card empty state when no priced models remain.
Legacy rows that omit `unpriced_tokens` but report a known nonnegative cost remain priced.

**Implementation evidence:** `src/features/analytics/views/analysis/{analysisModel.ts,modelCostEfficiency.ts,CostInsights.tsx}`; tests: `tests/analyticsAnalysis.test.ts`.

**Recorded validation:** Focused analysis tests cover independent per-row pricing, wholly unpriced exclusion,
partial-row retention, and legacy missing coverage. `bun run verify` passes 754 tests, lint (the
pre-existing `Select.tsx` warning only), TypeScript, and the production build.

**Last updated:** 2026-09-23

### DL048 — Continuous activity heatmap colors

Token Activity and Request Health map each nonempty daily value to a continuous color intensity
instead of choosing from five preset classes. Token volume retains its logarithmic P5-P95 scaling
so spikes do not flatten ordinary days, while request health uses the exact success ratio. The
component interpolates the existing theme visualization tokens in OKLab, and empty days retain the
dedicated empty-cell color. Both legends show six representative swatches sampled from the matching
continuous ramp.

Request Health stays at the unhealthy red through 40% success, interpolates from red to yellow over
40-90%, and anchors yellow at exactly 90%. The final 90-100% band interpolates from yellow to healthy
green. A no-request day remains visually empty instead of being treated as a 0% success day.

**Implementation evidence:** `src/features/analytics/views/overview/{ActivityHeatmaps.tsx,overviewModel.ts,Overview.module.scss}`, `src/styles/themes.scss`; tests: `tests/analyticsOverview.test.ts`.

**Recorded validation:** The focused Overview suite passes 26 tests, including continuous ordering, exact 96%
request-health intensity, and rendered CSS without malformed double-percent values. Isolated Chrome
CDP checks at 1440x1050 and 390x844 found no transparent cells or page overflow. The desktop mock
render produced 17 distinct Token Activity colors and 280 distinct Request Health colors; the
mobile window produced 17 and 106 respectively. `bun run verify` passes 753 tests, TypeScript, and
the production build; lint reports only the pre-existing `Select.tsx` warning.

**Last updated:** 2026-09-23

### DL049 — Claude OAuth capture safeguard setting

The Claude Header Defaults section exposes CPA's optional `oauth-safeguard`
setting. CPA privately captures its own Claude Code reference with a CPA Claude
OAuth credential and checks for updates every 24 hours; it never uses global
Claude data. The description explains that direct Anthropic OAuth requests must
match the active reference and fail closed only if no valid active reference
exists. A failed candidate update preserves the last successfully captured
active reference. Visual config loading and saving preserve the boolean; the
setting appears in search and every supported locale. It renders as a setting row
(`ToggleSetting`): an external `<label for>` names the switch and the description is
connected through `aria-describedby`; the switch track shows keyboard focus.

The same section includes a list editor for
`upstream.claude.header-defaults.oauth-safeguard-client-identities`. Each row
specifies one additional entrypoint from `claude-cli/X.X.X (external, <identity>)`.
The help text explains case-insensitive matching, the safeguard-enabled scope,
and the remaining header and session checks. Users can add and remove multiple
identities without changing the built-in list. Visual/YAML round trips preserve
unknown sibling fields, and clearing the list removes custom identities. The
setting is searchable and translated in all seven locales.

The InfoTip presentation keeps fail-closed and scope notes visible, with unknown YAML siblings preserved.

**Implementation evidence:** `src/features/config/components/sections/SectionAdvanced.tsx`, `src/hooks/useVisualConfig.ts`. Tests: `tests/visualConfigClaudeOauthSafeguard.test.ts`, `tests/toggleSwitchAccessibility.test.ts`. `src/features/config/components/sections/SectionAdvanced.tsx`, `src/hooks/useVisualConfig.ts`, `src/features/config/searchIndex.ts`, `src/types/visualConfig.ts`, `src/i18n/locales/**`; tests: `tests/visualConfigClaudeOauthSafeguard.test.ts`, `tests/toggleSwitchAccessibility.test.ts`.

**Recorded validation:** On 2026-11-18, Safeguard and client identities remain typed/searchable with visible fail-closed/scope notes and unknown-sibling preservation. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

**Custom identity validation:** On the final code, `bun run verify` passes all
2,979 tests, lint, TypeScript, and the production build. A Docker rerun with
pinned Bun 1.4.3 also passes all 2,979 tests. CPA's canonical
`ALLOW_DIRTY_PANEL=1 ./scripts/build-management-center.sh` Docker build passes,
as do `go test ./...` and
`go build -o test-output ./cmd/server && unlink test-output`. Chrome CDP verified
the embedded CPA panel by editing, adding, and deleting list rows, saving
through the review dialog, reloading, and checking that the v8 config API
returned the same list. Inspected screenshots at desktop 1440px and mobile 390px
show no horizontal overflow. The independent finish review found no material
issues and returned SHIP. Executor acceptance tests use a simulated Anthropic
transport; no real partner inference was attempted.

**Last updated:** 2026-11-18

### DL050 — Cache-managed quota refresh

The Quota page's "Refresh all credentials" action reloads the credential list and then
loads quota for every credential the page knows. The provider tab, search, and pagination
narrow only what is displayed, not what is refreshed, so cards on other tabs and pages are
current when the user switches to them. The refresh uses the normal quota cache
path. CPA reconciles routing cooldowns when a provider request actually reaches
the upstream and returns a successful usage report. A cached replay preserves the
existing routing state, while a later request after cache expiry can observe a
reset and restore availability. Claude's shared 5-hour and normal weekly
windows update credential state, while the Fable weekly allowance updates only
Fable models. Opus and Sonnet fields remain display data because they draw from
the shared weekly pool.

**Implementation evidence:** `src/features/quota/{QuotaPage.tsx,logic.ts,windowGating.ts}`, `src/features/quota/hooks/useQuotaBatchLoader.ts`, `src/features/quota/providers/types.ts`, `src/features/quota/providers/claude/data.ts`; tests: `tests/quotaPageLogic.test.ts`, `tests/claudeFableQuota.test.ts`, `tests/quotaWindowGating.test.ts`.

**Recorded validation:** Quota tests cover cache-managed cooldown recovery and the normal
refresh wiring, including that refresh all loads every entry rather than the current page.
`bun run verify` passes the affected suites, lint, TypeScript, and the production build. Against
a live CPA with the Z.AI tab selected, refresh all fetched quota for all 12 credentials across
four providers, where the previous build fetched only the one visible credential.

**Last updated:** 2026-11-18

### DL052 — Greedy soonest recovery routing strategy

The Routing page's Rules-tab strategy dropdown now includes the backend's
`greedy-soonest-recovery` strategy, labeled "Greedy Soonest Recovery (GSR)".
The visual config parser accepts the canonical value and `gsr` aliases, writes
the canonical backend value, and shows the same label on the dashboard. All seven locales include the option label.
Scheduling weight help in auth-file details, card tooltips, and provider forms
explains both weighted round robin and GSR. GSR adds the configured weight after
its recovery and plan-tier calculation; non-positive values add nothing. Weighted
round robin continues to exclude credentials with non-positive weights. The
auth-file hint links to routing settings for either strategy. Credential cards
use the strategy-neutral label "Weight".

The upstream Routing board reads GSR and its aliases without coercing them to round-robin. It keeps the strategy during unrelated settings writes, exposes GSR in its policy controls with its own strategy mark (the weighted-round-robin dots with an exponential recovery curve and a fading area beneath it), explains its weight behavior, and leaves traffic shares unspecified because its selection is dynamic.

Weight help distinguishes WRR exclusion for nonpositive weights from GSR zero-addition semantics and recovery/plan-tier weighting. The Routing rules link stays visible outside the InfoTip.

**Implementation evidence:** `src/features/routing/components/PolicyPanel.tsx`, `src/features/authFiles/components/AuthFileDetailsSheet.tsx`. Tests: `tests/visualConfigRoutingStrategy.test.ts`, `tests/authFileCard.test.ts`, `tests/routingPage.test.ts`, `tests/routingBoard.test.ts`. `src/features/routing/rules/SectionRouting.tsx`, `src/hooks/useVisualConfig.ts`, `src/features/dashboard/DashboardPage.tsx`, `src/features/authFiles/components/AuthFileDetailsSheet.tsx`, `src/features/providers/sheets/forms/BaseProviderForm.tsx`, `src/types/visualConfig.ts`, `src/types/routing.ts`, `src/services/api/routing.ts`, `src/features/routing/{logic.ts,components/WeightDialog.tsx,components/PolicyPanel.tsx}`, `src/i18n/locales/**`; tests: `tests/visualConfigRoutingStrategy.test.ts`, `tests/authFileCard.test.ts`, `tests/routingBoard.test.ts`, `tests/routingPage.test.ts`.

**Recorded validation:** On 2026-11-26, the upstream sync at `3866a168` passes pinned Bun 1.4.3 `bun run verify` (tests, ESLint, TypeScript and the production build). Upstream retired `tests/authFileCard.test.ts`; the fork keeps it for weight help and its card switch/action contracts, and the fork GSR parser test is retained. On 2026-11-18, GSR aliases/marks and nonpositive weight semantics survive; the visible Routing rules link stays outside the InfoTip. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

**Last updated:** 2026-11-26

### DL053 — Quota summary and credential-aware quota tooltips

Quota Management keeps provider tabs, search, sorting, refresh controls, a capacity-weighted summary strip, and full-width credential rows. The summary wraps into even grid rows, counts only credentials with a successful reading, and normalizes each credential against the largest plan present. Claude headlines its normal weekly pool, falls back to Fable only when no credential reports a normal weekly reading, and shows the other pool as a separate second line; the Claude weekly history follows the same headline; other providers use explicit longest-recovery windows. Unknown paid-health allowances stay unknown. When every credential is blocked or errored, the summary shows the soonest unblock countdown, respecting gated versus independent windows.

Capacity uses reported allowances for Kiro and Kimi, otherwise `PLAN_VALUE` in `quotaSummary.ts`. Codex is measured in Plus units: Business and Team 1, Pro 100 10, Pro 200 20, Pro 500 50. The reported Business IDs `self_serve_business_prolite` and `self_serve_business_usage_based` normalize to the Plus weight. Claude uses Pro 1, Max/Max 5x 5, Ultra 10, Team 5, Free 0. Profile `rate_limit_tier` distinguishes `plan_max5`, displayed as Max, and `plan_max20`, displayed as Ultra in all seven locales, with active Team taking precedence. Claude's [Ultra plan documentation](https://support.claude.com/en/articles/17728952-what-is-the-ultra-plan) specifies 10× Pro weekly allowance and no five-hour limit for verified accounts. The API still reports `default_claude_max_5x` and `default_claude_max_20x`; these identifiers remain unchanged and no synthetic `ultra` ID is introduced. Z.AI uses 5-hour credit allowances of Lite 2,000, Pro 12,000 and Max 28,000. Providers without known ratios count credentials equally and show a shared plan name only when all agree.

Credential bodies split into a content-sized `planMeta*` column and a quota area with meters at a 200px minimum and a 960px cap. Metadata moves above the meters when needed; mobile actions share the identity line. The summary, list and controls share the glass surface, with rounded outer corners. Provider tabs without credentials are hidden unless selected, and loading skeletons match credential rows. These fork layouts and the gold/liquid-platinum badge artwork remain in place alongside upstream quota data. Codex badge classification follows upstream: only Pro 500 spellings `promax`, `pro-max`, `pro_max` and the fork-compatible `pro max` are elite; Pro 200 and Pro 100 are premium gold. `codexPlanLabelKey` remains shared by rows and summary and shares the same recognized Pro 500 spellings as badge classification.

Summary segments and quota meters share reserve stripes and credential-aware tooltips with exact remaining quota, plan, absolute reset, countdown and localized weekday. Reset labels group the instant and countdown and use weekday/time within six local calendar days. Codex manual resets collapse into a focusable stack with one tooltip line per credit rather than a duplicate count. Tooltip conversion survives keyed row reordering and focus rings remain visible outside transitions. Claude stale snapshots, extra usage and reset-grant details stay in the meta column. Codex credits and Claude grants share `QuotaResetStack`, placed last in the meta column: one row with the total reset count and soonest expiry, stacked when more than one reset remains; Claude has no separate remaining-count line. Claude's tooltip lists each grant's kind, `left/total` count, timing and upstream description. Reset grants use an explicit selection dialog, and extra-usage off signals are consolidated beside their label. Codex credit-overage controls use the same metadata column and require an explicit account-level selection; dollar balances, xAI breakdowns and plugin groups remain quota-area rows. Upstream host plan/content slots are supported using the fork metadata names. Known `iguana_necktie` balances display the localized Cloud session credits label. Routine Claude reads respect the shared cache/cooldown, while spending a reset performs fresh preflights and honors upstream backoff.

Verified Ultra responses with `five_hour: null` and no session entry in `limits` omit the short window. Weekly and Fable meters, summary totals, weekly timeline/history and reserve controls continue to use only reported windows, without fabricating a five-hour bar. Session mode excludes these accounts while weekly mode keeps them.

Upstream quota-limit wording and the Grok client version are retained. The fork continues to use its own credential rows, reserve presentation, and gold and liquid-platinum badges instead of upstream's jade replacement.

Auth Files adopts Even rows, Stacked and Compact display modes with compact-preference migration. Quota retains full-width fork rows with resets, amounts, credits, summary, reserves and history; alternate quota modes are not exposed. Quota help uses the shared explicit/automatic tooltip module.

**Implementation evidence:** `src/features/quota/QuotaPage.tsx`, `src/features/quota/components/QuotaCard.tsx`. Tests: `tests/quotaSummary.test.ts`, `tests/quotaBodyRendering.test.ts`, `tests/claudeUltraQuota.test.ts`, `tests/quotaPlanTier.test.ts`. `src/features/quota/{QuotaPage.tsx,quotaSummary.ts,types.ts}`, `src/features/quota/components/{QuotaSummary.tsx,QuotaCard.tsx,QuotaMeter.tsx,QuotaResetLabel.tsx,QuotaResetStack.tsx}`, `src/features/quota/providers/{claude/ClaudeQuotaBody.tsx,kimi/KimiQuotaBody.tsx}`, `src/utils/quota/{planTier.ts,resetInstants.ts}`, `src/components/ui/Tooltip/{Tooltip.tsx,TooltipProvider.tsx,activeTooltip.ts}`; tests: `tests/{quotaSummary,quotaRowTitle,quotaResetInstants,tooltipProvider,quotaPageLogic,quotaPlanTier,quotaBodyRendering,claudeOAuthUsage,claudeUltraQuota,kimiPlan}.test.ts`, `tests/fixtures/claude-ultra-usage.json`.

**Recorded validation:** On 2026-11-18, Fork full-width rows, summaries, reserves, gold/platinum badges, reported-only Ultra windows and reset/credit metadata survive; no quota layout modes were added. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

On 2026-11-17, `bun run verify` passes 3,173 tests, ESLint, TypeScript and the single-file build. Chrome CDP against live data shows Claude grants as a bottom-of-column reset stack with per-grant tooltip lines, and unchanged Codex stacks.

**Last updated:** 2026-12-24

### DL054 — OAuth rule editors skip API-key credentials

The OAuth excluded-models and model-alias editors build their provider picker through one
`oauthCredentialProviders` helper, which skips credentials that carry a `usage_probe`. Those are
API-key entries (for example Z.AI or OpenCode Go under `openai-compatibility`) listed only so the
quota page can poll them; CPA applies neither `oauth-excluded-models` nor OAuth aliases to API-key
credentials, so offering them produced an unsupported model list and rules that never apply.

The Model Rules workspace applies `oauthCredentialProviders` to both provider rails and alias graph catalogs, retaining Kiro and plugin OAuth while excluding usage-probe API-key credentials. Page-wide drafts, ledger and graph views share the connection/save lock: all six mutating graph callbacks are omitted while saving or disconnected, context menus hide rename/delete actions, and settings disable fork/unlink actions. A save response cannot silently discard edits accepted during the pending write.

**Implementation evidence:** `tests/modelMappingDiagramEditing.test.ts`, `src/components/modelAlias/ModelMappingDiagram.tsx`, `src/components/modelAlias/ModelMappingDiagramContextMenu.tsx`, `src/components/modelAlias/ModelMappingDiagramModals.tsx`. `src/features/authFiles/constants.ts`, `src/features/authFiles/modelRules/useModelRulesRoute.ts`. Tests: `tests/oauthProviderOptions.test.ts`. `src/features/authFiles/constants.ts`, `src/pages/{AuthFilesOAuthExcludedEditPage.tsx,AuthFilesOAuthModelAliasEditPage.tsx}`; tests: `tests/oauthProviderOptions.test.ts`.

**Recorded validation:** The deferred-save graph regression fails without the callback/settings lock and passes with it. On 2026-11-18, Both rail and graph use oauthCredentialProviders to exclude usage probes while keeping Kiro/plugin providers; workspace save-lock defect is separately F1. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

**Last updated:** 2026-11-18

### DL055 — Quota reserves and bypass keys

Credentials can keep part of a supported quota bar in reserve: Claude, Codex, Z.AI, OpenCode Go,
Kiro, and Antigravity (see DL092). Each reserve is a minimum remaining percentage per bar. On the quota page and auth-file
cards, the part of a bar's fill that lies inside the reserve is candy-striped in the bar's own
health colour and the usable remainder stays solid, so a level below the reserve reads fully
striped. Provider summary cards stripe each credential's segment the same way. Row and segment
tooltips add the reserve and, while it holds, when it lifts; affected auth files show a compact
Reserve reached badge.

The auth-file editor and Z.AI/OpenCode Go provider forms (per key in native connections) load the credential's bars, enable a
reserve per bar, and provide pointer and keyboard slider handles. Client keys that can use the
reserve are chosen from a searchable picker and shown as removable chips with labels and
eight-character key fragments; missing saved IDs remain removable. API normalization and
whole-family provider serialization preserve `quota_reserve` / `quota-reserve` and the bypass-key
lists through unrelated edits, while explicit empties remove them. All seven locales carry these strings.
The feature was first named usage caps; it was renamed before release, so no alias exists.
Generic plugin quota cards (from upstream) render through the same reserve-aware meter, and
fork usage-probe credentials (`usage_probe: zai` / `opencode-go`) keep their built-in cards even when
CPA also marks them `supports_quota`.

OpenAI-compatible provider rows now take their auth index from the first key entry, where CPA
reports it as `auth_index`; the provider transformers accept both `auth_index` and `auth-index`.
The reserve editor uses that index to find the credential's quota bars.

The auth-files list normalizer maps each entry's `quota_reserve` to `quotaReserves`, which is what the quota page and auth-file meters read. Commit `17cb75ba` dropped that mapping while adding load-limit fields, so bars lost their stripes while the editor still saved reserves; it is restored with a normalization test.

The reserve editor derives available bars from the observed windows. A verified Ultra response without a five-hour window exposes its weekly reserves only; saved settings for unavailable bars remain removable rather than being silently discarded.

**Implementation evidence:** `src/features/quota/quotaReserve.ts`, `src/services/api/transformers.ts`. Tests: `tests/quotaReserve.test.ts`, `tests/providerEditingV8.test.ts`, `tests/quotaSummary.test.ts`, `tests/claudeUltraQuota.test.ts`. `src/features/quota/quotaReserve.ts`, `src/features/quota/components/{QuotaReserveEditor.tsx,QuotaMeter.tsx,QuotaCard.tsx,QuotaSummary.tsx}`, `src/services/api/{transformers.ts,authFiles.ts}`, `src/features/providers/sheets/forms/BaseProviderForm.tsx`; tests: `tests/quotaReserve.test.ts`, `tests/providerEditingV8.test.ts`, `tests/quotaSummary.test.ts`, `tests/claudeUltraQuota.test.ts`, `tests/fixtures/claude-ultra-usage.json`.

**Recorded validation:** On 2026-12-11, `tests/authFilesResponseNormalization.test.ts` failed before the mapping was restored and passes after; isolated headless Chrome with a mocked Codex usage response showed 2 quota fills and 0 reserve stripes on the deployed `43dda4c6` build, and 2 striped fills (stops 33.33% and 66.67%) plus striped summary segments on the Quota and Auth Files pages after the fix. On 2026-11-26, the upstream sync at `3866a168` passes pinned Bun 1.4.3 `bun run verify` (tests, ESLint, TypeScript and the production build). On 2026-11-18, Reserve bars, bypass keys, plugin/probe classification and first-key auth indexes remain; provider form changes preserve these fields. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

**Last updated:** 2026-12-11

### DL056 — Analytics reads revalidate against a cached response

Analytics reads now travel through the header form of the read route: the query is base64url JSON in
`X-Analytics-Query` on a `GET` to `/v8/management/analytics/query` while the encoded header stays
within 6000 characters, and the previous `POST` body form carries anything larger. The client keeps a
bounded in-memory cache (64 entries, 8 MiB) of the last response body and its ETag per connection
revision and canonical query, sends that validator with `If-None-Match` and `Cache-Control: no-cache`
so a dashboard refresh always reaches the origin, and answers a 304 from the cached body. A cached body
is only returned while the entry that produced the validator is still held and the connection that
produced it is current; otherwise the read is reissued once without a validator, and a second 304 is
reported as a failure rather than retried again.

Older servers are detected by a 404/405 that carries no Management API error code, which switches that
connection to `POST` for the rest of its lifetime; coded refusals such as a disabled module still
surface as errors. `apiClient` gained `onConnectionChange`, fired whenever the server address or
management key changes, so the analytics cache is dropped on sign-out or a server switch without the
client importing domain-specific cache modules. The in-flight dedupe key includes the connection revision, and a
response that arrives after the connection changed is rejected rather than returned to the caller or
replayed against the new server.

**Implementation evidence:** `src/services/api/{analytics.ts,client.ts}`, `src/features/analytics/{analyticsRefreshState.ts,useAnalyticsLoad.ts}`; tests: `tests/analyticsQueryTransport.test.ts`, `tests/analyticsTransportDedupe.test.ts`, `tests/analyticsApiV2.test.ts`, `tests/analyticsRefresh.test.ts`.

**Recorded validation:** `bun test tests/analyticsQueryTransport.test.ts` (18 tests), the updated dedupe and v2
adapter suites, and the full analytics filter (289 tests) pass. `bun run lint` and `bun run build`
pass. `bun run verify` stops on the pre-existing `legacy backend login diagnostic` failure (full
suite: 1919 pass, 1 fail), which also fails at HEAD without these changes.

Manual page refresh completion resets the shared 60-second automatic-refresh timer. A deterministic
clock test checks completion at 50 seconds, no refresh at the previous 60-second deadline, and the
next refresh at 110 seconds. Visibility, in-flight, and Retry-After guards remain active.

Explicit query bounds and schema-v2 custom range bounds use their UTC minute for the ETag cache
and concurrent-read identity. Seconds, fractions, and equivalent UTC offsets therefore reuse the
same snapshot while the server's 60-second cache entry is live. The transmitted query and cached
response keep the original exact bounds, including ranges shorter than a minute. Named rolling
presets retain their existing identity. Cursor continuations keep exact bounds because their
signatures bind the first page's resolved range. Time zones, filters, and all other fields stay
significant; the generic request serializer still preserves timestamp strings exactly.

On 2026-10-16: 40 transport and dedupe tests pass, including same-minute 304 reuse,
concurrent reads, neighboring minutes, offset equivalence, zone and filter isolation, exact cursor
bounds, and unchanged sub-minute requests and response metadata. TypeScript compilation, lint, and
the single-file production build pass. `bun run verify` reaches 1,933 passing tests and the same
pre-existing `legacy backend login diagnostic` failure.

**Last updated:** 2026-10-19

### DL057 — Shared surfaces used by the analytics UX pass

The DL013–DL022 work makes small additive changes to shared CPAMC components. These components
remain compatible with their existing callers while exposing the optional behavior required by the
fork's analytics workspace:

- `src/components/ui/Button.tsx` — optional `icon` prop rendered before the label (hidden while loading).
- `src/components/ui/Card.tsx` — optional `ref` forwarded to the root `div` (React 19 ref-as-prop) so scroll reveals need no wrapper.
- `src/components/ui/Select.tsx` / `Select.module.scss` — optional `icon` on `SelectOption`, rendered in the trigger and option rows; searchable single and multiple selection, option descriptions and minimum dropdown widths remain. Upstream portal classes and right-edge alignment compose with the fork viewport bounds and multi-select sizing.
- `src/components/ui/Table/{Table.tsx,Table.module.scss,index.ts}` — upstream deleted the shared Table once its providers page stopped using it; the fork keeps it for Analytics, client API keys and Management Keys, with a 12px top margin on the table frame. The sticky trailing action column is analytics-owned (`.stickyAction` in `src/features/analytics/Analytics.module.scss`).
- `src/styles/components.scss` — `.btn-icon` sizing for the Button icon slot.
- `src/components/layout/MainLayout.tsx` — sidebar selection scoped to the analytics parent page.
- `src/features/providers/components/ProviderLogo.tsx` — the themed logo renderer used by Event filters (DL018) owns its styles in `ProviderLogo.module.scss`.

No upstream behaviour changes; every addition is opt-in through a new prop or class.

**Implementation evidence:** `src/components/ui/Button.tsx`, `src/components/ui/Select.tsx`. Tests: `tests/analyticsContracts.test.ts`. `src/components/ui/{Button.tsx,Card.tsx,Select.tsx,Select.module.scss}`, `src/styles/components.scss`, `src/components/layout/MainLayout.tsx`, `src/components/ui/Table/`, `src/features/providers/components/{ProviderLogo.tsx,ProviderLogo.module.scss}`.

**Recorded validation:** On 2026-11-26, the upstream sync at `3866a168` passes pinned Bun 1.4.3 `bun run verify` (tests, ESLint, TypeScript and the production build). Fork Table callers compile against the restored component. On 2026-11-18, Opt-in shared icon/ref/select/table additions remain compatible; tests/build cover current callers, with no dedicated test for every shared styling detail. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

**Last updated:** 2026-11-26

### DL058 — Remote development access

Vite listens on all network interfaces and accepts all host names so the existing mock-data
workspace can be opened through a remote IP address or a custom development hostname.

**Implementation evidence:** `vite.config.ts`.

**Recorded validation:** The running development server on port 18517 returned HTTP 200 with a custom Host header.

**Last updated:** 2026-10-19

### DL059 — Dense short-range analytics buckets

Analytics requests for the rolling one-hour and six-hour presets now use 15-minute and 30-minute
buckets respectively. The range URL state and displayed range labels remain unchanged, while the
timeseries and analysis charts receive the denser points through the existing bucket-width query
field. Other ranges retain their existing widths.

**Implementation evidence:** `src/features/analytics/query.ts`, `src/features/analytics/views/{Overview.tsx,Analysis.tsx}`, `src/features/analytics/ViewerPage.tsx`; tests: `tests/analyticsRange.test.ts`.

**Recorded validation:** The analytics range regression test covers 1h → 15m, 6h → 30m, and the unchanged 24h
hourly mapping. TypeScript compilation and lint pass.

**Last updated:** 2026-10-19

### DL060 — Kiro sign-in in the OAuth gallery

Kiro is a first-class tile in the upstream provider gallery (`src/features/oauth/providers.ts`). Unlike
the other browser providers, opening the tile does not start sign-in: the flow dialog first shows the
Kiro account choice (`KiroLoginSetup`), AWS Builder ID or IAM Identity Center. Identity Center adds
Start URL and Region fields, validated in `kiroOAuth.ts` (https start URL, AWS region pattern) and
remembered in browser storage; an invalid entry disables the start button, and the Start URL error
only appears once something is typed. Starting sends `start_url` and `region` with
`/oauth/auth-url?provider=kiro`. Kiro accepts manual callback submission with its
`http://127.0.0.1/oauth/callback` placeholder, and "Start over" / "Log in another account" return to
the account choice instead of reusing the previous options. The fork's former inline Kiro card on
`src/pages/OAuthPage.tsx` was removed with that page.

Upstream's GitHub Copilot tile sits beside Kiro; the provider type keeps both. It relies on the paired CPA's native Copilot login. Plugin OAuth entries coexist with the Kiro tile. Each declared plugin login can show its own title and icon, while built-in provider IDs remain reserved.

A selected nonempty login proxy blocks Kiro sign-in before `startAuth` with a translated refusal rather than silently bypassing the proxy. Clearing it restores setup. Kiro keeps GET `start_url` and `region` parameters; supported built-in and plugin proxy flows use their upstream transport.

**Implementation evidence:** `tests/kiroLoginProxy.test.ts`, `src/services/api/oauth.ts`. `src/features/oauth/OAuthPage.tsx`, `src/features/oauth/hooks/useOAuthFlows.ts`. Tests: `tests/kiroProvider.test.ts`, `tests/pluginOAuthEntries.test.ts`, `tests/kiroLoginProxy.test.ts`. `src/features/oauth/providers.ts`, `src/features/oauth/{kiroOAuth.ts,OAuthPage.tsx}`, `src/features/oauth/components/{KiroLoginSetup.tsx,OAuthFlowDialog.tsx}`, `src/features/oauth/hooks/useOAuthFlows.ts`; tests: `tests/{kiroProvider,pluginOAuthEntries}.test.ts`.

**Recorded validation:** On 2026-11-26, the upstream sync at `3866a168` passes pinned Bun 1.4.3 `bun run verify` (tests, ESLint, TypeScript and the production build). On 2026-11-18, Kiro setup, Identity Center GET parameters, reset-to-choice behavior and plugin coexistence remain; selected proxies are explicitly refused. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

On 2026-11-07, Bun 1.4.3 `bun run verify` passes 3,010 tests, lint, TypeScript and the production build. Mocked Chrome CDP checks cover the touched quota, provider, OAuth and sponsor pages at 1440px and 390px in light and dark themes. All seven locale files contain the 3,979-key union.

**Last updated:** 2026-11-26

### DL061 — Complete fork translations across seven locales

English, Simplified Chinese, Traditional Chinese, Russian, Vietnamese, Korean and Turkish share one union of upstream and fork keys. Fork-only analytics, structured API keys, quota reserves/summaries/history, Kiro, Z.AI, OpenCode Go, storage and routing text exists in every locale rather than falling back to Simplified Chinese. Locale tests enumerate all seven languages and require equal key sets and matching interpolation tokens. Claude product names are consistently Max for `plan_max`/`plan_max5` and Ultra for `plan_max20` across all seven locales. Turkish fork strings are machine-translated and still need native-language review.

The upstream AIcodemirror provider, quota labels, and Double 11 campaign keys are included in all seven locales alongside the fork strings.

The seven-locale union includes 4,422 leaf keys after the 2026-11-26 sync with matching interpolation tokens, including Model Rules plural variants, replacement editors, display modes and the Kiro proxy refusal. Vietnamese Model Rules provider labels and counts are translated in all 14 affected values. Every locale carries `_one`, `_few`, `_many` and `_other` for each plural key. Upstream's plural-aware `tests/localeParity.test.ts` replaces the per-language key test; the fork treats a key as plural only when English has both `_one` and `_other`, so ordinary keys such as `formula_one` or `cpa_other` are not misread as plural forms. The same suite also requires the exact sorted leaf-key set and per-leaf interpolation tokens of English, so a missing plural variant fails. Key parity is checked separately from untranslated-value review.

**Implementation evidence:** `src/i18n/{index.ts,locales/*.json}`, `src/utils/{constants.ts,language.ts}`; tests: `tests/{localeParity,turkishLocale,quotaPlanTier,claudeOAuthUsage,analyticsEventRouting,analyticsOverview,oauthPage}.test.ts`.

**Recorded validation:** On 2026-11-26, the upstream sync at `3866a168` passes pinned Bun 1.4.3 `bun run verify` (tests, ESLint, TypeScript and the production build). All seven locales share the same 4,422 leaf keys; new non-English values were scanned for copied English (only brand names and language endonyms match). The independent scan verifies the 4,194-key union and interpolation parity in seven locales. Vietnamese provider values were corrected after the scan; the post-fix suite passes 3,539 tests, lint and build. Native-speaker review remains outstanding.

**Last updated:** 2026-11-26

### DL062 — Analytics filter restoration

CPAMC remembers the last serialized Analytics filter query in browser local storage. Returning to an `/analytics/*` route without query parameters restores that query and updates the URL. Explicit query parameters remain authoritative, so shared links and deliberate filter changes are preserved.

**Implementation evidence:** `src/features/analytics/AnalyticsFilterProvider.tsx`, `src/features/analytics/analyticsFilterStorage.ts`, `tests/analyticsFilterStorage.test.ts`.

**Recorded validation:** On 2026-10-21: focused analytics storage and contract tests pass; lint, TypeScript, and the single-file production build pass.

**Last updated:** 2026-10-21

### DL063 — Keys catalog follows Rank by; stable Top Models colors

The Keys catalog's Top model column follows the selected Rank by metric. Ranked by tokens it shows the key's highest-token model and token count. Ranked by cost it shows the key's highest-known-cost model and that cost, read from CPA's additive `top_cost_model` / `top_cost_model_usd` key catalog fields. A backend without those fields shows Unknown in cost mode instead of the token leader. Sorting the column and its header help follow the same metric.

Top Models assigns each model's hue from its token rank, whatever metric is selected, so switching between Tokens, Price, and Generation time reorders the ranking without repainting models. The hue ramp starts after the token-category colors and wraps through all ten categorical tokens, so every server-ranked model keeps a distinct hue even when the cost ranking surfaces a model outside the token top six.

The API keys filter is disabled on the Keys tab and shows All API keys, because the catalog always ranks every key and ignored the selection. The whole field is dimmed with a not-allowed cursor so the locked state reads at a glance. The selection persists for the other tabs.

**Implementation evidence:** `src/features/analytics/views/KeysView.tsx`, `src/features/analytics/views/keys/keyRanking.ts`, `src/features/analytics/views/analysis/{analysisModel.ts,TimeSeriesCharts.tsx}`, `src/features/analytics/{AnalyticsKeyFilter.tsx,AnalyticsShell.tsx,components/AnalyticsShared.tsx,Analytics.module.scss}`, `tests/{analyticsKeysView,analyticsAnalysis,analyticsPalette}.test.ts`.

**Recorded validation:** On 2026-10-22: `bun run verify` passes 2,081 tests, lint, TypeScript, and the production build. An isolated Chrome CDP run against a fresh local CPA, a priced mock OpenAI-compatible upstream, and real proxied requests confirmed cost-mode `pricey-small $0.10` versus token-mode `cheap-bulk 150K tokens`, identical per-model swatch colors across all three Top Models modes, and a disabled `All API keys` filter on Keys only, rendered at 0.6 opacity with a not-allowed cursor while Analysis keeps full opacity.

**Last updated:** 2026-10-22

### DL064 — Standalone Model Leaderboard analytics page

Adds a standalone Analytics page at '/analytics/model-leaderboard' (sidebar group between Usage and Analytics Management; the legacy '/analytics/leaderboard' Keys redirect is untouched). The page reads the viewer's chosen range (see DL103) through the v2 analytics query with the 'model_leaderboard' operation and renders the four CPAUK awards (Most Used, Most Reliable, Speed Maniac, Most Talkative) as podium cards: ranks 2-1-3 on the left with medal-framed avatars, award header and runners-up (ranks 4-6) in the right rail. Below the mobile breakpoint the runners-up collapse into a keyboard-operable details accordion; empty awards show per-metric copy, and podiums with one or two ranked models keep dashed placeholder slots instead of collapsing. Avatars resolve a provider-independent model family from the model id; the mascot registry ships empty (one line adds a family mascot) and falls back to lab logos, with a neutral placeholder for unknown families. Medal tokens ('--medal-*') join every theme, and all six locales carry the new strings.

**Implementation evidence:** 'src/types/analytics.ts', 'src/services/api/analytics.ts', 'src/features/analytics/navigation.ts', 'src/features/analytics/{AnalyticsPage.tsx,AnalyticsTabs.tsx}', 'src/components/layout/MainLayout.tsx', 'src/features/analytics/views/ModelLeaderboard.tsx', 'src/features/analytics/views/leaderboard/_', 'src/styles/themes.scss', 'src/i18n/locales/_', 'tests/analyticsModelLeaderboard.test.ts', 'tests/analyticsContracts.test.ts'.

**Recorded validation:** On 2026-10-23: 'bun run verify' passes 2,097 tests (including new model-leaderboard coverage for family resolution, empty awards, 1- and 2-row podiums, runners-up visibility, navigation mapping, and the wire request), lint, TypeScript, and the production build. An isolated Chrome CDP session against the dev server with intercepted '/analytics/query' responses (full, empty, 1-row, 2-row) confirmed desktop and mobile renders in light and dark themes, correct sidebar highlighting, hidden tab bar on the standalone page, expanded/collapsed runners-up per breakpoint, and the legacy redirect.

Live check on 2026-10-23: a CPA build from the same change set served this bundle as its management panel, proxied seven real Z.ai 'glm-5.3-flash' requests carrying four distinct 'X-Session-ID' values, and the page reached through the sidebar after a real login showed Most Used 4 sessions and Most Talkative 322 tokens at 76% reasoning, matching a hand computation from the stored events, while Most Reliable (7 attempts) and Speed Maniac (P70 64 tok/s) showed their floor empty states. Lab-logo avatars render at 55% of the medal frame on desktop (1440px) and mobile (390px) with no console errors.

Follow-up on 2026-10-23: Most Talkative hides the reasoning-share line when a model's share is zero, because providers that never break reasoning out store zero and the line would read as "0% reasoning". Name glyphs now render the light/dark pair like podium avatars, so the OpenAI and Grok marks no longer vanish on light themes, and the mobile Runners-up summary renders as a list item so its disclosure marker shows. A seeded preview (12 models, 11,929 events) viewed over the tailnet confirmed a no-reasoning model on the podium without the line.

Polish on 2026-10-23: first load shows a leaderboard-shaped skeleton (chip, four cards, 2-1-3 podium, runners-up) whose geometry matches the loaded cards exactly at desktop width, through a new optional 'skeleton' slot on the shared 'AsyncState'; reloads over existing data keep the cards and show the Usage-style 'Refreshing' pill in each card's corner, dimming content on a manual refresh. Podium values count up with the shared 'AnimatedMetric' once visible. Cards gain 24px padding, the chip-to-card gap is restored (the extra AsyncState wrapper had swallowed it), and 2nd/3rd frames grow to 80px. Layout-shift observation on remount and on Refresh All reports a cumulative score of 0.0002.

Loading corrections on 2026-10-25: the four award cards and their real titles and descriptions
render immediately, with skeletons only in the ranking regions. The date portion of the real
range chip reserves localized text width while CPA resolves the window. Neutral skeletons replace
the text, units, medal frames, podium steps, and runners-up heading and rows until rankings arrive.
They preserve the loaded geometry without showing award decorations prematurely. Empty awards
retain that space behind their message, and missing runners-up retain their rail space.
Optional mascot images show the family lab logo until the image loads, then replace it without
changing the frame. Existing remembered
image failures still fall back to the logo. Speed Maniac now states the backend's P70 floor of
at least 80 tok/s in all six locales. CPA already guarantees four awards, so no metadata endpoint
or ranking-contract change is needed.

Mascot containment correction on 2026-10-26: mascot images use block layout inside their loading
wrapper. Inline image baseline space had enlarged the wrapper's grid row after decoding, making
72px and 88px images grow to 78px and 94px and extend below their medal frames. The image now
fills only the frame's inner area; pending and failed-image lab logos keep their existing layout,
and medals retain their intentional overflow. Browser regression checks measure image bounds
against the inner frame, excluding its 4px border, because card geometry alone misses this bug.

On 2026-10-25: `bun run verify` with Bun 1.3.14 passes 2,115 tests, lint, TypeScript,
and the single-file production build. Isolated Chrome CDP checks through the normal login and
Model Leaderboard route with intercepted API fixtures cover every award size from zero through
six models at 1440px and 390px. Card positions and heights match before and after the ranking
response, card DOM nodes persist, and no body overflow or runtime exceptions occur. The loading
state has no medal frames, podium steps, medals, or runners-up labels. Delayed mascots show lab
logos; successful loads and 404 fallbacks preserve the card geometry. Mobile
runners-up still toggle, and Refresh All retains populated cards with their refreshing status.
Additional dark-theme checks cover Russian at 1200px and Korean at 390px. The mechanical design
scan reports no findings.

The shared Skeleton now derives contrasting gradient colors from the theme palette and swaps
their roles in Dark mode. Its former base and highlight both resolved to `--bg-tertiary` in
White and Light themes, so the shimmer animated without a visible color change. Chrome CDP
checks compare resolved gradient colors in all three themes and confirm that reduced-motion
mode still disables the animation. A paused loading state and delayed ranking/image sequence
were recorded from lossless PNG frames to verify the visible shimmer and stable card geometry.

Mascots on 2026-10-23: podium avatars gain optional family mascot art — eight 192x192 WebPs under
'public/management-assets/mascots/<family>.webp' (claude, deepseek, gemini, glm, gpt, grok, kimi,
qwen) referenced by relative URL, so 'dist/index.html' stays a single file and Vite copies the
images verbatim next to it; CPA serves them from its embedded bundle at the same path. Registry
entries are one line each ('MODEL_FAMILY_MASCOTS'); a failed load falls back to the lab logo via
img onError with the url remembered (no retry, no broken image, and the quiet logo-tile styling
and frame geometry carry over). Mascot photos fill the frame with 'object-fit: cover' and the
frame's inner corner radius; minimax and unknown families keep the lab logo/placeholder. Tests
cover family-to-url resolution, the public/ file-exists check, and the remembered-failure fallback;
'bun run verify' passes and the single-file artifact does not grow by the image bytes. Isolated
Chrome CDP sessions against the dev server with the seeded preview confirmed desktop (1440px)
light and dark plus mobile (390px) renders with all eight mascots loading at the 96px and 80px
medal frames, and a 404-intercepted claude.webp swapping to the lab-logo tile with a single
request (no retry), no broken image, and no layout change. Mascot photos never take the dark-theme logo inversion, and the 14px name and runners-up glyphs always show the lab logo, because a photo is unreadable at that size. Served from CPA's embedded bundle over the tailnet, the six podium mascots loaded with 200 responses and no console errors. Frames drop their inner padding and use a 4px medal border so the photo fills the frame, and the GLM family uses the Z.ai light/dark logo pair (the auth-file list already uses it) instead of the Zhipu mark.

**Last updated:** 2026-10-26

### DL065 — Qualified output arrival telemetry in Analytics

Analytics treats the additive Event `throughput` object as the only qualified arrival-rate source. The table column is labeled Arrival rate; locally tokenized windows retain approximate-count tooltips and accessible descriptions, and the frozen unavailability reasons are explained in plain language. A flat alias from an older CPA server renders as Legacy and is never promoted to a qualified observation. Event details keep Arrival rate, Token source, the separate whole-attempt Effective output rate, and first-to-last Arrival window evidence; timing and analysis labels say Output window instead of implying a provider-reported generation duration. The speed award explains P70 qualified successful arrivals and shows qualified samples against successful attempts. A fallback estimate for unmeasured requests is handled separately in DL066 and never enters these observed rankings. EST is reserved for historical cohort predictions, superseding the earlier shared badge for approximate token counts. Observed arrival rates and whole-attempt effective rates never carry EST. For observed windows with approximate token counts, the detail sheet visibly says Token count: Calculated locally, and the timing graph retains its approximate-count tooltip without an EST suffix. Types preserve nullable `stream` and `reasoning_effort` plus optional batching diagnostics for exports without adding noisy metrics. All six locales carry the new copy.

**Implementation evidence:** 'src/types/analytics.ts', 'src/features/analytics/views/Events.tsx', 'src/features/analytics/views/events/{eventDiagnostics.ts,EventTimingGraph.tsx,EventDetailSheet.tsx,EventDetail.module.scss}', 'src/features/analytics/views/leaderboard/ModelLeaderboardAwardCard.tsx', 'src/features/analytics/views/KeysView.tsx', 'src/features/analytics/views/analysis/{KeyModelHeatmap.tsx,LatencyDiagnostics.tsx,TimeSeriesCharts.tsx}', 'src/features/analytics/views/overview/OverviewKpis.tsx', 'src/i18n/locales/*', 'tests/analyticsEvents.test.ts', 'tests/analyticsEventDiagnostics.test.ts', 'tests/analyticsModelLeaderboard.test.ts'.

**Recorded validation:** On 2026-10-24: `bun run verify` passed the full panel suite, ESLint, TypeScript, and the Vite single-file production build. Focused regressions cover qualified, estimated, unavailable, and legacy rate states; effective-rate separation; output-window parsing; detail copy; and leaderboard coverage semantics.

**Last updated:** 2026-10-26

### DL066 — Guarded arrival-rate estimate for unmeasured events

When CPA publishes the additive Event `throughput_estimate`, the panel renders it only for requests without a measured arrival window or legacy alias. A measured window always wins, and old-server values stay Legacy, so a stale estimate can never pose as an observation. Unmeasured events can show an Estimated arrival rate with an EST pill, the empirical historical P10-P90 arrival range, training and validation sample counts, validation error and range coverage as localized percentages, plus human-readable history and as-of times. The range is described as observed spread, not a confidence interval. Estimated values never enter the timing graph, never draw an output bar, never use the approximate-token marker, and never feed the speed leaderboard, whose copy now states that rankings use measured windows only. The EST pill identifies only this historical prediction, never a locally counted observation or whole-attempt effective rate. Approximate token-count explanations remain separate from prediction labels. Validation and history notes sit in a native disclosure so touch and keyboard users can read them, and an unavailable-estimate row is omitted when it would only repeat a failed, ineligible, or already-explained gap. Estimate unavailability reasons are spelled out in plain language in all six locales, and raw cohort or method identifiers stay out of primary copy.

**Implementation evidence:** 'src/types/analytics.ts', 'src/features/analytics/views/Events.tsx', 'src/features/analytics/views/events/{eventDiagnostics.ts,EventDetailSheet.tsx,EventDetail.module.scss}', 'src/i18n/locales/*', 'tests/analyticsEventDiagnostics.test.ts', 'tests/analyticsModelLeaderboard.test.ts'.

**Recorded validation:** On 2026-10-25: `bunx bun@1.3.14 run verify` passed 2,120 tests with no failures, ESLint, TypeScript, and the Vite single-file production build. Focused regressions cover observed-over-estimate precedence, EST fallback marking, meaningful versus redundant unavailable estimates, percentage formatting, absence of a fabricated timing bar, keyboard-reachable estimate details, legacy aliases, and measured-only leaderboard copy.

**Last updated:** 2026-10-26

### DL067 — Config Panel storage usage

Collection and storage displays live filesystem usage from CPA's authenticated v8 storage
endpoint. The stacked bar and legend separate CPA logs, CPA data, other files, and available
space, with usable capacity and a measurement timestamp. Each filesystem gets its own bar.
The display reuses CPAMC's theme palettes, wraps the legend into aligned rows on narrow
screens, and keeps exact sizes visible for categories smaller than 0.01% of capacity.
Measured locations and the accounting scope are available in a native disclosure.

Readings refresh every minute while the page is visible and through a manual refresh action.
Connection changes discard the previous host's readings and cancel in-flight requests.
Failures preserve the last successful measurement with a warning; unsupported backends and
partial scans have explicit states. All six locales carry the added copy. The API adapter
validates the response and normalizes backend field names before rendering.

**Implementation evidence:** `src/features/config/components/StorageUsage.tsx`, `src/services/api/storage.ts`. Tests: `tests/storageUsage.test.ts`. `src/services/api/storage.ts`, `src/features/config/storageUsage.ts`, `src/features/config/components/StorageUsage.{tsx,module.scss}`, `src/features/config/components/sections/AnalyticsSettingsFields.tsx`, `src/i18n/locales/*`, `tests/storageUsage.test.ts`.

**Recorded validation:** On 2026-11-18, Filesystem bars, accounting disclosure, one-minute visible-page refresh, stale reading retention and connection guards remain. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

**Last updated:** 2026-11-18

### DL068 — Kiro credit pricing in analytics

Analytics supports the Kiro USD-per-credit setting, displays reported credits and the applied rate on events, and includes credit-based cost in analysis totals while hiding its category from the breakdown and model table. Incomplete token breakdowns use the generic partial-data presentation. Manual pricing overrides retain precedence. The credit editor appears only when the server exposes the setting; token-rule updates remain compatible with older servers. Events without credit fields remain supported.

**Implementation evidence:** `src/features/analytics/**`, `src/services/api/analytics.ts`, `src/types/analytics.ts`, `src/i18n/locales/**`.

**Recorded validation:** `bun run verify` passes 2,138 tests, lint, TypeScript and production
build. Desktop and mobile CDP checks against the Docker app verify four visible
token categories, hidden costs in totals and percentage denominators, and retained
rate-editor and event-credit details. Mixed token/credit fixtures preserve full
monetary totals without page overflow. Earlier live Kiro checks cover metering,
rate editing, restart and repricing. The canonical panel bundle and repository
Docker image build successfully.

**Last updated:** 2026-10-27

### DL069 — Model cost modal and cache-hit efficiency

Model Cost Efficiency replaces its cache-write column with a sortable cache-hit rate (cache-read tokens over all input tokens, the Overview ratio); zero-input rows show a dash. Clicking a row opens a modal with the model's family logo, provider and cost share, KPIs, a stacked cost history split by provider and service tier, and cost and token category bars. The provider and cost share sit under the model name in the modal header. The chart uses monotone smoothing and a bottom-right legend of plain line swatches. Tier colors skip the four token-component hues so they never read as a category in the bars below. The compact tooltip shows one row per tier, plus labeled rates and multipliers only when they differ from the base. It flips to the left of the cursor on the chart's right half and uses date-only headers for daily buckets. The category bars use the Usage page's token colors, with inline, non-interactive legends. Shares appear in their titles. Table rows use the shared table hover, without a focus highlight that lingered after the modal closed. Each cost cell keeps its share inline beside the amount, and zero-token models show a dash instead of "Price unknown". The series comes from CPA's `model_cost_series` query, prefetched on row hover or focus and cached per selection for 30 seconds, so nothing loads up front and touch taps still work. The modal stays open across analytics auto-refresh, restores focus to its row, dims the whole page, and distinguishes unknown prices and missing token data from missing requests.

**Implementation evidence:** `src/features/analytics/views/analysis/**`, `src/services/api/{modelCostSeries.ts,modelCostSeriesCache.ts}`, `src/types/analytics.ts`, `src/i18n/locales/**`.

**Recorded validation:** `bun run verify` passes 2,203 tests, lint, TypeScript and production build. CDP checks on desktop and mobile in both themes confirm one request per hovered row and none on open, a modal that survives a 67-second refresh, focus return, a three-tier tooltip inside the chart, and the unknown-price and zero-token states.

**Last updated:** 2026-10-30

### DL070 — Event pricing, session, and outcome details

The event detail sheet shows the recorded pricing as a component, tokens, rate, and cost table, with the app's cost formatting (exact values in titles). A one-line `×N` tier caption sits above it and a footer row shows the total. The uncached row is labeled "Uncached input", and zero-token rows keep their rate but show a dash for cost. Kiro events show credits used, price per credit, and total; events without a snapshot read as not recorded. Client to CPA shows the session ID beside the request ID. An identity CPA derived from the conversation because the client sent none (`derived:`, `ctx:`, `lcp:`) is shown too, with a "Derived by CPA from the conversation" note, and the Session ID filter matches it; "Not sent by client" remains for captured requests without any identity. Provider and CPA-to-client errors use the shared JSON highlighter when the payload parses as JSON, and the plain error tone otherwise. Sections have a single divider, and for client-side failures the error class appears in the failure-point section. Outcomes come from CPA: canceled events use a neutral badge, keep the reached provider step, mark the client disconnect on the return leg, label the payload "Disconnect reason", and show no failure point. Event filters add a debounced Session ID field (spell-check off, on one row with Clear filters) and replace the success/failure selector with one Outcome control (All, Success, Failure, Canceled); legacy `result=` links map to outcomes.

**Implementation evidence:** `src/features/analytics/views/events/**`, `src/features/analytics/views/Events.tsx`, `src/features/analytics/query.ts`, `src/types/analytics.ts`, `src/i18n/locales/**`.

**Recorded validation:** `bun run verify` passes 2,203 tests, lint, TypeScript and production build. CDP checks cover token, Kiro, and historical pricing variants, a real canceled stream, a provider-hop error, raw and absent session IDs, and typing into Session ID at 50 ms per key without lost characters.

**Last updated:** 2026-10-28

### DL071 — Quota history chart with drain projection

On a provider tab, a quota history chart replaces the summary card. Its header leads with the live "N%" figure at display size and "of M% tier" beside it, falling back to the "Quota history" title while no live total exists. Three figures read off the charted series sit on the right: Pool empty (the first projected instant at zero, or "Not by" the span's end), Next reset (the soonest projected refill with its size, e.g. "+100% Wed 1:35 PM"), and the observed burn over the last 3 hours as %/h, netting out refills. CPAMC posts per-credential window samples to CPA after each refresh, once per fetched reading, so revisiting the page does not re-post cached readings as new ones. It rebuilds the hourly total with the same aggregation as the live summary. A credential's last sample carries forward until an unobserved reset, and a credential with no reading for 24 hours (disabled, removed, or failing to fetch) leaves the total instead of blanking it. Samples without a plan, such as CPA's hourly Claude samples, reuse the credential's last recorded plan. The chart spans the Quota windows weekly range with the plot stretched to the heading's edges, local-midnight day rules matching the Quota windows cells, "Fri 23" style day labels, and a "Now" marker that rises above the plot to its label and ends in a dot on the live reading. It scales to the visible capacity on two round ticks, with faint grid rules and a capacity line that stays out of the tooltip. The remaining line is lightly smoothed over a vertical gradient fill in the provider's Quota windows color; the projection is a dashed line over a fainter fill, and each projected refill is labeled with its size ("+50%"); credentials refilling within about seven hours of each other merge into one label and one Next reset figure. The tooltip is one line, "Nov 5, 2026, 11:29 AM · 70% left · Projected", using the analytics date format. The legend calls the recorded line "Recorded", and the tooltip uses the same series name. A legend footer names the charted window and explains the total and projection. The dashed projection starts from the credentials behind the live summary and falls back to stored samples only without live readings, so a disabled or failing credential does not suppress it. Each credential drains at its net drop per reset cycle over the last week, so fluctuating or stale readings do not inflate the rate, and refills at the live reset times. The All tab is unchanged, and the chart is hidden when analytics is unavailable.

The shared Quota windows timeline adopts upstream calendar-boundary cells with elapsed-time widths across DST changes. Used fills are measured against the full window before clipping; projected windows do not reuse stale usage. Claude anchors on the reported weekly limit. Fork Z.AI/OpenCode Go lanes, localized window labels and percentage formatting remain alongside these fixes.

History uses the same updated plan ratios as the live summary: Codex Pro 100/200/500 are 10/20/50 Plus units; Claude Max/Ultra are 5/10 Pro units while stored `plan_max5`/`plan_max20` IDs stay valid. Verified Ultra samples contain the weekly windows that were actually reported, with no invented five-hour sample or projection.

Antigravity timeline groups retain independent account/pool lanes within the fork window gating, history, drain/refill projections and DST-safe cells.

**Implementation evidence:** `src/features/quota/components/QuotaHistory.tsx`, `src/features/quota/components/QuotaTimeline.tsx`. Tests: `tests/quotaHistory.test.ts`, `tests/quotaTimeline.test.ts`, `tests/quotaTimelineDst.test.ts`, `tests/antigravityQuotaTimeline.test.ts`. `src/features/quota/**`, `src/services/api/quotaHistory.ts`, `src/i18n/locales/**`; tests: `tests/{quotaHistory,quotaTimeline,quotaTimelineDst,claudeUltraQuota}.test.ts`, `tests/fixtures/claude-ultra-usage.json`.

**Recorded validation:** On 2026-11-18, History samples/drain/refill models and DST-safe cells survive; new Antigravity group lanes preserve independent pools. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

**Last updated:** 2026-11-18

### DL072 — ClickHouse server mode in storage, settings, and analytics health

CPA can store analytics and request capture in ClickHouse (CPA DL060). When the storage response includes ClickHouse, Collection and storage renders one stacked bar per ClickHouse disk with the same legend, formatting, and measured-source disclosure as local volumes. The segments are CPA analytics, request logs and transcripts, other CPA tables, other ClickHouse data, other files, and free space. An unreachable ClickHouse shows an inline unavailable state, and local volumes stay visible.

The same section edits the ClickHouse DSN (as a password input), database, telemetry retention, and agent-query limits, with restart hints for the DSN and database. The visual editor leaves untouched YAML as it was and writes numeric fields as numbers. Analytics copy in all six locales describes ClickHouse storage and its DSN requirement. SQLite now appears only for the one-time legacy import and the files beside it, and backup and maintenance copy describes logical exports and ClickHouse checks.

Analytics health shows the legacy analytics import and the legacy request-log import as status chips: pending, running, done with counts, failed with the reason, or abandoned with the reason. Telemetry health loads in parallel. When it is unavailable, including a 503, the request-log item is hidden and analytics health still shows. Servers without these fields keep the previous health view.

Restart and security explanations remain visible beside InfoTips; logical import and ClickHouse health states retain their independent failure handling.

**Implementation evidence:** `src/features/config/visualConfigServer.ts`, `src/features/analytics/views/manage/maintenanceModel.ts`. Tests: `tests/visualConfigClickHouse.test.ts`, `tests/analyticsLegacyImport.test.tsx`. `src/features/config/{storageUsage.ts,components/StorageUsage.tsx,components/sections/AnalyticsSettingsFields.tsx,visualConfigServer.ts}`, `src/features/analytics/views/{Maintenance.tsx,manage/maintenanceModel.ts}`, `src/services/api/{storage.ts,analytics.ts}`, `src/types/{analytics.ts,visualConfig.ts}`, `src/i18n/locales/**`, `tests/{analyticsLegacyImport.test.tsx,visualConfigClickHouse.test.ts}`.

**Recorded validation:** On 2026-11-18, ClickHouse settings and legacy analytics/request-log import diagnostics remain; restart/security copy is kept visible here. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

**Last updated:** 2026-11-18

### DL073 — Unified Routing page, rule-based routing dry run, and event routing decisions

One Routing page has two route-backed tabs using the shared segmented control. Priority tiers at `/routing/tiers` preserves upstream's board, policy controls, credential writes and config patch flow; plain `/routing` redirects to that route, while Rules stays at `/routing/rules`. The board tab is “Priority tiers”. Rules at `/routing/rules` keeps the fork's SectionCard, field rows, striped base layers, rule editor and dry-run aside. The Config Panel no longer has a Routing section; its remaining sections are numbered 01–06. Retry, cooldown and other Network controls stay in place. The Config Panel search only supports section targets, so routing-only entries are removed; auth-file weight help links directly to Rules.

The Rules precedence stack runs weakest to strongest: strategy, read-only priority tiers, custom rules, session affinity, routing gate. Strategy chooses among eligible credentials in the applied rule pool or the highest available priority tier. Higher priority numbers win, and only the highest tier with a usable credential serves unless a custom rule or session binding overrides priority. Priority rows group the credential endpoint's results highest-first in a shared two-column grid sized to the widest localized tier label, with priority on the left and aligned, wrapping status chips on the right; mobile puts each label above its chips. Chips use the existing provider display names, API-key configured names when present, and dot states in precedence order disabled, error, cooldown, then usable; disabled chips are dimmed. Each chip is a button that opens a rich tooltip on hover or keyboard focus, and a click or tap pins it open (the shared `Tooltip` gains `pinOnClick`, so touch devices reach it too): label (plus the key's own label when a configured entry name replaced it), provider and kind, OAuth account or API-key endpoint, weight and prefix, success and failure counts, last refresh, and for problem states the HTTP status and error code, the sanitized upstream message (JSON bodies reduced to their message), sign-in and unavailability flags, next retry, and up to three per-model or credential cooldowns with reasons. Visually hidden text keeps the state in the accessible name. The details come from CPA's secret-free routing credential fields (`account`, `base_url`, `status_message`, `error_message`, `error_code`, `error_http_status`, `unavailable`, `next_retry_after`, `quota_*`, `requires_sign_in`, `last_refresh`, `success`, `failed`); older servers show an update hint. Routing cooldowns read CPA's snake_case `model_key`, `backoff_level` and `http_status`. Fixed-layer stripes mix 2.5% foreground into the background, half the original 5%. They link to the tiers tab from a right-aligned “Edit tiers” action. The strategy uses equal configured weights in the cross-tier rule pool. Dry-run traces label it “custom rule pool” when CPA sends `tier.rule_pool`. Affinity overrides rules while the binding remains routable, and gates always apply. The rail and legend describe precedence only, not evaluation order. Fixed layers retain the existing striped background and base badges without a misleading group heading around nonadjacent layers.

Rules owns a fresh visual-config draft on mount, accepting updates only for strategy, rules, session-affinity enable/TTL/rebind/subagents and force-model-prefix. It reuses `useVisualConfig`, `useConfigDocument`, the config diff confirmation, and `buildConfigPatch`/`applyConfigPatch`: saves re-read the server before preview and again before writing, merge only edited fields, preserve unknown config and concurrent credential changes, recover partial writes, and clear/refresh the config cache. The shared RoutingSaveBar provides save/discard, routing-rule validation blocks save inline, the navigation guard protects dirty drafts including tab switches, and header refresh asks before discarding and is ignored while saving. Disconnected and read-only sessions cannot edit; the scoped route allowlist also excludes Routing for read-only sessions.

Custom rules use a client-id draft list. A dashed placeholder adds a rule: it is the empty state, then sits under the last rule and appears only while every rule is valid, so drafts are finished one at a time. Each rule has an inline name, enable switch, duplicate/delete, keyboard move up/down plus native drag reordering, a WHEN → ROUTE TO summary, and a recursive ALL/ANY/NOT condition builder over model, api-key, client and header with the server's operator set and limits. The field and operator menus open at least 300px wide and describe every option (for example, "is" is an exact case-insensitive value, "matches" a `*`/`?` wildcard, "regex" a case-sensitive regular expression); `Select` gained an optional `dropdownMinWidth` for this, and its trigger text now fills the space after an option icon. Condition selects, inputs and the `in` token box share one 36px height. Model, API key, client and header carry an icon in the field menu, its trigger, the rule summary and the event condition line; one splitter places the icons in both panel-rendered and CPA-rendered condition text, skipping quoted values, list values and header names. `routing.rules` is written with an AST-preserving writer that reuses baseline nodes, so unchanged rule nodes retain their fields and comments in the generated YAML preview; serialization may reformat them (the server rejects unknown rule fields, so none reach the editor from a valid config). Comments outside the rules list are kept; comments inside the list, on or between rule items, are lost when a save applies the JSON PATCH, exactly as with the existing payload rule lists. The null `routing` section is normalized on first write, rebases re-align editor ids, and every server save checks the edited list against the loaded or recovered baseline with `assertConfigListsUnchanged(['routing','rules'])`, including confirmation retries. Concurrent list changes block the save with the existing conflict notification; discard/reload recovers the draft. The shared hook applies the same protection to Config Panel payload lists. Client validation mirrors the server's structure rules (one operator, non-empty values, regex length, non-empty route-to, depth/node/target/rule limits counted on the serialized tree) plus a conservative RE2 check (inline flags and `(?P<name>` are rewritten before a JS parse; lookarounds and backreferences are rejected) that flags only patterns Go would reject, so the server's save error stays the final word, and blocks saving with an inline message per rule. Route targets are picked from `GET /routing/credentials`; configured API-key names are normalized into credential labels at the API boundary and chips show provider and a disabled badge, and unknown ids render as removable missing chips; Home mode shows a notice that custom rules are ignored. The side panel posts the current draft rules to `POST /routing/dry-run` (debounced, side-effect free) and renders the trace as the winner card plus the existing rules, strategy/tier, affinity and gate trace rows, including rule statuses, tier pool and pick (or "not predictable"), affinity state, and blocked candidates with reasons; a rejected draft shows the endpoint's message and path inline. Both dry-run surfaces send the selected key label as the renamed `api_key` request field, which CPA also accepts as a full key ID or raw key secret. All seven locales carry the new copy.

Usage → Events → Event details gains a "Routing decision" section directly after "Request path", fed by the event-detail `routing_trace`. A verdict line shows the routed credential and how it was chosen (strategy, session binding, pin, plugin, paid credits, or Home) with the applied rule; the applied rule's rendered condition sits on its own muted line, with a fell-through marker when a matching rule could not be used. A compact dot matrix has one column per candidate and lists its existing layers from weakest to strongest (strategy, custom rules, session affinity, routing gate), matching the Rules stack and aligned with CSS subgrid; glyphs show wanted, overridden, bound, kept, broken, held, gate-passed and blocked states, with each blocked cell drawing its gate reason's icon in red (a piggy bank for a quota-reserve hold, a snowflake for cooldown, and so on), the deciding row carries a crown chip, and the routed column has an accent band. Every cell, row and the verdict explain themselves in tooltips on hover and keyboard focus. More than 16 candidates collapse untargeted blocked credentials into one "+N blocked" cell. Traces are normalized at read time (null arrays become empty, malformed traces hide the section), and events without a trace omit the section.

The two tabs share strategy and session-affinity keys and load fresh on mount. The rule/trace API contracts and upstream board contracts remain together in their API and type modules; the analytics decision matrix keeps its existing presentation.

`replace` participates in every payload-list dirty, baseline, rebase and concurrent-list guard alongside Routing rules. Ordered role/path replacements, RE2 patterns, explicit empty operands and unknown siblings survive coordinated saves with the matching backend; structured keys, analytics and canonical Signature Stabilization remain preserved.

**Implementation evidence:** `src/features/routing/rules/RulesPage.tsx`, `src/features/routing/rules/{PriorityTiers,CredentialDetails}.tsx`, `src/components/ui/Tooltip/Tooltip.tsx`, `src/services/api/routing.ts`, `src/hooks/useVisualConfig.ts`; CPA `internal/api/handlers/management/routing.go`. Tests: `tests/routingRulesPage.test.ts`, `tests/routingStrategyViz.test.ts`, `tests/visualConfigRoutingRules.test.ts`, `tests/configSaveLifecycle.test.ts`, `tests/analyticsEventRouting.test.ts`. `src/features/routing/{RoutingPage,RoutingTabs}.tsx`, `src/features/routing/rules/**`, `src/features/config/{ConfigPage.tsx,constants.ts,searchIndex.ts,hooks/useConfigDocument.ts}`, `src/features/analytics/views/events/**`, `src/components/ui/{icons,Select,RoutingConditionText}.tsx`, `src/components/ui/routingIcons.ts`, `src/hooks/useVisualConfig.ts`, `src/types/{visualConfig,routing}.ts`, `src/services/api/routing.ts`, `src/i18n/locales/**`, `tests/{routingRulesPage,routingSection,visualConfigRoutingRules,visualConfigRebase,configSaveLifecycle,configFieldParity,configUiState,configSettingLayout,configOAuthBehaviorUi,configServerUi,analyticsEventRouting,routingStrategyViz}.test.ts`.

**Recorded validation:** On 2026-11-18, Unified Routing tabs, scoped draft saves, list conflicts, rule dry runs and event decisions remain integrated. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

The priority-chip follow-up passes `bun x bun@1.4.3 run verify`: 2,645 tests across 248 files, 22,988 assertions, clean ESLint, TypeScript compilation and the single-file build. Vite retains its native-loader `__dirname` warning and reports plugin timings. The canonical Docker bundle build passes. Isolated Chrome CDP checks against a loopback CPA with fake named API-key groups verify disabled/error/cooldown/usable colors, shared desktop chip alignment, mobile label stacking, no horizontal overflow or page errors, and softer stripes in light/dark. Screenshots cover 1440×900 light/dark and 390×844 light; error, cooldown and disabled response states are injected for this fixture.

An isolated Chrome check against a Docker-hosted CPA fixture shows the custom rule pool with both P0 and P-10 in Rules dry runs at 1440 px and 390 px. The fixture confirms six fresh requests match their dry-run picks, with three selections from each tier under weighted round robin.

The chip-tooltip follow-up passes `tests/routingRulesPage.test.ts` (CPA detail normalization, snake_case cooldown fields, tooltip markup, JSON message extraction), ESLint and TypeScript; CPA passes `TestGetRoutingCredentialsIsSecretFreeAndComplete`, which also proves Bearer tokens and `token=` values in messages are redacted and API-key credentials carry no account. Against a loopback CPA whose fake upstream returns 429 for one key, keyboard focus on that chip showed its key label, endpoint, "0 succeeded · 1 failed", "Error: HTTP 429" and "Rate limit exceeded for this key". After Sol QA, a click pinned the tooltip open after the pointer left, and an outside click or a second click closed it; the endpoint shown for a configured `https://user:pw@…/v1?key=…` was `https://127.0.0.1:18401/v1`.

**Last updated:** 2026-12-11

### DL074 — Scoped management keys and read-only sessions

Login reads `GET /session` before anything else and keeps its `scope` (`full-access` or `read-only`) in the auth store for that session only: it is never persisted, is cleared at the start of every login and on logout, and a scope answered for a connection that changed mid-login is discarded and fails that login. It checks that the login still owns the connection immediately after the scope read and before fetching config. A backend without the route (404) keeps its single full-access key, so older CPAs and the legacy-backend diagnosis behave as before; an unrecognized scope value is treated as read-only. Full-access sessions then fetch the full config as before. Read-only sessions never request it, nor plugin resources, the auth-file count, or other privileged preloads; the header shows a persistent "Read-only" marker. Their routes and sidebar come from one allowlist (`src/router/sessionAccess.ts`): Dashboard (`/`, the read-only home, and `/dashboard`), Logs Viewer, Management Center Info, Quota, Routing → Dry run, and the Analytics usage pages and model leaderboard; every other route redirects to the Dashboard and the Analytics Management group is hidden.

Instead of the full config, read-only sessions read the secret-free `GET /overview` summary (runtime flags, retry count, routing strategy, proxy URL, client and provider key counts). The API layer normalizes only those fields, and `useOverviewStore` holds the summary per connection with a TTL cache, in-flight deduplication, and a connection-revision guard; it is never merged into the full `Config`. `src/stores/sessionRuntime.ts` gives Dashboard, Logs, and System one runtime view: the full config for full-access sessions, the overview for read-only sessions, so read-only Logs follow the real file-logging and request-log flags. The read-only Dashboard takes key counts from the overview, shows the model count as unavailable (it never reads client API keys or calls `/v1/models`), hides the WebSocket-auth and model-prefix toggles the overview omits, and shows only links to permitted pages. Its traffic treats `api-key-usage` identities as opaque, and because read-only credential listings omit API-key accounts, API-key credentials are counted from `api-key-usage` alone. Logs keep viewing, filtering, downloads, and auto-refresh, but hide and refuse the server-side clear. Management Center Info keeps version checks and local login-storage actions; it skips the model list and cannot open the request-log toggle. On Quota, read-only sessions keep viewing and refreshing quota but do not see the Codex reset, credit-overage, or Claude reset-grant spend actions and do not post quota-history samples. The UI is not the security boundary: CPA enforces the scope on every request. Login generations and connection revisions also guard successful and failed config completions, so an old admin login cannot overwrite a newer session or restore remembered credentials after logout. The shared Axios client stamps each request synchronously and suppresses version, plugin, and logout events from earlier connections, including a switch away and back.

Read-only Kimi requests select an official allowlisted quota URL from the credential identity without downloading secrets; full-access sessions retain credential-based domain resolution. Antigravity uses sanitized project metadata and never falls back to a credential download in read-only sessions. Google AI Ultra quota needs the full config, so it refuses read-only sessions before any config, model-definition, or upstream request and shows the translated unavailable message. Plugin quota requests use the server-selected `quota_plugin_id`; missing metadata produces a quota error without requesting the privileged plugin list. Meta shows an explicit read-only limitation before any download or upstream request because its existing quota flow mints an API key; no observational Meta quota endpoint or cached response is exposed by the current backend. Native Copilot quota downloads the credential to read its GitHub token, so read-only sessions get a translated limitation before any download; a host-selected Copilot quota plugin still uses the plugin route. Plugin provider artwork comes from the privileged plugin list, so read-only sessions show built-in artwork. The System page shows the server ID only to full-access sessions. Provider resource and native connection delete confirmations capture the connection revision when they open; confirming deletes nothing unless the same connection is still connected, full access, and no provider mutation is running.

A full-access-only Management Keys page (`/management-keys`, Control group) lists key metadata (name, scope) from `GET /management-keys` and creates, edits (name and scope), rotates (new key only), and deletes keys through `POST`, `PATCH /:id`, and `DELETE /:id`. The key field is a concealed password input; the supplied key lives only in the open dialog's draft, is sent once, and is never stored, logged, or shown again. Edits send only changed fields. Upstream has a single management key and no scopes.

Read-only Routing opens straight on Dry run: the sidebar entry targets `/routing/dry-run`, the other routing tabs are filtered out (so no tab strip renders), and model suggestions skip the full config, so they come from credentials and model definitions only. The API-key selector still lists labels: for read-only keys CPA's `GET /api-keys` returns only `key-identities` (`key_id`, `label`). This needs CPA's read-only allowlist for `GET /routing/credentials`, `POST /routing/dry-run`, and the label-only `GET /api-keys`.

System catalog refresh is absent and its handler refuses execution in read-only sessions. Combined Plugins Installed/Store views retain privileged route gating, and `/plugin-store` redirects to `/plugins?view=store` only within that access boundary.

**Implementation evidence:** `src/router/sessionAccess.ts`, `src/pages/SystemPage.tsx`. Tests: `tests/managementKeys.test.ts`, `tests/readOnlyOverview.test.ts`, `tests/readOnlyQuota.test.ts`, `tests/logRequests.test.ts`. `src/services/api/managementKeys.ts`, `src/stores/useAuthStore.ts`, `src/types/auth.ts`, `src/router/{sessionAccess.ts,MainRoutes.tsx}`, `src/components/layout/MainLayout.tsx`, `src/styles/layout.scss`, `src/features/managementKeys/**`, `src/features/quota/{QuotaPage.tsx,components/QuotaCard.tsx}`, `src/services/api/overview.ts`, `src/stores/{useOverviewStore,sessionRuntime}.ts`, `src/features/dashboard/{DashboardPage.tsx,hooks/useDashboardOverview.ts}`, `src/features/logs/{LogsPage.tsx,hooks/useLogStream.ts}`, `src/pages/SystemPage.tsx`, `src/i18n/locales/**`, `tests/{managementKeys,legacyBackendProbe,kimiQuotaDomain,metaQuotaRequests,readOnlyQuota,readOnlyOverview,logRequests}.test.ts`, `src/features/quota/providers/{copilot,googleUltra}/data.ts`, `src/features/providers/{deleteGuard.ts,ProvidersWorkbenchPage.tsx}`, `tests/providerDeleteGuard.test.ts`, `src/services/api/kimiQuota.ts`, and `src/features/quota/providers/{antigravity,meta,plugin}/`.

**Recorded validation:** `tests/managementKeys.test.ts` proves a replaced connection is
rejected before config fetch. `tests/readOnlyQuota.test.ts` proves read-only
Copilot quota makes no download or API call and Google AI Ultra quota stops before
config, model-definition, or API-call requests, with the translated limitation
present in every locale. Scope-first login, secret-free overview, privileged-route
gating, and concealed management-key drafts remain covered.

**Last updated:** 2026-12-24

### DL075 — Codex assume-requested-service-tier toggle

The Config Panel's Advanced & Experimental section exposes CPA's fork-only `upstream.codex.assume-requested-service-tier` as a "Assume requested service tier" toggle in the Codex group, beside upstream's Codex toggles. It reads and writes the YAML path through the visual-config additions table, defaults to off, and is searchable by label or YAML key. Upstream CPA has no such option.

The service-tier assumption remains default-off and its consequential "new usage only" scope note stays visible alongside routine InfoTip help.

**Implementation evidence:** `src/features/config/components/sections/SectionOAuthBehavior.tsx`, `src/features/config/visualConfigAdditions.ts`. Tests: `tests/configAdditionsLocalization.test.ts`, `tests/configFieldParity.test.ts`, `tests/configOAuthBehaviorUi.test.ts`. `src/types/visualConfig.ts`, `src/features/config/{visualConfigAdditions.ts,constants.ts,searchIndex.ts}`, `src/features/config/components/sections/SectionOAuthBehavior.tsx`, `src/i18n/locales/*.json`, and `tests/{configAdditionsLocalization,configFieldParity,configOAuthBehaviorUi}.test.ts`.

**Recorded validation:** On 2026-11-18, Codex service-tier assumption remains default-off, typed, searchable and serialized through its canonical v8 key. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

**Last updated:** 2026-11-18

### DL076 — Usage page spacing and mobile layout refinements

The Usage workspace keeps its layout but tightens the details that read as defects. On phones the
shell header keeps the same "Ready" status pill as desktop followed by the "Updated" time instead
of hiding the label behind a bare status dot, and the tab strip hides its scrollbar track on coarse pointers because the edge
chevrons and fades already signal hidden tabs. The filter card sizes the API-key and Rank-by fields
with an explicit width so single-key selections fit and both fields stay on one row until the card
wraps them under the range picker; the time-range trigger tooltip spells out the resolved bounds in
the range's time zone instead of raw ISO nanosecond strings. Overview's daily averages become
label/value rows on mobile, and the Model Cost Efficiency table keeps model names and the
partial-data badge on one line. Keys catalog cards on phones read top-down instead of as a
two-column grid of eleven equal metrics: rank, label, and status in the head; total tokens and
estimated cost as the two large numbers with the share bar under them; requests and output window
in a muted strip; key ID (only for labelled keys), top model, config indexes, and unpriced tokens
as label/value rows; and last and first activity side by side at the foot of the card.

On phones every filter lives in one sheet instead of cards above the content. `MainLayout` exposes
a `HeaderActionSlotContext` node (`src/components/layout/headerActionSlot.ts`, rendered as
`.header-action-slot` with `display: contents` inside `.header-actions`) and `AnalyticsShell`
portals a sliders icon into it on filterable Usage tabs at or below 768px, with a count bubble for
active filters (a key selection counts once; views report their own count through
`setViewFilterCount` on the shell context). The icon opens a `Sheet` holding the shared range, key,
and rank-by controls plus a host element (`filterSheetHost`) that `Events.tsx` portals its Event
filters card into; the cards inside the sheet drop their chrome (`.filterSheet` in
`Analytics.module.scss`). Desktop keeps the inline filter cards and never renders the icon.

Events on phones lists attempts as two-line rows (`.eventList`/`.eventRowButton` in
`Events.module.scss`) instead of a card nested in a card per attempt: an outcome dot (emerald
succeeded, coral failed, amber canceled) and the model on the first line, the time and the key's
label (short id only when unlabeled) on the second, the whole row as the tap target with the
table's row label as its accessible name, and a trailing chevron. The Columns button is desktop
only because column preferences drive the table, not the row list or the export, and the Export
select collapses to its download icon on phones (`.exportSelect` mobile rule; the trigger shows the
option icon on every width). `Pagination` spans the full width on phones with a shrinkable page
label so Previous, the label, and Next share one line, and uses the new `IconChevronRight`. The
Overview daily averages keep three inline columns on phones with bottom-aligned figures.

At or below 768px, top-level Usage cards drop their padding, border, background, and shadow so
charts and lists use the full content width. A hairline under each card separates neighbours. The
workspace carries `data-analytics-page`, and the rule matches only `usage`. Cards nested in a card
(Keys rows) and the Overview KPI tiles (`data-analytics-tiles` on the summary stack) keep their frame.
The tab strip no longer overflows vertically. The active underline hung 1px below the scroller
(`bottom: -1px`), and iOS rubber-banded that axis well beyond 1px on touch drags. The underline now
sits inside the tab, and the scroller overlaps the nav's bottom rule by 1px so the underline still
covers it. The scroller also sets `overflow-y: hidden`, because `overflow-x: auto` alone computes
`overflow-y: auto`. Token Usage Over Time renders its legend as HTML toggle buttons in normal flow
(`.chartLegend`, shared with Usage Distribution), so it wraps on phones instead of overlapping the
plot. The hidden ECharts legend only carries `selected`. The latency p95 TTFT label grows toward
the plot interior, so a marker at the axis floor is no longer clipped. The mobile latency summary
gets a top margin. The Keys card list gets the desktop table's 12px top offset, so the first card
no longer touches the pricing disclosure.

**Implementation evidence:** `src/components/ui/RouteTabs.module.scss`. `src/features/analytics/AnalyticsShell.tsx`, `src/components/layout/MainLayout.tsx`. Tests: `tests/analyticsRange.test.ts`, `tests/analyticsAnalysis.test.ts`, `tests/analyticsTabsKeyboard.test.ts`. `src/features/analytics/{Analytics.module.scss,AnalyticsShell.tsx,AnalyticsShellContext.ts}`, `src/features/analytics/views/overview/Overview.module.scss`, `src/features/analytics/views/keys/KeysView.module.scss`, `src/features/analytics/views/analysis/{Analysis.module.scss,ModelCostModal.module.scss}`, `src/features/analytics/views/Events.tsx`, `src/features/analytics/views/events/Events.module.scss`, `src/components/layout/{MainLayout.tsx,headerActionSlot.ts}`, `src/styles/layout.scss`, `src/components/ui/{DateRangePicker/index.tsx,Pagination.tsx,Pagination.module.scss,icons.tsx}`, `src/features/analytics/AnalyticsPage.tsx`, `src/features/analytics/views/overview/OverviewKpis.tsx`, `src/features/analytics/views/analysis/{TimeSeriesCharts.tsx,UsageDistribution.tsx,analysisModel.ts}`; tests: `tests/analyticsRange.test.ts`, `tests/analyticsAnalysis.test.ts`, `tests/analyticsTabsKeyboard.test.ts`.

**Recorded validation:** On 2026-11-03, `bun run verify` passes tests, lint, TypeScript, and the production build. Against a local CPA in ClickHouse server mode seeded with 37 days of synthetic traffic across five labeled keys and seven models, isolated Chrome CDP checks of Overview, Analysis, Keys, and Events at 1440px and 390px in light and dark themes found no document or main-area horizontal overflow and no console errors; the Keys filter bar was also checked at 1180px and 1024px. The phone pass also confirmed the header filter icon appears only on phones, that the sheet shows the shared controls plus Event filters on the Events tab and Rank by on the Keys tab, that choosing an outcome in the sheet filters the list and shows a count bubble on the icon, that tapping a row opens the event detail sheet, that the pagination row fits one line at 390px, and that the desktop filter cards, table, and Columns control are unchanged.

On 2026-11-05, `bun run verify` passed 2,935 tests, lint, TypeScript, and the production build. The
new option and source tests fail against the previous source. Isolated Chrome CDP checks ran
against a local CPA in ClickHouse server mode with seeded traffic. At 375px, before the change, the
token legend ended 116px into the SVG while the plot started at 28px. A raw vertical touch drag
scrolled the tab strip by 1px, and the strip measured 41px of content in a 40px box. After the
change, the legend ends above the plot, the strip measures 40px in 40px, the same drag leaves it at
0, and horizontal drags still scroll it. Headless Chrome does not rubber-band, so the iOS drag
itself was not reproduced here. All four Usage tabs had no document
overflow or console errors at 375px. Desktop at 1440px and phone at 390px, in light and dark, kept
the chart layout, and mouse and keyboard legend toggles hid and restored series. The owner then
confirmed on an iPhone that the tab strip no longer moves vertically. The pricing disclosure
measured 0px above the first key card at 375px and 12px above the desktop table; both now measure
12px.

On 2026-11-05, `bun run verify` passed 2,935 tests, lint, TypeScript, and the production build. The
new option and source tests fail against the previous source. Isolated Chrome CDP checks ran
against a local CPA in ClickHouse server mode with seeded traffic. At 375px, before the change, the
token legend ended 116px into the SVG while the plot started at 28px. A raw vertical touch drag
scrolled the tab strip by 1px, and the strip measured 41px of content in a 40px box. After the
change, the legend ends above the plot, the strip measures 40px in 40px, the same drag leaves it at
0, and horizontal drags still scroll it. Headless Chrome does not rubber-band, so the iOS drag
itself was not reproduced here. All four Usage tabs had no document
overflow or console errors at 375px. Desktop at 1440px and phone at 390px, in light and dark, kept
the chart layout, and mouse and keyboard legend toggles hid and restored series. The owner then
confirmed on an iPhone that the tab strip no longer moves vertically. The pricing disclosure
measured 0px above the first key card at 375px and 12px above the desktop table; both now measure
12px.

**Last updated:** 2026-11-18

### DL077 — Floating back-to-top control

Every page gets a bottom-right "Back to top" button styled like the floating header cluster
(`BackToTopButton` in `src/components/layout/BackToTopButton.tsx`, mounted by `MainLayout`; styles
under `.back-to-top` in `src/styles/layout.scss`). It stays hidden, unfocusable, and out of the
accessibility tree until the reader is more than two viewport heights down, then fades in and scrolls
the main area back to the top on click. Desktop scrolls the content column and phones scroll the
window, so the component watches both and resets both; smooth scrolling yields to the reduced-motion
preference. The label is `header.back_to_top` in all seven locales.

**Implementation evidence:** `src/components/layout/{BackToTopButton.tsx,MainLayout.tsx}`, `src/styles/layout.scss`, `src/i18n/locales/*.json`.

**Recorded validation:** On 2026-11-03, `bun run verify` passes. Isolated Chrome CDP checks at 1440px and 390px confirmed the button is hidden at the top and at 1.9 viewport heights, visible at 2.5, and hidden again after a click returns the page to the top, with no console errors.

**Last updated:** 2026-11-03

### DL078 — Imported colour palettes and grouped theme picker

Besides the four built-in themes, the theme menu offers fifteen palettes from Monkeytype's
open-source theme catalog: Nord, Iceberg Dark, Catppuccin, Dracula, Gruvbox Dark, Rosé Pine, Mashu,
Midnight, Terra, and Fledgling (dark), and Rosé Pine Dawn, Solarized Light, Gruvbox Light, Iceberg
Light, and Lilac Mist (light). The theme store keeps `data-theme` as the mode signal (absent,
`white`, or `dark`) that mode-keyed component rules and `resolvedTheme` consumers already read, and
adds `data-palette` on top. A persisted id that is no longer in the catalog falls back to `auto`.

Each palette names six source colours in `themes.scss` (Monkeytype's bg, subAlt, main, text, error,
sub). `src/styles/_palette.scss` derives the full token set from them. Text tiers, the accent,
status colours, badges, chart success/failure markers, and medal ink are pushed along OKLCH
lightness at build time until they clear their WCAG floor on every surface they sit on. Dark
palettes put the darker colour on the page unless `$palette-options` swaps them: Mashu keeps its
grey page with purple cards, and sets its own darker grey `--sidebar-bg` (the sidebar otherwise uses
the card colour). The `success-base`, `failure-base`, and `amber-base` options replace a default
status hue that a palette's accent would absorb: Terra's green accent moves success to teal and its
yellow error becomes red; Fledgling's pink accent turns failures orange and amber yellow; Lilac
Mist's chart failures take its own red instead of the default crimson. Fledgling's surfaces are a
deeper purple than Monkeytype's greys, which would otherwise lighten its accent to a pastel. The
heatmap ramps (Overview activity, Analysis key-by-model) run from the palette's card colour to its
accent instead of the built-in blue. The Latency Diagnostics radar reads `--viz-radar`, which
palettes set to their accent; built-in themes leave it unset and keep the cost line's pink.
Categorical chart colours stay on the mode's tuned sets. Candidates whose accent collided with the
semantic success or error colours (Material, Carbon) or whose card broke the categorical 3:1 floor
(Lil Dragon) were dropped.

Analytics charts register one ECharts theme per mode-plus-palette key, lazily, from the tokens the
document currently paints, and re-create when either attribute changes. The login page and
transition veil take the palette's page and ink colours. Dark-mode secondary and ghost buttons use
`--text-primary` instead of a forced `#fff`, so primary buttons keep `--primary-contrast` under a
light accent. `.status-badge` success/warning/error use the per-theme badge tokens instead of fixed
Sass colours, which also lifts the built-in Light and Dark badges above 4.5:1.

Built-in themes fill primary actions (hero and page-header buttons, save pills, OAuth and search
buttons) and mark active tabs and nav items with text ink. Those sites read `$action-bg`,
`$action-text`, and `$action-hover` from `variables.scss`, which fall back to that ink; imported
palettes set `--action-*` to their accent so the palette's main colour is visible at rest.

The picker (`ThemePicker`) groups Built-in, Light, and Dark chips in a two-column grid. Each chip is
painted in its own palette, shows accent/sub/text dots, and marks the active theme with a ring in
the current accent. On phones the menu anchors to the header pill, goes opaque, and drops the dots
below 360px. Group headings are `theme.group_*` in all seven locales.

**Implementation evidence:** `src/styles/{_palette.scss,themes.scss,components.scss,layout.scss}`,
`src/utils/themeCatalog.ts`, `src/stores/useThemeStore.ts`, `src/types/common.ts`,
`src/components/layout/{ThemePicker.tsx,MainLayout.tsx}`,
`src/features/analytics/components/{chartTheme.ts,AnalyticsChart.tsx}`,
`src/features/analytics/views/analysis/useAnalysisPalette.ts`,
`src/pages/login/{_palette.scss,DotMatrixHero.tsx}`, `src/components/common/LoginRevealVeil.scss`,
`src/i18n/locales/*.json`; tests: `tests/themePalettes.test.ts`, `tests/analyticsPalette.test.ts`,
`tests/analyticsChart.test.ts`, `tests/loginPalette.test.ts`.

**Recorded validation:** On 2026-11-04, `bun run verify` passes 2932 tests, lint, TypeScript, and
the production build. The token suites compile the real Sass and check every palette for text,
accent, badge, medal, and chart contrast, and for accent/status/surface separation. Against a local
CPA with ClickHouse analytics and generated traffic, an isolated Chrome CDP audit measured the
composited contrast of every visible text run on 23 routes in all ten original palettes and the
three built-in baselines at 1440px. No palette fails text that its mode's built-in theme passes,
apart from the intentional half-opacity disabled routing members. Iceberg Dark, Mashu, Midnight,
Terra, and Fledgling were added later the same day and audited the same way against built-in Dark
and the earlier dark palettes; their only misses are the same faded disabled routing chips and
filter fields (Midnight's dimmer ink puts them at 3.0-3.8:1 rather than about 4:1). A follow-up scan
of seven routes with primary actions and tabs in every theme found no new failures after palettes
took the accent for actions. Fledgling's grey surfaces were then deepened to purple so its pink
accent ships unchanged instead of lightened; a rescan of those routes flagged only the same
elements. Picker switching re-themes charts live without console errors, and the menu fits at 390px
and 320px.

**Last updated:** 2026-11-04

### DL081 — Searchable client API-key table

The Config Panel's client API-key editor (DL024) renders keys as a paged table (10 per page)
instead of one bordered card per key, so 30+ keys no longer stretch the page. Columns are name
(label or "Unlabeled", per-key warning badges, and the short key ID, which copies the full ID),
masked key with reveal and copy, limit usage with reset, and edit/delete icon actions. A search
box matches labels and key-ID prefixes; a raw key matches only when pasted in full, so the
filter never confirms fragments of concealed keys. Server warnings are mapped through their
`config_indexes` onto rows as "Weak", "Duplicate", and "ID conflict" badges with explanatory
tooltips, and a "Needs attention" chip filters to those rows; this replaces the unstyled
"N key identity or strength warning(s)" count and the meaningless `#N` row numbers. Keys added
in the current session are pinned to the top with a "New" badge. That list lives only in
component memory: it never reaches browser storage, is not shared between devices, and clears
on reload or connection change. Adding a key clears the search and filter so the new row is
visible. Below 640px each row becomes a card, and a key without limits omits its usage line.

Adding, editing, or deleting a key through the revisioned `/api-keys` endpoints saves it
immediately, so the editor no longer copies the change into the Config Panel draft, where it
showed "Unsaved changes" for work that was already saved. `useConfigDocument.adoptServerChange`
re-reads `config.yaml` instead and makes it the baseline; any other unsaved visual edits are
rebased on top and stay dirty, and Discard restores the post-write server state. CPA builds
without revisioned writes still edit the draft and save through the page's Save flow.

**Implementation evidence:** `src/features/config/components/blocks/ApiKeysCardEditor.tsx`, `src/features/config/hooks/useConfigDocument.ts`. Tests: `tests/apiKeyTable.test.ts`, `tests/configSaveLifecycle.test.ts`.
`src/features/config/components/blocks/{ApiKeysCardEditor.tsx,apiKeyEditorUtils.ts,Blocks.module.scss}`,
`src/features/config/{ConfigPage.tsx,types.ts,hooks/useConfigDocument.ts}`,
`src/features/config/components/{fields/sharedFields.tsx,sections/SectionCommon.tsx,sections/SectionConnectivity.tsx}`,
`src/i18n/locales/*.json`; tests: `tests/{apiKeyTable,configSaveLifecycle}.test.ts`.

**Recorded validation:** On 2026-11-18, Paged searchable concealed key table and post-write baseline adoption survive the new label hints. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

**Last updated:** 2026-11-18

### DL082 — Claude Signature Stabilization setting

The Claude Header Defaults toggle formerly labelled "Stabilize Device Profile" is now
"Signature Stabilization" in all seven locales. Its help text says CPA keeps one stable device
and client profile per credential or API key, distinct from other credentials, and that client
software only upgrades, never downgrading or switching clients. The internal field ID
(`claudeHeaderStabilizeDeviceProfile`) and translation keys are unchanged.

CPA's canonical key is `upstream.claude.header-defaults.signature-stabilization`. Visual config
reads it first, then the backend's historical spellings in the same order CPA applies them:
canonical under `oauth.providers.claude.header-defaults` and root `claude-header-defaults`,
then legacy `stabilize-device-profile` under upstream, OAuth, and root. The first key present
wins, so an explicit canonical `false` beats a legacy `true`. Editing the toggle writes only
the canonical key and deletes every other stabilization spelling, pruning containers it empties
and keeping unknown siblings. Unedited legacy input is left as is. Config search points at the
canonical key and still matches the legacy name.

Canonical-first false precedence and legacy cleanup share the expanded replacement-aware YAML baseline/rebase logic without dropping unknown siblings.

**Implementation evidence:** `src/hooks/useVisualConfig.ts`, `src/features/config/searchIndex.ts`. Tests: `tests/visualConfigSignatureStabilization.test.ts`. `src/hooks/useVisualConfig.ts`, `src/features/config/searchIndex.ts`,
`src/i18n/locales/*.json`; tests: `tests/visualConfigSignatureStabilization.test.ts`.

**Recorded validation:** On 2026-11-18, Signature Stabilization precedence, explicit false, legacy cleanup and sibling preservation pass the focused regressions and post-repair verification. Earlier browser validation against an isolated CPA server loaded a legacy enabled setting,
turned Signature Stabilization off, confirmed the reviewed save, and reloaded the
canonical disabled value. The flow sent one canonical PATCH and no legacy DELETE.
Desktop and mobile screenshots showed the existing toggle layout with no horizontal
overflow or browser console errors.

**Last updated:** 2026-11-18

### DL083 — Opt-in instruction role wrapper for compatible providers

The OpenAI-compatible provider behavior editor includes “Wrap instruction roles”,
off by default. It reads and writes the provider-level `instruction-role-wrapper`
boolean through the v8 configuration API, preserves explicit false and untouched
absence, and keeps the control out of other provider forms. Help text explains
that the option targets upstreams rejecting developer messages and that priority
is conveyed through text, with results depending on the model. All seven locales
include the label and hint. Provider API regressions cover enable, disable,
round-trip, and sibling preservation.

**Recorded validation:** On 2026-11-18, the OpenAI-only instruction-role wrapper retains explicit false, untouched absence and sibling-preserving writes. The pinned Bun 1.4.3 verification passes tests, ESLint, TypeScript and the production build; the post-repair run passes 3,539 tests.

The provider checkbox refactor retains the compatible-provider-only instruction wrapper, explicit false, untouched absence and sibling-preserving writes.

**Implementation evidence:** `src/features/providers/{descriptors.ts,providerBehavior.ts}`,
`src/features/providers/sheets/forms/ProviderBehaviorEditor.tsx`,
`src/services/api/{providers.ts,transformers.ts}`, `src/types/provider.ts`,
`src/i18n/locales/`, and `tests/providerBehavior.test.ts`.

**Last updated:** 2026-11-18

## Sync Checklist

Project-specific checks every upstream sync runs, in addition to the full test suite, lint, typecheck, builds, and a smoke test of upstream and fork features.

- Install with the exact Bun version from `packageManager` in `package.json` and `--frozen-lockfile`, then run `bun run verify`.
- Keep the seven locale files on one key set: take the union of both sides' keys and translate fork-only strings in every locale.
- Scan new non-English locale values for untranslated English, including every plural variant.
- Verify graph and editor mutation actions respect pending-save and disconnected locks, including context menus and settings dialogs.
- Check the pages that fork entries touch against a CPA built from the matching CPA fork commit, in a browser at desktop (1440px) and mobile (390px) widths, in light and dark themes.
- Check the design of every page whose UI the sync changes, including UI adopted from upstream, in every theme: `light`, `white`, `dark` and each palette in `src/utils/themeCatalog.ts`, at both widths. Look at the screenshots, including the hover, focus and dialog states that changed, and measure text contrast (at least 4.5:1, or 3:1 for large text). `--primary-color` is too faint for small text in some light themes. Record any theme, width or state left unchecked under **Limits** in the Merge History entry.
- Push `main` before advancing CPA's `web/management-center` gitlink, then rebuild CPA's panel bundle.

### DL084 — Claude reset grant reconciliation

After a Claude reset grant succeeds, CPA reconciles the affected routing quota before returning the claim response. CPAMC does not issue a second blanket cooldown reset, so unrelated model failures remain in place. The explicit cooldown reset action remains available.

**Implementation evidence:** `src/features/quota/providers/claude/resetGrantOperations.ts`; tests: `tests/claudeResetGrants.test.ts`.

**Recorded validation:** Bun 1.4.3 `bun run verify` passes 3,170 tests, lint, TypeScript, and the production build.

**Last updated:** 2026-11-17

### DL085 — Compact Usage filters with routed-credential and searchable model filters

The Usage page keeps every filter in one card. Time range, API keys (or Rank by on Keys) form the
first row; on Events, Session ID joins that row and a hairline separates a second row of Provider,
Model, Credential, Source, Outcome, and Error class selects ending in Clear filters. Views portal
their fields into a slot of the shell's filter card (`viewFilterHost`), which lives inline on
desktop and inside the filter sheet on phones, so the layout composes without a second card.
Labels are compact secondary text, keeping the Events filters at two rows on wide screens instead
of two cards.

The Credential filter lists the routed credentials from CPA's `credential` dimension, labelled by
credential label, then filename, then a short pseudonym; named credentials sort alphabetically and
removed ones last, and the unattributed `Unknown` bucket is omitted. Selecting one sends the
`credential_id` event filter and round-trips through the URL as `credential`, accepted only as a
64-hex pseudonym. Model and Credential use the shared Select's search field.

**Implementation evidence:** `src/features/analytics/views/Events.tsx`, `src/features/analytics/views/events/Events.module.scss`, `src/features/analytics/{AnalyticsShell.tsx,AnalyticsShellContext.ts,Analytics.module.scss,query.ts}`, `src/features/analytics/components/AnalyticsShared.tsx`, all seven locales; tests: `tests/analyticsContracts.test.ts`, `tests/analyticsEventColumns.test.ts`.

**Recorded validation:** Bun 1.4.3 `bun run verify` passes 3,172 tests, ESLint, TypeScript, and
the production build. Against a live CPA, isolated Chrome CDP at 1440px shows the two-row card, model
search narrowing to `gpt` models, and a Credential pick narrowing events to that credential with the
pseudonym in the URL; the event detail's Credential fact matches. 1024px wraps Session ID and the
selects without overflow; the 390px filter sheet stacks every field with no horizontal overflow.
The Keys tab keeps its Rank by field in the compact card.

**Last updated:** 2026-11-18

### DL086 — Auth Files header actions wrap on phones

On phone widths the Auth Files header action row (Sync model catalog, Refresh all credentials,
Refresh, Upload File) wraps onto extra lines instead of running past the content area, and each
label stays on one line. Upstream keeps the row on one line, so at 390px the clipped content area
cuts off Upload File and it cannot be scrolled into view. Tablet and desktop layouts are unchanged.

**Implementation evidence:** `src/features/authFiles/components/VaultHeader.module.scss`.

**Recorded validation:** Bun `bun run verify` passes. Against a live CPA in isolated Chrome CDP,
Auth Files at 390px (light and dark) and 360px shows every header action inside the viewport with
no horizontal overflow in `.main-content`; 768px and 1440px button positions match the previous
build.

**Last updated:** 2026-11-18

### DL087 — Live Handle request map

The Observe group opens with **Live Handle**, a full-screen map of what CPA is handling right now. API keys, models, and credentials form three columns; an optional session column between keys and models shows which client session (a short digest from CPA, never the raw ID) each request belongs to. Each in-flight request is a dot in its key's colour: it travels through its session and model to its credential, stops at the credential's left edge until the provider acknowledges the attempt (CPA's `ack_at`; any output also counts), then circles it, with a pulsing ring until the first token, sends sparks back to its key while streaming, and returns home with its exact token count when CPA reports usage. A line that would carry more than 14 sparks a second (falling back below 8) pulses softly instead, once a second at its own phase (a 50 ms rise, then a smooth fade) while output keeps arriving, in the colour of the key with the most output on it; that output reaches its key at once. Under a simulated load of about 50 requests in flight this keeps roughly 20–60 sparks on screen instead of 250–375. Key pills show their token total beside a coins icon and session and credential pills their in-flight count beside an activity icon (accessible names still say tokens and busy); idle pills end right after their name. When a count or icon appears or goes, the pill eases to its new width over about 200 ms and the icon or count fades in (both instant under reduced motion), names are re-fitted whenever the map is resized, with widths snapping there since the columns move at once, and an emptied count hides so a returning one fades in again. Columns keep at least 14 px between pills; a column that cannot fit runs on below the fold instead of squeezing. Subagent sessions (CPA's `parent` digest) fold into their root session's pill (stacks are one level deep, and a session that later turns out to be a subagent brings its own subagents along), which shows up to two stacked cards and a layers icon with the subagent count; their traffic rides the parent's lines. Clicking the stack (a press released without dragging) or pressing Enter on it unfolds its sessions just below it, closer together and set in, each led by a bot icon and drawing its own lines, pushing the pills beneath down and dimming everything else; clicking elsewhere, hiding sessions, or the last subagent session leaving folds it again. Retries hop through the model to the next credential with the failed status; failed and cancelled requests drop away, including requests that start and end between two updates. Lines carrying live requests use the theme accent. Model nodes show the lab logo (falling back to the upstream model behind an alias) and credential nodes show the executor logo tinted with the provider type colour.

The map pans (drag the background), zooms (wheel, trackpad or two-finger pinch, 0.4×–3×), drags the dot grid behind it along when panned (the grid keeps its spacing at any zoom), and resets with a control (the refresh icon) or a double-click; nodes can be dragged, and a weak spring drifts them back once released within 96 px of their place (reduced motion puts them straight back), while a node let go further away stays where it was put. During a drag a dashed outline marks the node's place and lights up within that reach. Hovering a node dims the nodes, lines, dots, and sparks that share no request with it. A request links nodes while its dot is on the map or it was in flight within the last 25 seconds (as long as an unused line lingers), and only along lines still drawn, so a node is never lit with no lit line reaching it. Search requests get a separate model node labelled like `gpt-5.6 · search`, so the tool call is visible beside the model that serves it. Active requests retain the model-to-credential line after a provider attempt ends, which keeps Codex tool calls such as search connected to the credential during the idle turn between provider responses. When a Responses request emits any tool calls, its dot can show a wrench and the count. The map setting is off by default and is saved per browser. The tooltip and request sheet show the exact count regardless of the setting. Tooltips sit off a corner of the hovered dot or node and flip away from the canvas edges. A rolling visit total (the shared `RollingNumber` component in `src/components/ui/`: each digit is a 0–9 reel that rolls up as the number rises and down as it falls, other characters swap in place, screen readers get the plain text, and reduced motion swaps without rolling; the engine reports whole totals to a small store, `visitTotal.ts`, which lets the counter change at most every 2 seconds, the first change at once and then the latest at the end of each wait, starting afresh for a new map, and re-renders only the counter), a status line, pause, reset-view, and full-screen controls, a legend that stays at 20% opacity until hovered, and a short self-expiring feed of outcomes overlay the map. A settings button in the header's floating actions opens a dialog that turns the feed, legend, column labels, and session nodes on or off; the choice is kept per browser (`liveHandle.view` in local storage, sessions off by default). Clicking a dot (or pressing Enter on it) opens the request sheet with every attempt. Pause freezes the map; requests that end while paused or while the tab is hidden settle quietly instead of replaying. Token totals settle to CPA's reported counts for every outcome, including usage reported after a request ended, and use CPA's request totals so long websocket sessions beyond its 16-attempt window are not undercounted.

The page follows `GET /v8/management/live-requests/stream` while visible and not paused: a full snapshot, then once a second the requests whose state changed, compact `progress` tuples for requests that only streamed more output, and removed IDs. The client merges these into its own copy; token totals, rates (including requests that start and finish between two events), and the feed are derived in the browser, so every client receives the same bytes. A stream silent for 5 seconds or closed by CPA reconnects with backoff up to 10 seconds; each connection carries a generation, so one that settles after the tab hid or the page left never reconnects or disturbs its replacement. Keys and credentials renamed in CPA's config relabel their pills in place, a node held in a drag is never evicted, and a second finger turns a drag into a pinch that releases the node and its hover. The page is reachable with read-only management keys, never shows raw keys, and under reduced motion holds dots, pills, and counters still. Phones use a compact layout without the legend. The frame loop writes a dot's, ring's, spark's, or effect's attribute only when its value changes, since browsers restyle an SVG element on every attribute write, so a paused or still map does no style work; the tooltip's size is read again only after it changes (a `ResizeObserver` repositions it before paint) and its position is written only when it moves.

Controls, first load and full screen are the shared canvas chrome of DL108, so the map settings stay within reach in full screen.

**Implementation evidence:** `src/features/liveHandle/` (`liveMapEngine.ts`, `LiveHandlePage.tsx`, `liveHandleModel.ts`, `liveBrands.ts`, `useLiveSnapshot.ts`, `viewSettings.ts`, `visitTotal.ts`, `LiveRequestSheet.tsx`), `src/components/ui/RollingNumber.tsx`, `src/services/api/liveRequests.ts` (stream reader and event parser through `apiClient`'s fetch adapter), a non-shrinking track in `src/components/ui/ToggleSwitch.module.scss` so long hints cannot squeeze a switch, the `/live-handle` route and full-bleed layout hooks in `src/router/` and `src/components/layout/MainLayout.tsx` with `src/styles/layout.scss`, all seven locales; tests: `tests/liveHandle.test.ts` (stream merge, progress tuples, the event parser across chunk boundaries, session and parent nodes, the connection loop's stale-connection and silence handling, the visit total's 2-second cadence, `ack_at`, and search model labels), `tests/liveMapEngine.test.ts` (the real engine in happy-dom: signed token settlement for every outcome, late usage, quiet settlement after a pause without stray sparks, requests CPA stops listing, crowded columns, fast failures, the waiting ring, pause, idle websocket turns, idle provider tool calls retaining their credential edge, keyboard-reachable named nodes, the session column and hiding it, node drag and spring return, drag eviction and drag-to-pinch cleanup, hover dimming by the lines requests actually used, forgetting paths a key stopped using once their lines have gone, going dark when a line expires between snapshots, a paused map writing no attributes, a steady tooltip reading its size once, a growing tooltip placed again by its resize observer (which the map disconnects when destroyed), and lighting nothing past the key for a request that failed before any line was drawn, renamed keys, corner tooltips, wheel zoom and reset, the dot grid following the pan but not the zoom, busy icons, session stacks that unfold on a click but not a drag, fold from the background, fold themselves when their sessions leave, keep a running subagent's session, stay one level deep when parents arrive late, push the pills below down with tight spacing and bot-led subagent pills measured after showing, and light late arrivals, crowded lines that flash in their busiest colour, output first seen at a request's end credited once, idle nodes evicted from crowded columns, columns that run on below the fold, nodes parked out of the spring's reach, dots heading for a session that becomes a subagent rerouted to its stack, phone pills that never overlap beside an unfolded subagent, reduced-motion dots that hold still while paused, bots added and removed as parents change, many subagent sessions expiring together in one pass, names re-fitted after the map narrows, reduced-motion dots that just arrived holding still once paused, pill widths that ease (or snap under reduced motion), and dots that wait at a credential's left edge until the provider answers, stay apart afterwards under reduced motion, and hold still while hovered; the stub for SVG text width sits on happy-dom's text prototype and measures zero inside hidden groups, as browsers do), `tests/rollingNumber.test.ts` (roll direction and wrap, settling on the middle run, characters keyed from the right, a non-numeric value rendering once), `tests/managementKeys.test.ts`.

**Recorded validation:** Bun 1.4.3 `bun run verify` passes 3,630 tests (rebased on main), lint, TypeScript, and the production build; the targeted Live Handle suite now passes 53 tests, including the idle provider tool-call edge regression. The drag, tooltip, focus, session, eviction, pinch, edge, rename, stale-connection, stack, flash, credit, eviction, spacing, and parking tests each fail with their behaviour removed. Against a local CPA build with OpenAI-compatible, Codex API-key, and Claude API-key credentials and mixed real traffic, the CDP browser showed streaming, retries, routing failures, cancellations, logos, and provider tints at 1440 px (light and dark), 1280 px with reduced motion, and 390 px, with no console errors or horizontal overflow; the tooltip and request sheet opened from a live dot. Active lines took the accent of the built-in light and dark themes and of the Nord, Dracula, Terra, Solarized Light, Lilac Mist, and Gruvbox Light palettes. Against a simulated stream with about 18 requests in flight, the page received 3.5 KB/s where one-second polling of the full snapshot would have downloaded 30.7 KB/s. Pan, wheel zoom, reset, node drag and return, hover dimming, the settings dialog and its persistence, and session nodes were exercised at 1440 px (light); two-finger pinch, one-finger pan without page scroll, the dialog, and session nodes at 390 px (dark), with no console errors. With a simulated feed of subagent sessions, stacks unfolded on click (and on tap at 390 px), dimmed the rest of the map, and folded from the background at 1440 px (dark) and 390 px (light); the settings switches kept their 44 px tracks beside two-line hints. Unfolded stacks pushed the session column down without overlap, and a dragged model showed its place outline, then stayed where it was dropped 200 px away. Under a seeded load of about 50 requests in flight, main-thread time fell from 52–60% to 34–37% with flashing lines. Under the same load, hovering every key in turn for 5 minutes (588 hovers) found no model or credential lit without a lit line reaching it, where the earlier rule left one in 164 of 306 hovers. With the same load in headless Chrome (dev build, 20-second windows), a paused map fell from 20% to 3–4% main-thread time and from 60 style recalculations a second to none; reduced motion spent 2–3% instead of 4–5% in style; running and hovering stayed within run-to-run noise (38–45%), and 72 tooltip frames sampled right after hovering keys, sessions, models, and credentials all sat inside the canvas and clear of their node.

On 2026-11-24, Bun 1.4.3 verification passed 3,631 tests, ESLint, TypeScript, and the production build. The map test verifies that only the request with observed calls shows a count and that the count updates in place. In isolated Chromium with a fixture SSE feed, the count reached two on the production panel at 1440px and 390px without overflow, and opening the request sheet showed the exact count. A settings check with the same fixture verified the badge defaults off, toggles immediately, persists after reload, and remains available in the request sheet when hidden on the map. The settings dialog fits at 390px.

**Last updated:** 2027-01-01

### DL088 — Unbypassable reserves read as exhausted; armed manual resets replace per-card refresh

When CPA reports that a held reserve has no configured client key on its bypass list (`quota_reserve_bypassable: false`), the quota UI treats that reserve like a spent window: from every client's view the allowance is gone until the bar resets. Provider data layers record which blockers gate each window (`gatedBy`). `withLockedReserves` then marks the held window `reserveLocked` and disables it and every window it gates. Claude Fable, for example, gates nothing, so a Fable hold disables only Fable. The Quota page, the Auth Files quota section, and the provider summary apply it at their render boundary. Bars gray out with the existing blocked stripes, including on Kiro. The held row's tooltip says no API key can bypass the reserve, and the generic blocked note on gated rows now covers a reserve as well as a spent limit. The summary's Unblock timer counts the hold as spent until the reset CPA reports for the hold, which can be newer than the cached quota. A bypassable hold, or an older CPA that omits the flag, renders as before.

On the Quota page, each Claude and Codex card's Refresh pill is replaced by an Arm reset toggle. The toggle reads Armed with an amber tint while armed, and is hidden for read-only keys. It is also hidden once the card's loaded reset read shows no resets left (Claude grants or Codex credits), unless the credential is already armed, so it can still be disarmed; while the count is unknown it stays. A Claude card's Reset limits pill follows the same rule, but stays while a claim awaits retry. Its label carries the state, so it does not also set `aria-pressed`. It writes `manual_reset_armed` through `PATCH /credentials/fields`. CPA spends one reset grant or credit when the credential's normal weekly limit is used up or held by an unbypassable reserve, or when it holds a grant or credit that expires within 15 minutes, then disarms (CPA DL078). Five-hour, monthly and model-specific limits never trigger it.

CPA changes this state on its own: a quota read can create or clear a hold, and an armed reset disarms once it fires. The page therefore re-reads the credential list without a reload and merges only `quotaReserveState` and `manualResetArmed`. This happens after a batch, single, or manual-reset quota read, and every minute while any credential is armed. A listing requested before an arm toggle never overwrites the toggle's result. Per-card retry moved to the failure strip itself, which is now a button. When upstream reports an Antigravity account-verification error, its allowlisted Google Accounts link renders as a separate link below the strip, so retry and verification are two keyboard targets; the Auth Files quota section keeps upstream's inline link. Loaded cards for providers without an arm toggle have no per-card refresh. The idle click-to-load body and Refresh all credentials are unchanged.

**Implementation evidence:** `src/features/quota/windowGating.ts` (`gateQuotaWindows`, `withLockedReserves`, `lockedReserveBarIds`), the Claude, Codex, Z.ai, and OpenCode Go `data.ts` files, the five reserve-capable `*QuotaBody.tsx` files, `src/features/quota/{quotaSummary.ts,quotaReserve.ts,QuotaPage.tsx}`, `src/features/quota/components/{QuotaCard.tsx,QuotaCard.module.scss,QuotaErrorMessage.tsx}`, `src/features/quota/hooks/useQuotaActions.ts`, `src/features/authFiles/components/AuthFileQuotaSection.tsx`, `src/services/api/authFiles.ts`, `src/types/{quota.ts,authFile.ts}`, all seven locales; tests: `tests/quotaWindowGating.test.ts`, `tests/quotaSummary.test.ts`, `tests/quotaReserve.test.ts`, `tests/quotaManualResetArm.test.ts`, `tests/opencodeGoQuota.test.ts`, `tests/zaiQuota.test.ts`, `tests/quotaErrorMessage.test.ts`.

**Recorded validation:** On 2026-11-26, the upstream sync at `3866a168` passes pinned Bun 1.4.3 `bun run verify` (tests, ESLint, TypeScript and the production build). `tests/quotaErrorMessage.test.ts` keeps the link out of the retry button. Bun 1.4.3 `bun run verify` passes 3,629 tests, lint, TypeScript, and the production build. Against a local CPA built from the matching CPA change, with copies of real Claude and Codex credentials, isolated Chrome CDP showed a Claude credential held by a reserve whose only bypass key was not configured locally. Its held 5-hour bar and gated weekly and Fable bars were grayed, and their tooltips gave the reserve and blocked notes, at 1440px and 390px in light and dark themes with no horizontal overflow. Arm reset armed and disarmed a healthy Codex credential, persisting and removing the flag in its auth file. After an external disarm through the API, the open page cleared its pressed state within its 60-second sync. A revoked token rendered the failure strip as the retry button at 390px. With the save request answered in the browser, so no real reset could be spent, the toggle read Armed with the amber tint and returned to Arm reset on a second click, at 1440px and 390px in light and dark themes. Against copies of three Claude and three Codex credentials, Arm stayed on every card before quota loaded, then disappeared only from the Claude card with no reset grants; reported as armed, that card kept its Armed toggle.

**Last updated:** 2026-11-26

### DL089 — Antigravity OAuth safeguard in the Config panel

Config → Advanced → Antigravity exposes the OAuth safeguard toggle. It reads and saves
`oauth.providers.antigravity.oauth-safeguard`, defaults to off, and preserves the provider's other
settings. Config search indexes the control by its label and YAML path. The help text explains the
consumer credential requirement and the wait for a valid reference.
The Custom client identities list accepts incoming User-Agent product names
and saves them in the same Antigravity provider block. The Allow Gemini SDK
by default toggle is on for existing configs with no explicit value, so T3
Code's Gemini API-key mode can submit requests without an extra identity.

**Implementation evidence:** `src/features/config/components/sections/SectionAdvanced.tsx`,
`src/hooks/useVisualConfig.ts`,
`tests/visualConfigAntigravityOauthSafeguard.test.ts`, and the seven Config locales.

**Recorded validation:** Edge at 1440px and 390px toggled the setting by keyboard and
confirmed save and reload through the CPA management API. The focused tests, lint, and
production build passed. The full Windows suite reproduced its baseline failures.
The custom-identity round-trip test loads and updates the list while preserving
neighboring provider settings. Locale parity, lint, and the production build pass.

**Last updated:** 2026-12-11

### DL090 — Marathon award and key attribution on the Model Leaderboard

The leaderboard renders CPA's fifth award after Most Talkative. Its value is the summed processing
time of a model's longest session in the rolling week, formatted as the two largest duration parts
("2h 14m", "48m 3s"), and its detail names the request count and the API key on podium places
and runners-up alike. Key labels use the
existing analytics key catalog over the leaderboard's resolved window: labels win, a label-less
historical key falls back to its short identity, an absent catalog entry is Unknown, and a missing
`key_id` omits attribution. The catalog is requested only when the marathon rows carry key IDs.
Cards now carry metric accents and five stacked cards use the existing responsive podium layout.
Marathon copy is present across all seven locales.

**Implementation evidence:** `src/types/analytics.ts`,
`src/features/analytics/components/analyticsFormatting.ts`, `src/features/analytics/views/ModelLeaderboard.tsx`,
`src/features/analytics/views/leaderboard/*`, `src/i18n/locales/*.json`, `tests/analyticsModelLeaderboard.test.ts`.

**Recorded validation:** On 2026-11-26, isolated Chromium against the dev server with intercepted
analytics responses showed "2h 14m", localized request counts, named configured and rotated keys,
the short fallback for a label-less historical key, and omitted attribution on a row without a key.
Desktop at 1440px and mobile at 390px had no overflow or console errors; mobile runners-up toggled.
Bun 1.4.3 `verify` passes 3,644 tests, ESLint, TypeScript, and the single-file production build.

**Last updated:** 2026-11-26

### DL091 — Configured-first key pickers and token-bearing heatmap columns

Analytics API-key pickers (the shared searchable key filter, Shared Views, and Maintenance purge)
list configured keys first, then rotated, deleted, historical, and identity-conflict keys, keeping
the previous order within each group. The Usage page's Key × Model heatmap omits model columns whose
recorded tokens total zero across the currently visible key rows, reranks the remaining columns when
those rows change, and shows the existing empty state when no column remains. Its color scale
uses the rendered cells only, so hidden columns no longer stretch the range.

**Implementation evidence:** `src/features/analytics/analyticsKeyFilterModel.ts`,
`src/features/analytics/views/{SharedViews,Maintenance}.tsx`,
`src/features/analytics/views/analysis/{analysisModel.ts,KeyModelHeatmap.tsx}`,
`tests/analyticsKeyFilterOrder.test.ts`, `tests/analyticsKeyModelHeatmap.test.ts`.

**Recorded validation:** On 2026-11-26, Bun 1.4.3 `verify` passed, and isolated Chromium checks
confirmed the picker order, the heatmap columns updating as the visible keys changed, and the
heatmap empty state.

**Last updated:** 2026-11-26

### DL092 — Antigravity quota rows match Claude and Codex; compact reset countdowns

Antigravity cards drop the per-group headings. Each bucket is a flat row in the shared Claude/Codex
markup, labelled by window and group (`5-hour limit · Gemini`, `Weekly limit · Claude & GPT`), with
a plain remaining percentage and the shared absolute-plus-countdown reset label. Rows without a
reset instant show no reset line, and the group's model list moves into the row tooltip. The
upstream bucket IDs become row IDs (`gemini-5h`, `3p-weekly`), the same IDs CPA's reserve probe
uses. The plan chip follows the card tier: Ultra is liquid platinum, Ultra Lite is gold.

The two buckets of a group gate each other. Once either is spent, the other is grayed out, matching
upstream's note that the weekly limit does not apply while the 5-hour limit is exhausted. Reserves
stripe and lock these rows, and the reserve editor lists them like other providers' bars. A spent
or locked bucket blocks only its own group.

The Quota summary strip scales Antigravity credentials by plan tier (`pro: 1`, `ultra-lite: 6`, `ultra: 25`, `free: 0`) so Ultra Lite and Ultra bars reflect their relative capacity instead of equal weight, prefers `gemini-weekly` matching CPA's collector (filtering expired refills before window selection to prevent overnight history gaps), and labels the Antigravity weekly window `"Weekly limit"` (without `"remaining"`) to match other providers.

Every quota reset countdown now shows its two most significant units, truncated, with a zero second
unit dropped: `in 6h 23m`, `in 2d 5h`, `in 23m`. Units come from `Intl.NumberFormat` narrow unit
style, and new `quota_management.relative_future` / `relative_past` strings supply the `in …` / `… ago`
wrapper in all seven locales. Row, summary, timeline and reset-credit tooltips spell the units out
(`in 2 hours 23 minutes`). Quota row labels ellipsize beside their percentage instead of pushing it
onto a separate line. Antigravity's own countdown timer and its duration strings were removed.

**Implementation evidence:** `src/features/quota/providers/antigravity/{AntigravityQuotaBody.tsx,data.ts,labels.ts}`,
`src/features/quota/{quotaSummary.ts,quotaReserve.ts}`, `src/utils/quota/relativeTime.ts`,
`src/features/quota/components/{QuotaBody.module.scss,QuotaSummary.tsx,QuotaTimeline.tsx}`,
`src/types/quota.ts`; tests: `tests/{quotaSummary,quotaBodyRendering,quotaReserve,quotaRelativeTime}.test.ts`.

**Last updated:** 2027-01-02

**Recorded validation:** On 2026-11-30, `bun run verify` passed. Isolated Chrome checks covered the
dev tier preview at 1440 and 390 px (no horizontal overflow) and the full-unit row tooltip. They
also covered a local CPA build serving this panel with a live Antigravity credential: the Gemini
weekly row was grayed out behind its spent 5-hour row and an 80% reserve, and the Claude & GPT rows
stayed usable.

**Last updated:** 2026-11-30

## Merge History

This is an append-only decision record, newest first, with one entry per upstream sync. It explains past integrations but does not by itself establish a current divergence; use the Divergence Log for that. Sync with upstream only when the user explicitly asks. Do not edit past entries.

### 2026-12-24 - Merge upstream `main` at `98adea31`

Target: `upstream/main` at `98adea3111c90721ad458d7c9b547376e2829b9e`.
Parents: fork `76fc94e7991c2651d6c8861a086aaf4050d313f1` and upstream `98adea3111c90721ad458d7c9b547376e2829b9e`. Merged 6 upstream commits since the previous `base`, without rebasing or squashing.

User decisions: none were needed; no divergence was retired.

Other decisions: adopt upstream's System page redesign with model search and copy, the ModelGo quick-fill provider, monthly Google AI Ultra quota, the APIKEY.FUN endpoints and quota controls on the Kimi AI tab. The System page keeps the fork's read-only restrictions and server details (DL074). Its quick links point to the upstream repositories, as they already did in the fork. Keep the seven-locale union.

Integration repairs: config search finds both safeguard reference capture settings. Quota countdown tests use a fixed clock.

Validation:

- Pinned Bun 1.4.3 passes 3,993 tests across 316 files (9 opt-in browser tests skipped), ESLint with no errors, TypeScript and the single-file build. All seven locales hold the same 4,713 leaf keys.
- Against the merged CPA in isolated headless Chrome, 20 routes render at 1440px in light and dark and at 390px in dark without page errors, server errors, blank pages or horizontal overflow. A read-only session at 390px is redirected away from every page it may not open, and the System page hides the model list and deployment ID from it.

Limits:

- ModelGo, Google AI Ultra and Kimi quota were covered by fixtures only. Firefox and WebKit were not checked.

### 2026-12-11 - Merge upstream `main` at `34951f81`

Target: `upstream/main` at `34951f816c2f55b736616b24c2e8e5e14c7af3d4`.
Parents: fork `9efd7bbe962da4e06fc13b4c98135f1401842f3e` and upstream `34951f816c2f55b736616b24c2e8e5e14c7af3d4`. Merged 66 upstream commits since the previous `base`, without rebasing or squashing.

User decisions: none were needed; no divergence was retired.

Other decisions: adopt upstream Google AI Ultra OAuth and quota, credential recovery, Codex reset credits, lazy routing, transition context and notifications beside the fork Analytics shell, tooltips, theme picker and gradients. The config editor keeps fork drafts, CRLF handling, OAuth rules and recovery with upstream snapshots, strict ETags, UTF-16 and multi-document validation. Keep the deprecated `server.discovery.advertise-management` value untouched but unexposed. Keep the seven-locale union.

Integration repairs: interactive source saves take upstream's strong-ETag rule and write through the connection that produced the reviewed snapshot; the older-server baseline write is now a separate `saveConfigYamlAgainstBaseline`, so a malformed or missing ETag can no longer reach an unconditional PUT (DL002). Login rechecks connection ownership after the scope read, before any config fetch (DL074). Google AI Ultra quota refuses read-only sessions before its privileged config read and shows a translated message (DL074). Upstream browser tests for credential recovery, routing refresh and the system request log use full-access session fixtures and an accessible-name selector.

Validation:

- Pinned Bun 1.4.3 `bun run verify` passes 3,891 tests across 310 files (8 opt-in browser tests skipped in that run), ESLint with no errors, TypeScript and the single-file build. The three changed browser tests pass separately. All seven locales hold the same 4,504 leaf keys.
- An independent review audited all divergence entries and the 51 conflict paths; its four merge-introduced findings are fixed with regressions, and a re-check confirmed them.
- Against the merged CPA in isolated headless Chrome, Dashboard, Analytics, AI Providers, OAuth Login, Routing with dry run, Quota, Config Panel, Management Keys and Auth Files render at 1440px and 390px in light and dark with no page errors or horizontal overflow. A labelled structured key with limits saves to config.yaml, an ETag-fenced source save returns 200, and a read-only session hides mutation controls.

Limits:

- No OAuth credential was loaded in the browser run, so Google AI Ultra quota details, credential recovery and Codex reset-credit controls were not exercised live. Firefox and WebKit were not checked.

### 2026-11-26 - Merge upstream `main` at `3866a168`

Target: `upstream/main` at `3866a16878b04c19627ef0db06a33f5cd79878cf`.
Parents: fork `af5255f43723f27c783def1c857c20726cf4dcf5` and upstream `3866a16878b04c19627ef0db06a33f5cd79878cf`. Merged 40 upstream commits since the previous `base`, without rebasing or squashing.

User decisions: adopt upstream brand tabs and connection cards with every fork provider feature ported: credential labels (on cards and in search), per-key pricing catalog, usage probe and reserve editing, the compatible-only instruction wrapper, and read-only restrictions. Enable Copilot OAuth and quota with the paired CPA; native Copilot quota refuses read-only sessions before any credential download. Offer Antigravity verification as a separate link beside the fork retry button. Adopt upstream YAML alias/CRLF preservation and blocked-save messages for plain string client keys while structured keys keep labels, limits, revisions and fresh ETags. Show server ID and OAuth request error rules with the matching CPA; server ID stays unset when absent. Take upstream's stronger tests and deletions but carry fork regressions forward.

Other decisions: keep the liquid-platinum flagship badge over upstream's jade (DL053) and the fork Claude metadata layout. Remove expired promotion UI. Restore the shared Table that upstream deleted, because fork Analytics, API-key and Management Keys screens import it. Keep the seven-locale union. No divergence was retired.

Integration repairs: move ProviderLogo styles out of the deleted category list. Route upstream draft-conflict errors through the fork save-error mapper. Repair the System page server ID for the runtime split. Upstream's plural parity test treats keys as plurals only when English has both `_one` and `_other`, and now also enforces exact leaf keys and per-leaf interpolation. Native connection cards list member labels with masked keys. Provider delete confirmations recheck connection revision, status, scope and the mutation lock on confirm. Restored the fork Auth Files card and Claude reset-grant integration assertions.

Validation:

- Pinned Bun 1.4.3 `bun run verify` passes 3,675 tests across 290 files, ESLint, TypeScript and the single-file build, both in the merge worktree and in a clean clone. All seven locales hold the same 4,423 leaf keys.
- An independent review covered all 89 divergence entries and the 64 conflict paths. Its four merge-introduced findings (native card labels, stale delete confirmation, weak parity test, dropped tests) are fixed with regressions.
- Against the merged CPA in isolated headless Chrome, 24 routes at 1440px and 390px in light and dark show no page errors or horizontal overflow. A UI-labelled native key shows `label · masked key` on its card, is found by label search, and saves a usage probe to config.yaml with the label kept. The System page shows the persisted server ID.

Limits:

- The stale delete guard is covered by unit tests only: the open confirmation blocks logout, so the UI cannot reach that state. No Antigravity credential was available for the verification link, and live Copilot OAuth was not exercised. Firefox and WebKit were not checked.
- Known inherited issues left for separate work: a whole-source save can send the previous server's config to a replacement connection if the connection switches during the final read; the structured key writer turns YAML aliases into objects; an unchanged int64 Analytics value blocks unrelated Visual saves; existing Vietnamese and Chinese copy contains untranslated English.

### 2026-11-18 - Merge upstream `main` at `e5eb4fe6`

Target: `upstream/main` at `e5eb4fe63ad8a2a20d13022e13e6dc4d386ac07b`.
Parents: fork `8b7056547848670b72d85977c34bbcd825a986b1` and upstream `e5eb4fe63ad8a2a20d13022e13e6dc4d386ac07b`. Merged 26 upstream commits since the previous `base` merge `3fad6d14a2d0269ca83681973480b8637a43bcd1`, without rebasing or squashing.

User decisions: adopt InfoTips while keeping irreversible, security, restart and scope notes visible and retaining automatic title promotion. Adopt display modes on Auth Files only; Quota keeps full-width fork rows, summary, reserves, history, resets and credit details. Adopt the Model Rules workspace with usage-probe exclusion in both rail and graph and Kiro/plugin OAuth catalogs. Combine Plugins Installed/Store views under existing access restrictions. Ship payload and sensitive-pattern replacement editors with the matching CPA backend. Refuse Kiro login when a proxy is selected instead of silently ignoring it; keep its GET setup parameters. Add no Antigravity pause control. Preserve the seven-locale union. No divergence was retired.

Other decisions: keep structured revisioned keys, analytics/ClickHouse configuration, GSR semantics, Routing and Signature Stabilization round trips. Keep the Routing link visible outside weight help, independent Antigravity timeline lanes, connection-isolated plugin actions and full-access-only System catalog refresh. The old Plugin Store route redirects into the combined page. Upstream autocomplete behavior retains fork descriptions, search text and selection callbacks.

Integration repairs: include `replace` in every payload-list dirty/baseline/rebase/conflict guard. Unify explicit and automatic tooltips under one coordinator and shared fork skin. Lock all six Model Rules graph mutation callbacks, context-menu writes and settings actions while saving or disconnected. Keep Codex Live private-IP security, inbound-UDP prerequisites and service-tier scope notes visible. Translate all 14 Vietnamese provider values and 183 added Chinese comment lines across 40 files. Repair icon exports, obsolete key-modal input, relocated tooltip imports and workspace fixtures; update moved Tooltip, inline heatmap readout, chart-model extensions and shared RouteTabs evidence paths.

Validation:

- Pinned Bun 1.4.3 `bun run verify` passes 3,536 tests across 289 files, ESLint, TypeScript and the single-file production build before audit repairs; the post-repair run records 3,539 passing tests with lint/build clean. No fork test file was deleted. The graph editing regression fails without the save-lock fix, and the tooltip cross-trigger regression covers one active panel and shared styling.
- Independent audit covers all 83 divergence entries. The seven locales contain the same 4,194 leaf keys with matching interpolation tokens and no lost parent-union key. New-value review identified the Vietnamese copy corrected above.
- Production-UI Chrome fixtures exercise Model Rules, explicit/automatic tooltips and a 390px graph without overflow or browser exceptions. A separate read-only fixture reaches System without model/catalog/config/key requests and redirects Plugins without fetching plugin resources. These checks reproduced the graph and tooltip defects before repair; the post-repair automated suite covers their fixes.
- Integrated Chrome QA against a locally built merged CPA serving the canonical bundle covers Dashboard, AI Providers with replacement editors, Auth Files in all three display modes, Model Rules list/diagram with an alias saved to YAML, OAuth Login, Routing, Quota, Config, Plugins Installed/Store and the `/plugin-store` redirect, System, Management Keys and Analytics at 1440px and 390px in light and dark themes with no page errors. InfoTips open one at a time and close on Escape or outside click while restart and security notes stay visible. Kiro login with a proxy selected is refused client-side without an auth-url request. A read-only scoped session hides mutation controls. A Config round trip persists its edit and keeps key labels, limits and comments. No locale shows a missing key from this sync.
- The paired CPA Docker image and web Compose stack serve this panel build; CPA's corresponding sync entry records live provider and packaging results.

Limits:

- Live OAuth sign-in and provider quota spending through the panel, Firefox and WebKit were not checked. Native-speaker translation review and some legacy motion/layout details remain outstanding.
- Integrated QA found issues that predate this sync and remain open: Analytics without ClickHouse shows the raw `analytics.state_disabled` key, and the Auth Files header actions overflow at 390px so Upload File is clipped. After a refused Kiro start the provider tile shows the generic failed status, like other refused or failed starts.
- The pre-existing `tests/routingPage.test.ts` Prettier formatting issue remains outside this sync's repairs.

### 2026-11-13 - Merge upstream `main` at `7a66203`

Target: `upstream/main` at `7a662031df9810f7b4168583529dfdd34a8779a8`.
Parents: fork `9957c469d28617f09678cab18cfe5d403c692178` and upstream target. Merged 22 upstream commits without rebasing or squashing.

Decisions: retain the fork quota layout, reserve meters, scoped sessions, and cache-managed Claude reads. Integrate upstream explicit Claude reset-grant selection, Codex credit-overage controls, Antigravity partial-summary fallback, model catalog synchronization, plugin store localization and connection isolation. Preserve the seven-locale key union. No divergences were retired.

Integration repairs: adapt new quota controls to the fork metadata layout and hide credit-overage changes from read-only sessions; preserve cached ordinary Claude reads and fresh spending preflights. Consolidate Claude extra-usage off signals without moving the fork's metadata row. Merge the two quota-store state sets and update markup assertions for the fork layout. Restore label-first flex ordering for the Codex credit row; translate the edited skin comments to English without changing badge styles.

Validation: baseline Bun tests passed 3,026 tests. Pinned Bun 1.4.3 frozen install and `bun run verify` pass 3,163 tests across 267 files, ESLint, TypeScript and the single-file build, including a full rerun after the CSS repair. Fresh independent QA audits all 80 divergence entries, passes 393 focused tests and confirms the 4,043-key union in all seven locales with no lost one-sided value changes. Browser checks against the merged CPA exercise 44 route/viewport/theme combinations at 1440px and 390px in light/dark themes with no page errors or horizontal overflow. Live Codex quota reads and the credit dialog work at both widths; the read-only session hides credit controls and redirects Config access. No upstream account setting was changed. The canonical Docker panel bundle builds. Individual legacy animation details and translation quality were not re-reviewed; native-speaker review remains outstanding. Backend packaging verification and the final pinned-artifact build are recorded in CPA's corresponding sync entry.

### 2026-11-07 - Merge upstream `main` at `953fb24`

Target: `upstream/main` at `953fb2444350c6c36052dda46cac0abce6b23ea6`.
Parents: fork `a4ec1ed4c8898f294f966766a139f4f6b7820bdc` and upstream `953fb2444350c6c36052dda46cac0abce6b23ea6`. Merged 10 upstream commits without rebasing or squashing.

User decisions: carry forward the earlier Codex badge tiers and retain the fork's quota list, summary, reserve stripes, tooltips, history and gold/liquid-platinum badge artwork. Keep the seven-locale union of fork and upstream keys.

Other decisions: integrate AIcodemirror, plugin OAuth multi-entry metadata, quota limit labels, Grok client version and the Double 11 sponsor card. Retain the fork's quota row and badge presentation instead of replacing the elite badge with jade. Preserve both Kiro and plugin OAuth entries.

Integration repairs: add the fork-specific AIcodemirror descriptor capabilities, retain fork quota types and preview, merge Vietnamese provider strings, and restore the two upstream routing-strategy labels in all locales. The labels remain in the upstream key union even though the fork's current UI does not reference them.

Validation: pinned Bun 1.4.3 frozen install and `bun run verify` pass 3,010 tests across 257 files, ESLint, TypeScript and the single-file production build; baseline passed 2,979 tests across 253 files. A scripted comparison confirms 3,979 identical keys across all seven locales, including the union of both parents. Sixteen mocked Chrome CDP checks cover quota, providers, OAuth and the campaign at 1440px/390px in light/dark themes, without overflow or page errors. The divergence evidence audit is recorded separately; no dedicated automated tests were identified for some pre-existing visual behavior. Live integration against a matching CPA and smoke testing every fork feature were not run. Turkish and other machine-translated fork strings still need native review.

### 2026-10-31 - Merge upstream `main` at `4e4aeff`

Target: `upstream/main` at `4e4aeff23f9f82b3ccdbe48b2e774d5dc918234e`.
Parents: fork `653310f95f2805ec74aa2711b7e8edca6634a330` and upstream `4e4aeff23f9f82b3ccdbe48b2e774d5dc918234e`. Merged 41 upstream commits without rebasing or squashing.

User decision: Codex badges follow upstream: elite liquid platinum is Pro 500 only; Pro 200 and Pro 100 use premium gold. This merge preserves the fork's quota-summary capacity values and Claude plan labels for a separate follow-up.

Other decisions: retain the fork quota list, summary, reserve stripes, tooltips, history and badge artwork; combine Kiro setup with upstream SIWC, login transitions and storage changes. Keep the Config rule editor and dry run alongside upstream's Routing board. Preserve analytics palettes and merge the locale key union, including Turkish. Use upstream dependency versions plus required fork dependencies and regenerate `bun.lock` with Bun 1.4.3.

Integration repairs: preserve GSR and credential labels in the Routing board, avoid fabricated fixed GSR traffic shares, combine routing APIs/types, retain query/hash redirects and client connection/cache hooks, support Kimi plan display and Claude host slots in the fork layout, and adopt timeline DST/clipped-fill fixes. Locale-enumerating tests now include all seven languages.

Validation: Bun 1.4.3 frozen installation and `bun run verify` pass 2,576 tests, ESLint, TypeScript and production build. Baseline: 2,320 tests pass with no failures. Final focused Claude checks pass 58 tests; routing/locale/plan checks pass 56 tests. Sixteen isolated Chrome CDP checks exercise quota, OAuth, upstream Routing and Config Routing at 1440px/390px in light/dark themes, including the dry-run endpoint, with no overflow or runtime exceptions. Turkish strings are machine-translated pending native review. Live CPA integration remains pending and will be checked against the merged CPA.

### 2026-10-19 - Merge upstream `main` at `fe29633` (`v1.26.5`)

Merged 41 upstream commits into the fork's 77 with a single merge commit. Decisions:

- OAuth: adopted upstream's provider gallery and focused flow dialog (`src/features/oauth/`). Kiro was
  ported into it as a tile with its account choice inside the dialog (DL060); plugin OAuth cards,
  Vertex import, Devin cancellation, and callback handling come from upstream's flow hook, which already
  matched the fork's behavior. `src/pages/OAuthPage.tsx` and its stylesheet were removed.
- Config: adopted upstream's setting-row primitives (`FieldPrimitives`, generated IDs, `ToggleSwitch`
  external label) for ordinary fields and the upstream GitHub token field. The fork tab order, CPAUK
  analytics groups (rewritten on the setting rows), OAuth safeguard toggle, GSR routing option, and the
  full-width structured API-key editor stay. Upstream's removal of the Quota section and its deprecated
  `quota-exceeded` switches was accepted; CPA v8 only exposes those through deprecated v0 routes.
  Antigravity credits moved to Advanced as upstream did.
- API keys and quota: kept the fork's labelled key rows (under upstream's header copy) and the fork
  quota shell; ported upstream Claude extra usage, dollar balances, stale snapshots and reset grants,
  xAI shared-usage breakdown and pay-as-you-go state, Antigravity group labels and visibility, Codex
  cooldown reset, hour-based Meta windows, and generic plugin quota (`quota_plugin_id`, v8 plugin
  routes) with plugin cards after every built-in, including Kiro, Z.AI, and OpenCode Go.
- Provider `testModel` is no longer persisted, matching upstream and CPA (no such config field).
- Adopted as-is: Korean locale (extended in DL061), i18n fixes, sponsor card, Kimi tile icons, the
  OAuth polling resume fix. Locale files are the key union of both sides.

Validation: `bun run test` 2075 pass and 2 fail; both failures (`legacy backend login diagnostic` and a
test-order-dependent cooldown hint assertion) also fail on the pre-merge fork head. Lint, TypeScript,
and the single-file build pass. Chrome CDP checks against a temporary CPA built from the fork covered
the OAuth gallery and Kiro dialog, config sections, quota (live Z.AI usage with a reserve stripe),
auth files, and analytics pages at 1440px and 390px with no horizontal overflow.

### 2026-10-07 - Merge upstream `main` at `6abace9`

The resolved merge combines 103 upstream commits with the fork's 53 commits. Upstream fixes
take precedence where behavior overlaps; fork-only analytics, structured API-key, provider
workbench, quota, and YAML-preserving configuration behavior remains. The CPAMC request layer
continues to resolve all management routes below `/v8/management`, including the fork-owned
capabilities, analytics, revisioned API-key, and API-key-limit surfaces. The public viewer stays
on `/v0/analytics/viewer`.

The merge is recorded in `e795e5554e6559c7501733b1c06b02f979c8f53f`; the `base` tag points to
that merge. Later fork commits update the CPAMC branch and CPA gitlink. The upstream legacy backend probe and its compatibility error
path were removed so application code cannot probe the deprecated `/v0/management` surface.

Validation: `bun run verify` passes 1,820 tests, ESLint, TypeScript, and the Vite single-file
production build. Parent CPA v8 route registration and the bundled panel were checked with an
isolated Chrome CDP login; the panel issued only `/v8/management/...` requests.

### 2026-09-09 - Merge upstream `main` at `ed5f1c4`

Merged 23 upstream commits into `ef9606a` with a single merge commit. Conflict resolutions
combine the fork's `ProviderLogo` and analytics configuration handling with upstream's provider
quick-fill filtering, Kimi styles, segmented toolbar styles, and Antigravity sensitive-word
parsing. Repository guidance retains the fork sync rules and upstream testing guidance.

Validation: `bun run verify` passes 708 tests, lint, TypeScript, and the production build.
Isolated Chrome CDP checks against the existing server on port 18527 cover provider and config
pages, OAuth editors, and analytics on desktop and mobile, with no reported browser errors or
horizontal overflow. Event fixtures confirm raw payload rendering and the routing-inclusive
total. These browser checks use the existing development backend; merged CPA behavior is
validated separately with the Go test suite and build. Independent review found no additional frontend issues.

### DL079 — Routing dry-run tab, strategy reasoning, and session-binding provenance

The Dry run tab uses the same credential card for predicted picks and cached
estimates across providers. The estimate explains when live routing would refresh
quota data before picking. Outcome shows the projected HTTP status, error class,
retry delay, and formatted body for failures. Older CPA responses use the trace
verdict. Tests cover predicted picks, cached estimates, and cooldown responses.
Chromium checks at 1440px and 390px exercised all three outcomes with fixture responses.

GSR strategy cards show the observed remaining-quota percentage in the weight
equation, including zero. Older traces retain their original equation. When
storage trimming removes the recovery base, the card shows the recorded weight
and remaining quota without reconstructing an exact equation.
The normalization and rendering tests cover both zero and absent fractions.
The Dry run tab rendered the updated formula in isolated Chromium at 1440px
and 390px with fixture quota data and no page overflow.

**Routing controls, 2026-11-06.** Routing and Usage share `RouteTabs`, including the underline
style, overflow hints, and Arrow/Home/End navigation. Since 2026-11-19 Routing tabs also carry
glyphs like the Usage tabs, and `pageTransitionVariant` returns `none` between `/routing/*`
siblings, so `PageTransition` swaps the page in place instead of playing the page fade; entering
or leaving Routing still animates. The Priority tiers title no longer runs a reveal on mount.
Chrome CDP checks sample every frame of a tab switch: one layer, opacity 1, no transform, and a
fixed title position. The shared simulated-request model field
uses `AutocompleteInput` in both Dry run and Rules. Suggestions reuse the priority board's
catalog discovery, aliases, prefixes, and exclusion filtering; custom model entry remains
available when discovery fails. Discovery results are discarded after a connection change or
unmount.

Validation: `bunx bun@1.4.3 run verify` passes 2,965 tests, ESLint, TypeScript, and the production
build. The canonical Docker panel build and CPA compile check pass. Isolated Chrome CDP checks
at 1440px and 390px exercise case-insensitive search, click and keyboard selection, prefixed and
custom models, Rules picker parity, and tab keyboard navigation against a local CPA server.
Selected models produce HTTP 200 dry runs with a real routing candidate. Neither viewport has
horizontal page overflow or browser runtime errors.

Routing gains a third tab, **Dry run** (`/routing/dry-run`), beside Priority tiers and Rules. It runs
`POST /routing/dry-run` against the saved rules (no `rules` override) and answers where a request
sent now would land. The request form (model, API key, client, header, session, and a WebSocket
client switch that sends `downstream_websocket: true`, because Codex and xAI prefer
websocket-capable credentials for WebSocket clients) is now
`RoutingDryRunFields`, and the debounced request logic is the `useRoutingDryRun` hook; the Rules
side panel uses both unchanged and keeps posting draft rules. Run again re-sends the same request
without debounce, and an opt-in switch refreshes every 10 s while the tab is visible, because GSR
weights depend on the clock. The results show the existing verdict card, the event matrix
(`RoutingDecision`) for the gate → rules → tier → strategy → affinity precedence, the binding
provenance, and the strategy reasoning.

`StrategyBreakdown` renders CPA's new `trace.strategy_step` and is shared by the Dry run tab and
the event detail sheet, where it sits in a "Why the strategy wanted this credential" `Collapsible` accordion
(closed by default) under the matrix. Events whose session binding was kept omit it: the strategy did
not run for them, and the "Binding event" link leads to the event that holds the reasoning. It shows the applied algorithm (and a warning when GSR fell back, with
the fallback reason), a note when the strategy wanted one credential but affinity or a pin used
another, a segmented share bar with a legend, one card per pool credential, the GSR decay curve, and
the predicted next picks. Shares are worded as the long-run proportion of upcoming requests, and the
copy states that the next pick is deterministic (highest credit + weight); nothing calls them a
chance. GSR cards list the recovery deadline and its source, delay after the earliest deadline,
decay, allowance tier with multiplier and source, then the two formulas `base × tier + config =
weight` and `credit + weight = score`, compact numbers with exact tooltips. The decay curve is a
small SVG of `exp(−delay / half-life)` over at least two half-lives with each credential plotted
(equal delays share a point), a half-life marker, and per-point tooltips. Colors come from
`--viz-cat-1..10` by pool position, so a credential keeps its color across views; text uses text
tokens. Shares between 0 and 0.1% show as `<0.1%` and shares just under 1 as `>99.9%`, formatted
for the locale. A persisted trace is treated as trimmed when every row lacks the fields CPA's
`SanitizeRoutingTrace` drops (recovery deadline and source, decay, base weight, tier, tier source).
When the trimmed rows still carry `delay_ms` or `tier_multiplier` and the step has a half-life,
decay is recomputed as `exp(−delay / half-life)` (an absent delay is the earliest credential, decay

1. and base weight as `max(1, trunc(decay × 1e6))`, so the curve and formula still render, the tier
   shows as `×N`, and the notice names only what is gone: recovery deadlines, their sources, and tier
   names. A trace with none of those fields keeps the plain trimmed notice. Old events without
   `strategy_step` render nothing extra.

When a dry run reports `pick_predicted: false` with `strategy_step.fallback =
missing_recovery_data_refresh_pending` (GSR lacks cached recovery data that a live request would
refresh first), the outcome card shows the pick as an estimate and explains why, and the breakdown
titles the share bar "Estimated share (cached data)" with matching hint copy.

Session affinity provenance: when `affinity.bound_request_id` is present, the event sheet and the
Dry run tab show when the binding was created (`bound_at_ms`, `age_ms`) and a right-aligned "Binding event" link
whose tooltip reads "View the event that created this binding". The link opens Events with the remembered or current range, clears
other event filters and the key selection, and filters by the new `proxy_request_id` URL parameter,
which maps to the backend events filter `proxy_request_id: [id]`. If the binding time is outside
the range, the range widens to a custom window from just before the binding to just after now.
Events also gains an `event=<attempt id>` URL parameter that holds the open detail sheet. The link
also carries `bound_credential`, the bound credential's CPAUK `credential_id` (64 lowercase hex):
event traces already use pseudonyms as candidate IDs, and dry-run traces use the optional
`analytics_id` CPA adds to the bound candidate (dry-run candidate IDs are Auth IDs and never count).
Once the filtered page loads, Events opens the earliest attempt on that credential, because with
quota-only rebinding a failed attempt can create the binding while a failover attempt on another
credential succeeds. Without a pseudonym, or when no attempt matches, it opens the earliest
successful attempt, else the earliest. A removable chip shows the request filter and clears both.
`proxy_request_id` and `event` accept only 32-character lowercase hex IDs; `bound_credential` is
kept only as 64-character lowercase hex alongside a valid `proxy_request_id`.

Trace normalization moved to `src/services/api/routingTrace.ts` and now runs on dry-run responses
too. It clamps shares, drops out-of-range indexes and duplicate weights, rejects malformed
provenance fields, and drops an unusable `strategy_step` without hiding the rest of the trace.

**Implementation evidence:** `src/features/routing/{RoutingTabs.tsx,dryrun/**,strategy/**}`,
`src/features/routing/rules/{RoutingTracePanel.tsx,RoutingDryRunFields.tsx,useRoutingDryRun.ts}`,
`src/features/analytics/{query.ts,bindingLink.ts,AnalyticsFilterContext.ts,AnalyticsFilterProvider.tsx}`,
`src/features/analytics/views/{Events.tsx,events/**}`, `src/services/api/{routing,routingTrace}.ts`,
`src/types/routing.ts`, `src/router/MainRoutes.tsx`, `src/i18n/locales/*.json`; tests:
`tests/routingStrategyViz.test.ts`, fixtures `tests/fixtures/routingStrategyTraces.ts`, updated
`tests/{analyticsContracts,analyticsEventColumns,analyticsEventRouting}.test.ts`.

**Recorded validation:** On 2026-11-06, `bun run verify` passes 2,957 tests across 251 files (25,319 assertions), ESLint, TypeScript compilation, and the single-file build; Vite keeps its existing native-config-loader warning. Built against the CPA contract before the backend
landed, so browser checks used an isolated Chrome CDP context against the Vite dev server with every
`/v8/management` call answered by route interception (GSR trace with 4 pool credentials plus one
cooled-down candidate, affinity kept a different credential than the strategy wanted, and a
round-robin fallback). At 1440px light and 390px dark there is no horizontal overflow and no page or
console errors. Following the binding link sent `filters.proxy_request_id` to the events query and
opened the attempt through `event=`. Non-English copy is best effort pending native review.

QA follow-up on 2026-11-06: rebuilt sanitized GSR factors, `<0.1%`/`>99.9%` shares, bound-credential
attempt selection, refresh-pending estimates, and the WebSocket switch. `bun run verify` passes
2,964 tests, ESLint, TypeScript, and the build. The browser re-check used the same mocked setup with
the real sanitizer output shape (plus a 1-in-5.5M share), a refresh-pending dry run, and a binding
whose failed creating attempt is followed by a successful failover on another credential: the link
opened the failed creating attempt, the WebSocket switch sent `downstream_websocket: true`, and
1440px light and 390px dark show no overflow and no page or console errors.

**Last updated:** 2026-11-06

### DL080 — Stable event-sheet dismissal and privacy-filter-safe detail reads

The shared Sheet starts its open/close lifecycle only when `open` changes. A fresh parent
`onClose` callback no longer cancels an exit timer, and the timer reads the latest committed
callback. The sheet keeps its exit state until the parent clears `open`, preventing an entrance
animation during delayed router updates. X, backdrop, and Escape use the same close sequence.

Event detail reads prefer `/v8/management/analytics/attempts/:attempt_id`. CPA provides this
alias through the original event handler, with the same range, response, authentication, and
read-only permissions. The existing `/analytics/events/:attempt_id` path matches EasyPrivacy's
`/analytics/event$domain=~app.diagrams.net` rule. Blocking that request reproduces the panel's
"Event details could not load" / "Network Error" state while other Usage queries succeed.
The client falls back to the old URL only for an uncoded 404/405 from an older backend, and
never replays that fallback after a connection change. A coded missing event, authentication
failure, throttle, or network error remains an error. The privacy-filter correction requires
the matching CPA alias; the fallback preserves compatibility with unblocked older servers.

**Implementation evidence:** `src/components/ui/Sheet/Sheet.tsx`,
`src/services/api/analytics.ts`, `tests/{sheetLifecycle,analyticsEventTransport,analyticsApiV2}.test.ts`.

**Recorded validation:** On 2026-11-07, Bun 1.4.3 `bun run verify` passes 2,976 tests across
253 files, ESLint, TypeScript, and the single-file production build. Isolated desktop Chrome
at 1440px, mobile Chrome at 390px, mobile reduced-motion Chrome, and WebKit 27.2 at 390px with
an iOS 27 Safari user agent exercise the built panel against CPA's registered management routes
and synthetic analytics data. The EasyPrivacy rule remains active through a filter matcher:
all detail reads return 200 through the new route, X/backdrop/Escape each finish one exit,
reduced motion uses no animation, and no page errors or panel overflow occur. Before the fix,
WebKit reproduces the exact network-error state under that rule; a separate browser stress
check reproduces slide-out/slide-in during parent updates and verifies a single exit after
the fix. Physical iPhone verification remains external to these checks.

**Last updated:** 2026-11-07

### DL093 — Absolute session affinity controls and trace explanations

The Routing page shows absolute session affinity (ASA) as its own fixed layer below the routing gate, with an on/off toggle and target credential-type chips (`<kind>-<provider>`, from the deployment's credentials plus configured values). It writes `routing.absolute-session-affinity` and `routing.absolute-session-affinity-targets`; the last selected target stays locked because an empty list means the backend default. When a trace has `affinity.absolute`, the event detail and Dry run precedence ladders drop the session affinity row and add an "Absolute session affinity" row with the route-off icon below the gate. The verdict names ASA as the decider when a binding was kept and shows an ASA chip for a new binding. The explanation and binding-provenance card describe new, kept and refused ASA bindings. The Rules tab trace panel moves the ASA step below the gate.

**Implementation evidence:** `src/features/routing/rules/{SectionRouting.tsx,SectionRouting.module.scss,RoutingTracePanel.tsx,routingTraceSteps.ts,logic.ts}`, `src/features/analytics/views/events/{RoutingDecision.tsx,RoutingDecision.module.scss,eventRoutingModel.ts,AffinityProvenance.tsx}`, `src/components/ui/icons.tsx`, `src/hooks/useVisualConfig.ts`, `src/types/{routing.ts,visualConfig.ts}`, `src/i18n/locales/*.json`, `tests/analyticsEventRouting.test.ts`, and `tests/routingSection.test.ts`.

**Recorded validation:** `bun run verify` passes. Desktop and 390 px Routing pages, event details and Dry run were checked in headless Chrome against a local CPA with real Antigravity traffic; saving target chips wrote the YAML list.

**Last updated:** 2026-12-05

### DL094 — Credential-aware quota refresh lifecycle

The quota page reloads its credential list and quota data when credential configuration changes,
including newly assigned auth indexes. It automatically refreshes quota data after three minutes
while visible and pauses the timer while the page is hidden, checking immediately when visibility
returns. Credential configuration mutations broadcast the existing auth-file change event so the
quota page uses the same list-then-load path as manual refreshes.

**Implementation evidence:** `src/features/quota/{QuotaPage.tsx,hooks/useQuotaBatchLoader.ts}`,
`src/features/providers/useProviderWorkbench.ts`, `src/features/authFiles/authFilesEvents.ts`.

**Recorded validation:** On 2026-12-09, focused quota tests, TypeScript compilation, ESLint, and
the single-file production build passed.

**Last updated:** 2026-12-09

### DL095 — OpenDesign OAuth provider and Design Plan quota

CPAMC adds `opendesign` as a built-in device-flow OAuth provider. Its sign-in dialog uses the
v8 OAuth start and status flow, displays OpenDesign's activation URL and user code, and keeps
polling after the dialog is closed. The quota page and auth-file quota area recognize native
OpenDesign credentials and render the control-plane preflight as remaining-percentage five-hour
and weekly bars using the agreed bar IDs. The shared tooltip carries credit usage and the reset
time; the plan line shows the authoritative Go/Go Plus/Go Pro/Go Max tier and wallet balance.
Eligibility false or no recognized window is shown as "No Design Plan quota" rather than as a
zero bar or fetch error. Preflight credit strings are parsed as non-negative decimals,
windows are selected by duration, a workspace mismatch fails the card, and exhausts on one
window gray both shared-pool bars.

OpenDesign participates in quota reserves, reset schedules, the timeline, history inputs,
credential/live branding, and plan-weighted quota summaries. Plan weights are Go 1, Go Plus
1.33, Go Pro 3, and Go Max 5. Brand assets use the monochrome OpenDesign mark in
theme-appropriate near-black and near-white variants; badge colors use the brand lime family
with a slightly darker light-theme text shade for readable contrast. Localization is added to
all seven locales.

The Workbench usage-probe selector intentionally has no `opendesign` value: OpenDesign quota is
native to its OAuth credential and the legacy OpenAI-compatible probe cannot provide the
workspace identity required by the preflight endpoint.

After device approval, `GET /v8/management/oauth/status` can return `status: "select_workspace"`
with eligible workspaces (coding plans and positive pay-as-you-go USD balances). `OAuthFlowDialog`
renders `OpenDesignWorkspacePicker` with all eligible workspaces preselected, displaying workspace
name, type/default/already-added/will-remove badges, plan or pay-as-you-go tier, 5-hour and weekly
credit bars, and wallet balance. Deselecting an already-added workspace marks it for removal and
updates the confirmation button label accordingly; confirming calls
`POST /v8/management/oauth/opendesign/confirm` and reports partial failures or reconciles expired
sessions cleanly.

**Implementation evidence:** `src/features/oauth/providers.ts`,
`src/features/oauth/{flowView.ts,OAuthPage.tsx,hooks/useOAuthFlows.ts,components/OAuthFlowDialog.tsx,components/OpenDesignWorkspacePicker.tsx,components/OpenDesignWorkspacePicker.module.scss}`,
`src/features/quota/providers/opendesign/**`, `src/features/quota/**`,
`src/features/authFiles/**`, `src/features/liveHandle/liveBrands.ts`,
`src/services/api/oauth.ts`, `src/stores/useQuotaStore.ts`, `src/types/**`,
`src/utils/quota/**`, `src/i18n/locales/*.json`; tests `tests/opendesignQuota.test.ts`,
`tests/opendesignWorkspacePicker.test.ts`, and
updated `tests/{oauthPage,quotaPageLogic,quotaSummary}.test.ts`.

**Recorded validation:** On 2026-12-10, `bun run verify` passed 3,696 tests across 290 files,
ESLint, TypeScript compilation, and the single-file production build. An isolated headless
Chrome session against the dev server with mocked v8 Management responses showed the OpenDesign
device-code card and activation/user-code flow, then the quota card's Go Plus plan, wallet,
95% five-hour and 87% weekly meters, and weekly timeline at 1440×900 in light mode and
390×844 in dark mode. The checks reported no console errors or horizontal overflow. Parser tests cover reordered and unknown
windows, strict decimal strings, zero limits, shared exhaustion, raw JSON strings, URL and
header construction, workspace mismatch, and ineligible plans; summary tests cover weekly
recovery selection and plan weights. A later check of the rebuilt CPA bundle against a live local
CPA with a device-issued Go credential showed the plan, wallet, five-hour and weekly bars and
timeline from real preflight data at desktop light and mobile dark, without horizontal overflow.

**Last updated:** 2026-12-10

### DL096 — Credential load limits in the panel

Credential cards and the details sheet show live concurrency and RPM load-limit use from the v8 credential list, such
as "3 / 10 in use" and "1 / 1 RPM", or "4 in use · unlimited" without a cap. A limit taken from the provider default
carries an "Auto" badge, with the OpenDesign plan when known ("Auto · Go Plus"). Credentials in a
shared pool show "shared with N other credentials" (and "RPM shared with N other credentials" when the RPM pool differs, such as OpenDesign account-scoped RPM across sibling workspaces), counting only the other listed members of
the same pool, and tooltips explain that the budget is shared and how much this
credential holds. The details sheet and API-key provider forms edit both `load_limit.max_concurrent` and `load_limit.max_rpm`
through one adapter; an empty value removes the explicit override so the provider default applies, while `0` sets explicit unlimited.
Routing traces in the dry run and event details label the `load_limit` gate with the Lucide `scale` icon and the reason "Load limit reached." Plural strings use i18next plural forms in all seven
locales.

**Implementation evidence:** `src/features/quota/loadLimit.ts`,
`src/features/quota/components/LoadLimitEditor.tsx`,
`src/features/authFiles/components/{LoadLimitStatus.tsx,AuthFileCard.tsx,AuthFileDetailsSheet.tsx}`,
`src/features/authFiles/hooks/useAuthFilesPrefixProxyEditor.ts`,
`src/features/providers/{types.ts,useProviderWorkbench.ts,sheets/forms/BaseProviderForm.tsx}`, `src/services/api/{authFiles.ts,providers.ts,transformers.ts}`,
`src/features/routing/rules/SectionRouting.tsx`, `src/components/ui/{icons.tsx,routingIcons.ts}`, `src/i18n/locales/*.json`; tests
`tests/{loadLimit,loadLimitStatus,providerEditingV8,localeParity}.test.ts`.

**Recorded validation:** On 2027-01-02, `tests/loadLimit.test.ts`, `tests/loadLimitStatus.test.ts`, and `tests/localeParity.test.ts` pass, covering OpenDesign Go 1 RPM defaults, account-shared RPM status and tooltips, partial `max_concurrent`/`max_rpm` edits and clears, and 7-locale parity.

**Last updated:** 2027-01-02

### DL097 — Theme accent token completion after the upstream panel sync

The v8 panel sync introduced `--primary-solid` and `--primary-solid-hover` for filled
controls, but the merge replaced the fork's warm-gray dark accent with upstream Prussian blue.
The built-in Wool Paper, Pure White, and Dark themes now declare both solid-action tokens. Their
darker warm-gray fills keep white button labels above 4.5:1 while `--primary-color` remains the
warm-gray accent used for text, focus rings, tabs, links, and badges. Dark restores the fork's
warm ink and brown borders. Imported palettes derive both solid tokens from their own
`--action-bg` and `--action-hover`, so toggles, selection checkboxes, provider actions, plugin
actions, and shared form buttons change with the selected palette instead of retaining the
built-in blue.
The Analytics Pricing actions use the shared `Button`, whose primary variant reads the same solid tokens (DL025 removed the page-local `.btn`/`.btnPrimary` classes).

**Implementation evidence:** `src/styles/{themes.scss,_palette.scss}`,
`src/styles/components.scss` (`.btn-primary`); test
`tests/themeAccent.test.ts`.

**Recorded validation:** On 2026-12-11, Bun 1.4.3 `bun run verify` passed 3,966 tests with 8
optional browser checks skipped, ESLint (one existing `react-hooks/exhaustive-deps` warning),
TypeScript compilation, and the single-file production build. An isolated headless Chrome audit
at 1440px captured AI Providers, Dashboard, Config Panel, Quota, Routing, OAuth, Auth Files,
Usage/Analytics, Management Keys, and Plugins in built-in light, built-in dark, Terra, and Lilac
Mist. Before the fix, 6 dark-theme screenshots still contained the merged blue fill; after the
fix, none did. The AI Providers Add provider action and enabled toggle, Config Panel Add API Key
action and checked toggles, and Management Keys Add key action resolved the warm-gray or selected
palette accent, with no console errors.

**Last updated:** 2026-12-11

### DL098 — Quota credential links and shared window wording

Each Quota Management card's credential name is a link to Auth Files. It passes the file name and
provider type in router history state (not the URL, so credential file names stay out of shareable
links). Auth Files applies the request after restoring its persisted UI state: it selects that
provider tab, resets the status filter to All, searches for the file name, returns to page one, then
clears the history state so a reload keeps the user's own filters.

Quota windows use one wording across providers and locales: "<period> limit" ("5-hour limit",
"Weekly limit", "Monthly limit", "Rolling limit"). Z.ai, OpenCode Go and OpenDesign previously showed
bare period names and Copilot showed "Monthly quota"; Chinese Codex labels now use the same monthly
term as the other providers, and Vietnamese no longer leaves some window names untranslated.

**Implementation evidence:** `src/features/authFiles/{focusCredential.ts,AuthFilesPage.tsx}`, `src/features/quota/components/{QuotaCard.tsx,QuotaCard.module.scss}`, `src/i18n/locales/**`; tests: `tests/authFilesFocus.test.ts`, `tests/quotaBodyRendering.test.ts` (rendered labels and a wording guard over every provider's window keys).

**Recorded validation:** Focused tests, locale parity, ESLint and TypeScript pass. In a browser against a loopback CPA with four OAuth credentials, clicking `codex-dave.json` on Quota opened Auth Files on the Codex tab with status All and search `codex-dave.json`, showing only that card, with router state cleared afterwards.

**Last updated:** 2026-12-11

### DL099 — Analytics model aliases and history reprocessing

Analytics Management → Pricing has a Model aliases card, between Missing prices and Pricing rules,
for CPA's analytics model aliases (CPA DL091): model variants such as `deepseek-v4.1-flash-eco` are
recorded and priced as one model ID. The card states that routing aliases are unaffected. Each alias
has a pattern (an exact ID or `*` globs), a target ("Recorded as"), and an optional provider. The
editor validates like CPA (required fields, wildcard-only patterns, pattern targets, self-maps,
duplicates, and chains where a target is itself aliased) and previews which known models (catalog,
overrides, unpriced usage) the pattern matches. Saving sends the full alias list. Pricing rule and
Kiro rate writes omit `model_aliases`, so they keep the stored aliases. Older CPA versions without the
field hide the card.

"Reprice historical usage" becomes "Reprocess history", with an Active range / All history scope;
saving aliases switches it to All history, which sends `all_history: true`. The before/after table
shows `before_model → model` for alias moves and highlights positive dry-run cost deltas in green
(negative in red). Retained history that a reprocess merges is listed
separately with bucket and attempt counts and marked permanent. Applying a preview that merges
retained buckets, or applying all history without a preview, asks for confirmation first. The
retained-cutoff message is an informational notice with a formatted date. Event detail shows the
observed model when an alias recorded the event under another ID. Reprocess job state (both preview dry-run and apply) hydrates on mount and syncs via a single ordered `GET /v8/management/analytics/pricing/reprice/jobs` polling loop and window focus/visibility refresh (without overwriting the local Preview/Apply form toggle) so progress and results survive reloads, navigation, and multi-user sessions.

**Implementation evidence:** `src/features/analytics/views/{ModelAliases.tsx,Pricing.tsx,Pricing.module.scss}`, `src/features/analytics/views/manage/pricingValidation.ts`, `src/features/analytics/views/events/EventDetailSheet.tsx`, `src/services/api/analytics.ts`, `src/types/analytics.ts`, `src/i18n/locales/**`; tests: `tests/analyticsPricing.test.ts`, `tests/analyticsModelAliases.test.ts`.

**Recorded validation:** On 2027-01-02, `tests/analyticsPricing.test.ts` covers active/recent job hydration, request parameter recovery, positive green / negative red dry-run delta classes, and locked-price copy across all 7 locales.

**Last updated:** 2027-01-02

### DL100 — System page readability across themes

The System page follows upstream's layout with three adjustments. The fork's "Catalog sources" link
uses `--text-secondary`, because upstream's toolbar link color (`--primary-color`) falls below 4.5:1
contrast in the `light` and `white` themes. CPA stamps the panel with its full 40-character commit
hash, which wrapped over several lines, so the page shows the first 8 characters and keeps the full
hash in the tooltip. Tags and other version strings are shown unchanged. In narrow containers the
model search takes its own row, and the Russian hint is shorter, so the search hint is not cut off.

**Implementation evidence:** `src/pages/{SystemPage.tsx,SystemPage.module.scss}`, `src/i18n/locales/ru.json`; tests: `tests/pageSecondaryText.test.ts`.

**Recorded validation:** On 2026-12-24, `bun run verify` passed. In isolated headless Chrome against a loopback CPA with 14 models, all 18 themes were checked at 1440px and 390px: the link measures at least 6.7:1 at rest and on hover, the version stays on one line, and there is no page error or horizontal overflow. The search hint fits at 390px in all seven locales. "Clear login data" in Rosé Pine measures 4.48:1 and was left as is. Firefox and WebKit were not checked.

**Last updated:** 2026-12-24

### DL101 — Quota history without false gaps

The chart aggregates only the window that the provider summary uses, so a reset on another window no longer cuts the line. When a reset passes before the next hourly sample, the credential counts as refilled for up to 75 minutes after its last sample; after that it stops contributing until a new sample arrives. An outage therefore stays visible as a gap.

**Implementation evidence:** `src/features/quota/quotaHistoryModel.ts`; tests: `tests/quotaHistory.test.ts`.

**Recorded validation:** On 2026-12-26, replaying seven days of recorded samples left no gap for four providers, where three had 17, 36 and 2.

**Last updated:** 2026-12-26

### DL102 — Quota bars in the credential settings sheet

The sheet hands the listed credential to the quota-reserve editor. It used to pass only a name and type, so loading the bars failed with "missing auth_index" unless another page had already cached that credential's quota, as is always the case for a new credential.

**Implementation evidence:** `src/features/authFiles/components/AuthFileDetailsSheet.tsx`, `src/features/authFiles/hooks/useAuthFilesPrefixProxyEditor.ts`.

**Recorded validation:** On 2026-12-26, in headless Chrome, uploading a credential and loading its bars failed on the previous build and sent the credential's index on this one.

**Last updated:** 2026-12-26

### DL103 — Model Leaderboard range

The page has the shared range picker, starts at seven days, and remembers the choice in the browser. The label shows the dates CPA returned and is hidden when a range fails to load. A range older than the raw history shows the earliest usable date.

**Implementation evidence:** `src/features/analytics/views/ModelLeaderboard.tsx`, `src/features/analytics/views/leaderboard/{modelLeaderboardRange.ts,ModelLeaderboard.module.scss}`; tests: `tests/modelLeaderboardRange.test.ts`, `tests/analyticsModelLeaderboard.test.ts`.

**Recorded validation:** On 2026-12-26, keyboard use and phone width were checked in headless Chrome.

**Last updated:** 2026-12-26

### DL104 — Request health and error classes

Usage → Analysis has a Request health card: a stacked area of provider failure rates by cause, for all traffic or one model. The causes share one denominator, so the top of the stack is the failure rate. The lighter part is CPA's 24-hour estimate, with its range as a grey band. Selecting a legend entry hides that cause; its tooltip explains the cause and gives its share of provider failures and of requests over the whole range. An hour without traffic is a gap; an hour with only client errors is zero.

The Error breakdown card below it covers every failure, including client and CPA ones, from the existing `failure` dimension. It ranks the classes; opening one lists its latest events with their messages, and an event opens the usual detail sheet. When the range starts before the oldest kept event, the list starts at the retention cutoff and says so.

Success rates on the dashboard, provider bars, Overview and leaderboard use CPA's `health_failed` and fall back to `failed` on older servers. Each category (client, CPA, provider, cached) has one icon and one color across the panel, from `ErrorClassIcon` and `errorClassColor`. Compact places show that icon with the subclass name; the full name and a short explanation are in the tooltip. Events show the class as a column and a filter, including the names older rows use. `HEALTH_CLASSES` and all seven locales include `provider.service_denied` (in categorical slot 9 before `provider.other`, keeping existing class colors stable), `client.policy_denied`, and the cached classes `cached.service_denied`, `cached.unavailable`, `cached.timeout`, and `cached.model_unavailable`.

**Implementation evidence:** `src/features/analytics/views/analysis/{RequestHealthChart.tsx,requestHealthModel.ts,ErrorBreakdown.tsx,errorBreakdownModel.ts}`, `src/features/analytics/{errorClass.ts,healthRate.ts}`, `src/features/analytics/components/ErrorClassBadge.tsx`, `src/features/analytics/views/events/eventColumns.ts`, `src/features/dashboard/hooks/useDashboardOverview.ts`, `src/utils/recentRequests.ts`, all seven locales; tests: `tests/requestHealthModel.test.ts`, `tests/recentRequests.test.ts`, `tests/analyticsEventColumns.test.ts`, `tests/localeParity.test.ts` (which also rejects duplicate keys).

**Recorded validation:** On 2026-12-29, `bun run verify` (tests including `requestHealthModel.test.ts` and `localeParity.test.ts`, lint, type-check, and production build) passes after adding `provider.service_denied`, `client.policy_denied`, and `cached.{service_denied,unavailable,timeout,model_unavailable}`. On 2026-12-26, the card was checked in headless Chrome against a CPA with ClickHouse holding 15 days of seeded events: light and dark at 1440 px and light at 390 px, the model menu, hiding a cause, and the tooltips. The Error breakdown card was checked the same way: opening a class, more events, the detail sheet, the Events link, and the retention cutoff with a stubbed response. Firefox and WebKit were not checked.

**Last updated:** 2026-12-29

### DL105 — Live Handle credential logos match the Quota page

Credential nodes resolve OpenAI-compatible executor names such as `openai-compatible-opencode go` to the provider type the Quota page uses, and take the logo and tint from there. Only unknown compatible providers keep the generic mark.

**Implementation evidence:** `src/features/liveHandle/liveBrands.ts`; tests: `tests/liveHandle.test.ts`.

**Recorded validation:** On 2026-12-26, tests cover every quota provider under both names, and the OpenCode Go node was checked in headless Chrome at desktop and phone width in light and dark themes.

**Last updated:** 2026-12-26

### DL106 — Benchmarks page

Analytics gains a Benchmarks page for CPA's scheduled model benchmarks (CPA DL100). The navigation item and routes appear only when capabilities report `benchmarks_v1`.

- **Results** has one card per model with its current score, its usual range and the matching public score. Scores are plain numbers out of 100 and changes are in points. Runs of earlier tasks or grading stay in the time charts and the task table. A dotted line with the setup's name marks each change and no score line crosses it, while the usage comparison and the first and latest scores use only the newest setup. A model without a result there shows its last score with an Earlier tasks badge. Selecting cards filters every chart, and no selection means all models. Phones use Usage's frameless layout and floating filter sheet, show two compact model cards per row, and put the effort inside the points of the usage chart. Scores over time draw one mark per run and model, with a five-square meter for each tested effort and a line through their average. A target in a running set joins every chart and table only after all of its planned attempts are graded or invalid. A model with finished and unfinished filtered efforts shows a Benching badge with a warning icon, effort and task progress. Until its first effort finishes, its card shows the score of the tasks done so far. Terminal stream events refetch results without a polling cycle. Other charts compare score with cost, time or tokens, follow those averages over time, compare each model's first and latest score, and show passes per task, either for one model over its runs or for all models in one run. Official values appear only when enabled, as labeled dashed lines across the whole chart whose tooltip names their date, source and tasks. Phones show only the number beside the line. Score axes start just below the lowest score.
- **Setup** edits models with their providers and efforts, schedule, tries per task, memory headroom and excluded credentials. It follows the benchmark SSE feed while visible and falls back to minute polling only when an older CPA returns 404. A new connection resets samples and events; reconnects use backoff; actions apply their returned status immediately; unsaved settings survive stream updates. Finish and retry times use the browser's time zone; the next run uses the schedule's. On phones, Pause and Stop are in a three-dot menu during a run. Several targets can run at once, each with its own progress and ETA, while the card also shows whole-run ETA, every wait and hold reason, postponed quota resets, live CPU and memory graphs with offline gaps, per-task resource rows and recent activity. It copies the benchmark key ID and pairs a runner. Replacing the runner token warns when active tasks will restart. The runner token is shown once, apart from the command that starts the runner. The runner card shows the runner's version and its update: downloading, waiting for the run to end, switching, or failed with the reason and a retry. While a runner switches versions it shows as restarting instead of offline. The resource charts shade what the next task waits for: the time whose average CPU use has to be below 60%, and the memory height that leaves the task's need free (`reserved_mb` and `cpu_since` from CPA). The number of tasks is read-only, because the runner's task list sets it. Tasks that ended and wait for usage records count as finishing, shown in yellow, not running, so the rows add up to the total, and tasks without measurements yet are listed as starting.
- **Logs** lists every task try with filters and totals. Skipped reasons include no credential, exhausted quota and a busy runner machine; postponed retries are marked. Tries whose transcript shows a search for the published fix are marked Flagged, have their own filter, and list each finding with an example in the sheet; the sheet also says when a try was clean or not checked. A row opens a sheet with the model, CLI version, credentials, tokens, cost, resource averages and peaks, runner detail and session, and links to the session's requests in Events. When telemetry exists, the sheet loads its full resource graph on demand. Tasks skipped before work starts share one row per reason and target.

The two time charts of Results show timeline events (DL107): changes to the benchmark's settings or tasks, and launches, updates and retirements of the models shown. The cost chart adds price changes. Both history charts put benchmark runs on evenly spaced numeric x positions instead of calendar time, so days without a run leave no gap while axis labels, tooltips and timeline markers keep their real dates. A clean zigzag drawn in the x-axis line colour and weight marks each interval whose skipped calendar days were collapsed, with straight axis segments leading into and out of it. Both axes fit all runs by default, zoom continuously from the wheel or a pinch, and pan by dragging without snapping to category indices. Gestures coalesce into one zero-duration update per animation frame and show grab and grabbing cursors. Compact zoom-in, zoom-out and reset controls overlay inside the plot's top-right corner, below the event-marker band instead of adding vertical space above it. Data and published-score series clip to the plot when zoomed so nothing draws outside the y-axis bounds. Hovering or keyboard-focusing a model card fades results from the other models in all three result charts without resetting the current zoom.

Shared components changed for this page: `axisTooltipFormatter` gives headers the raw axis value, because a time axis labels its value with text that `Date` cannot read; the error hid the tooltip and froze the crosshair. `ActionMenu` is the three-dot menu that Routing's member cards also use, `RouteTabs` icons are centered on their labels, `Select` accepts an optional `allOptionLabel` for multiple selection, and the Usage filter sheet moved into `AnalyticsFilterSheet`.

Read-only sessions can view all three tabs but cannot change settings or control runs.

Event routing decisions and the Routing dry run show rules that reject credentials (`rejects`) with a red ban mark in the Custom rules row, and name built-in rules such as Benchmark instead of numbering them. The gate row leaves those credentials unmarked, because the rule rejected them.

**Implementation evidence:** `src/features/analytics/components/{AnalyticsChart.tsx,ChartZoomControls.tsx,chartZoom.ts}`, `src/features/analytics/timeline/chartMarkers.ts`, `src/features/analytics/views/benchmarks/` (including the shared live resource and activity cards), `src/features/analytics/useAnalyticsLoad.ts`, `src/features/analytics/analyticsRefreshState.ts`, `src/features/analytics/AnalyticsShell.tsx`, `src/services/api/eventStream.ts`, `src/services/api/benchmarks.ts`, `src/hooks/useFollowLiveFeed.ts`, `src/features/liveHandle/useLiveSnapshot.ts`, `src/types/benchmarks.ts`, `src/features/analytics/navigation.ts`, `src/components/layout/MainLayout.tsx`, `src/router/MainRoutes.tsx`, `src/i18n/locales/**`; tests: `tests/benchmarkModel.test.ts`, `tests/benchmarkResourceCharts.test.ts`, `tests/benchmarkLiveContract.test.ts`, `tests/benchmarkHistoryChart.test.ts`, `tests/chartZoom.test.ts`, `tests/analyticsChart.test.ts`, `tests/officialBenchmarkPoints.test.ts`, `tests/analyticsChartMarkers.test.ts`, `tests/analyticsContracts.test.ts`, `tests/analyticsEventRouting.test.ts`.

**Recorded validation:** `bun run test` (4,122 passed, 9 skipped), `bun run build`, the canonical Docker management bundle, `go test ./internal/managementasset/...`, and the server build pass after the benchmark chart update; Prettier and changed-file ESLint pass. Headless Chrome at 1440 and 390 pixels verified even spacing across irregular run dates, visible axis breaks, top-right zoom controls, x and y zoom by buttons and continuous wheel steps, uniform diagonal drag panning with fractional non-snapped x positions, grab and grabbing cursors on the wrapper and SVG, reset to fit, timeline markers aligned before and after zoom, hover and keyboard-focus dimming without a zoom reset, clipped data at zoomed y-axis bounds, no extra control band above event markers, and no horizontal overflow in all three charts. Headless Firefox 159 and WebKit 27.2 passed the desktop overlay, axis-break, hover and zoom-preservation checks. The full repository lint still reports the pre-existing `TimelinePage.tsx` ref-access error and the `useModelDiscovery.ts` ref warning. Headless Chrome exercised all three tabs at 1440 and 390 pixels in light and dark themes against a local mock API. Setup scenarios covered four concurrent provider targets with one postponed target, memory and quota waits, host busy, runner offline with a chart gap, no run, unsaved settings across stream updates, and an older CPA that returns 404 from the stream. Results covered the Benching tooltip, a finished effort plotted while an unfinished effort stayed out, stream-driven refresh without polling, official time points, official cost lines, log scale on and off, and readable invalid reasons. Logs covered all new skip reasons, postponed marks and on-demand telemetry details.

The page also ran against a real CPA and runner at 1440 and 390 pixels during a managed run of three models: partial scores, the Benching badge in light and dark, live graphs, three running tasks and two CPA restarts, without request errors or horizontal overflow.

**Last updated:** 2026-12-31

### DL108 — Unified Models Management canvas

CPAMC adds `/models`, a full-screen canvas for credential routes, public catalog models, aliases,
exclusions, metadata overrides, Codex catalog instructions, catalog sources, and server-side system
prompt rules. It uses the v8 `/models/inventory` contract and atomic v8 read-modify-write updates for
`models` catalog sources, `oauth` channel defaults (`excluded-models`, `model-alias`, `settings`
preserving `openapi` and sibling channels), `models.overrides`, and
`requests.payload.system-prompts` (preserving full `PayloadModelRule` selectors). Read-only sessions
can inspect the page while mutation controls remain disabled.

- **Merged credentials.** A channel shows one row per model for all of its credentials. When enabled
  credentials differ, including one that does not offer the model, the row turns amber and its tooltip
  groups the credentials by answer. Opening the channel shows each credential. Unserved models and
  disabled credentials stay folded.
- **Route colors.** A line has the color of its own route status, from the same table as the icons. It
  never depends on what else serves the model.
- **Filters** combine: conditions on the model narrow each other, and OAuth with API keys means either.
- **Aliases** belong to a channel or credential, so one dialog creates them. The inspector lists and
  removes them. Exclusions name the upstream model, because CPA applies them before aliases.
- **Second opinions.** The inspector reads `metadata_sources` (CPA DL102), and fields mark sources
  that disagree. Defaults are editable text, the full Codex instructions included. An override that
  repeats the default is kept only where sources disagree or only some of them answer.
- **Channel overrides.** One picker chooses between all channels and a single one, and the one save
  button follows it. Each choice keeps its own draft. Name, description and Codex instructions belong
  to the whole model, so a channel does not show them. A CPA without `inherited` has no picker.
- **Credentials** open the sheet of the Auth Files page through `useCredentialSheet`. Keys from the
  configuration open their provider instead. That sheet has tabs and keeps drafts of hidden tabs.
- **Canvas chrome** is shared with Timeline and Live Handle: `CanvasControls`, bare icons at the top left
  that get a box while in use, and `HeaderSearch`, an icon in the page header that grows into the search field. Overlays follow the
  full-screen element through `portalRoot`, and `CanvasStageActions` holds the page's header actions
  there. Models fades its canvas and list out under the icons.
- **First load** of the three canvas pages shows `CanvasLoader`, a thin creeping bar over the blurred
  page. Route, code and data can each show one; the bar goes on from where the last one was.

CPA confirms a save before it has registered changed routes, so the page reloads once more shortly
after saving.

**Implementation evidence:** `src/features/models/`, `src/services/api/models.ts`,
`src/features/authFiles/hooks/useCredentialSheet.tsx`,
`src/features/authFiles/components/AuthFileDetailsSheet.tsx`, `src/components/layout/HeaderSearch.tsx`,
`src/components/ui/{CanvasControls.tsx,CanvasLoader.tsx,portalRoot.ts,Sheet/Sheet.tsx}`,
`src/features/providers/ProvidersWorkbenchPage.tsx`, `src/router/MainRoutes.tsx`,
`src/router/sessionAccess.ts`, `src/components/layout/MainLayout.tsx`,
`src/features/config/visualConfigAdditions.ts`, `src/types/visualConfig.ts`, and all seven locale
files; tests: `tests/modelsWorkbench.test.ts`, `tests/localeParity.test.ts`.

**Recorded validation:** On 2027-01-01, the full test suite, ESLint, TypeScript and the production
build passed. Headless Chrome drove the built panel against a local CPA with real writes: an override,
an alias on two credentials, an exclusion that took the alias off one of them, alias removal, and a
credential edit, each confirmed in the inventory afterwards. Channel overrides were saved, combined
with shared values and removed, and checked in the configuration and in `/v1/models`, as was an override under a prefixed name. Against a read-only copy of a live
inventory (22 credentials, 113 models) it checked combined filters, sources that disagree, full screen
and the jump to a provider at 1440×900, and both canvas pages at 390×844, without page errors or
horizontal overflow.

**Last updated:** 2027-01-01

### DL107 — Timeline page and events on charts

Analytics gains a Timeline page for CPA's record of launches, benchmark runs, outages and changes (CPA DL101). The navigation item and route appear only when capabilities report `timeline_v1`, and shared viewers never see them.

The page is a canvas over the full content area. Stretches without events shrink to a marked gap that names their length. Cards slide along their stems and take the lowest free row, at most three on each side of the trunk or four on tall screens, so neighbors interleave instead of climbing. Events without room for their own card merge into one with a count and class icons. The layout depends on the zoom level only, so cards stay in place while panning. Phones use a vertical trunk. Dashed lines show from when each source has data, because an empty stretch before that only means nothing was recorded.

The background names the time in view. `timelineBackdrop.ts` paints each day, month or year as a biome of braille dots in one ink, close to the dot matrix of the login page; the zoom picks the unit. The seven biomes (`timelineBraille.ts`) differ at every height, so that a period begins where the pattern changes, without a line. Its name stands on it in giant type, cut off by the overview strip, and stays in view. The biome follows from the calendar; only where skipped time would bring two of the same together does the later one take the next. In a shortened stretch the change is in the middle, where the trunk names the time it skips. `timelineBraille.ts` uses a precomputed 8×8 Bayer lookup table and streams dot coordinates directly without intermediate UTF-16 braille packing; `timelineBackdrop.ts` pre-renders 16 quarter-pixel subpixel dot stamps once per theme/DPR and blits dots directly into an `ImageData` buffer, caches biome landscapes and pre-composited period name + cutout mask sprites separately, pre-warms unseen biomes during idle slices (`requestIdleCallback` with `setTimeout` fallback), and reuses/scales cached sprites while resizing before regenerating crisp art once resize settles. In `timelineEngine.ts`, the theme `MutationObserver` filters to `ANALYTICS_THEME_ATTRIBUTES` (avoiding cache wipes on root CSS variable updates), canvas sizing and drawing run synchronously inside `ResizeObserver` before card/brush DOM writes (eliminating blank frames and mid-frame `ctx.font` style recalculations), and `MainLayout.tsx` / `BackToTopButton.tsx` avoid synchronous root CSS variable writes and resize-time layout reads on full-bleed canvas pages. Provider events are amber, so red is only ever a critical event.

Search is an icon in the page header that grows into a field (`HeaderSearch`, DL108); its panel floats over the canvas and never blocks it. On phones a tap on the field brings back a list that was put away, without a button of its own. Search text, type, severity, provider and model filter the canvas, the list, the overview strip and the counts from one index response, and stay in the URL. The list is also the text equivalent of the canvas for screen readers. Event details and the contents of a merged card open in the same panel, and every jump places its target beside the panel instead of behind it. Full-access keys can add, edit and delete their own events.

`useChartEvents` and the `eventMarkers` prop of `AnalyticsChart` put the same events on time charts, as points or bands filtered to what the chart shows. Close events merge into at most twelve handles, each linking to its event. Event markers are always shown on Token Usage, Top Models, Provider error, the model cost dialog, Quota History and the benchmark Results charts. Sparklines, heatmaps and the runner's live charts do not show them, because markers would cover them or have nothing to explain.

**Implementation evidence:** `src/features/analytics/views/timeline/`, `src/features/analytics/timeline/`, `src/features/analytics/components/AnalyticsChart.tsx`, `src/services/api/timeline.ts`, `src/types/timeline.ts`, `src/features/analytics/navigation.ts`, `src/components/layout/{MainLayout.tsx,BackToTopButton.tsx}`, `src/i18n/locales/**`; tests: `tests/timelineLayout.test.ts`, `tests/timelineBackdrop.test.ts`, `tests/timelinePage.test.ts`, `tests/timelineSearch.test.ts`, `tests/analyticsChartMarkers.test.ts`, `tests/benchmarkEventRoom.test.ts`.

**Recorded validation:** `bun run verify` passes: 4,170 tests, 9 skipped tests, ESLint, TypeScript and the production build. Against a real CPA with ClickHouse, headless Chrome exercised search, filters, merged cards, details, and adding, editing and deleting an event, at 1440 and 390 pixels in light and dark themes. Firefox and WebKit ran the timeline and the Results charts at both sizes without page errors or horizontal overflow. An exact event at midnight UTC kept its clock time in two time zones, and the page also worked without a ClickHouse DSN and with analytics storage unavailable. With 25,000 events, panning had a median frame of 16.7 ms and zooming out a 95th percentile of 35.5 ms. Physical phones, iOS Safari and screen readers were not tested.

On 2027-01-03 against live production data (311 events), sidebar toggle dropped from 12/33 blank backdrop frames and 1,558 ms CPU (20.2 FPS, 19 long tasks) to 0/52 blank frames and 382–424 ms CPU (49.7–53.7 FPS, 0 long tasks) in Chromium, with 0/60 blank frames (40.0 FPS) in Firefox and 0/59 blank frames (42.2 FPS, `setTimeout` warm-up fallback) in Linux WebKit. Continuous viewport resize dropped from 2,182 ms CPU (18.7 FPS, 38 long tasks) to 64–92 ms CPU (57.1–59.6 FPS, 0 long tasks) at 1× CPU and from 10,145 ms CPU (3.0 FPS) to 249–373 ms CPU (13.0–19.7 FPS) at 4× CPU throttling. Horizontal panning held 58.5 FPS (0 long tasks) at 1× CPU and 44.4–48.5 FPS at 4× CPU.

**Last updated:** 2027-01-03
