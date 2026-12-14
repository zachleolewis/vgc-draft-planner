import { pinnedRules, replayOwnership } from './rosterLedger.ts';
import { normalizeViewPreferences } from './boardViewPreferences.ts';
import { normalizeDraftFlow } from './draftFlow.ts';
import type { BoardViewPreferences } from '../../shared/types.ts';
import type {
  BackupPayload,
  Coach,
  CompactRow,
  DraftLens,
  DraftState,
  DraftWeights,
  FeedPayload,
  FilterState,
  PanelLayoutState,
  PickRecord,
  RuntimeConfig,
  SavedView,
  TournamentLenses,
  TransactionRecord,
  WikiDex,
} from '../../shared/types.ts';
import { DEFAULT_ROLE_NEEDS, DEFAULT_ROLES, DEFAULT_WEIGHTS, requiredItemFallback } from '../../shared/scoring.ts';

import { isRetiredRole, roleAlternatives } from './roleAliases.ts';
import { normalizeRoleRules } from './roleRules.ts';
import { DEFAULT_BOARD_SORT, migrateBoardQuery, normalizeBoardSort } from './boardSearch.ts';
import { normalizePasses } from './draftTurns.ts';
import { normalizeSchedule } from './matchSchedule.ts';

export const CURRENT_STATE_VERSION = 2;
export const CURRENT_BACKUP_VERSION = 2;

const VALID_LENSES: ReadonlySet<DraftLens> = new Set(['combined', 'tournament', 'smogon']);

const LEGACY_TEXT_FIELDS = [
  'showdownId',
  'topMoves',
  'topItems',
  'topAbilities',
  'topSpreads',
  'octTeammates',
  'currentMoves',
  'currentPartners',
  'winSource',
  'winScope',
  'movesetCoverage',
  'showdownUrl',
  'usageUrl',
] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === 'string' && item.length > 0);
}

function asNumberOr(value: unknown, fallback: number): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function normalizeLens(value: unknown): DraftLens {
  if (value === 'limitless' || value === 'pokedata') return 'tournament';
  if (typeof value === 'string' && VALID_LENSES.has(value as DraftLens)) {
    return value as DraftLens;
  }
  return 'combined';
}

export function normalizeFilters(raw: unknown): FilterState {
  const base = defaultFilters();
  if (!isRecord(raw)) return base;

  const maxCost =
    typeof raw.maxCost === 'string'
      ? raw.maxCost
      : Number.isFinite(Number(raw.maxCost))
        ? String(raw.maxCost)
        : base.maxCost;

  return {
    query: typeof raw.query === 'string' ? migrateBoardQuery(raw.query) : base.query,
    sort: normalizeBoardSort(raw.sort),
    maxCost,
    minCost: asNumberOr(raw.minCost, base.minCost),
    role: typeof raw.role === 'string' && raw.role ? raw.role : base.role,
    roles: asStringArray(raw.roles),
    roleMode: raw.roleMode === 'AND' ? 'AND' : 'OR',
    types: asStringArray(raw.types),
    confidences: asStringArray(raw.confidences),
    hideUnknown: Boolean(raw.hideUnknown),
    minSample: asNumberOr(raw.minSample, base.minSample),
    availability: typeof raw.availability === 'string' && raw.availability ? raw.availability : base.availability,
    showUnavailable: Boolean(raw.showUnavailable),
    hideMdPending: Boolean(raw.hideMdPending),
  };
}

const NEW_PLAN_ROLE_NEEDS: ReadonlyMap<string, readonly string[]> = new Map([
  ['Speed Control', ['Tailwind setter']],
  ['Fake Out / Intimidate', ['Fake Out', 'Intimidate']],
  ['Pivot', ['Switching pivot']],
  ['Disruption', ['Taunt or Encore']],
]);

function normalizeRoleNeeds(raw: unknown, cfg?: RuntimeConfig | null, newPlan = false): Record<string, boolean> {
  const rolesList = Array.isArray(cfg?.roleRules?.defaultRoles) ? cfg.roleRules.defaultRoles : DEFAULT_ROLES;
  const needsList = Array.isArray(cfg?.leagueRules?.defaultRoleNeeds)
    ? cfg.leagueRules.defaultRoleNeeds
    : DEFAULT_ROLE_NEEDS;

  const defaultNeeds = (newPlan ? needsList.flatMap((role) => NEW_PLAN_ROLE_NEEDS.get(role) ?? [role]) : needsList).filter(role => !isRetiredRole(role));
  const roleKeys = newPlan
    ? [...new Set([...rolesList.filter(role => roleAlternatives(role).length === 1 && !isRetiredRole(role)), ...defaultNeeds])]
    : rolesList;
  const result: Record<string, boolean> = Object.fromEntries(roleKeys.map((role) => [role, defaultNeeds.includes(role)]));

  if (isRecord(raw)) {
    const savedNeeds = Object.entries(raw).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean');
    const savedLabels = new Set(savedNeeds.map(([name]) => name.trim().toLowerCase()));
    // Do not silently expand a saved umbrella requirement into several new
    // requirements. Explicit settings on a precise role still take priority.
    const supersededDefaults = new Set(
      savedNeeds.flatMap(([name]) => roleAlternatives(name).slice(1).map(role => role.toLowerCase()))
    );
    for (const name of Object.keys(result)) {
      const key = name.trim().toLowerCase();
      if (savedLabels.has(key)) continue;
      if (supersededDefaults.has(key)) result[name] = false;
      // The offline bundle or an older feed may still ship legacy defaults.
      // Do not resurrect a broad requirement once the plan saved its children.
      if (roleAlternatives(name).slice(1).some(role => savedLabels.has(role.toLowerCase()))) {
        delete result[name];
      }
    }
    for (const [name, checked] of savedNeeds) {
      if (!['__proto__', 'constructor', 'prototype'].includes(name)) result[name] = checked;
    }
  }
  return result;
}

const clampWeight = (value: number) => Math.min(100, Math.max(0, value));

function normalizeWeights(raw: unknown, cfg?: RuntimeConfig | null): DraftWeights {
  const base = defaultWeights(cfg);
  if (!isRecord(raw)) return base;
  return {
    meta: clampWeight(asNumberOr(raw.meta, base.meta)),
    performance: clampWeight(asNumberOr(raw.performance, base.performance)),
    role: clampWeight(asNumberOr(raw.role, base.role)),
    absolute: clampWeight(asNumberOr(raw.absolute, base.absolute)),
  };
}

function normalizeCoaches(raw: unknown): Coach[] {
  if (!Array.isArray(raw)) return [];
  const coaches: Coach[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const id = typeof item.id === 'string' ? item.id : '';
    const name = typeof item.name === 'string' ? item.name : '';
    if (!id && !name) continue;
    coaches.push({
      id: id || name,
      name: name || id,
      ...(typeof item.isUser === 'boolean' ? { isUser: item.isUser } : {}),
    });
  }
  return coaches;
}

function normalizePicks(raw: unknown): PickRecord[] {
  if (!Array.isArray(raw)) return [];
  const picks: PickRecord[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const pokemonId = typeof item.pokemonId === 'string' ? item.pokemonId : '';
    if (!pokemonId) continue;
    picks.push({
      round: asNumberOr(item.round, 1),
      coachId: typeof item.coachId === 'string' ? item.coachId : '',
      pokemonId,
      species: typeof item.species === 'string' ? item.species : pokemonId,
      cost: asNumberOr(item.cost, 0),
    });
  }
  return picks;
}

function normalizeTransactions(raw: unknown): TransactionRecord[] {
  if (!Array.isArray(raw)) return [];
  const list: TransactionRecord[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const editTurn = typeof item.afterTurn === 'number' && Number.isSafeInteger(item.afterTurn) && item.afterTurn >= 0
      ? {afterTurn:item.afterTurn} : {};
    if (item.type === 'roster-add' && typeof item.coachId === 'string' && item.coachId &&
      typeof item.pokemonId === 'string' && item.pokemonId && typeof item.species === 'string' && item.species &&
      typeof item.cost === 'number' && Number.isSafeInteger(item.cost) && item.cost > 0) {
      list.push({type:'roster-add',coachId:item.coachId,pokemonId:item.pokemonId,species:item.species,cost:item.cost,...editTurn,
        ...(typeof item.pickPosition === 'number' && Number.isSafeInteger(item.pickPosition) && item.pickPosition > 0
          ? {pickPosition:item.pickPosition} : {}),
        at:typeof item.at === 'string' ? item.at : new Date().toISOString()});
    } else if (item.type === 'roster-remove' && typeof item.coachId === 'string' && item.coachId &&
      typeof item.pokemonId === 'string' && item.pokemonId) {
      list.push({type:'roster-remove',coachId:item.coachId,pokemonId:item.pokemonId,...editTurn,
        at:typeof item.at === 'string' ? item.at : new Date().toISOString()});
    } else if (item.type === 'free-agent' && typeof item.drop === 'string' && typeof item.add === 'string') {
      list.push({
        type: 'free-agent',
        ...(typeof item.coachId === 'string' && item.coachId ? {coachId:item.coachId}:{}),
        drop: item.drop,
        add: item.add,
        ...(typeof item.addCost === 'number' && Number.isFinite(item.addCost) && item.addCost >= 0 ? {addCost:item.addCost}:{}),
        ...(item.addCostEstimated === true ? {addCostEstimated:true}:{}),
        ...(typeof item.addSpecies === 'string' && item.addSpecies ? {addSpecies:item.addSpecies}:{}),
        ...(typeof item.agreementWeek === 'number' && Number.isSafeInteger(item.agreementWeek) && item.agreementWeek > 0 ? {agreementWeek:item.agreementWeek}:{}),
        at: typeof item.at === 'string' ? item.at : new Date().toISOString(),
      });
    } else if (
      item.type === 'trade' &&
      typeof item.userId === 'string' &&
      typeof item.partnerId === 'string' &&
      typeof item.give === 'string' &&
      typeof item.get === 'string'
    ) {
      list.push({
        type: 'trade',
        userId: item.userId,
        partnerId: item.partnerId,
        give: item.give,
        get: item.get,
        ...(typeof item.agreementWeek === 'number' && Number.isSafeInteger(item.agreementWeek) && item.agreementWeek > 0 ? {agreementWeek:item.agreementWeek}:{}),
        at: typeof item.at === 'string' ? item.at : new Date().toISOString(),
      });
    }
  }
  return list;
}

function normalizeStringMap(raw: unknown): Record<string, string> {
  if (!isRecord(raw)) return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v === 'string') {
      out[k] = v;
    }
  }
  return out;
}

function normalizeRoleChains(raw: unknown): Record<string, string[]> {
  if (!isRecord(raw)) return {};
  const out: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(raw)) {
    const arr = asStringArray(v);
    if (arr.length || Array.isArray(v)) {
      out[k] = arr;
    }
  }
  return out;
}

function refreshMegaItems(
  state: DraftState,
  rowsById: Map<string, CompactRow>,
  requiredItemsMap?: Record<string, string>
): DraftState {
  const items = { ...state.items };
  const ids = new Set<string>([
    ...state.planRoster,
    ...state.picks.map((p) => p.pokemonId),
    ...state.watchlist,
    ...state.battleSix,
    ...state.transactions.flatMap(t => t.type === 'free-agent' ? [t.add] : t.type === 'trade' ? [t.get] : t.type === 'roster-add' ? [t.pokemonId] : []),
  ]);
  for (const id of ids) {
    const row = rowsById.get(id) ?? { id, n: id, i: requiredItemsMap?.[id] ?? null };
    const req = requiredItemFallback(row, requiredItemsMap);
    if (req) {
      items[id] = req;
    }
  }
  return { ...state, items };
}

/** Return default board filter settings. */
export function defaultFilters(): FilterState {
  return {
    query: '',
    sort: DEFAULT_BOARD_SORT,
    maxCost: '999',
    minCost: 0,
    role: 'All',
    roles: [],
    roleMode: 'OR',
    types: [],
    confidences: [],
    hideUnknown: false,
    minSample: 0,
    availability: 'all',
    showUnavailable: false,
    hideMdPending: false,
  };
}

/** Return default scoring weights merged with runtime config overrides. */
export function defaultWeights(cfg?: RuntimeConfig | null): DraftWeights {
  const s = cfg?.leagueRules?.scoring;
  return {
    meta: Number.isFinite(Number(s?.meta)) ? Number(s?.meta) : DEFAULT_WEIGHTS.meta,
    performance: Number.isFinite(Number(s?.performance)) ? Number(s?.performance) : DEFAULT_WEIGHTS.performance,
    role: Number.isFinite(Number(s?.role)) ? Number(s?.role) : DEFAULT_WEIGHTS.role,
    absolute: Number.isFinite(Number(s?.absolute)) ? Number(s?.absolute) : DEFAULT_WEIGHTS.absolute,
  };
}

/** Construct a fresh v2 draft state. */
export function defaultState(cfg?: RuntimeConfig | null): DraftState {
  return {
    version: CURRENT_STATE_VERSION,
    mode: 'pre-draft',
    lens: 'combined',
    evidencePeriod: 'current',
    coaches: [],
    userIndex: 0,
    picks: [],
    passedTurns: [],
    planRoster: [],
    items: {},
    selectedId: null,
    selectedCoachId: null,
    queue: [],
    watchlist: [],
    battleSix: [],
    interestPool: {},
    roleChains: {},
    draftFlow: { branches: [] },
    compareIds: [],
    autoPickRule: 'chain',
    draftLog: [],
    roleNeeds: normalizeRoleNeeds(null, cfg, true),
    roleRules: [],
    weights: defaultWeights(cfg),
    filters: defaultFilters(),
    transactions: [],
    schedule: [],
    notes: '',
    createdAt: new Date().toISOString(),
    completedAt: null,
  };
}

/** Migrate v1, partial, or legacy draft state snapshots to v2 while preserving user draft data. */
export function migrateState(raw: unknown, cfg?: RuntimeConfig | null): DraftState {
  const base = defaultState(cfg);
  if (!isRecord(raw)) return base;

  const coaches = normalizeCoaches(raw.coaches);
  const picks = normalizePicks(raw.picks);
  const mode = raw.mode === 'live' || raw.mode === 'pre-draft' ? raw.mode : coaches.length > 0 ? 'live' : 'pre-draft';

  const rules = pinnedRules(raw.liveLeagueRules, cfg);
  const passedTurns = mode === 'live' ? normalizePasses(raw.passedTurns, picks.length, coaches.length * rules.pickCount) : [];
  const transactions = normalizeTransactions(raw.transactions);
  const userIndex = asNumberOr(raw.userIndex, base.userIndex);
  let battleSix = asStringArray(raw.battleSix);
  // Repair only proven departed members of old live lineups; never substitute a new pick.
  if (mode === 'live' && transactions.length && coaches[userIndex]) {
    const roster = replayOwnership({coaches, userIndex, picks, passedTurns, transactions}, new Map()).rosters[coaches[userIndex].id] ?? [];
    const myId = coaches[userIndex].id;
    const departed = new Set(transactions.flatMap(tx => tx.type === 'free-agent'
      ? (tx.coachId ?? myId) === myId ? [tx.drop] : []
      : tx.type === 'trade' ? tx.userId === myId ? [tx.give] : tx.partnerId === myId ? [tx.get] : []
      : tx.type === 'roster-remove' && tx.coachId === myId ? [tx.pokemonId] : []));
    battleSix = battleSix.filter(id => !departed.has(id) || roster.includes(id));
  }
  const draftLog = Array.isArray(raw.draftLog)
    ? raw.draftLog.filter(isRecord).map((entry) => ({
        at: typeof entry.at === 'string' ? entry.at : new Date().toISOString(),
        round: asNumberOr(entry.round, 1),
        coach: typeof entry.coach === 'string' ? entry.coach : '',
        pokemon: typeof entry.pokemon === 'string' ? entry.pokemon : '',
        cost: asNumberOr(entry.cost, 0),
      }))
    : [];

  return {
    version: CURRENT_STATE_VERSION,
    mode,
    ...(mode === 'live' ? {liveLeagueRules: rules} : {}),
    lens: normalizeLens(raw.lens),
    evidencePeriod: raw.evidencePeriod === 'archive' || (raw.evidencePeriod !== 'current' && raw.lens === 'smogon') ? 'archive' : 'current',
    coaches,
    userIndex,
    picks,
    passedTurns,
    planRoster: asStringArray(raw.planRoster),
    items: normalizeStringMap(raw.items),
    selectedId: typeof raw.selectedId === 'string' ? raw.selectedId : null,
    selectedCoachId: typeof raw.selectedCoachId === 'string' ? raw.selectedCoachId : null,
    queue: asStringArray(raw.queue),
    watchlist: asStringArray(raw.watchlist),
    battleSix,
    interestPool: normalizeStringMap(raw.interestPool),
    roleChains: normalizeRoleChains(raw.roleChains),
    draftFlow: normalizeDraftFlow(raw.draftFlow),
    compareIds: asStringArray(raw.compareIds),
    autoPickRule: typeof raw.autoPickRule === 'string' && raw.autoPickRule ? raw.autoPickRule : base.autoPickRule,
    draftLog,
    roleNeeds: normalizeRoleNeeds(raw.roleNeeds, cfg),
    roleRules: normalizeRoleRules(raw.roleRules),
    weights: normalizeWeights(raw.weights, cfg),
    filters: normalizeFilters(raw.filters),
    transactions,
    schedule: normalizeSchedule(raw.schedule),
    notes: typeof raw.notes === 'string' ? raw.notes : '',
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : base.createdAt,
    completedAt: typeof raw.completedAt === 'string' ? raw.completedAt : null,
  };
}

function legacyPoolRowToCompact(r: Record<string, unknown>): CompactRow {
  const pokemon = String(r.pokemon);
  const showdownIds = Array.isArray(r.showdownIds)
    ? r.showdownIds.filter((x): x is string => typeof x === 'string')
    : typeof r.showdownId === 'string' && r.showdownId
      ? [r.showdownId]
      : [];
  const ec = isRecord(r.evidenceCoverage) ? r.evidenceCoverage : null;
  const rp = Array.isArray(r.roleProfile) ? r.roleProfile : Array.isArray(ec?.roles) ? ec.roles : null;

  return {
    id: pokemon,
    n: pokemon,
    s: typeof r.species === 'string' && r.species ? r.species : pokemon.replace(/^Mega /, ''),
    sd: typeof r.showdownId === 'string' ? r.showdownId : showdownIds[0] || '',
    sds: showdownIds,
    la: r.liveAvailable ? 1 : 0,
    l: r.leagueLegal === 'Yes' || r.l === 1 ? 1 : 0,
    md: r.mdMentioned === 'Yes' || r.md === 1 ? 1 : 0,
    c: r.cost == null ? null : Number(r.cost),
    m: r.metaScore == null ? null : Number(r.metaScore),
    p: r.performanceScore == null ? null : Number(r.performanceScore),
    pu: typeof r.priorUsed === 'boolean' ? r.priorUsed : r.winPct == null,
    pb: typeof r.performanceBasis === 'string' ? r.performanceBasis : 'no-observed-win-rate',
    sb: typeof r.sampleBand === 'string' ? r.sampleBand : 'none',
    wsb: typeof r.winSampleBand === 'string' ? r.winSampleBand : 'none',
    ciw: r.winCiWidth == null ? null : Number(r.winCiWidth),
    ec: ec as unknown as CompactRow['ec'],
    r: r.roleScore == null ? null : Number(r.roleScore),
    rp: rp as CompactRow['rp'],
    cf: typeof r.confidence === 'string' ? r.confidence : 'Unknown',
    sg: typeof r.signal === 'string' ? r.signal : '',
    u: r.weightedUsage == null ? null : Number(r.weightedUsage),
    w: r.winPct == null ? null : Number(r.winPct),
    ws: r.winSample == null ? null : Number(r.winSample),
    roles: typeof r.roleTags === 'string' ? r.roleTags : '',
    types: Array.isArray(r.types) || typeof r.types === 'string' ? (r.types as string[] | string) : [],
    patch: typeof r.patchFlag === 'string' ? r.patchFlag : null,
    note: typeof r.dataNote === 'string' ? r.dataNote : null,
    tm: typeof r.topMoves === 'string' ? r.topMoves : '',
    ti: typeof r.topItems === 'string' ? r.topItems : '',
    ta: typeof r.topAbilities === 'string' ? r.topAbilities : '',
    ts: typeof r.topSpreads === 'string' ? r.topSpreads : '',
    tt: typeof r.octTeammates === 'string' ? r.octTeammates : '',
    mv: Array.isArray(r.moves) ? (r.moves as CompactRow['mv']) : [],
    it: Array.isArray(r.items) ? (r.items as CompactRow['it']) : [],
    ab: Array.isArray(r.abilities) ? (r.abilities as CompactRow['ab']) : [],
    sp: Array.isArray(r.spreads) ? (r.spreads as CompactRow['sp']) : [],
    tm8: Array.isArray(r.teammates) ? (r.teammates as CompactRow['tm8']) : [],
    cnt: Array.isArray(r.counters) ? (r.counters as CompactRow['cnt']) : [],
    cu: r.chaosUsage == null ? null : Number(r.chaosUsage),
    rc: r.rawCount == null ? null : Number(r.rawCount),
    vc: Array.isArray(r.viabilityCeiling) ? (r.viabilityCeiling as number[]) : [],
    ccut: r.chaosCutoff == null ? null : Number(r.chaosCutoff),
    cm: typeof r.currentMoves === 'string' ? r.currentMoves : '',
    cp: typeof r.currentPartners === 'string' ? r.currentPartners : '',
    sdm: Array.isArray(r.sdMoves) ? (r.sdMoves as CompactRow['sdm']) : [],
    sdp: Array.isArray(r.sdPartners) ? (r.sdPartners as CompactRow['sdp']) : [],
    wsrc: typeof r.winSource === 'string' ? r.winSource : '',
    wscope: typeof r.winScope === 'string' ? r.winScope : '',
    mcov: typeof r.movesetCoverage === 'string' ? r.movesetCoverage : '',
    mraw: r.movesetRawCount == null ? null : Number(r.movesetRawCount),
    su: typeof r.showdownUrl === 'string' ? r.showdownUrl : '',
    uu: typeof r.usageUrl === 'string' ? r.usageUrl : '',
    row:
      r.leagueWorkbookRow != null
        ? Number(r.leagueWorkbookRow)
        : r.ctclWorkbookRow != null
          ? Number(r.ctclWorkbookRow)
          : null,
    i: typeof r.requiredItem === 'string' ? r.requiredItem : null,
    img: typeof r.spritePath === 'string' ? r.spritePath : null,
    baseStats: isRecord(r.baseStats) ? (r.baseStats as unknown as CompactRow['baseStats']) : null,
    _evLoaded: true,
  };
}

/** Validate either a compact `latest-model.json` feed payload or legacy `draft_value_model.json` (`{ pool }`). */
export function validateFeedPayload(raw: unknown): { ok: true; feed: FeedPayload } | { ok: false; error: string } {
  if (!isRecord(raw)) {
    return { ok: false, error: 'Feed payload must be a JSON object.' };
  }

  if (Array.isArray(raw.data)) {
    const seen = new Set<string>();
    const rows: CompactRow[] = [];
    for (let i = 0; i < raw.data.length; i++) {
      const item = raw.data[i];
      if (!isRecord(item)) {
        return { ok: false, error: `Invalid compact row at index ${i}.` };
      }
      const id =
        typeof item.id === 'string' && item.id.trim()
          ? item.id
          : typeof item.n === 'string' && item.n.trim()
            ? item.n
            : '';
      if (!id) {
        return { ok: false, error: `Compact row at index ${i} is missing id/name.` };
      }
      if (seen.has(id)) {
        return { ok: false, error: `Duplicate compact row id: ${id}.` };
      }
      seen.add(id);
      if (item.c != null && !Number.isFinite(Number(item.c))) {
        return { ok: false, error: `Invalid cost for ${id}.` };
      }
      rows.push({
        ...(item as unknown as CompactRow),
        id,
        n: typeof item.n === 'string' && item.n.trim() ? item.n : id,
        s: typeof item.s === 'string' && item.s.trim() ? item.s : id.replace(/^Mega /, ''),
        c: item.c == null ? null : Number(item.c),
      });
    }

    const requiredItems = normalizeStringMap(raw.requiredItems);
    for (const r of rows) {
      if (r.i && !requiredItems[r.id]) requiredItems[r.id] = r.i;
    }

    return {
      ok: true,
      feed: {
        feedVersion: Number.isFinite(Number(raw.feedVersion)) ? Number(raw.feedVersion) : 1,
        generated: typeof raw.generated === 'string' ? raw.generated : new Date().toISOString(),
        data: rows,
        config: isRecord(raw.config) ? (raw.config as RuntimeConfig) : {},
        wikiDex: isRecord(raw.wikiDex) ? (raw.wikiDex as unknown as WikiDex) : null,
        tournamentLenses: isRecord(raw.tournamentLenses) ? (raw.tournamentLenses as unknown as TournamentLenses) : null,
        requiredItems,
      },
    };
  }

  if (Array.isArray(raw.pool)) {
    const ids = new Set<string>();
    const compactRows: CompactRow[] = [];
    const requiredItems: Record<string, string> = normalizeStringMap(raw.requiredItems);

    for (const r of raw.pool) {
      if (!isRecord(r)) {
        return { ok: false, error: 'A pool row is not an object.' };
      }
      if (typeof r.pokemon !== 'string' || !r.pokemon.trim()) {
        return { ok: false, error: 'A pool row is missing Pokémon.' };
      }
      if (ids.has(r.pokemon)) {
        return { ok: false, error: `Duplicate pool row: ${r.pokemon}.` };
      }
      ids.add(r.pokemon);
      if (r.cost !== null && r.cost !== undefined && !Number.isFinite(Number(r.cost))) {
        return { ok: false, error: `Invalid cost for ${r.pokemon}.` };
      }
      for (const field of LEGACY_TEXT_FIELDS) {
        if (r[field] != null && typeof r[field] !== 'string') {
          return { ok: false, error: `Invalid ${field} for ${r.pokemon}.` };
        }
      }
      if (r.movesetRawCount != null && !Number.isFinite(Number(r.movesetRawCount))) {
        return { ok: false, error: `Invalid movesetRawCount for ${r.pokemon}.` };
      }
      if (
        r.showdownIds != null &&
        (!Array.isArray(r.showdownIds) || r.showdownIds.some((id) => typeof id !== 'string' || !id.trim()))
      ) {
        return { ok: false, error: `Invalid showdownIds for ${r.pokemon}.` };
      }
      const compact = legacyPoolRowToCompact(r);
      if (compact.i) requiredItems[compact.id] = compact.i;
      compactRows.push(compact);
    }

    return {
      ok: true,
      feed: {
        feedVersion: 1,
        generated: typeof raw.generated === 'string' ? raw.generated : new Date().toISOString(),
        data: compactRows,
        config: isRecord(raw.config) ? (raw.config as RuntimeConfig) : {},
        wikiDex: isRecord(raw.wikiDex) ? (raw.wikiDex as unknown as WikiDex) : null,
        tournamentLenses: isRecord(raw.tournamentLenses) ? (raw.tournamentLenses as unknown as TournamentLenses) : null,
        requiredItems,
      },
    };
  }

  return { ok: false, error: 'Feed payload missing "data" array or legacy "pool" array.' };
}

/** Build a versioned full backup payload containing state, optional saved views, and layout. */
export function exportFullBackup(
  state: DraftState,
  savedViews?: SavedView[],
  layout?: PanelLayoutState | null,
  viewPreferences?: BoardViewPreferences,
): BackupPayload {
  const payload: BackupPayload = {
    backupVersion: CURRENT_BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    state,
  };
  if (savedViews !== undefined) {
    payload.savedViews = savedViews;
  }
  if (layout !== undefined) {
    payload.layout = layout;
  }
  if (viewPreferences !== undefined) payload.viewPreferences = viewPreferences;
  return payload;
}

function normalizeSavedViews(raw: unknown): SavedView[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter(isRecord)
    .filter((item) => typeof item.name === 'string' && item.name.trim().length > 0)
    .map((item) => ({
      name: String(item.name).trim(),
      filters: normalizeFilters(item.filters),
    }));
}

function normalizeLayout(raw: unknown): PanelLayoutState | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null) return null;
  if (!isRecord(raw)) return undefined;
  const collapsed: Record<string, boolean> = {};
  if (isRecord(raw.collapsed)) {
    for (const [k, v] of Object.entries(raw.collapsed)) {
      if (typeof v === 'boolean') collapsed[k] = v;
    }
  }
  let columns: PanelLayoutState['columns'] = null;
  if (isRecord(raw.columns)) {
    columns = {
      left: asStringArray(raw.columns.left),
      right: asStringArray(raw.columns.right),
      extra: asStringArray(raw.columns.extra),
    };
  }
  return { collapsed, columns };
}

/** Validate and import a versioned backup payload (or raw DraftState export). */
export function importFullBackup(
  raw: unknown,
  cfg?: RuntimeConfig | null
): { state: DraftState; savedViews?: SavedView[]; layout?: PanelLayoutState | null; viewPreferences?: BoardViewPreferences } {
  if (!isRecord(raw)) {
    throw new Error('Invalid backup payload: expected a JSON object.');
  }

  if ('backupVersion' in raw) {
    const ver = Number(raw.backupVersion);
    if (!Number.isFinite(ver) || ver < 1 || ver > CURRENT_BACKUP_VERSION) {
      throw new Error(`Unsupported backup version: ${String(raw.backupVersion)}.`);
    }
    if (!isRecord(raw.state)) {
      throw new Error('Invalid backup payload: missing "state" object.');
    }
    const state = migrateState(raw.state, cfg);
    const savedViews = normalizeSavedViews(raw.savedViews);
    const layout = normalizeLayout(raw.layout);
    const viewPreferences = isRecord(raw.viewPreferences) ? normalizeViewPreferences(raw.viewPreferences, savedViews ?? []) : undefined;
    return {
      state,
      ...(savedViews !== undefined ? { savedViews } : {}),
      ...(layout !== undefined ? { layout } : {}),
      ...(viewPreferences !== undefined ? { viewPreferences } : {}),
    };
  }

  const looksLikeState = Array.isArray(raw.coaches) || Array.isArray(raw.picks) || Array.isArray(raw.planRoster);
  if (!looksLikeState) {
    throw new Error('Invalid backup payload: missing backupVersion/state or draft state fields.');
  }

  return {
    state: migrateState(raw, cfg),
  };
}

/** Apply an updated catalog feed while preserving all user draft state and refreshing Mega items. */
export function applyCatalogPayload(
  rows: CompactRow[],
  prevState: DraftState,
  feed: FeedPayload
): {
  data: CompactRow[];
  state: DraftState;
  wikiDex?: WikiDex | null;
  tournamentLenses?: TournamentLenses | null;
  requiredItems: Record<string, string>;
  config: RuntimeConfig | null;
  generated: string | null;
} {
  const nextRows = Array.isArray(rows) ? rows : feed.data;
  const requiredItems: Record<string, string> = { ...(feed.requiredItems || {}) };
  const rowsById = new Map<string, CompactRow>();
  for (const r of nextRows) {
    rowsById.set(r.id, r);
    if (r.i && !requiredItems[r.id]) {
      requiredItems[r.id] = r.i;
    }
  }

  const config = feed.config ?? null;
  const migrated = migrateState(
    {
      ...prevState,
      picks: prevState.picks,
      planRoster: prevState.planRoster,
      notes: prevState.notes,
      coaches: prevState.coaches,
      weights: prevState.weights,
      roleNeeds: prevState.roleNeeds,
      roleRules: prevState.roleRules,
      watchlist: prevState.watchlist,
      interestPool: prevState.interestPool,
      roleChains: prevState.roleChains,
      battleSix: prevState.battleSix,
      transactions: prevState.transactions,
      lens: prevState.lens,
      evidencePeriod: prevState.evidencePeriod,
      filters: prevState.filters,
      selectedId: prevState.selectedId,
    },
    config
  );

  const nextState = refreshMegaItems(migrated, rowsById, requiredItems);

  return {
    data: nextRows,
    state: nextState,
    wikiDex: feed.wikiDex ?? null,
    tournamentLenses: feed.tournamentLenses ?? null,
    requiredItems,
    config,
    generated: feed.generated ?? config?.generated ?? null,
  };
}
