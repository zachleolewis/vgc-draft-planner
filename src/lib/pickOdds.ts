
import { prepareBudgetFrontier } from './pickBudget.ts';

import type { FormOwnership, MegaOwnership } from '../../shared/types.ts';
import { draftClaim, rosterClaim } from './draftOwnership.ts';

export type PickCandidate = {
  id: string;
  name: string;
  species: string;
  points: number;
  strength: number;
  roles: { role: string; share: number }[];
};

export interface PickCoach {
  id: string;
  remainingPoints: number | null;
  remainingSlots: number;
  roster: string[];
  rosterSpecies?: string[];
}

export interface PickOddsInput {
  pool: PickCandidate[];
  coaches: PickCoach[];
  turns: string[];
  target: string;
  trials?: number;
  megaOwnership?: MegaOwnership;
  formOwnership?: FormOwnership;
}

const strategies = [
  { strength: .78, fit: .16, scarce: .06, cost: .10, temperature: .09 },
  { strength: .50, fit: .35, scarce: .15, cost: .14, temperature: .12 },
  { strength: .55, fit: .20, scarce: .10, cost: .32, temperature: .14 },
] as const;

export const MAX_INTERVENING_PICKS = 16;
type CoachState = PickCoach & { covered: Set<string>; species: Set<string> };
type Choice = { row: PickCandidate; fit: number; scarce: number; cost: number; opportunity: number; reservePressure: number };
export type PickModel = 'ratio' | 'reserve' | 'frontier' | 'blend';
type PickOptions = { model?: PickModel; limit?: number };
type RankedPick = { id: string; name: string; probability: number; min: number; max: number };
type Outlook = { picks: RankedPick[]; reason: string; intervening: number; trials: number; completed: number };

function seededRandom(key: string) {
  let seed = 2166136261;
  for (let i = 0; i < key.length; i++) seed = Math.imul(seed ^ key.charCodeAt(i), 16777619);
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function feasible(pool: PickCandidate[], unavailable: (row: PickCandidate) => boolean, coach: CoachState) {
  const remaining = coach.remainingPoints;
  if (remaining === null || coach.remainingSlots < 1) return [];
  const all = pool.filter(row => !unavailable(row) && row.points <= remaining);
  const minimumBySpecies = new Map<string, number>();
  for (const row of all) minimumBySpecies.set(row.species, Math.min(row.points, minimumBySpecies.get(row.species) ?? Infinity));
  if (minimumBySpecies.size < coach.remainingSlots) return [];
  const prices = [...minimumBySpecies].sort((a,b) => a[1]-b[1] || a[0].localeCompare(b[0]));
  const slotsAfter = coach.remainingSlots - 1;
  const cheapest = prices.slice(0, slotsAfter);
  const reserve = cheapest.reduce((sum, [, price]) => sum + price, 0);
  const reserved = new Map(cheapest);
  const feasibleRows: {row: PickCandidate; slack: number}[] = [];
  for (const row of all) {
    const ownReserve = reserved.get(row.species);
    const needed = ownReserve === undefined ? reserve : reserve - ownReserve + prices[slotsAfter][1];
    const slack = remaining - row.points - needed;
    if (slack >= 0) feasibleRows.push({ row, slack });
  }
  return feasibleRows;
}

function features(
  candidates: ReturnType<typeof feasible>, coach: CoachState, opportunity: (row: PickCandidate) => number,
): Choice[] {
  const alternatives = new Map<string, Set<string>>();
  for (const {row} of candidates) for (const {role} of row.roles) {
    if (!alternatives.has(role)) alternatives.set(role, new Set());
    alternatives.get(role)!.add(row.species);
  }
  const allowance = (coach.remainingPoints ?? 0) / coach.remainingSlots;
  return candidates.map(({row, slack}) => {
    const opens = row.roles.filter(({role}) => !coach.covered.has(role));
    const best = [...opens].sort((a,b) => b.share-a.share).slice(0, 2);
    const fit = (best[0]?.share ?? 0) * .7 + (best[1]?.share ?? 0) * .3;
    const scarce = Math.max(0, ...best.map(({role,share}) => share / (1 + ((alternatives.get(role)?.size ?? 1) - 1)/6)));
    const later = coach.remainingSlots > 1;
    return { row, fit, scarce, opportunity: opportunity(row),
      cost: later ? Math.min(2, row.points / Math.max(1, allowance)) : 0,
      reservePressure: later ? 1 / (1 + slack / (coach.remainingSlots - 1)) : 0 };

  });
}

function distribution(choices: Choice[], strategy: typeof strategies[number], model: PickModel): number[] {
  const utilities = choices.map(({row,fit,scarce,cost,opportunity,reservePressure}) => {
    const budget = model === 'ratio' ? strategy.cost * cost
      : model === 'reserve' ? .45 * strategy.cost * cost + .35 * strategy.strength * reservePressure
      : model === 'frontier' ? .75 * strategy.strength * opportunity
      : .35 * strategy.cost * cost + .50 * strategy.strength * opportunity;
    return (strategy.strength * row.strength + strategy.fit * fit + strategy.scarce * scarce - budget) / strategy.temperature;
  });
  const high = Math.max(...utilities);
  const weights = utilities.map(u => Math.exp(u-high));
  const sum = weights.reduce((total,w) => total + w,0);
  return weights.map(w=>w/sum);
}

function draw(weights: number[], u: number): number {
  for(let i=0;i<weights.length;i++) {
    u -= weights[i];
    if (u <= 0) return i;
  }
  return weights.length-1;
}

export function nextPickOdds(input: PickOddsInput, { model = 'blend', limit = 3 }: PickOptions = {}): Outlook {
  const intervening = input.turns.indexOf(input.target);
  const empty = (reason: string, trials = 0, completed = 0): Outlook =>
    ({ picks: [], reason, intervening, trials, completed });
  if (intervening < 0) return empty('This coach has no remaining pick.');
  if (intervening > MAX_INTERVENING_PICKS) return empty('Too many intervening picks for a useful estimate.');
  const ordered = input.turns.slice(0, intervening+1);
  const relevant = new Set(ordered);
  const coaches = new Map(input.coaches.map(coach => [coach.id, coach]));
  if ([...relevant].some(id => !coaches.has(id) || coaches.get(id)!.remainingPoints === null))
    return empty('A coach in this turn sequence has an unknown budget.');

  const legalPool = [...input.pool].filter(row => Number.isFinite(row.points) && row.points > 0 && Number.isFinite(row.strength))
    .sort((a,b) => a.id.localeCompare(b.id));
  const rowById = new Map(input.pool.map(row=>[row.id,row]));
  const species = (coach: PickCoach, id: string, index: number) => coach.rosterSpecies?.[index] ?? rowById.get(id)?.species ?? id;
  const policy = input.formOwnership ?? { megaOwnership: input.megaOwnership ?? 'species' };
  const claim = (id: string, species: string) => draftClaim(id, species, policy);
  const claims = new Map(legalPool.map(row => [row.id, claim(row.id, row.species)]));
  const pool = legalPool.map(row => ({...row, species: rosterClaim(row.id, row.species, policy)}));
  const taken = new Set(input.coaches.flatMap(coach => coach.roster.map((id, i) => claim(id, species(coach,id,i)))));
  const usesFrontier = model === 'frontier' || model === 'blend';
  const frontier = usesFrontier && ordered.some(id => coaches.get(id)!.remainingSlots > 1)
    ? prepareBudgetFrontier(pool) : null;
  const base = new Map(input.coaches.filter(coach => relevant.has(coach.id)).map(coach=>[coach.id,{
    ...coach,
    species: new Set(coach.roster.map((id,i) => rosterClaim(id, species(coach,id,i), policy))),
    covered: new Set(coach.roster.flatMap(id=>rowById.get(id)?.roles.map(r=>r.role) ?? [])),
  }]));
  const rand = seededRandom(JSON.stringify([ordered, input.coaches.map(c=>[c.id,c.remainingPoints,c.remainingSlots,c.roster])]));
  const trials = intervening === 0 ? 1 : Math.max(32, Math.min(512, Math.floor(input.trials ?? 128)));
  const totals = new Map<string, number[]>();
  let completed=0;

  for (let trial=0; trial<trials; trial++) {
    const simulation = new Set(taken);
    const state = new Map([...base].map(([id,coach]) => [id,{...coach,covered:new Set(coach.covered),species:new Set(coach.species)}]));
    const policy = new Map([...state.keys()].map(id=>[id,strategies[Math.floor(rand()*strategies.length)]]));
    for (let step=0; step<ordered.length; step++) {
      const id=ordered[step];
      const coach=state.get(id)!;
      const unavailable = (row: PickCandidate) => simulation.has(claims.get(row.id)!) || coach.species.has(row.species);
      const feasibleRows = feasible(pool,unavailable,coach);
      if (!feasibleRows.length) break;
      const opportunity = frontier?.(unavailable, coach.remainingPoints!, coach.remainingSlots - 1) ?? (() => 0);
      const choices = features(feasibleRows, coach, opportunity);
      if (step === intervening) {
        completed++;
        for (const [i,strategy] of strategies.entries()) {
          const probabilities = distribution(choices,strategy,model);
          for (const [j, {row}] of choices.entries()) {
            const bucket=totals.get(row.id) ?? Array<number>(strategies.length).fill(0);
            bucket[i]+=probabilities[j];
            totals.set(row.id,bucket);
          }
        }
        break;
      }
      const {row} = choices[draw(distribution(choices,policy.get(id)!,model),rand())];
      simulation.add(claims.get(row.id)!);
      coach.species.add(row.species);
      coach.remainingPoints = coach.remainingPoints! - row.points;
      coach.remainingSlots--;
      for (const {role} of row.roles) coach.covered.add(role);
    }
  }
  if (!completed) return empty('No budget-feasible pick was found.',trials,completed);
  if (completed/trials < .8) return empty('Too few scenarios could complete this turn sequence.',trials,completed);
  const picks = [...totals].map(([id, values])=>{
    const weights=values.map(value=>value/completed);
    return {id,name:rowById.get(id)!.name,probability:weights.reduce((a,b)=>a+b,0)/weights.length,
      min:Math.min(...weights),max:Math.max(...weights)};
  }).sort((a,b)=>b.probability-a.probability || a.id.localeCompare(b.id)).slice(0,limit);
  return {picks,reason:'',intervening,trials,completed};
}
