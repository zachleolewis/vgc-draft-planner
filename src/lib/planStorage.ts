import type { DraftState } from '../../shared/types.ts';
import { listOfflinePlans, readOfflinePlan, writeOfflinePlan } from './db.ts';

function isOfflineMode(): boolean {
  return typeof window === 'undefined' || Boolean(window.offlineBundle);
}

/** List saved plan names from the local server or IndexedDB fallback. */
export async function listPlans(): Promise<string[]> {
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
  return listOfflinePlans();
}

/** Read a saved plan by name from the local server or IndexedDB fallback. */
export async function readPlan(name: string): Promise<DraftState | null> {
  const clean = String(name || 'default').trim() || 'default';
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
