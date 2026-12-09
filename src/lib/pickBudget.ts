import type { PickCandidate } from './pickOdds.ts';

type FrontierRow = { species: string; candidate: PickCandidate; adjusted: number };

const SLOPES = [0, .075, .15, .25, .4, .6, .9, 1.4, 2.2, 3.5] as const;

/**
 * Approximate the value of keeping budget for a future roster.
 * Relax only the budget constraint: at each shadow price, keep at most one
 * form per species, then take exactly the requested number of species.
 * The minimum across slopes is an upper bound, not a claim of an optimal roster.
 */
export function prepareBudgetFrontier(pool: readonly PickCandidate[]) {
  const prices = pool.map(row => row.points).sort((a, b) => a - b);
  const scale = Math.max(1, prices[Math.floor(prices.length / 2)] ?? 1);
  const slopes = [...new Set([...SLOPES.map(slope => slope / scale), 1])];
  const frontiers = slopes.map(slope => ({
    slope,
    ordered: pool.map(row => ({ species: row.species, candidate: row, adjusted: row.strength - slope * row.points }))
      .sort((a, b) => b.adjusted - a.adjusted || a.species.localeCompare(b.species)),
  }));

  return (taken: ReadonlySet<string> | ((row: PickCandidate) => boolean), budget: number, slotsAfter: number) => {
    if (slotsAfter <= 0) return () => 0;
    const unavailable = typeof taken === 'function' ? taken : (row: PickCandidate) => taken.has(row.species);
    // The first k+1 distinct species cover every candidate exclusion.
    const lines = frontiers.flatMap(({ slope, ordered }) => {
      const seen = new Set<string>();
      const top: FrontierRow[] = [];
      for (const row of ordered) {
        if (unavailable(row.candidate) || seen.has(row.species)) continue;
        top.push(row);
        seen.add(row.species);
        if (top.length > slotsAfter) break;
      }
      const replacement = top[slotsAfter];
      if (!replacement) return [];
      const included = top.slice(0, slotsAfter);
      const sum = included.reduce((total, row) => total + row.adjusted, 0);
      return [{ slope, sum, replacement: replacement.adjusted, values:
        new Map(included.map(row => [row.species, row.adjusted])) }];
    });
    if (!lines.length) return () => 0;

    const initial = Math.min(...lines.map(line => line.sum + line.slope * budget));
    return (row: PickCandidate) => {
      let after = Infinity;
      for (const line of lines) {
        const excluded = line.values.get(row.species);
        const change = excluded === undefined ? 0 : line.replacement - excluded;
        after = Math.min(after, line.sum + change + line.slope * (budget - row.points));
      }
      // Floating-point noise cannot make spending points improve the reserve.
      return Math.max(0, initial - after);
    };
  };
}
