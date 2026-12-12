import type { AuthFileItem } from '@/types';
import { normalizeProviderKey } from './constants';

/**
 * Router state another page passes to `/auth-files` to open it filtered to one credential.
 * It travels in history state rather than the URL so credential file names stay out of links.
 */
export type AuthFilesFocusState = { authFilesFocus: { name: string; type: string } };

export function authFilesFocusState(file: AuthFileItem): AuthFilesFocusState {
  return {
    authFilesFocus: {
      name: file.name,
      type: normalizeProviderKey(String(file.type ?? file.provider ?? '')),
    },
  };
}

/** Reads a focus request from router state; anything else yields null. */
export function readAuthFilesFocus(state: unknown): AuthFilesFocusState['authFilesFocus'] | null {
  if (!state || typeof state !== 'object') return null;
  const focus = (state as Record<string, unknown>).authFilesFocus;
  if (!focus || typeof focus !== 'object') return null;
  const { name, type } = focus as Record<string, unknown>;
  if (typeof name !== 'string' || !name.trim()) return null;
  return { name: name.trim(), type: typeof type === 'string' ? normalizeProviderKey(type) : '' };
}
