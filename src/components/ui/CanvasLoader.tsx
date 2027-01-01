import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import styles from './CanvasLoader.module.scss';

/** Who saw the bar sees it arrive, before the page clears. */
const ARRIVE_MS = 260;
const LIFT_MS = 450;
/** A loader that follows another one this soon is the same wait to whoever looks at it. */
const SAME_WAIT_MS = 300;

/** When the current wait began, and when a loader last went away. */
let began = 0;
let left = -Infinity;

/**
 * The first load of a canvas page (Timeline, Live Handle, Models): a creeping bar over the page,
 * which shows through as frosted glass. A route, its code and its data can each show their own
 * loader; the bar goes on from where the last one was. It clears once `loading` is false.
 */
export function CanvasLoader({ label, loading = true }: { label: string; loading?: boolean }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLElement>(null);
  const [lifted, setLifted] = useState(!loading);
  if (loading && lifted) setLifted(false);

  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!loading || !root) return;
    const now = performance.now();
    if (now - left > SAME_WAIT_MS) began = now;
    for (const animation of root.getAnimations({ subtree: true }))
      animation.currentTime = now - began;
    return () => {
      left = performance.now();
    };
  }, [loading]);

  useEffect(() => {
    const root = rootRef.current;
    const bar = barRef.current;
    if (loading || lifted || !root || !bar) return;
    const seen = Number(getComputedStyle(bar.parentElement ?? bar).opacity) > 0.1;
    const from = getComputedStyle(bar).transform;
    bar.animate([{ transform: from }, { transform: 'scaleX(1)' }], {
      duration: ARRIVE_MS,
      easing: 'ease-out',
      fill: 'forwards',
    });
    root.style.transitionDelay = seen ? `${ARRIVE_MS}ms` : '0ms';
    root.dataset.lifting = '';
    const timer = window.setTimeout(() => setLifted(true), LIFT_MS + (seen ? ARRIVE_MS : 0));
    return () => window.clearTimeout(timer);
  }, [loading, lifted]);

  if (lifted) return null;
  return (
    <div ref={rootRef} className={styles.loader} role="status" data-canvas-loader>
      <p>{label}</p>
      <b aria-hidden="true">
        <b ref={barRef} />
      </b>
    </div>
  );
}
