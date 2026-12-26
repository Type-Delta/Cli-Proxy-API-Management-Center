import type { DimensionRow } from '@/types';
import { errorClassInfo } from '../../errorClass';

export const ERROR_CATEGORIES = ['provider', 'cpa', 'client', 'cached'] as const;

export type ErrorBreakdown = {
  errors: number;
  attempts: number;
  /** Most frequent first. */
  classes: Array<{ value: string; count: number }>;
  categories: Array<{ category: string; count: number }>;
};

/** Turns the `failure` dimension, which has one row per class plus `success`, into a ranking. */
export function errorBreakdown(rows: readonly DimensionRow[]): ErrorBreakdown {
  const attempts = rows.reduce((total, row) => total + row.upstream_attempts, 0);
  const classes = rows
    .filter((row) => row.value !== 'success' && row.upstream_attempts > 0)
    .map((row) => ({ value: row.value, count: row.upstream_attempts }))
    .sort((left, right) => right.count - left.count || left.value.localeCompare(right.value));
  const byCategory = new Map<string, number>();
  for (const { value, count } of classes) {
    const category = errorClassInfo(value)?.category ?? 'legacy';
    byCategory.set(category, (byCategory.get(category) ?? 0) + count);
  }
  const order = [...ERROR_CATEGORIES, ...byCategory.keys()];
  return {
    errors: classes.reduce((total, { count }) => total + count, 0),
    attempts,
    classes,
    categories: [...new Set(order)].flatMap((category) => {
      const count = byCategory.get(category);
      return count ? [{ category, count }] : [];
    }),
  };
}
