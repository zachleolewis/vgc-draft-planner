import { formResolver } from '../release/tournament-feed.mjs';

export const format = 'gen9championsvgc2026regmdbo3';
export const launch = Date.parse('2026-12-02T02:00:00Z') / 1000;
const day=86400, origin='https://replay.pokemonshowdown.com';
const gameId=new RegExp('^'+format+'-\\d{7,16}$');
const notPrivate=v=>v===0||v===false;
const opaqueUser=v=>typeof v==='string'?v.toLowerCase().replace(/[^a-z0-9]/g,''):'';
const isRating=x=>Number.isFinite(x)&&x>=1&&x<=5000;
const bestOf=new RegExp('^\\|uhtml(?:change)?\\|bestof\\|<h2><strong>Game ([123])</strong> of <a href="/game-bestof3-('+format+'-\\d{7,16})">a best-of-3</a></h2>$');
const normal=x=>String(x??'').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g,'');
const increment=(stats,key,n=1)=>{stats[key]=(stats[key]??0)+n;};
const rounded=x=>Math.round(x*1000)/1000;

export function listedPublicGame(x) {
  return !!x&&typeof x.id==='string'&&gameId.test(x.id)&&notPrivate(x.private)&&!x.password&&
    Number.isSafeInteger(x.uploadtime)&&x.uploadtime>0;
}

function unpackTeam(packed,resolve) {
  const pieces=packed.split(']');
  if(pieces.length!==6)return null;
  const sets=[];
  for(const piece of pieces){
    const fields=piece.split('|');
    if(fields.length<5||!fields[0]||!fields[4]||piece.length>1000)return null;
    const name=fields[1]||fields[0];
    const item=fields[2]||'no item'; // Blank on a complete sheet is explicit itemlessness.
    const id=resolve({name,item});
    if(!id)return null;
    sets.push({id,signature:JSON.stringify([id,normal(item),normal(fields[3]),fields[4]
      .split(',').map(normal).sort()])});
  }
  if(new Set(sets.map(s=>s.id)).size!==6)return null;
  return {ids:sets.map(s=>s.id).sort(),signature:sets.map(s=>s.signature).sort().join('\n')};
}

// Identifiers are used only to join and validate in process. Never return these as the artifact.
export function parseGame(row, replay, resolve, {start,end}){
  if(!listedPublicGame(row)||!listedPublicGame(replay)||row.id!==replay.id||
    replay.formatid!==format||typeof replay.log!=='string')return {rejected:'identity_or_privacy'};
  const log=replay.log.split(/\r?\n/);
  if(!log.some(l=>/^\|rated(?:\||$)/.test(l)))return {rejected:'unrated_log'};
  const clock=log.find(l=>/^\|t:\|\d+$/.test(l));
  const time=Number(clock?.split('|')[2]);
  if(!Number.isSafeInteger(time)||time<start||time>=end||time>replay.uploadtime+60)return {rejected:'outside_battle_window'};
  const matches=log.map(l=>bestOf.exec(l)).filter(Boolean);
  const sig=new Set(matches.map(x=>x.slice(1).join(':')));
  if(sig.size!==1)return {rejected:'missing_or_conflicting_parent'};
  const [,number,parent]=matches[0];
  const names=new Map(), sheets=new Map();
  for(const line of log){
    if(line.startsWith('|player|')){
      const [, ,slot,name]=line.split('|');
      if(['p1','p2'].includes(slot)&&opaqueUser(name)){
        if(names.has(slot)&&names.get(slot)!==opaqueUser(name))return {rejected:'ambiguous_players'};
        names.set(slot,opaqueUser(name));
      }
    } else if(line.startsWith('|showteam|')){
      const rest=line.slice('|showteam|'.length), idx=rest.indexOf('|');
      const slot=rest.slice(0,idx), packed=rest.slice(idx+1);
      if(idx<0||!['p1','p2'].includes(slot)||!packed)return {rejected:'invalid_open_team_sheet'};
      if(sheets.has(slot)&&sheets.get(slot)!==packed)return {rejected:'conflicting_sheets'};
      sheets.set(slot,packed);
    }
  }
  if(names.size!==2||new Set(names.values()).size!==2)return {rejected:'ambiguous_players'};
  const winners=[...new Set(log.filter(z=>z.startsWith('|win|')).map(z=>opaqueUser(z.slice(5))))];
  if(winners.length!==1||![...names.values()].includes(winners[0])||!log.includes('|turn|1'))return {rejected:'no_verified_game_result'};
  if(sheets.size!==2)return {rejected:'missing_open_team_sheets'};
  const sides=new Map();
  for(const [slot,name] of names){
    const side=unpackTeam(sheets.get(slot),resolve);
    if(!side)return {rejected:'unmapped_exact_form_or_bad_sheet'};
    sides.set(name,side);
  }
  return {game:{id:row.id,parent,number:Number(number),time,sides,winner:winners[0],
    rated:isRating(row.rating)||isRating(replay.rating)}};
}

function per100(a,b){return b?rounded(100*a/b):null;}
export function aggregateSets(games, {minimumOutcomes=50}={}){
  const grouped=new Map(),seen=new Set(),rejected={},accepted=[];
  for(const g of games){
    if(seen.has(g.id)){increment(rejected,'duplicate_replay_id');continue;}
    seen.add(g.id);
    if(!grouped.has(g.parent))grouped.set(g.parent,[]);
    grouped.get(g.parent).push(g);
  }
  for(const series of grouped.values()){
    const ordered=series.slice().sort((a,b)=>a.number-b.number);
    if(ordered.length<2||ordered.length>3||ordered.some((g,i)=>g.number!==i+1)){
      increment(rejected,'incomplete_or_conflicting_game_sequence');continue;
    }
    if(!ordered.some(g=>g.rated)){increment(rejected,'no_ranked_rating_anchor');continue;}
    const teams=ordered[0].sides;
    if(ordered.some((g,i)=> (i>0&&g.time<ordered[i-1].time)||g.sides.size!==2||
      [...teams].some(([user,t])=>g.sides.get(user)?.signature!==t.signature))){
      increment(rejected,'inconsistent_players_teams_or_times');continue;
    }
    const won=new Map();
    let terminal=null;
    for(const [i,g] of ordered.entries()){
      const total=(won.get(g.winner)??0)+1;
      won.set(g.winner,total);
      if(total===2){if(i===ordered.length-1)terminal=g.winner;break;}
    }
    if(!terminal){increment(rejected,'no_clean_terminal_result');continue;}
    accepted.push({teams,winner:terminal,times:ordered.map(g=>g.time),gameCount:ordered.length});
  }
  const forms=new Map(), uniquePlayers=new Set();
  for(const set of accepted){
    for(const [player,side] of set.teams){
      uniquePlayers.add(player);
      const other=[...set.teams.entries()].find(([key])=>key!==player)[1];
      const opposingIds=new Set(other.ids);
      for(const id of side.ids){
        const counts=forms.get(id)??{registrations:0,wins:0,nonMirrorTeams:0,nonMirrorWins:0,users:new Set()};
        counts.registrations++;
        counts.wins+=Number(player===set.winner);
        if(!opposingIds.has(id)){counts.nonMirrorTeams++;counts.nonMirrorWins+=Number(player===set.winner);}
        counts.users.add(player);
        forms.set(id,counts);
      }
    }
  }
  const denominator=accepted.length*2;
  const dates=accepted.flatMap(x=>x.times);
  return {observedGroups:grouped.size,acceptedSets:accepted.length,acceptedGames:accepted.reduce((n,g)=>n+g.gameCount,0),
    distinctPlayers:uniquePlayers.size,teamDenominator:denominator,rejected,
    firstBattle:dates.length?new Date(Math.min(...dates)*1000).toISOString():null,
    lastBattle:dates.length?new Date(Math.max(...dates)*1000).toISOString():null,
    rows:[...forms.entries()].sort(([a,x],[b,y])=>y.registrations-x.registrations||a.localeCompare(b)).map(([id,x])=>
      ({id,teamRegistrations:x.registrations,registrationPct:per100(x.registrations,denominator),
        uniquePlayers:x.users.size,setWins:x.wins,setLosses:x.registrations-x.wins,
        setWinPct:x.registrations>=minimumOutcomes&&x.users.size>=10?per100(x.wins,x.registrations):null,
        nonMirrorSetRecords:x.nonMirrorTeams,nonMirrorSetWins:x.nonMirrorWins}))};
}

function matchingIds(rows) {
  const mapping=new Map();
  for(const row of rows){
    if(!(row.l===1||row.md===1)||!row.id)continue;
    for(const n of [row.id,row.sd,row.n,...(row.sds??[])]){
      const k=normal(n);
      if(k)mapping.set(k,!mapping.has(k)||mapping.get(k)===row.id?row.id:null);
    }
  }
  return mapping;
}

export function smogonTarget(month) {
  if(!/^2026-(?:0[9]|1[012])$|^2027-(?:0[1-3])$/.test(month))throw Error('Unsupported Champions month');
  const historical=month<'2026-12';
  const bucket=historical?'M-C':'M-D';
  const slug=historical?'gen9championsvgc2026regmcbo3':format;
  return {month,bucket,slug,weight:1760,url:'https://www.smogon.com/stats/'+month+'/'+slug+'-1760.txt'};
}
export function parseSmogonUsage(body, meta, rows){
  const root=/^Total battles:\s*(\d+)\s*$/m.exec(body);
  if(!root||!Number.isSafeInteger(+root[1])||+root[1]<1||!/\|\s*Rank\s*\|\s*Pokemon\s*\|\s*Usage %\s*\|\s*Raw\s*\|/.test(body))
    throw Error('Invalid official Smogon usage table');
  const mapping=matchingIds(rows), found=new Map(), ambiguous=new Set(), present=new Set();
  let listed=0;
  for(const l of body.split(/\r?\n/)){
    const p=l.split('|').map(x=>x.trim());
    if(!/^\d+$/.test(p[1]??'')||p.length<9)continue;
    listed++;
    const [,rank,name,usage,raw,,actuallyBrought]=p;
    if(present.has(name)||!(/^\d+(\.\d+)?%$/.test(usage))||+usage.slice(0,-1)>100||
      !/^\d+$/.test(raw)||!/^\d+$/.test(actuallyBrought)||+raw>2*(+root[1])||+actuallyBrought>+raw)
      throw Error('Invalid or duplicated source row');
    present.add(name);
    const id=mapping.get(normal(name));
    if(!id||ambiguous.has(id))continue;
    if(found.has(id)){found.delete(id);ambiguous.add(id);continue;}
    found.set(id,{id,rank:+rank,weightedUsagePct:+usage.slice(0,-1),rawTeamRegistrations:+raw,
      broughtCount:+actuallyBrought,winPct:null});
  }
  if(!listed||!found.size||found.size<0.6*listed)throw Error('Insufficient exact-form coverage');
  return {...meta,status:'verified',totalBattles:+root[1],listedForms:listed,matchedForms:found.size,
    ambiguousCatalogIds:ambiguous.size,rows:[...found.values()]};
}

export class UpstreamError extends Error {
  constructor(status) {super('HTTP '+status);this.status=status;}
}

export async function readPublic(url,{kind='json',fetcher=fetch}={}){
  const r=await fetcher(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(9000),
    headers:{'User-Agent':'CTCL-ranked-source-pilot/1.0 (public aggregate research)',Accept:kind==='json'?'application/json':'text/plain'}});
  if(!r.ok)throw new UpstreamError(r.status);
  const MIME=kind==='json'?/^application\/json\b/i:/^text\/plain\b/i;
  if(!r.body||!MIME.test(r.headers.get('content-type')??''))throw Error('Unexpected response type');
  const parts=[], reader=r.body.getReader();
  let length=0;
  try {
    while(true){
      const {done,value}=await reader.read();
      if(done)break;
      length+=value.length;
      if(length>2_000_000){await reader.cancel();throw Error('Oversized response');}
      parts.push(value);
    }
  } finally {reader.releaseLock();}
  const text=Buffer.concat(parts).toString('utf8');
  return kind==='json'?JSON.parse(text):text;
}

export async function runReplayPilot({rows,now=new Date(),limit=40,pages=1,days=7,read=readPublic,pause,minimumOutcomes=50}){
  if(!Number.isSafeInteger(limit)||limit<1||limit>100||!Number.isSafeInteger(pages)||pages<1||pages>3||
    !Number.isSafeInteger(days)||days<1||days>14||!pause)throw Error('Limits or request pacing invalid');
  const end=Math.floor(+now/1000)+1, start=Math.max(launch,end-days*day);
  const found=new Map(), diagnostics={}, parsed=[];
  const resolve=formResolver(rows);
  let before=null, fetched=0, stopped=false;
  async function request(url){
    if(fetched)await pause(1100);
    fetched++;
    return read(url);
  }
  for(let p=0;p<pages&&!stopped;p++){
    try{
      const list=await request(origin+'/search.json?format='+format+(before?'&before='+before:''));
      if(!Array.isArray(list)||list.length>60)throw Error('Malformed replay listing');
      increment(diagnostics,'listings_read');
      const batch=list.filter(listedPublicGame);
      increment(diagnostics,'rows_not_open_or_unexpected',list.length-batch.length);
      for(const r of batch)if(r.uploadtime>=start&&r.uploadtime<end&&!found.has(r.id))found.set(r.id,r);
      const cursor=Math.min(...batch.map(x=>x.uploadtime));
      if(!Number.isSafeInteger(cursor)||cursor<=start||cursor===before||!batch.length)break;
      before=cursor;
    }catch(e){increment(diagnostics,Number.isInteger(e?.status)?'listing_http_'+e.status:'listing_error');stopped=true;}
  }
  const queue=[...found.values()].sort((a,b)=>b.uploadtime-a.uploadtime||b.id.localeCompare(a.id)).slice(0,limit);
  increment(diagnostics,'listed_candidates',found.size);
  increment(diagnostics,'candidates_with_rating',queue.filter(x=>isRating(x.rating)).length);
  for(const row of queue){
    if(stopped)break;
    try{
      const replay=await request(origin+'/'+row.id+'.json');
      const result=parseGame(row,replay,resolve,{start,end});
      if(result.game)parsed.push(result.game);
      else increment(diagnostics,result.rejected);
    }catch(e){
      increment(diagnostics,Number.isInteger(e?.status)?'replay_http_'+e.status:'replay_unavailable_or_invalid');
      if(e?.status===429||e?.status===403)stopped=true;
    }
  }
  const evidence=aggregateSets(parsed,{minimumOutcomes});
  return {source:'Pokémon Showdown public replay sample',format,regulation:'M-D',status:
    evidence.acceptedSets>0?'experimental':stopped?'upstream_blocked':'insufficient_complete_sets',
    checkedAt:now.toISOString(),windowStart:new Date(start*1000).toISOString(),windowEnd:now.toISOString(),
    requestedGameCap:limit,maximumListingPages:pages,httpRequests:fetched,parsedGames:parsed.length,
    stoppedEarly:stopped,minimumOutcomes,minimumPlayersForWinPct:10,
    sampleNote:'Public uploads only, not the full ladder. Counts describe registered Pokémon on rated teams in complete sets, not what was brought or an individual causal win rate.',
    diagnostics,...evidence};
}
