import { leagueScope } from './leagueStorage.ts';
import type { DraftState } from '../../shared/types.ts';
import { applyOfflinePlanBatch, listOfflinePlans, readOfflinePlan, writeOfflinePlan } from './db.ts';

function isOfflineMode(): boolean {
  return typeof window === 'undefined' || Boolean(window.offlineBundle);
}

const customPrefix = (scope: string) => '__vgc_league_' + scope + '__';
const legacy = (name: string) => !name.startsWith('__vgc_league_');

/** A portable restore only writes into a new, empty namespace. */
export async function restoreNamedPlans(scope: string, plans: readonly { name: string; state: DraftState }[]) {
  await applyOfflinePlanBatch(plans.map(({ name, state }) => ({ id: customPrefix(scope) + name, state })));
}
export async function rollbackNamedPlans(scope: string, plans: readonly { name: string }[]) {
  await applyOfflinePlanBatch([], plans.map(({ name }) => customPrefix(scope) + name));
}

/** List saved plan names from the local server or IndexedDB fallback. */
export async function listPlans(): Promise<string[]> {
  const scope = leagueScope();
  if (scope) {
    const prefix = customPrefix(scope);
    return (await listOfflinePlans()).filter((name) => name.startsWith(prefix)).map((name) => name.slice(prefix.length));
  }
  if (!isOfflineMode()) {
    try {
      const res = await fetch('/api/plans', { cache: 'no-store' });
      if (res.ok) {
        const body = (await res.json()) as { plans?: unknown };
        if (Array.isArray(body?.plans)) {
          return body.plans.filter((x): x is string => typeof x === 'string');
        }
      }
    } catch {
      // Fallback to IndexedDB when server is unreachable
    }
  }
  return (await listOfflinePlans()).filter(legacy);
}

/** Read a saved plan by name from the local server or IndexedDB fallback. */
export async function readPlan(name: string): Promise<DraftState | null> {
  const clean = String(name || 'default').trim() || 'default';
  const scope = leagueScope();
  if (scope) return readOfflinePlan(customPrefix(scope) + clean);
  if (!legacy(clean)) return null;
  if (!isOfflineMode()) {
    try {
      const res = await fetch(`/api/plans/${encodeURIComponent(clean)}`, { cache: 'no-store' });
      if (res.ok) {
        return (await res.json()) as DraftState;
      }
      if (res.status === 404) {
        return await readOfflinePlan(clean);
      }
    } catch {
      // Fallback to IndexedDB when server is unreachable
    }
  }
  return readOfflinePlan(clean);
}

/** Write a saved plan by name to the local server or IndexedDB fallback. */
export async function writePlan(
  name: string,
  state: DraftState
): Promise<{ ok: boolean; name: string; storage: 'server' | 'indexeddb' }> {
  const clean = String(name || 'default').trim() || 'default';
  const scope = leagueScope();
  if (scope) {
    const offline = await writeOfflinePlan(customPrefix(scope) + clean, state);
    return { ok: offline.ok, name: clean, storage: 'indexeddb' };
  }
  if (!legacy(clean)) return { ok: false, name: clean, storage: 'indexeddb' };
  if (!isOfflineMode()) {
    try {
      const res = await fetch(`/api/plans/${encodeURIComponent(clean)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(state),
      });
      if (res.ok) {
        return { ok: true, name: clean, storage: 'server' };
      }
    } catch {
      // Fallback to IndexedDB when server is unreachable
    }
  }
  const offline = await writeOfflinePlan(clean, state);
  return { ok: offline.ok, name: offline.name, storage: 'indexeddb' };
}
