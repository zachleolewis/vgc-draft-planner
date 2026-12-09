import type { CompactRow, FormOwnership, RuntimeConfig } from '../../shared/types.ts';

import { isMegaOwnership, ownershipFields, rosterClaim } from './draftOwnership.ts';

type CatalogForm = Pick<CompactRow, 'id' | 'n' | 's' | 'sd' | 'l' | 'c'> & Partial<Pick<CompactRow, 'sds' | 'md'>>;

export interface LeagueEntry {
  formId: string;
  status: 'priced' | 'banned' | 'unpriced';
  points: number | null;
}
export interface LeaguePack extends FormOwnership {
  schemaVersion: 1;
  name: string;
  regulation: string;
  coachCount: number;
  pointCap: number;
  pickCount: number;
  /** Minimum roster size from league rules; live draft tracking uses the maximum. */
  minPickCount?: number;
  draftNotes?: string;
  freeAgentLimit: number;
  tradeLimitPerPartner: number;
  entries: LeagueEntry[];
}
export const LEAGUE_FILE_LIMIT = 1024 * 1024;
type Rules = Omit<LeaguePack, 'schemaVersion' | 'entries'>;
const integer = (v: unknown, min: number, max: number) =>
  typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
const text = (v: unknown, max: number): v is string =>
  typeof v === 'string' && v.trim().length > 0 && v.trim().length <= max && !/[\r\n\t]/.test(v);
const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

export function validateLeaguePack(value: unknown): LeaguePack {
  if (!isObject(value) || value.schemaVersion !== 1) throw new Error('Not a supported league file (version 1).');
  const { name, regulation, coachCount, pointCap, pickCount, freeAgentLimit, tradeLimitPerPartner, entries } = value;
  if (!text(name, 80) || !text(regulation, 40)) throw new Error('Enter a league name and format.');
  const specs = [[coachCount, 2, 999, 'Coach count'], [pointCap, 1, 100000, 'Budget'],
    [pickCount, 1, 99, 'Roster size'], [freeAgentLimit, 0, 999, 'Free-agent limit'], [tradeLimitPerPartner, 0, 999, 'Trade limit']] as const;
  for (const [v, lo, hi, label] of specs) {
    if (!integer(v, lo, hi)) throw new Error(label + ' must be a whole number from ' + lo + ' to ' + hi + '.');
  }
  for (const field of ownershipFields) if (value[field] !== undefined && !isMegaOwnership(value[field])) {
    throw new Error('Invalid Mega or alternate-form ownership rule: ' + field + '.');
  }
  if (value.minPickCount !== undefined && !integer(value.minPickCount, 1, pickCount as number)) {
    throw new Error('Minimum roster size must be between 1 and the roster limit.');
  }
  if (value.draftNotes !== undefined && !text(value.draftNotes, 600)) {
    throw new Error('Draft notes must be a single line of up to 600 characters.');
  }
  if (!Array.isArray(entries) || entries.length > 4000) throw new Error('Provide up to 4,000 form entries.');
  const seen = new Set<string>();
  const clean = entries.map((row, index): LeagueEntry => {
    if (!isObject(row) || !text(row.formId, 120) || seen.has(row.formId))
      throw new Error('Missing or duplicate form ID on entry ' + (index + 1) + '.');
    seen.add(row.formId);
    const { formId, status, points } = row;
    if (status === 'priced' && integer(points, 1, 100000)) return { formId, status, points: points as number };
    if ((status === 'banned' || status === 'unpriced') && points === null) return { formId, status, points: null };
    throw new Error('Invalid status or price for ' + formId + '.');
  });
  return { schemaVersion: 1, name: name.trim(), regulation: regulation.trim(), coachCount: coachCount as number,
    pointCap: pointCap as number, pickCount: pickCount as number, freeAgentLimit: freeAgentLimit as number,
    tradeLimitPerPartner: tradeLimitPerPartner as number,
    ...Object.fromEntries(ownershipFields.map(field => [field, value[field] ?? 'species'])),
    ...(typeof value.minPickCount === 'number' ? { minPickCount: value.minPickCount } : {}),
    ...(typeof value.draftNotes === 'string' ? { draftNotes: value.draftNotes.trim() } : {}), entries: clean };
}

export function fallbackCoachCount(regulation = 'M-D'): number {
  if (regulation === 'M-D' || !regulation) return 16;
  return regulation === 'Practice' ? 2 : 8;
}

export function leagueFromCatalog(rows: readonly CatalogForm[], cfg: RuntimeConfig | null): LeaguePack {
  const rules = cfg?.leagueRules;
  const regulation = rules?.regulation || 'M-D';
  return validateLeaguePack({
    schemaVersion: 1,
    name: regulation === 'M-D' ? 'CTCL Regulation M-D' : regulation + ' League',
    megaOwnership: rules?.megaOwnership ?? 'split',
    genderOwnership: rules?.genderOwnership ?? 'split',
    regionalOwnership: rules?.regionalOwnership ?? 'species',
    otherFormOwnership: rules?.otherFormOwnership ?? 'species',
    regulation, coachCount: rules?.coachCount ?? fallbackCoachCount(regulation),
    pointCap: rules?.pointCap ?? 115, pickCount: rules?.pickCount ?? 10,
    freeAgentLimit: rules?.freeAgentLimit ?? 5, tradeLimitPerPartner: rules?.tradeLimitPerPartner ?? 2,
    entries: rows.map(({ id, l, md, c }) => l === 1 && integer(c, 1, 100000) ?
      { formId: id, status: 'priced', points: c } :
      { formId: id, status: l === 1 || md === 1 ? 'unpriced' : 'banned', points: null }),
  });
}

export function applyLeagueRows<T extends CatalogForm>(rows: readonly T[], pack: LeaguePack): (T & { leagueStatus: LeagueEntry["status"] })[] {
  const byId = new Map(pack.entries.map((e) => [e.formId, e]));
  return rows.map((r) => {
    const entry = byId.get(r.id);
    const leagueStatus = r.l !== 1 && r.md !== 1 ? 'banned' : entry?.status ?? 'unpriced';
    return { ...r, c: leagueStatus === 'priced' ? entry?.points ?? null : null, l: leagueStatus === 'banned' ? 0 : 1,
      ...(leagueStatus === 'banned' ? { md: 0 } : {}), leagueStatus };
  });
}

export function reviewLeague(pack: LeaguePack, base: readonly CatalogForm[]) {
  const ids = new Map(base.map((row) => [row.id, row]));
  const issues: string[] = [];
  for (const e of pack.entries) {
    const row = ids.get(e.formId);
    if (!row) issues.push('Not in this catalog: ' + e.formId);
    else if (e.status === 'priced' && row.l !== 1 && row.md !== 1) issues.push('Not eligible in this catalog: ' + row.n);
  }
  const rows = applyLeagueRows(base, pack);
  const priced = rows.filter((r) => r.leagueStatus === 'priced' && r.c !== null);
  const minima = new Map<string, number>();
  for (const row of priced) {
    const species = rosterClaim(row.id, row.s || row.id, pack);
    minima.set(species, Math.min(minima.get(species) ?? Infinity, row.c!));
  }
  const ordered = [...minima.values()].sort((a,b) => a-b);
  const minimum = pack.minPickCount ?? pack.pickCount;
  const cheapest = ordered.length < minimum ? null : ordered.slice(0, minimum).reduce((a,b) => a+b, 0);
  return { issues, priced: priced.length, unpriced: rows.filter((r) => r.leagueStatus === 'unpriced').length,
    banned: rows.filter((r) => r.leagueStatus === 'banned').length, cheapest };
}

function csvRows(value: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, ended = false;
  const input = value.replace(/^\uFEFF/, '');
  for (let i = 0; i <= input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i+1] === '"') { field += '"'; i++; }
      else if (ch === '"') { quoted = false; ended = true; }
      else if (ch === undefined) throw new Error('Unclosed quote in CSV.');
      else field += ch;
    } else if (ch === ',' || ch === '\n' || ch === '\r' || ch === undefined) {
      row.push(field.trim()); field = ''; ended = false;
      if (ch !== ',') {
        if (row.some(Boolean)) rows.push(row);
        row = [];
        if (ch === '\r' && input[i+1] === '\n') i++;
      }
    } else if (ch === '"' && field === '' && !ended) quoted = true;
    else if (ended || ch === '"') throw new Error('Unexpected text around a quoted CSV field.');
    else field += ch;
  }
  return rows;
}

function normalized(s: string) {
  return s.normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');
}
export function leagueFromCsv(csv: string, rules: Rules, catalog: readonly CatalogForm[]): LeaguePack {
  const [head, ...rows] = csvRows(csv);
  if (!head || !rows.length) throw new Error('The CSV has no form rows.');
  const cols = head.map(normalized);
  const name = cols.findIndex((v) => ['formid','pokemon','pokemonform','form','name'].includes(v));
  const cost = cols.findIndex((v) => ['points','cost','price','pts','tier','pointcost'].includes(v));
  const status = cols.indexOf('status');
  if (name < 0 || (cost < 0 && status < 0)) throw new Error('Use Pokémon and Points columns (optional: Status).');
  const aliases = new Map<string, Set<string>>();
  const exactIds = new Set(catalog.map((r) => r.id));
  for (const r of catalog) {
    for (const token of [r.id, r.n, r.sd, ...(r.sds || [])]) {
      const label = normalized(token || '');
      if (!label) continue;
      if (!aliases.has(label)) aliases.set(label, new Set());
      aliases.get(label)!.add(r.id);
    }
  }
  const entries: LeagueEntry[] = [];
  const messages: string[] = [];
  for (const [i, cells] of rows.entries()) {
    const key = cells[name] ?? '';
    const candidates = aliases.get(normalized(key));
    // Exact stable IDs win; normalized display names must resolve uniquely.
    const id = exactIds.has(key) ? key : candidates?.size === 1 ? [...candidates][0] : undefined;
    if (!id) { messages.push('Row ' + (i+2) + ': ' + (candidates?.size ? 'ambiguous form ' : 'unknown form ') + (key || '(blank)')); continue; }
    const raw = cells[cost] || '';
    const state = (cells[status] || '').toLowerCase();
    if (state && !['banned', 'unpriced', 'priced'].includes(state)) {
      messages.push('Row ' + (i+2) + ': status must be priced, banned or unpriced.'); continue;
    }
    if (state === 'banned' || (!state && /^banned$/i.test(raw))) entries.push({ formId: id, status: 'banned', points: null });
    else if (state === 'unpriced' || (!state && (!raw || /^unpriced$/i.test(raw)))) entries.push({ formId: id, status: 'unpriced', points: null });
    else if (/^\d+$/.test(raw)) entries.push({ formId: id, status: 'priced', points: Number(raw) });
    else messages.push('Row ' + (i+2) + ': use a whole-number price or mark it banned/unpriced.');
  }
  if (messages.length) throw new Error(messages.slice(0, 8).join(' • ') + (messages.length > 8 ? ' • More rows need review.' : ''));
  return validateLeaguePack({ ...rules, schemaVersion: 1, entries });
}

export function leagueConfig(base: RuntimeConfig | null, pack: LeaguePack | null): RuntimeConfig | null {
  if (!pack) return base;
  const { regulation, coachCount, pointCap, pickCount, freeAgentLimit, tradeLimitPerPartner } = pack;
  const ownership = Object.fromEntries(ownershipFields.map(field => [field, pack[field] ?? 'species']));
  return { ...base, leagueRules: { ...base?.leagueRules, regulation, ...ownership, coachCount, pointCap, pickCount, freeAgentLimit, tradeLimitPerPartner } };
}
