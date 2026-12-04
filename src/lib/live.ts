import { storageKey } from './profile.ts';
import type { CompactRow } from '../../shared/types.ts';

export const LIVE_CACHE_KEY = storageKey('ctcl-md-live-battle-cache-v1');
export const LIVE_CACHE_TTL = 30 * 60 * 1000;
export const LIVE_CACHE_LIMIT = 12;
export const LIVE_API_BASE = 'https://championsbattledata.com/api/battle';

export type LiveFormat = 'Doubles' | 'Singles';

export interface LiveRowRaw {
  category?: string;
  rank?: number | string;
  name?: string;
  percentage?: string;
  percentage_value?: number | string | null;
  stat_up?: string;
  stat_down?: string;
  hp_points?: number;
  attack_points?: number;
  defense_points?: number;
  sp_atk_points?: number;
  sp_defense_points?: number;
  speed_points?: number;
  [k: string]: unknown;
}

export interface LiveGroupEntry {
  rank: number | string | undefined;
  name: string;
  detail: string;
}

export interface LiveGroup {
  category: string;
  label: string;
  entries: LiveGroupEntry[];
}

export interface NormalizedLivePayload {
  pokemon: string;
  showdownId: string;
  format: string;
  season: string;
  date: string;
  source: string;
  groups: LiveGroup[];
}

export interface LiveCacheEntry {
  fetchedAt: string;
  data: NormalizedLivePayload;
}

export interface LiveAvailability {
  ok: boolean;
  state: 'ok' | 'no-showdown-id' | 'not-in-source';
  message: string;
}

const CATEGORY_LABELS: Record<string, string> = {
  move: 'Common moves',
  held_item: 'Common items',
  ability: 'Abilities',
  teammate: 'Teammates',
  stat_alignment: 'Natures',
  stat_points: 'EV spreads',
};

const CATEGORY_ORDER = ['move', 'held_item', 'ability', 'teammate', 'stat_alignment', 'stat_points'];

/** Sanitize external reference URLs to allow only http/https schemes. */
export function safeWebUrl(value: unknown): string {
  const text = String(value || '').trim();
  return /^https?:\/\//i.test(text) ? text : '';
}

/** Read the localStorage live battle data cache map. */
export function liveCacheRead(): Record<string, LiveCacheEntry> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const value = JSON.parse(localStorage.getItem(LIVE_CACHE_KEY) || '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, LiveCacheEntry>) : {};
  } catch {
    return {};
  }
}

/** Retrieve a non-expired cached live battle entry by key. */
export function liveCacheGet(key: string): LiveCacheEntry | null {
  const entry = liveCacheRead()[key];
  const fetched = Date.parse(entry?.fetchedAt || '');
  return entry && Number.isFinite(fetched) && Date.now() - fetched <= LIVE_CACHE_TTL ? entry : null;
}

/** Persist a live battle cache entry, pruning expired and oldest entries beyond limit. */
export function liveCacheSet(key: string, entry: LiveCacheEntry): void {
  if (typeof localStorage === 'undefined') return;
  const cache = liveCacheRead();
  cache[key] = entry;
  const fresh = Object.entries(cache)
    .filter(([, value]) => {
      const fetched = Date.parse(value?.fetchedAt || '');
      return Number.isFinite(fetched) && Date.now() - fetched <= LIVE_CACHE_TTL;
    })
    .sort((a, b) => Date.parse(b[1].fetchedAt) - Date.parse(a[1].fetchedAt))
    .slice(0, LIVE_CACHE_LIMIT);
  try {
    localStorage.setItem(LIVE_CACHE_KEY, JSON.stringify(Object.fromEntries(fresh)));
  } catch {
    // Ignore storage quota errors
  }
}

/** Map raw ChampionsBattleData category names to human-readable labels. */
export function liveCategoryLabel(category: string): string {
  return CATEGORY_LABELS[category] || String(category || 'Other').replace(/_/g, ' ');
}

/** Format a raw live battle row's display name. */
export function liveEntryName(row: LiveRowRaw): string {
  if (row.category === 'stat_points') {
    return `HP ${row.hp_points ?? 0} / Atk ${row.attack_points ?? 0} / Def ${row.defense_points ?? 0} / SpA ${row.sp_atk_points ?? 0} / SpD ${row.sp_defense_points ?? 0} / Spe ${row.speed_points ?? 0}`;
  }
  const name = String(row.name || '—');
  return row.category === 'stat_alignment' && (row.stat_up || row.stat_down)
    ? `${name} (${row.stat_up ? `+${row.stat_up}` : ''}${row.stat_up && row.stat_down ? ' / ' : ''}${row.stat_down ? `-${row.stat_down}` : ''})`
    : name;
}

/** Format a raw live battle row's rank and percentage detail string. */
export function liveEntryDetail(row: LiveRowRaw): string {
  const rank = Number.isFinite(Number(row.rank)) ? `#${Number(row.rank)}` : '';
  const raw = row.percentage_value;
  const percentage =
    row.percentage ||
    (raw !== null && raw !== '' && raw !== undefined && Number.isFinite(Number(raw)) ? `${Number(raw)}%` : '');
  return [rank, percentage].filter(Boolean).join(' · ');
}

/** Normalize a raw ChampionsBattleData response payload into sorted category groups. */
export function normalizeLivePayload(payload: unknown): NormalizedLivePayload {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Unexpected response from the source.');
  }
  const obj = payload as Record<string, unknown>;
  if (!Array.isArray(obj.rows)) {
    throw new Error('Unexpected response from the source.');
  }

  const groups = new Map<string, LiveGroupEntry[]>();
  for (const item of obj.rows) {
    if (!item || typeof item !== 'object') continue;
    const row = item as LiveRowRaw;
    const category = String(row.category || 'other');
    let list = groups.get(category);
    if (!list) {
      list = [];
      groups.set(category, list);
    }
    list.push({
      rank: row.rank,
      name: liveEntryName(row),
      detail: liveEntryDetail(row),
    });
  }

  const sorted: LiveGroup[] = [...groups.entries()]
    .sort((a, b) => {
      const ai = CATEGORY_ORDER.indexOf(a[0]);
      const bi = CATEGORY_ORDER.indexOf(b[0]);
      return (ai < 0 ? CATEGORY_ORDER.length : ai) - (bi < 0 ? CATEGORY_ORDER.length : bi) || a[0].localeCompare(b[0]);
    })
    .map(([category, entries]) => ({
      category,
      label: liveCategoryLabel(category),
      entries: entries.sort((a, b) => (Number(a.rank) || 999) - (Number(b.rank) || 999)).slice(0, 10),
    }));

  return {
    pokemon: String(obj.pokemon || ''),
    showdownId: String(obj.showdownId || ''),
    format: String(obj.format || ''),
    season: String(obj.season || ''),
    date: obj.date ? String(obj.date) : '',
    source: String(obj.source || ''),
    groups: sorted,
  };
}

/** Determine whether live ChampionsBattleData lookup is available for a given Pokémon row. */
export function liveAvailabilityReason(row: Pick<CompactRow, 'sd' | 'la' | 'n'> | null | undefined): LiveAvailability {
  if (!row || !row.sd) {
    return {
      ok: false,
      state: 'no-showdown-id',
      message: 'Online lookup needs a Showdown ID.',
    };
  }
  if (row.la === 0 || /-Mega(?:-|$)|^Mega /.test(row.n || '')) {
    return {
      ok: false,
      state: 'not-in-source',
      message: 'ChampionsBattleData doesn’t publish Mega-form data.',
    };
  }
  return { ok: true, state: 'ok', message: 'Not requested.' };
}

/** Fetch live ChampionsBattleData rows for a Pokémon and format, using 30-minute local cache. */
export async function fetchLiveBattleData(
  row: CompactRow,
  format: LiveFormat,
  opts?: { useProxy?: boolean; signal?: AbortSignal }
): Promise<{ entry: LiveCacheEntry; fromCache: boolean }> {
  const avail = liveAvailabilityReason(row);
  if (!avail.ok) {
    throw new Error(avail.message);
  }

  const key = `${row.sd}:${format}`;
  const cached = liveCacheGet(key);
  if (cached) {
    return { entry: cached, fromCache: true };
  }

  const useProxy = opts?.useProxy ?? (typeof window !== 'undefined' && !window.offlineBundle);
  const url = useProxy
    ? `/api/live/${encodeURIComponent(format)}/${encodeURIComponent(row.sd)}`
    : `${LIVE_API_BASE}/${encodeURIComponent(format)}/${encodeURIComponent(row.sd)}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 10000);
  const onExternalAbort = () => controller.abort();
  opts?.signal?.addEventListener('abort', onExternalAbort, { once: true });

  try {
    const response = await fetch(url, {
      method: 'GET',
      mode: 'cors',
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal,
    });

    let body: Record<string, unknown> | null = null;
    if (typeof response.json === 'function' && response.ok) {
      body = (await response.json()) as Record<string, unknown>;
    } else if (typeof response.text === 'function') {
      const rawText = await response.text();
      try {
        body = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        body = null;
      }
    }

    if (!response.ok) {
      const typed =
        body?.state ||
        (response.status === 404 ? 'not-in-source' : response.status === 429 ? 'rate-limited' : 'network');
      const msg =
        typed === 'not-in-source'
          ? `${row.n} is not in ChampionsBattleData (${String(body?.error || '404')}).`
          : typed === 'rate-limited'
            ? 'Source rate limit. Wait, then retry.'
            : `HTTP ${response.status}${body?.error ? `: ${String(body.error)}` : ''}`;
      throw new Error(msg);
    }

    const data = normalizeLivePayload(body);
    const entry: LiveCacheEntry = { fetchedAt: new Date().toISOString(), data };
    liveCacheSet(key, entry);
    return { entry, fromCache: false };
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw new Error('Source timed out. Try again later.', {
        cause: error,
      });
    }
    throw error;
  } finally {
    clearTimeout(timeout);
    opts?.signal?.removeEventListener('abort', onExternalAbort);
  }
}
