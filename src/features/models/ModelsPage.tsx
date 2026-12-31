import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import {
  IconChevronDown,
  IconChevronRight,
  IconDownload,
  IconEllipsisVertical,
  IconGrid3x3,
  IconList,
  IconMaximize2,
  IconMinimize2,
  IconMinus,
  IconPlus,
  IconSearch,
  IconSettings,
  IconSlidersHorizontal,
  IconX,
} from '@/components/ui/icons';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import {
  modelsApi,
  type InventoryChannelDefaults,
  type InventorySystemPrompt,
  type ModelOverride,
  type ModelsInventory,
} from '@/services/api/models';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import {
  buildCanvasEdges,
  catalogStatusVisualKind,
  credentialRowKey,
  credentialRowVisualKind,
  exclusionPolicyLabel,
  filterCatalogModels,
  filterCredentials,
  groupCredentialsByChannel,
  normalizeModelsInventory,
  promptMatchesModel,
  promptRuleKey,
  type CanvasEdge,
  type ModelsFilter,
} from './modelsWorkbenchModel';
import { ModelInspectorSheet, type InspectorTab } from './ModelInspectorSheet';
import { CatalogSourcesModal, ChannelDefaultsModal } from './ModelsModals';
import { ModelStatusIcon } from './ModelStatusIcon';
import styles from './ModelsPage.module.scss';

const FILTERS: Array<[ModelsFilter, string, string]> = [
  ['all', 'models.filter_all', 'All'],
  ['advertised', 'models.filter_advertised', 'Advertised'],
  ['disabled', 'models.filter_disabled', 'Has Disabled'],
  ['multi_provider', 'models.filter_multi_provider', 'Multi-Provider'],
  ['edited', 'models.filter_edited', 'Edited'],
  ['oauth', 'models.filter_oauth', 'OAuth'],
  ['apikey', 'models.filter_apikey', 'API Keys'],
];

type HoverTarget =
  | { kind: 'model'; id: string }
  | { kind: 'credential'; id: string }
  | { kind: 'row'; key: string; publicId: string; credentialId: string }
  | { kind: 'prompt'; index: number; key: string }
  | null;

interface MeasuredConnector {
  edge: CanvasEdge;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function edgeStrokeColor(edge: CanvasEdge): string {
  if (!edge.active || edge.inactiveReason) return 'var(--viz-failure)';
  if (edge.routeKind !== 'direct') return 'var(--viz-neutral)';
  if (edge.isMultiProvider) return 'var(--viz-caution)';
  return 'var(--viz-success)';
}

function bezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function ModelsPage() {
  const { t } = useTranslation();
  const readOnly = useAuthStore((state) => state.scope === 'read-only');
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const notify = useNotificationStore((state) => state.showNotification);

  const [inventory, setInventory] = useState<ModelsInventory>(() => normalizeModelsInventory(null));
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<ModelsFilter>('all');
  const [view, setView] = useState<'canvas' | 'list'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'list' : 'canvas'
  );
  const [selectedModelId, setSelectedModelId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('routes');
  const [openNewPrompt, setOpenNewPrompt] = useState(false);
  const [hovered, setHovered] = useState<HoverTarget>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [channelOpen, setChannelOpen] = useState<string | null>(null);
  const [openMenu, setOpenMenu] = useState<'filters' | 'actions' | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [fullscreen, setFullscreen] = useState(false);
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 1 });
  const [connectors, setConnectors] = useState<MeasuredConnector[]>([]);
  const [worldSize, setWorldSize] = useState({ width: 1200, height: 800 });

  const stageRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const searchDockRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef<Map<string, HTMLElement>>(new Map());
  const channelRefs = useRef<Map<string, HTMLElement>>(new Map());
  const catalogRefs = useRef<Map<string, HTMLElement>>(new Map());
  const dragRef = useRef<{ x: number; y: number; cameraX: number; cameraY: number } | null>(null);
  const cameraRef = useRef(camera);
  const loadGenRef = useRef(0);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    cameraRef.current = camera;
  }, [camera]);

  const load = useCallback(async () => {
    const gen = ++loadGenRef.current;
    const isCurrent = () => mountedRef.current && loadGenRef.current === gen;
    setLoading(true);
    try {
      const data = await modelsApi.getInventory(isCurrent);
      if (!isCurrent()) return;
      setInventory(normalizeModelsInventory(data));
    } catch (error) {
      if (!isCurrent()) return;
      if (error instanceof DOMException && error.name === 'AbortError') return;
      notify(error instanceof Error ? error.message : 'Unable to load model inventory', 'error');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  useHeaderRefresh(load);

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: MouseEvent) => {
      if (
        searchDockRef.current &&
        event.target instanceof Node &&
        !searchDockRef.current.contains(event.target)
      ) {
        setOpenMenu(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenu(null);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu]);

  useEffect(() => {
    const syncFullscreen = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', syncFullscreen);
    return () => document.removeEventListener('fullscreenchange', syncFullscreen);
  }, []);

  // Non-passive wheel listener on the canvas stage for smooth zoom toward cursor.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || view !== 'canvas') return;
    const handleWheel = (event: WheelEvent) => {
      if (event.target instanceof Element && event.target.closest('input, textarea, select')) {
        return;
      }
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      const pointerX = event.clientX - rect.left;
      const pointerY = event.clientY - rect.top;
      const current = cameraRef.current;
      const factor = event.deltaY < 0 ? 1.1 : 0.9;
      const nextZoom = Math.min(2, Math.max(0.35, Number((current.zoom * factor).toFixed(3))));
      if (nextZoom === current.zoom) return;
      const worldX = (pointerX - current.x) / current.zoom;
      const worldY = (pointerY - current.y) / current.zoom;
      setCamera({
        zoom: nextZoom,
        x: Math.round(pointerX - worldX * nextZoom),
        y: Math.round(pointerY - worldY * nextZoom),
      });
    };
    stage.addEventListener('wheel', handleWheel, { passive: false });
    return () => stage.removeEventListener('wheel', handleWheel);
  }, [view]);

  const catalogModels = useMemo(
    () => filterCatalogModels(inventory, search, filter),
    [inventory, search, filter]
  );
  const visibleCatalogIds = useMemo(
    () => new Set(catalogModels.map((model) => model.id)),
    [catalogModels]
  );
  const credentials = useMemo(
    () => filterCredentials(inventory.credentials, search, filter, visibleCatalogIds),
    [inventory.credentials, search, filter, visibleCatalogIds]
  );
  const groups = useMemo(() => groupCredentialsByChannel(credentials), [credentials]);
  const edges = useMemo(
    () => buildCanvasEdges(credentials, catalogModels),
    [credentials, catalogModels]
  );

  const selectedModel = useMemo(
    () =>
      selectedModelId
        ? inventory.catalog_models.find((item) => item.id === selectedModelId) ?? null
        : null,
    [inventory.catalog_models, selectedModelId]
  );

  // Measure real DOM anchor coordinates in world-space for crisp Bezier connectors.
  const measureConnectors = useCallback(() => {
    const world = worldRef.current;
    if (!world || view !== 'canvas') {
      setConnectors([]);
      return;
    }
    const worldRect = world.getBoundingClientRect();
    const scale = cameraRef.current.zoom || 1;
    setWorldSize({
      width: Math.max(world.scrollWidth, Math.round(worldRect.width / scale)),
      height: Math.max(world.scrollHeight, Math.round(worldRect.height / scale)),
    });

    const measured: MeasuredConnector[] = [];
    for (const edge of edges) {
      const targetEl = catalogRefs.current.get(edge.targetKey);
      if (!targetEl) continue;
      const sourceEl =
        rowRefs.current.get(edge.sourceKey) ?? channelRefs.current.get(edge.channel);
      if (!sourceEl) continue;
      const srcRect = sourceEl.getBoundingClientRect();
      const dstRect = targetEl.getBoundingClientRect();
      measured.push({
        edge,
        x1: (srcRect.right - worldRect.left) / scale,
        y1: (srcRect.top + srcRect.height / 2 - worldRect.top) / scale,
        x2: (dstRect.left - worldRect.left) / scale,
        y2: (dstRect.top + dstRect.height / 2 - worldRect.top) / scale,
      });
    }
    setConnectors(measured);
  }, [edges, view]);

  useLayoutEffect(() => {
    measureConnectors();
  }, [measureConnectors, collapsed, loading, credentials.length, catalogModels.length]);

  useEffect(() => {
    const world = worldRef.current;
    if (!world || typeof ResizeObserver === 'undefined' || view !== 'canvas') return;
    const observer = new ResizeObserver(() => measureConnectors());
    observer.observe(world);
    window.addEventListener('resize', measureConnectors);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', measureConnectors);
    };
  }, [measureConnectors, view]);

  // Compute active highlight set for hover or selection route tracing.
  const activeFocus = useMemo(() => {
    const focus: HoverTarget =
      hovered ?? (selectedModelId ? { kind: 'model', id: selectedModelId } : null);
    if (!focus) return null;

    const highlightedModels = new Set<string>();
    const highlightedRows = new Set<string>();
    const highlightedCreds = new Set<string>();
    const highlightedEdges = new Set<string>();

    if (focus.kind === 'prompt') {
      const rule =
        inventory.system_prompts[focus.index] ??
        inventory.system_prompts.find((item) => promptRuleKey(item) === focus.key);
      if (rule) {
        for (const model of catalogModels) {
          if (promptMatchesModel(rule, model)) {
            highlightedModels.add(model.id);
          }
        }
      }
      for (const edge of edges) {
        if (highlightedModels.has(edge.publicId)) {
          highlightedEdges.add(edge.id);
          highlightedRows.add(edge.sourceKey);
          highlightedCreds.add(edge.credentialId);
        }
      }
    } else {
      for (const edge of edges) {
        const match =
          (focus.kind === 'model' && edge.publicId === focus.id) ||
          (focus.kind === 'credential' && edge.credentialId === focus.id) ||
          (focus.kind === 'row' && edge.sourceKey === focus.key);
        if (match) {
          highlightedEdges.add(edge.id);
          highlightedModels.add(edge.publicId);
          highlightedRows.add(edge.sourceKey);
          highlightedCreds.add(edge.credentialId);
        }
      }
      if (focus.kind === 'model') highlightedModels.add(focus.id);
      if (focus.kind === 'credential') highlightedCreds.add(focus.id);
      if (focus.kind === 'row') {
        highlightedRows.add(focus.key);
        highlightedModels.add(focus.publicId);
        highlightedCreds.add(focus.credentialId);
      }
    }

    return { highlightedModels, highlightedRows, highlightedCreds, highlightedEdges };
  }, [hovered, selectedModelId, inventory.system_prompts, catalogModels, edges]);

  const openInspector = (modelId: string, tab: InspectorTab = 'routes', createPrompt = false) => {
    setSelectedModelId(modelId);
    setInspectorTab(tab);
    setOpenNewPrompt(createPrompt);
  };

  const saveAndReload = useCallback(
    async (operation: () => Promise<void>) => {
      if (readOnly) return;
      try {
        await operation();
        await fetchConfig(true);
        await load();
        notify('Models configuration saved', 'success');
      } catch (error) {
        notify(
          error instanceof Error ? error.message : 'Unable to save models configuration',
          'error'
        );
      }
    },
    [fetchConfig, load, notify, readOnly]
  );

  const refreshCatalog = async () => {
    if (readOnly) return;
    setUpdating(true);
    try {
      const result = await modelsApi.refreshCatalog(() => mountedRef.current);
      if (!mountedRef.current) return;
      notify(`Catalog updated (${result.changedProviders.length} providers changed)`, 'success');
      await load();
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof DOMException && error.name === 'AbortError') return;
      notify(error instanceof Error ? error.message : 'Catalog update failed', 'error');
    } finally {
      if (mountedRef.current) setUpdating(false);
    }
  };

  const saveSources = async (values: Record<string, string>, syncAfter: boolean) => {
    setSourcesOpen(false);
    await saveAndReload(async () => {
      await modelsApi.saveCatalogSources({
        catalog: values.catalog ?? '',
        'codex-catalog': values['codex-catalog'] ?? '',
        'codex-prompt': values['codex-prompt'] ?? '',
        'devin-catalog': values['devin-catalog'] ?? '',
      });
      if (syncAfter) {
        await modelsApi.refreshCatalog(() => mountedRef.current);
      }
    });
  };

  const saveChannel = async (channel: string, defaults: InventoryChannelDefaults) => {
    setChannelOpen(null);
    await saveAndReload(() => modelsApi.saveChannelDefaults(channel, defaults));
  };

  const saveOverride = async (modelId: string, override: ModelOverride | null) => {
    await saveAndReload(async () => {
      const all: Record<string, ModelOverride> = {};
      for (const item of inventory.catalog_models) {
        if (item.id !== modelId && item.override) {
          all[item.id] = item.override;
        }
      }
      if (override && Object.keys(override).length > 0) {
        all[modelId] = override;
      }
      await modelsApi.saveOverrides(all);
    });
  };

  const savePrompts = async (rules: InventorySystemPrompt[]) =>
    saveAndReload(() => modelsApi.saveSystemPrompts(rules));

  const zoomStep = (delta: number) => {
    const stage = stageRef.current;
    const current = cameraRef.current;
    const nextZoom = Math.min(2, Math.max(0.35, Number((current.zoom + delta).toFixed(2))));
    if (!stage || nextZoom === current.zoom) {
      setCamera((c) => ({ ...c, zoom: nextZoom }));
      return;
    }
    const cx = stage.clientWidth / 2;
    const cy = stage.clientHeight / 2;
    const worldX = (cx - current.x) / current.zoom;
    const worldY = (cy - current.y) / current.zoom;
    setCamera({
      zoom: nextZoom,
      x: Math.round(cx - worldX * nextZoom),
      y: Math.round(cy - worldY * nextZoom),
    });
  };

  const fitView = () => {
    const stage = stageRef.current;
    const world = worldRef.current;
    if (!stage || !world) {
      setCamera({ x: 0, y: 0, zoom: 0.85 });
      return;
    }
    const availableW = Math.max(320, stage.clientWidth - 32);
    const availableH = Math.max(320, stage.clientHeight - 120);
    const w = Math.max(1180, world.scrollWidth);
    const h = Math.max(480, world.scrollHeight);
    const fitZoom = Math.min(1, Math.max(0.35, Math.min(availableW / w, availableH / h)));
    const nextZoom = Number(fitZoom.toFixed(2));
    const offsetX = Math.max(0, Math.round((stage.clientWidth - w * nextZoom) / 2));
    setCamera({ x: offsetX, y: 0, zoom: nextZoom });
  };

  const onPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (view !== 'canvas') return;
    if (
      event.target instanceof Element &&
      event.target.closest('button, input, textarea, select, article, a')
    ) {
      return;
    }
    dragRef.current = { x: event.clientX, y: event.clientY, cameraX: camera.x, cameraY: camera.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const onPointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setCamera((current) => ({
      ...current,
      x: drag.cameraX + event.clientX - drag.x,
      y: drag.cameraY + event.clientY - drag.y,
    }));
  };

  const onPointerUp = () => {
    dragRef.current = null;
  };

  const toggleFullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void stageRef.current?.requestFullscreen?.();
  };

  const toggleGroup = (channel: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(channel)) next.delete(channel);
      else next.add(channel);
      return next;
    });

  const advertisedCount = useMemo(
    () => inventory.catalog_models.filter((m) => m.backing_count > 0).length,
    [inventory.catalog_models]
  );

  const hasActiveFilter = filter !== 'all';

  return (
    <div
      className={`${styles.page} ${view === 'list' ? styles.pageList : ''}`}
      aria-label={t('models.title', { defaultValue: 'Models management' })}
    >
      <div
        ref={searchDockRef}
        className={styles.searchDock}
        role="search"
        aria-label={t('models.search', { defaultValue: 'Search models' })}
      >
        <div className={styles.searchBar}>
          <IconSearch size={16} />
          <input
            ref={searchInputRef}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('models.search', {
              defaultValue: 'Search models, credentials, aliases, providers',
            })}
            aria-label={t('models.search', { defaultValue: 'Search models' })}
          />
          {search && (
            <button
              type="button"
              className={styles.dockControl}
              aria-label={t('models.clear_search', { defaultValue: 'Clear search' })}
              title={t('models.clear_search', { defaultValue: 'Clear search' })}
              onClick={() => {
                setSearch('');
                searchInputRef.current?.focus();
              }}
            >
              <IconX size={15} />
            </button>
          )}
          <button
            type="button"
            className={styles.dockControl}
            aria-expanded={openMenu === 'filters'}
            aria-haspopup="true"
            aria-label={t('models.filters', { defaultValue: 'Filters & view' })}
            title={t('models.filters', { defaultValue: 'Filters & view' })}
            onClick={() => setOpenMenu((current) => (current === 'filters' ? null : 'filters'))}
          >
            <span className={styles.toolIcon} data-active={hasActiveFilter || undefined}>
              <IconSlidersHorizontal size={16} />
            </span>
          </button>
          <button
            type="button"
            className={styles.dockControl}
            aria-expanded={openMenu === 'actions'}
            aria-haspopup="menu"
            aria-label={t('models.more_actions', { defaultValue: 'Catalog actions' })}
            title={t('models.more_actions', { defaultValue: 'Catalog actions' })}
            onClick={() => setOpenMenu((current) => (current === 'actions' ? null : 'actions'))}
          >
            <IconEllipsisVertical size={16} />
          </button>
        </div>

        {openMenu === 'filters' && (
          <div className={styles.dockPanel}>
            <div className={styles.dockSection}>
              <div className={styles.dockSectionHead}>
                <span className={styles.dockSectionTitle}>
                  {t('models.view_mode', { defaultValue: 'View mode' })}
                </span>
              </div>
              <div className={styles.viewToggle} role="group" aria-label="View mode">
                <button
                  className={styles.chip}
                  type="button"
                  aria-pressed={view === 'canvas'}
                  onClick={() => {
                    setView('canvas');
                    setOpenMenu(null);
                  }}
                >
                  <IconGrid3x3 size={14} /> {t('models.view_canvas', { defaultValue: 'Canvas' })}
                </button>
                <button
                  className={styles.chip}
                  type="button"
                  aria-pressed={view === 'list'}
                  onClick={() => {
                    setView('list');
                    setOpenMenu(null);
                  }}
                >
                  <IconList size={14} /> {t('models.view_list', { defaultValue: 'List' })}
                </button>
              </div>
            </div>

            <div className={styles.dockSection}>
              <div className={styles.dockSectionHead}>
                <span className={styles.dockSectionTitle}>
                  {t('models.filter_label', { defaultValue: 'Filter models' })}
                </span>
                {hasActiveFilter && (
                  <button
                    type="button"
                    className={styles.resetLink}
                    onClick={() => setFilter('all')}
                  >
                    {t('models.clear_filters', { defaultValue: 'Clear' })}
                  </button>
                )}
              </div>
              <div className={styles.chipRow}>
                {FILTERS.map(([value, i18nKey, fallback]) => (
                  <button
                    className={styles.chip}
                    type="button"
                    key={value}
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {t(i18nKey, { defaultValue: fallback })}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {openMenu === 'actions' && (
          <div className={styles.dockPanel} role="menu">
            <div className={styles.dockStats}>
              {advertisedCount}/{inventory.catalog_models.length}{' '}
              {t('models.advertised_short', { defaultValue: 'advertised' })} ·{' '}
              {inventory.credentials.length} {t('models.creds_short', { defaultValue: 'creds' })}
            </div>
            <button
              type="button"
              role="menuitem"
              className={styles.menuItem}
              onClick={() => {
                setOpenMenu(null);
                setSourcesOpen(true);
              }}
            >
              <IconSettings size={15} />
              <span>{t('models.catalog_sources', { defaultValue: 'Catalog sources' })}</span>
            </button>
            <button
              type="button"
              role="menuitem"
              className={styles.menuItem}
              disabled={readOnly || updating}
              onClick={() => {
                setOpenMenu(null);
                void refreshCatalog();
              }}
            >
              <IconDownload size={15} />
              <span>
                {updating
                  ? t('common.loading', { defaultValue: 'Loading...' })
                  : t('models.update_catalog', { defaultValue: 'Update catalog' })}
              </span>
            </button>
          </div>
        )}
      </div>

      <div
        className={`${styles.stage} ${view === 'list' ? styles.stageList : ''}`}
        ref={stageRef}
        style={
          view === 'canvas'
            ? {
                backgroundPosition: `${camera.x}px ${camera.y}px`,
                backgroundSize: `${Math.max(10, 24 * camera.zoom)}px ${Math.max(10, 24 * camera.zoom)}px`,
              }
            : undefined
        }
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
      >
        {view === 'list' ? (
          <div className={styles.list}>
            <table className={styles.table}>
              <thead>
                <tr>
                  <th>Model</th>
                  <th>Status</th>
                  <th>Backing</th>
                  <th>Providers</th>
                  <th>Edited</th>
                  <th>Prompts</th>
                </tr>
              </thead>
              <tbody>
                {catalogModels.map((model) => (
                  <tr key={model.id} onClick={() => openInspector(model.id, 'routes')}>
                    <td>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          openInspector(model.id, 'routes');
                        }}
                      >
                        <ModelStatusIcon kind={catalogStatusVisualKind(model.status)} /> {model.id}
                      </button>
                    </td>
                    <td>
                      <span className={styles.pill}>{model.status.replace('_', ' ')}</span>
                    </td>
                    <td>
                      {model.backing_count}/{model.total_count}
                      {model.excluded_count > 0 ? ` (${model.excluded_count} excluded)` : ''}
                    </td>
                    <td>{model.providers.join(', ') || '—'}</td>
                    <td>
                      {model.edited_fields.length > 0 ? (
                        <span className={`${styles.badge} ${styles.editedBadge}`}>
                          {model.edited_fields.length} edited
                        </span>
                      ) : (
                        'Default'
                      )}
                    </td>
                    <td>{model.matching_system_prompts.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {catalogModels.length === 0 && (
              <div className={styles.empty}>No models match this search.</div>
            )}
          </div>
        ) : (
          <div
            ref={worldRef}
            className={styles.world}
            style={{
              transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`,
            }}
          >
            {/* Dynamic Bezier route connector overlay */}
            <svg
              className={styles.connectorSvg}
              width={worldSize.width}
              height={worldSize.height}
              viewBox={`0 0 ${worldSize.width} ${worldSize.height}`}
              aria-hidden="true"
            >
              {connectors.map(({ edge, x1, y1, x2, y2 }) => {
                const isHighlighted = activeFocus?.highlightedEdges.has(edge.id) ?? false;
                const isDimmed = Boolean(activeFocus) && !isHighlighted;
                const stroke = edgeStrokeColor(edge);
                const dashed = !edge.active || Boolean(edge.inactiveReason);
                return (
                  <g key={edge.id}>
                    <path
                      d={bezierPath(x1, y1, x2, y2)}
                      fill="none"
                      stroke={stroke}
                      strokeWidth={isHighlighted ? 2.4 : 1.25}
                      strokeDasharray={dashed ? '5 5' : undefined}
                      opacity={isHighlighted ? 0.95 : isDimmed ? 0.08 : 0.28}
                    />
                    {isHighlighted && (
                      <>
                        <circle cx={x1} cy={y1} r={3.5} fill={stroke} />
                        <circle cx={x2} cy={y2} r={3.5} fill={stroke} />
                      </>
                    )}
                  </g>
                );
              })}
            </svg>

            <section className={styles.column}>
              <h2 className={styles.columnTitle}>
                {t('models.credentials', { defaultValue: 'Credentials by channel' })}
              </h2>
              {Object.keys(groups).length === 0 && (
                <div className={styles.empty}>No matching credentials.</div>
              )}
              {Object.entries(groups).map(([channel, channelCredentials]) => {
                const isCollapsed = collapsed.has(channel);
                const chDefaults = inventory.channel_defaults[channel];
                return (
                  <div className={styles.group} key={channel}>
                    <div
                      className={styles.groupHeader}
                      ref={(el) => {
                        if (el) channelRefs.current.set(channel, el);
                        else channelRefs.current.delete(channel);
                      }}
                      onClick={() => toggleGroup(channel)}
                    >
                      <div>
                        <strong className={styles.groupTitle}>
                          {isCollapsed ? (
                            <IconChevronRight size={14} />
                          ) : (
                            <IconChevronDown size={14} />
                          )}
                          {channel}
                        </strong>
                        <div className={styles.groupMeta}>
                          {channelCredentials.length} creds ·{' '}
                          {chDefaults?.excluded_models.length ?? 0} excl ·{' '}
                          {chDefaults?.model_aliases.length ?? 0} alias ·{' '}
                          {chDefaults?.settings.length ?? 0} settings
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={readOnly}
                        onClick={(event) => {
                          event.stopPropagation();
                          setChannelOpen(channel);
                        }}
                      >
                        Defaults
                      </Button>
                    </div>
                    {!isCollapsed &&
                      channelCredentials.map((credential) => {
                        const credHighlighted =
                          activeFocus?.highlightedCreds.has(credential.id) ?? false;
                        const credDimmed = Boolean(activeFocus) && !credHighlighted;
                        return (
                          <div
                            className={`${styles.credential} ${credHighlighted ? styles.nodeHighlighted : ''} ${credDimmed ? styles.nodeDimmed : ''}`}
                            key={credential.id}
                            onMouseEnter={() =>
                              setHovered({ kind: 'credential', id: credential.id })
                            }
                            onMouseLeave={() => setHovered(null)}
                          >
                            <div className={styles.credentialTop}>
                              <div>
                                <div className={styles.credentialName}>
                                  {credential.display_name || credential.name || credential.id}
                                </div>
                                {credential.label && (
                                  <div className={styles.subtle}>{credential.label}</div>
                                )}
                              </div>
                              <div className={styles.credBadges}>
                                <span className={styles.pill}>
                                  {credential.auth_kind === 'oauth' ? 'OAuth' : 'API Key'}
                                </span>
                                <span className={styles.pill}>
                                  {exclusionPolicyLabel(credential.exclusion_policy)}
                                </span>
                              </div>
                            </div>
                            {credential.disabled && (
                              <span className={`${styles.badge} ${styles.disabled}`}>
                                {credential.status || 'Disabled'}
                              </span>
                            )}
                            <div className={styles.modelRows}>
                              {credential.models.map((model) => {
                                const rKey = credentialRowKey(
                                  credential.id,
                                  model.upstream_id,
                                  model.public_id
                                );
                                const rowActive = activeFocus?.highlightedRows.has(rKey) ?? false;
                                return (
                                  <button
                                    type="button"
                                    ref={(el) => {
                                      if (el) rowRefs.current.set(rKey, el);
                                      else rowRefs.current.delete(rKey);
                                    }}
                                    className={`${styles.modelRow} ${rowActive ? styles.modelRowHighlighted : ''} ${!model.active ? styles.modelRowInactive : ''}`}
                                    key={rKey}
                                    onMouseEnter={(event) => {
                                      event.stopPropagation();
                                      setHovered({
                                        kind: 'row',
                                        key: rKey,
                                        publicId: model.public_id,
                                        credentialId: credential.id,
                                      });
                                    }}
                                    onMouseLeave={() => setHovered(null)}
                                    onClick={() => openInspector(model.public_id, 'routes')}
                                  >
                                    <ModelStatusIcon kind={credentialRowVisualKind(model)} />
                                    <span className={styles.modelId}>
                                      {model.upstream_id === model.public_id
                                        ? model.public_id
                                        : `${model.upstream_id} → ${model.public_id}`}
                                    </span>
                                    {model.route_kind !== 'direct' && (
                                      <span className={styles.pill}>{model.route_kind}</span>
                                    )}
                                    {!model.active && (
                                      <span className={`${styles.badge} ${styles.disabled}`}>
                                        {model.inactive_reason === 'replaced_by_alias'
                                          ? 'aliased'
                                          : 'excluded'}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                  </div>
                );
              })}
            </section>

            <section className={`${styles.column} ${styles.connectorColumn}`} aria-hidden="true" />

            <section className={styles.column}>
              <div className={styles.sectionHeader}>
                <h2 className={styles.columnTitle}>
                  {t('models.prompts', { defaultValue: 'System prompt modifiers' })}
                </h2>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={readOnly || catalogModels.length === 0}
                  icon={<IconPlus size={13} />}
                  onClick={() =>
                    catalogModels[0] && openInspector(catalogModels[0].id, 'prompts', true)
                  }
                >
                  New Prompt
                </Button>
              </div>
              {inventory.system_prompts.length > 0 && (
                <div className={styles.promptBar}>
                  {inventory.system_prompts.map((prompt, index) => {
                    const pKey = promptRuleKey(prompt);
                    const matchedCount = catalogModels.filter((m) =>
                      promptMatchesModel(prompt, m)
                    ).length;
                    return (
                      <button
                        type="button"
                        className={styles.promptCard}
                        key={`${pKey}-${index}`}
                        onMouseEnter={() => setHovered({ kind: 'prompt', index, key: pKey })}
                        onMouseLeave={() => setHovered(null)}
                        onClick={() => {
                          const target =
                            catalogModels.find((item) => promptMatchesModel(prompt, item)) ??
                            catalogModels[0];
                          if (target) openInspector(target.id, 'prompts');
                        }}
                      >
                        <div className={styles.promptName}>{prompt.name}</div>
                        <div className={styles.promptMode}>
                          {prompt.mode} · {matchedCount} matched
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              <h2 className={styles.columnTitle} style={{ marginTop: 8 }}>
                {t('models.catalog', { defaultValue: 'CPA catalog /v1/models' })}
              </h2>
              {catalogModels.map((model) => {
                const isHighlighted = activeFocus?.highlightedModels.has(model.id) ?? false;
                const isDimmed = Boolean(activeFocus) && !isHighlighted;
                const isSelected = selectedModelId === model.id;
                return (
                  <article
                    key={model.id}
                    ref={(el) => {
                      if (el) catalogRefs.current.set(model.id, el);
                      else catalogRefs.current.delete(model.id);
                    }}
                    className={`${styles.card} ${styles.catalogCard} ${isHighlighted || isSelected ? styles.nodeHighlighted : ''} ${isDimmed ? styles.nodeDimmed : ''}`}
                    onMouseEnter={() => setHovered({ kind: 'model', id: model.id })}
                    onMouseLeave={() => setHovered(null)}
                    onClick={() => openInspector(model.id, 'routes')}
                    tabIndex={0}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' || event.key === ' ') {
                        event.preventDefault();
                        openInspector(model.id, 'routes');
                      }
                    }}
                  >
                    <div className={styles.cardHeader}>
                      <ModelStatusIcon kind={catalogStatusVisualKind(model.status)} size={14} />
                      <strong className={styles.modelId}>{model.id}</strong>
                      {model.edited_fields.length > 0 && (
                        <span className={`${styles.badge} ${styles.editedBadge}`}>
                          Edited ({model.edited_fields.length})
                        </span>
                      )}
                    </div>
                    <div className={styles.catalogMeta}>
                      <span>
                        {model.backing_count}/{model.total_count} creds
                      </span>
                      {model.excluded_count > 0 && (
                        <span className={`${styles.badge} ${styles.disabled}`}>
                          {model.excluded_count} excluded
                        </span>
                      )}
                      {model.matching_system_prompts.length > 0 && (
                        <span className={styles.badge}>
                          {model.matching_system_prompts.length} prompt
                        </span>
                      )}
                      <span className={styles.providers}>
                        {model.providers.map((provider) => (
                          <span className={styles.pill} key={provider}>
                            {provider}
                          </span>
                        ))}
                      </span>
                    </div>
                    <div className={styles.cardFooter}>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={readOnly}
                        onClick={(event) => {
                          event.stopPropagation();
                          openInspector(model.id, 'routes');
                        }}
                      >
                        + Alias
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={readOnly}
                        onClick={(event) => {
                          event.stopPropagation();
                          openInspector(model.id, 'metadata');
                        }}
                      >
                        Edit Metadata
                      </Button>
                    </div>
                  </article>
                );
              })}
              {catalogModels.length === 0 && (
                <div className={styles.empty}>No catalog models match this search.</div>
              )}
            </section>
          </div>
        )}

        {view === 'canvas' && (
          <>
            <div className={styles.legendHud} aria-hidden="true">
              <span>
                <ModelStatusIcon kind="direct" size={13} />{' '}
                {t('models.legend_direct', { defaultValue: 'Direct' })}
              </span>
              <span>
                <ModelStatusIcon kind="alias" size={13} />{' '}
                {t('models.legend_alias', { defaultValue: 'Alias / Fork' })}
              </span>
              <span>
                <ModelStatusIcon kind="multi_provider" size={13} />{' '}
                {t('models.legend_multi', { defaultValue: 'Multi-provider' })}
              </span>
              <span>
                <ModelStatusIcon kind="excluded" size={13} />{' '}
                {t('models.legend_excluded', { defaultValue: 'Excluded' })}
              </span>
            </div>
            <div className={styles.cameraHud}>
            <button
              className={styles.cameraButton}
              type="button"
              onClick={() => zoomStep(-0.15)}
              aria-label="Zoom out"
            >
              <IconMinus size={14} />
            </button>
            <span className={styles.cameraLabel}>{Math.round(camera.zoom * 100)}%</span>
            <button
              className={styles.cameraButton}
              type="button"
              onClick={() => zoomStep(0.15)}
              aria-label="Zoom in"
            >
              <IconPlus size={14} />
            </button>
            <button className={styles.cameraButton} type="button" onClick={fitView}>
              {t('models.fit_view', { defaultValue: 'Fit' })}
            </button>
            <button
              className={styles.cameraButton}
              type="button"
              onClick={() => setCamera({ x: 0, y: 0, zoom: 1 })}
            >
              100%
            </button>
            <button
              className={styles.cameraButton}
              type="button"
              onClick={toggleFullscreen}
              aria-label={fullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
            >
              {fullscreen ? <IconMinimize2 size={14} /> : <IconMaximize2 size={14} />}
            </button>
            </div>
          </>
        )}
      </div>

      <ModelInspectorSheet
        model={selectedModel}
        initialTab={inspectorTab}
        openNewPrompt={openNewPrompt}
        inventory={inventory}
        readOnly={readOnly}
        onClose={() => setSelectedModelId(null)}
        onSaveOverride={saveOverride}
        onSavePrompts={savePrompts}
        onToggleCredentialExclusion={async (credential, modelId) => {
          if (!credential.name) return;
          const exists = credential.excluded_rules.some(
            (rule) => rule.toLowerCase() === modelId.toLowerCase()
          );
          const next = exists
            ? credential.excluded_rules.filter(
                (rule) => rule.toLowerCase() !== modelId.toLowerCase()
              )
            : [...credential.excluded_rules, modelId];
          await saveAndReload(() =>
            modelsApi.saveCredentialExclusions(credential.name!, next.length > 0 ? next : null)
          );
        }}
        onResetCredentialExclusions={async (credential) => {
          if (!credential.name) return;
          await saveAndReload(() => modelsApi.saveCredentialExclusions(credential.name!, null));
        }}
        onToggleChannelExclusion={async (channel, modelId) => {
          const current = inventory.channel_defaults[channel]?.excluded_models ?? [];
          const exists = current.some((item) => item.toLowerCase() === modelId.toLowerCase());
          const next = exists
            ? current.filter((item) => item.toLowerCase() !== modelId.toLowerCase())
            : [...current, modelId];
          await saveAndReload(() => modelsApi.saveChannelExcludedModels(channel, next));
        }}
        onSaveChannelAlias={async (channel, alias) => {
          const current = inventory.channel_defaults[channel]?.model_aliases ?? [];
          await saveAndReload(() => modelsApi.saveChannelModelAliases(channel, [...current, alias]));
        }}
        onSaveCredentialAlias={async (credential, alias) => {
          if (!credential.name) return;
          const next = [...credential.custom_aliases, alias];
          await saveAndReload(() => modelsApi.saveCredentialAliases(credential.name!, next));
        }}
      />

      <CatalogSourcesModal
        inventory={inventory}
        open={sourcesOpen}
        readOnly={readOnly}
        onClose={() => setSourcesOpen(false)}
        onSave={saveSources}
      />

      <ChannelDefaultsModal
        channel={channelOpen}
        inventory={inventory}
        open={Boolean(channelOpen)}
        readOnly={readOnly}
        onClose={() => setChannelOpen(null)}
        onSave={saveChannel}
      />
    </div>
  );
}
