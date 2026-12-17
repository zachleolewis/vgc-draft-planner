import { calculate, Field, Generations, Move, Pokemon, toID, type StatsTable } from '@smogon/calc';
import type { CompactRow } from '../../shared/types.ts';
import md from './champions-md-wiki-data.json' with { type: 'json' };

const championData = Generations.get(0);
const mainline = Generations.get(9);

/** Some M-D additions have no entry in the older Champions data bundled with this calc. */
function includeFallback<Key, Entry>(primary: { get: (id: Key) => Entry | undefined; [Symbol.iterator]: () => IterableIterator<Entry> },
  fallback: { get: (id: Key) => Entry | undefined }): typeof primary {
  return {
    get: id => primary.get(id) ?? fallback.get(id),
    [Symbol.iterator]: () => primary[Symbol.iterator](),
  };
}

export const champions = {
  num: championData.num,
  species: includeFallback(championData.species, mainline.species),
  items: includeFallback(championData.items, mainline.items),
  abilities: includeFallback(championData.abilities, mainline.abilities),
  moves: includeFallback(championData.moves, mainline.moves),
  types: championData.types,
  natures: championData.natures,
};
const availableItems = new Set(Object.keys(md.items));
const availableMoves = new Set(md.moves);
const availableAbilities: Readonly<Record<string, string[] | undefined>> = md.abilitiesByForm;
const labels = { hp: 'hp', atk: 'atk', def: 'def', spa: 'spa', spd: 'spd', spe: 'spe' } as const;

export interface NotebookSet {
  name: string;
  species: string;
  item?: string;
  ability?: string;
  nature: string;
  points: Partial<StatsTable>;
  moves: string[];
}

export function findNotebookSpecies(name: string) {
  const id = toID(name);
  return champions.species.get(id) ?? (id.startsWith('mega')
    ? champions.species.get(toID(id.slice(4) + 'mega')) ??
      champions.species.get(toID(id.slice(4, -1) + 'mega' + id.slice(-1)))
    : undefined);
}

export function parseNotebookTeam(paste: string): { sets: NotebookSet[]; errors: string[] } {
  if (paste.length > 12_000) return { sets: [], errors: ['Paste one team of six Pokémon.'] };
  const errors: string[] = [];
  const sets: NotebookSet[] = [];
  const usedSpecies = new Set<string>();
  const usedItems = new Set<string>();
  const blocks = paste.trim().split(/\r?\n\s*\r?\n/).map(block => block.trim()).filter(Boolean);
  if (blocks.length !== 6) errors.push('Paste six sets separated by blank lines.');
  for (const block of blocks.slice(0, 6)) {
    const [header, ...lines] = block.split(/\r?\n/).map(line => line.trim());
    const [display, itemInput] = header.split(/\s+@\s+/, 2);
    const ungendered = display.replace(/\s+\(([MF])\)$/i, '');
    const form = ungendered.match(/\(([^()]+)\)$/)?.[1] ?? ungendered;
    const species = findNotebookSpecies(form);
    if (!species) {
      errors.push('Unknown Champions form: ' + form + '.');
      continue;
    }
    const base = toID(species.baseSpecies ?? species.name);
    if (usedSpecies.has(base)) errors.push(species.name + ' repeats a species.');
    usedSpecies.add(base);
    const item = itemInput && champions.items.get(toID(itemInput));
    if (itemInput && (!item || !availableItems.has(item.id))) errors.push(species.name + ' has an item outside the M-D item list.');
    if (item && usedItems.has(item.id)) errors.push(item.name + ' is used more than once.');
    if (item) usedItems.add(item.id);
    const set: NotebookSet = {
      name: species.name, species: species.name, item: item ? item.name : undefined,
      nature: 'Serious', points: {}, moves: [],
    };
    const error = (message: string) => errors.push(species.name + ': ' + message);
    for (const line of lines) {
      if (line.startsWith('- ')) {
        const move = champions.moves.get(toID(line.slice(2)));
        if (!move || !availableMoves.has(move.id)) error('Unknown M-D move ' + line.slice(2) + '.');
        else if (set.moves.includes(move.name)) error('Repeated move ' + move.name + '.');
        else set.moves.push(move.name);
      } else if (/^ability:/i.test(line)) {
        const ability = champions.abilities.get(toID(line.split(':')[1]));
        if (!ability) error('Enter a known Champions ability.');
        else if (availableAbilities[species.id]?.every(name => toID(name) !== ability.id)) error(ability.name + ' is unavailable on this form in the M-D dex.');
        else set.ability = ability.name;
      } else if (/^level:/i.test(line) && line.slice(6).trim() !== '50') {
        error('Use level 50.');
      } else if (/^(EVs|SP|Stat Points):/i.test(line)) {
        for (const stat of line.slice(line.indexOf(':') + 1).split('/')) {
          const match = /^(\d+)\s+(HP|Atk|Def|SpA|SpD|Spe)$/i.exec(stat.trim());
          if (!match) {
            error('Use Champions Stat Points, for example 32 SpA / 32 Spe / 2 HP.');
            continue;
          }
          const name = labels[match[2].toLowerCase() as keyof typeof labels];
          const value = Number(match[1]);
          if (name in set.points || value > 32) error('Stats must be unique and use at most 32 points each.');
          set.points[name] = value;
        }
      } else if (/ Nature$/i.test(line)) {
        const nature = champions.natures.get(toID(line.replace(/ Nature$/i, '')));
        if (nature) set.nature = nature.name;
        else error('Unknown nature.');
      } else if (/^IVs:/i.test(line) && line.slice(4).split('/').some(iv => !/^31\s+/i.test(iv.trim()))) {
        error('Champions uses 31 IVs for every stat.');
      } else if (/^(Tera Type|Gigantamax|Dynamax Level):/i.test(line)) {
        error('Remove main-series battle mechanics.');
      }
    }
    if (!set.ability) error('An ability is required.');
    if (set.moves.length !== 4) error('Enter four different moves.');
    if (Object.values(set.points).reduce((a, b) => a + b, 0) > 66) error('Use at most 66 Stat Points total.');
    sets.push(set);
  }
  return { sets, errors };
}

export type TargetBuild = 'balanced' | 'fast' | 'physical-bulk' | 'special-bulk';
export type Threat = { name: string; build: TargetBuild; moves: string[]; item: string; ability?: string };

const allocations: Record<TargetBuild, { nature: string; evs: Partial<StatsTable> }> = {
  balanced: { nature: 'Serious', evs: { hp: 16, spe: 16 } },
  fast: { nature: 'Timid', evs: { spe: 32, hp: 2 } },
  'physical-bulk': { nature: 'Bold', evs: { hp: 32, def: 32 } },
  'special-bulk': { nature: 'Calm', evs: { hp: 32, spd: 32 } },
};

export function defaultThreat(name: string, row?: Pick<CompactRow, 'sdm' | 'it'>, observations: string[] = []): Threat {
  const species = findNotebookSpecies(name);
  const moves = [...(row?.sdm ?? [])].sort((a, b) => (b.usage ?? 0) - (a.usage ?? 0))
    .map(entry => champions.moves.get(toID(entry.name))?.name).filter((move): move is NonNullable<typeof move> => Boolean(move));
  const relevant = observations.map(entry => entry.split(' · '))
    .filter(([actor]) => findNotebookSpecies(actor)?.name === species?.name);
  const knownMoves = relevant.filter(([, kind]) => kind === 'Move')
    .map(([, , value]) => champions.moves.get(toID(value ?? ''))?.name)
    .filter((move): move is NonNullable<typeof move> => Boolean(move));
  const knownItem = relevant.findLast(([, kind]) => kind === 'Item')?.[2];
  const ability = relevant.findLast(([, kind]) => kind === 'Ability')?.[2];
  const rankedItem = [...(row?.it ?? [])].sort((a, b) => b.pct - a.pct)
    .map(entry => champions.items.get(toID(entry.name))).find(Boolean);
  return { name: species?.name ?? name, build: 'balanced', moves: [...new Set([...knownMoves, ...moves])].slice(0, 4), ability,
    item: knownItem ?? (species?.baseSpecies ? '' : rankedItem?.name ?? '') };
}

const neutralDoubles = new Field({ gameType: 'Doubles' });

function makePokemon(set: NotebookSet): Pokemon {
  const base = new Pokemon(champions, set.species, { item: set.item, ability: set.ability, nature: set.nature, evs: set.points });
  const forme = Pokemon.getForme(champions, set.species, set.item);
  return forme === set.species ? base : new Pokemon(champions, forme, { nature: set.nature, evs: set.points });
}

function pressure(attacker: Pokemon, defender: Pokemon, moves: string[]) {
  let best: { move: string; min: number; max: number } | null = null;
  for (const name of moves) {
    const entry = champions.moves.get(toID(name));
    if (!entry || entry.category === 'Status') continue;
    const move = new Move(champions, entry.name, { ability: attacker.ability, item: attacker.item, species: attacker.name });
    const [low, high] = calculate(champions, attacker, defender, move, neutralDoubles).range();
    const min = Math.floor(100 * low / defender.maxHP());
    const max = Math.floor(100 * high / defender.maxHP());
    if (Number.isFinite(min) && Number.isFinite(max) && (!best || min > best.min || min === best.min && max > best.max))
      best = { move: entry.name, min, max };
  }
  return best;
}

const effectiveSpeed = (pokemon: Pokemon) => pokemon.item === 'Choice Scarf'
  ? Math.floor(pokemon.rawStats.spe * 1.5) : pokemon.rawStats.spe;

export function notebookOptions(sets: NotebookSet[], threats: Threat[]) {
  if (sets.length < 4 || !threats.length) return [];
  const targets = threats.flatMap(threat => {
    const species = findNotebookSpecies(threat.name);
    if (!species) return [];
    const item = champions.items.get(toID(threat.item))?.name;
    const stats = allocations[threat.build];
    const offensive = species.baseStats.atk > species.baseStats.spa ? { atk: 32 } : { spa: 32 };
    const evs = { ...offensive, ...stats.evs };
    if (Object.values(evs).reduce((a, b) => a + b, 0) > 66) {
      delete evs.atk;
      delete evs.spa;
    }
    return [{ threat, mon: new Pokemon(champions, species.name, { ...stats, evs, item, ability: champions.abilities.get(toID(threat.ability ?? ''))?.name }) }];
  });
  if (!targets.length) return [];
  const matrix = sets.map(set => {
    const own = makePokemon(set);
    return targets.map(({ threat, mon }) => {
      const damage = pressure(own, mon, set.moves);
      const incoming = pressure(mon, own, threat.moves);
      const speed = effectiveSpeed(own);
      const targetSpeed = effectiveSpeed(mon);
      return { from: set.name, to: threat.name, damage, incoming, speed, targetSpeed,
        value: Math.min(damage?.min ?? 0, 110) + (speed > targetSpeed ? 12 : 0) - Math.min(incoming?.max ?? 0, 120) * .3 };
    });
  });
  const options: { names: string[]; score: number; matchups: (typeof matrix)[number] }[] = [];
  for (let a = 0; a < sets.length; a++) {
    for (let b = a + 1; b < sets.length; b++) {
      for (let c = 0; c < sets.length; c++) {
        if (c === a || c === b) continue;
        for (let d = c + 1; d < sets.length; d++) {
          if (d === a || d === b) continue;
          const matchups = targets.map((_, index) => [matrix[a][index], matrix[b][index]].sort((x, y) => y.value - x.value)[0]);
          const coverage = targets.reduce((total, _, index) => total + Math.max(...[a, b, c, d].map(i => matrix[i][index].value)), 0);
          options.push({ names: [a, b, c, d].map(i => sets[i].name),
            score: coverage + matchups.reduce((total, entry) => total + entry.value * .65, 0), matchups });
        }
      }
    }
  }
  options.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  return options.filter(option => {
    const key = [...option.names].sort().join('|');
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 3);
}
