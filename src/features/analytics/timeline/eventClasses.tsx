import type { ComponentType } from 'react';
import {
  IconCloud,
  IconFlaskConical,
  IconLayers,
  IconServer,
  IconTag,
  type IconProps,
} from '@/components/ui/icons';
import type { TimelineClass } from '@/types/timeline';

/** Colour token and icon of each event class, shared by the timeline page and chart markers. */
export const TIMELINE_CLASS_META: Record<
  TimelineClass,
  { token: string; Icon: ComponentType<IconProps> }
> = {
  market: { token: '--viz-cat-2', Icon: IconLayers },
  benchmark: { token: '--viz-cat-1', Icon: IconFlaskConical },
  provider: { token: '--viz-cat-4', Icon: IconCloud },
  cpa: { token: '--viz-cat-3', Icon: IconServer },
  other: { token: '--viz-cat-other', Icon: IconTag },
};

/** Critical events use this colour instead of their class colour; no class has it. */
export const TIMELINE_CRITICAL_TOKEN = '--viz-failure';
