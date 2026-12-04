/** Project Pages share an origin. Keep each published planner's browser data in its own namespace. */
export const publicProfile = typeof window !== 'undefined' && window.publicPlanner === true;

export function storageKey(existing: string): string {
  if (!publicProfile) return existing;
  const scope = window.offlineBundle?.config?.storageScope;
  const prefix = 'vgc-pages:' + new URL('.', document.baseURI).pathname + ':';
  return prefix + (typeof scope === 'string' && /^[a-z0-9-]+$/.test(scope) ? scope + ':' : '') + existing;
}
