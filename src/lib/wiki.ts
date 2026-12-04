import type {
  CompactRow,
  ComputedMetrics,
  WikiAbility,
  WikiDex,
  WikiItem,
  WikiMove,
  WikiPokemon,
} from '../../shared/types.ts';
import { legal } from '../../shared/scoring.ts';

export const STAT_LABELS = ['HP', 'Atk', 'Def', 'SpA', 'SpD', 'Spe'] as const;

export function baseStatColor(value: number): string {
  if (value >= 120) return 'var(--good)';
  if (value >= 85) return 'var(--sel)';
  if (value < 60) return 'var(--bad)';
  return 'var(--accent, var(--cost))';
}

export type WikiKind = 'move' | 'ability' | 'item';

export type WikiResolvedEntry =
  | { kind: 'move'; id: string; entry: WikiMove }
  | { kind: 'ability'; id: string; entry: WikiAbility }
  | { kind: 'item'; id: string; entry: WikiItem };

/** Normalize a move, ability, or item identifier for wiki lookup. */
export function normWiki(value: string | null | undefined): string {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/** Look up a Pokémon's wiki entry by ID. */
export function wikiPokemon(wikiDex: WikiDex | null | undefined, id: string): WikiPokemon | null {
  return wikiDex?.pokemon?.[id] ?? null;
}

/** Form-local ability names, preferring the dex over observed catalog data. */
export function wikiAbilityNames(wikiDex: WikiDex | null | undefined, row: CompactRow): string[] {
  const abilities = wikiPokemon(wikiDex, row.id)?.ab;
  if (abilities?.length) return abilities;
  return [...new Set([...(row.ec?.abilityForms ?? []).map(form => form.ability), ...(row.ab ?? []).map(entry => entry.name)])];
}

/** Look up a move entry by normalized ID or display name. */
export function wikiMove(wikiDex: WikiDex | null | undefined, nameOrId: string): (WikiMove & { id: string }) | null {
  if (!wikiDex?.moves) return null;
  const key = normWiki(nameOrId);
  if (!key) return null;
  const exact = wikiDex.moves[key];
  if (exact) return { ...exact, id: key };
  for (const [id, entry] of Object.entries(wikiDex.moves)) {
    if (normWiki(entry.n).includes(key)) {
      return { ...entry, id };
    }
  }
  return null;
}

/** Look up an ability entry by normalized ID or display name. */
export function wikiAbility(
  wikiDex: WikiDex | null | undefined,
  nameOrId: string
): (WikiAbility & { id: string }) | null {
  if (!wikiDex?.abilities) return null;
  const key = normWiki(nameOrId);
  if (!key) return null;
  const exact = wikiDex.abilities[key];
  if (exact) return { ...exact, id: key };
  for (const [id, entry] of Object.entries(wikiDex.abilities)) {
    if (normWiki(entry.n).includes(key)) {
      return { ...entry, id };
    }
  }
  return null;
}

/** Look up an item entry by normalized ID or display name. */
export function wikiItem(wikiDex: WikiDex | null | undefined, nameOrId: string): (WikiItem & { id: string }) | null {
  if (!wikiDex?.items) return null;
  const key = normWiki(nameOrId);
  if (!key) return null;
  const exact = wikiDex.items[key];
  if (exact) return { ...exact, id: key };
  for (const [id, entry] of Object.entries(wikiDex.items)) {
    if (normWiki(entry.n).includes(key)) {
      return { ...entry, id };
    }
  }
  return null;
}

/** Resolve a move, ability, or item query into a typed wiki result. */
export function searchWikiEntry(
  wikiDex: WikiDex | null | undefined,
  kind: WikiKind,
  query: string
): WikiResolvedEntry | null {
  if (kind === 'move') {
    const hit = wikiMove(wikiDex, query);
    return hit ? { kind: 'move', id: hit.id, entry: hit } : null;
  }
  if (kind === 'ability') {
    const hit = wikiAbility(wikiDex, query);
    return hit ? { kind: 'ability', id: hit.id, entry: hit } : null;
  }
  const hit = wikiItem(wikiDex, query);
  return hit ? { kind: 'item', id: hit.id, entry: hit } : null;
}

/** Return whether a Pokémon's learnset includes a move matching `moveQuery`. */
export function pokemonLearnsMove(wikiDex: WikiDex | null | undefined, id: string, moveQuery: string): boolean {
  const p = wikiPokemon(wikiDex, id);
  if (!p?.mv?.length || !wikiDex?.moves) return false;
  const q = normWiki(moveQuery);
  if (!q) return true;
  if (p.mv.includes(q)) return true;
  return p.mv.some((mId) => normWiki(wikiDex.moves[mId]?.n || mId).includes(q));
}

/** Return whether a Pokémon can have an ability matching `abilityQuery`. */
export function pokemonHasAbility(wikiDex: WikiDex | null | undefined, id: string, abilityQuery: string): boolean {
  const p = wikiPokemon(wikiDex, id);
  if (!p?.ab?.length) return false;
  const q = normWiki(abilityQuery);
  if (!q) return true;
  return p.ab.some((a) => normWiki(a).includes(q));
}

/** Return a Pokémon's 6-element base stat array [HP, Atk, Def, SpA, SpD, Spe] if available. */
export function pokemonBaseStats(
  wikiDex: WikiDex | null | undefined,
  id: string,
  row?: Pick<CompactRow, 'baseStats'> | null
): number[] | null {
  const fromWiki = wikiPokemon(wikiDex, id)?.bs;
  if (Array.isArray(fromWiki) && fromWiki.length >= 6) return fromWiki;
  const bs = row?.baseStats;
  if (!bs) return null;
  return [bs.hp, bs.atk, bs.def, bs.spa, bs.spd, bs.spe];
}

/** Calculate Level 50 speed stat given base speed, IV, EV, and nature multiplier. */
export function lv50Speed(base: number, iv: number, ev: number, mult: number): number | null {
  if (!Number.isFinite(base) || base <= 0) return null;
  return Math.floor((Math.floor(((2 * base + iv + Math.floor(ev / 4)) * 50) / 100) + 5) * mult);
}

export interface WikiPoolFilterOptions {
  data: CompactRow[];
  wikiDex: WikiDex | null | undefined;
  kind: WikiKind;
  resolvedId: string;
  takenIds: Set<string>;
  onlyAvailable: boolean;
  onlyAffordable: boolean;
  budgetLeft: number;
  computedMap: Map<string, ComputedMetrics>;
  abilityNamesFor?: (row: CompactRow) => readonly string[];
  moveLearnsetFor?: (row: CompactRow) => readonly string[] | undefined;
  requiredItemFor?: (row: CompactRow) => string | null | undefined;
}

/** Filter and rank draft pool Pokémon that learn a move, have an ability, or use an item. */
export function matchingPoolForWiki({
  data,
  wikiDex,
  kind,
  resolvedId,
  takenIds,
  onlyAvailable,
  onlyAffordable,
  budgetLeft,
  computedMap,
  moveLearnsetFor,
  abilityNamesFor = row => wikiAbilityNames(wikiDex, row),
  requiredItemFor = row => row.i,
}: WikiPoolFilterOptions): CompactRow[] {
  if (!wikiDex || !resolvedId) return [];
  return data
    .filter((row) => {
      const wp = wikiDex.pokemon?.[row.id];

      if (kind === 'move' && !(moveLearnsetFor ? moveLearnsetFor(row) : wp?.mv)?.includes(resolvedId)) return false;
      if (kind === 'ability' && !abilityNamesFor(row).some(a => normWiki(a) === normWiki(resolvedId) || normWiki(a) === normWiki(wikiDex.abilities[resolvedId]?.n))) return false;
      if (kind === 'item') {
        const reqMatch = normWiki(requiredItemFor(row)) === normWiki(resolvedId);
        const itMatch = (row.it || []).some((it) => normWiki(it.name) === resolvedId);
        if (!reqMatch && !itMatch) return false;
      }
      if (onlyAvailable && (takenIds.has(row.id) || !legal(row))) return false;
      if (onlyAffordable && (row.c == null || row.c > budgetLeft)) return false;
      return true;
    })
    .sort(
      (a, b) =>
        (computedMap.get(b.id)?.balanced ?? -1) - (computedMap.get(a.id)?.balanced ?? -1) || (a.c ?? 99) - (b.c ?? 99)
    );
}

/** Ordered browsable entries; exact and prefix results precede substring matches. */
export function wikiCandidates(
  wikiDex: WikiDex | null | undefined,
  kind: WikiKind | 'pokemon',
  query: string,
  data: CompactRow[],
  filterEntry?: (id: string) => boolean
): { id: string; name: string }[] {
  const bucket =
    kind === 'move'
      ? wikiDex?.moves
      : kind === 'ability'
        ? wikiDex?.abilities
        : kind === 'item'
          ? wikiDex?.items
          : null;
  const rows =
    kind === 'pokemon'
      ? data.map((row) => ({ id: row.id, name: row.n }))
      : Object.entries(bucket ?? {}).map(([id, entry]) => ({ id, name: entry.n }));
  const q = normWiki(query);
  function rank(id: string, name: string) {
    const key = normWiki(name);
    if (key === q || normWiki(id) === q) return 0;
    if (key.startsWith(q) || normWiki(id).startsWith(q)) return 1;
    if (key.includes(q) || normWiki(id).includes(q)) return 2;
    return 3;
  }
  return rows
    .map((row) => ({ ...row, rank: rank(row.id, row.name) }))
    .filter((row) => row.rank < 3 && (!filterEntry || filterEntry(row.id)))
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map(({ id, name }) => ({ id, name }));
}


export type WikiSuggestion = { kind: WikiKind | 'pokemon'; id: string; name: string };

/** Search the same catalog as Wiki browse, independent of its active category and filters. */
export function wikiSearchSuggestions(
  dex: WikiDex | null | undefined, data: CompactRow[], query: string,
): WikiSuggestion[] {
  const q = normWiki(query);
  if (!q) return [];
  const kinds = ['pokemon', 'move', 'ability', 'item'] as const;
  return kinds.flatMap(kind => wikiCandidates(dex, kind, kind === 'pokemon' ? '' : q, data).flatMap(row => {
    const keys = [normWiki(row.id), normWiki(row.name)];
    const mega = kind === 'pokemon' && row.name.match(/^(.+)-Mega(?:-([XY]))?$/i);
    if (mega) keys.push(normWiki('Mega ' + mega[1] + (mega[2] ?? '')));
    const rank = keys.includes(q) ? 0 : keys.some(key => key.startsWith(q)) ? 1
      : keys.some(key => key.includes(q)) ? 2 : 3;
    return rank < 3 ? [{ ...row, kind, rank }] : [];
  })).sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .slice(0, 10).map(({ kind, id, name }) => ({ kind, id, name }));
}
