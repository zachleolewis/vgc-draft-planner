let scope = '';
export function setLeagueScope(id: string) { scope = id; }
export function leagueScope() { return scope; }
export function leagueScopedKey(key: string) { return scope ? key + ':league:' + scope : key; }
