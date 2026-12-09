import type { MegaOwnership } from '../../shared/types.ts';

export function isMegaOwnership(value: unknown): value is MegaOwnership {
  return value === 'split' || value === 'species';
}

/** Global draft rights: normal forms share species rights; separately priced Megas have their own rights. */
export function draftClaim(id: string, species: string, policy: MegaOwnership = 'split'): string {
  const form = id.trim();
  if (policy === 'split' && /(?:^Mega[ -]|[ -]Mega(?:[ -]|$))/i.test(form)) {
    const canonical = form.replace(/^Mega[ -]+(.+?)(?:[ -]+([XYZ]))?$/i, (_, base: string, variant?: string) =>
      base + '-Mega' + (variant ?? ''));
    return 'mega:' + canonical.toLowerCase().replace(/[^a-z0-9]+/g, '');
  }
  return species;
}
