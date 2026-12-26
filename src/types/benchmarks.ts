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
  concurrency: number;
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
  passed: number;
  failed: number;
  invalid: number;
  /** The part of `invalid` given up because no credential was usable. */
  skipped: number;
};

export type BenchmarkStatus = {
  settings: BenchmarkSettings;
  paused: boolean;
  next_run_at: string | null;
  active: {
    id: string;
    trigger: string;
    started_at: string;
    current_target: string;
    total: number;
    done: number;
    cost_usd: number;
    targets: BenchmarkTargetProgress[];
  } | null;
  runner: {
    configured: boolean;
    online: boolean;
    last_seen_at: string | null;
    host: string;
    version: string;
    suite_revision: string;
    task_count: number;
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
  cli_version: string;
  session_id: string;
  started_at: string;
  ended_at: string | null;
  agent_ms: number;
  usage: BenchmarkUsage | null;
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
