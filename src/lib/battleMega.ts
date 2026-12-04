import type { CompactRow } from '../../shared/types.ts';

export function isMegaForm(row: Pick<CompactRow, 'n'>): boolean {
  return /(?:^Mega[ -]|-Mega(?:-|$))/i.test(row.n);
}

/** Can the two listed forms actually appear in the same battle? */
export function formsCanPair(a: CompactRow, b: CompactRow): boolean {
  return a.s !== b.s && !(isMegaForm(a) && isMegaForm(b));
}

/** Resolve only known starting forms; never assume a Mega's typing is shared. */
export function megaBase(row: CompactRow, catalog: ReadonlyMap<string, CompactRow>): CompactRow | undefined {
  const variants: Record<string, string> = {
    'Floette-Mega': 'Floette-Eternal',
    'Meowstic-M-Mega': 'Meowstic',
    'Meowstic-F-Mega': 'Meowstic-F',
    'Mega Tatsugiri': 'Tatsugiri',
  };
  const id = variants[row.id] ?? row.id.replace(/^Mega[ -]|-Mega(?:-[XYZ])?$/gi, '');
  const base = catalog.get(id);
  return base && base.s === row.s && !isMegaForm(base) ? base : undefined;
}
