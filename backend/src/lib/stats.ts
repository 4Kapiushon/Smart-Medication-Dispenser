/**
 * Percentile with linear interpolation between the closest ranks (the same method as
 * Excel PERCENTILE.INC / numpy default). Returns null for an empty list.
 */
export function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null;
  if (p < 0 || p > 100) throw new RangeError('p must be between 0 and 100');
  const sorted = [...values].sort((a, b) => a - b);
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

export interface Summary {
  count: number;
  median: number | null;
  p95: number | null;
}

/** Count, median and 95th percentile, rounded to `decimals`. */
export function summarize(values: readonly number[], decimals = 1): Summary {
  const round = (n: number | null) => (n === null ? null : Math.round(n * 10 ** decimals) / 10 ** decimals);
  return { count: values.length, median: round(percentile(values, 50)), p95: round(percentile(values, 95)) };
}
