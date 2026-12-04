import type { CompactRow, WikiDex, RoleProfileEntry } from '../../shared/types.ts';
import { roleProfileOf } from '../../shared/scoring.ts';
import { pokemonBaseStats } from './wiki.ts';

export const statNames = ['HP', 'Attack', 'Defense', 'Special Attack', 'Special Defense', 'Speed'] as const;
export const statMax = 255;

export function statProfile(dex: WikiDex | null | undefined, row: CompactRow) {
  const raw = pokemonBaseStats(dex, row.id, row);
  const values = statNames.map((_, i) => {
    const value = raw?.[i];
    return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= statMax ? value : null;
  });
  const total = values.every((n): n is number => n != null) ? values.reduce((a, b) => a + b, 0) : null;
  return { values, total };
}
export function relative(value: number | null | undefined, reference: number | null | undefined): string | undefined {
  if (value == null || reference == null) return undefined;
  const diff = value - reference;
  return diff === 0 ? 'Tie' : diff > 0 ? '+' + diff : '−' + Math.abs(diff);
}

export function roleSupport(entry: RoleProfileEntry | undefined) {
  if (!entry) return { label: 'Not tagged' };
  const e = entry.evidence;
  if (e?.kind === 'submitted') {
    return { label: 'Submitted build', detail: e.count != null && e.sample != null ? e.count + ' / ' + e.sample + ' builds' : undefined };
  }
  return { label: e?.kind === 'capability' ? 'Possible tools' : 'Catalog tag', detail: e?.reasons?.join(', ') || undefined };
}

export function roleGroups(rows: CompactRow[]) {
  const roles = rows.map(row => new Map(roleProfileOf(row).map(entry => [entry.role, entry])));
  const union = [...new Set(roles.flatMap(byRole => [...byRole.keys()]))].sort((a,b) => a.localeCompare(b));
  const shared = union.filter(name => roles.every(byRole => byRole.has(name)));
  return { shared, other: union.filter(name => !shared.includes(name)), roles };
}
