import type { ComponentProps, ReactNode } from 'react';
import styles from './CanvasControls.module.scss';

/**
 * The view controls of a canvas page (Timeline, Live Handle, Models): bare icons at the top left. The page keeps
 * its canvas clear of them, since they have no background of their own.
 */
export function CanvasControls({
  label,
  className = '',
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={`${styles.controls} ${className}`} role="toolbar" aria-label={label}>
      {children}
    </div>
  );
}

/** Full screen hides the page header, so what the page has in there moves into this. */
export function CanvasStageActions({ children, ...rest }: ComponentProps<'div'>) {
  return (
    <div className={styles.stageActions} {...rest}>
      {children}
    </div>
  );
}

/** An icon button for canvas chrome. `dot` says that something behind the button is active. */
export function CanvasControl({
  label,
  dot = false,
  className = '',
  children,
  ...rest
}: { label: string; dot?: boolean; children: ReactNode } & ComponentProps<'button'>) {
  return (
    <button
      type="button"
      className={`${styles.control} ${className}`}
      aria-label={label}
      title={label}
      {...rest}
    >
      <span className={styles.icon} data-dot={dot || undefined}>
        {children}
      </span>
    </button>
  );
}
