/** Success rate as a fraction. Older responses fall back to their raw failed count. */
export function healthSuccessRate(
  succeeded: number,
  failed: number,
  healthFailed?: number | null
): number | null {
  const success = Number.isFinite(succeeded) && succeeded > 0 ? succeeded : 0;
  const eligible =
    healthFailed == null || !Number.isFinite(healthFailed) ? failed : Math.max(0, healthFailed);
  const countedFailure = Number.isFinite(eligible) && eligible > 0 ? eligible : 0;
  if (success + countedFailure > 0) return success / (success + countedFailure);
  return succeeded + failed > 0 ? 1 : null;
}

export function healthSuccessPercent(
  succeeded: number,
  failed: number,
  healthFailed?: number | null
): number | null {
  const rate = healthSuccessRate(succeeded, failed, healthFailed);
  return rate === null ? null : rate * 100;
}
