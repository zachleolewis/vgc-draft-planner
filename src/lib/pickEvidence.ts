import { computeAllScores, DEFAULT_WEIGHTS, legal } from '../../shared/scoring.ts';
import type { CompactRow } from '../../shared/types.ts';
import { coachRoles } from './coachRoles.ts';
import type { PickCandidate } from './pickOdds.ts';

/** Forecast priors are fixed and do not inherit the viewer's sorting, weights, or data lens. */
export function pickEvidence(rows: CompactRow[], regulation?: string): PickCandidate[] {
  const prior = computeAllScores(rows, DEFAULT_WEIGHTS, 'smogon', null, regulation);
  return rows.filter(row => legal(row) && row.c !== null && row.c > 0).map(row => ({
    id: row.id, name: row.n, species: row.s || row.id, points: row.c!,
    strength: Math.max(0, Math.min(1, (prior.get(row.id)?.absolute ?? 50) / 100)),
    roles: coachRoles(row).strong.map(entry => ({ role: entry.role, share: (entry.evidence?.share ?? 0) / 100 })),
  }));
}
