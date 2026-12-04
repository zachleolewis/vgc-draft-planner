import type { CompactRow } from '../../shared/types.ts';

export function targetIds(
  watchlist: readonly string[],
  buckets: Record<string, string>,
  chains: Record<string, readonly string[]>,
): string[] {
  return [...new Set([...watchlist, ...Object.keys(buckets), ...Object.values(chains).flat()])];
}

type Card = Pick<CompactRow, 'id' | 's' | 'n'>;
type Occupant = { card: Card; owner: string; mine: boolean };

export function targetOccupants(
  rosters: Record<string, readonly string[]>,
  cards: ReadonlyMap<string, Card>,
  ownerName: (id: string) => string,
  ownId: string | undefined,
) {
  const bySpecies = new Map<string, Occupant>();
  const byForm = new Map<string, Occupant>();
  for (const [owner, ids] of Object.entries(rosters)) {
    for (const id of ids) {
      const card = cards.get(id);
      if (!card) continue;
      const occupant = { card, owner: ownerName(owner), mine: owner === ownId };
      byForm.set(id, occupant);
      bySpecies.set(card.s, occupant);
    }
  }
  return { byForm, bySpecies };
}
