import type { RoutingCredential } from '@/types/routing';
import type { VisualConfigValues } from '@/types/visualConfig';

export const ROUTING_RULE_FIELDS = [
  'routingStrategy',
  'routingRules',
  'routingSessionAffinity',
  'routingAbsoluteSessionAffinity',
  'routingAbsoluteSessionAffinityTargets',
  'routingSessionAffinityTTL',
  'sessionAffinityRebindOn',
  'routingSessionAffinitySubagents',
  'forceModelPrefix',
] as const satisfies readonly (keyof VisualConfigValues)[];

/** Restrict the standalone draft to controls owned by the Rules tab. */
export function routingRulesChanges(
  patch: Partial<VisualConfigValues>
): Partial<VisualConfigValues> {
  return Object.fromEntries(
    ROUTING_RULE_FIELDS.filter((key) => Object.prototype.hasOwnProperty.call(patch, key)).map(
      (key) => [key, patch[key]]
    )
  );
}

/** Fixed visual state shown by the priority-tier dot. */
export type RoutingCredentialState = 'disabled' | 'error' | 'cooling' | 'usable';

/** Translation keys for each priority-tier chip state. */
export const CREDENTIAL_STATE_KEYS: Record<RoutingCredentialState, string> = {
  disabled: 'config_management.visual.sections.routing.gate_disabled',
  error: 'config_management.visual.sections.routing.credential_error',
  cooling: 'config_management.visual.sections.routing.gate_cooldown',
  usable: 'config_management.visual.sections.routing.credential_usable',
};

/** Disabled wins over an auth error, which wins over a live cooldown. */
export function routingCredentialState(credential: RoutingCredential): RoutingCredentialState {
  if (credential.disabled) return 'disabled';
  if (credential.status?.trim().toLowerCase() === 'error') return 'error';
  if ((credential.cooldowns?.length ?? 0) > 0) return 'cooling';
  return 'usable';
}

export function groupPriorityTiers(credentials: RoutingCredential[]) {
  const groups = new Map<number, RoutingCredential[]>();
  for (const credential of credentials) {
    const group = groups.get(credential.priority) ?? [];
    group.push(credential);
    groups.set(credential.priority, group);
  }
  return [...groups]
    .sort(([a], [b]) => b - a)
    .map(([priority, members]) => ({ priority, members }));
}

/**
 * Upstream failures often arrive as a JSON body; show its human message
 * (`error.message`, `message`, or `error` as text) and keep any other text as is.
 */
export function readableCredentialMessage(raw: string | undefined): string {
  const text = raw?.trim() ?? '';
  if (!text.startsWith('{')) return text;
  try {
    const body: unknown = JSON.parse(text);
    if (!body || typeof body !== 'object') return text;
    const record = body as Record<string, unknown>;
    const error = record.error;
    const nested =
      error && typeof error === 'object' ? (error as Record<string, unknown>).message : undefined;
    const message = [nested, record.message, error].find(
      (value): value is string => typeof value === 'string' && value.trim() !== ''
    );
    return message?.trim() ?? text;
  } catch {
    return text;
  }
}
