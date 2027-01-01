import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { useCredentialSheet } from '@/features/authFiles/hooks/useCredentialSheet';
import { useHeaderActionSlot } from '@/components/layout/headerActionSlot';
import { HeaderSearch } from '@/components/layout/HeaderSearch';
import { Button } from '@/components/ui/Button';
import { CanvasControl, CanvasControls } from '@/components/ui/CanvasControls';
import {
  IconDownload,
  IconEllipsisVertical,
  IconEyeOff,
  IconList,
  IconMaximize2,
  IconMinimize2,
  IconMinus,
  IconNetwork,
  IconPlus,
  IconScan,
  IconSettings,
  IconSlidersHorizontal,
} from '@/components/ui/icons';
import { Sheet } from '@/components/ui/Sheet';
import { useHeaderRefresh } from '@/hooks/useHeaderRefresh';
import {
  modelsApi,
  type InventoryCatalogModel,
  type InventoryChannelDefaults,
  type InventoryCredential,
  type ModelOverride,
  type ModelsInventory,
} from '@/services/api/models';
import { useAuthStore, useConfigStore, useNotificationStore } from '@/stores';
import { AliasDialog, type AliasScope } from './AliasDialog';
import { CredentialGroup, type CanvasHover } from './CredentialGroup';
import { ModelInspectorSheet, type InspectorTab } from './ModelInspectorSheet';
import { CatalogSourcesModal, ChannelDefaultsModal } from './ModelsModals';
import { ModelStatusIcon } from './ModelStatusIcon';
import { PromptRules } from './PromptRules';
import {
  buildCanvasEdges,
  catalogStatusVisualKind,
  normalizeModelsInventory,
  promptMatchesModel,
  promptRuleKey,
  selectInventory,
  STATUS_COLORS,
  toggleModelsFilter,
  type CanvasEdge,
  type ModelsFilter,
  type ModelStatusVisualKind,
} from './modelsWorkbenchModel';
import styles from './ModelsPage.module.scss';

const FILTERS: ModelsFilter[] = [
  'advertised',
  'disabled',
  'multi_provider',
  'edited',
  'oauth',
  'apikey',
];
const LEGEND: ModelStatusVisualKind[] = [
  'direct',
  'alias',
  'cooldown',
  'mixed',
  'excluded',
  'multi_provider',
];
/** CPA answers a save before it has registered the changed routes; this is when it has. */
const SETTLE_MS = 1200;
const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2;
const clampZoom = (zoom: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

/** Everything that belongs to the search and its panels, wherever it is drawn. */
const SEARCH_AREA = '[role="search"], [data-search-panel]';

interface Connector {
  edge: CanvasEdge;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function bezierPath({ x1, y1, x2, y2 }: Connector): string {
  const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export function ModelsPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const headerSlot = useHeaderActionSlot();
  const readOnly = useAuthStore((state) => state.scope === 'read-only');
  const fetchConfig = useConfigStore((state) => state.fetchConfig);
  const notify = useNotificationStore((state) => state.showNotification);

  const [inventory, setInventory] = useState<ModelsInventory>(() => normalizeModelsInventory(null));
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<ModelsFilter[]>([]);
  const [view, setView] = useState<'canvas' | 'list'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'list' : 'canvas'
  );
  const [panel, setPanel] = useState<'filters' | 'actions' | null>(null);
  const [hovered, setHovered] = useState<CanvasHover | null>(null);
  /** Channels that show their credentials one by one. */
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set());
  const [idleOpen, setIdleOpen] = useState(false);

  const [inspected, setInspected] = useState<{ id: string; tab: InspectorTab } | null>(null);
  const [promptRule, setPromptRule] = useState<number | 'new' | null>(null);
  const [aliasModel, setAliasModel] = useState<string | null>(null);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [channelOpen, setChannelOpen] = useState<string | null>(null);

  const [fullscreen, setFullscreen] = useState(false);
  /** Holds what the page header does while full screen hides that. */
  const [stageActions, setStageActions] = useState<HTMLElement | null>(null);
  const [camera, setCamera] = useState({ x: 0, y: 0, zoom: 1 });
  const [connectors, setConnectors] = useState<Connector[]>([]);

  const pageRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const worldRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const rowRefs = useRef(new Map<string, HTMLElement>());
  const catalogRefs = useRef(new Map<string, HTMLElement>());
  const dragRef = useRef<{ x: number; y: number; cameraX: number; cameraY: number } | null>(null);
  const cameraRef = useRef(camera);
  const loadGenRef = useRef(0);
  const mountedRef = useRef(true);
  const settleRef = useRef(0);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      window.clearTimeout(settleRef.current);
    };
  }, []);
  useLayoutEffect(() => {
    cameraRef.current = camera;
  }, [camera]);

  // ---------- Data ----------

  const load = useCallback(async () => {
    const gen = ++loadGenRef.current;
    const isCurrent = () => mountedRef.current && loadGenRef.current === gen;
    setLoading(true);
    try {
      const data = await modelsApi.getInventory(isCurrent);
      if (isCurrent()) setInventory(normalizeModelsInventory(data));
    } catch (error) {
      if (!isCurrent() || (error instanceof DOMException && error.name === 'AbortError')) return;
      notify(error instanceof Error ? error.message : t('models.load_failed'), 'error');
    } finally {
      if (isCurrent()) setLoading(false);
    }
  }, [notify, t]);

  useEffect(() => {
    void load();
  }, [load]);
  useHeaderRefresh(load);

  const { models, groups } = useMemo(
    () => selectInventory(inventory, search, filters),
    [inventory, search, filters]
  );
  const edges = useMemo(() => buildCanvasEdges(groups, expanded), [groups, expanded]);
  const advertised = models.filter((model) => model.backing_count > 0);
  const unadvertised = models.filter((model) => model.backing_count === 0);
  // A search or this filter asks for them; otherwise they only make the page longer.
  const showIdle = search.trim() !== '' || filters.includes('disabled');
  const withUnadvertised = idleOpen || showIdle || advertised.length === 0;
  const catalog = withUnadvertised ? [...advertised, ...unadvertised] : advertised;
  const selected = inspected
    ? (inventory.catalog_models.find((model) => model.id === inspected.id) ?? null)
    : null;

  // ---------- Saving ----------

  /** Resolves to whether it was saved, so that forms can stay open with their text. */
  const save = useCallback(
    async (operation: () => Promise<void>): Promise<boolean> => {
      if (readOnly) return false;
      try {
        await operation();
        await fetchConfig(true);
        await load();
        window.clearTimeout(settleRef.current);
        settleRef.current = window.setTimeout(() => void load(), SETTLE_MS);
        notify(t('models.saved'), 'success');
        return true;
      } catch (error) {
        notify(error instanceof Error ? error.message : t('models.save_failed'), 'error');
        return false;
      }
    },
    [fetchConfig, load, notify, readOnly, t]
  );

  const refreshCatalog = async () => {
    setUpdating(true);
    try {
      const { changedProviders } = await modelsApi.refreshCatalog(() => mountedRef.current);
      if (!mountedRef.current) return;
      notify(t('models.catalog_updated', { count: changedProviders.length }), 'success');
      await load();
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof DOMException && error.name === 'AbortError') return;
      notify(error instanceof Error ? error.message : t('models.load_failed'), 'error');
    } finally {
      if (mountedRef.current) setUpdating(false);
    }
  };

  const saveOverride = (modelId: string, override: ModelOverride | null) =>
    save(() => {
      const all: Record<string, ModelOverride> = {};
      for (const item of inventory.catalog_models)
        if (item.id !== modelId && item.override) all[item.id] = item.override;
      if (override) all[modelId] = override;
      return modelsApi.saveOverrides(all);
    });

  const channelAliases = (channel: string) =>
    inventory.channel_defaults[channel]?.model_aliases ?? [];
  const findCredential = (id: string) => inventory.credentials.find((item) => item.id === id);

  const changeAliases = (
    scope: AliasScope,
    change: (
      aliases: InventoryCredential['custom_aliases']
    ) => InventoryCredential['custom_aliases']
  ) =>
    save(async () => {
      if (scope.kind === 'channel') {
        await modelsApi.saveChannelModelAliases(
          scope.channel,
          change(channelAliases(scope.channel))
        );
        return;
      }
      const credential = findCredential(scope.credentialId);
      if (!credential?.name) throw new Error(t('models.save_failed'));
      const next = change(credential.custom_aliases);
      await modelsApi.saveCredentialAliases(credential.name, next.length > 0 ? next : null);
    });

  const toggleRule = (rules: readonly string[], rule: string) => {
    const rest = rules.filter((item) => item.toLowerCase() !== rule.toLowerCase());
    return rest.length < rules.length ? rest : [...rules, rule];
  };

  const { sheet: credentialSheet, openCredential } = useCredentialSheet(load);
  const showCredential = (credential: InventoryCredential) => {
    setInspected(null);
    // Keys in the configuration have no file of their own; their provider holds the settings.
    if (credential.auth_kind === 'oauth' && credential.name) void openCredential(credential.name);
    else void navigate('/ai-providers', { state: { providerFocus: credential.auth_index } });
  };

  // ---------- Canvas ----------

  const zoomTo = useCallback((zoom: number, at?: { x: number; y: number }) => {
    const stage = stageRef.current;
    if (!stage) return;
    setCamera((current) => {
      const next = Number(clampZoom(zoom).toFixed(3));
      const { x, y } = at ?? { x: stage.clientWidth / 2, y: stage.clientHeight / 2 };
      const scale = next / current.zoom;
      return {
        zoom: next,
        x: Math.round(x - (x - current.x) * scale),
        y: Math.round(y - (y - current.y) * scale),
      };
    });
  }, []);

  // React registers wheel listeners as passive, which cannot keep the page from scrolling.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || view !== 'canvas') return;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = stage.getBoundingClientRect();
      zoomTo(cameraRef.current.zoom * (event.deltaY < 0 ? 1.1 : 0.9), {
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      });
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [view, zoomTo]);

  const fitView = () => {
    const stage = stageRef.current;
    const world = worldRef.current;
    if (!stage || !world) return;
    const zoom = clampZoom(
      Math.min(
        1,
        (stage.clientWidth - 32) / world.scrollWidth,
        (stage.clientHeight - 16) / world.scrollHeight
      )
    );
    setCamera({
      zoom,
      x: Math.max(0, Math.round((stage.clientWidth - world.scrollWidth * zoom) / 2)),
      y: 0,
    });
  };

  /** The lines go between the rows that are on the page, in the coordinates of the canvas. */
  const measureConnectors = useCallback(() => {
    const world = worldRef.current;
    if (!world || view !== 'canvas') return;
    const origin = world.getBoundingClientRect();
    const scale = cameraRef.current.zoom;
    setConnectors(
      edges.flatMap((edge): Connector[] => {
        const source = rowRefs.current.get(edge.id)?.getBoundingClientRect();
        const target = catalogRefs.current.get(edge.publicId)?.getBoundingClientRect();
        if (!source || !target) return [];
        return [
          {
            edge,
            x1: (source.right - origin.left) / scale,
            y1: (source.top + source.height / 2 - origin.top) / scale,
            x2: (target.left - origin.left) / scale,
            y2: (target.top + target.height / 2 - origin.top) / scale,
          },
        ];
      })
    );
  }, [edges, view]);

  useLayoutEffect(measureConnectors, [measureConnectors, withUnadvertised]);
  // Groups open and close by themselves; each of them changes its own height.
  useEffect(() => {
    const world = worldRef.current;
    if (!world || view !== 'canvas' || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measureConnectors);
    for (const element of [world, ...world.querySelectorAll('[data-measured]')])
      observer.observe(element);
    return () => observer.disconnect();
  }, [measureConnectors, view, groups]);

  const traced = useMemo(() => {
    const focus: CanvasHover | null =
      hovered ?? (inspected ? { kind: 'model', id: inspected.id } : null);
    if (!focus) return null;
    const prompt = focus.kind === 'prompt' ? inventory.system_prompts[focus.index] : undefined;
    const onModels = new Set<string>(focus.kind === 'model' ? [focus.id] : []);
    if (prompt)
      for (const model of models) if (promptMatchesModel(prompt, model)) onModels.add(model.id);
    const rows = new Set<string>();
    const credentials = new Set<string>(focus.kind === 'credential' ? [focus.id] : []);
    for (const edge of edges) {
      const hit =
        focus.kind === 'row'
          ? edge.id === focus.id
          : focus.kind === 'credential'
            ? edge.credentialIds.includes(focus.id)
            : onModels.has(edge.publicId);
      if (!hit) continue;
      rows.add(edge.id);
      edge.credentialIds.forEach((id) => credentials.add(id));
    }
    for (const edge of edges) if (rows.has(edge.id)) onModels.add(edge.publicId);
    return { rows, credentials, models: onModels };
  }, [hovered, inspected, inventory.system_prompts, models, edges]);

  const registerRow = useCallback((id: string, element: HTMLElement | null) => {
    if (element) rowRefs.current.set(id, element);
    else rowRefs.current.delete(id);
  }, []);

  // ---------- Keys, panels and full screen ----------

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      const target = event.target as HTMLElement;
      if (event.key === '/' && !target.closest('input, textarea, select, [contenteditable]')) {
        event.preventDefault();
        inputRef.current?.focus();
      } else if (event.key === 'Escape' && panel) {
        event.preventDefault();
        setPanel(null);
      }
    };
    const onPress = (event: PointerEvent) => {
      if (!(event.target as Element).closest(SEARCH_AREA)) setPanel(null);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPress);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPress);
    };
  }, [panel]);

  useEffect(() => {
    const sync = () => setFullscreen(document.fullscreenElement === pageRef.current);
    document.addEventListener('fullscreenchange', sync);
    return () => document.removeEventListener('fullscreenchange', sync);
  }, []);

  const togglePanel = (name: 'filters' | 'actions') =>
    setPanel((current) => (current === name ? null : name));
  const inspect = (id: string, tab: InspectorTab = 'routes') => setInspected({ id, tab });

  // ---------- Render ----------

  const editedBadge = (model: InventoryCatalogModel) =>
    model.edited_fields.length > 0 && (
      <span className={styles.cautionBadge} title={model.edited_fields.join(', ')}>
        {t('models.edited_count', { count: model.edited_fields.length })}
      </span>
    );
  const noMatch = !loading && models.length === 0 && (
    <p className={styles.empty}>{t('models.no_match')}</p>
  );

  return (
    <div ref={pageRef} className={styles.page} aria-label={t('models.title')}>
      <div
        className={view === 'list' ? styles.stageList : styles.stage}
        ref={stageRef}
        style={
          view === 'canvas'
            ? {
                backgroundPosition: `${camera.x}px ${camera.y}px`,
                backgroundSize: `${24 * camera.zoom}px ${24 * camera.zoom}px`,
              }
            : undefined
        }
        onPointerDown={(event) => {
          if (view !== 'canvas' || (event.target as Element).closest('button, a')) return;
          dragRef.current = {
            x: event.clientX,
            y: event.clientY,
            cameraX: camera.x,
            cameraY: camera.y,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag) return;
          setCamera((current) => ({
            ...current,
            x: drag.cameraX + event.clientX - drag.x,
            y: drag.cameraY + event.clientY - drag.y,
          }));
        }}
        onPointerUp={() => {
          dragRef.current = null;
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
      >
        {view === 'list' ? (
          <div className={styles.list}>
            <table className={styles.table}>
              <thead>
                <tr>
                  {['model', 'status', 'backing', 'providers', 'overrides', 'prompts'].map(
                    (name) => (
                      <th key={name}>{t(`models.column_${name}`)}</th>
                    )
                  )}
                </tr>
              </thead>
              <tbody>
                {models.map((model) => (
                  <tr key={model.id} onClick={() => inspect(model.id)}>
                    <td>
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          inspect(model.id);
                        }}
                      >
                        <ModelStatusIcon kind={catalogStatusVisualKind(model.status)} />
                        {model.id}
                      </button>
                    </td>
                    <td>{t(`models.catalog_${model.status}`)}</td>
                    <td>
                      {model.backing_count}/{model.total_count}
                    </td>
                    <td>{model.providers.join(', ') || '-'}</td>
                    <td>{editedBadge(model) || '-'}</td>
                    <td>{model.matching_system_prompts.length || '-'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {noMatch}
          </div>
        ) : (
          <div
            ref={worldRef}
            className={styles.world}
            style={{ transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})` }}
          >
            <svg className={styles.connectors} aria-hidden="true">
              {connectors.map((connector) => {
                const { edge, x1, y1, x2, y2 } = connector;
                const active = traced?.rows.has(edge.id) ?? false;
                const color = STATUS_COLORS[edge.kind];
                return (
                  <g key={edge.id} style={{ color }}>
                    <path
                      d={bezierPath(connector)}
                      strokeWidth={active ? 2.2 : 1.25}
                      strokeDasharray={edge.kind === 'excluded' ? '5 5' : undefined}
                      opacity={active ? 0.95 : traced ? 0.06 : 0.3}
                    />
                    {active && (
                      <>
                        <circle cx={x1} cy={y1} r={3.5} />
                        <circle cx={x2} cy={y2} r={3.5} />
                      </>
                    )}
                  </g>
                );
              })}
            </svg>

            <section className={styles.column}>
              <h2 className={styles.columnTitle}>{t('models.credentials')}</h2>
              {groups.map((group) => (
                <div key={group.channel} data-measured>
                  <CredentialGroup
                    group={group}
                    expanded={expanded.has(group.channel)}
                    showIdle={showIdle}
                    readOnly={readOnly}
                    highlighted={traced}
                    registerRow={registerRow}
                    onToggle={() =>
                      setExpanded((current) => {
                        const next = new Set(current);
                        if (!next.delete(group.channel)) next.add(group.channel);
                        return next;
                      })
                    }
                    onHover={setHovered}
                    onOpenModel={inspect}
                    onOpenCredential={showCredential}
                    onOpenDefaults={() => setChannelOpen(group.channel)}
                  />
                </div>
              ))}
              {noMatch}
            </section>

            <section className={styles.column}>
              <header className={styles.columnHead}>
                <h2 className={styles.columnTitle}>
                  {t('models.catalog_title', { count: advertised.length })}
                </h2>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={readOnly}
                  icon={<IconPlus size={13} />}
                  onClick={() => setAliasModel('')}
                >
                  {t('models.new_alias')}
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={readOnly}
                  icon={<IconPlus size={13} />}
                  onClick={() => setPromptRule('new')}
                >
                  {t('models.new_prompt')}
                </Button>
              </header>

              {inventory.system_prompts.length > 0 && (
                <div className={styles.promptBar}>
                  {inventory.system_prompts.map((prompt, index) => (
                    <button
                      type="button"
                      className={styles.promptCard}
                      key={`${promptRuleKey(prompt)}-${index}`}
                      onMouseEnter={() => setHovered({ kind: 'prompt', index })}
                      onMouseLeave={() => setHovered(null)}
                      onClick={() => setPromptRule(index)}
                    >
                      <strong>{prompt.name}</strong>
                      <span>
                        {prompt.mode} ·{' '}
                        {t('models.model_count', {
                          count: models.filter((model) => promptMatchesModel(prompt, model)).length,
                        })}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className={styles.catalog} data-measured>
                {catalog.map((model) => {
                  const active = traced?.models.has(model.id) ?? false;
                  const upstream =
                    model.status === 'alias' && model.metadata_model_id !== model.id
                      ? model.metadata_model_id
                      : undefined;
                  return (
                    <button
                      key={model.id}
                      type="button"
                      ref={(element) => {
                        if (element) catalogRefs.current.set(model.id, element);
                        else catalogRefs.current.delete(model.id);
                      }}
                      className={styles.node}
                      data-highlighted={active || undefined}
                      data-dimmed={(traced !== null && !active) || undefined}
                      onMouseEnter={() => setHovered({ kind: 'model', id: model.id })}
                      onMouseLeave={() => setHovered(null)}
                      onClick={() => inspect(model.id)}
                    >
                      <ModelStatusIcon kind={catalogStatusVisualKind(model.status)} size={14} />
                      <strong className={styles.modelId}>{model.id}</strong>
                      {editedBadge(model)}
                      {model.matching_system_prompts.length > 0 && (
                        <span className={styles.pill}>
                          {t('models.prompt_count', {
                            count: model.matching_system_prompts.length,
                          })}
                        </span>
                      )}
                      <span className={styles.nodeNote}>
                        {upstream ? `← ${upstream}` : model.providers.join(', ')}
                      </span>
                      <span
                        className={styles.nodeCount}
                        title={t('models.backing', {
                          backing: model.backing_count,
                          total: model.total_count,
                        })}
                      >
                        {model.backing_count}/{model.total_count}
                      </span>
                    </button>
                  );
                })}
              </div>
              {unadvertised.length > 0 && advertised.length > 0 && !showIdle && (
                <button
                  type="button"
                  className={styles.foldButton}
                  aria-expanded={idleOpen}
                  onClick={() => setIdleOpen(!idleOpen)}
                >
                  <IconEyeOff size={12} />
                  {t(idleOpen ? 'models.hide_unserved' : 'models.show_unserved', {
                    count: unadvertised.length,
                  })}
                </button>
              )}
            </section>
          </div>
        )}
      </div>

      <CanvasControls label={t('models.view_controls')} className={styles.controls}>
        {view === 'canvas' && (
          <>
            <CanvasControl
              label={t('analytics.timeline.zoom_out')}
              disabled={camera.zoom <= MIN_ZOOM}
              onClick={() => zoomTo(camera.zoom / 1.2)}
            >
              <IconMinus size={16} />
            </CanvasControl>
            <CanvasControl
              label={t('models.zoom_reset')}
              className={styles.zoomLabel}
              onClick={() => zoomTo(1)}
            >
              {Math.round(camera.zoom * 100)}%
            </CanvasControl>
            <CanvasControl
              label={t('analytics.timeline.zoom_in')}
              disabled={camera.zoom >= MAX_ZOOM}
              onClick={() => zoomTo(camera.zoom * 1.2)}
            >
              <IconPlus size={16} />
            </CanvasControl>
            <CanvasControl label={t('models.fit_view')} onClick={fitView}>
              <IconScan size={16} />
            </CanvasControl>
          </>
        )}
        <CanvasControl
          label={t(view === 'canvas' ? 'models.view_list' : 'models.view_canvas')}
          onClick={() => setView(view === 'canvas' ? 'list' : 'canvas')}
        >
          {view === 'canvas' ? <IconList size={16} /> : <IconNetwork size={16} />}
        </CanvasControl>
        {typeof document !== 'undefined' && document.fullscreenEnabled && (
          <CanvasControl
            label={t(
              fullscreen ? 'analytics.timeline.exit_full_screen' : 'analytics.timeline.full_screen'
            )}
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else void pageRef.current?.requestFullscreen?.();
            }}
          >
            {fullscreen ? <IconMinimize2 size={15} /> : <IconMaximize2 size={15} />}
          </CanvasControl>
        )}
      </CanvasControls>
      {fullscreen && <div ref={setStageActions} className={styles.stageActions} />}

      <HeaderSearch
        target={fullscreen ? stageActions : headerSlot}
        label={t('models.search_label')}
        placeholder={t('models.search')}
        value={search}
        inputRef={inputRef}
        onChange={setSearch}
        onInputKeyDown={(event) => {
          if (event.key !== 'Escape' || panel) return;
          event.preventDefault();
          if (search) setSearch('');
          else event.currentTarget.blur();
        }}
      >
        <CanvasControl
          label={t('models.filters')}
          aria-expanded={panel === 'filters'}
          dot={filters.length > 0}
          onClick={() => togglePanel('filters')}
        >
          <IconSlidersHorizontal size={17} />
        </CanvasControl>
        <CanvasControl
          label={t('models.more_actions')}
          aria-expanded={panel === 'actions'}
          onClick={() => togglePanel('actions')}
        >
          <IconEllipsisVertical size={17} />
        </CanvasControl>
      </HeaderSearch>

      {panel && (
        <div className={styles.panel} data-search-panel>
          {panel === 'filters' ? (
            <div className={styles.chips} role="group" aria-label={t('models.filters')}>
              <button
                type="button"
                className={styles.chip}
                aria-pressed={filters.length === 0}
                onClick={() => setFilters([])}
              >
                {t('models.filter_all')}
              </button>
              {FILTERS.map((name) => (
                <button
                  key={name}
                  type="button"
                  className={styles.chip}
                  aria-pressed={filters.includes(name)}
                  onClick={() => setFilters((current) => toggleModelsFilter(current, name))}
                >
                  {t(`models.filter_${name}`)}
                </button>
              ))}
            </div>
          ) : (
            <>
              <button
                type="button"
                className={styles.menuItem}
                onClick={() => {
                  setPanel(null);
                  setSourcesOpen(true);
                }}
              >
                <IconSettings size={15} />
                {t('models.catalog_sources')}
              </button>
              <button
                type="button"
                className={styles.menuItem}
                disabled={readOnly || updating}
                onClick={() => {
                  setPanel(null);
                  void refreshCatalog();
                }}
              >
                <IconDownload size={15} />
                {t(updating ? 'common.loading' : 'models.update_catalog')}
              </button>
            </>
          )}
        </div>
      )}

      {view === 'canvas' && (
        <ul className={styles.legend} aria-label={t('models.legend')}>
          {LEGEND.map((kind) => (
            <li key={kind}>
              <ModelStatusIcon kind={kind} />
              {t(`models.status_${kind}`)}
            </li>
          ))}
        </ul>
      )}

      <ModelInspectorSheet
        model={selected}
        initialTab={inspected?.tab ?? 'routes'}
        inventory={inventory}
        readOnly={readOnly}
        onClose={() => setInspected(null)}
        onSaveOverride={saveOverride}
        onSavePrompts={(rules) => save(() => modelsApi.saveSystemPrompts(rules))}
        onToggleCredentialExclusion={(credential, rule) => {
          const next = toggleRule(credential.excluded_rules, rule);
          return save(() =>
            modelsApi.saveCredentialExclusions(credential.name ?? '', next.length > 0 ? next : null)
          );
        }}
        onResetCredentialExclusions={(credential) =>
          save(() => modelsApi.saveCredentialExclusions(credential.name ?? '', null))
        }
        onToggleChannelExclusion={(channel, rule) =>
          save(() =>
            modelsApi.saveChannelExcludedModels(
              channel,
              toggleRule(inventory.channel_defaults[channel]?.excluded_models ?? [], rule)
            )
          )
        }
        onAddAlias={setAliasModel}
        onRemoveAlias={(scope, name, alias) =>
          changeAliases(scope, (aliases) =>
            aliases.filter(
              (item) =>
                item.name.toLowerCase() !== name.toLowerCase() ||
                item.alias.toLowerCase() !== alias.toLowerCase()
            )
          )
        }
        onOpenCredential={showCredential}
      />
      {credentialSheet}

      <Sheet
        open={promptRule !== null}
        onClose={() => setPromptRule(null)}
        title={t('models.prompts')}
      >
        <PromptRules
          key={String(promptRule)}
          rules={inventory.system_prompts}
          readOnly={readOnly}
          initialRule={promptRule}
          onSave={(rules) => save(() => modelsApi.saveSystemPrompts(rules))}
        />
      </Sheet>

      {aliasModel !== null && (
        <AliasDialog
          inventory={inventory}
          initialModel={aliasModel}
          onClose={() => setAliasModel(null)}
          onSave={(scope, alias) => changeAliases(scope, (aliases) => [...aliases, alias])}
        />
      )}

      <CatalogSourcesModal
        inventory={inventory}
        open={sourcesOpen}
        readOnly={readOnly}
        onClose={() => setSourcesOpen(false)}
        onSave={async (values, syncAfter) => {
          setSourcesOpen(false);
          await save(async () => {
            await modelsApi.saveCatalogSources(values);
            if (syncAfter) await modelsApi.refreshCatalog(() => mountedRef.current);
          });
        }}
      />
      <ChannelDefaultsModal
        channel={channelOpen}
        inventory={inventory}
        open={channelOpen !== null}
        readOnly={readOnly}
        onClose={() => setChannelOpen(null)}
        onSave={async (channel, defaults: InventoryChannelDefaults) => {
          setChannelOpen(null);
          await save(() => modelsApi.saveChannelDefaults(channel, defaults));
        }}
      />
    </div>
  );
}
