
import { roleProfileOf } from '../../shared/scoring.ts';
import type { CompactRow } from '../../shared/types.ts';
import { roleEvidenceShare } from './roleEvidenceDisplay.ts';

export const COACH_ROLE_MIN_SAMPLE = 10;
export const COACH_ROLE_STRONG_PCT = 50;
export const DEFAULT_ROLE_PREVIEW = 1;

export function coachRoles(row: Pick<CompactRow, 'rp' | 'ec' | 'roles'> | null) {
  const seen = new Set<string>();
  const entries = roleProfileOf(row).flatMap((entry) => {
    const key = entry.role.trim().toLowerCase();
    if (!key || seen.has(key)) return [];
    seen.add(key);
    const evidence = roleEvidenceShare(entry.evidence);
    return [{ role: entry.role, evidence,
      strong: !!evidence && evidence.sample >= COACH_ROLE_MIN_SAMPLE && evidence.share >= COACH_ROLE_STRONG_PCT }];
  }).sort((a,b) => Number(b.strong)-Number(a.strong) ||
    (b.evidence?.share ?? -1)-(a.evidence?.share ?? -1) ||
    (b.evidence?.sample ?? 0)-(a.evidence?.sample ?? 0) || a.role.localeCompare(b.role));
  return { strong: entries.filter(e=>e.strong), other: entries.filter(e=>!e.strong) };
}
