/** Wire types for `/analytics/benchmarks`. CPA is the source of truth. */
export type BenchmarkHarness = 'claude-code' | 'codex' | 'antigravity-cli';

export type BenchmarkTarget = {
  id: string;
  model: string;
  /** Empty or absent lets CPA choose. */
  providers?: string[];
  effort: string;
  harness: BenchmarkHarness;
};

/** One configured model; each of its efforts is a separate target. */
export type BenchmarkModelEntry = {
  model: string;
  /** Empty lets CPA choose. */
  providers: string[];
  efforts: string[];
  harness: BenchmarkHarness;
  scheduled: boolean;
};

export type BenchmarkSettings = {
  models: BenchmarkModelEntry[];
  interval_days: number;
  start_time: string;
  time_zone: string;
  task_count: number;
  repeats: number;
  /** Upper limit; CPA starts fewer when the runner's machine is short of memory or busy. */
  concurrency: number;
  /** Free memory to keep on top of what the next task is expected to use. */
  task_headroom_mb: number;
  excluded_credentials: string[];
  drop_percent: number;
  /** Zero means no limit. */
  max_cost_usd: number;
};

export type BenchmarkTargetProgress = {
  target: BenchmarkTarget;
  total: number;
  done: number;
  running: number;
  /** Ended tasks whose usage records CPA still waits for. */
  settling: number;
  passed: number;
  failed: number;
  invalid: number;
  /** The part of `invalid` given up before a try could start. */
  skipped: number;
  state: 'pending' | 'running' | 'postponed' | 'done';
  /** Known quota reset of a postponed target. */
  retry_at: string | null;
  /** Null when done or when nothing has finished anywhere yet. */
  estimate: BenchmarkEstimate | null;
};

export type BenchmarkEstimate = {
  remaining_seconds: number;
  finish_at: string;
  basis: 'current' | 'history' | 'other_models' | 'mixed';
};

export type BenchmarkHold = '' | 'limit' | 'measuring' | 'memory' | 'cpu' | 'quota' | 'draining';

export type BenchmarkResourcePool = {
  /** All processors together, 0 to 100. */
  cpu_percent: number;
  cpus: number;
  memory_total_mb: number;
  memory_available_mb: number;
};

export type BenchmarkResourceSample = {
  at: string;
  host: BenchmarkResourcePool;
  /** The virtual machine containers run in; absent when they run on the host itself. */
  docker?: BenchmarkResourcePool;
  tasks: Array<{
    lease: string;
    target_id: string;
    case: string;
    phase: 'starting' | 'working' | 'grading';
    /** One full processor is 100. */
    cpu_percent: number;
    memory_mb: number;
    peak_memory_mb: number;
  }>;
};

export type BenchmarkEventKind =
  | 'run_started'
  | 'run_ended'
  | 'task_started'
  | 'task_finished'
  | 'task_retried'
  | 'model_postponed'
  | 'model_resumed'
  | 'model_skipped'
  | 'waiting_quota'
  | 'waiting_host'
  | 'runner_online'
  | 'runner_offline'
  | 'runner_updated'
  | 'runner_update_failed';

export type BenchmarkEvent = {
  id: number;
  at: string;
  kind: BenchmarkEventKind;
  target_id?: string;
  case?: string;
  result?: string;
  reason?: string;
  detail?: string;
  retry_at?: string;
};

/**
 * One message of `/analytics/benchmarks/stream`. `reset` means the list replaces what the client
 * has; otherwise it is appended.
 */
export type BenchmarkStreamMessage =
  | { type: 'status'; status: BenchmarkStatus }
  | { type: 'samples'; reset: boolean; samples: BenchmarkResourceSample[] }
  | { type: 'events'; reset: boolean; events: BenchmarkEvent[] }
  | { type: 'ping' };

export type BenchmarkTaskResources = {
  avg_cpu_percent: number;
  peak_cpu_percent: number;
  avg_memory_mb: number;
  peak_memory_mb: number;
  samples: number;
};

export type BenchmarkTelemetry = {
  id: string;
  samples: BenchmarkResourceSample[];
  events: BenchmarkEvent[];
};

export type BenchmarkRunnerUpdate = {
  version: string;
  /** `ready` waits until no run is active. `failed` waits for a retry or another version. */
  state: 'downloading' | 'ready' | 'installing' | 'failed';
  error?: string;
};

export type BenchmarkStatus = {
  settings: BenchmarkSettings;
  paused: boolean;
  next_run_at: string | null;
  active: {
    id: string;
    trigger: string;
    started_at: string;
    total: number;
    done: number;
    cost_usd: number;
    targets: BenchmarkTargetProgress[];
    /** Set while nothing runs and CPA waits for quota or for the runner's machine. */
    wait: {
      reason: 'quota' | 'host';
      since: string;
      /** CPA skips the waiting tasks then. */
      deadline: string;
      retry_at: string | null;
    } | null;
    parallel: {
      running: number;
      limit: number;
      /** Why no further task starts now. */
      hold: BenchmarkHold;
      needed_mb: number;
      available_mb: number;
      cpu_percent: number;
      /** What the running tasks may still grow by; `available_mb` leaves it out. */
      reserved_mb: number;
      /** Start of the time whose average CPU use decides about the next task. */
      cpu_since: string | null;
    };
    estimate: BenchmarkEstimate | null;
  } | null;
  runner: {
    configured: boolean;
    online: boolean;
    last_seen_at: string | null;
    host: string;
    version: string;
    suite_revision: string;
    task_count: number;
    /** The runner version this CPA was built with. Empty when unknown. */
    wanted_version: string;
    /** False for runners that have to be replaced by hand. */
    self_updates: boolean;
    update: BenchmarkRunnerUpdate | null;
  };
  key: { id: string; label: string; present: boolean; active: boolean };
};

export type BenchmarkScore = { passed: number; graded: number };

export type BenchmarkCaseScore = BenchmarkScore & { case: string; invalid: number };

export type BenchmarkTargetResult = BenchmarkScore & {
  target: BenchmarkTarget;
  planned: number;
  invalid: number;
  invalid_reasons?: Record<string, number>;
  cli_versions: string[];
  cases: BenchmarkCaseScore[];
  median_agent_ms: number | null;
  avg_agent_ms: number | null;
  avg_cost_usd: number | null;
  avg_input_tokens: number | null;
  avg_cached_tokens: number | null;
  avg_output_tokens: number | null;
  avg_reasoning_tokens: number | null;
  avg_total_tokens: number | null;
  /** Scored attempts behind each average; some have no usage or no known price. */
  samples: { cost: number; time: number; usage: number };
  avg_requests: number | null;
  total_cost_usd: number;
  total_tokens: number;
};

export type BenchmarkSetState = 'running' | 'completed' | 'cancelled' | 'failed';

export type BenchmarkSet = {
  id: string;
  trigger: string;
  state: BenchmarkSetState;
  reason?: string;
  started_at: string;
  ended_at: string | null;
  suite_revision: string;
  task_count: number;
  repeats: number;
  targets: BenchmarkTargetResult[];
};

export type BenchmarkAssessment = {
  status: 'collecting' | 'normal' | 'watch' | 'drop';
  baseline: BenchmarkScore | null;
  recent: BenchmarkScore | null;
  change_percent: number | null;
  p_value: number | null;
  sets_needed?: number;
};

type BenchmarkPublicRate = { pass_rate: number; passed: number; graded: number };

export type BenchmarkPublicScore = {
  tracker: string;
  label: string;
  date: string;
  daily: BenchmarkPublicRate | null;
  weekly: BenchmarkPublicRate | null;
  monthly: BenchmarkPublicRate | null;
  baseline_rate: number | null;
  /** Average time per task on `date`; the feed has no cost or tokens. */
  avg_runtime_seconds?: number;
  status_label?: string;
  url?: string;
};

export type BenchmarkResultsResponse = {
  sets: BenchmarkSet[];
  targets: Array<{
    target: BenchmarkTarget;
    assessment: BenchmarkAssessment;
    public_label?: string;
  }>;
  public_scores: BenchmarkPublicScore[];
  public_fetched_at: string | null;
  public_error?: string;
  public_source: string;
  public_source_url: string;
  public_suite_tasks: number;
  drop_percent: number;
  /** What each task asks for, by case name; empty until a runner has connected. */
  case_titles: Record<string, string>;
};

export type BenchmarkModelOption = {
  model: string;
  harness: BenchmarkHarness;
  providers: string[];
};

export type BenchmarkUsage = {
  requests: number;
  failed_requests: number;
  input_tokens: number;
  cached_tokens: number;
  output_tokens: number;
  reasoning_tokens: number;
  total_tokens: number;
  cost_nano_usd: number | null;
  models?: string[];
  credential_ids?: string[];
};

export const BENCHMARK_FINDING_KINDS = [
  'fix_commit',
  'github',
  'web_tool',
  'download',
  'package',
] as const;

/** A way the model may have looked for the published fix. It never changes the score. */
export type BenchmarkFinding = {
  kind: (typeof BENCHMARK_FINDING_KINDS)[number];
  count: number;
  example: string;
};

export type BenchmarkLogEntry = {
  id: string;
  set_id: string;
  trigger: string;
  target: BenchmarkTarget;
  /** Empty when a target's tasks were skipped together. */
  case: string;
  repeat: number;
  try: number;
  result: 'pass' | 'fail' | 'invalid' | 'running' | 'stopped' | 'skipped';
  reason?: string;
  retried: boolean;
  /** The try ended because quota ran out, so it did not use up one of the three tries. */
  postponed: boolean;
  /** The runner's own short error text. */
  detail?: string;
  resources: BenchmarkTaskResources | null;
  /** `logs/telemetry?id=` has the full record. */
  has_telemetry: boolean;
  cli_version: string;
  session_id: string;
  started_at: string;
  ended_at: string | null;
  agent_ms: number;
  usage: BenchmarkUsage | null;
  /** Null when the transcript was not checked. */
  findings: BenchmarkFinding[] | null;
};

export type BenchmarkLogPage = {
  entries: BenchmarkLogEntry[];
  total: number;
  totals: {
    cost_usd: number;
    tokens: number;
    requests: number;
    passed: number;
    failed: number;
    invalid: number;
  };
};

export type BenchmarkLogQuery = {
  set_id?: string;
  target_id?: string;
  result?: string;
  page: number;
  page_size: number;
};
