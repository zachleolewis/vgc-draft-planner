import { aggregate, formResolver } from './tournament-feed.mjs';

export const rankingApproval = 'cbd-doubles-rank-and-limitless-mc-v1';
const events=['6b007216ada8eea1c94cebc1','6af72d06b2fccaf0272d0fbc','6af0960cc931f53978d96717'];
const since=Date.parse('2026-11-04T02:00:00Z'), until=Date.parse('2026-12-02T02:00:00Z');
const season={current:'M9',archive:'M8'};
const m9End=Date.parse('2027-01-06T02:00:00Z');
const api='https://play.limitlesstcg.com/api/tournaments/';
const key=x=>String(x??'').toLowerCase().replace(/[^a-z0-9]/g,'');
const time=(v,now)=>typeof v==='string'&&Number.isFinite(Date.parse(v))&&Date.parse(v)<=+now;
const validPeriod=t=>Date.parse(t)>=since&&Date.parse(t)<until;
const mega=r=>r.i&&/mega/i.test(r.n);
function identity(rows){
  const families=new Set(rows.filter(mega).map(r=>key(r.s)));
  const out=new Map();
  for(const r of rows) {
    const sid=key(r.sd);
    if(!sid||mega(r)||families.has(key(r.s))) continue;
    out.set(sid,out.has(sid)?null:r.id);
  }
  return out;
}
export function acceptLadder(raw,period,rows,now){
  const {rankings,total,count,offset,format,season:s}=raw??{};
  if(s!==season[period]||format!=='Doubles'||offset!==0||!Number.isSafeInteger(total)||total<100||total>600||
    count!==total||!Array.isArray(rankings)||rankings.length!==total) throw Error('Invalid ranked season, format, or coverage');
  const ids=identity(rows), seen=new Set(), entries=[];
  for(const [i,r] of rankings.entries()){
    if(!/^[a-z0-9]{1,45}$/.test(r?.showdownId??'')||seen.has(r.showdownId)||r.position!==i+1)
      throw Error('Invalid or repeated ladder position');
    seen.add(r.showdownId);
    const id=ids.get(r.showdownId);
    if(id)entries.push([id,r.position]);
  }
  if(entries.length<total*.6) throw Error('Inadequate exact-form ranked coverage');
  const providerUpdatedAt=period==='current'&&time(raw.generatedAt,now)&&Date.parse(raw.generatedAt)>=until ? raw.generatedAt : null;
  return {season:s,total,positions:Object.fromEntries(entries),checkedAt:now.toISOString(),providerUpdatedAt,held:false};
}
const archiveEvent=e=>events.includes(e?.id)&&e.game==='VGC'&&e.isPublic!==false&&!e.multideck&&
  Number.isSafeInteger(e.players)&&e.players>=12&&e.players<=500&&validPeriod(e.date)&&
  e.organizer?.id===1752&&/\btenki.s cart weekly\b.*\breg\s+m-c\b/i.test(e.name??'')&&/^(CUSTOM|M-C)$/i.test(e.format??'');
export function verifyRankings(data,rows,now){
  const exact=new Set([...identity(rows).values()].filter(Boolean)), ids=new Set(rows.map(r=>r.id));
  const out={current:null,archive:null,archiveTournament:null};
  for(const period of Object.keys(season)){
    if(period==='current'&&+now>=m9End) continue;
    const t=data?.[period];
    if(t?.season!==season[period]||!time(t?.checkedAt,now)||!Number.isSafeInteger(t.total)||t.total<100||t.total>600||
      !t.positions||typeof t.positions!=='object'||Array.isArray(t.positions))continue;
    const p=Object.entries(t.positions);
    if(p.length<t.total*.6||new Set(p.map(([,v])=>v)).size!==p.length||
      p.some(([id,v])=>!exact.has(id)||!Number.isSafeInteger(v)||v<1||v>t.total))continue;
    const providerUpdatedAt=period==='current'&&time(t.providerUpdatedAt,now)&&Date.parse(t.providerUpdatedAt)>=until
      ? t.providerUpdatedAt : null;
    out[period]={season:t.season,total:t.total,checkedAt:t.checkedAt,providerUpdatedAt,held:t.held===true,positions:Object.fromEntries(p)};
  }
  const a=data?.archiveTournament;
  if(a&&time(a.checkedAt,now)&&Array.isArray(a.cohorts)&&a.cohorts.length>0&&a.cohorts.length<=events.length&&
    new Set(a.cohorts.map(c=>c?.id)).size===a.cohorts.length&&a.cohorts.every(c=>c&&events.includes(c.id)&&
      c.regulation==='M-C'&&c.coverage==='complete-forms'&&c.finished===true&&validPeriod(c.startsAt)&&time(c.capturedAt,now)&&
      c.startsAt<=c.capturedAt&&Number.isSafeInteger(c.teams)&&c.teams>=12&&c.teams<=500&&c.pokemon&&
      Object.values(c.pokemon).reduce((n,p)=>n+(p?.count??0),0)===6*c.teams&&Object.entries(c.pokemon).every(([id,p])=>
        ids.has(id)&&Number.isSafeInteger(p?.count)&&p.count>=1&&p.count<=c.teams&&
        (p.w===null&&p.ws===null||Number.isFinite(p.w)&&p.w>=0&&p.w<=100&&Number.isSafeInteger(p.ws)&&p.ws>0&&p.ws<=250000)))){
    out.archiveTournament={checkedAt:a.checkedAt,held:false,cohorts:a.cohorts.map(c=>({id:c.id,regulation:'M-C',
      startsAt:c.startsAt,capturedAt:c.capturedAt,endedAt:null,finished:true,coverage:'complete-forms',teams:c.teams,battles:0,
      pokemon:Object.fromEntries(Object.entries(c.pokemon).map(([id,p])=>[id,{count:p.count,u:100*p.count/c.teams,w:p.w,ws:p.ws}]))}))};
  }
  return out;
}
export async function pullRankings({consent,read,pause,rows,now,previous}){
  const warnings=[];
  if(consent!==rankingApproval)return {rankings:null,warnings};
  const cached=verifyRankings(previous,rows,now);
  const pull=async period=>{
    if(period==='current'&&+now>=m9End){warnings.push('M9 closed; current ladder awaits a verified season mapping');return null;}
    const url='https://championsbattledata.com/api/rankings?season='+season[period]+'&format=Doubles';
    let raw;
    try {
      try { raw=await read(url); }
      catch (e) {
        if (!/HTTP 5\d\d|fetch failed|Timeout|timed out/i.test(String(e))) throw e;
        await pause(2500);
        raw=await read(url);
      }
      const next=acceptLadder(raw,period,rows,now);
      const old=cached[period]?.providerUpdatedAt;
      if(old&&(!next.providerUpdatedAt||Date.parse(next.providerUpdatedAt)<Date.parse(old))) throw Error('Ranked data date moved backwards');
      return next;
    } catch {warnings.push('Ranked '+season[period]+' unavailable'+(cached[period]?'; last good data retained':''));
      return cached[period]?{...cached[period],held:true}:null;}
  };
  const archive=async()=>{
    if(cached.archiveTournament)return cached.archiveTournament;
    const resolve=formResolver(rows),cohorts=[];
    for(const id of events){
      try{
        await pause(650);
        const d=await read(api+id+'/details');
        if(d.id!==id||!archiveEvent(d)) continue;
        await pause(650);
        const c=aggregate(d,await read(api+id+'/standings'),resolve,now,'M-C',archiveEvent);
        if(c)cohorts.push(c);
      }catch{ /* unavailable or unverified event is excluded */ }
    }
    if(!cohorts.length){warnings.push('No M-C archive event met exact-form coverage');return null;}
    return {checkedAt:now.toISOString(),cohorts};
  };
  const [ladders,archiveTournament]=await Promise.all([(async()=>{
    const current=await pull('current');
    return {current,archive:cached.archive??await pull('archive')};
  })(),archive()]);
  return {rankings:verifyRankings({...ladders,archiveTournament},rows,now),warnings};
}
