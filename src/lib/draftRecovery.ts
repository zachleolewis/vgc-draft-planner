import { leagueScopedKey } from './leagueStorage.ts';
import { fallbackCoachCount } from './leaguePacks.ts';
import { storageKey } from './profile.ts';
import type { BackupPayload, DraftState, RuntimeConfig } from '../../shared/types.ts';
import { CURRENT_STATE_VERSION, importFullBackup } from './migrate.ts';

const KEY = storageKey('ctcl-draft-recovery-v1');
export interface Checkpoint {
  label: string;
  backup: BackupPayload;
}
export interface Replacement {
  title: string;
  action: string;
  before: string;
  after: string;
  detail: string;
  additive?: boolean;
}
export function describeDraft(s: DraftState): string {
  const quantity = (n: number, singular: string, plural = singular + 's') => n + ' ' + (n === 1 ? singular : plural);
  return [
    s.mode === 'pre-draft' ? 'Pre-draft' : s.completedAt ? 'Completed draft' : 'Live draft',
    quantity(s.picks.length, 'recorded pick'),
    ...(s.passedTurns.length ? [quantity(s.passedTurns.length, 'pass', 'passes')] : []),
    ...(s.schedule?.length ? [quantity(s.schedule.length, 'scheduled match', 'scheduled matches')] : []),
    quantity(s.planRoster.length, 'planned Pokémon', 'planned Pokémon'),
    quantity(s.draftFlow?.branches.length ?? 0, 'flow branch', 'flow branches'),
    quantity(Object.values(s.roleChains).filter((r) => r.length).length, 'populated role list'),
  ].join(' · ');
}
export function validateRecovery(raw: unknown, cfg: RuntimeConfig | null | undefined) {
  const outer = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const s = 'backupVersion' in outer ? outer.state : outer;
  if (!s || typeof s !== 'object' || Array.isArray(s)) throw new Error('Not a draft snapshot.');
  const state = s as Record<string, unknown>;
  if (![state.coaches, state.picks, state.planRoster].some(Array.isArray))
    throw new Error('No draft data. Choose a planner backup, not a catalog.');
  if (state.mode != null && !['pre-draft', 'live'].includes(String(state.mode)))
    throw new Error('Unrecognized draft mode.');
  if (
    state.version != null &&
    (!Number.isInteger(state.version) || Number(state.version) > CURRENT_STATE_VERSION || Number(state.version) < 1)
  )
    throw new Error('Unsupported draft state version.');
  for (const k of ['coaches', 'picks', 'planRoster', 'transactions', 'passedTurns', 'schedule']) {
    if (state[k] != null && !Array.isArray(state[k])) throw new Error('Invalid ' + k + ' list.');
  }
  const value = importFullBackup(raw, cfg);
  if (Array.isArray(state.picks) && state.picks.length !== value.state.picks.length)
    throw new Error('Unreadable pick records. No changes made.');
  if (Array.isArray(state.passedTurns) && (state.passedTurns.length !== value.state.passedTurns.length ||
    state.passedTurns.some((turn, index) => turn !== value.state.passedTurns[index])))
    throw new Error('Unreadable passed turns. No changes made.');
  if (Array.isArray(state.coaches) && state.coaches.length !== value.state.coaches.length)
    throw new Error('Unreadable coach records. No changes made.');
  if (Array.isArray(state.schedule) && state.schedule.length !== value.state.schedule.length)
    throw new Error('Unreadable scheduled matches. No changes made.');
  return value;
}
export function writeCheckpoint(label: string, backup: BackupPayload): void {
  const text = JSON.stringify({ label, backup });
  localStorage.setItem(leagueScopedKey(KEY), text);
  if (localStorage.getItem(leagueScopedKey(KEY)) !== text) throw new Error('Couldn’t verify the recovery copy.');
}
export function readCheckpoint(): Checkpoint | null {
  const text = localStorage.getItem(leagueScopedKey(KEY));
  if (!text) return null;
  const cp = JSON.parse(text) as Checkpoint;
  if (!cp || typeof cp.label !== 'string' || !cp.backup) throw new Error('The recovery copy cannot be read.');
  return cp;
}
export function setupCount(coaches: number, config?: RuntimeConfig | null): number {
  const configured = Number(config?.leagueRules?.coachCount);
  return coaches >= 2 && coaches <= 999
    ? coaches
    : Number.isInteger(configured) && configured >= 2 && configured <= 999
      ? configured
      : fallbackCoachCount(config?.leagueRules?.regulation);
}
