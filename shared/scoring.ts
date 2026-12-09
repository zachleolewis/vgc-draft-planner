import type {
  ChainEvaluationItem,
  CompactRow,
  ComputedMetrics,
  CoreSuggestion,
  DraftLens,
  DraftWeights,
  LensMetrics,
  RoleProfileEntry,
  RoleVorItem,
  RoleVorResult,
  TournamentLenses,
  VorResult,
} from './types.ts';
import { DEFAULT_ACTIVE_REGULATION, regulationId, tournamentEvidence } from './tournamentEvidence.ts';

export const POINT_CAP_DEFAULT = 115;
export const PICK_COUNT_DEFAULT = 10;
export const VALUE_CONFIDENCE = new Set(['A', 'B', 'B-']);
export const CONFIDENCE_TIERS = ['A', 'B', 'B-', 'C+', 'C', 'D', 'E', 'Unknown'];
export const HIGH_CONFIDENCE = ['A', 'B', 'B-', 'C+'];
export const ALL_TYPES = [
  'Normal',
  'Fire',
  'Fighting',
  'Water',
  'Flying',
  'Grass',
  'Poison',
  'Electric',
  'Ground',
  'Psychic',
  'Rock',
  'Ice',
  'Bug',
  'Dragon',
  'Ghost',
  'Dark',
  'Steel',
  'Fairy',
];
export const POOL_BUCKETS = ['core', 'interested', 'studying', 'avoid'];
// ASCII silhouettes are paired with text so they never have to carry the meaning alone.
export const TYPE_GLYPHS: Record<string, string> = {
  Normal: '=', Fire: '^*', Water: '~~', Electric: 'Z!', Grass: 'Y',
  Ice: '<>', Fighting: '!!', Poison: 'x!', Ground: '__', Flying: '^>',
  Psychic: '@', Bug: '><', Rock: '[]', Ghost: ':O', Dragon: 'D>',
  Dark: '##', Steel: '||', Fairy: '+*',
};
export const MOVE_CATEGORY_GLYPHS: Record<string, string> = {
  Physical: '->', Special: '**', Status: '...',
};
export const DEFAULT_ROLES = [
  'Speed Control',
  'Trick Room',
  'Redirection',
  'Fake Out / Intimidate',
  'Pivot',
  'Disruption',
  'Screens',
  'Weather / Terrain',
  'Weather / Terrain Abuser',
  'Bulky Support',
  'Team Cleric / Healing',
  'Self-Recovery',
  'Hazards / Removal',
  'Special Attacker',
  'Physical Attacker',
  'Setup Sweeper',
  'Priority / Cleaner',
];
export const DEFAULT_ROLE_NEEDS = [
  'Speed Control',
  'Fake Out / Intimidate',
  'Redirection',
  'Pivot',
  'Disruption',
  'Special Attacker',
  'Physical Attacker',
];
export const DEFAULT_WEIGHTS: DraftWeights = {
  meta: 45,
  performance: 25,
  role: 30,
  absolute: 65,
};

const CORE_GAP_ROLES = ['Speed Control', 'Team Cleric / Healing', 'Pivot'];

export function rolesOf(row: Pick<CompactRow, 'roles'> | null | undefined): string[] {
  return row?.roles ? row.roles.split('; ').filter(Boolean) : [];
}

export function roleProfileOf(row: Pick<CompactRow, 'rp' | 'ec' | 'roles'> | null | undefined): RoleProfileEntry[] {
  if (!row) return [];
  const raw = row.rp || row.ec?.roles;
  if (Array.isArray(raw) && (raw.length || !row.roles)) {
    return raw.map((entry) => ({
      role: entry.role,
      pct: Number(entry.pct) || 0,
      tier: entry.tier === 'secondary' ? 'secondary' : 'primary',
      weight: Number(entry.weight) || 0.75,
      ...(entry.evidence ? { evidence: entry.evidence } : {}),
      via: entry.via || 'move/ability',
    }));
  }
  return rolesOf(row).map((role) => ({
    role,
    pct: 100,
    tier: 'primary' as const,
    weight: 0.75,
    via: 'tag',
  }));
}

export function primaryRolesOf(row: Pick<CompactRow, 'rp' | 'ec' | 'roles'> | null | undefined): string[] {
  return roleProfileOf(row)
    .filter((r) => r.tier === 'primary')
    .map((r) => r.role);
}

export function typesOf(row: Pick<CompactRow, 'types'> | null | undefined): string[] {
  if (!row) return [];
  return Array.isArray(row.types) ? row.types : row.types ? String(row.types).split('/').filter(Boolean) : [];
}

export function legal(row: Pick<CompactRow, 'l'> | null | undefined): boolean {
  return Boolean(row && row.l === 1);
}

/** Confirmed Regulation M-D roster addition that CTCL has not priced yet: browse-only in the pool. */
export function mdPending(row: Pick<CompactRow, 'l' | 'md'> | null | undefined): boolean {
  return Boolean(row && row.md === 1 && row.l !== 1);
}

export function scored(row: Pick<CompactRow, 'cf' | 'm' | 'p' | 'r'> | null | undefined): boolean {
  return Boolean(row && row.cf !== 'Unknown' && row.m != null && (row.p != null || row.r != null));
}

export function requiredItemFallback(
  row: Pick<CompactRow, 'id' | 'n' | 'i'> | null | undefined,
  requiredItemsMap?: Record<string, string>
): string | null {
  if (!row) return null;
  if (row.i || requiredItemsMap?.[row.id]) return row.i || requiredItemsMap?.[row.id] || null;
  if (!/-Mega(?:-|$)/.test(row.n)) return null;
  const base = row.n.replace(/-Mega(?:-.*)?$/, '');
  const suffix = row.n.match(/-Mega(?:-(.*))?$/)?.[1] || '';
  if (base === 'Charizard') return `Charizardite ${suffix}`.trim();
  if (base === 'Mewtwo') return `Mewtwonite ${suffix}`.trim();
  if (base === 'Raichu') return `Raichunite ${suffix}`.trim();
  return suffix ? `Mega Stone (${suffix})` : `${base}ite`;
}

export function wilsonHalfWidth(winPct: number | null | undefined, n: number | null | undefined): number | null {
  if (winPct == null || n == null || !Number.isFinite(n) || n <= 0) return null;
  const p = Math.min(1, Math.max(0, winPct / 100));
  const z = 1.96;
  const z2 = z * z;
  const denom = 1 + z2 / n;
  return Number((((z * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / denom) * 100).toFixed(2));
}

export function ebPerformanceScore(
  winPct: number | null | undefined,
  n: number | null | undefined,
  priorStrength = 400
): number | null {
  if (winPct == null || n == null || !Number.isFinite(n) || n <= 0) return null;
  const shrunkP = ((winPct / 100) * n + 0.5 * priorStrength) / (n + priorStrength);
  return 100 / (1 + Math.exp(-18 * (shrunkP - 0.5)));
}

export function computeMetaScore(weightedUsage: number, maxUsage: number): number {
  return (100 * Math.log1p(weightedUsage)) / Math.log1p(maxUsage);
}

export interface ScoreBundleInput {
  meta: number | null | undefined;
  performance: number | null | undefined;
  role: number | null | undefined;
  cost: number | null | undefined;
  weights: DraftWeights;
  uncertaintyDiscount?: number;
  efficiencyCostScale?: number;
}

export interface ScoreBundleResult {
  absolute: number | null;
  efficiency: number | null;
  balanced: number | null;
}

export function computeScoreBundle({
  meta,
  performance,
  role,
  cost,
  weights,
  uncertaintyDiscount = 1,
  efficiencyCostScale = 1.2,
}: ScoreBundleInput): ScoreBundleResult {
  let total = 0;
  let acc = 0;
  if (meta != null) {
    const w = weights.meta || 0;
    acc += meta * w;
    total += w;
  }
  if (performance != null) {
    const w = weights.performance || 0;
    acc += performance * w;
    total += w;
  }
  if (role != null) {
    const w = weights.role || 0;
    acc += role * w;
    total += w;
  }
  const rawAbsolute = total > 0 ? acc / total : null;
  const absolute = rawAbsolute != null ? rawAbsolute * uncertaintyDiscount : null;
  const safeAbs = absolute == null ? null : Math.max(0, absolute);
  const efficiency =
    safeAbs != null && cost != null && cost > 0 ? (100 * safeAbs) / (safeAbs + efficiencyCostScale * cost) : null;
  const aw = (weights.absolute ?? 65) / 100;
  const balanced = absolute != null && efficiency != null ? absolute * aw + efficiency * (1 - aw) : null;
  return { absolute, efficiency, balanced };
}

function rankedMetrics(row: CompactRow, activeRegulation: string): LensMetrics {
  const scope = row.wscope || '';
  const reportedRegulation = scope.match(/Regulation\s+(M-[A-Z])\s+observed/i)?.[1];
  const family = /family aggregate/i.test(scope);
  const prior = family || /\bprior\b/i.test(row.mcov || '') || (
    reportedRegulation != null && regulationId(reportedRegulation) !== regulationId(activeRegulation)
  );
  const observedCurrent = reportedRegulation != null &&
    regulationId(reportedRegulation) === regulationId(activeRegulation);
  const unavailable = row.u == null && row.w == null && row.m == null && row.p == null;
  const mixed = observedCurrent && prior && !family;
  const basis = mixed ? 'Current ranked outcomes; historical usage'
    : observedCurrent ? 'Current-format ranked sample' : prior ? 'Historical ranked context' :
    row.ec?.championsLadderRank != null ? 'Ladder rank; sample not disclosed' : 'Ranked evidence';
  return {
    u: row.u,
    w: row.w,
    ws: row.ws,
    ciw: row.ciw,
    tc: 0,
    m: row.m,
    p: row.p,
    label: row.wsrc || 'Ranked ladder',
    evidenceStatus: unavailable ? 'No exact-form sample' : basis,
    evidenceNote: unavailable ? 'No reported usage or outcome for this exact form.'
      : family ? 'Base/Mega family aggregate; not an exact-form result.'
      : observedCurrent && /pikalytics/i.test(row.wsrc || '')
        ? (mixed ? 'Usage is from a prior regulation. ' : '') + 'Pikalytics format is current, but its data-date label conflicts with capture. Use reported record counts, not that date.'
      : mixed ? 'Ranked usage and outcomes summarize different regulations.'
        : prior ? 'Earlier-format estimates are context, not current-format results.'
        : undefined,
  };
}

export function lensMetrics(
  row: CompactRow,
  lens: DraftLens,
  tournamentLenses: TournamentLenses | null | undefined,
  activeRegulation = DEFAULT_ACTIVE_REGULATION,
): LensMetrics {
  const ranked = rankedMetrics(row, activeRegulation);
  if (lens === 'smogon') return ranked;

  const buckets = lens === 'limitless' ? [tournamentLenses?.limitless]
    : lens === 'pokedata' ? [tournamentLenses?.pokedata]
    : [tournamentLenses?.limitless, tournamentLenses?.pokedata];
  const scope = tournamentEvidence(row.id, buckets, activeRegulation);
  const uses = scope.observations.reduce((n, { entry }) => n + (entry.count ?? 0), 0);
  const pooledUsage = scope.denominator > 0 ? (100 * uses) / scope.denominator : null;
  const outcomes = scope.observations.reduce((acc, { entry }) => {
    if (entry.w != null && Number.isFinite(entry.w) && entry.w >= 0 && entry.w <= 100 &&
        entry.ws != null && Number.isSafeInteger(entry.ws) && entry.ws > 0) {
      acc.n += entry.ws;
      acc.weightedPct += entry.w * entry.ws;
    }
    return acc;
  }, { n: 0, weightedPct: 0 });
  const tournamentWin = outcomes.n > 0 ? outcomes.weightedPct / outcomes.n : null;
  const tournament: LensMetrics = {
    u: pooledUsage,
    w: tournamentWin,
    ws: outcomes.n || null,
    // Across registered teams this is a descriptive set rate, not a binomial observation.
    ciw: null,
    tc: scope.observations.reduce((n, { entry }) => n + (entry.tc ?? 0), 0),
    m: pooledUsage == null ? null : computeMetaScore(pooledUsage, 42.2),
    p: ebPerformanceScore(tournamentWin, outcomes.n, lens === 'limitless' ? 200 : 300),
    label: lens === 'limitless' ? 'Limitless Online' : lens === 'pokedata' ? 'Official VGC' : 'Tournament snapshots',
    evidenceStatus: !scope.currentEvents ? 'No verified current-format tournaments'
      : !scope.denominator ? 'No exact-form tournament sample'
      : pooledUsage === 0 ? 'Measured zero usage' : 'Observed tournament usage',
    evidenceNote: scope.denominator
      ? scope.denominator.toLocaleString() + ' registered teams across ' + scope.observations.length + ' verified event(s).'
      : scope.historical ? 'Historical or unverified events are not counted as current-format results.' : undefined,
  };
  if (lens !== 'combined') return tournament;

  // Keep the existing weights; absence is neutral, while a genuinely measured zero remains a score input.
  // Ranked battles and tournament sets are different units, so raw rates/samples are not pooled.
  const blend = (tour: number | null, ladder: number | null) =>
    tour != null && ladder != null ? 0.6 * tour + 0.4 * ladder : tour ?? ladder;
  return {
    u: null,
    w: null,
    ws: null,
    ciw: null,
    tc: tournament.tc,
    m: blend(tournament.m, ranked.m),
    p: blend(tournament.p, ranked.p),
    label: 'Tournament and Ranked',
    evidenceStatus: tournament.evidenceStatus,
    evidenceNote: tournament.evidenceNote,
  };
}

export function sourceMetrics(
  row: CompactRow,
  lens: DraftLens,
  tournamentLenses: TournamentLenses | null | undefined,
  activeRegulation = DEFAULT_ACTIVE_REGULATION,
) {
  return [
    ...(lens !== 'smogon'
      ? [{ source: 'Tournament', ...lensMetrics(row, lens === 'limitless' || lens === 'pokedata' ? lens : 'tournament', tournamentLenses, activeRegulation) }]
      : []),
    ...(lens === 'combined' || lens === 'smogon'
      ? [{ source: 'Ranked', ...lensMetrics(row, 'smogon', tournamentLenses, activeRegulation) }]
      : []),
  ];
}

export function valueEvidence(row: CompactRow | null | undefined): string {
  if (!row || row.c == null || !Number.isFinite(Number(row.c)) || Number(row.c) <= 0) {
    return 'Unranked · no numeric cost';
  }
  if (row.ws == null || !Number.isFinite(Number(row.ws))) return 'Unranked · no win sample';
  if (Number(row.ws) < 1000) return 'Unranked · win sample below 1,000';
  if (!VALUE_CONFIDENCE.has(row.cf)) return `Unranked · confidence ${row.cf || 'unknown'}`;
  return 'Ranked';
}

export function valueStatus(row: CompactRow, computedMap: Map<string, ComputedMetrics>): string {
  const rank = computedMap.get(row.id)?.valueRank ?? null;
  const status = valueEvidence(row);
  return rank ? `Verified #${rank} · ${row.cf} · n=${Number(row.ws).toLocaleString()}`
    : status === 'Ranked' ? 'No verified exact-form rank' : status;
}

export function computeAllScores(
  rows: CompactRow[],
  weights: DraftWeights,
  lens: DraftLens,
  tournamentLenses: TournamentLenses | null | undefined,
  activeRegulation = DEFAULT_ACTIVE_REGULATION,
  publicEvidence = false,
  readMetrics?: (row: CompactRow) => LensMetrics,
): Map<string, ComputedMetrics> {
  const computed = new Map<string, ComputedMetrics>();
  const priced = publicEvidence ? rows.filter(r=>legal(r)&&r.c!=null&&Number.isFinite(r.c)&&r.c>0)
    .map(r=>r.c!).sort((a,b)=>a-b) : [];
  const mid=(priced.length-1)/2;
  const medianCost=priced.length ? (priced[Math.floor(mid)]+priced[Math.ceil(mid)])/2 : null;
  for (const row of rows) {
    const lm = readMetrics?.(row) ?? lensMetrics(row, lens, tournamentLenses, activeRegulation);
    const hasTournamentEvidence = lens !== 'smogon' &&
      (lm.evidenceStatus === 'Measured zero usage' || lm.evidenceStatus === 'Observed tournament usage');
    const hasLensSignal = lm.m != null || lm.p != null;
    if ((!publicEvidence && !scored(row) && !hasTournamentEvidence) || !hasLensSignal) {
      computed.set(row.id, {
        absolute: null,
        efficiency: null,
        balanced: null,
        baseBalanced: null,
        value: null,
        surplus: null,
        tierAvg: null,
        valueRank: null,
      });
      continue;
    }
    const { absolute, efficiency, balanced } = computeScoreBundle({
      meta: lm.m,
      performance: lm.p,
      role: publicEvidence ? null : row.r,
      cost: row.c,
      weights,
      ...(medianCost ? {efficiencyCostScale:50/medianCost} : {}),
    });
    const { balanced: rankedBalanced } = computeScoreBundle({
      meta: row.m,
      performance: row.p,
      role: row.r,
      cost: row.c,
      weights,
    });
    const value = row.c != null && row.c > 0 && absolute != null ? absolute / row.c : null;
    computed.set(row.id, {
      absolute,
      efficiency,
      balanced,
      baseBalanced: scored(row) ? rankedBalanced : null,
      value,
      surplus: null,
      tierAvg: null,
      valueRank: null,
    });
  }

  const byCost = new Map<number, number[]>();
  for (const row of rows) {
    if (!legal(row) || row.c == null || row.c <= 0) continue;
    const abs = computed.get(row.id)?.absolute;
    if (abs == null) continue;
    let bucket = byCost.get(row.c);
    if (!bucket) {
      bucket = [];
      byCost.set(row.c, bucket);
    }
    bucket.push(abs);
  }

  for (const row of rows) {
    const entry = computed.get(row.id);
    if (!entry || entry.absolute == null || row.c == null || row.c <= 0) continue;
    const bucket = [...(byCost.get(row.c - 1) || []), ...(byCost.get(row.c) || []), ...(byCost.get(row.c + 1) || [])];
    if (!bucket.length) continue;
    const tierAvg = bucket.reduce((s, v) => s + v, 0) / bucket.length;
    entry.tierAvg = tierAvg;
    entry.surplus = entry.absolute - tierAvg;
  }

  const ranked = (publicEvidence ? [] : rows)
    .filter((row) => valueEvidence(row) === 'Ranked' && computed.get(row.id)?.value != null)
    .sort(
      (a, b) =>
        (computed.get(b.id)?.value ?? -Infinity) - (computed.get(a.id)?.value ?? -Infinity) || a.n.localeCompare(b.n)
    );
  ranked.forEach((row, index) => {
    const entry = computed.get(row.id);
    if (entry) entry.valueRank = index + 1;
  });

  return computed;
}

export function vorFor(
  row: CompactRow | null | undefined,
  poolRows: CompactRow[],
  computedMap: Map<string, ComputedMetrics>
): VorResult {
  if (!row || row.cf === 'Unknown' || row.c == null) return null;
  const myVal = computedMap.get(row.id)?.balanced ?? null;
  if (myVal == null) return null;
  const peers = poolRows.filter(
    (r) => r.id !== row.id && r.cf !== 'Unknown' && legal(r) && r.c != null && Math.abs(r.c - row.c!) <= 1
  );
  if (!peers.length) return null;
  const bestPeer = Math.max(...peers.map((r) => computedMap.get(r.id)?.balanced ?? -Infinity));
  return Number.isFinite(bestPeer) ? Number((myVal - bestPeer).toFixed(1)) : null;
}

export function roleVorFor(
  row: CompactRow | null | undefined,
  poolRows: CompactRow[],
  takenIds: Set<string>,
  computedMap: Map<string, ComputedMetrics>
): RoleVorResult | null {
  if (!row || row.cf === 'Unknown') return null;
  const myVal = computedMap.get(row.id)?.balanced ?? null;
  if (myVal == null) return null;
  const profile = roleProfileOf(row);
  const primaries = profile.filter((r) => r.tier === 'primary');
  const targets = primaries.length ? primaries : profile.slice(0, 2);
  if (!targets.length) return null;
  const avail = poolRows.filter((r) => r.id !== row.id && !takenIds.has(r.id) && r.cf !== 'Unknown' && legal(r));
  const roles: RoleVorItem[] = targets.map((t) => {
    const peers = avail.filter((r) => primaryRolesOf(r).includes(t.role));
    const bestPeer = peers.length ? Math.max(...peers.map((r) => computedMap.get(r.id)?.balanced ?? -Infinity)) : null;
    const vor = bestPeer != null && Number.isFinite(bestPeer) ? Number((myVal - bestPeer).toFixed(1)) : null;
    return { role: t.role, pct: t.pct, tier: t.tier, vor, poolLeft: peers.length };
  });
  const ranked = roles.filter((r) => r.vor != null).sort((a, b) => (b.vor ?? -Infinity) - (a.vor ?? -Infinity));
  return {
    bestRole: ranked[0]?.role || targets[0].role,
    bestVor: ranked[0]?.vor ?? null,
    roles,
  };
}

export function reachDelta(
  row: CompactRow | null | undefined,
  poolRows: CompactRow[],
  coachesCount: number,
  computedMap: Map<string, ComputedMetrics>
): number | null {
  if (!row || row.cf === 'Unknown' || row.c == null) return null;
  const myVal = computedMap.get(row.id)?.balanced ?? null;
  if (myVal == null) return null;
  const better = poolRows.filter(
    (r) => legal(r) && r.cf !== 'Unknown' && (computedMap.get(r.id)?.balanced ?? -1) > myVal
  ).length;
  const waitSpan = Math.max(1, coachesCount - 1);
  return Math.max(0, Math.min(better, waitSpan));
}

export function evaluateChain(
  role: string,
  roleChains: Record<string, string[]> | null | undefined,
  dataById: Map<string, CompactRow>,
  takenSet: Set<string>,
  budgetLeft: number
): ChainEvaluationItem[] {
  const list = roleChains?.[role] || [];
  const primaryCost = dataById.get(list[0])?.c ?? 0;
  return list.map((id, idx) => {
    const r = dataById.get(id);
    const cost = r?.c ?? null;
    const taken = takenSet.has(id);
    const delta = cost != null && list[0] ? cost - primaryCost : null;
    const overBudget = cost != null && cost > budgetLeft;
    return {
      id,
      name: r?.n || id,
      cost,
      delta,
      taken,
      overBudget,
      slot: idx === 0 ? 'Primary' : idx === 1 ? 'Backup 1' : idx === 2 ? 'Backup 2' : `Fallback ${idx - 2}`,
    };
  });
}

export function findCores(
  poolRows: CompactRow[],
  computedMap: Map<string, ComputedMetrics>,
  pointCap = POINT_CAP_DEFAULT,
  limit = 6
): CoreSuggestion[] {
  const legalMap = new Map(
    poolRows.filter((r) => legal(r) && r.c != null && r.cf !== 'Unknown').map((r) => [r.n.toLowerCase(), r])
  );
  const cores: CoreSuggestion[] = [];
  const seen = new Set<string>();
  for (const r of legalMap.values()) {
    for (const tm of (r.tm8 || []).slice(0, 3)) {
      const partner = legalMap.get(String(tm.name || '').toLowerCase());
      if (!partner || partner.id === r.id || partner.s === r.s) continue;
      const thirdTm = (partner.tm8 || [])
        .map((x) => legalMap.get(String(x.name || '').toLowerCase()))
        .find((x) => x && x.id !== r.id && x.id !== partner.id && x.s !== r.s && x.s !== partner.s);
      const trio = thirdTm ? [r, partner, thirdTm] : [r, partner];
      const key = trio
        .map((x) => x.id)
        .sort()
        .join('+');
      if (seen.has(key)) continue;
      seen.add(key);
      const totalCost = trio.reduce((s, x) => s + (x.c || 0), 0);
      if (totalCost > pointCap) continue;
      const covered = [...new Set(trio.flatMap((x) => rolesOf(x)))];
      const gaps = CORE_GAP_ROLES.filter((g) => !covered.includes(g));
      const topCounter = r.cnt?.[0]?.name || partner.cnt?.[0]?.name || '—';
      const combinedScore = trio.reduce((s, x) => s + (computedMap.get(x.id)?.balanced ?? 0), 0) / trio.length;
      cores.push({
        members: trio,
        a: r,
        b: partner,
        pct: tm.pct,
        totalCost,
        covered,
        gaps,
        topCounter,
        combinedScore,
      });
    }
  }
  return cores.sort((a, b) => b.pct - a.pct || b.combinedScore - a.combinedScore).slice(0, limit);
}
