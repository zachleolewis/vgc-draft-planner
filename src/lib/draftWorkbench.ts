import { legal } from '../../shared/scoring.ts';
import type { CompactRow } from '../../shared/types.ts';

export type PickOption = CompactRow & { c: number };

export function pricedDraftOption(row: CompactRow): row is PickOption {
  return legal(row) && Number.isFinite(row.c) && row.c > 0;
}

/** Cheapest legal form of each available species, ordered for budget feasibility. */
export function completionPrices(pool: readonly CompactRow[], claimed: ReadonlySet<string>, unavailable: (row: CompactRow) => boolean = () => false, keyFor: (row: CompactRow) => string = row => row.s): Map<string, number> {
  const cheapest = new Map<string, number>();
  for (const row of pool) {
    const key = keyFor(row);
    if (!pricedDraftOption(row) || claimed.has(key) || unavailable(row)) continue;
    if (row.c < (cheapest.get(key) ?? Infinity)) cheapest.set(key, row.c);
  }
  return new Map([...cheapest].sort(([, a], [, b]) => a - b));
}

/** null means there aren't enough remaining distinct species. */
export function pointsToFill(prices: ReadonlyMap<string, number>, slots: number, exclude?: string): number | null {
  if (slots <= 0) return 0;
  let total = 0;
  for (const [species, price] of prices) {
    if (species === exclude) continue;
    total += price;
    if (--slots === 0) return total;
  }
  return null;
}

export function pickFitsCompletion(row: PickOption, prices: ReadonlyMap<string, number>, slots: number, points: number, key = row.s): boolean {
  if (slots <= 0 || !prices.has(key)) return false;
  const reserved = pointsToFill(prices, slots - 1, key);
  return reserved !== null && row.c + reserved <= points;
}
