import snapshot from './planner-snapshot.json' with { type: 'json' };

export function buildCatalog(feeds = null) {
  const tournament = feeds?.tournament ?? null;
  const inGame = feeds?.inGame ?? null;
  // For forms observed in at least one accepted event the denominator includes the
  // fully matched team subset of other accepted events. No evidence stays missing.
  const coveredIds = [...new Set(tournament?.cohorts.flatMap(c=>Object.keys(c.pokemon)) ?? [])];
  return {
    ...snapshot,
    tournamentLenses: tournament ? { generated:tournament.checkedAt,limitless:{source:'limitlesstcg.com',format:'M-D',teams:tournament.cohorts.reduce((n,c)=>n+c.teams,0),cohorts:tournament.cohorts.map(c=>({...c,coveredIds}))} } : null,
    config: { ...snapshot.config, competitiveRefresh: {
      historical: snapshot.generated,
      tournament: tournament && {
        checkedAt:tournament.checkedAt, latestEvent:tournament.cohorts[0]?.startsAt?.slice(0,10),
        events:tournament.cohorts.length,teams:tournament.cohorts.reduce((n,c)=>n+c.teams,0),held:tournament.held,
      },
      inGame,
    }},
  };
}
