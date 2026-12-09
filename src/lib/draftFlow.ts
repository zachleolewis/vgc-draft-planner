import { roleLabel } from './roleLabel.ts';
import type { CompactRow, DraftFlowBranch, DraftFlowFilter, DraftFlowOption, DraftFlowPlan, DraftState, FormOwnership, MegaOwnership, WikiDex } from '../../shared/types.ts';
import { typesOf } from '../../shared/scoring.ts';
import { matchesBoardQuery, parseBoardQuery } from './boardSearch.ts';
import { completionPrices, pointsToFill, pricedDraftOption } from './draftWorkbench.ts';
import { roleMatches, submittedBuildMatch } from './rolePreview.ts';
import { formsCanPair } from './battleMega.ts';
import { defenseCoverage, type CoverageType } from './typingCoverage.ts';
import { teammateModes } from './teammateSuggestions.ts';

import { draftClaim, rosterClaim } from './draftOwnership.ts';

export type FlowOptionInput =
  | { kind: 'pick'; pokemonId: string }
  | { kind: 'filter'; filter: DraftFlowFilter };

export interface FlowContext {
  rows: readonly CompactRow[];
  path: readonly string[];
  takenIds?: readonly string[];
  takenSpecies?: readonly string[];
  megaOwnership?: MegaOwnership;
  formOwnership?: FormOwnership;
  ownUnpictured?: readonly string[];
  /** Exact committed prefix only: hypothetical suffixes still use current catalog prices. */
  committed?: readonly Pick<DraftState['picks'][number],'pokemonId'|'species'|'cost'>[];
  pointCap: number;
  pickCount: number;
  roleChains?: Record<string, readonly string[]>;
  watchlist?: readonly string[];
  goals?: readonly string[];
  wikiDex?: WikiDex | null;
}

export interface FlowAvailability {
  reason: string | null;
  pointsLeft: number;
  reserve: number | null;
}

export interface FlowRecommendation extends FlowAvailability {
  row: CompactRow;
  reasons: string[];
}

const record = (value: unknown): value is Record<string, unknown> =>
  Boolean(value && typeof value === 'object' && !Array.isArray(value));
const cleanString = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : undefined;
const samePath = (a: readonly string[], b: readonly string[]): boolean =>
  a.length === b.length && a.every((id, i) => id === b[i]);
const isPrefix = (prefix: readonly string[], path: readonly string[]): boolean =>
  prefix.length <= path.length && prefix.every((id, i) => id === path[i]);

export function makeFlowOption(input: FlowOptionInput): DraftFlowOption {
  const id = globalThis.crypto?.randomUUID?.() ?? ('option-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2));
  return { ...input, id };
}

function normalizeFilter(raw: unknown): DraftFlowFilter | null {
  if (!record(raw)) return null;
  const { role, maxCost, shortlistOnly, query } = raw;
  if ((role != null && typeof role !== 'string') ||
      (query != null && typeof query !== 'string') ||
      (maxCost != null && (!Number.isSafeInteger(maxCost) || (maxCost as number) <= 0)) ||
      (shortlistOnly != null && typeof shortlistOnly !== 'boolean')) return null;
  return {
    ...(cleanString(role) ? { role: cleanString(role) } : {}),
    ...(typeof maxCost === 'number' ? { maxCost } : {}),
    ...(shortlistOnly === true ? { shortlistOnly: true } : {}),
    ...(cleanString(query) ? { query: cleanString(query) } : {}),
  };
}

/** Keep unknown form IDs for future catalogs. Imported legacy options get deterministic local IDs. */
function normalizeOptions(values: readonly unknown[]): DraftFlowOption[] {
  const ids = new Set<string>();
  const picks = new Set<string>();
  return values.flatMap((raw, index): DraftFlowOption[] => {
    if (!record(raw)) return [];
    const suggestedId = cleanString(raw.id);
    const base = suggestedId ?? 'choice-' + (index + 1);
    let id = base;
    let suffix = 2;
    while (ids.has(id)) id = base + '-' + suffix++;
    if (raw.kind === 'pick') {
      const pokemonId = cleanString(raw.pokemonId);
      if (!pokemonId || picks.has(pokemonId)) return [];
      picks.add(pokemonId);
      ids.add(id);
      return [{ kind: 'pick', id, pokemonId }];
    }
    if (raw.kind === 'filter') {
      const filter = normalizeFilter(raw.filter);
      if (!filter) return [];
      ids.add(id);
      return [{ kind: 'filter', id, filter }];
    }
    return [];
  });
}

const validRound = (round: unknown): round is number =>
  typeof round === 'number' && Number.isSafeInteger(round) && round >= 1;

export function normalizeDraftFlow(raw: unknown): DraftFlowPlan {
  if (!record(raw) || !Array.isArray(raw.branches)) return { branches: [] };
  const branches = new Map<string, DraftFlowBranch>();
  for (const branch of raw.branches) {
    if (!record(branch) || !Array.isArray(branch.path) || !Array.isArray(branch.options) || !validRound(branch.round)) continue;
    const path = branch.path.map(cleanString);
    if (path.length >= branch.round || path.some(id => !id) || new Set(path).size !== path.length) continue;
    const options = normalizeOptions(branch.options);
    // Corrupt input must not unintentionally shadow a valid parent with an explicitly empty round.
    if (branch.options.length && !options.length) continue;
    const normalized = { path: path as string[], round: branch.round, options };
    branches.set(JSON.stringify([normalized.round, normalized.path]), normalized);
  }
  return { branches: [...branches.values()] };
}

export function flowOptions(plan: DraftFlowPlan | undefined, path: readonly string[], round: number) {
  const relevantPath = path.slice(0, Math.max(0, round - 1));
  let match: DraftFlowBranch | undefined;
  for (const option of plan?.branches ?? []) {
    if (option.round === round && isPrefix(option.path, relevantPath) && (!match || match.path.length < option.path.length)) {
      match = option;
    }
  }
  const sourcePath = match ? [...match.path] : null;
  return { options: match?.options ?? [], sourcePath, isOverride: Boolean(match && samePath(match.path, relevantPath)) };
}

export function editFlowOptions(
  plan: DraftFlowPlan | undefined,
  path: readonly string[],
  round: number,
  options: readonly DraftFlowOption[] | null,
): DraftFlowPlan {
  if (!validRound(round) || path.length >= round || path.some(id => !cleanString(id)) || new Set(path).size !== path.length) {
    return plan ?? { branches: [] };
  }
  const normalized = options === null ? null : normalizeOptions(options);
  if (options?.length && !normalized?.length) return plan ?? { branches: [] };
  const branches = [...(plan?.branches ?? [])];
  const index = branches.findIndex(branch => branch.round === round && samePath(branch.path, path));
  if (normalized === null) {
    if (index >= 0) branches.splice(index, 1);
  } else {
    const value = { path: [...path], round, options: normalized };
    if (index < 0) branches.push(value);
    else branches[index] = value;
  }
  return { branches };
}

/** Branches use the canonical ledger, not planning drafts, display order, or roster trades. */
export function flowLiveContext(state: Pick<DraftState, 'mode' | 'picks' | 'coaches' | 'userIndex'>, policy: MegaOwnership | FormOwnership = 'species') {
  if (state.mode !== 'live') return { path: [], takenIds: [], takenSpecies: [], round: 1 };
  const mine = state.coaches[state.userIndex]?.id;
  const own = state.picks.filter(pick => pick.coachId === mine);
  const others = state.picks.filter(pick => pick.coachId !== mine);
  return {
    path: own.map(pick => pick.pokemonId),
    takenIds: others.map(pick => pick.pokemonId),
    takenSpecies: others.map(pick => draftClaim(pick.pokemonId, pick.species, policy)),
    round: own.length + 1,
  };
}

export function flowPathFacts(path:readonly string[],rows:ReadonlyMap<string,CompactRow>,committed:FlowContext['committed']=[]) {
  let prefix=true;
  return path.map((id,i)=>{
    const pick=committed[i],row=rows.get(id);prefix=Boolean(prefix&&pick?.pokemonId===id);
    if(prefix&&pick)return {species:pick.species,cost:pick.cost,valid:Number.isFinite(pick.cost)&&pick.cost>=0&&Boolean(pick.species)};
    return {species:row?.s,cost:row?.c??0,valid:Boolean(row&&pricedDraftOption(row))};
  });
}

function prepare(context: FlowContext) {
  const rows = new Map(context.rows.map(row => [row.id, row]));
  const roster = context.path.map(id => rows.get(id)).filter((row): row is CompactRow => Boolean(row));
  const facts=flowPathFacts(context.path,rows,context.committed);
  const policy = context.formOwnership ?? { megaOwnership: context.megaOwnership ?? 'species' };
  const keyFor = (row: CompactRow) => rosterClaim(row.id, row.s, policy);
  const mine = new Set(facts.flatMap((f,i)=>f.species?[rosterClaim(context.path[i], f.species, policy)]:[]));
  const claim = (id: string, species: string) => draftClaim(id, species, policy);
  const takenIds = new Set(context.takenIds ?? []);
  const taken = new Set([...(context.takenSpecies ?? []),
    ...[...takenIds].map(id => claim(id, rows.get(id)?.s ?? id))]);
  const ownUnpictured = new Set(context.ownUnpictured ?? []);
  const unavailable = (row: CompactRow) => takenIds.has(row.id) || taken.has(claim(row.id, row.s));
  const budget = context.pointCap - facts.reduce((sum, f) => sum + f.cost, 0);
  return {
    rows, roster, mine, unavailable, budget, ownUnpictured, keyFor,
    invalidPath: facts.some(f=>!f.valid) || mine.size !== context.path.length,
    takenPath: context.path.some((id, i) => takenIds.has(id) || taken.has(claim(id, facts[i].species ?? id))),
    slots: Math.max(0, context.pickCount - context.path.length),
    prices: completionPrices(context.rows, new Set([...mine, ...ownUnpictured]), unavailable, keyFor),
  };
}

function availability(id: string, work: ReturnType<typeof prepare>): FlowAvailability {
  const { rows, mine, unavailable, prices, slots, budget, invalidPath, takenPath, keyFor } = work;
  const row = rows.get(id);
  const pointsLeft = budget - (row?.c ?? 0);
  const reserve = row && slots > 0 ? pointsToFill(prices, slots - 1, keyFor(row)) : null;
  const reason = !row ? 'Form not in catalog.' :
    !pricedDraftOption(row) ? 'No legal price for this form.' :
    mine.has(keyFor(row)) ? 'Species already on this path.' :
    work.ownUnpictured.has(keyFor(row)) ? 'Already on your drafted roster.' :
    unavailable(row) ? 'Drafted by another coach.' :
    takenPath ? 'Another coach took an earlier pick on this path.' :
    invalidPath ? 'Path has a missing, unpriced, or duplicate pick.' :
    !slots ? 'All roster slots are filled.' :
    pointsLeft < 0 ? 'Pick exceeds remaining points.' :
    reserve === null ? 'Too few unique species to fill the roster.' :
    pointsLeft < reserve ? 'Too few points to fill the roster.' : null;
  return { reason, pointsLeft, reserve };
}

/** Prepare once when listing several choices at a selected node. */
export function flowAvailabilityFor(context: FlowContext): (pokemonId: string) => FlowAvailability {
  const work = prepare(context);
  return id => availability(id, work);
}

export function flowAvailability(pokemonId: string, context: FlowContext): FlowAvailability {
  return flowAvailabilityFor(context)(pokemonId);
}

export function flowRecommendations(filter: DraftFlowFilter, context: FlowContext): FlowRecommendation[] {
  if (filter.maxCost != null && (!Number.isSafeInteger(filter.maxCost) || filter.maxCost < 1)) return [];
  const query = parseBoardQuery(filter.query ?? '');
  if (query.some(clause => clause.kind === 'incomplete' || clause.kind === 'sort')) return [];
  const work = prepare(context);
  const { roster } = work;
  const shortlist = filter.role && Object.hasOwn(context.roleChains ?? {}, filter.role)
    ? context.roleChains?.[filter.role] ?? [] : filter.role ? [] : context.watchlist ?? [];
  const shortlistOrder = new Map(shortlist.map((id, index) => [id, index]));
  const openGoals = [...new Set(context.goals ?? [])].filter(goal => !roster.some(row => roleMatches(row, goal)));
  const covered = new Set<CoverageType>();
  const exposed = new Set<CoverageType>();
  for (const teammate of roster) for (const group of defenseCoverage(typesOf(teammate)) ?? []) {
    for (const type of group.types) if (group.multiplier < 1) covered.add(type); else if (group.multiplier > 1) exposed.add(type);
  }
  for (const type of covered) exposed.delete(type);
  const modes = teammateModes.flatMap(mode => {
    const setters = roster.filter(row => roleMatches(row, mode.setter));
    const payoffs = roster.filter(row => roleMatches(row, mode.payoff));
    return setters.some(setter => payoffs.some(payoff => formsCanPair(setter, payoff))) ? [] : [{ ...mode, setters, payoffs }];
  });
  const ranked = context.rows.flatMap(row => {
    if (!pricedDraftOption(row) || (filter.maxCost != null && row.c > filter.maxCost) ||
        (filter.role && !roleMatches(row, filter.role)) ||
        (filter.shortlistOnly && !shortlistOrder.has(row.id)) ||
        !matchesBoardQuery(row, query, context.wikiDex)) return [];
    const status = availability(row.id, work);
    if (status.reason || status.reserve === null) return [];
    const fills = openGoals.filter(goal => roleMatches(row, goal));
    const confirmed = fills.length > 1 ? submittedBuildMatch(row, fills) : null;
    const coveredTypes = (defenseCoverage(typesOf(row)) ?? []).filter(value => value.multiplier < 1).flatMap(value => value.types)
      .filter(type => exposed.has(type));
    const interactions = modes.filter(mode =>
      (roleMatches(row, mode.setter) && mode.payoffs.some(other => formsCanPair(row, other))) ||
      (roleMatches(row, mode.payoff) && mode.setters.some(other => formsCanPair(row, other))));
    const reasons = [
      ...interactions.map(mode => 'Completes your ' + mode.name + ' pairing'),
      ...fills.slice(0, 3).map(goal => 'Adds ' + roleLabel(goal)),
      ...(confirmed?.count ? ['Roles observed together on a submitted build'] : []),
      ...coveredTypes.map(type => 'Adds coverage against ' + type),
      ...(filter.role && !fills.includes(filter.role) ? ['Matches ' + roleLabel(filter.role)] : []),
    ];
    if (!reasons.length) reasons.push('Matches the filter and budget');
    return [{ row, ...status, reasons, links: interactions.length, goals: fills.length,
      cover: coveredTypes.length, order: shortlistOrder.get(row.id) ?? Infinity }];
  });
  return ranked.sort((a, b) => b.links - a.links || b.goals - a.goals || b.cover - a.cover ||
    a.order - b.order || (a.row.c ?? 0) - (b.row.c ?? 0) || a.row.n.localeCompare(b.row.n));
}
