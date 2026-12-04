import type { CompactRow, WikiDex, WikiMove } from '../../shared/types.ts';
import { championsMdWikiMoves } from './championsMdWiki.ts';

export type LearnsetRow = WikiMove & { id: string };

export function championsLearnsetRows(row: CompactRow, dex: WikiDex | null): LearnsetRow[] {
  return championsMdWikiMoves(row).flatMap(id => {
    const move = dex?.moves[id];
    return move ? [{ ...move, id }] : [];
  }).sort((a, b) => a.n.localeCompare(b.n));
}

export function fmtMoveAcc(acc: number | boolean | undefined): string {
  if (acc === true) return 'Always hits';
  return typeof acc === 'number' ? `${acc}%` : '—';
}

const moveTargets: Record<string, string> = { normal: "One adjacent Pokemon", any: "One Pokemon", self: "User",
  allAdjacentFoes: "Adjacent foes", allAdjacent: "All adjacent Pokemon", all: "Everyone",
  adjacentAlly: "Adjacent ally", adjacentAllyOrSelf: "User or adjacent ally", adjacentFoe: "One adjacent foe",
  allySide: "User\u0027s side", foeSide: "Foe\u0027s side", allyTeam: "User\u0027s team", randomNormal: "Random adjacent foe",
};
export function fmtMoveTarget(target: string) {
  return moveTargets[target] ?? (target?.replace(/([a-z])([A-Z])/g, "$1 $2") || "-");
}
