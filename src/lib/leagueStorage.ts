let scope = '';
export function setLeagueScope(id: string) { scope = id; }
export function leagueScope() { return scope; }
export function leagueScopedKey(key: string, id = scope) { return id ? key + ':league:' + id : key; }
