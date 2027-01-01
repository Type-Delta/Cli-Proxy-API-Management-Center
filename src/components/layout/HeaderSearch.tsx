import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import { CanvasControl } from '@/components/ui/CanvasControls';
import { IconSearch, IconX } from '@/components/ui/icons';
import styles from './HeaderSearch.module.scss';

/**
 * The search of a canvas page: an icon in the floating page header that grows into a field. While
 * it is open the field takes the place of the global actions, so the header never gets wider than
 * the panel that a page shows below it.
 *
 * Focusing `inputRef` opens it, also from a shortcut. It closes again when the focus or a press
 * goes elsewhere and the field is empty.
 */
export function HeaderSearch({
  target,
  label,
  placeholder,
  value,
  inputRef,
  onChange,
  onInputKeyDown,
  children,
}: {
  /** The header slot, or a place of the page's own while that page is in full screen. */
  target: HTMLElement | null;
  label: string;
  placeholder: string;
  value: string;
  inputRef: RefObject<HTMLInputElement | null>;
  onChange: (value: string) => void;
  onInputKeyDown?: (event: KeyboardEvent<HTMLInputElement>) => void;
  /** Controls that stay beside the field, such as filters. */
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const rootRef = useRef<HTMLDivElement>(null);
  const [opened, setOpened] = useState(false);
  const expanded = opened || value !== '';

  useEffect(() => {
    if (!opened) return;
    const leave = (event: Event) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpened(false);
    };
    document.addEventListener('pointerdown', leave);
    document.addEventListener('focusin', leave);
    return () => {
      document.removeEventListener('pointerdown', leave);
      document.removeEventListener('focusin', leave);
    };
  }, [opened]);

  if (!target) return null;
  return createPortal(
    <div
      ref={rootRef}
      className={styles.root}
      role="search"
      aria-label={label}
      data-header-search={expanded ? 'open' : 'closed'}
    >
      <CanvasControl label={label} onClick={() => inputRef.current?.focus()}>
        <IconSearch size={17} />
      </CanvasControl>
      <input
        ref={inputRef}
        type="search"
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        value={value}
        placeholder={placeholder}
        aria-label={placeholder}
        aria-keyshortcuts="/"
        tabIndex={expanded ? 0 : -1}
        onFocus={() => setOpened(true)}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={onInputKeyDown}
      />
      {expanded && (
        <CanvasControl
          label={t(value ? 'common.clear_search' : 'common.close')}
          onClick={() => {
            if (value) {
              onChange('');
              inputRef.current?.focus();
              return;
            }
            inputRef.current?.blur();
            setOpened(false);
          }}
        >
          <IconX size={15} />
        </CanvasControl>
      )}
      {children}
    </div>,
    target
  );
}
