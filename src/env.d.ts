import type { OfflineBundle } from '../shared/types.ts';

declare global {
  interface Window {
    publicPlanner?: boolean;
    offlineBundle?: OfflineBundle;
    defaultState?: unknown;
    POINT_CAP?: number;
    PICK_COUNT?: number;
    requiredItem?: unknown;
    selectMon?: unknown;
    ensurePokemonDetail?: unknown;
    spent?: unknown;
    draftOrder?: unknown;
    undoPick?: unknown;
    validatePick?: unknown;
    validatePlanAdd?: unknown;
    recordPick?: unknown;
    safeWebUrl?: unknown;
    toggleSix?: unknown;
    score?: unknown;
    availableRows?: unknown;
    sortedRows?: unknown;
    userRoster?: unknown;
    getRosters?: unknown;
  }
}

export {};
