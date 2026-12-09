import { storageKey } from './profile.ts';
import type { CompactRow, ComputedMetrics, DraftState, FilterState, SavedView, WikiDex } from '../../shared/types.ts';
import {
  ALL_TYPES,
  CONFIDENCE_TIERS,
  HIGH_CONFIDENCE,
  legal,
  mdPending,
  typesOf,
} from '../../shared/scoring.ts';
import { isRetiredRole } from './roleAliases.ts';
import { roleMatches } from './rolePreview.ts';
import { defaultFilters, normalizeFilters } from './migrate.ts';
import { boardStat, matchesBoardQuery, normalizeBoardSort, parseBoardQuery, type SearchClause } from './boardSearch.ts';

export { ALL_TYPES, CONFIDENCE_TIERS, HIGH_CONFIDENCE };

export const SAVED_VIEWS_KEY = storageKey('ctcl-md-saved-views-v1');

export interface FilterChip {
  key: string;
  label: string;
}

export interface FacetContext {
  planIds?: Set<string>;
  pickedIds?: Set<string>;
  battleSix?: string[];
  unavailable?: (row: CompactRow) => string | null;
  wikiDex?: WikiDex | null;
}

/** Check whether a row passes all active filters except confidence tier / hideUnknown. */
export function matchesNonConfidenceFilters(
  row: CompactRow,
  f: FilterState,
  taken: Set<string>,
  q: string | readonly SearchClause[],
  ctx?: FacetContext
): boolean {
  const avail = f.availability || 'all';
  if (avail === 'free') {
    if (taken.has(row.id) || ctx?.unavailable?.(row) || !legal(row)) return false;
  } else if (avail === 'planned') {
    if (!ctx?.planIds?.has(row.id)) return false;
  } else if (avail === 'taken') {
    if (!ctx?.pickedIds?.has(row.id)) return false;
  } else if (avail === 'battleSix') {
    if (!(ctx?.battleSix || []).includes(row.id)) return false;
  } else if (avail === 'all') {
    if (!legal(row)) {
      if (mdPending(row)) {
        if (f.hideMdPending) return false;
      } else if (!f.showUnavailable) {
        return false;
      }
    }
    if (taken.has(row.id)) return false;
  }

  if (f.maxCost === '5') {
    if (row.c == null || row.c > 5) return false;
  } else if (row.c != null && row.c > Number(f.maxCost)) {
    return false;
  }
  if (Number(f.minCost) > 0 && (row.c == null || row.c < Number(f.minCost))) return false;
  if (f.role && f.role !== 'All' && !roleMatches(row, f.role)) return false;

  if (Array.isArray(f.roles) && f.roles.length) {
    const match =
      f.roleMode === 'AND' ? f.roles.every((r) => roleMatches(row, r)) : f.roles.some((r) => roleMatches(row, r));
    if (!match) return false;
  }

  if (Array.isArray(f.types) && f.types.length) {
    const tList = typesOf(row);
    if (!f.types.some((t) => tList.includes(t))) return false;
  }

  if (Number(f.minSample) > 0) {
    const n = Math.max(Number(row.rc) || 0, Number(row.ws) || 0);
    if (n < Number(f.minSample)) return false;
  }

  const clauses = typeof q === 'string' ? parseBoardQuery(q) : q;
  return !clauses.length || matchesBoardQuery(row, clauses, ctx?.wikiDex);
}

/** Return rows matching all active draft board filters. */
export function availableRows(
  data: CompactRow[],
  state: Pick<DraftState, 'mode' | 'filters' | 'battleSix'>,
  ctx: FacetContext
): CompactRow[] {
  const f = { ...defaultFilters(), ...(state.filters || {}) };
  const taken = (state.mode === 'pre-draft' ? ctx.planIds : ctx.pickedIds) ?? new Set<string>();
  const q = parseBoardQuery(f.query || '');
  const fullCtx: FacetContext = { ...ctx, battleSix: state.battleSix };
  const selectedTiers = Array.isArray(f.confidences) ? f.confidences : [];
  const rankedTiers = selectedTiers.filter((tier) => tier !== 'Unknown');

  return data.filter((row) => {
    if (!matchesNonConfidenceFilters(row, f, taken, q, fullCtx)) return false;
    if (f.hideUnknown && row.cf === 'Unknown') return false;
    // Unknown is the unranked band, so its pill adds those rows to the active tier
    // selection instead of isolating them on the board.
    if (row.cf === 'Unknown') {
      if (selectedTiers.length > 0 && !selectedTiers.includes('Unknown')) return false;
    } else if (rankedTiers.length > 0 && !rankedTiers.includes(row.cf)) return false;
    return true;
  });
}

/** Count rows per confidence tier under all non-confidence filters. */
export function confidenceFacetCounts(
  data: CompactRow[],
  state: Pick<DraftState, 'mode' | 'filters' | 'battleSix'>,
  ctx: FacetContext
): Record<string, number> {
  const f = { ...defaultFilters(), ...(state.filters || {}) };
  const taken = (state.mode === 'pre-draft' ? ctx.planIds : ctx.pickedIds) ?? new Set<string>();
  const q = parseBoardQuery(f.query || '');
  const fullCtx: FacetContext = { ...ctx, battleSix: state.battleSix };
  const counts: Record<string, number> = Object.fromEntries(CONFIDENCE_TIERS.map((t) => [t, 0]));

  for (const row of data) {
    if (!matchesNonConfidenceFilters(row, f, taken, q, fullCtx)) continue;
    const key = CONFIDENCE_TIERS.includes(row.cf) ? row.cf : 'Unknown';
    counts[key] += 1;
  }
  return counts;
}

/** Build removable chip descriptors for currently active filters. */
export function activeFilterChips(filters: FilterState, currentRoles: readonly string[] = []): FilterChip[] {
  const f = filters || defaultFilters();
  const chips: FilterChip[] = [];
  const labelFor = (role: string) => isRetiredRole(role) && !currentRoles.some(name => name.toLowerCase() === role.toLowerCase()) ? role + ' (retired)' : role;
  parseBoardQuery(f.query || '').forEach((clause, index) => {
    const label = clause.kind === 'role' && labelFor(clause.value) !== clause.value ? clause.raw + ' (retired)' : clause.raw;
    chips.push({ key: `query:${index}`, label });
  });
  if (f.maxCost && f.maxCost !== '999') {
    chips.push({ key: 'maxCost', label: f.maxCost === '5' ? 'Cost ≤ 5' : `Cost ≤ ${f.maxCost}` });
  }
  if (Number(f.minCost) > 0) chips.push({ key: 'minCost', label: `Cost ≥ ${f.minCost}` });
  if (f.role && f.role !== 'All') chips.push({ key: 'role', label: `Role: ${labelFor(f.role)}` });
  for (const r of f.roles || []) {
    chips.push({ key: `roles:${r}`, label: `Role(${f.roleMode || 'OR'}): ${labelFor(r)}` });
  }
  for (const t of f.types || []) chips.push({ key: `types:${t}`, label: `Type: ${t}` });
  if (f.hideUnknown) chips.push({ key: 'hideUnknown', label: 'Hide Unknown' });
  for (const c of f.confidences || []) chips.push({ key: `conf:${c}`, label: `Conf: ${c}` });
  if (Number(f.minSample) > 0) {
    chips.push({ key: 'minSample', label: `n ≥ ${Number(f.minSample).toLocaleString()}` });
  }
  if (f.availability && f.availability !== 'all') {
    chips.push({ key: 'availability', label: `Avail: ${f.availability}` });
  }
  if (f.showUnavailable) chips.push({ key: 'showUnavailable', label: 'Show unavailable' });
  if (f.hideMdPending) chips.push({ key: 'hideMdPending', label: 'Hide M-D pending' });
  return chips;
}

/** Return a new FilterState with a single filter chip key cleared. */
export function clearFilterChip(filters: FilterState, key: string): FilterState {
  const next: FilterState = {
    ...filters,
    roles: [...(filters.roles || [])],
    types: [...(filters.types || [])],
    confidences: [...(filters.confidences || [])],
  };
  if (key === 'query') next.query = '';
  else if (/^query:\d+$/.test(key)) {
    const index = Number(key.slice(6));
    next.query = parseBoardQuery(next.query || '').filter((_, i) => i !== index).map(c => c.raw).join(', ');
  }
  else if (key === 'maxCost') next.maxCost = '999';
  else if (key === 'minCost') next.minCost = 0;
  else if (key === 'role') next.role = 'All';
  else if (key.startsWith('roles:')) next.roles = next.roles.filter((r) => r !== key.slice(6));
  else if (key.startsWith('types:')) next.types = next.types.filter((t) => t !== key.slice(6));
  else if (key === 'hideUnknown') next.hideUnknown = false;
  else if (key.startsWith('conf:')) next.confidences = next.confidences.filter((c) => c !== key.slice(5));
  else if (key === 'minSample') next.minSample = 0;
  else if (key === 'availability') next.availability = 'all';
  else if (key === 'showUnavailable') next.showUnavailable = false;
  else if (key === 'hideMdPending') next.hideMdPending = false;
  return next;
}

/** The last typed sort wins until it is removed or replaced with the clickable sort. */
export function effectiveBoardSort(filters: Pick<FilterState, 'query' | 'sort'>): string {
  return parseBoardQuery(filters.query || '').findLast(c => c.kind === 'sort')?.value ?? normalizeBoardSort(filters.sort);
}

/** Sort a list of pool rows according to the active board sort mode. */
export function sortedRows(
  rows: CompactRow[],
  sort: string,
  computedMap: Map<string, ComputedMetrics>,
  wikiDex?: WikiDex | null
): CompactRow[] {
  const [metric, order] = sort.split(':');
  const values = new Map<string, number | null>();
  const metricOf = (row: CompactRow) => {
    if (values.has(row.id)) return values.get(row.id) ?? null;
    const value = metric === 'balanced' ? computedMap.get(row.id)?.balanced : boardStat(row, metric, wikiDex);
    const finite = typeof value === 'number' && Number.isFinite(value) ? value : null;
    values.set(row.id, finite);
    return finite;
  };
  return [...rows].sort((a, b) => {
    const tie = () => a.n.localeCompare(b.n) || a.id.localeCompare(b.id);
    const pendingDelta = (mdPending(a) ? 1 : 0) - (mdPending(b) ? 1 : 0);
    if (pendingDelta) return pendingDelta;
    if (sort === 'name') return tie();
    if (sort === 'name:desc') return -tie();
    if (sort === 'costLow') return (a.c ?? 999) - (b.c ?? 999) || tie();
    if (sort === 'costHigh') return (b.c ?? -1) - (a.c ?? -1) || tie();
    if (sort === 'value') {
      const aRank = computedMap.get(a.id)?.valueRank ?? Infinity;
      const bRank = computedMap.get(b.id)?.valueRank ?? Infinity;
      if (aRank !== bRank) return aRank - bRank;
      return (computedMap.get(b.id)?.value ?? -1) - (computedMap.get(a.id)?.value ?? -1) || tie();
    }
    if (order === 'asc' || order === 'desc') {
      const av = metricOf(a);
      const bv = metricOf(b);
      if (av === null) return bv === null ? tie() : 1;
      if (bv === null) return -1;
      return (order === 'asc' ? av - bv : bv - av) || tie();
    }
    return (computedMap.get(b.id)?.balanced ?? -1) - (computedMap.get(a.id)?.balanced ?? -1) || tie();
  });
}

/** Load saved filter views from localStorage. */
export function loadSavedViews(): SavedView[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_VIEWS_KEY) || '[]');
    return Array.isArray(raw)
      ? raw.filter(view => view && typeof view.name === 'string').map(view => ({ name: view.name, filters: normalizeFilters(view.filters) }))
      : [];
  } catch {
    return [];
  }
}

/** Persist the saved views list without changing the legacy storage key. */
export function persistSavedViews(views: readonly SavedView[]): boolean {
  try {
    if (typeof localStorage === 'undefined') return false;
    localStorage.setItem(SAVED_VIEWS_KEY, JSON.stringify(views));
    return true;
  } catch {
    return false;
  }
}
