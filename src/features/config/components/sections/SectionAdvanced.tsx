import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import { Collapsible } from '@/components/ui/Collapsible';
import {
  LiteralReplacementEditor,
  PatternReplacementEditor,
} from '@/components/providers/SensitiveReplacementEditor';
import type { PluginStoreAuthRule } from '@/types/visualConfig';
import { CONFIG_TAB_ICONS, SECTION_INDEX_LABELS } from '../../constants';
import type { ConfigSectionProps } from '../../types';
import { SectionCard } from '../SectionCard';
import {
  BlockSetting,
  FieldStack,
  SettingCell,
  SettingList,
  TextSetting,
  ToggleSetting,
} from '../fields/FieldPrimitives';
import { PluginStoreAuthEditor } from '../blocks/PluginStoreAuthEditor';
import { StringListEditor } from '../blocks/StringListEditor';
import { getValidationMessage } from '../blocks/shared';
import { SectionOAuthBehavior } from './SectionOAuthBehavior';
import { OAuthReferenceCapture } from '../OAuthReferenceCapture';

const Icon = CONFIG_TAB_ICONS.advanced;

/** Advanced settings for plugins, provider filters, signature caching, and header defaults. */
export function SectionAdvanced({
  values,
  validationErrors,
  disabled,
  animateIn,
  onChange,
}: ConfigSectionProps) {
  const { t } = useTranslation();

  const handlePluginStoreSourcesChange = useCallback(
    (pluginStoreSources: string[]) => onChange({ pluginStoreSources }),
    [onChange]
  );
  const handlePluginStoreAuthChange = useCallback(
    (pluginStoreAuth: PluginStoreAuthRule[]) => onChange({ pluginStoreAuth }),
    [onChange]
  );
  const handleAntigravitySensitiveWordsChange = useCallback(
    (antigravitySensitiveWords: string[]) => onChange({ antigravitySensitiveWords }),
    [onChange]
  );
  const handleDevinSensitiveWordsChange = useCallback(
    (devinSensitiveWords: string[]) => onChange({ devinSensitiveWords }),
    [onChange]
  );

  return (
    <SectionCard
      indexLabel={SECTION_INDEX_LABELS.advanced}
      icon={<Icon size={16} />}
      title={t('config_management.visual.sections.advanced.title')}
      animateIn={animateIn}
    >
      {/* 系统页「更新模型目录」旁的链接深链到 modelCatalog；这里是三个来源唯一的编辑处。 */}
      <SettingList
        title={t('config_management.visual.additions.modelCatalogs.title')}
        description={t('config_management.visual.additions.modelCatalogs.hint')}
      >
        <TextSetting
          fieldId="modelCatalog"
          size="lg"
          label={t('config_management.visual.additions.modelCatalogs.general')}
          placeholder={t('config_management.visual.additions.modelCatalogs.placeholder')}
          value={values.modelCatalog}
          onChange={(modelCatalog) => onChange({ modelCatalog })}
          disabled={disabled}
          error={getValidationMessage(t, validationErrors?.modelCatalog)}
        />
        <TextSetting
          fieldId="codexModelCatalog"
          size="lg"
          label={t('config_management.visual.additions.modelCatalogs.codex')}
          placeholder={t('config_management.visual.additions.modelCatalogs.placeholder')}
          value={values.codexModelCatalog}
          onChange={(codexModelCatalog) => onChange({ codexModelCatalog })}
          disabled={disabled}
          error={getValidationMessage(t, validationErrors?.codexModelCatalog)}
        />
        <TextSetting
          fieldId="codexModelPrompt"
          size="lg"
          label={t('config_management.visual.additions.modelCatalogs.codex_prompt')}
          placeholder={t('config_management.visual.additions.modelCatalogs.placeholder')}
          value={values.codexModelPrompt}
          onChange={(codexModelPrompt) => onChange({ codexModelPrompt })}
          disabled={disabled}
          error={getValidationMessage(t, validationErrors?.codexModelPrompt)}
        />
        <TextSetting
          fieldId="devinModelCatalog"
          size="lg"
          label={t('config_management.visual.additions.modelCatalogs.devin')}
          placeholder={t('config_management.visual.additions.modelCatalogs.placeholder')}
          value={values.devinModelCatalog}
          onChange={(devinModelCatalog) => onChange({ devinModelCatalog })}
          disabled={disabled}
          error={getValidationMessage(t, validationErrors?.devinModelCatalog)}
        />
      </SettingList>

      <SectionOAuthBehavior
        values={values}
        validationErrors={validationErrors}
        disabled={disabled}
        onChange={onChange}
      />

      <Collapsible
        label={t('config_management.visual.sections.advanced.plugins_title')}
        defaultOpen={false}
      >
        <FieldStack>
          <SettingList>
            <ToggleSetting
              fieldId="pluginsEnabled"
              label={t('config_management.visual.sections.system.plugins_enabled')}
              description={t('config_management.visual.sections.system.plugins_enabled_desc')}
              checked={values.pluginsEnabled}
              disabled={disabled}
              onChange={(pluginsEnabled) => onChange({ pluginsEnabled })}
            />
          </SettingList>

          <SettingList
            title={t('config_management.visual.sections.system.plugin_store_sources')}
            description={t('config_management.visual.sections.system.plugin_store_sources_desc')}
          >
            <BlockSetting
              fieldId="pluginStoreSources"
              label={t('config_management.visual.sections.system.plugin_store_sources_label')}
            >
              <StringListEditor
                value={values.pluginStoreSources}
                disabled={disabled}
                placeholder={t(
                  'config_management.visual.sections.system.plugin_store_sources_placeholder'
                )}
                inputAriaLabel={t(
                  'config_management.visual.sections.system.plugin_store_sources_label'
                )}
                onChange={handlePluginStoreSourcesChange}
              />
            </BlockSetting>
          </SettingList>

          <SettingList
            title={t('config_management.visual.sections.system.plugin_store_auth')}
            // Keep the env-variable-only credential warning visible under the group title.
            description={t('config_management.visual.sections.system.plugin_store_auth_hint')}
            keepDescriptionVisible
          >
            <SettingCell fieldId="pluginStoreAuth">
              <PluginStoreAuthEditor
                value={values.pluginStoreAuth}
                disabled={disabled}
                onChange={handlePluginStoreAuthChange}
              />
            </SettingCell>
          </SettingList>
        </FieldStack>
      </Collapsible>

      <Collapsible
        label={t('config_management.visual.sections.advanced.antigravity_title')}
        defaultOpen={false}
      >
        <FieldStack>
          <SettingList>
            <ToggleSetting
              fieldId="quotaAntigravityCredits"
              label={t('config_management.visual.sections.advanced.antigravity_credits')}
              checked={values.quotaAntigravityCredits}
              disabled={disabled}
              onChange={(quotaAntigravityCredits) => onChange({ quotaAntigravityCredits })}
            />
            <ToggleSetting
              fieldId="antigravityOauthSafeguard"
              label={t('config_management.visual.sections.advanced.antigravity_oauth_safeguard')}
              description={t(
                'config_management.visual.sections.advanced.antigravity_oauth_safeguard_desc',
                {
                  defaultValue:
                    'CPA uses a consumer Antigravity OAuth credential to capture a private CLI reference and checks for updates every 24 hours. A failed update keeps the previous reference. Direct OAuth inference is blocked until a valid reference is available. When enabled, its private reference action appears below this setting.',
                }
              )}
              checked={values.antigravityOauthSafeguard}
              disabled={disabled}
              onChange={(antigravityOauthSafeguard) => onChange({ antigravityOauthSafeguard })}
            />
            {values.antigravityOauthSafeguard ? (
              <BlockSetting
                fieldId="antigravityOauthSafeguardCapture"
                keepDescriptionVisible
                label={t(
                  'config_management.visual.sections.advanced.antigravity_oauth_safeguard_capture_label',
                  { defaultValue: 'OAuth safeguard private reference' }
                )}
                description={t(
                  'config_management.visual.sections.advanced.antigravity_oauth_safeguard_capture_desc',
                  {
                    defaultValue:
                      'This action is part of Antigravity OAuth Safeguard. Re-run the private reference capture when the reference is missing, stale, or a harness is being rejected.',
                  }
                )}
              >
                <OAuthReferenceCapture
                  provider="antigravity"
                  disabled={disabled}
                  buttonLabel={t(
                    'config_management.visual.sections.advanced.antigravity_oauth_safeguard_capture_button',
                    { defaultValue: 'Re-run safeguard capture' }
                  )}
                  completeLabel={t(
                    'config_management.visual.sections.advanced.antigravity_oauth_safeguard_capture_complete',
                    { defaultValue: 'Safeguard capture completed' }
                  )}
                  failedLabel={t(
                    'config_management.visual.sections.advanced.antigravity_oauth_safeguard_capture_failed',
                    { defaultValue: 'Safeguard capture failed' }
                  )}
                />
              </BlockSetting>
            ) : null}
            <ToggleSetting
              fieldId="antigravityOauthSafeguardAllowGeminiSdk"
              label={t(
                'config_management.visual.sections.advanced.antigravity_oauth_safeguard_gemini_sdk'
              )}
              description={t(
                'config_management.visual.sections.advanced.antigravity_oauth_safeguard_gemini_sdk_desc'
              )}
              checked={values.antigravityOauthSafeguardAllowGeminiSdk}
              disabled={disabled}
              onChange={(antigravityOauthSafeguardAllowGeminiSdk) =>
                onChange({ antigravityOauthSafeguardAllowGeminiSdk })
              }
            />
            <BlockSetting
              fieldId="antigravityOauthSafeguardClientIdentities"
              keepDescriptionVisible
              label={t(
                'config_management.visual.sections.headers.oauth_safeguard_client_identities'
              )}
              description={t(
                'config_management.visual.sections.advanced.antigravity_oauth_safeguard_client_identities_desc'
              )}
            >
              <StringListEditor
                value={values.antigravityOauthSafeguardClientIdentities}
                disabled={disabled}
                placeholder="partner-app"
                inputAriaLabel={t(
                  'config_management.visual.sections.headers.oauth_safeguard_client_identities'
                )}
                onChange={(antigravityOauthSafeguardClientIdentities) =>
                  onChange({ antigravityOauthSafeguardClientIdentities })
                }
              />
            </BlockSetting>
          </SettingList>
          <SettingList
            title={t('config_management.visual.sections.system.antigravity_sensitive_words')}
          >
            {/* This single-row group uses one InfoTip for both purpose and input format. */}
            <BlockSetting
              fieldId="antigravitySensitiveWords"
              label={t(
                'config_management.visual.sections.system.antigravity_sensitive_words_label'
              )}
              description={
                <>
                  {t('config_management.visual.sections.system.antigravity_sensitive_words_desc')}
                  <br />
                  {t('config_management.visual.sections.system.antigravity_sensitive_words_hint')}
                </>
              }
            >
              <StringListEditor
                value={values.antigravitySensitiveWords}
                disabled={disabled}
                placeholder={t(
                  'config_management.visual.sections.system.antigravity_sensitive_words_placeholder'
                )}
                inputAriaLabel={t(
                  'config_management.visual.sections.system.antigravity_sensitive_words_label'
                )}
                onChange={handleAntigravitySensitiveWordsChange}
              />
            </BlockSetting>
          </SettingList>

          <SettingList title={t('sensitive_replacements.group_title')}>
            <BlockSetting
              fieldId="antigravitySensitiveWordsReplace"
              label={t('sensitive_replacements.literal_title')}
              description={t('sensitive_replacements.literal_hint')}
            >
              {({ describedBy }) => (
                <LiteralReplacementEditor
                  value={values.antigravitySensitiveWordsReplace}
                  onChange={(antigravitySensitiveWordsReplace) =>
                    onChange({ antigravitySensitiveWordsReplace })
                  }
                  disabled={disabled}
                  describedBy={describedBy}
                />
              )}
            </BlockSetting>
            {/* Keep ordering and invalid-pattern behavior visible to prevent incorrect configuration. */}
            <BlockSetting
              fieldId="antigravitySensitivePatternsReplace"
              label={t('sensitive_replacements.pattern_title')}
              description={t('sensitive_replacements.pattern_hint')}
              keepDescriptionVisible
            >
              {({ describedBy }) => (
                <PatternReplacementEditor
                  value={values.antigravitySensitivePatternsReplace}
                  onChange={(antigravitySensitivePatternsReplace) =>
                    onChange({ antigravitySensitivePatternsReplace })
                  }
                  disabled={disabled}
                  describedBy={describedBy}
                />
              )}
            </BlockSetting>
          </SettingList>

          <SettingList title={t('config_management.visual.sections.advanced.signature_title')}>
            <ToggleSetting
              fieldId="antigravitySignatureCacheEnabled"
              label={t('config_management.visual.sections.system.antigravity_signature_cache')}
              description={t(
                'config_management.visual.sections.system.antigravity_signature_cache_desc'
              )}
              checked={values.antigravitySignatureCacheEnabled}
              disabled={disabled}
              onChange={(antigravitySignatureCacheEnabled) =>
                onChange({ antigravitySignatureCacheEnabled })
              }
            />
            <ToggleSetting
              fieldId="antigravitySignatureBypassStrict"
              label={t('config_management.visual.sections.system.antigravity_signature_strict')}
              description={t(
                'config_management.visual.sections.system.antigravity_signature_strict_desc'
              )}
              checked={values.antigravitySignatureBypassStrict}
              disabled={disabled}
              onChange={(antigravitySignatureBypassStrict) =>
                onChange({ antigravitySignatureBypassStrict })
              }
            />
          </SettingList>
        </FieldStack>
      </Collapsible>

      <Collapsible
        label={t('config_management.visual.sections.advanced.devin_title')}
        defaultOpen={false}
      >
        <FieldStack>
          <SettingList
            title={t('config_management.visual.sections.system.devin_sensitive_words')}
            description={t('config_management.visual.sections.system.devin_sensitive_words_desc')}
          >
            <BlockSetting
              fieldId="devinSensitiveWords"
              label={t('config_management.visual.sections.system.devin_sensitive_words_label')}
              description={t('config_management.visual.sections.system.devin_sensitive_words_hint')}
              // Keep the warning visible: matching deletes the whole system-prompt line.
              keepDescriptionVisible
            >
              <StringListEditor
                value={values.devinSensitiveWords}
                disabled={disabled}
                placeholder={t(
                  'config_management.visual.sections.system.devin_sensitive_words_placeholder'
                )}
                inputAriaLabel={t(
                  'config_management.visual.sections.system.devin_sensitive_words_label'
                )}
                onChange={handleDevinSensitiveWordsChange}
              />
            </BlockSetting>
          </SettingList>

          <SettingList title={t('sensitive_replacements.group_title')}>
            <BlockSetting
              fieldId="devinSensitiveWordsReplace"
              label={t('sensitive_replacements.literal_title')}
              description={t('sensitive_replacements.literal_hint')}
            >
              {({ describedBy }) => (
                <LiteralReplacementEditor
                  value={values.devinSensitiveWordsReplace}
                  onChange={(devinSensitiveWordsReplace) =>
                    onChange({ devinSensitiveWordsReplace })
                  }
                  disabled={disabled}
                  describedBy={describedBy}
                />
              )}
            </BlockSetting>
            {/* Keep ordering and invalid-pattern behavior visible to prevent incorrect configuration. */}
            <BlockSetting
              fieldId="devinSensitivePatternsReplace"
              label={t('sensitive_replacements.pattern_title')}
              description={t('sensitive_replacements.pattern_hint')}
              keepDescriptionVisible
            >
              {({ describedBy }) => (
                <PatternReplacementEditor
                  value={values.devinSensitivePatternsReplace}
                  onChange={(devinSensitivePatternsReplace) =>
                    onChange({ devinSensitivePatternsReplace })
                  }
                  disabled={disabled}
                  describedBy={describedBy}
                />
              )}
            </BlockSetting>
          </SettingList>
        </FieldStack>
      </Collapsible>

      <Collapsible label={t('config_management.visual.sections.headers.title')} defaultOpen={false}>
        <FieldStack>
          <SettingList title={t('config_management.visual.sections.headers.claude_title')}>
            <TextSetting
              fieldId="claudeHeaderUserAgent"
              size="lg"
              label={t('config_management.visual.sections.headers.user_agent')}
              placeholder="claude-cli/2.1.44 (external, sdk-cli)"
              value={values.claudeHeaderUserAgent}
              onChange={(claudeHeaderUserAgent) => onChange({ claudeHeaderUserAgent })}
              disabled={disabled}
            />
            <TextSetting
              fieldId="claudeHeaderPackageVersion"
              size="sm"
              label={t('config_management.visual.sections.headers.package_version')}
              placeholder="0.74.0"
              value={values.claudeHeaderPackageVersion}
              onChange={(claudeHeaderPackageVersion) => onChange({ claudeHeaderPackageVersion })}
              disabled={disabled}
            />
            <TextSetting
              fieldId="claudeHeaderRuntimeVersion"
              size="sm"
              label={t('config_management.visual.sections.headers.runtime_version')}
              placeholder="v24.3.0"
              value={values.claudeHeaderRuntimeVersion}
              onChange={(claudeHeaderRuntimeVersion) => onChange({ claudeHeaderRuntimeVersion })}
              disabled={disabled}
            />
            <TextSetting
              fieldId="claudeHeaderOs"
              size="sm"
              label={t('config_management.visual.sections.headers.os')}
              placeholder="MacOS"
              value={values.claudeHeaderOs}
              onChange={(claudeHeaderOs) => onChange({ claudeHeaderOs })}
              disabled={disabled}
            />
            <TextSetting
              fieldId="claudeHeaderArch"
              size="sm"
              label={t('config_management.visual.sections.headers.arch')}
              placeholder="arm64"
              value={values.claudeHeaderArch}
              onChange={(claudeHeaderArch) => onChange({ claudeHeaderArch })}
              disabled={disabled}
            />
            <TextSetting
              fieldId="claudeHeaderTimezone"
              label={t('config_management.visual.additions.claudeHeaderTimezone.label')}
              description={t('config_management.visual.additions.claudeHeaderTimezone.hint')}
              value={values.claudeHeaderTimezone}
              onChange={(claudeHeaderTimezone) => onChange({ claudeHeaderTimezone })}
              disabled={disabled}
              error={getValidationMessage(t, validationErrors?.claudeHeaderTimezone)}
            />
            <TextSetting
              fieldId="claudeHeaderTimeout"
              size="sm"
              label={t('config_management.visual.sections.headers.timeout')}
              placeholder="600"
              value={values.claudeHeaderTimeout}
              onChange={(claudeHeaderTimeout) => onChange({ claudeHeaderTimeout })}
              disabled={disabled}
            />
            <ToggleSetting
              fieldId="claudeHeaderStabilizeDeviceProfile"
              keepDescriptionVisible
              label={t('config_management.visual.sections.headers.stabilize_device')}
              description={t('config_management.visual.sections.headers.stabilize_device_desc')}
              checked={values.claudeHeaderStabilizeDeviceProfile}
              disabled={disabled}
              onChange={(claudeHeaderStabilizeDeviceProfile) =>
                onChange({ claudeHeaderStabilizeDeviceProfile })
              }
            />
            <ToggleSetting
              fieldId="claudeHeaderOauthSafeguard"
              keepDescriptionVisible
              label={t('config_management.visual.sections.headers.oauth_safeguard')}
              description={t('config_management.visual.sections.headers.oauth_safeguard_desc', {
                defaultValue:
                  'CPA privately captures its own Claude Code reference using a CPA Claude OAuth credential and checks for updates every 24 hours. It never uses global Claude data. When enabled, direct OAuth requests to api.anthropic.com must match the active reference. A failed update keeps the last successful reference; requests are blocked before Anthropic only if no valid active reference is available. The private reference action appears below this setting while the safeguard is enabled.',
              })}
              checked={values.claudeHeaderOauthSafeguard}
              disabled={disabled}
              onChange={(claudeHeaderOauthSafeguard) => onChange({ claudeHeaderOauthSafeguard })}
            />
            {values.claudeHeaderOauthSafeguard ? (
              <BlockSetting
                fieldId="claudeOauthSafeguardCapture"
                keepDescriptionVisible
                label={t(
                  'config_management.visual.sections.headers.oauth_safeguard_capture_label',
                  {
                    defaultValue: 'Private reference capture',
                  }
                )}
                description={t(
                  'config_management.visual.sections.headers.oauth_safeguard_capture_desc',
                  {
                    defaultValue:
                      'Re-run the private Claude Code capture when the reference is missing, stale, or a harness is being rejected. Progress appears here while CPA installs, probes, validates, and activates the reference.',
                  }
                )}
              >
                <OAuthReferenceCapture disabled={disabled} />
              </BlockSetting>
            ) : null}
            <BlockSetting
              fieldId="claudeHeaderOauthSafeguardClientIdentities"
              keepDescriptionVisible
              label={t(
                'config_management.visual.sections.headers.oauth_safeguard_client_identities'
              )}
              description={t(
                'config_management.visual.sections.headers.oauth_safeguard_client_identities_desc'
              )}
            >
              <StringListEditor
                value={values.claudeHeaderOauthSafeguardClientIdentities}
                disabled={disabled}
                placeholder="partner-app"
                inputAriaLabel={t(
                  'config_management.visual.sections.headers.oauth_safeguard_client_identities'
                )}
                onChange={(claudeHeaderOauthSafeguardClientIdentities) =>
                  onChange({ claudeHeaderOauthSafeguardClientIdentities })
                }
              />
            </BlockSetting>
          </SettingList>

          <SettingList title={t('config_management.visual.sections.headers.codex_title')}>
            <TextSetting
              fieldId="codexHeaderUserAgent"
              size="lg"
              label={t('config_management.visual.sections.headers.user_agent')}
              placeholder="codex_cli_rs/0.114.0 (Mac OS 14.2.0; x86_64) vscode/1.111.0"
              value={values.codexHeaderUserAgent}
              onChange={(codexHeaderUserAgent) => onChange({ codexHeaderUserAgent })}
              disabled={disabled}
            />
            <TextSetting
              fieldId="codexHeaderBetaFeatures"
              label={t('config_management.visual.sections.headers.beta_features')}
              placeholder="multi_agent"
              value={values.codexHeaderBetaFeatures}
              onChange={(codexHeaderBetaFeatures) => onChange({ codexHeaderBetaFeatures })}
              disabled={disabled}
            />
          </SettingList>
        </FieldStack>
      </Collapsible>
    </SectionCard>
  );
}
