import { legal, rolesOf } from '../../shared/scoring.ts';
import type { CompactRow, ComputedMetrics } from '../../shared/types.ts';
import { submittedBuildMatch } from './rolePreview.ts';

export type PeerScope = 'both' | 'price' | 'role' | 'all';

export interface ScoutingPeer {
  row: CompactRow;
  score: number;
  gap: number;
  sharedRoles: string[];
  submitted?: NonNullable<ReturnType<typeof submittedBuildMatch>>;
}

export interface PeerGroup {
  candidates: number;
  ahead: ScoutingPeer[];
}

export interface PeerReport {
  score: number | null;
  hasPrice: boolean;
  hasRoles: boolean;
  candidates: Record<PeerScope, number>;
  ahead: Record<PeerScope, ScoutingPeer[]>;
  byRole: Map<string, Record<'both' | 'role', PeerGroup>>;
  sameBuild: Record<'both' | 'role', PeerGroup>;
}

export const PEER_PRICE_WINDOW = 1;

function validPrice(row: CompactRow): row is CompactRow & { c: number } {
  return typeof row.c === 'number' && Number.isFinite(row.c) && row.c > 0;
}

function displayScore(id: string, computed: ReadonlyMap<string, Pick<ComputedMetrics, 'balanced'>>) {
  const score = computed.get(id)?.balanced;
  return typeof score === 'number' && Number.isFinite(score) ? Math.round(score * 10) / 10 : null;
}

/** Compare available forms by the same one-decimal Balanced score displayed in the inspector. */
export function buildPeerReport(
  selected: CompactRow,
  pool: readonly CompactRow[],
  computed: ReadonlyMap<string, Pick<ComputedMetrics, 'balanced'>>,
  takenIds: ReadonlySet<string>,
  takenSpecies: ReadonlySet<string>,
  requiredRoles: readonly string[] = []
): PeerReport {
  const score = displayScore(selected.id, computed);
  const roles = new Set(rolesOf(selected));
  const hasPrice = validPrice(selected);
  const report: PeerReport = {
    score,
    hasPrice,
    hasRoles: roles.size > 0,
    candidates: { both: 0, price: 0, role: 0, all: 0 },
    ahead: { both: [], price: [], role: [], all: [] },
    sameBuild: { both: { candidates: 0, ahead: [] }, role: { candidates: 0, ahead: [] } },
    byRole: new Map([...roles].map(role => [role, {
      both: { candidates: 0, ahead: [] },
      role: { candidates: 0, ahead: [] },
    }])),
  };
  if (score == null) return report;

  const peers = pool.flatMap((row): ScoutingPeer[] => {
    if (!legal(row) || !validPrice(row) || row.id === selected.id || row.s === selected.s ||
        takenIds.has(row.id) || takenSpecies.has(row.s)) return [];
    const peerScore = displayScore(row.id, computed);
    if (peerScore == null) return [];
    return [{
      row,
      score: peerScore,
      gap: Math.round((peerScore - score) * 10) / 10,
      sharedRoles: [...new Set(rolesOf(row).filter(role => roles.has(role)))],
    }];
  }).sort((a, b) => b.score - a.score || a.row.n.localeCompare(b.row.n) || a.row.id.localeCompare(b.row.id));

  for (const peer of peers) {
    const sameRole = peer.sharedRoles.length > 0;
    const similarPrice = hasPrice && Math.abs(peer.row.c! - selected.c) <= PEER_PRICE_WINDOW;
    const scopes: PeerScope[] = ['all'];
    if (sameRole && similarPrice) scopes.push('both');
    if (similarPrice) scopes.push('price');
    if (sameRole) scopes.push('role');
    if (requiredRoles.length && requiredRoles.every(role => roles.has(role))) {
      const match = submittedBuildMatch(peer.row, requiredRoles);
      if (match?.count) {
        const evidenced = { ...peer, sharedRoles: [...requiredRoles], submitted: match };
        const evidenceScopes: Array<'both' | 'role'> = similarPrice ? ['role', 'both'] : ['role'];
        for (const evidenceScope of evidenceScopes) {
          const group = report.sameBuild[evidenceScope];
          group.candidates++;
          if (peer.gap > 0) group.ahead.push(evidenced);
        }
      }
    }
    for (const shared of peer.sharedRoles) {
      const group = report.byRole.get(shared);
      if (!group) continue;
      group.role.candidates++;
      if (peer.gap > 0) group.role.ahead.push(peer);
      if (!similarPrice) continue;
      group.both.candidates++;
      if (peer.gap > 0) group.both.ahead.push(peer);
    }
    for (const scope of scopes) {
      report.candidates[scope]++;
      if (peer.gap > 0) report.ahead[scope].push(peer);
    }
  }
  return report;
}
