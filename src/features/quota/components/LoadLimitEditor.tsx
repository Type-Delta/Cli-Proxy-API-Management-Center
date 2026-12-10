import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/Input';
import { defaultLoadLimit, loadLimitPlanLabelKey, parseLoadLimitInput } from '../loadLimit';

export type LoadLimitEditorProps = {
  providerKey: string;
  /** Tier only affects providers with automatic defaults, currently OpenDesign. */
  tier?: unknown;
  /** undefined is an untouched provider field; null or '' is an explicit unlimited/clear draft. */
  value: number | null | undefined;
  disabled?: boolean;
  onChange: (value: number | null) => void;
};

/** Generic per-credential concurrency editor with provider-default placeholder support. */
export function LoadLimitEditor({
  providerKey,
  tier,
  value,
  disabled = false,
  onChange,
}: LoadLimitEditorProps) {
  const { t } = useTranslation();
  const defaultLimit = defaultLoadLimit(providerKey, tier);
  const planKey = loadLimitPlanLabelKey(tier);
  const placeholder = defaultLimit
    ? t('auth_files.load_limit_auto_placeholder', {
        limit: defaultLimit,
        plan: planKey ? t(planKey) : t('auth_files.load_limit_auto'),
      })
    : t('auth_files.load_limit_unlimited_placeholder');

  return (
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
  );
}
