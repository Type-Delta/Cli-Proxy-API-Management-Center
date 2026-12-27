import type {
  BenchmarkEvent,
  BenchmarkEstimate,
  BenchmarkHold,
  BenchmarkFinding,
  BenchmarkLogEntry,
  BenchmarkLogPage,
  BenchmarkLogQuery,
  BenchmarkModelOption,
  BenchmarkResourcePool,
  BenchmarkResourceSample,
  BenchmarkResultsResponse,
  BenchmarkRunnerUpdate,
  BenchmarkSettings,
  BenchmarkStatus,
  BenchmarkStreamMessage,
  BenchmarkTarget,
  BenchmarkTargetProgress,
  BenchmarkTaskResources,
  BenchmarkTelemetry,
} from '@/types';
import { BENCHMARK_FINDING_KINDS } from '@/types/benchmarks';
import { isRecord } from '@/utils/helpers';
import { apiClient } from './client';
import { readEventStream } from './eventStream';

const BASE = '/analytics/benchmarks';
const HARNESSES = new Set(['claude-code', 'codex', 'antigravity-cli']);
const HOLDS = new Set<BenchmarkHold>([
  '',
  'limit',
  'measuring',
  'memory',
  'cpu',
  'quota',
  'draining',
]);
const EVENT_KINDS = new Set<BenchmarkEvent['kind']>([
  'run_started',
  'run_ended',
  'task_started',
  'task_finished',
  'task_retried',
  'model_postponed',
  'model_resumed',
  'model_skipped',
  'waiting_quota',
  'waiting_host',
  'runner_online',
  'runner_offline',
  'runner_updated',
  'runner_update_failed',
]);

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const optionalText = (value: unknown): string | undefined => {
  const result = text(value).trim();
  return result || undefined;
};
const number = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const nonNegative = (value: unknown, fallback = 0): number => Math.max(0, number(value, fallback));
const integer = (value: unknown, fallback = 0): number => Math.floor(nonNegative(value, fallback));
const bool = (value: unknown): boolean => value === true;
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
const nullableText = (value: unknown): string | null => {
  const result = optionalText(value);
  return result ?? null;
};

const normalizeTarget = (value: unknown, fallbackId = ''): BenchmarkTarget => {
  const raw = isRecord(value) ? value : {};
  const harness = text(raw.harness) as BenchmarkTarget['harness'];
  return {
    id: text(raw.id) || fallbackId,
    model: text(raw.model),
    providers: strings(raw.providers),
    effort: text(raw.effort),
    harness: HARNESSES.has(harness) ? harness : 'codex',
  };
};

const normalizeEstimate = (value: unknown): BenchmarkEstimate | null => {
  if (!isRecord(value)) return null;
  const finishAt = nullableText(value.finish_at);
  if (!finishAt) return null;
  const basis = text(value.basis);
  return {
    remaining_seconds: nonNegative(value.remaining_seconds),
    finish_at: finishAt,
    basis: basis === 'history' || basis === 'other_models' || basis === 'mixed' ? basis : 'current',
  };
};

const normalizeProgress = (value: unknown): BenchmarkTargetProgress | null => {
  if (!isRecord(value)) return null;
  const target = normalizeTarget(value.target);
  if (!target.id) return null;
  const state = text(value.state);
  return {
    target,
    total: integer(value.total),
    done: integer(value.done),
    running: integer(value.running),
    settling: integer(value.settling),
    passed: integer(value.passed),
    failed: integer(value.failed),
    invalid: integer(value.invalid),
    skipped: integer(value.skipped),
    state: state === 'running' || state === 'postponed' || state === 'done' ? state : 'pending',
    retry_at: nullableText(value.retry_at),
    estimate: normalizeEstimate(value.estimate),
  };
};

const normalizeSettings = (value: unknown): BenchmarkSettings => {
  const raw = isRecord(value) ? value : {};
  return {
    models: Array.isArray(raw.models)
      ? raw.models.flatMap((item) => {
          if (!isRecord(item)) return [];
          const harness = (text(item.harness) ||
            'codex') as BenchmarkSettings['models'][number]['harness'];
          return [
            {
              model: text(item.model),
              providers: strings(item.providers),
              efforts: strings(item.efforts),
              harness: HARNESSES.has(harness) ? harness : 'codex',
              scheduled: item.scheduled !== false,
            },
          ];
        })
      : [],
    interval_days: nonNegative(raw.interval_days, 7),
    start_time: text(raw.start_time) || '03:00',
    time_zone: text(raw.time_zone) || 'UTC',
    task_count: nonNegative(raw.task_count, 50),
    repeats: nonNegative(raw.repeats, 1),
    concurrency: nonNegative(raw.concurrency, 1),
    task_headroom_mb: Math.min(16_384, nonNegative(raw.task_headroom_mb, 2_048)),
    excluded_credentials: strings(raw.excluded_credentials),
    drop_percent: nonNegative(raw.drop_percent, 10),
    max_cost_usd: nonNegative(raw.max_cost_usd),
  };
};

const normalizeActive = (
  value: unknown,
  settings: BenchmarkSettings
): BenchmarkStatus['active'] => {
  if (!isRecord(value)) return null;
  const wait = isRecord(value.wait)
    ? {
        reason: text(value.wait.reason) === 'host' ? ('host' as const) : ('quota' as const),
        since: text(value.wait.since),
        deadline: text(value.wait.deadline),
        retry_at: nullableText(value.wait.retry_at),
      }
    : null;
  const parallel = isRecord(value.parallel) ? value.parallel : {};
  const holdText = text(parallel.hold) as BenchmarkHold;
  const targets = Array.isArray(value.targets)
    ? value.targets
        .map(normalizeProgress)
        .filter((entry): entry is BenchmarkTargetProgress => entry !== null)
    : [];
  const runningFallback = targets.reduce((sum, entry) => sum + entry.running, 0);
  return {
    id: text(value.id),
    trigger: text(value.trigger),
    started_at: text(value.started_at),
    total: integer(value.total),
    done: integer(value.done),
    cost_usd: nonNegative(value.cost_usd),
    targets,
    wait,
    parallel: {
      running: integer(parallel.running, runningFallback),
      limit: integer(parallel.limit, settings.concurrency) || settings.concurrency,
      hold: HOLDS.has(holdText) ? holdText : '',
      needed_mb: nonNegative(parallel.needed_mb),
      available_mb: nonNegative(parallel.available_mb),
      cpu_percent: nonNegative(parallel.cpu_percent),
      reserved_mb: nonNegative(parallel.reserved_mb),
      cpu_since: nullableText(parallel.cpu_since),
    },
    estimate: normalizeEstimate(value.estimate),
  };
};

const normalizeStatus = (value: unknown): BenchmarkStatus => {
  const raw = isRecord(value) ? value : {};
  const settings = normalizeSettings(raw.settings);
  const runner = isRecord(raw.runner) ? raw.runner : {};
  const key = isRecord(raw.key) ? raw.key : {};
  return {
    settings,
    paused: bool(raw.paused),
    next_run_at: nullableText(raw.next_run_at),
    active: normalizeActive(raw.active, settings),
    runner: {
      configured: bool(runner.configured),
      online: bool(runner.online),
      last_seen_at: nullableText(runner.last_seen_at),
      host: text(runner.host),
      version: text(runner.version),
      suite_revision: text(runner.suite_revision),
      task_count: integer(runner.task_count),
      wanted_version: text(runner.wanted_version),
      self_updates: bool(runner.self_updates),
      update: normalizeRunnerUpdate(runner.update),
    },
    key: {
      id: text(key.id),
      label: text(key.label),
      present: bool(key.present),
      active: bool(key.active),
    },
  };
};

const normalizePool = (value: unknown): BenchmarkResourcePool | null => {
  if (!isRecord(value)) return null;
  return {
    cpu_percent: nonNegative(value.cpu_percent),
    cpus: nonNegative(value.cpus),
    memory_total_mb: nonNegative(value.memory_total_mb),
    memory_available_mb: nonNegative(value.memory_available_mb),
  };
};

const normalizeResourceSample = (value: unknown): BenchmarkResourceSample | null => {
  if (!isRecord(value)) return null;
  const at = nullableText(value.at);
  const host = normalizePool(value.host);
  if (!at || !host) return null;
  return {
    at,
    host,
    docker: normalizePool(value.docker) ?? undefined,
    tasks: Array.isArray(value.tasks)
      ? value.tasks.flatMap((item) => {
          if (!isRecord(item)) return [];
          const phase = text(item.phase);
          return [
            {
              lease: text(item.lease),
              target_id: text(item.target_id),
              case: text(item.case),
              phase: phase === 'working' || phase === 'grading' ? phase : ('starting' as const),
              cpu_percent: nonNegative(item.cpu_percent),
              memory_mb: nonNegative(item.memory_mb),
              peak_memory_mb: nonNegative(item.peak_memory_mb),
            },
          ];
        })
      : [],
  };
};

const normalizeEvent = (value: unknown): BenchmarkEvent | null => {
  if (!isRecord(value)) return null;
  const kind = text(value.kind) as BenchmarkEvent['kind'];
  const id = Math.floor(number(value.id));
  const at = nullableText(value.at);
  if (!EVENT_KINDS.has(kind) || !at || id < 0) return null;
  return {
    id,
    at,
    kind,
    target_id: optionalText(value.target_id),
    case: optionalText(value.case),
    result: optionalText(value.result),
    reason: optionalText(value.reason),
    detail: optionalText(value.detail),
    retry_at: optionalText(value.retry_at),
  };
};

const normalizeTaskResources = (value: unknown): BenchmarkTaskResources | null => {
  if (!isRecord(value)) return null;
  return {
    avg_cpu_percent: nonNegative(value.avg_cpu_percent),
    peak_cpu_percent: nonNegative(value.peak_cpu_percent),
    avg_memory_mb: nonNegative(value.avg_memory_mb),
    peak_memory_mb: nonNegative(value.peak_memory_mb),
    samples: integer(value.samples),
  };
};

const normalizeRunnerUpdate = (value: unknown): BenchmarkRunnerUpdate | null => {
  if (!isRecord(value)) return null;
  const { state } = value;
  return state === 'downloading' ||
    state === 'ready' ||
    state === 'installing' ||
    state === 'failed'
    ? { version: text(value.version), state, error: optionalText(value.error) }
    : null;
};

const normalizeFindings = (scan: unknown): BenchmarkFinding[] | null => {
  if (!isRecord(scan) || !Array.isArray(scan.findings)) return null;
  return scan.findings.flatMap((value) => {
    const kind = isRecord(value) && BENCHMARK_FINDING_KINDS.find((known) => known === value.kind);
    return kind ? [{ kind, count: integer(value.count), example: text(value.example) }] : [];
  });
};

const normalizeLogEntry = (value: unknown): BenchmarkLogEntry | null => {
  if (!isRecord(value)) return null;
  const target = normalizeTarget(value.target);
  if (!target.id) return null;
  const result = text(value.result);
  return {
    id: text(value.id),
    set_id: text(value.set_id),
    trigger: text(value.trigger),
    target,
    case: text(value.case),
    repeat: integer(value.repeat),
    try: integer(value.try),
    result:
      result === 'pass' ||
      result === 'fail' ||
      result === 'invalid' ||
      result === 'running' ||
      result === 'stopped' ||
      result === 'skipped'
        ? result
        : 'invalid',
    reason: optionalText(value.reason),
    retried: bool(value.retried),
    postponed: bool(value.postponed),
    detail: optionalText(value.detail),
    resources: normalizeTaskResources(value.resources),
    has_telemetry: bool(value.has_telemetry),
    cli_version: text(value.cli_version),
    session_id: text(value.session_id),
    started_at: text(value.started_at),
    ended_at: nullableText(value.ended_at),
    agent_ms: nonNegative(value.agent_ms),
    usage: isRecord(value.usage) ? (value.usage as BenchmarkLogEntry['usage']) : null,
    findings: normalizeFindings(value.scan),
  };
};

const normalizeLogPage = (value: unknown): BenchmarkLogPage => {
  const raw = isRecord(value) ? value : {};
  const totals = isRecord(raw.totals) ? raw.totals : {};
  return {
    entries: Array.isArray(raw.entries)
      ? raw.entries
          .map(normalizeLogEntry)
          .filter((entry): entry is BenchmarkLogEntry => entry !== null)
      : [],
    total: integer(raw.total),
    totals: {
      cost_usd: nonNegative(totals.cost_usd),
      tokens: nonNegative(totals.tokens),
      requests: nonNegative(totals.requests),
      passed: nonNegative(totals.passed),
      failed: nonNegative(totals.failed),
      invalid: nonNegative(totals.invalid),
    },
  };
};

const normalizeResults = (value: unknown): BenchmarkResultsResponse => {
  const raw = isRecord(value) ? value : {};
  return {
    ...(raw as unknown as BenchmarkResultsResponse),
    sets: Array.isArray(raw.sets) ? raw.sets : [],
    targets: Array.isArray(raw.targets) ? raw.targets : [],
    public_scores: Array.isArray(raw.public_scores) ? raw.public_scores : [],
    public_fetched_at: nullableText(raw.public_fetched_at),
    public_source: text(raw.public_source),
    public_source_url: text(raw.public_source_url),
    public_suite_tasks: integer(raw.public_suite_tasks),
    drop_percent: nonNegative(raw.drop_percent),
    case_titles: isRecord(raw.case_titles)
      ? Object.fromEntries(
          Object.entries(raw.case_titles).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string'
          )
        )
      : {},
  };
};

export const normalizeBenchmarkStreamMessage = (value: unknown): BenchmarkStreamMessage | null => {
  if (!isRecord(value)) return null;
  if (value.type === 'ping') return { type: 'ping' };
  if (value.type === 'status') return { type: 'status', status: normalizeStatus(value.status) };
  if (value.type === 'samples') {
    return {
      type: 'samples',
      reset: bool(value.reset),
      samples: Array.isArray(value.samples)
        ? value.samples
            .map(normalizeResourceSample)
            .filter((sample): sample is BenchmarkResourceSample => sample !== null)
        : [],
    };
  }
  if (value.type === 'events') {
    return {
      type: 'events',
      reset: bool(value.reset),
      events: Array.isArray(value.events)
        ? value.events
            .map(normalizeEvent)
            .filter((event): event is BenchmarkEvent => event !== null)
        : [],
    };
  }
  return null;
};

const normalizeModels = (value: unknown): { models: BenchmarkModelOption[]; efforts: string[] } => {
  const raw = isRecord(value) ? value : {};
  return {
    models: Array.isArray(raw.models)
      ? raw.models.flatMap((item) => {
          if (!isRecord(item)) return [];
          const harness = text(item.harness) as BenchmarkModelOption['harness'];
          return [
            {
              model: text(item.model),
              harness: HARNESSES.has(harness) ? harness : 'codex',
              providers: strings(item.providers),
            },
          ];
        })
      : [],
    efforts: strings(raw.efforts),
  };
};

export const benchmarksApi = {
  status: async () => normalizeStatus(await apiClient.get<unknown>(BASE)),
  results: async () => normalizeResults(await apiClient.get<unknown>(`${BASE}/results`)),
  models: async () => normalizeModels(await apiClient.get<unknown>(`${BASE}/models`)),
  logs: async (query: BenchmarkLogQuery) => {
    const params = new URLSearchParams();
    for (const [name, value] of Object.entries(query)) {
      if (value !== undefined && value !== '') params.set(name, String(value));
    }
    return normalizeLogPage(await apiClient.get<unknown>(`${BASE}/logs?${params.toString()}`));
  },
  telemetry: async (id: string): Promise<BenchmarkTelemetry> => {
    const raw = await apiClient.get<unknown>(`${BASE}/logs/telemetry?id=${encodeURIComponent(id)}`);
    const record = isRecord(raw) ? raw : {};
    return {
      id: text(record.id) || id,
      samples: Array.isArray(record.samples)
        ? record.samples
            .map(normalizeResourceSample)
            .filter((sample): sample is BenchmarkResourceSample => sample !== null)
        : [],
      events: Array.isArray(record.events)
        ? record.events
            .map(normalizeEvent)
            .filter((event): event is BenchmarkEvent => event !== null)
        : [],
    };
  },
  saveSettings: async (settings: BenchmarkSettings) =>
    normalizeStatus(await apiClient.put<unknown>(`${BASE}/settings`, settings)),
  /** No IDs runs every configured model. */
  run: async (targetIds: string[] = []) =>
    normalizeStatus(await apiClient.post<unknown>(`${BASE}/run`, { target_ids: targetIds })),
  pause: async () => normalizeStatus(await apiClient.post<unknown>(`${BASE}/pause`, {})),
  resume: async () => normalizeStatus(await apiClient.post<unknown>(`${BASE}/resume`, {})),
  /** Naming the run keeps a late confirmation from stopping the next one. */
  cancel: async (setId: string) =>
    normalizeStatus(await apiClient.post<unknown>(`${BASE}/cancel`, { set_id: setId })),
  retryRunnerUpdate: async () =>
    normalizeStatus(await apiClient.post<unknown>(`${BASE}/runner-update`, {})),
  /** The token is returned once; CPA keeps only its hash. */
  createRunnerToken: async () =>
    (await apiClient.post<unknown>(`${BASE}/runner-token`, {})) as { token: string },
  /**
   * Follows the benchmark status, samples, and events. A 404 means this CPA predates the stream;
   * the caller then falls back to the status endpoint.
   */
  stream: async (
    signal: AbortSignal,
    onMessage: (message: BenchmarkStreamMessage) => void
  ): Promise<void> => {
    const response = await apiClient.getRaw(`${BASE}/stream`, {
      adapter: 'fetch',
      responseType: 'stream',
      headers: { Accept: 'text/event-stream' },
      timeout: 0,
      signal,
    });
    await readEventStream(response.data as ReadableStream<Uint8Array>, (data) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(data);
      } catch {
        return;
      }
      const message = normalizeBenchmarkStreamMessage(parsed);
      if (message) onMessage(message);
    });
  },
};
