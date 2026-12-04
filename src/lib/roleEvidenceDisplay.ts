import type { RoleProfileEntry } from '../../shared/types.ts';
import { roleAlternatives } from './roleAliases.ts';
import { normWiki } from './wiki.ts';

/** A display threshold, not a legality, confidence, or scoring rule. */
export const RARE_ROLE_SHARE = 5;

export function roleEvidenceShare(evidence: RoleProfileEntry['evidence']) {
  if (evidence?.kind !== 'submitted') return null;
  const { count, sample } = evidence;
  if (typeof count !== 'number' || typeof sample !== 'number'
    || !Number.isSafeInteger(count) || !Number.isSafeInteger(sample)
    || count < 0 || sample < 1 || count > sample) return null;
  const share = 100 * (count / sample);
  const rare = share < RARE_ROLE_SHARE;
  const rounded = Number(share.toFixed(1));
  const percent = share > 0 && share < 0.1 ? '<0.1%' : share < 100 && rounded === 100 ? '>99.9%'
    : rare && rounded === RARE_ROLE_SHARE ? '<' + RARE_ROLE_SHARE + '%' : rounded + '%';
  return { count, sample, share, percent, rare };
}

/** Exact roles take priority; a legacy umbrella can cite one named alternative, never an invented pooled count. */
export function roleEvidenceEntry(profile: RoleProfileEntry[], role: string) {
  const [key, ...aliases] = roleAlternatives(role).map(normWiki);
  const exact = profile.find(entry => normWiki(entry.role) === key);
  if (exact) return exact;
  const matches = profile.filter(entry => aliases.includes(normWiki(entry.role)));
  return matches.find(entry => entry.evidence?.kind === 'submitted') ?? matches[0];
}
