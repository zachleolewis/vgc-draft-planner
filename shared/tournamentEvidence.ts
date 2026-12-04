import type { TournamentLensBucket, TournamentLensCohort, TournamentLensEntry } from './types.ts';

export const DEFAULT_ACTIVE_REGULATION = 'M-D';

export function regulationId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const match = value.trim().match(/^(?:Reg(?:ulation)?(?:\s+Set)?\s+)?(M\s*-?\s*[A-Z])$/i);
  return match ? match[1].toUpperCase().replace(/^M\s*-?\s*/, 'M-') : null;
}

function validTime(value: string | null) {
  return value == null ? null : Number.isFinite(Date.parse(value)) ? Date.parse(value) : null;
}

export function isCurrentCohort(cohort: TournamentLensCohort, activeRegulation: string): boolean {
  const active = regulationId(activeRegulation);
  const start = validTime(cohort.startsAt);
  const end = validTime(cohort.endedAt);
  const capture = validTime(cohort.capturedAt);
  return active != null && regulationId(cohort.regulation) === active &&
    cohort.finished === true && cohort.coverage === 'complete-forms' &&
    start != null && capture != null && (end == null ? cohort.endedAt == null && start <= capture : start <= end && end <= capture) &&
    Number.isSafeInteger(cohort.teams) && cohort.teams > 0;
}

export type TournamentObservation = { teams: number; entry: TournamentLensEntry };

function knownRow(cohort: TournamentLensCohort, id: string): TournamentObservation | null {
  if (!cohort.pokemon || typeof cohort.pokemon !== 'object') return null;
  if (!Object.hasOwn(cohort.pokemon, id)) {
    if (!Array.isArray(cohort.coveredIds) || !cohort.coveredIds.includes(id)) return null;
    return { teams: cohort.teams, entry: { count: 0, u: 0, w: null, ws: null, tc: 0 } };
  }
  const entry = cohort.pokemon[id];
  if (entry == null || typeof entry.count !== 'number' || !Number.isSafeInteger(entry.count) || entry.count < 0 || entry.count > cohort.teams) return null;
  if (entry.count === 0) return { teams: cohort.teams, entry: { count: 0, u: 0, w: null, ws: null, tc: 0 } };
  return { teams: cohort.teams, entry };
}

export function tournamentEvidence(
  id: string, buckets: readonly (TournamentLensBucket | undefined)[], activeRegulation: string,
): { observations: TournamentObservation[]; currentEvents: number; historical: boolean; denominator: number } {
  const observations: TournamentObservation[] = [];
  let currentEvents = 0;
  let historical = false;
  const seen = new Set<string>();
  for (const bucket of buckets) {
    if (!bucket) continue;
    if (!Array.isArray(bucket.cohorts) || !bucket.cohorts.length) {
      if (bucket.teams && bucket.teams > 0) historical = true;
      continue;
    }
    for (const cohort of bucket.cohorts) {
      if (!cohort || !isCurrentCohort(cohort, activeRegulation)) {
        if (cohort?.teams > 0) historical = true;
        continue;
      }
      const key = (bucket.source ?? '') + ':' + cohort.id;
      if (seen.has(key)) continue;
      seen.add(key);
      currentEvents++;
      const row = knownRow(cohort, id);
      if (row) observations.push(row);
    }
  }
  return { observations, currentEvents, historical, denominator: observations.reduce((n, row) => n + row.teams, 0) };
}
