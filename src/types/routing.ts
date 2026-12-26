/**
 * Routing board view model.
 *
 * The board shows priority order for config API keys, OpenAI-compatible providers and credentials.
 * Without an applied custom rule, the strategy selects within the highest eligible priority tier.
 */

import type { AuthFileCooldown, AuthFileCooldownSnapshot } from './authFile';
import type { RoutingStrategy } from './visualConfig';

export type { RoutingStrategy };

export const ROUTING_STRATEGIES: readonly RoutingStrategy[] = [
  'round-robin',
  'weighted-round-robin',
  'fill-first',
  'greedy-soonest-recovery',
];

/** v8 `api-keys.<family>` lists whose keys schedule one by one. */
export const ROUTING_KEY_FAMILIES = [
  'gemini',
  'interactions',
  'codex',
  'meta',
  'xai',
  'claude',
  'vertex',
] as const;

export type RoutingKeyFamily = (typeof ROUTING_KEY_FAMILIES)[number];

export const ROUTING_COMPAT_FAMILY = 'openai-compatibility';

export type RoutingMemberKind = 'apiKey' | 'compat' | 'credential';

export type RoutingMemberLocation =
  | {
      kind: 'apiKey';
      family: RoutingKeyFamily;
      groupIndex: number;
      keyIndex: number;
      /** Identity check before writing: positions are only valid for the document they came from. */
      identity: string | null;
    }
  | {
      kind: 'compat';
      groupIndex: number;
      name: string;
      keys: { apiKey: string; proxyUrl: string }[];
    }
  | { kind: 'credential'; name: string };

/** Where a member's callable models come from. */
export type RoutingModelSource =
  /** Configured model list (alias, or name), already final. */
  | { type: 'list'; models: string[] }
  /** No configured list: CPA registers the channel's built-in models. */
  | { type: 'channel'; channel: string }
  /** Credentials: the registry's live list from `/credentials/models`. */
  | { type: 'credential'; name: string }
  /** Nothing is registered (for example an OpenAI-compatible provider without models). */
  | { type: 'none' };

export interface RoutingWeightSlot {
  /** Position of the key inside its member. */
  index: number;
  /** Absent weight: CPA runs the key as 1. */
  weight: number | null;
  /** Masked key or credential label, for display only. */
  label: string;
}

export interface RoutingMember {
  key: string;
  kind: RoutingMemberKind;
  /** Brand or credential type, for icons and labels. */
  family: string;
  name: string;
  detail: string;
  priority: number;
  weights: RoutingWeightSlot[];
  /** Keys the member schedules; a keyless OpenAI-compatible provider still schedules one. */
  keyCount: number;
  disabled: boolean;
  /** Runtime-only credentials have no file to store a priority in. */
  locked: boolean;
  prefix: string;
  excludedModels: string[];
  modelSource: RoutingModelSource;
  /** Credentials only. */
  unavailable: boolean;
  cooldowns: AuthFileCooldownSnapshot | null;
  location: RoutingMemberLocation;
}

export interface RoutingSettings {
  strategy: RoutingStrategy;
  sessionAffinity: boolean;
  requestRetry: number;
  /** 0 tries every available credential. */
  maxRetryCredentials: number;
}

export interface RoutingBoard {
  members: RoutingMember[];
  settings: RoutingSettings;
  forceModelPrefix: boolean;
}

export interface RoutingTier {
  /** Stable while members move, so a tier keeps its identity. */
  id: string;
  memberKeys: string[];
}

export interface RoutingDraft {
  /** Highest priority first. */
  tiers: RoutingTier[];
  /** Per member key, one entry per weight slot. */
  weights: Record<string, (number | null)[]>;
  settings: RoutingSettings;
}

/** A dragged member lands in a tier as a peer, or in the gap before tier `index`. */
export type RoutingDropTarget = { kind: 'tier'; tierId: string } | { kind: 'gap'; index: number };

/** Known model lists, filled in as they load. */
export interface RoutingModelCatalog {
  channels: Record<string, string[] | null>;
  credentials: Record<string, string[] | null>;
}

export type RoutingChange =
  | { kind: 'priority'; memberKey: string; from: number; to: number }
  | { kind: 'weight'; memberKey: string; index: number; from: number | null; to: number | null }
  | {
      kind: 'setting';
      field: keyof RoutingSettings;
      from: RoutingSettings[keyof RoutingSettings];
      to: RoutingSettings[keyof RoutingSettings];
    };

export interface RoutingPlan {
  changes: RoutingChange[];
  priorities: Record<string, number>;
  weights: Record<string, Partial<Record<number, number | null>>>;
  settings: Partial<RoutingSettings>;
}

export type RouteMemberState =
  'serving' | 'excluded' | 'cooling' | 'blocked' | 'unknown' | 'ineligible' | 'disabled';

export type RouteTierState = 'active' | 'standby' | 'skipped' | 'cooling' | 'unknown';

export interface RouteMember {
  key: string;
  state: RouteMemberState;
  /** Share of the tier's traffic in percent; null when the strategy has no fixed split. */
  share: number | null;
}

export interface RouteTier {
  tierId: string;
  state: RouteTierState;
  members: RouteMember[];
}

export interface RoutePreview {
  tiers: RouteTier[];
  hasActive: boolean;
}

/**
 * Rule-based routing contracts shared by the Config → Routing tab and the
 * analytics Event details "Routing decision" section. Mirrors the CPA Go
 * package sdk/cliproxy/routing (contract.go) and config routing.rules schema.
 */

/** A leaf comparison: exactly one operator is set. */
export type RoutingMatch = {
  is?: string;
  match?: string;
  regex?: string;
  in?: string[];
};

export type RoutingHeaderMatch = RoutingMatch & { name: string };

/** A condition node: exactly one key is set. */
export type RoutingCondition = {
  all?: RoutingCondition[];
  any?: RoutingCondition[];
  not?: RoutingCondition;
  model?: RoutingMatch;
  'api-key'?: RoutingMatch;
  client?: RoutingMatch;
  header?: RoutingHeaderMatch;
};

/** One routing.rules[] entry as stored in config.yaml (kebab-case keys). */
export type RoutingRule = {
  name?: string;
  enabled?: boolean;
  when?: RoutingCondition;
  'route-to': string[];
};

export type RoutingGateReason =
  | 'disabled'
  | 'cooldown'
  | 'quota'
  | 'unauthorized'
  | 'unsupported'
  | 'retry_limit'
  | 'tried'
  | 'weight'
  | 'reserve'
  | 'load_limit'
  | 'policy'
  /** Rejected by a rule, not the gate; see RoutingRuleTrace.rejects. */
  | 'rule'
  | 'pinned'
  | 'gone';

export type RoutingRuleStatus = 'applied' | 'overridden' | 'fell_through';

/** `refused`: an absolute (ASA) binding exists but its credential cannot serve; no failover. */
export type RoutingAffinityState = 'off' | 'none' | 'new' | 'kept' | 'broken' | 'held' | 'refused';

export type RoutingDecidedBy =
  'strategy' | 'affinity' | 'pin' | 'plugin' | 'credits' | 'home' | 'none';

export type RoutingTraceCandidate = {
  /** Auth.ID in dry-run responses; CPAUK credential_id pseudonym in analytics events. */
  id: string;
  provider?: string;
  priority?: number;
  /** Absent when the credential passed the routing gate. */
  gate?: RoutingGateReason;
  /** Unix ms when a cooldown/quota gate is expected to clear. */
  until_ms?: number;
  /** Resolved from currently loaded credentials; empty when unknown. */
  label?: string;
  /**
   * Dry runs only, on the affinity-bound candidate: its CPAUK credential_id pseudonym, so a
   * binding link can find that credential's attempt among analytics events.
   */
  analytics_id?: string;
};

export type RoutingRuleTrace = {
  /** Config index of the rule (0-based), or -1 for a built-in rule. */
  index: number;
  /** Set on rules CPA adds itself. */
  builtin?: 'benchmark';
  name?: string;
  /** One-line rendering of the rule's condition, e.g. model match "claude-opus-*" and api-key in [research]. */
  condition?: string;
  /** Candidate indexes of the rule's route-to credentials. */
  targets: number[];
  /** Candidate indexes the rule rules out; stronger layers cannot override this. */
  rejects?: number[];
  status: RoutingRuleStatus;
};

/** Explains one credential selection. All cross references are indexes into candidates. */
export type RoutingTrace = {
  version: number;
  mode: 'local' | 'home' | 'dry_run';
  retry_round: number;
  selection: number;
  strategy?: string;
  decided_by: RoutingDecidedBy;
  candidates: RoutingTraceCandidate[];
  rules?: {
    matched: RoutingRuleTrace[];
    /** Config index of the applied rule, or -1. */
    applied: number;
    pool?: number[];
  };
  /** Strategy input: highest eligible priority tier or the applied custom rule pool. */
  tier?: { priority: number; pool: number[]; rule_pool?: boolean };
  affinity?: RoutingAffinityStep;
  /** Selected candidate index, or -1. */
  pick: number;
  /** Dry runs only: false when the strategy pick could not be predicted. */
  pick_predicted?: boolean;
  /** Why the built-in strategy wanted a credential; absent on older events and plugin picks. */
  strategy_step?: RoutingStrategyStep;
  error?: string;
};

export type RoutingAffinityStep = {
  state: RoutingAffinityState;
  /** Absolute session affinity (ASA) governed the request in place of session affinity. */
  absolute?: boolean;
  /** Previously bound candidate, or -1. */
  bound: number;
  age_ms?: number;
  /** Unix ms when the binding to `bound` was created. */
  bound_at_ms?: number;
  /** Proxy request ID (32 lowercase hex) whose selection created the binding. */
  bound_request_id?: string;
};

/** One pool candidate's standing in the strategy. GSR factor fields may be dropped from stored traces. */
export type RoutingStrategyWeight = {
  /** Candidate index. */
  index: number;
  /** Long-run fraction of picks while the pool stays unchanged (0..1); not a random draw. */
  share: number;
  /** Effective smooth-weighted weight (WRR and GSR). */
  weight?: number;
  /** Accumulated smooth-weighted credit before this pick; highest credit + weight is wanted. */
  credit: number;
  config_weight?: number;
  recovery_at_ms?: number;
  recovery_source?: string;
  delay_ms?: number;
  decay?: number;
  base_weight?: number;
  tier?: string;
  tier_multiplier?: number;
  tier_source?: string;
  remaining_quota_fraction?: number;
};

export type RoutingStrategyStep = {
  /** Algorithm that ranked the pool; differs from `strategy` when GSR falls back. */
  applied: string;
  fallback?: string;
  half_life_ms?: number;
  /** Candidate the round-robin cursor picked previously, or -1. */
  last: number;
  /** Candidate the strategy picked (live) or would pick next (dry run), or -1. */
  wanted: number;
  weights: RoutingStrategyWeight[];
  /** Predicted upcoming picks starting with `wanted`. Dry runs only. */
  next?: number[];
};

/** GET /v8/management/routing/credentials */
export type RoutingCredential = {
  id: string;
  label: string;
  /** Configured API-key entry name; absent on OAuth credentials and older servers. */
  name?: string;
  /** The key's own label when `name` replaced it as `label`; tells keys in one entry apart. */
  keyLabel?: string;
  /** Non-secret auth lifecycle status; absent on older servers. */
  status?: string;
  provider: string;
  kind: 'oauth' | 'api-key';
  priority: number;
  weight: number;
  disabled: boolean;
  prefix?: string;
  /** Unexpired cooldown timers from the live registry; empty means none are active. */
  cooldowns?: AuthFileCooldown[];
  /** Secret-free health and identity context; absent on older servers. */
  detail?: RoutingCredentialDetail;
};

/** What an operator needs to judge a credential without opening Auth Files. */
export type RoutingCredentialDetail = {
  /** OAuth account email. API-key credentials never carry one. */
  account?: string;
  /** Upstream endpoint for API-key credentials. */
  baseUrl?: string;
  /** Sanitized upstream or refresh failure text. */
  statusMessage?: string;
  unavailable: boolean;
  nextRetryAfter?: string;
  errorCode?: string;
  /** Sanitized last upstream error; explains an error after the status message clears. */
  errorMessage?: string;
  errorHttpStatus?: number;
  quotaExceeded: boolean;
  quotaReason?: string;
  requiresSignIn: boolean;
  lastRefresh?: string;
  success: number;
  failed: number;
};

export type RoutingCredentialsResponse = {
  home_mode: boolean;
  credentials: RoutingCredential[];
  client_types: string[];
};

/** POST /v8/management/routing/dry-run */
export type RoutingDryRunRequest = {
  model: string;
  /** Configured label, full key ID, or raw client-key secret. */
  api_key?: string;
  client_type?: string;
  headers?: Record<string, string>;
  session_id?: string;
  /** Simulate a WebSocket client: Codex/xAI then prefer websocket-capable credentials. */
  downstream_websocket?: boolean;
  /** Draft rules; omitted to use the saved rules. */
  rules?: RoutingRule[];
};

export type RoutingDryRunResult = {
  body: string | null;
  retryAfter: number | null;
  credential: { id: string; label: string } | null;
  status: number | null;
  success: boolean | null;
  errorClass: string | null;
};

export type RoutingDryRunResponse = {
  result: RoutingDryRunResult | null;
  trace: RoutingTrace;
  warnings: string[];
};
