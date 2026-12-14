export interface EvidenceEntry {
  name: string;
  pct: number;
  [k: string]: unknown;
}

export interface SdMoveEntry {
  name: string;
  win: number | null;
  usage: number | null;
  type?: string;
  category?: string;
  basePower?: number | null;
  accuracy?: number | string | null;
  [k: string]: unknown;
}

export interface SdPartnerEntry {
  name: string;
  win: number | null;
  observations: number | null;
  [k: string]: unknown;
}

export interface RoleProfileEntry {
  role: string;
  evidence?: { kind: 'submitted' | 'capability'; count?: number; sample?: number; reasons?: string[] };
  pct: number;
  tier: 'primary' | 'secondary';
  weight: number;
  via: string;
}

export interface AbilityFormEvidence {
  name: string;
  ability: string;
  showdownId?: string;
  ladderRank?: number | null;
  ladderTotal?: number | null;
  shapeTreatment?: string;
}

export interface EvidenceCoverage {
  hasWinRate: boolean;
  hasUsage: boolean;
  hasMoveset: boolean;
  hasCounters: boolean;
  hasTeammates: boolean;
  roles?: RoleProfileEntry[] | null;
  hasChampionsShape?: boolean;
  championsLadderRank?: number | null;
  championsLadderTotal?: number | null;
  championsLadderPercentile?: number | null;
  abilityForms?: AbilityFormEvidence[] | null;
  metaBasis?: string;
  evidenceKind?: string;
}

export interface BaseStats {
  hp: number;
  atk: number;
  def: number;
  spa: number;
  spd: number;
  spe: number;
}

export interface CompactRow {
  id: string;
  n: string;
  s: string;
  sd: string;
  sds: string[];
  la: number;
  l: number;
  /** 1 when the row is a confirmed Regulation M-D addition; legality still comes from `l`. */
  md?: number;
  c: number | null;
  leagueStatus?: 'priced' | 'banned' | 'unpriced';
  m: number | null;
  p: number | null;
  pu: boolean;
  pb: string;
  sb: string;
  wsb: string;
  ciw: number | null;
  ec: EvidenceCoverage | null;
  r: number | null;
  rp: RoleProfileEntry[] | null;
  overriddenRoleNames?: string[];
  cf: string;
  sg: string;
  u: number | null;
  w: number | null;
  ws: number | null;
  roles: string;
  types: string[] | string;
  patch: string | null;
  note: string | null;
  tm?: string;
  ti?: string;
  ta?: string;
  ts?: string;
  tt?: string;
  mv?: EvidenceEntry[];
  it?: EvidenceEntry[];
  ab?: EvidenceEntry[];
  sp?: EvidenceEntry[];
  tm8?: EvidenceEntry[];
  cnt?: EvidenceEntry[];
  cu?: number | null;
  rc?: number | null;
  vc?: number[];
  ccut?: number | null;
  cm?: string;
  cp?: string;
  sdm?: SdMoveEntry[];
  sdp?: SdPartnerEntry[];
  wsrc?: string;
  wscope?: string;
  mcov?: string;
  mraw?: number | null;
  su?: string;
  uu?: string;
  row: number | null;
  i: string | null;
  img: string | null;
  baseStats: BaseStats | null;
  // Optional detail/runtime fields
  officialStatus?: string | null;
  officialSourceIds?: string[] | null;
  abilityEvidence?: Record<string, unknown> | null;
  verificationNote?: string | null;
  ctclLegal?: number | boolean | null;
  ctclPointsValue?: number | null;
  mdMentioned?: string;
  leagueName?: string;
  formatMcLegal?: string | null;
  formatMdLegal?: string | null;
  balanced?: number | null;
  absolute?: number | null;
  efficiency?: number | null;
  valuePerPoint?: number | null;
  balancedRank?: number | null;
  absoluteRank?: number | null;
  efficiencyRank?: number | null;
  valuePerPointRank?: number | null;
  octRawAppearances?: number | null;
  octRawUsage?: number | null;
  novShowdownUsage?: number | null;
  requiredItemId?: string | null;
  spriteSource?: string | null;
  spriteSha256?: string | null;
  spriteWidth?: number | null;
  spriteHeight?: number | null;
  _evLoaded?: boolean;
}

export interface WikiPokemon {
  bs: number[];
  ab: string[];
  mv: string[];
  [k: string]: unknown;
}

export interface WikiMove {
  n: string;
  t: string;
  c: string;
  bp: number;
  acc: number | boolean;
  pp: number;
  pr: number;
  tg: string;
  d: string;
  id?: string;
  [k: string]: unknown;
}

export interface WikiAbility {
  n: string;
  d: string;
  id?: string;
  [k: string]: unknown;
}

export interface WikiItem {
  n: string;
  d: string;
  id?: string;
  [k: string]: unknown;
}

export interface WikiDex {
  generated?: string;
  pokemon: Record<string, WikiPokemon>;
  moves: Record<string, WikiMove>;
  abilities: Record<string, WikiAbility>;
  items: Record<string, WikiItem>;
}

export type EvidencePeriod = "current" | "archive";
export interface RankedPositions {
  season: string; total: number; positions: Record<string, number>; checkedAt: string; providerUpdatedAt?: string | null; held: boolean;
}
export interface PublicCompetitiveRefresh {
  ranked?: Record<EvidencePeriod, RankedPositions | null>;
  archiveTournament?: { checkedAt: string; latestEvent: string; events: number; teams: number; held: boolean } | null;
  archiveLenses?: TournamentLenses | null;
  historical: string;
  tournament: { checkedAt: string; latestEvent: string; teams: number; events: number; held: boolean } | null;
  inGame: { generated: string; season: string; held: boolean;
    observations: { id: string; summaries: Record<string, { name: string; pct: number }> }[] } | null;
}

export interface TournamentLensEntry {
  count?: number;
  u: number;
  w: number | null;
  ws: number | null;
  tc?: number;
}

export interface TournamentLensCohort {
  id: string;
  regulation: string | null;
  startsAt: string | null;
  endedAt: string | null;
  finished: boolean;
  capturedAt: string;
  coverage: 'complete-forms' | 'partial';
  teams: number;
  battles: number;
  /** Only a reviewed exact-form census can attest absent eligible IDs. */
  coveredIds?: string[];
  pokemon: Record<string, TournamentLensEntry>;
}

export interface TournamentLensBucket {
  format?: string;
  capturedAt?: string;
  /** Prior exports without this event-level provenance are not current-format. */
  cohorts?: TournamentLensCohort[];
  source?: string;
  tournaments?: number;
  teams?: number;
  battles?: number;
  pokemon: Record<string, TournamentLensEntry>;
}

export interface TournamentLenses {
  generated?: string;
  limitless?: TournamentLensBucket;
  pokedata?: TournamentLensBucket;
}

export interface RuntimeItemInfo {
  id: string;
  name: string;
  slug: string;
  spriteUrl: string | null;
}

export interface RuntimeConfig {
  generated?: string | null;
  leagueRules?: FormOwnership & {
    regulation?: string;
    pointCap?: number;
    pickCount?: number;
    defaultRoleNeeds?: string[];
    scoring?: Partial<DraftWeights> & {
      efficiencyCostScale?: number;
      uncertaintyDiscount?: number;
      valueConfidenceTiers?: string[];
      valueMinWinSample?: number;
    };
    [k: string]: unknown;
  } | null;
  roleRules?: {
    defaultRoles?: string[];
    [k: string]: unknown;
  } | null;
  roleOverrides?: Record<string, unknown> | null;
  aliases?: Record<string, unknown> | null;
  sourcesConfig?: Record<string, unknown> | null;
  overlay?: Record<string, unknown> | null;
  smogonSources?: Record<string, unknown> | null;
  items?: Record<string, RuntimeItemInfo>;
  sources?: Array<Record<string, unknown>>;
  recentRuns?: Array<Record<string, unknown>>;
  assetBaseUrl?: string;
  [k: string]: unknown;
}

export interface FeedPayload {
  feedVersion: number;
  generated: string;
  data: CompactRow[];
  config: RuntimeConfig;
  wikiDex: WikiDex | null;
  tournamentLenses: TournamentLenses | null;
  requiredItems: Record<string, string>;
}

export interface OfflineBundle {
  data?: CompactRow[];
  sprites?: Record<string, string>;
  itemSprites?: Record<string, string>;
  requiredItems?: Record<string, string>;
  generated?: string | null;
  config?: RuntimeConfig;
  wikiDex?: WikiDex | null;
  tournamentLenses?: TournamentLenses | null;
}

export type DraftLens = 'combined' | 'tournament' | 'limitless' | 'pokedata' | 'smogon';
export type DraftMode = 'pre-draft' | 'live';

export interface FilterEvidence {
  winRate: boolean;
  moveset: boolean;
  counters: boolean;
  teammates: boolean;
}

export interface FilterState {
  query: string;
  sort: string;
  maxCost: string;
  minCost: number;
  role: string;
  roles: string[];
  roleMode: 'OR' | 'AND' | string;
  types: string[];
  confidences: string[];
  hideUnknown: boolean;
  minSample: number;
  availability: string;
  showUnavailable: boolean;
  /** Defaults to false so confirmed M-D additions stay browsable before CTCL prices them. */
  hideMdPending: boolean;
}

export interface DraftWeights {
  meta: number;
  performance: number;
  role: number;
  absolute: number;
}

export interface Coach {
  id: string;
  name: string;
  isUser?: boolean;
}

export interface PickRecord {
  round: number;
  coachId: string;
  pokemonId: string;
  species: string;
  cost: number;
}

export type MegaOwnership = 'split' | 'species';

export interface FormOwnership {
  megaOwnership?: MegaOwnership;
  genderOwnership?: MegaOwnership;
  regionalOwnership?: MegaOwnership;
  otherFormOwnership?: MegaOwnership;
}

export interface LiveLeagueRules extends FormOwnership {
  pointCap: number;
  pickCount: number;
  freeAgentLimit: number;
  tradeLimitPerPartner: number;
}

export type ManualRosterEdit =
  | { type: 'roster-add'; coachId: string; pokemonId: string; species: string; cost: number; pickPosition?: number; afterTurn?: number; at: string }
  | { type: 'roster-remove'; coachId: string; pokemonId: string; afterTurn?: number; at: string };

export type TransactionRecord =
  | ManualRosterEdit
  | {
      type: 'free-agent';
      /** Legacy moves without a coach ID belong to the draft owner. */
      coachId?: string;
      drop: string;
      add: string;
      addCost?: number;
      addCostEstimated?: boolean;
      addSpecies?: string;
      agreementWeek?: number;
      at: string;
    }
  | {
      type: 'trade';
      userId: string;
      partnerId: string;
      give: string;
      get: string;
      agreementWeek?: number;
      at: string;
    };

export interface DraftLogEntry {
  at: string;
  round: number;
  coach: string;
  pokemon: string;
  cost: number;
}

export interface BoardViewPreferences {
  shortcuts: Record<string, string>;
  hiddenBuiltins: string[];
}

export interface SavedView {
  name: string;
  filters: FilterState;
}

export interface PanelLayoutState {
  collapsed: Record<string, boolean>;
  columns: {
    left: string[];
    right: string[];
    extra: string[];
  } | null;
}

export interface DraftFlowFilter {
  role?: string;
  maxCost?: number;
  shortlistOnly?: boolean;
  query?: string;
}

export type DraftFlowOption =
  | { id: string; kind: 'pick'; pokemonId: string }
  | { id: string; kind: 'filter'; filter: DraftFlowFilter };

export interface DraftFlowBranch {
  path: string[];
  round: number;
  options: DraftFlowOption[];
}

export interface DraftFlowPlan {
  branches: DraftFlowBranch[];
}

export interface ScheduledMatch {
  id: string;
  week: number;
  opponentId: string | null;
  opponentName: string;
  /** Date-only values are civil dates, not UTC timestamps. */
  date: string | null;
  startsAt: string | null;
  notes: string;
  played: boolean;
  rosters?: { mine: string[]; opponent: string[] };
}

export interface DraftState {
  version: number;
  mode: DraftMode;
  liveLeagueRules?: LiveLeagueRules;
  lens: DraftLens;
  evidencePeriod?: EvidencePeriod;
  coaches: Coach[];
  userIndex: number;
  picks: PickRecord[];
  /** One-based snake turn numbers skipped without selecting a Pokémon. */
  passedTurns: number[];
  planRoster: string[];
  items: Record<string, string>;
  selectedId: string | null;
  selectedCoachId: string | null;
  queue: string[];
  watchlist: string[];
  battleSix: string[];
  interestPool: Record<string, string>;
  roleChains: Record<string, string[]>;
  draftFlow?: DraftFlowPlan;
  compareIds: string[];
  autoPickRule: string;
  draftLog: DraftLogEntry[];
  roleNeeds: Record<string, boolean>;
  roleRules?: import('../src/lib/roleRules.ts').RoleRule[];
  weights: DraftWeights;
  filters: FilterState;
  transactions: TransactionRecord[];
  schedule: ScheduledMatch[];
  notes: string;
  createdAt: string;
  completedAt: string | null;
}

export interface BackupPayload {
  backupVersion: 2;
  exportedAt: string;
  state: DraftState;
  savedViews?: SavedView[];
  viewPreferences?: BoardViewPreferences;
  layout?: PanelLayoutState | null;
}

export interface ComputedMetrics {
  absolute: number | null;
  efficiency: number | null;
  balanced: number | null;
  baseBalanced: number | null;
  value: number | null;
  surplus: number | null;
  tierAvg: number | null;
  valueRank: number | null;
}

export interface LensMetrics {
  rank?: number | null;
  rankTotal?: number | null;
  u: number | null;
  w: number | null;
  ws: number | null;
  ciw: number | null;
  tc: number;
  m: number | null;
  p: number | null;
  label: string;
  evidenceStatus?: string;
  evidenceNote?: string;
}

export type VorResult = number | null;

export interface RoleVorItem {
  role: string;
  pct: number;
  tier: 'primary' | 'secondary';
  vor: number | null;
  poolLeft: number;
}

export interface RoleVorResult {
  bestRole: string;
  bestVor: number | null;
  roles: RoleVorItem[];
}

export interface ChainEvaluationItem {
  id: string;
  name: string;
  cost: number | null;
  delta: number | null;
  taken: boolean;
  overBudget: boolean;
  slot: string;
}

export interface CoreSuggestion {
  members: CompactRow[];
  a: CompactRow;
  b: CompactRow;
  pct: number;
  totalCost: number;
  covered: string[];
  gaps: string[];
  topCounter: string;
  combinedScore: number;
}
