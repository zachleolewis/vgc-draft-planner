const fieldNames = ['Snow', 'Rain', 'Sun', 'Sand', 'Grassy Terrain', 'Psychic Terrain', 'Electric Terrain', 'Misty Terrain'];

const aliases: ReadonlyMap<string, readonly string[]> = new Map([
  ['speed control', ['Tailwind setter', 'Speed drops', 'Turn order support']],
  ['trick room', ['Trick Room setter']],
  ['fake out / intimidate', ['Fake Out', 'Intimidate']],
  ['pivot', ['Switching pivot']],
  ['disruption', ['Taunt or Encore', 'Sleep disruption', 'Status control', 'Special damage reduction', 'Boost reset', 'Spread protection']],
  ['screens', ['Screens or Aurora Veil']],
  ['weather / terrain', fieldNames.map(field => field + ' setter')],
  ['weather / terrain abuser', fieldNames.map(field => field + ' beneficiary')],
  ['priority / cleaner', ['Priority attacker']],
]);

/**
 * A saved broad label remains a single criterion: any precise alternative
 * satisfies it. A precise criterion never matches its old broad parent.
 * Keep the original name first for old catalogs and exact custom labels.
 */
export function roleAlternatives(name: string): readonly string[] {
  const related = aliases.get(name.trim().toLowerCase());
  return related ? [name, ...related] : [name];
}

const retiredWithoutEquivalent = new Set([
  'bulky support', 'team cleric / healing', 'self-recovery', 'hazards / removal',
  'special attacker', 'physical attacker', 'setup sweeper', 'commander package',
]);

/** Archived filters stay strict and removable rather than silently matching everything. */
export function isRetiredRole(name: string): boolean {
  return retiredWithoutEquivalent.has(name.trim().toLowerCase());
}
