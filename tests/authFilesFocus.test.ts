import { describe, expect, test } from 'bun:test';
import { authFilesFocusState, readAuthFilesFocus } from '@/features/authFiles/focusCredential';
import type { AuthFileItem } from '@/types';

describe('opening Auth Files focused on one credential', () => {
  test('carries the file name and normalized provider type in router state', () => {
    const state = authFilesFocusState({ name: 'codex-dave.json', type: 'Codex' } as AuthFileItem);
    expect(readAuthFilesFocus(state)).toEqual({ name: 'codex-dave.json', type: 'codex' });
  });

  test('falls back to the provider field when a file has no type', () => {
    const state = authFilesFocusState({ name: 'z.json', provider: 'zai' } as AuthFileItem);
    expect(readAuthFilesFocus(state)?.type).toBe('zai');
  });

  test('ignores unrelated or malformed router state', () => {
    expect(readAuthFilesFocus(null)).toBeNull();
    expect(readAuthFilesFocus({ from: '/quota' })).toBeNull();
    expect(readAuthFilesFocus({ authFilesFocus: { name: '  ' } })).toBeNull();
    expect(readAuthFilesFocus({ authFilesFocus: { name: 'a.json', type: 7 } })).toEqual({
      name: 'a.json',
      type: '',
    });
  });
});
