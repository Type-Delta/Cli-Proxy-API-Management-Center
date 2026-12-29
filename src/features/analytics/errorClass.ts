export type ErrorClassInfo = {
  category: string;
  subclass: string;
  normalized: string;
  explanation: string;
};

type ErrorClassTranslator = (key: string, options?: { defaultValue?: string }) => string;

const LEGACY: Record<string, string> = {
  rate_limited: 'provider.overloaded',
  upstream_unavailable: 'provider.unavailable',
  upstream_rejected: 'provider.other',
  transport_failure: 'cpa.network',
  auth_unavailable: 'cached.other',
};

const EXPLANATIONS: Record<string, string> = {
  'client.invalid_api_key': 'The client did not send a valid CPA API key.',
  'client.invalid_request': 'The request was malformed or incomplete.',
  'client.unsupported_parameter':
    'The request used a parameter or feature the model does not support.',
  'client.context_length': "The prompt was longer than the model's context window.",
  'client.payload_too_large': 'The request was larger than the size limit.',
  'client.model_not_found': 'The client asked for a model that CPA does not serve.',
  'client.content_policy': 'The content was refused by a safety or content policy.',
  'client.not_found': 'The client asked for something that does not exist.',
  'client.safeguard_rejected':
    "CPA's safeguard blocked the request because its format did not match a supported client. Nothing was sent to the provider.",
  'client.policy_denied':
    'CPA blocked the request because of a local key or endpoint policy. Nothing was sent to the provider.',
  'client.key_limit_reached': 'The API key reached the usage limit set for it in CPA.',
  'cpa.safeguard_failed':
    "CPA's safeguard could not check the request, usually because its reference capture is missing. Nothing was sent to the provider.",
  'cpa.credential_unavailable': 'CPA had no enabled credential that could serve the request.',
  'cpa.network': 'CPA could not reach the provider because of a network or proxy problem.',
  'cpa.upstream_request_invalid': 'CPA sent a request that the provider could not accept.',
  'cpa.interrupted': 'The request was cancelled before the provider answered.',
  'cpa.internal': 'Something went wrong inside CPA.',
  'provider.overloaded': 'The provider was out of capacity or cut the response off partway.',
  'provider.quota_exhausted': 'The account ran out of quota or balance with the provider.',
  'provider.rate_limited': 'The account sent requests faster than the provider allows.',
  'provider.auth_rejected':
    'The provider refused the credential. It may be expired, revoked or not allowed.',
  'provider.service_denied':
    'The provider denied service to this account, organization, plan or region.',
  'provider.unavailable': 'The provider had a server error.',
  'provider.timeout': 'The provider took too long to answer.',
  'provider.connection': 'The connection to the provider was lost.',
  'provider.model_unavailable': 'The provider does not offer this model to the account.',
  'provider.other': 'The provider failed for a reason CPA does not recognize.',
  'cached.quota_exhausted':
    'CPA did not contact the provider because the quota had recently run out.',
  'cached.overloaded': 'CPA did not contact the provider because it was recently overloaded.',
  'cached.rate_limited':
    'CPA did not contact the provider because it had recently limited the request rate.',
  'cached.auth_rejected':
    'CPA did not contact the provider because it had recently refused the credential.',
  'cached.service_denied':
    'CPA did not contact the provider because it had recently denied service to the account or organization.',
  'cached.unavailable':
    'CPA did not contact the provider because it had recently returned a server error.',
  'cached.timeout':
    'CPA did not contact the provider because recent requests to it timed out.',
  'cached.model_unavailable':
    'CPA did not contact the provider because the model was recently reported unavailable.',
  'cached.credential_unavailable':
    'CPA did not contact the provider because every matching credential was still paused.',
  'cached.other': 'CPA did not contact the provider because of a recent failure.',
};

const title = (value: string) =>
  value.replace(/[_-]+/g, ' ').replace(/\b\w/g, (char) => char.toUpperCase());

export function normalizeErrorClass(value: string | null | undefined): string {
  const raw = value?.trim() ?? '';
  return LEGACY[raw] ?? raw;
}

export function errorClassInfo(value: string | null | undefined): ErrorClassInfo | null {
  const normalized = normalizeErrorClass(value);
  if (!normalized) return null;
  const separator = normalized.indexOf('.');
  const category = separator > 0 ? normalized.slice(0, separator) : 'legacy';
  const subclass = separator > 0 ? normalized.slice(separator + 1) : normalized;
  return {
    category,
    subclass,
    normalized,
    explanation:
      EXPLANATIONS[normalized] ??
      (category === 'cached'
        ? 'CPA replayed a stored failure without contacting the provider.'
        : category === 'client'
          ? 'The client request caused the failure before provider work.'
          : category === 'cpa'
            ? 'CPA caused the failure before or during provider work.'
            : category === 'provider'
              ? 'The provider caused the failure.'
              : 'The failure class came from an older analytics record.'),
  };
}

export function formatErrorClass(value: string | null | undefined): string {
  const info = errorClassInfo(value);
  return info ? `${title(info.category)} · ${title(info.subclass)}` : '—';
}

/** The class without its category, for places that show the category as an icon or already imply it. */
export function errorSubclassLabel(
  value: string | null | undefined,
  t?: ErrorClassTranslator
): string {
  const info = errorClassInfo(value);
  if (!info) return '—';
  const fallback = title(info.subclass);
  return t ? t(`analytics.error_classes.${info.normalized}`, { defaultValue: fallback }) : fallback;
}

export function errorClassLabel(
  value: string | null | undefined,
  t?: ErrorClassTranslator
): string {
  const info = errorClassInfo(value);
  if (!info) return '—';
  return `${errorClassCategoryLabel(info.category, t)} · ${errorSubclassLabel(value, t)}`;
}

export function errorClassCategoryLabel(category: string, t?: ErrorClassTranslator): string {
  const fallback = title(category);
  return t ? t(`analytics.error_categories.${category}`, { defaultValue: fallback }) : fallback;
}

export function errorClassExplanation(
  value: string | null | undefined,
  t?: ErrorClassTranslator
): string {
  const info = errorClassInfo(value);
  if (!info) return '';
  return t
    ? t(`analytics.error_explanations.${info.normalized}`, { defaultValue: info.explanation })
    : info.explanation;
}

export function errorClassCategory(value: string | null | undefined): string {
  return errorClassInfo(value)?.category ?? '';
}

/** Each category keeps this color and its `ErrorClassIcon` everywhere in the panel. */
export function errorClassColor(category: string): string {
  switch (category) {
    case 'client':
      return 'var(--amber-color)';
    case 'cpa':
      return 'var(--viz-cat-3)';
    case 'provider':
      return 'var(--viz-failure)';
    case 'cached':
      return 'var(--text-tertiary)';
    default:
      return 'var(--text-secondary)';
  }
}

export function errorClassMatchesFilter(value: string | null | undefined, filter: string): boolean {
  if (!filter) return true;
  const info = errorClassInfo(value);
  return Boolean(info && (filter === info.category || filter === info.normalized));
}
