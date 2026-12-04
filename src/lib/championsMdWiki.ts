import type { CompactRow, WikiDex } from '../../shared/types.ts';
import snapshot from './champions-md-wiki-data.json' with { type: 'json' };
import { championsLearnset } from './typingCoverage.ts';
import { normWiki } from './wiki.ts';

const items: Record<string, { n: string; d: string }> = snapshot.items;
const moveIds = new Set(snapshot.moves);
const abilitiesByForm: Readonly<Record<string, readonly string[] | undefined>> = snapshot.abilitiesByForm;
const abilityIds = new Set(Object.values(snapshot.abilitiesByForm).flat().map(normWiki));

/** The broad dex is useful for other app features, but it is not a legality source. */
export function championsMdWikiDex(dex: WikiDex | null): WikiDex | null {
  if (!dex) return null;
  return {
    ...dex,
    moves: Object.fromEntries(Object.entries(dex.moves).filter(([id]) => moveIds.has(normWiki(id)))),
    abilities: Object.fromEntries(Object.entries(dex.abilities).filter(([id]) => abilityIds.has(normWiki(id)))),
    items: Object.fromEntries(Object.entries(items).map(([id, item]) => [
      id, { n: item.n, d: dex.items[id]?.d || item.d },
    ])),
  };
}

export function championsMdWikiAbilities(row: Pick<CompactRow, 'id' | 'sd' | 'n' | 's'>): readonly string[] {
  for (const name of [row.sd, row.id, row.n]) {
    const key = normWiki(name);
    if (Object.hasOwn(abilitiesByForm, key)) return abilitiesByForm[key] ?? [];
  }
  return [];
}

export function championsMdWikiMoves(row: Pick<CompactRow, 'id' | 'sd' | 'n' | 's'>): string[] {
  const exact = championsLearnset(row);
  const inherited = !exact && normWiki(row.id) === 'meowsticf'
    ? championsLearnset({ id: 'Meowstic', n: 'Meowstic', s: 'Meowstic', sd: 'meowstic' }) : undefined;
  return (exact ?? inherited ?? []).filter(id => moveIds.has(id));
}
