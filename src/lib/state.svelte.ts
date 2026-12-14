/// <reference types="svelte" />
import { publicProfile, storageKey } from './profile.ts';
import { applyLeagueRows, leagueConfig, leagueFromCatalog, reviewLeague, validateLeaguePack, type LeaguePack } from './leaguePacks.ts';
import { setLeagueScope, leagueScopedKey } from './leagueStorage.ts';
import { SvelteDate, SvelteMap, SvelteSet } from 'svelte/reactivity';
import type {
  Coach,
  CompactRow,
  ComputedMetrics,
  DraftFlowOption,
  DraftLens,
  EvidencePeriod,
  PublicCompetitiveRefresh,
  DraftState,
  DraftWeights,
  FilterState,
  PanelLayoutState,
  RuntimeConfig,
  RuntimeItemInfo,
  SavedView,
  TournamentLenses,
  WikiDex,
} from '../../shared/types.ts';
import {
  DEFAULT_ROLE_NEEDS,
  computeAllScores,
  lensMetrics,
  sourceMetrics,
  legal,
  mdPending,
  requiredItemFallback,
  rolesOf,
} from '../../shared/scoring.ts';
import { publicRanking } from '../../shared/rankingEvidence.ts';
import { normalizeTheme, readTheme, writeTheme, readSpriteTheme, writeSpriteTheme, type ThemePreference, type SpriteTheme } from './appearance.ts';
import { draftClaim, ownershipFields, rosterClaim } from './draftOwnership.ts';
import { pinnedRules, replayOwnership, previewPickCorrection, previewManualRosterEdit, isLeagueMove, previewTransaction, stabilizeTransactions, type Operation } from './rosterLedger.ts';
import { linkedMatchCoach, matchFromInput, reviewMatchBatch, type MatchInput } from './matchSchedule.ts';
import { editFlowOptions } from './draftFlow.ts';
import { recordedTurns, setupSeatNames, snakeOrder } from './draftTurns.ts';
import { loadCatalogFeed, saveCatalogFeed } from './db.ts';
import {
  applyCatalogPayload,
  defaultFilters,
  defaultState,
  exportFullBackup,
  importFullBackup,
  migrateState,
  normalizeFilters,
  validateFeedPayload,
} from './migrate.ts';
import { listPlans, readPlan, restoreNamedPlans, rollbackNamedPlans, writePlan } from './planStorage.ts';
import { BUILT_IN_LEAGUE_ID, leagueIdPattern, LEAGUE_BACKUP_VERSION, snapshotLeaguePack, validateLeagueBackup, type LeagueBackup } from './leagueBackup.ts';
import {
  activeFilterChips,
  availableRows,
  clearFilterChip,
  confidenceFacetCounts,
  effectiveBoardSort,
  loadSavedViews,
  persistSavedViews,
  sortedRows,
} from './facets.ts';
import { editBoardViews, type ViewEdit } from './boardViews.ts';
import {
  isBuiltinViewId, loadViewPreferences, normalizeViewPreferences, persistViewPreferences, replaceViewShortcutRef,
  type ViewKey,
} from './boardViewPreferences.ts';
import { preciseRoleNames, projectSetRoles } from './rolePreview.ts';
import { safeWebUrl } from './live.ts';
import { exportCsv, exportJson, leagueBackupFilename } from './export.ts';
import type { WikiKind } from './wiki.ts';
import { applyPlanRoles, normalizeRoleRules, type RoleRule } from './roleRules.ts';

export const STORAGE_KEY = storageKey('ctcl-md-draft-planner-v1');
const LEAGUE_KEY = storageKey('vgc-leagues-v1');
const ACTIVE_LEAGUE_KEY = storageKey('vgc-active-league-v1');
const draftKey = () => leagueScopedKey(STORAGE_KEY);
export const LAYOUT_KEY = storageKey('ctcl-md-layout-v1');

export interface UiPrefs {
  viewMode: 'table' | 'cards';
  bigBoard: boolean;
  crt: boolean;
  theme: ThemePreference;
  spriteTheme: SpriteTheme | null;
  cols: {
    cost: boolean;
    score: boolean;
    conf: boolean;
    types: boolean;
    roles: boolean;
    watch: boolean;
  };
  page: number;
  pageSize: number;
}

export interface DialogFlags {
  setup: boolean;
  settings: boolean;
}

export interface WikiPrefs {
  kind: WikiKind;
  key: string;
  search: string;
  onlyAvailable: boolean;
  onlyAffordable: boolean;
}

export interface ToastState {
  message: string;
  bad: boolean;
  visible: boolean;
}

function defaultLayoutState(): PanelLayoutState {
  return { collapsed: {}, columns: null };
}

function loadLayoutFromStorage(): PanelLayoutState {
  if (typeof localStorage === 'undefined') return defaultLayoutState();
  try {
    const raw = localStorage.getItem(LAYOUT_KEY);
    if (!raw) return defaultLayoutState();
    const parsed = JSON.parse(raw) as Partial<PanelLayoutState>;
    return {
      collapsed: parsed && typeof parsed.collapsed === 'object' && parsed.collapsed ? { ...parsed.collapsed } : {},
      columns: parsed && typeof parsed.columns === 'object' && parsed.columns ? parsed.columns : null,
    };
  } catch {
    return defaultLayoutState();
  }
}

function saveLayoutToStorage(layout: PanelLayoutState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify(layout));
  } catch {
    // Ignore storage quota failures
  }
}

let draftSaveStatus = $state<'idle'|'saved'|'error'>('idle');
function saveDraftStateToStorage(next: DraftState): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(draftKey(), JSON.stringify(next));
    return true;
  } catch { return false; }
}

function makeUid(): string {
  return `c${Math.random().toString(36).slice(2, 9)}`;
}

function isNewerTimestamp(candidate: string | null | undefined, current: string | null | undefined): boolean {
  if (!candidate) return false;
  if (!current) return true;
  const candMs = Date.parse(candidate);
  const currMs = Date.parse(current);
  if (Number.isFinite(candMs) && Number.isFinite(currMs)) {
    return candMs > currMs;
  }
  return false;
}

// Reactive Svelte 5 runes state
let draftState = $state<DraftState>(defaultState());
let rawData = $state<CompactRow[]>([]);
type LeagueSlot = { id: string; pack: LeaguePack };
let leagueSlots = $state.raw<LeagueSlot[]>([]);
let activeLeagueId = $state('');
const activePack = $derived(leagueSlots.find((slot) => slot.id === activeLeagueId)?.pack ?? null);
const rawById = $derived.by(() => new Map(rawData.map((row) => [row.id, row])));
const effectiveRows = $derived(activePack ? applyLeagueRows(rawData, activePack) : rawData);
const effectiveById = $derived.by(() => new Map(effectiveRows.map((row) => [row.id, row])));
const projectedData = $derived.by(() => effectiveRows.map((row) => projectSetRoles(row, wikiDex)));
const data = $derived.by(() => {
  const rules = draftState.roleRules || [];
  return rules.length ? projectedData.map((row) => applyPlanRoles(row, wikiDex, rules)) : projectedData;
});
let sprites = $state<Record<string, string>>({});
let itemSprites = $state<Record<string, string>>({});
let requiredItems = $state<Record<string, string>>({});
let items = $state<Record<string, RuntimeItemInfo>>({});
let assetBaseUrl = $state<string>('');
let catalogConfig = $state<RuntimeConfig | null>(null);
const configMeta = $derived(leagueConfig(catalogConfig, activePack));
const defaultPack = $derived.by(() => leagueFromCatalog(rawData, catalogConfig));
let generated = $state<string | null>(null);
let wikiDex = $state<WikiDex | null>(null);
let wikiLoading = $state(false);
let tournamentLenses = $state<TournamentLenses | null>(null);

const CRT_PREF_KEY = storageKey('ctcl-md-crt-v1');

function readCrtPreference(): boolean {
  try { return typeof localStorage === 'undefined' || localStorage.getItem(CRT_PREF_KEY) !== 'off'; }
  catch { return true; }
}

const uiPrefs = $state<UiPrefs>({
  viewMode: 'table',
  bigBoard: false,
  crt: readCrtPreference(),
  theme: readTheme(),
  spriteTheme: readSpriteTheme(),
  cols: { cost: true, score: true, conf: true, types: true, roles: true, watch: true },
  page: 1,
  pageSize: 0,
});

let layoutState = $state<PanelLayoutState>(loadLayoutFromStorage());
const initialSavedViews = loadSavedViews();
let savedViews = $state<SavedView[]>(initialSavedViews);
let viewPreferences = $state(loadViewPreferences(initialSavedViews));
let toastState = $state<ToastState>({ message: '', bad: false, visible: false });
const dialogs = $state<DialogFlags>({ setup: false, settings: false });
let wikiRequest = $state<{ kind: WikiKind; key: string }>();
const wikiPrefs = $state<WikiPrefs>({
  kind: 'move',
  key: '',
  search: '',
  onlyAvailable: true,
  onlyAffordable: false,
});
let evidenceMinPct = $state<number>(0);
let compareDiffOnly = $state<boolean>(false);
let ready = $state<boolean>(false);
let initError = $state<string | null>(null);

let toastTimer: ReturnType<typeof setTimeout> | null = null;
const detailInFlight = new SvelteMap<string, Promise<CompactRow | null>>();

// League rules are fixed when the draft starts. Catalog refreshes may update evidence.
const leagueRules = $derived(pinnedRules(draftState.mode === 'live' ? draftState.liveLeagueRules : undefined, configMeta));
const pointCap = $derived(leagueRules.pointCap);
const pickCount = $derived(leagueRules.pickCount);

const defaultRoles = $derived.by(() =>
  [...new Set([
    ...preciseRoleNames,
    ...(draftState.roleRules ?? []).map((rule) => rule.name),
  ])]
);

const defaultRoleNeeds = $derived.by(() =>
  Array.isArray(configMeta?.leagueRules?.defaultRoleNeeds)
    ? configMeta.leagueRules.defaultRoleNeeds
    : DEFAULT_ROLE_NEEDS
);

const allRoles = $derived.by(() => {
  const roleSet = new SvelteSet<string>();
  for (const row of data) {
    for (const r of rolesOf(row)) roleSet.add(r);
  }
  return [...roleSet].sort((a, b) => a.localeCompare(b));
});

const bigBoardRoles = $derived([...new Set([...defaultRoles, ...allRoles])]);

const dataById = $derived.by(() => new Map(data.map((r) => [r.id, r])));

const evidencePeriod = $derived(draftState.evidencePeriod ?? (draftState.lens === 'smogon' ? 'archive' : 'current'));
const evidenceLens = $derived(publicProfile && (draftState.lens === 'pokedata' || draftState.lens === 'limitless')
  ? 'tournament' : draftState.lens);
const publicEvidenceView = $derived(publicProfile ? publicRanking(rawData,
  configMeta?.competitiveRefresh as PublicCompetitiveRefresh | undefined,tournamentLenses,evidencePeriod) : null);
function rankingMetric(row: CompactRow) {
  return publicEvidenceView?.metrics(row,evidenceLens) ??
    lensMetrics(row,evidenceLens,tournamentLenses,configMeta?.leagueRules?.regulation);
}
function rankingSources(row: CompactRow) {
  return publicEvidenceView?.sources(row,evidenceLens) ??
    sourceMetrics(row,evidenceLens,tournamentLenses,configMeta?.leagueRules?.regulation);
}
function scoresForWeights(weights: DraftWeights) {
  return computeAllScores(data,weights,evidenceLens,tournamentLenses,configMeta?.leagueRules?.regulation,
    publicProfile,publicProfile ? rankingMetric : undefined);
}
const computed = $derived.by(() => scoresForWeights(draftState.weights));

const roleShortlistedIds = $derived(new Set(Object.values(draftState.roleChains).flat()));
const pickedIds = $derived.by(() => new Set(draftState.picks.map((p) => p.pokemonId)));
const draftClaims = $derived(new Set(draftState.picks.map(p => draftClaim(p.pokemonId, p.species, leagueRules))));
const planIds = $derived.by(() => new Set(draftState.planRoster));
const planClaims = $derived(new Set(draftState.planRoster.map(id => rosterClaim(id, rosterSpeciesFor(id), leagueRules))));

const draftOrder = $derived(snakeOrder(draftState.coaches.length, pickCount));
const turnCursor = $derived(draftState.picks.length + draftState.passedTurns.length);
const canUndoTurn = $derived(turnCursor > 0 && draftState.transactions.every(tx =>
  !isLeagueMove(tx) && tx.afterTurn !== undefined && tx.afterTurn < turnCursor));
const passesBySeat = $derived.by(() => {
  const passes = draftState.coaches.map(() => 0);
  for (const number of draftState.passedTurns) {
    const turn = draftOrder[number - 1];
    if (turn) passes[turn.coachIndex]++;
  }
  return passes;
});
const turnHistory = $derived(recordedTurns(draftState.picks, draftState.passedTurns, draftOrder, draftState.coaches));
const currentTurn = $derived(draftState.mode === 'live' ? draftOrder[turnCursor] ?? null : null);

const ownership = $derived(replayOwnership(draftState, effectiveById));
const rosters = $derived.by(() => draftState.mode === 'pre-draft'
  ? { __you__: draftState.planRoster.slice() } as Record<string, string[]> : ownership.rosters);

const rosterClaimOwners = $derived.by(() => {
  const claims = new SvelteMap<string, Set<string>>();
  if (draftState.mode !== 'live') return claims;
  for (const [coach, ids] of Object.entries(rosters)) for (const id of ids) {
    const key = draftClaim(id, rosterSpeciesFor(id), leagueRules);
    if (!claims.has(key)) claims.set(key, new Set());
    claims.get(key)!.add(coach);
  }
  return claims;
});

const userCoach = $derived.by<Coach | undefined>(() =>
  draftState.mode === 'pre-draft'
    ? { id: '__you__', name: 'You', isUser: true }
    : draftState.coaches[draftState.userIndex]
);

const userRoster = $derived.by<string[]>(() => (userCoach ? rosters[userCoach.id] || [] : []));

const allRosteredIds = $derived.by(() => new Set(Object.values(rosters).flat()));

const selectedRow = $derived.by<CompactRow | null>(() =>
  draftState.selectedId ? (dataById.get(draftState.selectedId) ?? null) : null
);

const filteredRows = $derived.by(() => availableRows(data, draftState, { planIds, pickedIds, wikiDex, unavailable: draftConflict }));

const sortedFilteredRows = $derived.by(() => sortedRows(filteredRows, effectiveBoardSort(draftState.filters), computed, wikiDex));

const confidenceCounts = $derived.by(() => confidenceFacetCounts(data, draftState, { planIds, pickedIds, wikiDex, unavailable: draftConflict }));

const filterChips = $derived.by(() => activeFilterChips(draftState.filters, defaultRoles));

const legalRowsCount = $derived.by(() => data.filter(legal).length);

function persistState(): void {
  draftSaveStatus = saveDraftStateToStorage(draftState) ? 'saved' : 'error';
}

/** Display a transient notification toast. */
export function showToast(message: string, bad = false): void {
  toastState = { message, bad, visible: true };
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastState = { ...toastState, visible: false };
  }, 4200);
}

/** Look up a computed metric for a Pokémon ID. */
export function scoreFor(id: string, key: keyof ComputedMetrics = 'balanced'): number | null {
  return (computed.get(id)?.[key] as number | null | undefined) ?? null;
}

export function rosterSpeciesFor(id: string): string {
  return ownership.terms.get(id)?.species ?? rawById.get(id)?.s ?? id;
}

export function budgetStatusFor(coachId: string): 'recorded'|'estimated'|'unknown' {
  if (draftState.mode !== 'live') return 'recorded';
  const costs = (rosters[coachId] ?? []).map(id=>ownership.terms.get(id));
  if (costs.some(term=>term?.cost == null)) return 'unknown';
  return costs.some(term=>term?.estimated) ? 'estimated' : 'recorded';
}

export function rosterCostFor(id: string): number | null {
  return draftState.mode === 'live' ? ownership.terms.get(id)?.cost ?? null : dataById.get(id)?.c ?? null;
}

/** Mark legacy acquisition costs reconstructed from league prices. */
export function rosterCostEstimatedFor(id: string): boolean {
  return draftState.mode === 'live' && ownership.terms.get(id)?.estimated === true;
}

/** Financial history is independent of current catalog prices and missing forms. */
export function spentFor(coachId: string): number {
  return (rosters[coachId] ?? []).reduce((sum,id) => sum + (rosterCostFor(id) ?? 0), 0);
}

/** Resolve required mega stone or item for a row. */
export function requiredItemFor(row: CompactRow | null | undefined): string | null {
  return requiredItemFallback(row, requiredItems);
}

function applyConfigMeta(cfg: RuntimeConfig | null | undefined): void {
  if (!cfg || typeof cfg !== 'object') {
    catalogConfig = null;
    return;
  }
  catalogConfig = cfg;
  if (cfg.items) {
    items = { ...items, ...cfg.items };
  }
  if (cfg.assetBaseUrl != null) {
    assetBaseUrl = String(cfg.assetBaseUrl).replace(/\/$/, '');
  }
}

/** The built-in league never offered custom ownership overrides. Upgrade old pinned locks
 * on load, without changing historical picks, transactions, or any other pinned rules. */
function reconcileBuiltInOwnership(state: DraftState): DraftState {
  if (activePack || state.mode !== 'live' || !state.liveLeagueRules) return state;
  const ownership = Object.fromEntries(ownershipFields.map(field => [field, defaultPack[field]]));
  return { ...state, liveLeagueRules: { ...state.liveLeagueRules, ...ownership } };
}

function loadStoredDraftState(): DraftState {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(draftKey());
      if (raw) {
        return reconcileBuiltInOwnership(migrateState(JSON.parse(raw), configMeta));
      }
    } catch {
      // Fall back to default state on corrupt storage
    }
  }
  return defaultState(configMeta);
}


function compatibleLeagueSlots(raw: unknown): LeagueSlot[] {
  return Array.isArray(raw) ? raw.slice(0, 40).flatMap((slot: LeagueSlot) => {
    try {
      if (typeof slot.id !== 'string' || !leagueIdPattern.test(slot.id)) return [];
      const pack = validateLeaguePack(slot.pack);
      return pack.regulation === defaultPack.regulation ? [{ id: slot.id, pack }] : [];
    } catch { return []; }
  }) : [];
}

function loadLeagueSlots() {
  try {
    leagueSlots = compatibleLeagueSlots(JSON.parse(localStorage.getItem(LEAGUE_KEY) || '[]'));
    const wanted = localStorage.getItem(ACTIVE_LEAGUE_KEY) || '';
    activeLeagueId = leagueSlots.some((slot) => slot.id === wanted) ? wanted : '';
    setLeagueScope(activeLeagueId);
  } catch { /* An unreadable index must not overwrite the built-in draft. */ }
}

export function reviewLeaguePack(raw: unknown) {
  const pack = validateLeaguePack(raw);
  if (pack.regulation !== defaultPack.regulation)
    throw new Error('This league needs the ' + pack.regulation + ' catalog. This build has ' + defaultPack.regulation + '.');
  return { pack, ...reviewLeague(pack, rawData) };
}

export function switchLeague(id: string) {
  if (id === activeLeagueId) return true;
  if (id && !leagueSlots.some((slot) => slot.id === id)) return false;
  if (!saveDraftStateToStorage(draftState)) {
    showToast('Could not save this draft. League not switched.', true);
    return false;
  }
  try { localStorage.setItem(ACTIVE_LEAGUE_KEY, id); }
  catch { showToast('Could not save the league selection.', true); return false; }
  activeLeagueId = id;
  setLeagueScope(id);
  draftState = loadStoredDraftState();
  uiPrefs.page = 1;
  draftSaveStatus = 'idle';
  return true;
}

export function addLeaguePack(raw: unknown) {
  const reviewed = reviewLeaguePack(raw);
  if (reviewed.issues.length) throw new Error(reviewed.issues.slice(0, 8).join(' • '));
  const key = JSON.stringify({ ...reviewed.pack, entries: [...reviewed.pack.entries].sort((a,b) => a.formId.localeCompare(b.formId)) });
  const existing = leagueSlots.find(({ pack }) => key === JSON.stringify({
    ...pack, entries: [...pack.entries].sort((a,b) => a.formId.localeCompare(b.formId)),
  }));
  if (existing) return switchLeague(existing.id);
  if (leagueSlots.length >= 40) throw new Error('Up to 40 custom leagues can be saved in this browser.');
  const id = globalThis.crypto?.randomUUID?.() || makeUid() + '-' + makeUid();
  const next = [...leagueSlots, { id, pack: reviewed.pack }];
  try { localStorage.setItem(LEAGUE_KEY, JSON.stringify(next)); }
  catch { throw new Error('Browser storage is unavailable or full. League not saved.'); }
  leagueSlots = next;
  return switchLeague(id);
}

/** Update the current custom league without replacing its slot, picks or saved plans. */
export function saveLeagueOwnership(policy: Pick<LeaguePack, typeof ownershipFields[number]>) {
  if (!activePack) throw new Error('Create a custom league to change the built-in rules.');
  const fields = Object.fromEntries(ownershipFields.map(field => [field, policy[field]]));
  const pack = validateLeaguePack({ ...activePack, ...fields });
  const check = (keys: readonly string[], label: string) => {
    if (new SvelteSet(keys).size !== keys.length) {
      throw new Error(label + ' contains forms that would share a draft slot. No changes saved.');
    }
  };
  check(draftState.picks.map(p => draftClaim(p.pokemonId, p.species, pack)), 'The draft log');
  check(Object.values(rosters).flat().map(id => draftClaim(id, rosterSpeciesFor(id), pack)), 'The current rosters');
  for (const ids of Object.values(rosters)) {
    check(ids.map(id => rosterClaim(id, rosterSpeciesFor(id), pack)), 'A current roster');
  }
  const next = leagueSlots.map(slot => slot.id === activeLeagueId ? {...slot, pack} : slot);
  const nextState = draftState.mode === 'live' ? {
    ...draftState, liveLeagueRules: { ...leagueRules, ...fields },
  } : draftState;
  try {
    localStorage.setItem(LEAGUE_KEY, JSON.stringify(next));
    if (nextState !== draftState && !saveDraftStateToStorage(nextState)) {
      localStorage.setItem(LEAGUE_KEY, JSON.stringify(leagueSlots));
      throw new Error('Could not save the draft rules.');
    }
  } catch { throw new Error('Could not save these ownership rules.'); }
  leagueSlots = next;
  if (nextState !== draftState) draftState = nextState;
  showToast('Form ownership saved. Picks and plans kept.');
}

export function exportLeaguePack() {
  const pack = validateLeaguePack(activePack ?? defaultPack);
  const file = pack.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'draft';
  return exportJson(pack, file + '.league.json');
}

function registerWindowCompatibilityHooks(): void {
  if (typeof window === 'undefined') return;
  Object.defineProperties(window, {
    DATA: { get: () => data, configurable: true },
    SPRITES: { get: () => sprites, configurable: true },
    ITEM_SPRITES: { get: () => itemSprites, configurable: true },
    REQUIRED_ITEMS: { get: () => requiredItems, configurable: true },
    POINT_CAP: { get: () => pointCap, configurable:true },
    PICK_COUNT: { get: () => pickCount, configurable:true },
    GENERATED: { get: () => generated, configurable: true },
    DATA_BY_ID: { get: () => dataById, configurable: true },
    computed: { get: () => computed, configurable: true },
    state: {
      get: () => draftState,
      set: (v: unknown) => {
        draftState = migrateState(v, configMeta);
        persistState();
      },
      configurable: true,
    },
  });
  window.defaultState = () => defaultState(configMeta);
  window.requiredItem = requiredItemFor;
  window.selectMon = selectMon;
  window.ensurePokemonDetail = ensurePokemonDetail;
  window.spent = spentFor;
  window.draftOrder = () => draftOrder;
  window.undoPick = undoPick;
  window.validatePick = validatePick;
  window.validatePlanAdd = validatePlanAdd;
  window.recordPick = recordPick;
  window.safeWebUrl = safeWebUrl;
  window.toggleSix = toggleSix;
  window.score = scoreFor;
  window.availableRows = () => filteredRows;
  window.sortedRows = () => sortedFilteredRows;
  window.userRoster = () => userRoster;
  window.getRosters = () => rosters;
}

/** Validate and apply a catalog feed payload without wiping user draft state. */
export async function applyCatalogUpdate(
  rawFeed: unknown,
  opts?: { persist?: boolean; silent?: boolean }
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  if (publicProfile) return { ok: false, error: 'The public catalog is updated by the site. Import a league rules file instead.' };
  const validated = validateFeedPayload(rawFeed);
  if (validated.ok === false) {
    const errMsg = 'error' in validated ? validated.error : 'Invalid feed payload.';
    if (!opts?.silent) showToast(`Catalog update failed: ${errMsg}`, true);
    return { ok: false, error: errMsg };
  }

  const nextBaseRows = validated.feed.data;
  const nextRows = activePack ? applyLeagueRows(nextBaseRows, activePack) : nextBaseRows;
  const applied = applyCatalogPayload(nextRows, {
    ...draftState,
    ...(draftState.mode === 'live' ? {
      liveLeagueRules: draftState.liveLeagueRules ?? pinnedRules(undefined, configMeta),
      transactions: stabilizeTransactions(draftState.transactions, effectiveById),
    } : {}),
  }, activePack ? { ...validated.feed, config: leagueConfig(validated.feed.config, activePack)! } : validated.feed);
  rawData = nextBaseRows;
  draftState = applied.state;
  requiredItems = applied.requiredItems;
  if (applied.wikiDex) wikiDex = applied.wikiDex;
  if (applied.tournamentLenses) tournamentLenses = applied.tournamentLenses;
  if (validated.feed.config) applyConfigMeta(validated.feed.config);
  generated = applied.generated;

  persistState();

  if (opts?.persist !== false) {
    try {
      await saveCatalogFeed(validated.feed);
    } catch {
      // IndexedDB unavailability should not fail in-memory update
    }
  }

  if (!opts?.silent) {
    showToast(`Catalog updated (${applied.data.length} forms · ${applied.generated || 'latest'}).`);
  }
  return { ok: true, count: applied.data.length };
}

/** Fetch a JSON feed (e.g., latest-model.json or legacy draft_value_model.json) from a URL and apply it. */
export async function fetchFeedFromUrl(
  url: string
): Promise<{ ok: true; count: number } | { ok: false; error: string }> {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) {
    const err = 'Provide a feed URL.';
    showToast(err, true);
    return { ok: false, error: err };
  }
  try {
    const res = await fetch(cleanUrl, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    const raw = (await res.json()) as unknown;
    return await applyCatalogUpdate(raw, { persist: true });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showToast(`Feed fetch failed: ${msg}`, true);
    return { ok: false, error: msg };
  }
}

/** Load Wiki data without restarting the planner or touching persisted draft state. */
export async function loadWikiDex(): Promise<boolean> {
  if (wikiDex) return true;
  if (wikiLoading || typeof window === 'undefined' || window.offlineBundle) return false;

  wikiLoading = true;
  try {
    const response = await fetch('/api/wiki', { cache: 'no-store' });
    if (!response.ok) return false;
    const next = (await response.json()) as WikiDex | null;
    if (!next || [next.pokemon, next.moves, next.abilities, next.items].some(
      (bucket) => !bucket || typeof bucket !== 'object' || Array.isArray(bucket)
    )) return false;
    // A catalog import may have provided Wiki data while the request was pending.
    if (!wikiDex) wikiDex = next;
    return true;
  } catch {
    return false;
  } finally {
    wikiLoading = false;
  }
}

/** Initialize the planner from offlineBundle or server APIs, cached IndexedDB feed, and localStorage state. */
export async function initPlanner(): Promise<void> {
  initError = null;
  try {
    if (typeof window !== 'undefined' && window.offlineBundle) {
      const bundle = window.offlineBundle;
      const rows = Array.isArray(bundle.data) ? bundle.data.map((r) => ({ ...r, _evLoaded: true })) : [];
      rawData = rows;
      sprites = bundle.sprites ? { ...bundle.sprites } : {};
      itemSprites = bundle.itemSprites ? { ...bundle.itemSprites } : {};
      requiredItems = bundle.requiredItems ? { ...bundle.requiredItems } : {};
      for (const r of rows) {
        if (r.i && !requiredItems[r.id]) requiredItems[r.id] = r.i;
      }
      generated = bundle.generated ?? null;
      applyConfigMeta(bundle.config ?? null);
      if (bundle.wikiDex) wikiDex = bundle.wikiDex as unknown as WikiDex;
      if (bundle.tournamentLenses) {
        tournamentLenses = bundle.tournamentLenses as unknown as TournamentLenses;
      }
    } else {
      try {
        const [bootRes, lensesRes] = await Promise.all([
          fetch('/api/bootstrap', { cache: 'no-store' }),
          fetch('/api/lenses', { cache: 'no-store' }).catch(() => null),
          loadWikiDex(),
        ]);
        if (!bootRes.ok) throw new Error(`Bootstrap failed: HTTP ${bootRes.status}`);
        const boot = (await bootRes.json()) as {
          data?: CompactRow[];
          config?: RuntimeConfig;
          generated?: string | null;
        };
        const rows = Array.isArray(boot.data) ? boot.data : [];
        rawData = rows;
        for (const r of rows) {
          if (r.i && !requiredItems[r.id]) requiredItems[r.id] = r.i;
        }
        applyConfigMeta(boot.config ?? null);
        generated = boot.generated ?? boot.config?.generated ?? null;

        if (lensesRes?.ok) {
          tournamentLenses = (await lensesRes.json()) as TournamentLenses;
        }
      } catch (err) {
        // Allow static/offline fallback via IndexedDB if API server is unavailable
        const cached = await loadCatalogFeed().catch(() => null);
        if (!cached) {
          throw err;
        }
      }
    }

    loadLeagueSlots();
    draftState = loadStoredDraftState();
    if (draftState.mode === 'live' && data.length) {
      draftState.transactions = stabilizeTransactions(draftState.transactions, effectiveById);
      persistState();
    }

    // Check IndexedDB for a newer cached catalog feed
    const cachedFeed = publicProfile ? null : await loadCatalogFeed().catch(() => null);
    if (cachedFeed && (data.length === 0 || isNewerTimestamp(cachedFeed.generated, generated))) {
      await applyCatalogUpdate(cachedFeed, { persist: false, silent: true });
    }

    registerWindowCompatibilityHooks();
    ready = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    initError = msg;
    showToast(`Startup failed: ${msg}`, true);
    throw err;
  }
}

/** Lazily fetch full competitive evidence details for a Pokémon row when online. */
export async function ensurePokemonDetail(id: string): Promise<CompactRow | null> {
  const row = rawById.get(id);
  if (!row) return null;
  if (row._evLoaded || (typeof window !== 'undefined' && window.offlineBundle)) {
    row._evLoaded = true;
    return dataById.get(id) ?? row;
  }
  const existing = detailInFlight.get(id);
  if (existing) return existing;

  const promise = (async () => {
    try {
      const res = await fetch(`/api/pokemon/${encodeURIComponent(id)}`, { cache: 'no-store' });
      if (res.ok) {
        const detail = (await res.json()) as Partial<CompactRow>;
        if (detail && typeof detail === 'object') {
          Object.assign(row, detail, { _evLoaded: true });
        }
      }
    } catch {
      // Ignore detail fetch failure and return compact row
    } finally {
      detailInFlight.delete(id);
    }
    return dataById.get(id) ?? row;
  })();

  detailInFlight.set(id, promise);
  return promise;
}

let inspectorSelectionListeners: (() => void)[] = [];

export function onInspectorSelect(listener: () => void): () => void {
  inspectorSelectionListeners = [...inspectorSelectionListeners, listener];
  return () => { inspectorSelectionListeners = inspectorSelectionListeners.filter(callback => callback !== listener); };
}

/** Select a Pokémon in the inspector and trigger lazy evidence fetch if needed. */
export async function selectMon(id: string | null, { recordNavigation = true } = {}): Promise<CompactRow | null> {
  if (recordNavigation && id && id !== draftState.selectedId) {
    for (const listener of inspectorSelectionListeners) listener();
  }
  draftState.selectedId = id;
  persistState();
  if (!id) return null;
  return ensurePokemonDetail(id);
}

function rosterKeyFor(row: Pick<CompactRow, 'id' | 's'>) {
  return rosterClaim(row.id, row.s, leagueRules);
}

/** Draft claims and the selected coach's form limit are separate. */
export function draftConflict(row: CompactRow, coachId = userCoach?.id, ignoreOwnId?: string, currentOnly = false): string | null {
  const roster = coachId ? rosters[coachId] ?? [] : [];
  if (roster.some(id => id !== ignoreOwnId && rosterClaim(id, rosterSpeciesFor(id), leagueRules) === rosterKeyFor(row))) {
    return `${row.s} is already on this coach's roster.`;
  }
  if (draftState.mode !== 'live') return null;
  const key = draftClaim(row.id, row.s, leagueRules);
  if ((!currentOnly && draftClaims.has(key)) ||
    [...(rosterClaimOwners.get(key) ?? [])].some(owner => owner !== coachId)) {
    return pickedIds.has(row.id) ? 'Already drafted.' : `${row.s} draft rights are already taken.`;
  }
  return null;
}

/** Validate adding a Pokémon in live draft mode for `coachIndex`. Returns error string or null. */
export function validatePick(row: CompactRow | null | undefined, coachIndex: number): string | null {
  if (!row) return 'Select a Pokémon.';
  if (row.leagueStatus === 'unpriced') return 'This league has not priced this form.';
  if (mdPending(row)) return 'M-D addition. CTCL hasn’t priced it yet.';
  if (!legal(row)) return 'This league excludes this form.';
  if (row.c == null || !Number.isFinite(row.c) || row.c <= 0) {
    return 'No league point cost.';
  }
  if (pickedIds.has(row.id)) return 'Already drafted.';
  const coach = draftState.coaches[coachIndex];
  if (!coach) return 'No coach is on the clock.';
  const roster = rosters[coach.id] || [];
  const conflict = draftConflict(row, coach.id);
  if (conflict) return conflict;
  if (budgetStatusFor(coach.id) === 'unknown') return 'A historical acquisition price is unknown; the cap cannot be verified.';
  if (roster.length >= pickCount) return `This coach already has ${pickCount} picks.`;
  if (spentFor(coach.id) + row.c > pointCap) {
    return `This pick would put ${coach.name} over the ${pointCap}-point cap.`;
  }
  return null;
}

/** Validate adding a Pokémon in pre-draft planning mode. Returns error string or null. */
export function validatePlanAdd(row: CompactRow | null | undefined): string | null {
  if (!row) return 'Select a Pokémon.';
  if (row.leagueStatus === 'unpriced') return 'This league has not priced this form.';
  if (mdPending(row)) return 'M-D addition. CTCL hasn’t priced it yet.';
  if (!legal(row)) return 'This league excludes this form.';
  if (row.c == null || !Number.isFinite(row.c) || row.c <= 0) {
    return 'No league point cost.';
  }
  if (planIds.has(row.id)) return 'Already on your planned roster.';
  if (planClaims.has(rosterKeyFor(row))) {
    return `${row.n} shares a draft slot with a form already in your plan.`;
  }
  if (draftState.planRoster.length >= pickCount) {
    return `Your planning roster already has ${pickCount} picks.`;
  }
  if (spentFor('__you__') + row.c > pointCap) {
    return `This pick would put your plan over the ${pointCap}-point cap.`;
  }
  return null;
}

/** Add the selected (or specified) Pokémon to the pre-draft planning roster. */
export function addToPlan(id = draftState.selectedId): boolean {
  const row = id ? dataById.get(id) : null;
  const err = validatePlanAdd(row);
  if (err || !row) {
    showToast(err || 'Select a Pokémon.', true);
    return false;
  }
  draftState.planRoster = [...draftState.planRoster, row.id];
  const item = requiredItemFor(row);
  if (item) draftState.items = { ...draftState.items, [row.id]: item };
  draftState.selectedId = null;
  persistState();
  showToast(`${row.n} added to your plan.`);
  return true;
}

/** Remove a Pokémon from the pre-draft planning roster. */
export function removeFromPlan(id: string): void {
  draftState.planRoster = draftState.planRoster.filter((x) => x !== id);
  const nextItems = { ...draftState.items };
  delete nextItems[id];
  draftState.items = nextItems;
  draftState.battleSix = draftState.battleSix.filter((x) => x !== id);
  persistState();
}

/** Draft a Pokémon for a specific coach index during live draft. */
export function draftForCoach(pokemonId: string | null, coachIndex: number): boolean {
  const turn = currentTurn;
  if (!turn || turn.coachIndex !== coachIndex) return false;
  const row = pokemonId ? dataById.get(pokemonId) : null;
  const err = validatePick(row, coachIndex);
  if (err || !row || row.c == null) {
    showToast(err || 'Select a Pokémon.', true);
    return false;
  }
  const coach = draftState.coaches[coachIndex];
  draftState.picks = [
    ...draftState.picks,
    { round: turn.round, coachId: coach.id, pokemonId: row.id, species: row.s, cost: row.c },
  ];
  draftState.draftLog = [
    ...(draftState.draftLog || []),
    { at: new SvelteDate().toISOString(), round: turn.round, coach: coach.name, pokemon: row.n, cost: row.c },
  ];
  const item = requiredItemFor(row);
  if (item) draftState.items = { ...draftState.items, [row.id]: item };
  draftState.selectedId = null;
  if (turnCursor === draftOrder.length) {
    draftState.completedAt = new SvelteDate().toISOString();
  }
  persistState();
  showToast(`${coach.name} drafted ${row.n}.`);
  return true;
}

/** Record a pick for the coach currently on the clock. */
export function recordPick(): boolean {
  const turn = currentTurn;
  if (!turn) {
    showToast('The draft is complete.', true);
    return false;
  }
  return draftForCoach(draftState.selectedId, turn.coachIndex);
}

/** Record an externally skipped turn, without spending points or claiming a form. */
export function passTurn(expectedPick: number, expectedCoach: string): boolean {
  const turn = currentTurn;
  const coach = turn ? draftState.coaches[turn.coachIndex] : null;
  if (!coach || coach.id !== expectedCoach || turnCursor + 1 !== expectedPick || draftState.transactions.some(isLeagueMove)) return false;
  draftState.passedTurns = [...draftState.passedTurns, expectedPick];
  if (turnCursor === draftOrder.length) draftState.completedAt = new SvelteDate().toISOString();
  persistState();
  showToast(coach.name + ' passed pick #' + expectedPick + '.');
  return true;
}

export function previewRosterEdit(coachId: string, action: 'add' | 'remove', id: string, pickPosition?: number) {
  const row = dataById.get(id);
  if (action === 'add' && row && mdPending(row))
    return { ok: false as const, reason: 'M-D addition. CTCL hasn’t priced it yet.' };
  return previewManualRosterEdit(draftState, ownership, leagueRules, coachId, row, id, action, pickPosition);
}

export function saveRosterEdit(coachId: string, action: 'add' | 'remove', id: string, pickPosition?: number) {
  const result = previewRosterEdit(coachId, action, id, pickPosition);
  if (result.ok === false) { showToast(result.reason, true); return false; }
  const at = new SvelteDate().toISOString();
  const row = dataById.get(id);
  if (action === 'add' && row) {
    const required = requiredItemFor(row);
    if (required) draftState.items = { ...draftState.items, [id]: required };
    draftState.transactions = [...draftState.transactions, {
      type:'roster-add', coachId, pokemonId:id, species:row.s, cost:row.c!, afterTurn:turnCursor, at,
      ...(pickPosition !== undefined ? { pickPosition } : {}),
    }];
  } else {
    draftState.transactions = [...draftState.transactions, { type:'roster-remove', coachId, pokemonId:id, afterTurn:turnCursor, at }];
  }
  reconcileSix();
  persistState();
  showToast((row?.n ?? id) + (action === 'add' ? ' added to roster.' : ' removed from roster.'));
  return true;
}

export function previewCorrection(pick: number, id: string) {
  return previewPickCorrection(draftState, turnHistory[pick - 1], dataById.get(id), dataById, leagueRules);
}

export function correctRecordedPick(pick: number, expected: string | null, id: string): boolean {
  const turn = turnHistory[pick - 1];
  if (draftState.mode !== 'live' || !turn || (turn.kind === 'pick' ? turn.pokemonId : null) !== expected) {
    showToast('Draft changed. Reopen the correction.', true);
    return false;
  }
  const result = previewCorrection(pick, id);
  if (result.ok === false) { showToast(result.reason, true); return false; }
  const previous = draftState.picks;
  const logs = draftState.draftLog;
  const row = dataById.get(id)!;
  const index = pick - 1 - draftState.passedTurns.filter(n => n < pick).length;
  if (logs.length === previous.length && logs.every((log, i) =>
    log.round === previous[i].round && log.cost === previous[i].cost &&
    log.coach === draftState.coaches.find(c => c.id === previous[i].coachId)?.name &&
    log.pokemon === (dataById.get(previous[i].pokemonId)?.n ?? previous[i].pokemonId))) {
    const next = logs.slice();
    next.splice(index, turn.kind === 'pick' ? 1 : 0, {at:new SvelteDate().toISOString(),
      round:turn.round,coach:draftState.coaches.find(c => c.id === turn.coachId)!.name,pokemon:row.n,cost:result.cost});
    draftState.draftLog = next;
  }
  draftState.picks = result.picks;
  draftState.passedTurns = result.passedTurns;
  const items = { ...draftState.items };
  if (expected && !draftState.planRoster.includes(expected)) delete items[expected];
  const required = requiredItemFor(row);
  if (required) items[id] = required;
  draftState.items = items;
  reconcileSix();
  persistState();
  showToast('Pick #' + pick + ' corrected.');
  return true;
}

/** Undo the most recent live turn (before transactions begin). */
export function undoPick(): boolean {
  if (!turnCursor) return false;
  if (!canUndoTurn) {
    showToast('This turn predates a roster edit or league move.', true);
    return false;
  }
  if (draftState.passedTurns.at(-1) === turnCursor) {
    draftState.passedTurns = draftState.passedTurns.slice(0, -1);
    draftState.completedAt = null;
    persistState();
    showToast('Last pass undone.');
    return true;
  }
  const last = draftState.picks[draftState.picks.length - 1];
  draftState.picks = draftState.picks.slice(0, -1);
  if (!draftState.planRoster.includes(last.pokemonId)) {
    const nextItems = { ...draftState.items };
    delete nextItems[last.pokemonId];
    draftState.items = nextItems;
  }
  draftState.completedAt = null;
  draftState.battleSix = draftState.battleSix.filter((id) => id !== last.pokemonId);
  persistState();
  showToast('Last pick undone.');
  return true;
}

/** Append one exact form to each explicitly chosen shortlist, preserving every other list and rank. */
export function saveToRoleShortlists(id: string, roles: readonly string[]): string[] {
  if (!dataById.has(id)) return [];
  const entries: [string, string[]][] = [];
  for (const role of new SvelteSet(roles.map(name => name.trim()).filter(Boolean))) {
    const list = Object.hasOwn(draftState.roleChains, role) ? draftState.roleChains[role] : [];
    if (!list.includes(id)) entries.push([role, [...list, id]]);
  }
  if (entries.length) {
    draftState.roleChains = { ...draftState.roleChains, ...Object.fromEntries(entries) };
    persistState();
  }
  return entries.map(([role]) => role);
}

/** Edit memberships of an already saved exact form. Surviving ranks and independent saves stay untouched. */
export function setSavedCandidateRoles(id: string, roles: readonly string[]): void {
  if (!draftState.watchlist.includes(id) && !Object.hasOwn(draftState.interestPool, id) &&
      !roleShortlistedIds.has(id)) return;
  const wanted = new SvelteSet(roles.filter(Boolean));
  const next = { ...draftState.roleChains };
  let changed = false;
  for (const name of new SvelteSet([...Object.keys(next), ...wanted])) {
    const list = Object.hasOwn(next, name) ? next[name] : [];
    if (list.includes(id) === wanted.has(name)) continue;
    Object.defineProperty(next, name, {
      value: wanted.has(name) ? [...list, id] : list.filter(entry => entry !== id),
      enumerable: true, writable: true, configurable: true,
    });
    changed = true;
  }
  if (changed) {
    draftState.roleChains = next;
    persistState();
  }
}

/** Remove from saved candidate sources only; never alter a flow, draft ledger, plan, or compare tray. */
export function removeSavedCandidate(id: string): void {
  draftState.roleChains = Object.fromEntries(Object.entries(draftState.roleChains)
    .map(([name, ids]) => [name, ids.includes(id) ? ids.filter(entry => entry !== id) : ids]));
  draftState.watchlist = draftState.watchlist.filter(entry => entry !== id);
  if (Object.hasOwn(draftState.interestPool, id)) {
    const next = { ...draftState.interestPool };
    delete next[id];
    draftState.interestPool = next;
  }
  persistState();
}

/** Save an inspected form without toggling off an existing shortlist membership. */
export function saveToShortlist(id: string, role?: string): void {
  if (!dataById.has(id)) return;
  if (role?.trim()) {
    saveToRoleShortlists(id, [role]);
  } else if (!roleShortlistedIds.has(id) && !draftState.watchlist.includes(id)) {
    draftState.watchlist = [...draftState.watchlist, id];
    persistState();
  }
}

export function setDraftFlowOptions(path: readonly string[], round: number, options: readonly DraftFlowOption[]): void {
  if (round > pickCount) return;
  draftState.draftFlow = editFlowOptions(draftState.draftFlow, path, round, options);
  persistState();
}

export function clearDraftFlowOverride(path: readonly string[], round: number): void {
  if (round > pickCount) return;
  draftState.draftFlow = editFlowOptions(draftState.draftFlow, path, round, null);
  persistState();
}

/** Toggle watchlist membership for a Pokémon ID. */
export function toggleWatch(id: string): void {
  // Role membership already implies Watching. Preserve any existing standalone watch.
  if (roleShortlistedIds.has(id)) return;
  const exists = draftState.watchlist.includes(id);
  draftState.watchlist = exists ? draftState.watchlist.filter((x) => x !== id) : [...draftState.watchlist, id];
  persistState();
}

/** Toggle Battle Six membership for a Pokémon ID (max 6). */
export function toggleSix(id: string): void {
  if (draftState.battleSix.includes(id)) {
    draftState.battleSix = draftState.battleSix.filter((x) => x !== id);
  } else {
    if (!userRoster.includes(id)) {
      showToast('Choose a Pokémon on your current roster.', true);
      return;
    }
    if (draftState.battleSix.length >= 6) {
      showToast('Battle six is already full.', true);
      return;
    }
    draftState.battleSix = [...draftState.battleSix, id];
  }
  persistState();
}

/** Toggle compare tray membership for a Pokémon ID (max 6). */
export function toggleCompare(id: string): void {
  if (draftState.compareIds.includes(id)) {
    draftState.compareIds = draftState.compareIds.filter((x) => x !== id);
  } else {
    if (draftState.compareIds.length >= 6) {
      showToast('Compare up to 6 Pokémon.', true);
      return;
    }
    draftState.compareIds = [...draftState.compareIds, id];
  }
  persistState();
}

/** Assign or clear a Pokémon's interest pool bucket. */
export function setInterestBucket(id: string, bucket: string): void {
  const next = { ...draftState.interestPool };
  if (!bucket) delete next[id];
  else next[id] = bucket;
  draftState.interestPool = next;
  persistState();
}

/** Add a Pokémon ID to a role backup chain. */
export function addToChain(role: string, id: string): void {
  const list = Object.hasOwn(draftState.roleChains, role) ? draftState.roleChains[role] : [];
  if (list.includes(id)) return;
  draftState.roleChains = { ...draftState.roleChains, [role]: [...list, id] };
  persistState();
}

/** Remove a Pokémon ID from a role backup chain. */
export function removeFromChain(role: string, id: string): void {
  const list = draftState.roleChains[role];
  if (!list) return;
  draftState.roleChains = {
    ...draftState.roleChains,
    [role]: list.filter((x) => x !== id),
  };
  persistState();
}

/** Move a Pokémon up or down inside a role backup chain. */
export function moveInChain(role: string, id: string, dir: -1 | 1): void {
  const list = [...(draftState.roleChains[role] || [])];
  const idx = list.indexOf(id);
  const nextIdx = idx + dir;
  if (idx < 0 || nextIdx < 0 || nextIdx >= list.length) return;
  [list[idx], list[nextIdx]] = [list[nextIdx], list[idx]];
  draftState.roleChains = { ...draftState.roleChains, [role]: list };
  persistState();
}

/** Reorder a Pokémon within a role backup chain via drag/drop. */
export function reorderChain(role: string, fromId: string, toId: string): void {
  if (fromId === toId) return;
  const list = [...(draftState.roleChains[role] || [])];
  const from = list.indexOf(fromId);
  const to = list.indexOf(toId);
  if (from < 0 || to < 0) return;
  list.splice(from, 1);
  list.splice(to, 0, fromId);
  draftState.roleChains = { ...draftState.roleChains, [role]: list };
  persistState();
}

export function previewRosterMove(op: Operation, week?: number, now = Date.now()) {
  return previewTransaction(draftState, ownership, dataById, leagueRules, op, now, week);
}

function reconcileSix() {
  draftState.battleSix = draftState.battleSix.filter(id => userRoster.includes(id));
}

/** Move only when effective; recheck ownership, cap, limits and clock at commit. */
export function recordFreeAgent(drop: string, add: string, week?: number, coachId = userCoach?.id): boolean {
  const check=previewRosterMove({type:'free-agent',drop,add,coachId},week);
  if(check.ok === false){showToast(check.reason,true);return false;}
  const row=dataById.get(add)!;
  const items={...draftState.items};
  if (!draftState.planRoster.includes(drop)) delete items[drop];
  const req=requiredItemFor(row);if(req) items[add]=req;
  draftState.items=items;
  draftState.transactions=[...draftState.transactions,{
    type:'free-agent',coachId,drop,add,addCost:row.c!,addSpecies:row.s,
    ...(week?{agreementWeek:week}:{}),at:new SvelteDate().toISOString(),
  }];
  reconcileSix();persistState();showToast('Free-agent move recorded.');return true;
}

export function recordTrade(partnerId: string, give: string, get: string, week?: number, coachId = userCoach?.id): boolean {
  const check=previewRosterMove({type:'trade',partnerId,give,get,coachId},week);
  if(check.ok === false){showToast(check.reason,true);return false;}
  // Equipment stays with its exact Pokémon. Mandatory Mega stones cannot be swapped between forms.
  for (const id of [give,get]) {
    const required=requiredItemFor(dataById.get(id));
    if(required) draftState.items={...draftState.items,[id]:required};
  }
  draftState.transactions=[...draftState.transactions,{
    type:'trade',userId:coachId!,partnerId,give,get,
    ...(week?{agreementWeek:week}:{}),at:new SvelteDate().toISOString(),
  }];
  reconcileSix();persistState();showToast('Trade recorded.');return true;
}

/** Start a live draft with the provided coach names and 0-based user draft position. */
export function startLiveDraft(names: string[], userPositionIndex: number): boolean {
  const count = names.length;
  if (!Number.isInteger(count) || count < 2 || count > 999) {
    showToast('Enter a coach count from 2 to 999.', true);
    return false;
  }
  if (!Number.isInteger(userPositionIndex) || userPositionIndex < 0 || userPositionIndex >= count) {
    showToast('Choose a valid draft position.', true);
    return false;
  }
  const cleanNames = setupSeatNames(names, userPositionIndex);
  if (new SvelteSet(cleanNames.map((n) => n.toLowerCase())).size !== cleanNames.length) {
    showToast('Coach names must be unique.', true);
    return false;
  }
  draftState.coaches = cleanNames.map((name) => ({ id: makeUid(), name }));
  draftState.userIndex = userPositionIndex;
  draftState.liveLeagueRules = pinnedRules(undefined, configMeta);
  draftState.mode = 'live';
  draftState.picks = [];
  draftState.passedTurns = [];
  draftState.transactions = [];
  draftState.completedAt = null;
  draftState.battleSix = [];
  draftState.selectedId = null;
  draftState.draftLog = [];
  draftState.createdAt = new SvelteDate().toISOString();
  persistState();
  dialogs.setup = false;
  showToast(`Live draft started. You are pick ${userPositionIndex + 1} of ${count}.`);
  return true;
}

/** Reset the entire planner back to a clean pre-draft state. */
export function resetAll(): void {
  draftState = defaultState(configMeta);
  uiPrefs.page = 1;
  persistState();
  showToast('Planner reset to pre-draft mode.');
}

// Filter helpers — ALL filter updates reset uiPrefs.page = 1
export function setFilter<K extends keyof FilterState>(key: K, value: FilterState[K]): void {
  draftState.filters = { ...draftState.filters, [key]: value };
  uiPrefs.page = 1;
  persistState();
}

export function updateFilters(patch: Partial<FilterState>): void {
  draftState.filters = { ...draftState.filters, ...patch };
  uiPrefs.page = 1;
  persistState();
}

export function toggleConfidenceFilter(tier: string): void {
  const cur = draftState.filters.confidences || [];
  const next = cur.includes(tier) ? cur.filter((c) => c !== tier) : [...cur, tier];
  setFilter('confidences', next);
}

export function toggleTypeFilter(typeName: string): void {
  const cur = draftState.filters.types || [];
  const next = cur.includes(typeName) ? cur.filter((t) => t !== typeName) : [...cur, typeName];
  setFilter('types', next);
}

export function toggleRoleFilter(roleName: string): void {
  const cur = draftState.filters.roles || [];
  const next = cur.includes(roleName) ? cur.filter((r) => r !== roleName) : [...cur, roleName];
  setFilter('roles', next);
}

export function toggleRoleMode(): void {
  setFilter('roleMode', draftState.filters.roleMode === 'AND' ? 'OR' : 'AND');
}

export function clearChip(key: string): void {
  draftState.filters = clearFilterChip(draftState.filters, key);
  uiPrefs.page = 1;
  persistState();
}

export function replaceBoardFilters(filters: FilterState): void {
  draftState.filters = normalizeFilters(filters);
  uiPrefs.page = 1;
  persistState();
}

export function resetFilters(): void {
  replaceBoardFilters(defaultFilters());
}

export function changeBoardView(edit: ViewEdit) {
  const result = editBoardViews(savedViews, edit);
  if ('error' in result) return result;
  savedViews = result.views;
  const viewsPersisted = persistSavedViews(result.views);
  if (edit.type !== 'rename' && edit.type !== 'delete') return { ...result, persisted: viewsPersisted };
  const existing = 'saved:' + edit.name;
  if (!Object.values(viewPreferences.shortcuts).includes(existing)) return { ...result, persisted: viewsPersisted };
  viewPreferences = normalizeViewPreferences(replaceViewShortcutRef(viewPreferences, existing,
    result.name ? 'saved:' + result.name : null), savedViews);
  const bindingsPersisted = persistViewPreferences(viewPreferences);
  return { ...result, persisted: viewsPersisted && bindingsPersisted };
}

export function assignViewShortcut(key: ViewKey, ref: string): boolean {
  viewPreferences = normalizeViewPreferences({
    ...viewPreferences,
    shortcuts: { ...viewPreferences.shortcuts, [key]: ref },
  }, savedViews);
  return persistViewPreferences(viewPreferences);
}

export function setBuiltinViewHidden(ref: string, hidden: boolean): boolean {
  const id = ref.startsWith('builtin:') ? ref.slice('builtin:'.length) : '';
  if (!isBuiltinViewId(id)) return false;
  const hiddenBuiltins = hidden ? [...viewPreferences.hiddenBuiltins, id] : viewPreferences.hiddenBuiltins.filter(view => view !== id);
  viewPreferences = normalizeViewPreferences({ ...viewPreferences, hiddenBuiltins }, savedViews);
  return persistViewPreferences(viewPreferences);
}

export function setLens(lens: DraftLens): void {
  draftState.lens = lens;
  persistState();
}

export function setEvidencePeriod(period: EvidencePeriod): void {
  draftState.evidencePeriod = period;
  persistState();
}
export function setWeight(key: keyof DraftWeights, value: number): void {
  if (Number.isFinite(value)) setWeights({...draftState.weights,[key]:Math.max(0,Math.min(100,value))});
}
export function setWeights(weights: DraftWeights): void {
  draftState.weights = {...weights};
  persistState();
}

export function setPlanRoleRules(rules: RoleRule[]): void {
  draftState.roleRules = normalizeRoleRules(rules);
  persistState();
}

export function setRoleNeed(role: string, checked: boolean): void {
  draftState.roleNeeds = { ...draftState.roleNeeds, [role]: checked };
  persistState();
}

export function setNotes(notes: string): void {
  draftState.notes = notes;
  persistState();
}

// Panel layout helpers
export function setTheme(value: ThemePreference): void {
  uiPrefs.theme = normalizeTheme(value);
  writeTheme(uiPrefs.theme);
}

export function setSpriteTheme(value: SpriteTheme): void {
  uiPrefs.spriteTheme = value;
  writeSpriteTheme(value);
  setTheme('pokemon');
}

export function toggleCrt(): void {
  uiPrefs.crt = !uiPrefs.crt;
  try { localStorage.setItem(CRT_PREF_KEY, uiPrefs.crt ? 'on' : 'off'); } catch { /* Display works for this session. */ }
}

export function setPanelCollapsed(id: string, collapsed: boolean): void {
  layoutState = {
    ...layoutState,
    collapsed: { ...layoutState.collapsed, [id]: collapsed },
  };
  saveLayoutToStorage(layoutState);
}

// A candidate schedule is validated before entering the existing stored-draft save path.
function writeMatchSchedule(next: DraftState['schedule']) {
  const previous = draftState.schedule;
  draftState.schedule = next;
  persistState();
  if (draftSaveStatus === 'error') {
    draftState.schedule = previous;
    throw new Error('Browser storage is unavailable. The schedule was not changed.');
  }
}

export function saveScheduledMatch(input: MatchInput, id?: string): string {
  if (id && !draftState.schedule.some(m => m.id === id)) throw new Error('This match no longer exists.');
  const nextId = id ?? (globalThis.crypto?.randomUUID?.() ?? makeUid());
  const match = matchFromInput(input,nextId,draftState.schedule,draftState.coaches,userCoach?.id);
  writeMatchSchedule(id ? draftState.schedule.map(m => m.id === id ? match : m) : [...draftState.schedule,match]);
  return match.id;
}

export function previewSchedulePaste(inputs: readonly MatchInput[]) {
  return reviewMatchBatch(inputs,draftState.schedule,draftState.coaches,userCoach?.id,index=>'preview-match-'+index);
}

export function addScheduledMatches(inputs: readonly MatchInput[]): string[] {
  const result = reviewMatchBatch(inputs,draftState.schedule,draftState.coaches,userCoach?.id,
    ()=>globalThis.crypto?.randomUUID?.() ?? makeUid());
  const invalid=result.findIndex(row=>!row.match);
  if (invalid!==-1) throw new Error('Match '+(invalid+1)+': '+result[invalid].error);
  const added=result.flatMap(row=>row.match ? [row.match] : []);
  if (!added.length) return [];
  writeMatchSchedule([...draftState.schedule,...added]);
  return added.map(m=>m.id);
}

export function removeScheduledMatch(id: string): void {
  writeMatchSchedule(draftState.schedule.filter(m => m.id !== id));
}

export function setScheduledMatchPlayed(id: string, played: boolean): void {
  const current = draftState.schedule.find(m => m.id === id);
  if (!current || current.played === played) return;
  const opponent = linkedMatchCoach(current,draftState.coaches,userCoach?.id);
  const rostersForMatch = {mine:[...userRoster],opponent:opponent ? [...(rosters[opponent.id] ?? [])] : []};
  const {rosters:_rosters, ...rest} = current;
  writeMatchSchedule(draftState.schedule.map(m => m.id === id ?
    {...rest,played,...(played ? {rosters:rostersForMatch} : {})} : m));
}

export function setLayoutColumns(columns: PanelLayoutState['columns']): void {
  layoutState = { ...layoutState, columns };
  saveLayoutToStorage(layoutState);
}

export function resetPanelLayout(): void {
  layoutState = defaultLayoutState();
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.removeItem(LAYOUT_KEY);
    } catch {
      // Ignore
    }
  }
  showToast('Panel layout reset.');
}

// Plan storage & Backup helpers
export async function savePlanNamed(name: string): Promise<boolean> {
  const res = await writePlan(name, { ...draftState, schedule: [] });
  if (res.ok) {
    showToast(`Plan "${res.name}" saved (${res.storage === 'server' ? 'server' : 'offline'}).`);
    return true;
  }
  showToast('Plan save failed.', true);
  return false;
}

export async function loadPlanNamed(name: string): Promise<boolean> {
  const before = activeLeagueId;
  const loaded = await readPlan(name);
  if (before !== activeLeagueId) return false;
  if (!loaded) {
    showToast(`Plan "${name}" not found.`, true);
    return false;
  }
  draftState = { ...reconcileBuiltInOwnership(migrateState(loaded, configMeta)), schedule: draftState.schedule };
  uiPrefs.page = 1;
  persistState();
  showToast(`Plan "${name}" loaded.`);
  return true;
}

export async function diffPlanNamed(name: string): Promise<string> {
  const other = await readPlan(name);
  if (!other) return `Plan "${name}" not found.`;
  const curSet = new SvelteSet<string>(draftState.planRoster || []);
  const othSet = new SvelteSet<string>(other.planRoster || []);
  const added = [...curSet].filter((x) => !othSet.has(x));
  const removed = [...othSet].filter((x) => !curSet.has(x));
  return `Diff vs "${name}": +[${added.join(', ') || 'none'}] -[${removed.join(', ') || 'none'}]`;
}

export async function listSavedPlanNames(): Promise<string[]> {
  return listPlans();
}

export async function exportFullPlanBackup(): Promise<string> {
  if (!rawData.length) throw new Error('Wait for the league catalog to load.');
  const current = activeLeagueId;
  const league = { id: current || BUILT_IN_LEAGUE_ID, pack: snapshotLeaguePack(activePack ?? defaultPack, rawData) };
  const snapshot = JSON.stringify(exportFullBackup(draftState, savedViews, layoutState, viewPreferences));
  const names = await listPlans();
  if (activeLeagueId !== current) throw new Error('League changed. Export again.');
  const namedPlans = await Promise.all(names.map(async name => {
    const state = await readPlan(name);
    if (!state) throw new Error('Could not read saved plan "' + name + '". No incomplete backup downloaded.');
    return { name, state };
  }));
  if (activeLeagueId !== current) throw new Error('League changed. Export again.');
  const payload: LeagueBackup = { ...JSON.parse(snapshot), backupVersion: LEAGUE_BACKUP_VERSION, league, namedPlans };
  const filename = leagueBackupFilename(league.pack.name, payload.exportedAt);
  const json = exportJson(payload, filename);
  showToast(`${filename} exported.`);
  return json;
}

export function reviewPortableBackup(raw: unknown) {
  if (!rawData.length) throw new Error('Wait for the league catalog to load.');
  const imported = validateLeagueBackup(raw, catalogConfig);
  const { pack } = imported.league;
  if (pack.regulation !== defaultPack.regulation) {
    throw new Error('This backup needs the ' + pack.regulation + ' catalog. No changes made.');
  }
  const reviewed = reviewLeague(pack, rawData);
  const effectivePrices = applyLeagueRows(rawData, pack).filter(row => row.leagueStatus === 'priced').length;
  if (effectivePrices !== pack.entries.filter(row => row.status === 'priced').length) {
    throw new Error('This catalog cannot restore every priced form. ' + reviewed.issues.slice(0, 3).join('; '));
  }
  return { ...imported, priceCounts: { priced: reviewed.priced, banned: reviewed.banned, unpriced: reviewed.unpriced } };
}

/** Never overwrite a destination league. Preserve the original ID when it is unused. */
export async function restorePortableBackup(raw: unknown, restoreBoard: boolean): Promise<void> {
  const imported = reviewPortableBackup(raw);
  const current = activeLeagueId;
  const rawIndex = localStorage.getItem(LEAGUE_KEY);
  const rawSelection = localStorage.getItem(ACTIVE_LEAGUE_KEY);
  const storedSlots: unknown = JSON.parse(rawIndex ?? '[]');
  if (!Array.isArray(storedSlots)) throw new Error('The saved league list is unreadable. No changes made.');
  if ((rawSelection ?? '') !== current ||
    JSON.stringify(compatibleLeagueSlots(storedSlots)) !== JSON.stringify(leagueSlots)) {
    throw new Error('The league list changed in another tab. Reload and review again.');
  }
  if (draftSaveStatus === 'error') throw new Error('Autosave failed. Export your current draft before switching.');
  if (storedSlots.length >= 40) throw new Error('Up to 40 custom leagues can be saved in this browser.');
  const stateKey = (id: string) => leagueScopedKey(STORAGE_KEY, id);
  const occupied = (id: string) => id === BUILT_IN_LEAGUE_ID ||
    storedSlots.some(slot => slot?.id === id) || localStorage.getItem(stateKey(id)) !== null;
  let id = imported.league.id;
  while (occupied(id)) id = globalThis.crypto?.randomUUID?.() || makeUid() + '-' + makeUid();
  const slot = { id, pack: imported.league.pack };
  const staged: { key: string; previous: string | null }[] = [];
  const save = (key: string, value: string) => {
    const previous = localStorage.getItem(key);
    localStorage.setItem(key, value);
    staged.push({ key, previous });
  };

  await restoreNamedPlans(id, imported.namedPlans);
  try {
    if (current !== activeLeagueId || rawIndex !== localStorage.getItem(LEAGUE_KEY) ||
      rawSelection !== localStorage.getItem(ACTIVE_LEAGUE_KEY) || occupied(id)) {
      throw new Error('The league list changed. Review and import again.');
    }
    save(stateKey(id), JSON.stringify(imported.state));
    save(LEAGUE_KEY, JSON.stringify([...storedSlots, slot]));
    save(ACTIVE_LEAGUE_KEY, id);
  } catch (error) {
    for (const { key, previous } of staged.reverse()) {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    }
    await rollbackNamedPlans(id, imported.namedPlans);
    throw error;
  }
  leagueSlots = [...leagueSlots, slot];
  activeLeagueId = id;
  setLeagueScope(id);
  draftState = imported.state;
  uiPrefs.page = 1;
  draftSaveStatus = 'saved';
  if (restoreBoard) restoreBackupBoard(imported);
  showToast('League backup imported.');
}

export function importFullPlanBackup(raw: unknown, keepSchedule = false): void {
  const imported = importFullBackup(raw, configMeta);
  const next = reconcileBuiltInOwnership(imported.state);
  draftState = keepSchedule ? { ...next, schedule: draftState.schedule } : next;
  uiPrefs.page = 1;
  persistState();
  restoreBackupBoard(imported);
  showToast('Backup imported.');
}

function restoreBackupBoard(imported: ReturnType<typeof importFullBackup>): void {
  if (imported.savedViews) {
    savedViews = imported.savedViews;
    persistSavedViews(savedViews);
  }
  if (imported.viewPreferences || imported.savedViews) {
    viewPreferences = normalizeViewPreferences(imported.viewPreferences ?? viewPreferences, savedViews);
    persistViewPreferences(viewPreferences);
  }
  if (imported.layout !== undefined && imported.layout !== null) {
    layoutState = imported.layout;
    saveLayoutToStorage(layoutState);
  }
}

export function exportRosterAsCsv(): string {
  const csv = exportCsv({
    rosterIds: userRoster,
    rosterCostFor,
    dataById,
    computedMap: computed,
    requiredItems,
    coachName: userCoach?.name,
  });
  showToast('CSV exported.');
  return csv;
}

export function openWikiDialog(kind: WikiKind = 'move', key = ''): void {
  wikiRequest = { kind, key };
}

/** Reactive store facade for Svelte UI components. */
export const store = {
  get draftState() {
    return draftState;
  },
  set draftState(next: DraftState) {
    draftState = next;
    persistState();
  },
  get data() {
    return data;
  },
  get dataById() {
    return dataById;
  },
  get sprites() {
    return sprites;
  },
  get itemSprites() {
    return itemSprites;
  },
  get requiredItems() {
    return requiredItems;
  },
  get items() {
    return items;
  },
  get assetBaseUrl() {
    return assetBaseUrl;
  },
  get leagueSlots() { return leagueSlots; },
  leagueOptionName(id: string) {
    const slot = leagueSlots.find(s => s.id === id);
    if (!slot) return defaultPack.name;
    const sameName = leagueSlots.filter(s => s.pack.name === slot.pack.name);
    const number = sameName.indexOf(slot) + (slot.pack.name === defaultPack.name ? 2 : 1);
    return number > 1 ? slot.pack.name + ' (copy ' + number + ')' : slot.pack.name;
  },
  get activeLeagueId() { return activeLeagueId; },
  get defaultLeague() { return defaultPack; },
  get currentLeague() { return activePack ?? defaultPack; },
  get catalogRows() { return rawData; },
  reviewLeaguePack,
  addLeaguePack,
  switchLeague,
  saveScheduledMatch,
  previewSchedulePaste,
  addScheduledMatches,
  removeScheduledMatch,
  setScheduledMatchPlayed,
  exportLeaguePack,
  saveLeagueOwnership,
  get configMeta() {
    return configMeta;
  },
  get generated() {
    return generated;
  },
  get wikiDex() {
    return wikiDex;
  },
  get wikiLoading() {
    return wikiLoading;
  },
  get canRetryWiki() {
    return typeof window !== 'undefined' && !window.offlineBundle;
  },
  loadWikiDex,
  get evidenceLens() { return evidenceLens; },
  get evidencePeriod() { return evidencePeriod; },
  get publicEvidenceView() { return publicEvidenceView; },
  get selectedTournaments() { return publicEvidenceView ? publicEvidenceView.tournaments : tournamentLenses; },
  rankingMetric,
  rankingSources,
  scoresForWeights,
  setEvidencePeriod,
  setWeights,
  get tournamentLenses() {
    return tournamentLenses;
  },
  get uiPrefs() {
    return uiPrefs;
  },
  get draftSaveStatus() { return draftSaveStatus; },
  get draftSaveFailed() { return draftSaveStatus === 'error'; },
  get layoutState() {
    return layoutState;
  },
  get savedViews() {
    return savedViews;
  },
  get viewPreferences() {
    return viewPreferences;
  },
  get toastState() {
    return toastState;
  },
  get dialogs() {
    return dialogs;
  },
  get wikiRequest() {
    return wikiRequest;
  },
  get wikiPrefs() {
    return wikiPrefs;
  },
  get evidenceMinPct() {
    return evidenceMinPct;
  },
  set evidenceMinPct(v: number) {
    evidenceMinPct = v;
  },
  get compareDiffOnly() {
    return compareDiffOnly;
  },
  set compareDiffOnly(v: boolean) {
    compareDiffOnly = v;
  },
  get ready() {
    return ready;
  },
  get initError() {
    return initError;
  },
  get pointCap() {
    return pointCap;
  },
  get pickCount() {
    return pickCount;
  },
  get defaultRoles() {
    return defaultRoles;
  },
  get defaultRoleNeeds() {
    return defaultRoleNeeds;
  },
  get bigBoardRoles() { return bigBoardRoles; },
  get allRoles() {
    return allRoles;
  },
  get computed() {
    return computed;
  },
  isRoleShortlisted: (id: string) => roleShortlistedIds.has(id),
  get pickedIds() {
    return pickedIds;
  },
  get formOwnership() {
    return leagueRules;
  },
  rosterKeyFor,
  draftConflict,
  get planIds() {
    return planIds;
  },
  get canUndoTurn() {
    return canUndoTurn;
  },
  get turnCursor() {
    return turnCursor;
  },
  get passesBySeat() {
    return passesBySeat;
  },
  get turnHistory() {
    return turnHistory;
  },
  get draftOrder() {
    return draftOrder;
  },
  get currentTurn() {
    return currentTurn;
  },
  get rosters() {
    return rosters;
  },
  get userCoach() {
    return userCoach;
  },
  get userRoster() {
    return userRoster;
  },
  get allRosteredIds() {
    return allRosteredIds;
  },
  get selectedRow() {
    return selectedRow;
  },
  get filteredRows() {
    return filteredRows;
  },
  get sortedFilteredRows() {
    return sortedFilteredRows;
  },
  get confidenceCounts() {
    return confidenceCounts;
  },
  get filterChips() {
    return filterChips;
  },
  get legalRowsCount() {
    return legalRowsCount;
  },
  initPlanner,
  applyCatalogUpdate,
  fetchFeedFromUrl,
  ensurePokemonDetail,
  selectMon,
  onInspectorSelect,
  scoreFor,
  spentFor,
  requiredItemFor,
  validatePick,
  validatePlanAdd,
  addToPlan,
  removeFromPlan,
  draftForCoach,
  recordPick,
  passTurn,
  undoPick,
  previewCorrection,
  correctRecordedPick,
  saveToShortlist,
  saveToRoleShortlists,
  setSavedCandidateRoles,
  removeSavedCandidate,
  setDraftFlowOptions,
  clearDraftFlowOverride,
  toggleWatch,
  toggleSix,
  toggleCompare,
  setInterestBucket,
  addToChain,
  removeFromChain,
  moveInChain,
  reorderChain,
  rosterCostEstimatedFor,
  rosterCostFor,
  rosterSpeciesFor,
  budgetStatusFor,
  previewRosterMove,
  previewRosterEdit,
  saveRosterEdit,
  recordFreeAgent,
  recordTrade,
  startLiveDraft,
  resetAll,
  setFilter,
  updateFilters,
  toggleConfidenceFilter,
  toggleTypeFilter,
  toggleRoleFilter,
  toggleRoleMode,
  clearChip,
  resetFilters,
  replaceBoardFilters,
  changeBoardView,
  assignViewShortcut,
  setBuiltinViewHidden,
  setLens,
  setWeight,
  setPlanRoleRules,
  setRoleNeed,
  setNotes,
  toggleCrt,
  setTheme,
  setSpriteTheme,
  setPanelCollapsed,
  setLayoutColumns,
  resetPanelLayout,
  savePlanNamed,
  loadPlanNamed,
  diffPlanNamed,
  listSavedPlanNames,
  exportFullPlanBackup,
  importFullPlanBackup,
  reviewPortableBackup,
  restorePortableBackup,
  exportRosterAsCsv,
  openWikiDialog,
  showToast,
};
