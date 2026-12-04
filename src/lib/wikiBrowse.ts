import type { CompactRow, WikiDex } from '../../shared/types.ts';
import { legal, typesOf } from '../../shared/scoring.ts';
import { normWiki, wikiAbilityNames } from './wiki.ts';

/** Link wiki abilities or observed/required items to legal draft-pool forms. */
export function wikiPoolLinks(
  rows: CompactRow[],
  dex: WikiDex | null,
  kind: 'ability' | 'item',
  requiredItemFor: (row: CompactRow) => string | null | undefined = row => row.i,
  abilityNamesFor: (row: CompactRow) => readonly string[] = row => wikiAbilityNames(dex, row),
): Map<string, CompactRow[]> {
  const links = new Map<string, CompactRow[]>();
  const seenForms = new Set<string>();
  const exactKeys = new Map<string, string>();
  for (const [id, entry] of Object.entries(kind === 'ability' ? dex?.abilities ?? {} : dex?.items ?? {})) {
    exactKeys.set(normWiki(id), normWiki(id));
    exactKeys.set(normWiki(entry.n), normWiki(id));
  }
  for (const row of rows) {
    if (!legal(row) || seenForms.has(row.id)) continue;
    seenForms.add(row.id);
    const values = kind === 'ability'
      ? abilityNamesFor(row)
      : [requiredItemFor(row), ...(row.it ?? []).map(entry => entry.name)];
    const rowKeys = new Set<string>();
    for (const value of values) {
      if (!value) continue;
      const key = normWiki(value);
      if (!key || key === 'other' || key === 'nothing' || key === 'none' || key === 'noitem') continue;
      rowKeys.add(exactKeys.get(key) ?? key);
    }
    for (const key of rowKeys) {
      const existing = links.get(key);
      if (existing) existing.push(row);
      else links.set(key, [row]);
    }
  }
  return links;
}

/** An empty type selection is unrestricted; otherwise at least one linked form must match. */
export function wikiMatchesType(rows: readonly CompactRow[], type: string): boolean {
  const want = type.trim().toLowerCase();
  return !want || rows.some(row => typesOf(row).some(value => value.trim().toLowerCase() === want));
}
