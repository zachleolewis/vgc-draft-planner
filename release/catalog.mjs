import snapshot from './planner-snapshot.json' with { type: 'json' };
function lenses(t,format){
  if(!t?.cohorts?.length)return null;
  const coveredIds=[...new Set(t.cohorts.flatMap(c=>Object.keys(c.pokemon)))];
  return {generated:t.checkedAt,limitless:{source:'limitlesstcg.com',format,teams:t.cohorts.reduce((n,c)=>n+c.teams,0),
    cohorts:t.cohorts.map(c=>({...c,coveredIds}))}};
}
const summary=t=>t?.cohorts?.length?{checkedAt:t.checkedAt,latestEvent:t.cohorts[0].startsAt.slice(0,10),
  events:t.cohorts.length,teams:t.cohorts.reduce((n,c)=>n+c.teams,0),held:t.held}:null;
export function buildCatalog(feeds=null){
  const t=feeds?.tournament, a=feeds?.rankings?.archiveTournament;
  return {...snapshot,tournamentLenses:lenses(t,'M-D'),config:{...snapshot.config,competitiveRefresh:{
    historical:snapshot.generated,tournament:summary(t),inGame:feeds?.inGame??null,archiveTournament:summary(a),
    archiveLenses:lenses(a,'M-C'),ranked:{current:feeds?.rankings?.current??null,archive:feeds?.rankings?.archive??null}
  }}};
}
