import { resolveModelLogo } from '@/features/analytics/views/leaderboard/mascots';
import { AUTH_FILE_ICONS, getAuthFileIcon } from '@/features/authFiles/constants';
import { PROVIDER_LOGOS } from '@/features/providers/brandLogos';
import { normalizeOAuthProviderKey } from '@/utils/providerKeys';
import { TYPE_COLORS } from '@/utils/quota';

/** A node glyph: `darkSrc` replaces `src` under the dark theme when the logo needs it. */
export interface NodeLogo {
  src: string;
  darkSrc?: string;
}

/** Credential pill styling: the executor's logo and its accent colour for each theme. */
export interface CredentialBrand {
  logo: NodeLogo | null;
  tint: { light: string; dark: string } | null;
}

/** Executor names CPA reports that the shared provider maps file under another key. */
const EXECUTOR_ALIASES: Record<string, string> = {
  'gemini-cli': 'gemini',
  'gemini-interactions': 'gemini',
  'vertex-ai': 'vertex',
  opencode: 'opencode-go',
};

const compactProviderKey = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
const ICON_PROVIDER_KEYS = Object.keys(AUTH_FILE_ICONS).filter(
  (key) => key !== 'empty' && key !== 'unknown'
);
const ICON_PROVIDER_BY_COMPACT = new Map(
  ICON_PROVIDER_KEYS.map((key) => [compactProviderKey(key), key])
);

/** Resolve an OpenAI-compatible executor suffix to the provider key the Quota page uses. */
function resolveBrandProvider(provider: string): { key: string; compatible: boolean } {
  const normalized = normalizeOAuthProviderKey(provider);
  if (normalized.startsWith('openai-compatible-')) {
    const suffix = normalized.slice('openai-compatible-'.length);
    const candidate = ICON_PROVIDER_BY_COMPACT.get(compactProviderKey(suffix));
    return { key: candidate ?? normalized, compatible: !candidate };
  }
  if (normalized === 'openai' || normalized === 'openai-compatibility') {
    return { key: normalized, compatible: true };
  }
  const alias = EXECUTOR_ALIASES[normalized] ?? normalized;
  return {
    key: ICON_PROVIDER_BY_COMPACT.get(compactProviderKey(alias)) ?? alias,
    compatible: false,
  };
}

/**
 * Lab logo for a model node. Aliases such as `luna` name no family, so the upstream model the
 * credential actually ran is tried next.
 */
export const modelLogo = (requested: string, upstream = ''): NodeLogo | null =>
  resolveModelLogo(requested) ?? (upstream ? resolveModelLogo(upstream) : null);

/**
 * Logo and accent for a credential node, from the executor CPA reports for the attempt. Reuses
 * the auth-file icons and provider type colours so a credential looks the same across pages.
 */
export function credentialBrand(provider: string): CredentialBrand {
  const { key, compatible } = resolveBrandProvider(provider);
  if (compatible) {
    const { src, darkSrc } = PROVIDER_LOGOS.openaiCompatibility;
    return { logo: { src, darkSrc }, tint: null };
  }
  const light = getAuthFileIcon(key, 'light');
  const dark = getAuthFileIcon(key, 'dark');
  const colors = TYPE_COLORS[key];
  return {
    logo: !light ? null : { src: light, ...(dark && dark !== light ? { darkSrc: dark } : {}) },
    tint: colors ? { light: colors.light.text, dark: (colors.dark ?? colors.light).text } : null,
  };
}
