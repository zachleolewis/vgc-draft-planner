import type { CompactRow } from '../../shared/types.ts';
import { typesOf } from '../../shared/scoring.ts';
import snapshot from './champions-coverage-data.json' with { type: 'json' };
import { normWiki } from './wiki.ts';

export const CHAMPIONS_COVERAGE_SOURCE = snapshot.source;

export const COVERAGE_TYPES = [
  'Normal',
  'Fire',
  'Water',
  'Electric',
  'Grass',
  'Ice',
  'Fighting',
  'Poison',
  'Ground',
  'Flying',
  'Psychic',
  'Bug',
  'Rock',
  'Ghost',
  'Dragon',
  'Dark',
  'Steel',
  'Fairy',
] as const;
export type CoverageType = (typeof COVERAGE_TYPES)[number];

type TypeMatchups = [weakAgainst: string, resistedBy?: string, immune?: string];

// Each row is a move type, then targets it hits for 2x, 0.5x, and 0x.
// Reference: https://github.com/smogon/pokemon-showdown/blob/master/data/typechart.ts
const MATCHUPS: Record<CoverageType, TypeMatchups> = {
  Normal: ['', 'Rock Steel', 'Ghost'],
  Fire: ['Grass Ice Bug Steel', 'Fire Water Rock Dragon'],
  Water: ['Fire Ground Rock', 'Water Grass Dragon'],
  Electric: ['Water Flying', 'Electric Grass Dragon', 'Ground'],
  Grass: ['Water Ground Rock', 'Fire Grass Poison Flying Bug Dragon Steel'],
  Ice: ['Grass Ground Flying Dragon', 'Fire Water Ice Steel'],
  Fighting: ['Normal Ice Rock Dark Steel', 'Poison Flying Psychic Bug Fairy', 'Ghost'],
  Poison: ['Grass Fairy', 'Poison Ground Rock Ghost', 'Steel'],
  Ground: ['Fire Electric Poison Rock Steel', 'Grass Bug', 'Flying'],
  Flying: ['Grass Fighting Bug', 'Electric Rock Steel'],
  Psychic: ['Fighting Poison', 'Psychic Steel', 'Dark'],
  Bug: ['Grass Psychic Dark', 'Fire Fighting Poison Flying Ghost Steel Fairy'],
  Rock: ['Fire Ice Flying Bug', 'Fighting Ground Steel'],
  Ghost: ['Psychic Ghost', 'Dark', 'Normal'],
  Dragon: ['Dragon', 'Steel', 'Fairy'],
  Dark: ['Psychic Ghost', 'Fighting Dark Fairy'],
  Steel: ['Ice Rock Fairy', 'Fire Water Electric Steel'],
  Fairy: ['Fighting Dragon Dark', 'Fire Poison Steel'],
};
const TYPE_NAMES = new Map(COVERAGE_TYPES.map((type) => [type.toLowerCase(), type]));
const learnsets: Record<string, string[] | undefined> = snapshot.learnsets;
const moves: Record<string, (string | number)[] | undefined> = snapshot.moves;

function oneTypeEffect(attack: CoverageType, defend: CoverageType): number {
  const [strong, resisted, immune] = MATCHUPS[attack];
  if (strong.split(' ').includes(defend)) return 2;
  if (resisted?.split(' ').includes(defend)) return 0.5;
  if (immune?.split(' ').includes(defend)) return 0;
  return 1;
}

export function typeEffect(attack: CoverageType, defense: readonly CoverageType[]): number {
  return defense.reduce((multiplier, type) => multiplier * oneTypeEffect(attack, type), 1);
}

type DefCoverage = { multiplier: number; types: CoverageType[] };
export function defenseCoverage(rawTypes: readonly string[]): DefCoverage[] | null {
  const normalized = rawTypes.map((type) => TYPE_NAMES.get(type.trim().toLowerCase()));
  if (!normalized.length || normalized.some((type) => !type)) return null;
  const types = [...new Set(normalized)] as CoverageType[];
  return [4, 2, 0.5, 0.25, 0]
    .map((multiplier) => ({
      multiplier,
      types: COVERAGE_TYPES.filter((type) => typeEffect(type, types) === multiplier),
    }))
    .filter((group) => group.types.length > 0);
}

const BATTLE_FORM_LEARNSETS: Record<string, string | undefined> = {
  aegislashblade: 'aegislash',
  darmanitanzen: 'darmanitan',
  darmanitangalarzen: 'darmanitangalar',
  eiscuenoice: 'eiscue',
  floette: 'floetteeternal',
  mimikyubusted: 'mimikyu',
  morpekohangry: 'morpeko',
  palafinhero: 'palafin',
  tatsugiricurly: 'tatsugiri',
  tatsugiridroopy: 'tatsugiri',
  tatsugiristretchy: 'tatsugiri',
};

export function championsLearnset(row: Pick<CompactRow, 'sd' | 'id' | 's' | 'n'>): readonly string[] | undefined {
  for (const name of [row.sd, row.id, row.n]) {
    const id = normWiki(name);
    if (!id) continue;
    if (learnsets[id]) return learnsets[id];
    // Mega Evolution is a battle transformation, not a separately taught moveset.
    const base = id.replace(/^mega|mega[xyz]?$/g, '');
    const battleBase = BATTLE_FORM_LEARNSETS[base] || base;
    if (battleBase !== id && learnsets[battleBase]) return learnsets[battleBase];
    if (id !== base && learnsets[normWiki(row.s)]) return learnsets[normWiki(row.s)];
  }
  return undefined;
}

const CONDITIONAL_OR_FIXED = new Set([
  'bide',
  'counter',
  'comeuppance',
  'dragonrage',
  'endeavor',
  'finalgambit',
  'fissure',
  'guillotine',
  'hiddenpower',
  'horndrill',
  'judgment',
  'magiccoat',
  'metalburst',
  'mimic',
  'mirrorcoat',
  'naturalgift',
  'naturesmadness',
  'naturepower',
  'nightshade',
  'psywave',
  'revelationdance',
  'ruination',
  'seismictoss',
  'sheercold',
  'sonicboom',
  'struggle',
  'superfang',
  'synchronoise',
  'technoblast',
  'terablast',
  'terastarstorm',
  'terrainpulse',
  'trumpcard',
  'weatherball',
]);

function moveTypeEffect(id: string, moveType: CoverageType, target: CoverageType): number {
  if (id === 'freezedry' && target === 'Water') return 2;
  if (id === 'flyingpress') return oneTypeEffect('Fighting', target) * oneTypeEffect('Flying', target);
  if (id === 'thousandarrows' && target === 'Flying') return 1;
  return oneTypeEffect(moveType, target);
}

export interface CoverageExample {
  id: string;
  name: string;
  type: CoverageType;
  power: number;
}

export interface AttackCoverageRow {
  target: CoverageType;
  stab: CoverageExample[];
  other: CoverageExample[];
}

export function buildAttackCoverage(
  row: Pick<CompactRow, 'sd' | 'id' | 's' | 'n' | 'types'>,
  allowedMoveIds?: readonly string[],
): { rows: AttackCoverageRow[]; omitted: string[] } | null {
  const ids = allowedMoveIds ?? championsLearnset(row);
  if (!ids) return null;
  const ownTypes = new Set(typesOf(row).map((type) => type.toLowerCase()));
  const pool: CoverageExample[] = [];
  const omitted: string[] = [];
  for (const id of ids) {
    const move = moves[id];
    if (!move) continue;
    const [name, typeLabel, power] = move;
    if (typeof name !== 'string' || typeof typeLabel !== 'string' || typeof power !== 'number') continue;
    const type = TYPE_NAMES.get(typeLabel.toLowerCase());
    if (!type) continue;
    if (CONDITIONAL_OR_FIXED.has(id)) {
      omitted.push(name);
      continue;
    }
    pool.push({ id, name, type, power });
  }
  pool.sort((a, b) => b.power - a.power || a.name.localeCompare(b.name));
  const rows = COVERAGE_TYPES.map((target) => {
    const hits = pool.filter((move) => moveTypeEffect(move.id, move.type, target) > 1);
    return {
      target,
      stab: hits.filter((move) => ownTypes.has(move.type.toLowerCase())),
      other: hits.filter((move) => !ownTypes.has(move.type.toLowerCase())),
    };
  }).filter((hit) => hit.stab.length || hit.other.length);
  return { rows, omitted: omitted.sort() };
}

const DEFENSIVE_ABILITIES: Record<string, string | undefined> = {
  desolateland: 'Water attacks fail while extremely harsh sunlight is active.',
  dryskin: 'Immune to Water attacks; takes extra damage from Fire attacks.',
  eartheater: 'Immune to Ground attacks; restores HP when hit.',
  flashfire: 'Immune to Fire attacks.',
  filter: 'Reduces damage from super-effective attacks.',
  fluffy: 'Reduces damage from contact moves; increases damage from Fire attacks.',
  heatproof: 'Reduces damage from Fire attacks.',
  levitate: 'Immune to most Ground attacks while ungrounded.',
  lightningrod: 'Immune to Electric attacks; redirects eligible Electric moves.',
  motordrive: 'Immune to Electric attacks; may boost Speed.',
  primordialsea: 'Fire attacks fail while heavy rain is active.',
  purifyingsalt: 'Reduces damage from Ghost attacks.',
  sapsipper: 'Immune to Grass attacks; may boost Attack.',
  solidrock: 'Reduces damage from super-effective attacks.',
  stormdrain: 'Immune to Water attacks; redirects eligible Water moves.',
  thickfat: 'Reduces damage from Fire and Ice attacks.',
  voltabsorb: 'Immune to Electric attacks; restores HP when hit.',
  waterabsorb: 'Immune to Water attacks; restores HP when hit.',
  wellbakedbody: 'Immune to Fire attacks; may boost Defense.',
  wonderguard: 'Blocks most damaging attacks that are not super effective.',
};

export function defensiveAbilityNotes(abilities: readonly string[]): { name: string; note: string }[] {
  return [...new Set(abilities)].flatMap((name) => {
    const note = DEFENSIVE_ABILITIES[normWiki(name)];
    return note ? [{ name, note }] : [];
  });
}
