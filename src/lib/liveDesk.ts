import type { CompactRow } from '../../shared/types.ts';

type Turn = { round: number; coachIndex: number };

/** Count real intervening picks using the app's schedule, including both snake wheels. */
export function myPickAfter(order: readonly Turn[], cursor: number, userIndex: number) {
  const minimumIndex = Math.max(0, cursor) + Number(order[cursor]?.coachIndex === userIndex);
  for (let i = minimumIndex; i < order.length; i++) {
    const turn = order[i];
    if (turn.coachIndex === userIndex) return { round: turn.round, pick: i + 1, intervening: i - minimumIndex };
  }
  return null;
}

const pickKey = (value: string) => value.trim().toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

export function findPickOptions(rows: readonly CompactRow[], query: string, limit = 8) {
  const key = pickKey(query);
  if (key.length < 2) return [];
  return rows.flatMap((row) => {
    const names = [row.n, row.id, row.sd ?? '', ...(row.sds ?? [])].map(pickKey);
    const exact = names.includes(key);
    const starts = names.some(name => name.startsWith(key));
    return names.some(name => name.includes(key)) ? [{ row, exact, starts }] : [];
  }).sort((a,b) => Number(b.exact) - Number(a.exact) || Number(b.starts) - Number(a.starts) || a.row.n.localeCompare(b.row.n))
    .slice(0,limit);
}
