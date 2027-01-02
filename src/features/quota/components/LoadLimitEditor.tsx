import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import {
  defaultLoadLimit,
  defaultRpmLimit,
  loadLimitPlanLabelKey,
  parseLoadLimitInput,
} from '../loadLimit';

export type LoadLimitEditorProps = {
  providerKey: string;
  /** Tier only affects providers with automatic defaults, currently OpenDesign. */
  tier?: unknown;
  /** undefined is an untouched provider field; null or '' is an explicit unlimited/clear draft. */
  value: number | null | undefined;
  /** Optional RPM cap draft; undefined preserves untouched provider config, 0 is explicit unlimited. */
  rpmValue?: number | null | undefined;
  disabled?: boolean;
  onChange: (value: number | null) => void;
  onRpmChange?: (value: number | null) => void;
};

/** Generic per-credential concurrency and RPM editor with provider-default placeholder support. */
export function LoadLimitEditor({
  providerKey,
  tier,
  value,
  rpmValue,
  disabled = false,
  onChange,
  onRpmChange,
}: LoadLimitEditorProps) {
  const { t } = useTranslation();
  const defaultLimit = defaultLoadLimit(providerKey, tier);
  const defaultRpm = defaultRpmLimit(providerKey, tier);
  const planKey = loadLimitPlanLabelKey(tier);
  const planLabel = planKey ? t(planKey) : t('auth_files.load_limit_auto');
  const placeholder = defaultLimit
    ? t('auth_files.load_limit_auto_placeholder', {
        limit: defaultLimit,
        plan: planLabel,
      })
    : t('auth_files.load_limit_unlimited_placeholder');
  const rpmPlaceholder = defaultRpm
    ? t('auth_files.load_rpm_limit_auto_placeholder', {
        limit: defaultRpm,
        plan: planLabel,
      })
    : t('auth_files.load_limit_unlimited_placeholder');

  return (
    <>
      <Input
        label={t('auth_files.load_limit_label')}
        type="number"
        min={0}
        step={1}
        value={value === undefined || value === null ? '' : String(value)}
        placeholder={placeholder}
        hint={t('auth_files.load_limit_hint')}
        disabled={disabled}
        onChange={(event) => onChange(parseLoadLimitInput(event.target.value))}
      />
      {onRpmChange ? (
        <Input
          label={t('auth_files.load_rpm_limit_label')}
          type="number"
          min={0}
          step={1}
          value={rpmValue === undefined || rpmValue === null ? '' : String(rpmValue)}
          placeholder={rpmPlaceholder}
          hint={t('auth_files.load_rpm_limit_hint')}
          disabled={disabled}
          onChange={(event) => onRpmChange(parseLoadLimitInput(event.target.value))}
        />
      ) : null}
    </>
  );
}
