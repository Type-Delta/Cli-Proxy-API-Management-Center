import { useTranslation } from 'react-i18next';
import { Card } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/EmptyState';
import { useAnalyticsFilters } from './AnalyticsFilterContext';
import { AnalyticsSkeleton } from './AnalyticsSkeleton';
import { useAnalyticsCapabilities } from './AnalyticsShellContext';
import { INVALID_MANAGEMENT_CAPABILITIES_RESPONSE } from '@/services/api/capabilities';
import { analyticsPageForKind, type AnalyticsPageKind } from './navigation';
import { resolveAnalyticsAvailability } from './query';
import { BenchmarkLogs } from './views/benchmarks/BenchmarkLogs';
import { BenchmarkResults } from './views/benchmarks/BenchmarkResults';
import { BenchmarkSetup } from './views/benchmarks/BenchmarkSetup';
import { Analysis } from './views/Analysis';
import { Events } from './views/Events';
import { KeysView } from './views/KeysView';
import { Maintenance } from './views/Maintenance';
import { ModelLeaderboard } from './views/ModelLeaderboard';
import { Overview } from './views/Overview';
import { Pricing } from './views/Pricing';
import { Providers } from './views/Providers';
import { SharedViews } from './views/SharedViews';
import { TimelinePage } from './views/timeline/TimelinePage';
import styles from './Analytics.module.scss';

export type { AnalyticsPageKind } from './navigation';

export function AnalyticsPage({ kind }: { kind: AnalyticsPageKind }) {
  const { t } = useTranslation();
  const capabilities = useAnalyticsCapabilities();
  const capabilitiesError =
    capabilities.error === INVALID_MANAGEMENT_CAPABILITIES_RESPONSE
      ? t('analytics.invalid_capabilities_response')
      : capabilities.error;
  if (capabilities.loading && !capabilities.data) return <AnalyticsSkeleton kind={kind} />;
  // A failed refresh keeps the page, so unsaved edits survive a restart of CPA.
  if (!capabilities.data?.analytics.supported)
    return (
      <Card>
        <EmptyState
          title={t('analytics.unavailable_title')}
          description={capabilitiesError || t('analytics.unsupported')}
        />
      </Card>
    );
  const analytics = capabilities.data.analytics;
  const availability = resolveAnalyticsAvailability(analytics);
  // The timeline has its own file, so it can be read while the analytics storage is down.
  if (availability === 'disabled' || (availability === 'unavailable' && kind !== 'timeline'))
    return (
      <Card>
        <EmptyState
          title={t('analytics.unavailable_title')}
          description={t(`analytics.state_${analytics.state}`)}
        />
      </Card>
    );
  const queryPage = ['overview', 'analysis', 'keys', 'events', 'model-leaderboard'].includes(kind);
  if (
    (queryPage && !analytics.management_query_v1) ||
    (kind === 'shared' && !analytics.viewer_v1) ||
    (analyticsPageForKind(kind) === 'benchmarks' && !analytics.benchmarks_v1) ||
    (kind === 'timeline' && !analytics.timeline_v1)
  )
    return (
      <Card>
        <EmptyState
          title={t('analytics.unavailable_title')}
          description={t('analytics.unsupported')}
        />
      </Card>
    );
  return (
    <div
      className={styles.workspace}
      data-analytics-workspace
      data-analytics-page={analyticsPageForKind(kind)}
    >
      <AnalyticsWorkspace kind={kind} />
    </div>
  );
}

function AnalyticsWorkspace({ kind }: { kind: AnalyticsPageKind }) {
  const { range, selectedKeyIds: selected, keys } = useAnalyticsFilters();
  return (
    <>
      {kind === 'overview' && <Overview range={range} keyIds={selected} />}
      {kind === 'analysis' && <Analysis range={range} keyIds={selected} />}
      {kind === 'keys' && <KeysView keys={keys} range={range} />}
      {kind === 'events' && <Events range={range} keyIds={selected} />}
      {kind === 'model-leaderboard' && <ModelLeaderboard />}
      {kind === 'benchmark-results' && <BenchmarkResults />}
      {kind === 'benchmark-setup' && <BenchmarkSetup />}
      {kind === 'benchmark-logs' && <BenchmarkLogs />}
      {kind === 'timeline' && <TimelinePage />}
      {kind === 'pricing' && <Pricing />}
      {kind === 'providers' && <Providers />}
      {kind === 'shared' && <SharedViews keys={keys} />}
      {kind === 'maintenance' && <Maintenance keys={keys} />}
    </>
  );
}
