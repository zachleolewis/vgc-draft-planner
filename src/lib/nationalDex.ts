import dex from './national-dex.json' with { type: 'json' };

const nationalDex: Partial<Record<string, number>> = dex;

/** Forms of the same species share a National Pokédex number. */
export function nationalDexNumber(species: string): number | undefined {
  return Object.hasOwn(nationalDex, species) ? nationalDex[species] : undefined;
}
