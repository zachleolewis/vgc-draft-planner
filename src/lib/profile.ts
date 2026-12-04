/** Project Pages share an origin. Keep each published planner's browser data in its own namespace. */
export const publicProfile = typeof window !== 'undefined' && window.publicPlanner === true;

export function storageKey(existing: string): string {
  return publicProfile ? 'vgc-pages:' + new URL('.', document.baseURI).pathname + ':' + existing : existing;
}
