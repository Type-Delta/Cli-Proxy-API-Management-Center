import { describe, expect, test } from 'bun:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import i18n from '@/i18n';
import { ModelAliasesCard } from '@/features/analytics/views/ModelAliases';

describe('model aliases card', () => {
  test('lists each alias with its target and provider scope', async () => {
    await i18n.changeLanguage('en');
    const html = renderToStaticMarkup(
      createElement(ModelAliasesCard, {
        aliases: [
          { pattern: 'deepseek-v4.1-flash*', target: 'deepseek-v4.1-flash' },
          { provider: 'opendesign', pattern: 'glm-*-eco', target: 'glm-5.3' },
        ],
        knownModels: [
          { provider: 'opendesign', model: 'deepseek-v4.1-flash' },
          { provider: 'opendesign', model: 'deepseek-v4.1-flash-eco' },
          { provider: 'other', model: 'deepseek-v4.1-flash-lite' },
        ],
        saving: false,
        onSave: async () => true,
      })
    );
    expect(html).toContain('deepseek-v4.1-flash*');
    expect(html).toContain('glm-*-eco');
    expect(html).toContain('Any provider');
    expect(html).toContain('opendesign');
    expect(html).toContain('deepseek-v4.1-flash</span>');
  });

  test('explains aliases when none exist', async () => {
    await i18n.changeLanguage('en');
    const html = renderToStaticMarkup(
      createElement(ModelAliasesCard, {
        aliases: [],
        knownModels: [],
        saving: false,
        onSave: async () => true,
      })
    );
    expect(html).toContain('No model aliases');
    expect(html).toContain('deepseek-v4.1-flash-* recorded as deepseek-v4.1-flash');
  });
});
