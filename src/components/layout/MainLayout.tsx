import {
  ReactNode,
  RefObject,
  SVGProps,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type SyntheticEvent,
} from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { PageTransition } from '@/components/common/PageTransition';
import { pageTransitionVariant } from '@/components/common/pageTransitionState';
import {
  collectPluginProviderLogos,
  EMPTY_PROVIDER_LOGOS,
  PluginProviderLogos,
} from '@/features/plugins/providerLogos';
import { MainRoutes } from '@/router/MainRoutes';
import { isPathAllowedForScope, isReadOnlyScope } from '@/router/sessionAccess';
import { authFilesApi, capabilitiesApi, pluginsApi } from '@/services/api';
import {
  IconChevronDown,
  IconEye,
  IconKeyRound,
  IconNotebookPen,
  IconSidebarAuthFiles,
  IconSidebarConfig,
  IconSidebarDashboard,
  IconSidebarLogs,
  IconSidebarLiveHandle,
  IconSidebarOauth,
  IconSidebarPlugins,
  IconSidebarProviders,
  IconSidebarQuickStart,
  IconSidebarQuota,
  IconSidebarRouting,
  IconLayers,
  IconSidebarSystem,
  IconFlaskConical,
  IconMilestone,
  IconTrophy,
} from '@/components/ui/icons';
import { INLINE_LOGO_JPEG } from '@/assets/logoInline';
import {
  useAuthStore,
  useLoginTransitionStore,
  useConfigStore,
  useOverviewStore,
  useLanguageStore,
  useNotificationStore,
  useThemeStore,
} from '@/stores';
import { AUTH_FILES_CHANGED_EVENT } from '@/features/authFiles/authFilesEvents';
import {
  collectPluginResourceEntries,
  PLUGIN_RESOURCES_REFRESH_EVENT,
  resolvePluginAssetURL,
  type PluginResourceEntry,
} from '@/features/plugins/pluginResources';
import { APIKEY_FUN_DISPLAY_NAME } from '@/features/providers/sponsor';
import { hasApiKeyFunConfig } from '@/features/providers/sponsorBundle';
import {
  analyticsPageFromPathname,
  ANALYTICS_WORKSPACE_ICON,
  isAnalyticsPathname,
} from '@/features/analytics/navigation';
import { AnalyticsFilterProvider } from '@/features/analytics/AnalyticsFilterProvider';
import { AnalyticsShell } from '@/features/analytics/AnalyticsShell';
import { triggerHeaderRefresh } from '@/hooks/useHeaderRefresh';
import { BackToTopButton } from './BackToTopButton';
import { ThemePicker } from './ThemePicker';
import { HeaderActionSlotContext } from './headerActionSlot';
import { LANGUAGE_LABEL_KEYS, LANGUAGE_ORDER } from '@/utils/constants';
import { isSupportedLanguage } from '@/utils/language';
import { getSidebarShortcutLabel, isSidebarToggleShortcut } from '@/utils/sidebarShortcut';
import type { Theme } from '@/types';

const sidebarIcons: Record<string, ReactNode> = {
  dashboard: <IconSidebarDashboard size={18} />,
  quickStart: <IconSidebarQuickStart size={18} />,
  aiProviders: <IconSidebarProviders size={18} />,
  authFiles: <IconSidebarAuthFiles size={18} />,
  oauth: <IconSidebarOauth size={18} />,
  quota: <IconSidebarQuota size={18} />,
  routing: <IconSidebarRouting size={18} />,
  models: <IconLayers size={18} />,
  plugins: <IconSidebarPlugins size={18} />,
  config: <IconSidebarConfig size={18} />,
  logs: <IconSidebarLogs size={18} />,
  liveHandle: <IconSidebarLiveHandle size={18} />,
  system: <IconSidebarSystem size={18} />,
  analytics: <ANALYTICS_WORKSPACE_ICON size={18} />,
  analyticsLeaderboard: <IconTrophy size={18} />,
  analyticsBenchmarks: <IconFlaskConical size={18} />,
  analyticsTimeline: <IconMilestone size={18} />,
  analyticsManagement: <IconNotebookPen size={18} />,
  managementKeys: <IconKeyRound size={18} />,
};

interface SidebarNavLinkItem {
  kind?: 'link';
  path: string;
  labelKey?: string;
  metaKey?: string;
  label?: string;
  labelDefault?: string;
  meta?: string;
  metaDefault?: string;
  badge?: number;
  badgeLabel?: string;
  icon: ReactNode;
}

interface SidebarNavDrawerItem {
  kind: 'drawer';
  id: string;
  label: string;
  meta?: string;
  icon: ReactNode;
  children: SidebarNavLinkItem[];
}

type SidebarNavItem = SidebarNavLinkItem | SidebarNavDrawerItem;

const NAV_TOOLTIP_ID = 'sidebar-nav-tooltip';
const NAV_TOOLTIP_VIEWPORT_MARGIN = 8;

interface SidebarNavGroup {
  id: string;
  labelKey: string;
  labelDefault?: string;
  items: SidebarNavItem[];
}

const flattenNavItems = (items: SidebarNavItem[]): SidebarNavLinkItem[] =>
  items.flatMap((item) => (item.kind === 'drawer' ? item.children : [item]));

/** Close the popover when clicking outside it or pressing Escape. */
function useMenuDismiss(
  open: boolean,
  menuRef: RefObject<HTMLDivElement | null>,
  onClose: () => void
) {
  useEffect(() => {
    if (!open) {
      return;
    }

    const handlePointerDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        onClose();
      }
    };

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleEscape);

    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [open, menuRef, onClose]);
}

function PluginSidebarIcon({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  const showImage = Boolean(src) && !failed;

  return showImage ? (
    <img src={src} alt="" onError={() => setFailed(true)} />
  ) : (
    <IconSidebarPlugins size={18} />
  );
}

// Header action icons - smaller size for header buttons
const headerIconProps: SVGProps<SVGSVGElement> = {
  width: 16,
  height: 16,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
  'aria-hidden': 'true',
  focusable: 'false',
};

const headerIcons = {
  refresh: (
    <svg {...headerIconProps}>
      <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8" />
      <path d="M21 3v5h-5" />
    </svg>
  ),
  menu: (
    <svg {...headerIconProps}>
      <path d="M4 7h16" />
      <path d="M4 12h16" />
      <path d="M4 17h16" />
    </svg>
  ),
  close: (
    <svg {...headerIconProps}>
      <path d="M18 6 6 18" />
      <path d="m6 6 12 12" />
    </svg>
  ),
  chevronLeft: (
    <svg {...headerIconProps}>
      <path d="m14 18-6-6 6-6" />
    </svg>
  ),
  chevronRight: (
    <svg {...headerIconProps}>
      <path d="m10 6 6 6-6 6" />
    </svg>
  ),
  language: (
    <svg {...headerIconProps}>
      <circle cx="12" cy="12" r="10" />
      <path d="M2 12h20" />
      <path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z" />
    </svg>
  ),
  sun: (
    <svg {...headerIconProps}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="m4.93 4.93 1.41 1.41" />
      <path d="m17.66 17.66 1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="m6.34 17.66-1.41 1.41" />
      <path d="m19.07 4.93-1.41 1.41" />
    </svg>
  ),
  moon: (
    <svg {...headerIconProps}>
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z" />
    </svg>
  ),
  whiteTheme: (
    <svg {...headerIconProps}>
      <circle cx="12" cy="12" r="7" />
      <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
    </svg>
  ),
  autoTheme: (
    <svg {...headerIconProps}>
      <defs>
        <clipPath id="mainLayoutAutoThemeSunLeftHalf">
          <rect x="0" y="0" width="12" height="24" />
        </clipPath>
      </defs>
      <circle cx="12" cy="12" r="4" />
      <circle
        cx="12"
        cy="12"
        r="4"
        clipPath="url(#mainLayoutAutoThemeSunLeftHalf)"
        fill="currentColor"
      />
      <path d="M12 2v2" />
      <path d="M12 20v2" />
      <path d="M4.93 4.93l1.41 1.41" />
      <path d="M17.66 17.66l1.41 1.41" />
      <path d="M2 12h2" />
      <path d="M20 12h2" />
      <path d="M6.34 17.66l-1.41 1.41" />
      <path d="M19.07 4.93l-1.41 1.41" />
    </svg>
  ),
  logout: (
    <svg {...headerIconProps}>
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <path d="m16 17 5-5-5-5" />
      <path d="M21 12H9" />
    </svg>
  ),
};

export function MainLayout() {
  const { t } = useTranslation();
  const showNotification = useNotificationStore((state) => state.showNotification);
  const location = useLocation();

  const logout = useAuthStore((state) => state.logout);
  const connectionStatus = useAuthStore((state) => state.connectionStatus);
  const apiBase = useAuthStore((state) => state.apiBase);
  const supportsPlugin = useAuthStore((state) => state.supportsPlugin);
  const scope = useAuthStore((state) => state.scope);
  const readOnly = isReadOnlyScope(scope);

  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const clearCache = useConfigStore((state) => state.clearCache);
  const fetchOverview = useOverviewStore((state) => state.fetchOverview);
  const config = useConfigStore((state) => state.config);

  const theme = useThemeStore((state) => state.theme);
  const setTheme = useThemeStore((state) => state.setTheme);
  const resolvedTheme = useThemeStore((state) => state.resolvedTheme);
  const language = useLanguageStore((state) => state.language);
  const setLanguage = useLanguageStore((state) => state.setLanguage);

  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [authFilesCount, setAuthFilesCount] = useState<number | null>(null);
  const [railTooltip, setRailTooltip] = useState<{
    targetID: string;
    label: string;
    meta?: string;
    anchorTop: number;
    top: number;
  } | null>(null);
  const [languageMenuOpen, setLanguageMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [pluginData, setPluginData] = useState<{
    apiBase: string;
    resources: PluginResourceEntry[];
    logos: ReadonlyMap<string, string>;
  } | null>(null);
  const currentPluginData =
    connectionStatus === 'connected' && supportsPlugin && pluginData?.apiBase === apiBase
      ? pluginData
      : null;
  const pluginResources = currentPluginData?.resources ?? [];
  const pluginRequestRef = useRef(0);
  const [supportsAnalytics, setSupportsAnalytics] = useState(false);
  const [supportsBenchmarks, setSupportsBenchmarks] = useState(false);
  const [supportsTimeline, setSupportsTimeline] = useState(false);
  const [expandedPluginResourceIDs, setExpandedPluginResourceIDs] = useState<Set<string>>(
    () => new Set()
  );
  const contentRef = useRef<HTMLDivElement | null>(null);
  const authFilesCountRequestRef = useRef(0);
  const railTooltipRef = useRef<HTMLDivElement | null>(null);
  const focusedRailItemRef = useRef<HTMLElement | null>(null);
  const languageMenuRef = useRef<HTMLDivElement | null>(null);
  const themeMenuRef = useRef<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement | null>(null);
  const [headerActionSlot, setHeaderActionSlot] = useState<HTMLElement | null>(null);

  const fullBrandName = 'CLI Proxy API Management Center';
  const abbrBrandName = t('title.abbr');
  const arrivingFromLogin = useLoginTransitionStore((state) => state.phase === 'revealing');
  const isLogsPage = location.pathname.startsWith('/logs');
  const isPluginResourcePage = location.pathname.startsWith('/plugin-pages');
  // Pages that fill the whole content area with a canvas.
  const isCanvasPage =
    location.pathname === '/live-handle' ||
    location.pathname === '/models' ||
    location.pathname === '/analytics/timeline';
  const showSidebarLabels = !sidebarCollapsed || sidebarOpen;

  // Keep floating header height available to sticky mobile elements and overlays.
  useLayoutEffect(() => {
    let lastHeight = 0;
    let frameId = 0;
    const updateHeaderHeight = () => {
      const height = headerRef.current?.offsetHeight;
      if (height && height !== lastHeight) {
        lastHeight = height;
        document.documentElement.style.setProperty('--header-height', `${height}px`);
      }
    };
    const scheduleHeaderHeight = () => {
      if (frameId) return;
      frameId = window.requestAnimationFrame(() => {
        frameId = 0;
        updateHeaderHeight();
      });
    };

    updateHeaderHeight();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && headerRef.current
        ? new ResizeObserver(updateHeaderHeight)
        : null;
    if (resizeObserver && headerRef.current) {
      resizeObserver.observe(headerRef.current);
    }

    window.addEventListener('resize', scheduleHeaderHeight);

    return () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      window.removeEventListener('resize', scheduleHeaderHeight);
    };
  }, []);

  useLayoutEffect(() => {
    if (!railTooltip) return;

    const updateRailTooltipPosition = () => {
      const tooltip = railTooltipRef.current;
      if (!tooltip) return;

      const halfHeight = tooltip.offsetHeight / 2;
      const minTop = NAV_TOOLTIP_VIEWPORT_MARGIN + halfHeight;
      const maxTop = Math.max(
        minTop,
        window.innerHeight - NAV_TOOLTIP_VIEWPORT_MARGIN - halfHeight
      );
      const top = Math.min(maxTop, Math.max(minTop, railTooltip.anchorTop));

      setRailTooltip((current) => {
        if (!current || current.targetID !== railTooltip.targetID || current.top === top) {
          return current;
        }
        return { ...current, top };
      });
    };

    updateRailTooltipPosition();
    window.addEventListener('resize', updateRailTooltipPosition);
    return () => window.removeEventListener('resize', updateRailTooltipPosition);
  }, [railTooltip]);

  // Keep the content center available to bottom overlays that align with the main area.
  // Full-bleed canvas pages have no portaled floating action bars, so skipping root CSS variable
  // writes there avoids invalidating styles across the entire document during sidebar/viewport resize.
  useLayoutEffect(() => {
    if (isCanvasPage) {
      document.documentElement.style.removeProperty('--content-center-x');
      return;
    }

    let lastCenterX = Number.NaN;
    let frameId = 0;
    const updateContentCenter = () => {
      const el = contentRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      if (centerX === lastCenterX) return;
      lastCenterX = centerX;
      document.documentElement.style.setProperty('--content-center-x', `${centerX}px`);
    };
    const scheduleContentCenter = () => {
      if (frameId) return;
      frameId = window.requestAnimationFrame(() => {
        frameId = 0;
        updateContentCenter();
      });
    };

    updateContentCenter();

    const resizeObserver =
      typeof ResizeObserver !== 'undefined' && contentRef.current
        ? new ResizeObserver(scheduleContentCenter)
        : null;

    if (resizeObserver && contentRef.current) {
      resizeObserver.observe(contentRef.current);
    }

    window.addEventListener('resize', scheduleContentCenter);

    return () => {
      if (frameId) window.cancelAnimationFrame(frameId);
      if (resizeObserver) {
        resizeObserver.disconnect();
      }
      window.removeEventListener('resize', scheduleContentCenter);
      document.documentElement.style.removeProperty('--content-center-x');
    };
  }, [isCanvasPage]);

  const closeLanguageMenu = useCallback(() => setLanguageMenuOpen(false), []);
  const closeThemeMenu = useCallback(() => setThemeMenuOpen(false), []);
  useMenuDismiss(languageMenuOpen, languageMenuRef, closeLanguageMenu);
  useMenuDismiss(themeMenuOpen, themeMenuRef, closeThemeMenu);

  const toggleLanguageMenu = useCallback(() => {
    setLanguageMenuOpen((prev) => !prev);
    setThemeMenuOpen(false);
  }, []);

  const toggleThemeMenu = useCallback(() => {
    setThemeMenuOpen((prev) => !prev);
    setLanguageMenuOpen(false);
  }, []);

  const handleThemeSelect = useCallback(
    (nextTheme: Theme) => {
      setTheme(nextTheme);
      setThemeMenuOpen(false);
    },
    [setTheme]
  );

  const handleLanguageSelect = useCallback(
    (nextLanguage: string) => {
      if (!isSupportedLanguage(nextLanguage)) {
        return;
      }
      setLanguage(nextLanguage);
      setLanguageMenuOpen(false);
    },
    [setLanguage]
  );

  // Read-only sessions never request the full config, which carries secrets; they read the
  // secret-free overview instead.
  useEffect(() => {
    (readOnly ? fetchOverview() : fetchConfig()).catch(() => {
      // Ignore the initial failure; the login flow shows the user-facing prompt.
    });
  }, [fetchConfig, fetchOverview, readOnly]);

  const loadPluginResources = useCallback(async () => {
    const requestID = ++pluginRequestRef.current;
    // Read-only sessions never request the privileged plugin list.
    if (connectionStatus !== 'connected' || !supportsPlugin || readOnly) {
      setPluginData(null);
      return;
    }

    try {
      const plugins = await pluginsApi.list();
      if (requestID !== pluginRequestRef.current) return;
      setPluginData({
        apiBase,
        resources: collectPluginResourceEntries(plugins.plugins),
        logos: collectPluginProviderLogos(plugins.plugins, apiBase),
      });
    } catch {
      if (requestID === pluginRequestRef.current) setPluginData(null);
    }
  }, [apiBase, connectionStatus, supportsPlugin, readOnly]);

  const loadAuthFilesCount = useCallback(async () => {
    const requestID = ++authFilesCountRequestRef.current;
    if (connectionStatus !== 'connected' || readOnly) {
      setAuthFilesCount(null);
      return;
    }

    try {
      const response = await authFilesApi.list();
      if (requestID !== authFilesCountRequestRef.current) return;
      setAuthFilesCount(Array.isArray(response?.files) ? response.files.length : null);
    } catch {
      if (requestID !== authFilesCountRequestRef.current) return;
      setAuthFilesCount(null);
    }
  }, [connectionStatus, readOnly]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadPluginResources();
      void loadAuthFilesCount();
    }, 0);

    window.addEventListener(PLUGIN_RESOURCES_REFRESH_EVENT, loadPluginResources);
    window.addEventListener(AUTH_FILES_CHANGED_EVENT, loadAuthFilesCount);

    return () => {
      pluginRequestRef.current += 1;
      authFilesCountRequestRef.current += 1;
      window.clearTimeout(timer);
      window.removeEventListener(PLUGIN_RESOURCES_REFRESH_EVENT, loadPluginResources);
      window.removeEventListener(AUTH_FILES_CHANGED_EVENT, loadAuthFilesCount);
    };
  }, [apiBase, loadPluginResources, loadAuthFilesCount]);

  useEffect(() => {
    if (connectionStatus !== 'connected') {
      setSupportsAnalytics(false);
      setSupportsBenchmarks(false);
      setSupportsTimeline(false);
      return;
    }
    let active = true;
    capabilitiesApi
      .get()
      .then((capabilities) => {
        if (!active) return;
        setSupportsAnalytics(capabilities.analytics.supported);
        setSupportsBenchmarks(capabilities.analytics.benchmarks_v1 === true);
        setSupportsTimeline(capabilities.analytics.timeline_v1 === true);
      })
      .catch(() => {
        if (!active) return;
        setSupportsAnalytics(false);
        setSupportsBenchmarks(false);
        setSupportsTimeline(false);
      });
    return () => {
      active = false;
    };
  }, [apiBase, connectionStatus]);

  const pluginResourceGroups = pluginResources.reduce<
    Array<{ pluginID: string; pluginTitle: string; entries: PluginResourceEntry[] }>
  >((groups, resource) => {
    const group = groups.find((item) => item.pluginID === resource.pluginID);
    if (group) {
      group.entries.push(resource);
      return groups;
    }

    groups.push({
      pluginID: resource.pluginID,
      pluginTitle: resource.pluginTitle,
      entries: [resource],
    });
    return groups;
  }, []);

  const pluginPageNavItems: SidebarNavItem[] = supportsPlugin
    ? pluginResourceGroups.flatMap((group): SidebarNavItem[] => {
        if (group.entries.length === 1) {
          const resource = group.entries[0];
          const pluginLogo = resolvePluginAssetURL(resource.pluginLogo, apiBase);
          return [
            {
              path: resource.route,
              label: resource.label,
              meta: resource.description,
              icon: <PluginSidebarIcon src={pluginLogo} />,
            },
          ];
        }

        const pluginLogo = resolvePluginAssetURL(group.entries[0]?.pluginLogo ?? '', apiBase);
        return [
          {
            kind: 'drawer',
            id: `plugin-pages-${group.pluginID}`,
            label: group.pluginTitle,
            meta: t('plugin_resource.page_count', { count: group.entries.length }),
            icon: <PluginSidebarIcon src={pluginLogo} />,
            children: group.entries.map((resource) => ({
              path: resource.route,
              label: resource.label,
              meta: resource.description,
              icon: <span className="nav-sub-dot" aria-hidden="true" />,
            })),
          },
        ];
      })
    : [];

  const isApiKeyFunConfigured = hasApiKeyFunConfig(config);
  const quickStartNavItem: SidebarNavLinkItem = {
    path: '/quick-start',
    label: isApiKeyFunConfigured ? APIKEY_FUN_DISPLAY_NAME : undefined,
    labelKey: isApiKeyFunConfigured ? undefined : 'nav.quick_start',
    metaKey: 'nav_meta.quick_start',
    icon: sidebarIcons.quickStart,
  };

  const allNavGroups: SidebarNavGroup[] = [
    {
      id: 'operate',
      labelKey: 'nav_groups.operate',
      items: [
        {
          path: '/',
          labelKey: 'nav.dashboard',
          metaKey: 'nav_meta.dashboard',
          icon: sidebarIcons.dashboard,
        },
        ...(!isApiKeyFunConfigured ? [quickStartNavItem] : []),
      ],
    },
    ...(supportsAnalytics
      ? [
          {
            id: 'analytics',
            labelKey: 'nav_groups.analytics',
            labelDefault: 'Analytics',
            items: [
              {
                path: '/analytics/usage',
                labelKey: 'nav.analytics_usage',
                labelDefault: 'Usage',
                metaKey: 'nav_meta.analytics_usage',
                metaDefault: 'Usage metrics and activity',
                icon: sidebarIcons.analytics,
              },
              {
                path: '/analytics/model-leaderboard',
                labelKey: 'nav.analytics_leaderboard',
                labelDefault: 'Model Leaderboard',
                metaKey: 'nav_meta.analytics_leaderboard',
                metaDefault: 'Top models by usage and speed',
                icon: sidebarIcons.analyticsLeaderboard,
              },
              ...(supportsBenchmarks
                ? [
                    {
                      path: '/analytics/benchmarks',
                      labelKey: 'nav.analytics_benchmarks',
                      labelDefault: 'Benchmarks',
                      metaKey: 'nav_meta.analytics_benchmarks',
                      metaDefault: 'Scores of your models over time',
                      icon: sidebarIcons.analyticsBenchmarks,
                    },
                  ]
                : []),
              ...(supportsTimeline
                ? [
                    {
                      path: '/analytics/timeline',
                      labelKey: 'nav.analytics_timeline',
                      labelDefault: 'Timeline',
                      metaKey: 'nav_meta.analytics_timeline',
                      metaDefault: 'What happened, and when',
                      icon: sidebarIcons.analyticsTimeline,
                    },
                  ]
                : []),
              {
                path: '/analytics/management',
                labelKey: 'nav.analytics_management',
                labelDefault: 'Analytics Management',
                metaKey: 'nav_meta.analytics_management',
                metaDefault: 'Pricing, providers, and maintenance',
                icon: sidebarIcons.analyticsManagement,
              },
            ],
          },
        ]
      : []),
    {
      id: 'gateway',
      labelKey: 'nav_groups.gateway',
      items: [
        {
          path: '/ai-providers',
          labelKey: 'nav.ai_providers',
          metaKey: 'nav_meta.ai_providers',
          icon: sidebarIcons.aiProviders,
        },
        {
          path: '/auth-files',
          labelKey: 'nav.auth_files',
          metaKey: 'nav_meta.auth_files',
          badge: authFilesCount ?? undefined,
          badgeLabel:
            typeof authFilesCount === 'number'
              ? t('sidebar.auth_files_count', { count: authFilesCount })
              : undefined,
          icon: sidebarIcons.authFiles,
        },
        {
          path: '/oauth',
          labelKey: 'nav.oauth',
          metaKey: 'nav_meta.oauth',
          icon: sidebarIcons.oauth,
        },
        {
          // Read-only sessions can open only the dry run, so the entry lands there directly.
          path: readOnly ? '/routing/dry-run' : '/routing',
          labelKey: 'nav.routing',
          metaKey: 'nav_meta.routing',
          icon: sidebarIcons.routing,
        },
        {
          path: '/models',
          labelKey: 'nav.models',
          metaKey: 'nav_meta.models',
          icon: sidebarIcons.models,
        },
        ...(isApiKeyFunConfigured ? [quickStartNavItem] : []),
      ],
    },
    {
      id: 'observe',
      labelKey: 'nav_groups.observe',
      items: [
        {
          path: '/live-handle',
          labelKey: 'nav.live_handle',
          metaKey: 'nav_meta.live_handle',
          icon: sidebarIcons.liveHandle,
        },
        {
          path: '/quota',
          labelKey: 'nav.quota_management',
          metaKey: 'nav_meta.quota_management',
          icon: sidebarIcons.quota,
        },
        {
          path: '/logs',
          labelKey: 'nav.logs',
          metaKey: 'nav_meta.logs',
          icon: sidebarIcons.logs,
        },
      ],
    },
    {
      id: 'control',
      labelKey: 'nav_groups.control',
      items: [
        {
          path: '/config',
          labelKey: 'nav.config_management',
          metaKey: 'nav_meta.config_management',
          icon: sidebarIcons.config,
        },
        ...(supportsPlugin
          ? [
              {
                path: '/plugins',
                labelKey: 'nav.plugins',
                metaKey: 'nav_meta.plugins',
                icon: sidebarIcons.plugins,
              },
            ]
          : []),
        {
          path: '/system',
          labelKey: 'nav.system_info',
          metaKey: 'nav_meta.system_info',
          icon: sidebarIcons.system,
        },
        {
          path: '/management-keys',
          labelKey: 'nav.management_keys',
          metaKey: 'nav_meta.management_keys',
          icon: sidebarIcons.managementKeys,
        },
      ],
    },
    ...(pluginPageNavItems.length > 0
      ? [
          {
            id: 'plugin-pages',
            labelKey: 'nav_groups.plugin_pages',
            items: pluginPageNavItems,
          },
        ]
      : []),
  ];
  const navGroups = readOnly
    ? allNavGroups
        .map((group) => ({
          ...group,
          items: group.items.filter(
            (item) => item.kind !== 'drawer' && isPathAllowedForScope(item.path, scope)
          ),
        }))
        .filter((group) => group.items.length > 0)
    : allNavGroups;
  const navItems = navGroups.flatMap((group) => flattenNavItems(group.items));
  const navOrder = navItems.map((item) => item.path);
  const navOrderRef = useRef(navOrder);
  useLayoutEffect(() => {
    navOrderRef.current = navOrder;
  });
  const getRouteOrder = useCallback((pathname: string) => {
    const order = navOrderRef.current;
    const trimmedPath =
      pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname;
    const normalizedPath = trimmedPath === '/dashboard' ? '/' : trimmedPath;

    const authFilesIndex = order.indexOf('/auth-files');
    if (authFilesIndex !== -1) {
      if (normalizedPath === '/auth-files') return authFilesIndex;
      if (normalizedPath.startsWith('/auth-files/')) {
        if (normalizedPath.startsWith('/auth-files/oauth-excluded')) return authFilesIndex + 0.1;
        if (normalizedPath.startsWith('/auth-files/oauth-model-alias')) return authFilesIndex + 0.2;
        return authFilesIndex + 0.05;
      }
    }

    if (normalizedPath === '/analytics' || normalizedPath.startsWith('/analytics/')) {
      const analyticsPagePath = `/analytics/${analyticsPageFromPathname(normalizedPath)}`;
      const analyticsPageIndex = order.indexOf(analyticsPagePath);
      if (analyticsPageIndex !== -1) return analyticsPageIndex;
    }

    const exactIndex = order.indexOf(normalizedPath);
    if (exactIndex !== -1) return exactIndex;
    const nestedIndex = order.findIndex(
      (path) => path !== '/' && normalizedPath.startsWith(`${path}/`)
    );
    return nestedIndex === -1 ? null : nestedIndex;
  }, []);

  const handleRefreshAll = async () => {
    clearCache();
    const results = await Promise.allSettled([
      readOnly ? fetchOverview(true) : fetchConfig(true),
      loadPluginResources(),
      loadAuthFilesCount(),
      triggerHeaderRefresh(),
    ]);
    const rejected = results.find((result) => result.status === 'rejected');
    if (rejected && rejected.status === 'rejected') {
      const reason = rejected.reason;
      const message =
        typeof reason === 'string' ? reason : reason instanceof Error ? reason.message : '';
      showNotification(
        `${t('notification.refresh_failed')}${message ? `: ${message}` : ''}`,
        'error'
      );
      return;
    }
    showNotification(t('notification.data_refreshed'), 'success');
  };

  const togglePluginResourceDrawer = useCallback((drawerID: string) => {
    setExpandedPluginResourceIDs((current) => {
      const next = new Set(current);
      if (next.has(drawerID)) {
        next.delete(drawerID);
      } else {
        next.add(drawerID);
      }
      return next;
    });
  }, []);

  const showRailTooltip = useCallback(
    (event: SyntheticEvent<HTMLElement>, targetID: string, label: string, meta?: string) => {
      const rect = event.currentTarget.getBoundingClientRect();
      const anchorTop = rect.top + rect.height / 2;
      setRailTooltip({ targetID, label, meta, anchorTop, top: anchorTop });
    },
    []
  );
  const hideRailTooltip = useCallback(() => setRailTooltip(null), []);
  const handleRailTooltipMouseEnter = useCallback(
    (event: ReactMouseEvent<HTMLElement>, targetID: string, label: string, meta?: string) => {
      const focusedItem = focusedRailItemRef.current;
      if (focusedItem && focusedItem !== event.currentTarget) return;
      showRailTooltip(event, targetID, label, meta);
    },
    [showRailTooltip]
  );
  const handleRailTooltipMouseLeave = useCallback(() => {
    if (!focusedRailItemRef.current) hideRailTooltip();
  }, [hideRailTooltip]);
  const handleRailTooltipFocus = useCallback(
    (event: SyntheticEvent<HTMLElement>, targetID: string, label: string, meta?: string) => {
      focusedRailItemRef.current = event.currentTarget;
      showRailTooltip(event, targetID, label, meta);
    },
    [showRailTooltip]
  );
  const handleRailTooltipBlur = useCallback(
    (event: SyntheticEvent<HTMLElement>, targetID: string, label: string, meta?: string) => {
      if (focusedRailItemRef.current === event.currentTarget) {
        focusedRailItemRef.current = null;
      }
      if (event.currentTarget.matches(':hover')) {
        showRailTooltip(event, targetID, label, meta);
      } else {
        hideRailTooltip();
      }
    },
    [hideRailTooltip, showRailTooltip]
  );

  const isMac = useMemo(() => {
    if (typeof navigator === 'undefined') return false;
    const platform =
      (navigator as unknown as { userAgentData?: { platform?: string } }).userAgentData?.platform ||
      navigator.platform ||
      navigator.userAgent ||
      '';
    return /(Mac|iPhone|iPod|iPad)/i.test(platform);
  }, []);

  const shortcutText = getSidebarShortcutLabel(isMac);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (isSidebarToggleShortcut(event)) {
        event.preventDefault();
        hideRailTooltip();
        setSidebarCollapsed((prev) => !prev);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [hideRailTooltip]);

  const renderNavBadge = (badge?: number, badgeLabel?: string) =>
    typeof badge === 'number' ? (
      <>
        {badge > 0 ? (
          <span className="nav-badge" aria-hidden="true">
            {badge}
          </span>
        ) : null}
        {badgeLabel ? <span className="nav-badge-sr-only">{badgeLabel}</span> : null}
      </>
    ) : null;

  const renderNavLink = (item: SidebarNavLinkItem, className = 'nav-item') => {
    const itemLabel =
      item.label ?? (item.labelKey ? t(item.labelKey, { defaultValue: item.labelDefault }) : '');
    const itemMeta =
      item.meta ?? (item.metaKey ? t(item.metaKey, { defaultValue: item.metaDefault }) : '');
    const accessibleLabel = item.badgeLabel ? `${itemLabel}, ${item.badgeLabel}` : itemLabel;
    const analyticsPagePath = item.path.startsWith('/analytics/')
      ? item.path.slice('/analytics/'.length)
      : null;
    const isAnalyticsPageActive =
      analyticsPagePath !== null &&
      isAnalyticsPathname(location.pathname) &&
      analyticsPageFromPathname(location.pathname) === analyticsPagePath;
    const isRoutingGroupActive =
      item.path === '/routing' &&
      (location.pathname === '/routing' || location.pathname.startsWith('/routing/'));

    return (
      <NavLink
        key={item.path}
        to={item.path}
        className={({ isActive }) =>
          `${className} ${isActive || isAnalyticsPageActive || isRoutingGroupActive ? 'active' : ''}`
        }
        onClick={() => {
          focusedRailItemRef.current = null;
          setSidebarOpen(false);
          hideRailTooltip();
        }}
        aria-label={showSidebarLabels ? undefined : accessibleLabel}
        aria-describedby={
          !showSidebarLabels && itemMeta && railTooltip?.targetID === item.path
            ? NAV_TOOLTIP_ID
            : undefined
        }
        onMouseEnter={
          showSidebarLabels
            ? undefined
            : (event) => handleRailTooltipMouseEnter(event, item.path, itemLabel, itemMeta)
        }
        onMouseLeave={showSidebarLabels ? undefined : handleRailTooltipMouseLeave}
        onFocus={
          showSidebarLabels
            ? undefined
            : (event) => handleRailTooltipFocus(event, item.path, itemLabel, itemMeta)
        }
        onBlur={
          showSidebarLabels
            ? undefined
            : (event) => handleRailTooltipBlur(event, item.path, itemLabel, itemMeta)
        }
      >
        <span className="nav-icon">{item.icon}</span>
        {showSidebarLabels ? (
          <>
            <span className="nav-text">
              <span className="nav-label">{itemLabel}</span>
            </span>
            {renderNavBadge(item.badge, item.badgeLabel)}
          </>
        ) : (
          renderNavBadge(item.badge)
        )}
      </NavLink>
    );
  };

  const renderNavItem = (item: SidebarNavItem) => {
    if (item.kind !== 'drawer') {
      return renderNavLink(item);
    }

    const isActive = item.children.some((child) => child.path === location.pathname);
    const isOpen = isActive || expandedPluginResourceIDs.has(item.id);

    return (
      <div className={`nav-drawer ${isOpen ? 'open' : ''}`} key={item.id}>
        <button
          type="button"
          className={`nav-item nav-drawer-toggle ${isActive ? 'active' : ''} ${
            isOpen ? 'open' : ''
          }`}
          onClick={() => togglePluginResourceDrawer(item.id)}
          aria-label={showSidebarLabels ? undefined : item.label}
          aria-describedby={
            !showSidebarLabels && item.meta && railTooltip?.targetID === item.id
              ? NAV_TOOLTIP_ID
              : undefined
          }
          aria-expanded={isOpen}
          onMouseEnter={
            showSidebarLabels
              ? undefined
              : (event) => handleRailTooltipMouseEnter(event, item.id, item.label, item.meta)
          }
          onMouseLeave={showSidebarLabels ? undefined : handleRailTooltipMouseLeave}
          onFocus={
            showSidebarLabels
              ? undefined
              : (event) => handleRailTooltipFocus(event, item.id, item.label, item.meta)
          }
          onBlur={
            showSidebarLabels
              ? undefined
              : (event) => handleRailTooltipBlur(event, item.id, item.label, item.meta)
          }
        >
          <span className="nav-icon">{item.icon}</span>
          {showSidebarLabels && (
            <>
              <span className="nav-text">
                <span className="nav-label">{item.label}</span>
              </span>
              <span className="nav-drawer-caret" aria-hidden="true">
                <IconChevronDown size={14} />
              </span>
            </>
          )}
        </button>
        {isOpen ? (
          <div className="nav-sub-list">
            {item.children.map((child) => renderNavLink(child, 'nav-item nav-sub-item'))}
          </div>
        ) : null}
      </div>
    );
  };

  const mobileSidebarToggleLabel = sidebarOpen
    ? t('sidebar.toggle_collapse', { defaultValue: 'Close navigation' })
    : t('sidebar.toggle_expand', { defaultValue: 'Open navigation' });

  const sidebarToggleLabel = sidebarCollapsed ? t('sidebar.expand') : t('sidebar.collapse');

  return (
    <HeaderActionSlotContext.Provider value={headerActionSlot}>
      <div
        className={`app-shell ${sidebarCollapsed ? 'sidebar-is-collapsed' : ''} ${
          isPluginResourcePage ? 'plugin-resource-shell' : ''
        } ${isCanvasPage ? 'canvas-shell' : ''} ${arrivingFromLogin ? 'app-shell--arriving' : ''}`}
      >
        <div className="top-gradient-blur" aria-hidden="true" />

        <header className="main-header" ref={headerRef}>
          <button
            type="button"
            className="sidebar-toggle-floating"
            onClick={() => {
              hideRailTooltip();
              setSidebarCollapsed((prev) => !prev);
            }}
            onMouseEnter={(event) =>
              handleRailTooltipMouseEnter(event, 'sidebar-toggle', sidebarToggleLabel, shortcutText)
            }
            onMouseLeave={handleRailTooltipMouseLeave}
            onFocus={(event) =>
              handleRailTooltipFocus(event, 'sidebar-toggle', sidebarToggleLabel, shortcutText)
            }
            onBlur={(event) =>
              handleRailTooltipBlur(event, 'sidebar-toggle', sidebarToggleLabel, shortcutText)
            }
            aria-label={`${sidebarToggleLabel} (${shortcutText})`}
            aria-describedby={
              railTooltip?.targetID === 'sidebar-toggle' ? NAV_TOOLTIP_ID : undefined
            }
          >
            {sidebarCollapsed ? headerIcons.chevronRight : headerIcons.chevronLeft}
          </button>

          <div className="mobile-sidebar-actions">
            <Button
              className="mobile-menu-btn"
              variant="ghost"
              size="sm"
              onClick={() => setSidebarOpen((prev) => !prev)}
              title={mobileSidebarToggleLabel}
              aria-label={mobileSidebarToggleLabel}
            >
              {sidebarOpen ? headerIcons.close : headerIcons.menu}
            </Button>
          </div>

          <div className="header-actions floating-actions">
            <div className="header-action-slot" ref={setHeaderActionSlot} />
            {readOnly && (
              <span
                className="session-scope-badge"
                role="status"
                title={t('session_scope.read_only_hint')}
              >
                <IconEye size={14} aria-hidden="true" />
                <span>{t('session_scope.read_only')}</span>
              </span>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={handleRefreshAll}
              title={t('header.refresh_all')}
            >
              {headerIcons.refresh}
            </Button>
            <div
              className={`language-menu ${languageMenuOpen ? 'open' : ''}`}
              ref={languageMenuRef}
            >
              <Button
                variant="ghost"
                size="sm"
                onClick={toggleLanguageMenu}
                title={t('language.switch')}
                aria-label={t('language.switch')}
                aria-haspopup="menu"
                aria-expanded={languageMenuOpen}
              >
                {headerIcons.language}
              </Button>
              {languageMenuOpen && (
                <div
                  className="notification entering language-menu-popover"
                  role="menu"
                  aria-label={t('language.switch')}
                >
                  {LANGUAGE_ORDER.map((lang) => (
                    <button
                      key={lang}
                      type="button"
                      className={`language-menu-option ${language === lang ? 'active' : ''}`}
                      onClick={() => handleLanguageSelect(lang)}
                      role="menuitemradio"
                      aria-checked={language === lang}
                    >
                      <span>{t(LANGUAGE_LABEL_KEYS[lang])}</span>
                      {language === lang ? <span className="language-menu-check">✓</span> : null}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div className={`theme-menu ${themeMenuOpen ? 'open' : ''}`} ref={themeMenuRef}>
              <Button
                variant="ghost"
                size="sm"
                onClick={toggleThemeMenu}
                title={t('theme.switch')}
                aria-label={t('theme.switch')}
                aria-haspopup="menu"
                aria-expanded={themeMenuOpen}
              >
                {theme === 'auto'
                  ? headerIcons.autoTheme
                  : resolvedTheme === 'dark'
                    ? headerIcons.moon
                    : theme === 'white'
                      ? headerIcons.whiteTheme
                      : headerIcons.sun}
              </Button>
              {themeMenuOpen && (
                <div
                  className="notification entering theme-menu-popover"
                  role="menu"
                  aria-label={t('theme.switch')}
                >
                  <ThemePicker theme={theme} onSelect={handleThemeSelect} />
                </div>
              )}
            </div>
            <Button variant="ghost" size="sm" onClick={logout} title={t('header.logout')}>
              {headerIcons.logout}
            </Button>
          </div>
        </header>

        <div className="main-body">
          <button
            type="button"
            className={`sidebar-backdrop ${sidebarOpen ? 'visible' : ''}`}
            onClick={() => setSidebarOpen(false)}
            aria-label={t('common.close')}
            aria-hidden={!sidebarOpen}
            tabIndex={sidebarOpen ? 0 : -1}
          />

          <aside
            className={`sidebar ${sidebarOpen ? 'open' : ''} ${sidebarCollapsed ? 'collapsed' : ''}`}
          >
            <div className="sidebar-header">
              <div className="sidebar-brand" title={fullBrandName}>
                <img src={INLINE_LOGO_JPEG} alt="CPAMC logo" className="sidebar-brand-logo" />
                {showSidebarLabels && (
                  <span className="sidebar-brand-text">
                    <span className="sidebar-brand-title">{abbrBrandName}</span>
                  </span>
                )}
              </div>
            </div>

            <div className="nav-section">
              {navGroups.map((group, idx) => (
                <div className="nav-group" key={group.id}>
                  {showSidebarLabels ? (
                    <div className="nav-group-label">
                      {t(group.labelKey, { defaultValue: group.labelDefault })}
                    </div>
                  ) : (
                    idx > 0 && <div className="nav-group-divider" aria-hidden="true" />
                  )}
                  {group.items.map((item) => renderNavItem(item))}
                </div>
              ))}
            </div>
          </aside>

          {railTooltip && (
            <div
              ref={railTooltipRef}
              id={NAV_TOOLTIP_ID}
              className="nav-tooltip"
              role="tooltip"
              style={{ top: railTooltip.top }}
            >
              <span className="nav-tooltip-label" aria-hidden="true">
                {railTooltip.label}
              </span>
              {railTooltip.meta ? (
                <span className="nav-tooltip-meta">{railTooltip.meta}</span>
              ) : null}
            </div>
          )}

          <div
            className={`content${isLogsPage ? ' content-logs' : ''}${
              isPluginResourcePage ? ' content-plugin-resource' : ''
            }${isCanvasPage ? ' content-canvas' : ''}`}
            ref={contentRef}
          >
            <main
              className={`main-content${isLogsPage ? ' main-content-logs' : ''}${
                isPluginResourcePage ? ' main-content-plugin-resource' : ''
              }${isCanvasPage ? ' main-content-canvas' : ''}`}
            >
              <AnalyticsFilterProvider>
                <AnalyticsShell pathname={location.pathname}>
                  <PluginProviderLogos.Provider
                    value={currentPluginData?.logos ?? EMPTY_PROVIDER_LOGOS}
                  >
                    <PageTransition
                      render={(routeLocation) => <MainRoutes location={routeLocation} />}
                      getRouteOrder={getRouteOrder}
                      getTransitionVariant={pageTransitionVariant}
                      scrollContainerRef={contentRef}
                    />
                  </PluginProviderLogos.Provider>
                </AnalyticsShell>
              </AnalyticsFilterProvider>
            </main>
          </div>
        </div>
        <BackToTopButton scrollContainerRef={contentRef} />
      </div>
    </HeaderActionSlotContext.Provider>
  );
}
