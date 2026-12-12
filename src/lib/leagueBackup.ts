import type { BackupPayload, DraftState, RuntimeConfig } from '../../shared/types.ts';
import { validateRecovery } from './draftRecovery.ts';
import { applyLeagueRows, leagueConfig, validateLeaguePack, type LeaguePack } from './leaguePacks.ts';

export const LEAGUE_BACKUP_VERSION = 3;
export const BUILT_IN_LEAGUE_ID = 'built-in';
export const leagueIdPattern = /^[a-z0-9-]{8,64}$/;

type CatalogForms = Parameters<typeof applyLeagueRows>[0];
type NamedPlan = { name: string; state: DraftState };
export type LeagueBackup = Omit<BackupPayload, 'backupVersion'> & {
  backupVersion: typeof LEAGUE_BACKUP_VERSION;
  league: { id: string; pack: LeaguePack };
  namedPlans: NamedPlan[];
};

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

export function isLeagueBackup(raw: unknown): boolean {
  return record(raw) && raw.backupVersion === LEAGUE_BACKUP_VERSION;
}

/** Expand implicit eligibility into an explicit snapshot without losing existing overrides. */
export function snapshotLeaguePack(pack: LeaguePack, rows: CatalogForms): LeaguePack {
  const entries = new Map(pack.entries.map(e => [e.formId, e]));
  for (const row of applyLeagueRows(rows, pack)) {
    if (!entries.has(row.id)) {
      entries.set(row.id, { formId: row.id, status: row.leagueStatus, points: row.c ?? null });
    }
  }
  return validateLeaguePack({ ...pack, entries: [...entries.values()] });
}

export function validateLeagueBackup(raw: unknown, cfg: RuntimeConfig | null) {
  if (!record(raw) || !isLeagueBackup(raw) || !record(raw.league) ||
    typeof raw.league.id !== 'string' || !leagueIdPattern.test(raw.league.id)) {
    throw new Error('This backup has no valid league identity. No changes made.');
  }
  const pack = validateLeaguePack(raw.league.pack);
  if (!pack.entries.length) throw new Error('This backup has no league price table. No changes made.');
  if (typeof raw.exportedAt !== 'string' || !Number.isFinite(Date.parse(raw.exportedAt))) {
    throw new Error('This backup has an invalid export date. No changes made.');
  }
  const backupConfig = leagueConfig(cfg, pack);
  // Recovery snapshots retain their own format; v3 wraps one with the portable league config.
  const imported = validateRecovery({ ...raw, backupVersion: 2 }, backupConfig);
  if (!Array.isArray(raw.namedPlans)) throw new Error('Invalid saved plan list. No changes made.');
  const seen = new Set<string>();
  const namedPlans = raw.namedPlans.map((p): NamedPlan => {
    if (!record(p) || typeof p.name !== 'string' || !p.name.trim() || p.name !== p.name.trim() || seen.has(p.name)) {
      throw new Error('Invalid or duplicate saved plan name. No changes made.');
    }
    seen.add(p.name);
    return { name: p.name, state: validateRecovery(p.state, backupConfig).state };
  });
  return { ...imported, league: { id: raw.league.id, pack }, namedPlans };
}
