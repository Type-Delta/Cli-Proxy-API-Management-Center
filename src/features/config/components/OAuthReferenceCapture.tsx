import { useCallback, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/Button';
import { IconAlertTriangle, IconCheckCircle2, IconRefreshCw } from '@/components/ui/icons';
import {
  oauthReferenceApi,
  type OAuthReferenceCaptureEvent,
  type OAuthReferenceProvider,
} from '@/services/api/oauthReference';
import styles from './OAuthReferenceCapture.module.scss';

type CaptureState = 'idle' | 'running' | 'complete' | 'error';

export function OAuthReferenceCapture({
  disabled,
  provider = 'claude',
  buttonLabel,
  completeLabel,
  failedLabel,
  errorMessage,
}: {
  disabled?: boolean;
  provider?: OAuthReferenceProvider;
  buttonLabel?: string;
  completeLabel?: string;
  failedLabel?: string;
  errorMessage?: string;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<CaptureState>('idle');
  const [messages, setMessages] = useState<string[]>([]);

  const runCapture = useCallback(async () => {
    if (state === 'running') return;
    const controller = new AbortController();
    setState('running');
    setMessages([]);
    try {
      await oauthReferenceApi.streamCapture(
        provider,
        controller.signal,
        (event: OAuthReferenceCaptureEvent) => {
          setMessages((current) => [...current.slice(-3), event.message]);
          if (event.status === 'complete' || event.status === 'error') setState(event.status);
        }
      );
      setState((current) => (current === 'running' ? 'complete' : current));
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setMessages((current) => [
        ...current.slice(-3),
        error instanceof Error
          ? error.message
          : t('config_management.visual.sections.headers.oauth_safeguard_capture_error', {
              defaultValue: errorMessage ?? 'OAuth reference capture failed',
            }),
      ]);
      setState('error');
    }
  }, [errorMessage, provider, state, t]);

  const statusIcon =
    state === 'complete' ? (
      <IconCheckCircle2 size={15} />
    ) : state === 'error' ? (
      <IconAlertTriangle size={15} />
    ) : null;

  return (
    <div className={styles.capture}>
      <div className={styles.actionRow}>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          loading={state === 'running'}
          disabled={disabled}
          icon={<IconRefreshCw size={15} />}
          onClick={() => void runCapture()}
        >
          {buttonLabel ??
            t('config_management.visual.sections.headers.oauth_safeguard_capture_button', {
              defaultValue: 'Re-run safeguard capture',
            })}
        </Button>
        {statusIcon ? (
          <span className={`${styles.status} ${state === 'error' ? styles.error : styles.success}`}>
            {statusIcon}
            {state === 'error'
              ? (failedLabel ??
                t('config_management.visual.sections.headers.oauth_safeguard_capture_failed', {
                  defaultValue: 'Safeguard capture failed',
                }))
              : (completeLabel ??
                t('config_management.visual.sections.headers.oauth_safeguard_capture_complete', {
                  defaultValue: 'Safeguard capture completed',
                }))}
          </span>
        ) : null}
      </div>
      {messages.length > 0 ? (
        <ol
          className={styles.progress}
          role="status"
          aria-live="polite"
          aria-busy={state === 'running'}
        >
          {messages.map((message, index) => (
            <li key={`${message}-${index}`}>{message}</li>
          ))}
        </ol>
      ) : null}
    </div>
  );
}
