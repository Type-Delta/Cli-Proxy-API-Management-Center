import type { ComponentProps, ReactNode } from 'react';
import styles from './CanvasControls.module.scss';

/**
 * The floating view controls of a canvas page (Timeline, Models). They sit at the top left and
 * mirror the page header pill at the top right.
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
