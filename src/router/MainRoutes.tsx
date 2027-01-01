import { lazy, memo, Suspense, useMemo } from 'react';
import { Navigate, useLocation, useRoutes, type Location } from 'react-router-dom';
import { DashboardPage } from '@/features/dashboard/DashboardPage';
import { ProvidersWorkbenchPage } from '@/features/providers/ProvidersWorkbenchPage';
import { AuthFilesPage } from '@/features/authFiles/AuthFilesPage';
import { AuthFilesOAuthExcludedEditPage } from '@/pages/AuthFilesOAuthExcludedEditPage';
import { AuthFilesOAuthModelAliasEditPage } from '@/pages/AuthFilesOAuthModelAliasEditPage';
import { OAuthPage } from '@/features/oauth/OAuthPage';
import { QuotaPage } from '@/features/quota/QuotaPage';
import { RulesPage } from '@/features/routing/rules/RulesPage';
import { DryRunPage } from '@/features/routing/dryrun/DryRunPage';
import { RoutingPage } from '@/features/routing/RoutingPage';
import { PluginResourcePage } from '@/features/plugins/PluginResourcePage';
import { PluginsPage } from '@/features/plugins/PluginsPage';
import { PLUGINS_STORE_PATH } from '@/features/plugins/pluginsView';
import { ConfigPage } from '@/features/config/ConfigPage';
import { LogsPage } from '@/features/logs/LogsPage';
import { LiveHandlePage } from '@/features/liveHandle/LiveHandlePage';
import { ModelsPage } from '@/features/models/ModelsPage';
import { SystemPage } from '@/pages/SystemPage';
import { ManagementKeysPage } from '@/features/managementKeys/ManagementKeysPage';
import { useAuthStore } from '@/stores';
import { AnalyticsErrorBoundary } from '@/features/analytics/AnalyticsErrorBoundary';
import { AnalyticsSkeleton } from '@/features/analytics/AnalyticsSkeleton';
import { AnalyticsContentPortal } from '@/features/analytics/AnalyticsShell';
import { ANALYTICS_PAGES, analyticsPageRedirectTarget } from '@/features/analytics/navigation';
import { readBenchmarkTab } from '@/features/analytics/views/benchmarks/benchmarkStorage';
import { leaderboardRedirectTarget } from '@/features/analytics/query';
import type { ManagementScope } from '@/types';
import { isPathAllowedForScope, READ_ONLY_HOME } from './sessionAccess';

const analyticsPage = (kind: import('@/features/analytics/AnalyticsPage').AnalyticsPageKind) =>
  lazy(() =>
    import('@/features/analytics/AnalyticsPage').then(({ AnalyticsPage }) => ({
      default: () => <AnalyticsPage kind={kind} />,
    }))
  );

const analyticsRoutes = ANALYTICS_PAGES.map((kind) => [kind, analyticsPage(kind)] as const);

const analyticsElement = (
  kind: import('@/features/analytics/AnalyticsPage').AnalyticsPageKind,
  Page: (typeof analyticsRoutes)[number][1]
) => (
  <AnalyticsContentPortal kind={kind}>
    <AnalyticsErrorBoundary>
      <Suspense fallback={<AnalyticsSkeleton kind={kind} />}>
        <Page />
      </Suspense>
    </AnalyticsErrorBoundary>
  </AnalyticsContentPortal>
);

function LeaderboardRedirect() {
  const location = useLocation();
  return <Navigate to={leaderboardRedirectTarget(location.search)} replace />;
}

function AnalyticsPageRedirect({
  page,
}: {
  page: import('@/features/analytics/navigation').AnalyticsPage;
}) {
  const location = useLocation();
  const rememberedBenchmark = page === 'benchmarks' ? readBenchmarkTab() : null;
  return (
    <Navigate
      to={{
        pathname: rememberedBenchmark
          ? `/analytics/${rememberedBenchmark}`
          : analyticsPageRedirectTarget(page),
        search: location.search,
        hash: location.hash,
      }}
      replace
    />
  );
}

const createMainRoutes = (supportsPlugin: boolean) => [
  { path: '/', element: <DashboardPage /> },
  { path: '/dashboard', element: <DashboardPage /> },
  { path: '/settings', element: <Navigate to="/config" replace /> },
  { path: '/api-keys', element: <Navigate to="/config" replace /> },
  { path: '/quick-start', element: <ProvidersWorkbenchPage fixedBrand="apikeyFun" /> },
  { path: '/quick-start/*', element: <Navigate to="/quick-start" replace /> },
  { path: '/ai-providers', element: <ProvidersWorkbenchPage /> },
  { path: '/ai-providers/*', element: <Navigate to="/ai-providers" replace /> },
  { path: '/auth-files', element: <AuthFilesPage /> },
  { path: '/auth-files/oauth-excluded', element: <AuthFilesOAuthExcludedEditPage /> },
  { path: '/auth-files/oauth-model-alias', element: <AuthFilesOAuthModelAliasEditPage /> },
  { path: '/oauth', element: <OAuthPage /> },
  { path: '/routing', element: <Navigate to="/routing/tiers" replace /> },
  { path: '/routing/tiers', element: <RoutingPage /> },
  { path: '/routing/rules', element: <RulesPage /> },
  { path: '/routing/dry-run', element: <DryRunPage /> },
  { path: '/quota', element: <QuotaPage /> },
  { path: '/live-handle', element: <LiveHandlePage /> },
  { path: '/models', element: <ModelsPage /> },
  { path: '/analytics', element: <AnalyticsPageRedirect page="usage" /> },
  {
    path: '/analytics/usage',
    element: <AnalyticsPageRedirect page="usage" />,
  },
  {
    path: '/analytics/benchmarks',
    element: <AnalyticsPageRedirect page="benchmarks" />,
  },
  {
    path: '/analytics/management',
    element: <AnalyticsPageRedirect page="management" />,
  },
  { path: '/analytics/leaderboard', element: <LeaderboardRedirect /> },
  ...analyticsRoutes.map(([path, Page]) => ({
    path: `/analytics/${path}`,
    element: analyticsElement(path, Page),
  })),
  ...(supportsPlugin
    ? [
        { path: '/plugin-pages/:pluginId/:menuIndex', element: <PluginResourcePage /> },
        { path: '/plugins', element: <PluginsPage /> },
        // The store is now the Store view of the plugins page; keep old links working.
        { path: '/plugin-store', element: <Navigate to={PLUGINS_STORE_PATH} replace /> },
        { path: '/plugins/*', element: <Navigate to="/plugins" replace /> },
      ]
    : [
        { path: '/plugin-pages/*', element: <Navigate to="/" replace /> },
        { path: '/plugins/*', element: <Navigate to="/" replace /> },
        { path: '/plugin-store', element: <Navigate to="/" replace /> },
      ]),
  { path: '/config', element: <ConfigPage /> },
  { path: '/logs', element: <LogsPage /> },
  { path: '/system', element: <SystemPage /> },
  { path: '/management-keys', element: <ManagementKeysPage /> },
  { path: '*', element: <Navigate to="/" replace /> },
];

/** Read-only sessions keep only allowlisted routes; everything else lands on the read-only home. */
const createScopedRoutes = (supportsPlugin: boolean, scope: ManagementScope | null) =>
  scope === 'read-only'
    ? [
        ...createMainRoutes(false).filter(
          (route) => route.path !== '*' && isPathAllowedForScope(route.path, scope)
        ),
        { path: '*', element: <Navigate to={READ_ONLY_HOME} replace /> },
      ]
    : createMainRoutes(supportsPlugin);

export const MainRoutes = memo(function MainRoutes({ location }: { location?: Location }) {
  const supportsPlugin = useAuthStore((state) => state.supportsPlugin);
  const scope = useAuthStore((state) => state.scope);
  const routes = useMemo(() => createScopedRoutes(supportsPlugin, scope), [supportsPlugin, scope]);
  return useRoutes(routes, location);
});
